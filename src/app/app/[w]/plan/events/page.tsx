import type { Metadata } from "next";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { CalendarDays, MapPin, Users } from "lucide-react";
import { type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { CollectionView, DateTile, type CollectionItem } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { TrayButton } from "@/components/ui/tray";
import type { EventDemand } from "@/domain/events/demand";
import { todayInZone } from "@/domain/dates/date-only";
import { eventCountdown } from "@/domain/events/countdown";
import { formatEventDate, formatEventDateShort } from "@/domain/events/event";
import { listTimeZones } from "@/domain/wedding/settings";
import { EventForm } from "@/features/events/event-forms";
import { EventSummaryCard } from "@/features/events/event-summary-card";
import { kindLabel } from "@/features/timeline/format";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventDemand } from "@/server/events/demand";
import { loadEventLocations } from "@/server/events/location";
import { loadEventLabels } from "@/server/timeline/queries";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Events" };

/** Where the event's replies stand, in words; colour is never the only signal. */
function replyStatus(counts: EventDemand): { tone: BadgeTone; label: string } {
  if (counts.invited === 0) return { tone: "neutral", label: "No guests yet" };
  if (counts.waiting > 0) return { tone: "pending", label: `${counts.waiting} waiting` };
  return { tone: "confirmed", label: "All replied" };
}

/** Attending, still waiting (only when someone is) and the number to plan for. */
function guestLine(counts: EventDemand): string {
  return [
    `${counts.yes} attending`,
    counts.waiting > 0 ? `${counts.waiting} waiting` : null,
    `planning for ${counts.planningNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Every wedding event as a card, like the Seating and Meals indexes; each opens the event page
 * and links straight to its seating and meals for people who can use them. */
export default async function EventsPage({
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
  const canSeat = hasCapability(access, "seating.manage");
  const today = todayInZone(access.wedding.timezone);
  const [events, demand, locations] = await Promise.all([
    loadEventLabels(wid),
    loadEventDemand(wid, {
      canManageGuests: canManage,
      shareGuestTotals: access.wedding.shareGuestTotals,
    }),
    loadEventLocations(wid),
  ]);
  const view = await pageView(wid, query, "grid");

  return (
    <div className={view === "table" ? "space-y-5" : "max-w-5xl space-y-5"}>
      <WorkspacePageHeading
        title="Events"
        description="Each event’s venue, guests, meals, seating, agenda and budget."
        actions={
          canManage && (
            <TrayButton
              label="Add an event"
              title="Add an event"
              description="Such as your ceremony or reception. Guests are invited to each event separately."
            >
              <EventForm
                workspaceId={wid}
                submitLabel="Add event"
                weddingZone={access.wedding.timezone}
                timeZones={listTimeZones()}
              />
            </TrayButton>
          )
        }
      />

      {events.length === 0 ? (
        <Card className="space-y-2">
          <CardTitle>No events yet</CardTitle>
          <p className="text-body-md text-ink-muted">
            {canManage
              ? "Add your first event, such as the ceremony or reception, to start inviting guests."
              : "The owner or a partner can add them."}
          </p>
        </Card>
      ) : (
        <section aria-label="Your events" className="space-y-3">
          <div className="flex justify-end">
            <ViewToggle
              label="Events view"
              path={`${base}/plan/events`}
              query={query}
              view={view}
            />
          </div>
          {view === "grid" ? (
            <ul className="grid gap-4 md:grid-cols-2" data-testid="events-index">
              {events.map((event) => {
                const counts = demand.byEvent.get(event.id);
                const place = locations.get(event.id);
                const eventPath = `${base}/plan/events/${event.id}`;
                const links = [
                  ...(canSeat ? [{ href: `${eventPath}/seating`, label: "Seating" }] : []),
                  ...(demand.visible ? [{ href: `${eventPath}/meals`, label: "Meals" }] : []),
                ];
                return (
                  <EventSummaryCard
                    key={event.id}
                    name={event.name}
                    kind={kindLabel(event.kind)}
                    localDate={event.localDate}
                    today={today}
                    status={counts ? replyStatus(counts) : null}
                    primary={{ href: eventPath, label: "Open the event page" }}
                    links={links}
                  >
                    <ul className="space-y-1.5 text-body-md">
                      <li className="flex items-start gap-2">
                        <MapPin
                          aria-hidden="true"
                          className="mt-0.5 size-4 shrink-0 text-ink-muted"
                        />
                        <span className="sr-only">Venue: </span>
                        <span className={place ? "wrap-anywhere" : "text-ink-muted"}>
                          {place
                            ? [place.venue.name, place.space?.name].filter(Boolean).join(" · ")
                            : "Venue not chosen yet"}
                        </span>
                      </li>
                      {counts && (
                        <li className="flex items-start gap-2" data-testid="event-card-counts">
                          <Users
                            aria-hidden="true"
                            className="mt-0.5 size-4 shrink-0 text-ink-muted"
                          />
                          <span className="sr-only">Guests: </span>
                          <span>{guestLine(counts)}</span>
                        </li>
                      )}
                    </ul>
                  </EventSummaryCard>
                );
              })}
            </ul>
          ) : (
            <CollectionView
              view={view}
              label="Events"
              titleLabel="Event"
              testId="events-index"
              sorting={{ path: `${base}/plan/events`, query }}
              columns={[
                { key: "date", label: "Date" },
                { key: "venue", label: "Venue" },
                { key: "attending", label: "Attending", numeric: true },
                { key: "waiting", label: "Waiting", numeric: true },
                { key: "planning", label: "Planning for", numeric: true },
              ]}
              items={events.map((event): CollectionItem => {
                const counts = demand.byEvent.get(event.id);
                const place = locations.get(event.id);
                const eventPath = `${base}/plan/events/${event.id}`;
                const status = counts ? replyStatus(counts) : null;
                const kind = kindLabel(event.kind);
                return {
                  key: event.id,
                  title: event.name,
                  href: eventPath,
                  visual: <DateTile localDate={event.localDate} />,
                  subtitle: kind.toLowerCase() !== event.name.toLowerCase() ? kind : null,
                  status: status ? [status] : [],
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
                      key: "venue",
                      icon: MapPin,
                      value: place
                        ? [place.venue.name, place.space?.name].filter(Boolean).join(" · ")
                        : "Not chosen yet",
                    },
                    {
                      key: "guests",
                      icon: Users,
                      value: counts ? guestLine(counts) : null,
                      testId: "event-card-counts",
                    },
                    { key: "attending", value: counts?.yes ?? null, tableOnly: true },
                    { key: "waiting", value: counts?.waiting ?? null, tableOnly: true },
                    { key: "planning", value: counts?.planningNumber ?? null, tableOnly: true },
                  ],
                  actions: (
                    <>
                      {canSeat && (
                        <ButtonLink href={`${eventPath}/seating`} variant="quiet" size="sm">
                          Seating<span className="sr-only"> for {event.name}</span>
                        </ButtonLink>
                      )}
                      {demand.visible && (
                        <ButtonLink href={`${eventPath}/meals`} variant="quiet" size="sm">
                          Meals<span className="sr-only"> for {event.name}</span>
                        </ButtonLink>
                      )}
                    </>
                  ),
                };
              })}
            />
          )}
        </section>
      )}
    </div>
  );
}
