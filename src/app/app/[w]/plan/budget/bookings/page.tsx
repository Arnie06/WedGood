import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardTitle } from "@/components/ui/card";
import { CalendarClock, Receipt, Store } from "lucide-react";
import { CollectionView, IconTile } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { formatDateOnly, todayInZone } from "@/domain/dates/date-only";
import { formatMinor } from "@/domain/money/money";
import { PaymentForm } from "@/features/ledger/ledger-forms";
import { netPaid, payableCosts, viewCommitment } from "@/features/ledger/view";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadBudget } from "@/server/budget/queries";
import { loadCandidatesByIds } from "@/server/candidates/queries";
import { loadLedger } from "@/server/ledger/queries";
import { loadWeddingSettings } from "@/server/workspace/queries";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Bookings and payments" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

export default async function BookingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requireWorkspace((await params).w);
  const query = await searchParams;
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const canEdit = hasCapability(access, "budget.manage");
  const [settings, budget, ledger, view] = await Promise.all([
    loadWeddingSettings(wid),
    loadBudget(wid),
    loadLedger(wid),
    pageView(wid, query, "list"),
  ]);
  const cur = settings.baseCurrency;
  const money = (n: number) => formatMinor(n, cur);
  const today = todayInZone(settings.timezone);
  const active = ledger.commitments.filter((c) => c.status === "active");
  const views = active.map((c) => viewCommitment(ledger, c, today));
  const candidates = await loadCandidatesByIds(
    wid,
    active.flatMap((c) => (c.candidateId ? [c.candidateId] : [])),
  );
  const nameOf = (id: string | null) => candidates.find((c) => c.id === id)?.name ?? null;
  const direct = ledger.payments.filter((p) => p.budgetItemId !== null);
  const itemName = (id: string | null) => budget.items.find((i) => i.id === id)?.name ?? "A cost";
  const directNet = netPaid(direct);
  const costs = payableCosts(budget.items, budget.categories, ledger);

  const committed = views.reduce((s, v) => s + v.commitment.amountMinor, 0);
  const paid = views.reduce((s, v) => s + v.netPaidMinor, 0);
  const owed = views.reduce((s, v) => s + v.outstandingMinor, 0);
  const overdue = views.reduce((s, v) => s + v.schedule.overdueMinor, 0);

  return (
    <div className="space-y-6">
      <header className="workspace-page-summary space-y-2">
        <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
          Bookings and payments
        </h1>
        <p className="text-body-lg text-ink-muted">
          What you&apos;ve signed, what you&apos;ve paid, and what&apos;s still owed. Payments here
          are records you enter; the app never moves money. Amounts are in {cur}.
        </p>
        <p>
          <Link href={`${base}/plan/budget`} className={link}>
            Back to your budget
          </Link>
        </p>
      </header>

      <Card>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <Figure label="Committed" value={money(committed)} note="Active signed bookings only." />
          <Figure
            label="Paid so far"
            value={money(paid + directNet)}
            note="Payments minus refunds."
          />
          <Figure
            label="Still owed on bookings"
            value={money(owed)}
            note="Per booking, never below zero."
          />
          <Figure
            label="Past due on schedules"
            value={money(overdue)}
            note="The part of past due dates not yet covered by payments."
          />
        </dl>
      </Card>

      <section aria-labelledby="bookings" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="bookings" className="font-serif text-headline-sm">
            Your bookings
          </h2>
          {views.length > 0 && (
            <ViewToggle
              label="Bookings view"
              path={`${base}/plan/budget/bookings`}
              query={query}
              view={view}
            />
          )}
        </div>
        {views.length === 0 ? (
          <Card>
            <p className="text-body-md text-ink-muted">
              Nothing booked yet. Open a venue or vendor from{" "}
              <Link href={`${base}/discover`} className={link}>
                All saved
              </Link>{" "}
              and choose “Record a booking” once you&apos;ve signed.
            </p>
          </Card>
        ) : (
          <CollectionView
            view={view}
            label="Your bookings"
            titleLabel="Booking"
            headingLevel={3}
            testId="bookings-collection"
            sorting={{ path: `${base}/plan/budget/bookings`, query }}
            totals={{ amount: money(committed), paid: money(paid), owed: money(owed) }}
            columns={[
              { key: "vendor", label: "Vendor" },
              { key: "amount", label: "Committed", numeric: true },
              { key: "paid", label: "Paid", numeric: true },
              { key: "owed", label: "Owed", numeric: true },
              { key: "next", label: "Next payment" },
            ]}
            items={views.map((v) => {
              const next = v.schedule.rows.find((r) => r.status !== "covered");
              return {
                key: v.commitment.id,
                title: v.commitment.title,
                href: `${base}/plan/budget/bookings/${v.commitment.id}`,
                visual: <IconTile icon={Receipt} />,
                status: [
                  ...(v.overpaidMinor > 0
                    ? [{ tone: "pending" as const, label: `Overpaid by ${money(v.overpaidMinor)}` }]
                    : []),
                  ...(v.schedule.rows.some((r) => r.status === "overdue")
                    ? [{ tone: "pending" as const, label: "Past due" }]
                    : []),
                ],
                fields: [
                  {
                    key: "vendor",
                    icon: Store,
                    value: nameOf(v.commitment.candidateId) ?? "No vendor linked",
                  },
                  {
                    key: "amount",
                    value: money(v.commitment.amountMinor),
                    sort: v.commitment.amountMinor,
                  },
                  { key: "paid", value: money(v.netPaidMinor), sort: v.netPaidMinor },
                  { key: "owed", value: money(v.outstandingMinor), sort: v.outstandingMinor },
                  {
                    key: "next",
                    icon: CalendarClock,
                    sort: next?.dueOn ?? null,
                    value: next
                      ? `${money(next.amountMinor - next.coveredMinor)} due ${formatDateOnly(next.dueOn)}`
                      : v.schedule.state === "none"
                        ? "No payment schedule yet"
                        : "Schedule fully covered",
                  },
                ],
              };
            })}
          />
        )}
      </section>

      {(direct.length > 0 || (canEdit && costs.length > 0)) && (
        <section aria-labelledby="direct" className="space-y-4">
          <h2 id="direct" className="font-serif text-headline-sm">
            Payments on costs with no booking
          </h2>
          <p className="text-body-md text-ink-muted">
            For things you paid for without a contract, like a dress. A cost you later book
            can&apos;t have payments of its own, so void them first and record them on the booking.
          </p>
          {direct.length > 0 && (
            <Card>
              <ul className="divide-y divide-border-hairline">
                {direct.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 py-2"
                  >
                    <span className={p.voided ? "text-ink-muted line-through" : undefined}>
                      {itemName(p.budgetItemId)} · {formatDateOnly(p.paidOn as never)}
                      {p.kind === "refund" ? " · refund" : ""}
                      {p.voided && " · entered by mistake"}
                    </span>
                    <span className="font-semibold">
                      {p.kind === "refund" ? "−" : ""}
                      {money(p.amountMinor)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {canEdit && costs.length > 0 && (
            <Card>
              <CardTitle>Record a payment on a cost</CardTitle>
              <div className="mt-4">
                <PaymentForm
                  workspaceId={wid}
                  costs={costs}
                  currency={cur}
                  today={today}
                  idPrefix="direct"
                />
              </div>
            </Card>
          )}
        </section>
      )}
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="space-y-1">
      <dt className="text-label-lg text-ink-muted">{label}</dt>
      <dd className="font-serif text-headline-sm">{value}</dd>
      {note && <dd className="text-body-sm text-ink-muted">{note}</dd>}
    </div>
  );
}
