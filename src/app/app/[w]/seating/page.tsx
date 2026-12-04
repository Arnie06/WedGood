import type { Metadata } from "next";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Armchair, CalendarDays } from "lucide-react";
import { type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { CollectionView, DateTile, type CollectionItem } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { todayInZone, type DateOnly } from "@/domain/dates/date-only";
import type { ListView } from "@/domain/display/view";
import { eventCountdown } from "@/domain/events/countdown";
import { formatEventDate, formatEventDateShort } from "@/domain/events/event";
import { buildSeatingPlan, snapshotState } from "@/domain/seating/plan";
import { seatingProgress } from "@/domain/seating/progress";
import { EventSummaryCard } from "@/features/events/event-summary-card";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadSeating, loadSeatingLayouts } from "@/server/seating/queries";
import { loadEventLabels } from "@/server/timeline/queries";
import { pageView } from "@/server/display/view";

const COLUMNS = [
  { key: "date", label: "Date" },
  { key: "seated", label: "Seated", numeric: true },
  { key: "attending", label: "Attending", numeric: true },
  { key: "toSeat", label: "To seat", numeric: true },
  { key: "tables", label: "Tables", numeric: true },
];

type Counts = { seated: number; attending: number; toSeat: number; tables: number };

type EventLabel = { id: string; name: string; localDate: string | null };

/** One event as a table row, list row or card outside the usual card grid. */
function seatingItem(
  event: EventLabel,
  today: DateOnly,
  status: { tone: BadgeTone; label: string },
  primary: { href: string; label: string },
  eventPath: string,
  progress: string | null,
  counts: Counts | null,
): CollectionItem {
  return {
    key: event.id,
    title: event.name,
    href: primary.href,
    visual: <DateTile localDate={event.localDate} />,
    status: [status],
    fields: [
      {
        key: "date",
        icon: CalendarDays,
        sort: event.localDate,
        tableValue: formatEventDateShort(event.localDate) ?? "To be decided",
        value: [
          formatEventDate(event.localDate) ?? "Date to be decided",
          eventCountdown(event.localDate, today),
        ]
          .filter(Boolean)
          .join(" · "),
      },
      {
        key: "progress",
        icon: Armchair,
        value: progress,
        testId: progress ? "seating-progress" : undefined,
      },
      { key: "seated", value: counts?.seated ?? null, tableOnly: true },
      { key: "attending", value: counts?.attending ?? null, tableOnly: true },
      { key: "toSeat", value: counts?.toSeat ?? null, tableOnly: true },
      { key: "tables", value: counts?.tables ?? null, tableOnly: true },
    ],
    tableActions: (
      <ButtonLink href={primary.href} variant="quiet" size="sm">
        {primary.label}
        <span className="sr-only"> for {event.name}</span>
      </ButtonLink>
    ),
    actions: (
      <>
        <ButtonLink href={primary.href} variant="quiet" size="sm">
          {primary.label}
          <span className="sr-only"> for {event.name}</span>
        </ButtonLink>
        <ButtonLink href={eventPath} variant="quiet" size="sm">
          Event page<span className="sr-only"> for {event.name}</span>
        </ButtonLink>
      </>
    ),
  };
}

export const metadata: Metadata = { title: "Seating" };

/**
 * Every event's seating chart and how far along it is. Counts come from the same plan builder as
 * the chart itself, so the card and the chart never disagree. Events without a chart are listed
 * after, each with a way to start one.
 */
export default async function SeatingIndexPage({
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
  if (!hasCapability(access, "seating.manage")) {
    return (
      <div className="max-w-3xl space-y-4">
        <WorkspacePageHeading title="Seating" />
        <Card>
          <p className="text-body-md">
            Seating shows guest names and answers. The owner and partner can open it, along with
            planners they have given seating access.
          </p>
        </Card>
      </div>
    );
  }

  const [events, layouts] = await Promise.all([loadEventLabels(wid), loadSeatingLayouts(wid)]);
  const started = events.filter((event) => layouts.has(event.id));
  const notStarted = events.filter((event) => !layouts.has(event.id));
  // A wedding has a handful of events; one plan read each keeps the counts exactly the chart's.
  const charts = await Promise.all(
    started.map(async (event) => {
      const data = await loadSeating(wid, event.id, { details: false });
      if (!data?.layout) return null;
      const plan = buildSeatingPlan({
        guests: data.guests,
        members: data.members,
        tables: data.tables,
        assignments: data.assignments,
        meals: data.meals,
        allowTentative: data.layout.allowTentative,
      });
      const progress = seatingProgress({
        state: snapshotState(data.layout),
        totals: plan.totals,
        tableCount: data.tables.length,
      });
      const counts: Counts = {
        seated: plan.totals.confirmedSeated,
        attending: plan.totals.accepted,
        toSeat: plan.totals.unassignedAccepted,
        tables: data.tables.length,
      };
      return { event, progress, counts };
    }),
  );
  const today = todayInZone(access.wedding.timezone);
  const view: ListView = await pageView(wid, query, "grid");
  const chartItems = charts.flatMap((chart) =>
    chart
      ? [
          seatingItem(
            chart.event,
            today,
            { tone: chart.progress.tone, label: chart.progress.label },
            {
              href: `${base}/plan/events/${chart.event.id}/seating`,
              label: "Open the seating plan",
            },
            `${base}/plan/events/${chart.event.id}`,
            chart.progress.summary,
            chart.counts,
          ),
        ]
      : [],
  );
  const startItems = notStarted.map((event) =>
    seatingItem(
      event,
      today,
      { tone: "neutral", label: "Not started" },
      { href: `${base}/plan/events/${event.id}/seating`, label: "Start a seating chart" },
      `${base}/plan/events/${event.id}`,
      null,
      null,
    ),
  );

  return (
    <div className={view === "table" ? "space-y-6" : "max-w-5xl space-y-6"}>
      <WorkspacePageHeading
        title="Seating"
        description="Every event’s seating chart and who still needs a seat."
        actions={
          <ButtonLink href={`${base}/plan/events`} variant="outline" size="sm">
            View events
          </ButtonLink>
        }
      />
      {events.length > 0 && (
        <div className="flex justify-end">
          <ViewToggle label="Seating view" path={`${base}/seating`} query={query} view={view} />
        </div>
      )}
      {view === "table" && events.length > 0 ? (
        // One sortable run: events without a chart are rows too, marked "Not started".
        <CollectionView
          view="table"
          label="Seating charts"
          titleLabel="Event"
          testId="seating-index"
          sorting={{ path: `${base}/seating`, query }}
          columns={COLUMNS}
          items={[...chartItems, ...startItems]}
        />
      ) : started.length === 0 ? (
        <Card className="space-y-2">
          <CardTitle>No seating charts yet</CardTitle>
          <p className="text-body-md text-ink-muted">
            {events.length === 0
              ? "Add an event, such as the reception, then start its seating chart."
              : "Start a chart for any event below."}
          </p>
        </Card>
      ) : view !== "grid" ? (
        <CollectionView
          view={view}
          label="Seating charts"
          titleLabel="Event"
          testId="seating-index"
          columns={COLUMNS}
          items={chartItems}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2" data-testid="seating-index">
          {charts.map((chart) => {
            if (!chart) return null;
            const { event, progress } = chart;
            const eventPath = `${base}/plan/events/${event.id}`;
            return (
              <EventSummaryCard
                key={event.id}
                name={event.name}
                localDate={event.localDate}
                today={today}
                status={{ tone: progress.tone, label: progress.label }}
                primary={{ href: `${eventPath}/seating`, label: "Open the seating plan" }}
                links={[{ href: eventPath, label: "Event page" }]}
              >
                <p className="text-body-md" data-testid="seating-progress">
                  {progress.summary}
                </p>
              </EventSummaryCard>
            );
          })}
        </ul>
      )}
      {notStarted.length > 0 && view !== "table" && (
        <section aria-labelledby="no-seating-heading" className="space-y-3">
          <h2 id="no-seating-heading" className="text-label-lg font-semibold">
            Events without a seating chart
          </h2>
          {view !== "grid" ? (
            <CollectionView
              view={view}
              label="Events without a seating chart"
              titleLabel="Event"
              headingLevel={3}
              testId="events-without-seating"
              columns={COLUMNS}
              items={startItems}
            />
          ) : (
            <ul className="grid gap-4 md:grid-cols-2" data-testid="events-without-seating">
              {notStarted.map((event) => (
                <EventSummaryCard
                  key={event.id}
                  name={event.name}
                  localDate={event.localDate}
                  today={today}
                  status={{ tone: "neutral", label: "Not started" }}
                  primary={{
                    href: `${base}/plan/events/${event.id}/seating`,
                    label: "Start a seating chart",
                  }}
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
