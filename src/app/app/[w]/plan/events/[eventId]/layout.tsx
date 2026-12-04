import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TrayButton } from "@/components/ui/tray";
import { forEvent } from "@/domain/attention/attention";
import { formatEventDate } from "@/domain/events/event";
import { capacityFit, effectiveCapacity } from "@/domain/events/location";
import { buildReplyStrip, replyByLabel } from "@/domain/home/reply-strip";
import { listTimeZones } from "@/domain/wedding/settings";
import { AttentionList } from "@/features/attention/attention-list";
import { RelatedTasks } from "@/features/plan/related-tasks";
import { loadTasks } from "@/server/plan/queries";
import { EventForm } from "@/features/events/event-forms";
import { EVENT_TABS } from "@/features/events/event-tab-list";
import { EventTabNav } from "@/features/events/event-tabs";
import { ZonedDate } from "@/features/events/zoned-date";
import { kindLabel, rangeLabel, zoneName } from "@/features/timeline/format";
import { loadAttention } from "@/server/attention/queries";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventDemand } from "@/server/events/demand";
import { loadEventLocations } from "@/server/events/location";
import { loadEventRecords } from "@/server/events/queries";
import { loadReplyDeadlines } from "@/server/events/reply-dates";
import { shuttlesEnabled } from "@/server/shuttles/flag";
import { loadEventLabels, loadTimeline } from "@/server/timeline/queries";
import { loadWeddingSettings } from "@/server/workspace/queries";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The event page: a header card with the event's key facts, then its sections as tabs. Each section
 * is a child route, so switching tabs swaps only the panel below and the header stays in place.
 * Server actions revalidate the whole workspace layout, so the header's counts follow any change.
 */
export default async function EventLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ w: string; eventId: string }>;
}) {
  const { w, eventId } = await params;
  const access = await requireWorkspace(w);
  if (!UUID.test(eventId)) notFound();
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const eventPath = `${base}/plan/events/${eventId}`;
  const canManage = hasCapability(access, "guests.manage");

  const about = { kind: "event", id: eventId.toLowerCase() } as const;
  const [labels, records, demand, items, settings, locations, attention, replyDeadlines, todos] =
    await Promise.all([
      loadEventLabels(wid),
      // Capacity, planned attendance and planning settings are manager-only.
      canManage ? loadEventRecords(wid) : Promise.resolve([]),
      loadEventDemand(wid, {
        canManageGuests: canManage,
        shareGuestTotals: access.wedding.shareGuestTotals,
      }),
      loadTimeline(wid, eventId),
      loadWeddingSettings(wid),
      loadEventLocations(wid),
      loadAttention(access, access.wedding.timezone),
      // Invitations are owner and partner only (RLS); anyone else gets no dates.
      canManage ? loadReplyDeadlines(wid) : Promise.resolve(new Map<string, readonly string[]>()),
      loadTasks(wid, about),
    ]);
  const openTodos = todos.filter((t) => t.status === "open").length;
  const label = labels.find((e) => e.id === eventId);
  if (!label) notFound();
  const record = records.find((e) => e.id === eventId) ?? null;
  const counts = demand.byEvent.get(eventId) ?? null;
  const date = formatEventDate(label.localDate);
  const tz = label.effectiveTimeZone;

  // The time frame is read from the agenda: its first start to its last end, in the event's zone.
  const scheduled = items.filter((i) => i.status === "scheduled");
  const first = scheduled[0];
  const lastEnd = scheduled.reduce<string | null>((latest, i) => {
    const end = i.endsAt ?? i.startsAt;
    return latest === null || Date.parse(end) > Date.parse(latest) ? end : latest;
  }, null);
  const timeFrame = first
    ? `${rangeLabel(first.startsAt, lastEnd === first.startsAt ? null : lastEnd, tz)} ${zoneName(tz, new Date(first.startsAt))}`
    : null;

  const place = locations.get(eventId) ?? null;
  const capacity = effectiveCapacity({
    eventCapacity: record?.capacity ?? null,
    eventKind: label.kind,
    venue: place
      ? {
          seatedCapacity: place.venue.seatedCapacity,
          ceremonyCapacity: place.venue.ceremonyCapacity,
          archived: place.venue.archived,
        }
      : null,
    space: place?.space
      ? { seatedCapacity: place.space.seatedCapacity, archived: place.space.archived }
      : null,
  });
  const planning = counts && counts.invited > 0 ? counts.planningNumber : null;
  const fit = capacityFit(planning, capacity);

  const replyRow = counts
    ? buildReplyStrip(
        [{ id: eventId, name: label.name, localDate: label.localDate, timeZone: tz }],
        demand.byEvent,
        replyDeadlines,
        new Date(),
      ).rows[0]
    : undefined;
  const replyBy = replyRow?.nextReplyBy && replyByLabel(replyRow) ? replyRow : null;
  const eventAttention = forEvent(attention.visible, eventId);

  const subtitle = [
    // Don't repeat the kind when the event is simply named after it.
    kindLabel(label.kind).toLowerCase() === label.name.toLowerCase() ? null : kindLabel(label.kind),
    record?.invitationsFinal ? "Guest list final" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const facts: { term: string; detail: ReactNode; testId: string }[] = [
    { term: "Date", detail: date ?? "Not set yet", testId: "fact-date" },
    {
      term: "Time",
      detail: timeFrame ?? <span className="text-ink-muted">Set by the agenda</span>,
      testId: "fact-time",
    },
    {
      term: "Venue",
      detail: place ? (
        [place.venue.name, place.space?.name].filter(Boolean).join(" · ")
      ) : (
        <span className="text-ink-muted">Not chosen yet</span>
      ),
      testId: "fact-venue",
    },
    ...(record
      ? [
          {
            term: "Planned attendance",
            detail:
              record.targetAttendance !== null ? (
                String(record.targetAttendance)
              ) : (
                <span className="text-ink-muted">Not set</span>
              ),
            testId: "fact-target",
          },
        ]
      : []),
    ...(counts
      ? [
          {
            term: "RSVPs",
            detail:
              counts.invited === 0 ? (
                <span className="text-ink-muted">No one invited yet</span>
              ) : (
                <>
                  {counts.yes} attending · {counts.waiting} waiting · {counts.no} not attending
                  <span className="block text-body-sm text-ink-muted">
                    of {counts.invited} invited
                    {replyBy && (
                      <>
                        {" "}
                        · {replyByLabel(replyBy)}{" "}
                        <ZonedDate iso={replyBy.nextReplyBy!} timeZone={tz} month="short" />
                      </>
                    )}
                  </span>
                </>
              ),
            testId: "fact-rsvps",
          },
          {
            term: "Planning for",
            detail: (
              <>
                {counts.planningNumber} {counts.planningNumber === 1 ? "person" : "people"}
                {capacity !== null && (
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-body-sm text-ink-muted">
                    room for {capacity.value}
                    {planning !== null && (
                      <Badge tone={fit.state === "short" ? "pending" : "confirmed"}>
                        {fit.state === "short" ? "Short" : "Fits"}
                      </Badge>
                    )}
                  </span>
                )}
              </>
            ),
            testId: "fact-planning",
          },
        ]
      : [
          {
            term: "RSVPs",
            detail: <span className="text-ink-muted">Totals not shared with you</span>,
            testId: "fact-rsvps",
          },
        ]),
  ];

  const tabs =
    shuttlesEnabled() && canManage
      ? [...EVENT_TABS, { segment: "shuttles", label: "Shuttles" }]
      : EVENT_TABS;

  return (
    <div className="max-w-5xl space-y-5" data-testid="event-page">
      <Card as="div" className="space-y-5" data-testid="event-header">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
              {label.name}
            </h1>
            {subtitle && <p className="text-body-lg text-ink-muted">{subtitle}</p>}
          </div>
          {record && (
            <TrayButton
              label="Edit event"
              variant="outline"
              size="sm"
              title="Edit event"
              description={record.name}
            >
              <EventForm
                workspaceId={wid}
                event={{ id: record.id, version: record.version }}
                initial={{
                  name: record.name,
                  kind: record.kind,
                  localDate: record.localDate ?? "",
                  targetAttendance:
                    record.targetAttendance === null ? "" : String(record.targetAttendance),
                  capacity: record.capacity === null ? "" : String(record.capacity),
                  planningBasis: record.planningBasis,
                  planOpenPlusOnes: record.planOpenPlusOnes ? "true" : "",
                  invitationsFinal: record.invitationsFinal ? "true" : "",
                  timeZone: record.timeZone ?? "",
                }}
                submitLabel="Save event"
                weddingZone={settings.timezone}
                timeZones={listTimeZones()}
                agenda={
                  first
                    ? { count: scheduled.length, title: first.title, startsAt: first.startsAt }
                    : null
                }
              />
            </TrayButton>
          )}
        </div>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 min-[400px]:grid-cols-2 lg:grid-cols-3">
          {facts.map((f) => (
            <div key={f.term} className="min-w-0" data-testid={f.testId}>
              <dt className="text-label-md font-semibold text-ink-muted uppercase">{f.term}</dt>
              <dd className="text-body-md wrap-anywhere">{f.detail}</dd>
            </div>
          ))}
        </dl>

        {eventAttention.length > 0 && (
          <details
            className="rounded-control border border-border-hairline px-4"
            data-testid="event-attention"
          >
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
              <Badge tone="pending">{eventAttention.length}</Badge>
              {eventAttention.length === 1 ? "Thing needs attention" : "Things need attention"}
            </summary>
            <div className="pb-4">
              <AttentionList
                items={eventAttention}
                base={base}
                workspaceId={wid}
                canAct={attention.canAct}
                testId="event-attention-list"
              />
            </div>
          </details>
        )}
        <details
          className="rounded-control border border-border-hairline px-4"
          data-testid="event-todos"
        >
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
            {openTodos > 0 && <Badge tone="neutral">{openTodos}</Badge>}
            {openTodos === 0
              ? "To-dos for this event"
              : openTodos === 1
                ? "To-do for this event"
                : "To-dos for this event"}
          </summary>
          <div className="pb-4">
            <RelatedTasks
              access={access}
              about={about}
              name={label.name}
              group="Events"
              showHeading={false}
              tasks={todos}
            />
          </div>
        </details>
      </Card>

      <EventTabNav eventPath={eventPath} eventName={label.name} tabs={tabs} />

      <div data-testid="event-panel">{children}</div>
    </div>
  );
}
