import type { Metadata } from "next";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { CalendarDays, Users, Utensils } from "lucide-react";
import { type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { CollectionView, DateTile, type CollectionItem } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { todayInZone, type DateOnly } from "@/domain/dates/date-only";
import { eventCountdown } from "@/domain/events/countdown";
import { formatEventDate, formatEventDateShort } from "@/domain/events/event";
import { TotalsHidden } from "@/features/events/count-strip";
import { CountList, EventSummaryCard } from "@/features/events/event-summary-card";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventDemand } from "@/server/events/demand";
import { loadEventLabels } from "@/server/timeline/queries";
import { pageView } from "@/server/display/view";

const COLUMNS = [
  { key: "date", label: "Date" },
  { key: "attending", label: "Attending", numeric: true },
  { key: "noChoice", label: "Not chosen", numeric: true },
  { key: "meals", label: "Meal choices", wrap: true },
];

const dateLine = (localDate: string | null, today: DateOnly) =>
  [formatEventDate(localDate) ?? "Date to be decided", eventCountdown(localDate, today)]
    .filter(Boolean)
    .join(" · ");

export const metadata: Metadata = { title: "Meals" };

/** Every event's meal plan across the wedding, like the Seating index. Meals are set up per event. */
export default async function MealsIndexPage({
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
  const canManage = hasCapability(access, "guests.manage");

  const [events, demand] = await Promise.all([
    loadEventLabels(wid),
    loadEventDemand(wid, {
      canManageGuests: canManage,
      shareGuestTotals: access.wedding.shareGuestTotals,
    }),
  ]);

  if (!demand.visible) {
    return (
      <div className="max-w-3xl space-y-4">
        <WorkspacePageHeading title="Meals" />
        <Card>
          <TotalsHidden />
        </Card>
      </div>
    );
  }

  const planned = events.flatMap((event) => {
    const counts = demand.byEvent.get(event.id);
    return counts && counts.meals.length > 0 ? [{ event, counts }] : [];
  });
  const unplanned = events.filter((e) => !planned.some((p) => p.event.id === e.id));
  const today = todayInZone(access.wedding.timezone);
  const view = await pageView(wid, query, "grid");
  const mealRows = (
    counts: (typeof planned)[number]["counts"],
  ): { key: string; label: string; value: number; muted?: boolean }[] => [
    ...counts.meals
      .filter((m) => m.active || m.count > 0)
      .map((m) => ({
        key: m.id,
        label: m.active ? m.name : `${m.name} (no longer offered)`,
        value: m.count,
      })),
    // Always adds up to the number attending.
    ...(counts.yesWithoutMeal > 0
      ? [{ key: "none", label: "Not chosen yet", value: counts.yesWithoutMeal, muted: true }]
      : []),
  ];
  const mealStatus = (
    counts: (typeof planned)[number]["counts"],
  ): { tone: BadgeTone; label: string } =>
    counts.yes === 0
      ? { tone: "neutral", label: "Waiting for replies" }
      : counts.yesWithoutMeal > 0
        ? { tone: "pending", label: `${counts.yesWithoutMeal} to choose` }
        : { tone: "confirmed", label: "All chosen" };

  const plannedItems = planned.map(({ event, counts }): CollectionItem => {
    const status = mealStatus(counts);
    const eventPath = `${base}/plan/events/${event.id}`;
    const href = canManage ? `${eventPath}/meals` : eventPath;
    return {
      key: event.id,
      title: event.name,
      href,
      visual: <DateTile localDate={event.localDate} />,
      status: [status],
      fields: [
        {
          key: "date",
          icon: CalendarDays,
          sort: event.localDate,
          tableValue: formatEventDateShort(event.localDate) ?? "To be decided",
          value: dateLine(event.localDate, today),
        },
        { key: "attending", icon: Users, value: counts.yes },
        { key: "noChoice", value: counts.yesWithoutMeal, tableOnly: true },
        {
          key: "meals",
          icon: Utensils,
          testId: "meal-totals",
          value: (
            <span className="inline-flex flex-wrap gap-x-3">
              {mealRows(counts).map((r) => (
                <span key={r.key} className={r.muted ? "text-ink-muted" : undefined}>
                  {r.label}: <span className="font-semibold tabular-nums">{r.value}</span>
                </span>
              ))}
            </span>
          ),
        },
      ],
      tableActions: canManage ? (
        <ButtonLink href={`${eventPath}/meals`} variant="quiet" size="sm">
          Meal plan<span className="sr-only"> for {event.name}</span>
        </ButtonLink>
      ) : null,
      actions: (
        <>
          {canManage && (
            <ButtonLink href={`${eventPath}/meals`} variant="quiet" size="sm">
              Open the meal plan<span className="sr-only"> for {event.name}</span>
            </ButtonLink>
          )}
          <ButtonLink href={eventPath} variant="quiet" size="sm">
            Event page<span className="sr-only"> for {event.name}</span>
          </ButtonLink>
        </>
      ),
    };
  });
  const unplannedItems: CollectionItem[] = unplanned.map((event) => ({
    key: event.id,
    title: event.name,
    href: `${base}/plan/events/${event.id}/meals`,
    visual: <DateTile localDate={event.localDate} />,
    status: [{ tone: "neutral" as const, label: "Not set up" }],
    fields: [
      {
        key: "date",
        icon: CalendarDays,
        sort: event.localDate,
        tableValue: formatEventDateShort(event.localDate) ?? "To be decided",
        value: dateLine(event.localDate, today),
      },
    ],
    tableActions: (
      <ButtonLink href={`${base}/plan/events/${event.id}/meals`} variant="quiet" size="sm">
        Set up<span className="sr-only"> meals for {event.name}</span>
      </ButtonLink>
    ),
    actions: (
      <>
        <ButtonLink href={`${base}/plan/events/${event.id}/meals`} variant="quiet" size="sm">
          Set up meals<span className="sr-only"> for {event.name}</span>
        </ButtonLink>
        <ButtonLink href={`${base}/plan/events/${event.id}`} variant="quiet" size="sm">
          Event page<span className="sr-only"> for {event.name}</span>
        </ButtonLink>
      </>
    ),
  }));

  return (
    <div className={view === "table" ? "space-y-5" : "max-w-5xl space-y-5"}>
      <WorkspacePageHeading
        title="Meals"
        description="Every event’s meal choices in one place. Set up meals on each event; guests pick one on their RSVP."
        actions={
          <ButtonLink href={`${base}/plan/events`} variant="outline" size="sm">
            View events
          </ButtonLink>
        }
      />
      {events.length > 0 && (
        <div className="flex justify-end">
          <ViewToggle label="Meals view" path={`${base}/plan/meals`} query={query} view={view} />
        </div>
      )}
      {view === "table" && events.length > 0 ? (
        // One sortable run: events without meal choices are rows too, marked "Not set up".
        <CollectionView
          view="table"
          label="Meal plans"
          titleLabel="Event"
          testId="meals-index"
          sorting={{ path: `${base}/plan/meals`, query }}
          columns={COLUMNS}
          items={[...plannedItems, ...(canManage ? unplannedItems : [])]}
        />
      ) : planned.length === 0 ? (
        <Card className="space-y-2">
          <CardTitle>No meal plans yet</CardTitle>
          <p className="text-body-md text-ink-muted">
            {events.length === 0
              ? "Add an event, such as the reception, then set up its meal choices."
              : "Open an event and add its meal choices in the Meals section."}
          </p>
        </Card>
      ) : view !== "grid" ? (
        <CollectionView
          view={view}
          label="Meal plans"
          titleLabel="Event"
          testId="meals-index"
          columns={COLUMNS}
          items={plannedItems}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2" data-testid="meals-index">
          {planned.map(({ event, counts }) => {
            const status = mealStatus(counts);
            const rows = mealRows(counts);
            const eventPath = `${base}/plan/events/${event.id}`;
            return (
              <EventSummaryCard
                key={event.id}
                name={event.name}
                localDate={event.localDate}
                today={today}
                status={status}
                primary={
                  canManage ? { href: `${eventPath}/meals`, label: "Open the meal plan" } : null
                }
                links={[{ href: eventPath, label: "Event page" }]}
              >
                <p className="text-body-md text-ink-muted">{counts.yes} attending</p>
                <CountList rows={rows} testId="meal-totals" />
              </EventSummaryCard>
            );
          })}
        </ul>
      )}
      {canManage && unplanned.length > 0 && view !== "table" && (
        <section aria-labelledby="no-meals-heading" className="space-y-3">
          <h2 id="no-meals-heading" className="text-label-lg font-semibold">
            Events without meal choices
          </h2>
          {view !== "grid" ? (
            <CollectionView
              view={view}
              label="Events without meal choices"
              titleLabel="Event"
              headingLevel={3}
              testId="events-without-meals"
              columns={COLUMNS}
              items={unplannedItems}
            />
          ) : (
            <ul className="grid gap-4 md:grid-cols-2" data-testid="events-without-meals">
              {unplanned.map((event) => (
                <EventSummaryCard
                  key={event.id}
                  name={event.name}
                  localDate={event.localDate}
                  today={today}
                  status={{ tone: "neutral", label: "Not set up" }}
                  primary={{ href: `${base}/plan/events/${event.id}/meals`, label: "Set up meals" }}
                  links={[{ href: `${base}/plan/events/${event.id}`, label: "Event page" }]}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
