import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardTitle } from "@/components/ui/card";
import { actorFor } from "@/domain/attention/history";
import { todayInZone } from "@/domain/dates/date-only";
import { cateringBookings } from "@/domain/events/catering";
import { vendorLabel } from "@/domain/events/vendors";
import { buildReplyStrip, replyByLabel } from "@/domain/home/reply-strip";
import { TotalsHidden } from "@/features/events/count-strip";
import { MealOptionForm, MealToggle } from "@/features/events/event-forms";
import {
  GuaranteeCard,
  type CardReplyBy,
  type CatererChoice,
  type CateringBookingRow,
} from "@/features/events/guarantee-card";
import { viewCommitment } from "@/features/ledger/view";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadBudgetInputs } from "@/server/budget/view";
import { loadEventDemand } from "@/server/events/demand";
import { loadGuarantees, loadMemberRoles, type EventGuarantees } from "@/server/events/guarantee";
import { loadEventData } from "@/server/events/queries";
import { loadReplyDeadlines } from "@/server/events/reply-dates";
import { loadEventVendorData } from "@/server/events/vendors";
import { loadGuests } from "@/server/guests/queries";
import { loadEventLabels } from "@/server/timeline/queries";
import { loadWeddingSettings } from "@/server/workspace/queries";

export const metadata: Metadata = { title: "Meal plan" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const linkRow =
  "inline-flex min-h-11 items-center font-semibold text-action-emphasis underline underline-offset-4";

/**
 * The event's Meals tab: meal choices (guests invited to the event pick one on their RSVP), who is
 * eating what, and the caterer count. Names are for people who manage guests; others see the totals
 * when the owner shares them.
 */
export default async function EventMealPlanPage({
  params,
}: {
  params: Promise<{ w: string; eventId: string }>;
}) {
  const { w, eventId } = await params;
  const access = await requireWorkspace(w);
  if (!UUID.test(eventId)) notFound();
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const canManage = hasCapability(access, "guests.manage");
  const showCounts = canManage || access.wedding.shareGuestTotals;

  const [
    labels,
    demand,
    settings,
    vendorData,
    guarantees,
    budgetInputs,
    replyDeadlines,
    memberRoles,
  ] = await Promise.all([
    loadEventLabels(wid),
    loadEventDemand(wid, {
      canManageGuests: canManage,
      shareGuestTotals: access.wedding.shareGuestTotals,
    }),
    loadWeddingSettings(wid),
    loadEventVendorData(wid),
    showCounts ? loadGuarantees(wid) : Promise.resolve(new Map<string, EventGuarantees>()),
    loadBudgetInputs(wid),
    canManage ? loadReplyDeadlines(wid) : Promise.resolve(new Map<string, readonly string[]>()),
    loadMemberRoles(wid),
  ]);
  const label = labels.find((e) => e.id === eventId);
  if (!label) notFound();
  const counts = demand.byEvent.get(eventId) ?? null;

  // Caterer choices: this event's current vendors, plus the caterer already on a locked count even if
  // it was passed on or unassigned since, so revising never silently drops it.
  const vendorIds = vendorData.byEvent.get(eventId) ?? [];
  const atEvent = vendorData.vendors.filter((v) => vendorIds.includes(v.id));
  const currentGuarantee = guarantees.get(eventId)?.current ?? null;
  const lockedCaterer = currentGuarantee?.candidateId ?? null;
  const caterers: CatererChoice[] = atEvent
    .filter((v) => v.state === "current" || v.id === lockedCaterer)
    .map((v) => ({ id: v.id, label: vendorLabel(v) }));
  if (lockedCaterer && !caterers.some((c) => c.id === lockedCaterer)) {
    const known = vendorData.vendors.find((v) => v.id === lockedCaterer);
    caterers.push({
      id: lockedCaterer,
      label: known
        ? `${vendorLabel(known)} (not assigned to this event now)`
        : "Chosen caterer (not assigned to this event now)",
    });
  }

  // The caterer count card's breakdown (UX-14): who locked it, the next reply date, and the bookings
  // that belong to this event's catering with their contract, invoiced and paid figures.
  const lockedBy = actorFor(currentGuarantee?.lockedBy ?? null, access.user.id, memberRoles);
  const replyRow = counts
    ? buildReplyStrip(
        [
          {
            id: eventId,
            name: label.name,
            localDate: label.localDate,
            timeZone: label.effectiveTimeZone,
          },
        ],
        demand.byEvent,
        replyDeadlines,
        new Date(),
      ).rows[0]
    : undefined;
  const replyBy: CardReplyBy | null =
    replyRow && replyRow.nextReplyBy && replyByLabel(replyRow)
      ? {
          iso: replyRow.nextReplyBy,
          several: replyRow.severalReplyDates,
          timeZone: replyRow.timeZone,
        }
      : null;
  const ledger = budgetInputs.ledger;
  const today = todayInZone(settings.timezone);
  const cateringRows: CateringBookingRow[] = cateringBookings({
    eventId,
    catererId: currentGuarantee?.candidateId ?? null,
    items: budgetInputs.budget.items,
    commitments: ledger.commitments,
    allocations: ledger.allocations,
  }).flatMap((b) => {
    const commitment = ledger.commitments.find((c) => c.id === b.commitmentId);
    if (!commitment) return [];
    const v = viewCommitment(ledger, commitment, today);
    return [
      {
        id: commitment.id,
        title: commitment.title,
        href: `${base}/plan/budget/bookings/${commitment.id}`,
        currency: commitment.currency,
        contractMinor: v.ladder.contractMinor,
        invoicedMinor: v.ladder.invoicedMinor,
        paidMinor: v.ladder.paidMinor,
        invoiceCount: v.invoices.filter((i) => i.status !== "void").length,
        withCaterer: b.withCaterer,
        minimum: b.minimum,
      },
    ];
  });

  const guarantee = (
    <GuaranteeCard
      workspaceId={wid}
      eventId={eventId}
      eventName={label.name}
      demand={counts}
      guarantees={guarantees.get(eventId)}
      caterers={caterers}
      canManage={canManage}
      timezone={settings.timezone}
      base={base}
      lockedBy={lockedBy}
      replyBy={replyBy}
      bookings={cateringRows}
    />
  );

  if (!canManage) {
    return (
      <div className="max-w-3xl space-y-5" data-testid="meal-plan">
        <Card as="section" aria-labelledby="meals-heading" className="space-y-3">
          <CardTitle id="meals-heading">Meals</CardTitle>
          {!counts ? (
            <TotalsHidden />
          ) : counts.meals.length === 0 ? (
            <p className="text-body-md text-ink-muted">
              No meal choices yet. Guests won&apos;t be asked about a meal for this event.
            </p>
          ) : (
            <>
              <ul className="text-body-md" data-testid="meal-totals">
                {counts.meals.map((m) => (
                  <li key={m.id}>
                    {m.name}: {m.count}
                    {m.active ? "" : " (no longer offered)"}
                  </li>
                ))}
              </ul>
              {counts.yesWithoutMeal > 0 && (
                <p className="text-body-md">
                  {counts.yesWithoutMeal} attending{" "}
                  {counts.yesWithoutMeal === 1 ? "guest hasn't" : "guests haven't"} chosen a meal
                  yet.
                </p>
              )}
            </>
          )}
          <p className="text-body-sm text-ink-muted">
            Guest names and meal choices are limited to people who manage guests.
          </p>
        </Card>
        {guarantee}
      </div>
    );
  }

  const [data, guestData] = await Promise.all([loadEventData(wid), loadGuests(wid)]);
  const meals = data.mealOptions.filter((m) => m.eventId === eventId);
  const guestById = new Map(guestData.guests.map((g) => [g.id, g]));
  // Attending guests, by the meal they chose. Same population as the totals: active, not archived.
  const attending = data.members.flatMap((m) => {
    const guest = guestById.get(m.guestId);
    if (m.eventId !== eventId || !m.active || m.status !== "accepted" || !guest || guest.archived)
      return [];
    return [{ id: m.id, name: guest.fullName, plusOne: m.isPlusOne, mealId: m.mealOptionId }];
  });
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const groups = [
    ...meals.map((meal) => ({
      id: meal.id,
      title: meal.active ? meal.name : `${meal.name} (no longer offered)`,
      guests: attending.filter((g) => g.mealId === meal.id).sort(byName),
    })),
    {
      id: "none",
      title: "No choice yet",
      guests: attending.filter((g) => g.mealId === null).sort(byName),
    },
  ].filter((g) => g.guests.length > 0 || g.id !== "none");

  return (
    <div className="max-w-3xl space-y-5" data-testid="meal-plan">
      <Card as="section" aria-labelledby="meals-heading" className="space-y-4">
        <CardTitle id="meals-heading">Meal choices</CardTitle>
        <p className="text-body-md text-ink-muted">
          Every guest invited to {label.name} is asked to pick one of these on their RSVP. With no
          choices, guests aren&apos;t asked about a meal.
        </p>
        {meals.length > 0 && (
          <ul className="space-y-2" data-testid="meal-options">
            {meals.map((m) => (
              <li key={m.id}>
                <MealToggle workspaceId={wid} option={m} />
              </li>
            ))}
          </ul>
        )}
        <MealOptionForm workspaceId={wid} eventId={eventId} />
      </Card>

      {meals.length > 0 && (
        <Card as="section" aria-labelledby="who-eats-heading" className="space-y-4">
          <CardTitle id="who-eats-heading">Who&apos;s eating what</CardTitle>
          {counts && (
            <p className="text-body-md" data-testid="meal-plan-summary">
              {counts.yes} attending
              {counts.yesWithoutMeal > 0
                ? `, ${counts.yesWithoutMeal} still ${counts.yesWithoutMeal === 1 ? "needs" : "need"} to choose.`
                : counts.yes > 0
                  ? ", every one has chosen."
                  : "."}
            </p>
          )}
          {attending.length === 0 ? (
            <p className="text-body-md text-ink-muted">
              No one has said they&apos;re attending yet.
            </p>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <section key={group.id} aria-labelledby={`meal-${group.id}`}>
                  <h3 id={`meal-${group.id}`} className="text-label-lg font-semibold wrap-anywhere">
                    {group.title} · {group.guests.length}
                  </h3>
                  {group.guests.length === 0 ? (
                    <p className="text-body-md text-ink-muted">No one yet.</p>
                  ) : (
                    <ul className="text-body-md">
                      {group.guests.map((g) => (
                        <li key={g.id} className="wrap-anywhere">
                          {g.name}
                          {g.plusOne ? " (plus-one)" : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
          <p>
            <Link href={`${base}/guests/invitations?tab=event-${eventId}`} className={linkRow}>
              Change a guest&apos;s answer on Invitations &amp; RSVPs
            </Link>
          </p>
        </Card>
      )}

      {guarantee}
    </div>
  );
}
