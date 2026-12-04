import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Card, CardTitle } from "@/components/ui/card";
import { TrayButton } from "@/components/ui/tray";
import { todayInZone } from "@/domain/dates/date-only";
import { CountStrip, TotalsHidden } from "@/features/events/count-strip";
import { EventRosterList } from "@/features/events/event-roster-list";
import { InviteForm } from "@/features/events/event-forms";
import { zoneLabel } from "@/features/events/reply-by";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventDemand } from "@/server/events/demand";
import { effectiveCapacity } from "@/domain/events/location";
import { loadEventLocations } from "@/server/events/location";
import { loadEventRecords } from "@/server/events/queries";
import { loadEventRoster } from "@/server/events/roster";
import { loadEventLabels } from "@/server/timeline/queries";

export const metadata: Metadata = { title: "Event guest list" };

/**
 * The event's Guests tab: reply counts, then who is invited. The roster shows names and answers, so it
 * is for people who manage guests; others see the totals when the owner shares them.
 */
export default async function EventGuestListPage({
  params,
}: {
  params: Promise<{ w: string; eventId: string }>;
}) {
  const { w, eventId } = await params;
  const access = await requireWorkspace(w);
  if (!z.uuid().safeParse(eventId).success) notFound();
  const id = access.wedding.id;
  const base = `/app/${id}`;
  const canManage = hasCapability(access, "guests.manage");
  const [labels, demand, records, locations] = await Promise.all([
    loadEventLabels(id),
    loadEventDemand(id, {
      canManageGuests: canManage,
      shareGuestTotals: access.wedding.shareGuestTotals,
    }),
    canManage ? loadEventRecords(id) : Promise.resolve([]),
    loadEventLocations(id),
  ]);
  const event = labels.find((row) => row.id === eventId);
  if (!event) notFound();
  const counts = demand.byEvent.get(eventId) ?? null;
  const record = records.find((e) => e.id === eventId) ?? null;
  const place = locations.get(eventId) ?? null;
  const capacity = effectiveCapacity({
    eventCapacity: record?.capacity ?? null,
    eventKind: event.kind,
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

  const responses = (
    <Card as="section" aria-labelledby="who-heading" className="space-y-4">
      <CardTitle id="who-heading">Responses</CardTitle>
      {counts ? (
        <CountStrip demand={counts} eventName={event.name} capacity={capacity?.value ?? null} />
      ) : (
        <TotalsHidden />
      )}
    </Card>
  );

  if (!canManage) return <div className="max-w-4xl space-y-5">{responses}</div>;

  const { roster, available, households, masterCount } = await loadEventRoster(id, eventId);
  const now = new Date();
  const defaultExpires = todayInZone(
    event.effectiveTimeZone,
    new Date(now.getTime() + 120 * 86_400_000),
  );

  return (
    <div className="max-w-4xl space-y-5">
      {responses}
      <section aria-labelledby="roster-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="roster-heading" className="font-serif text-headline-sm">
            {event.name} guest list
          </h2>
          {masterCount > 0 && (
            <TrayButton label="Add guests" size="sm" title={`Add guests to ${event.name}`}>
              <InviteForm
                workspaceId={id}
                eventId={eventId}
                guests={available}
                households={households}
                defaultExpires={defaultExpires}
                zoneLabel={zoneLabel(event.effectiveTimeZone, now)}
                eventRoster
              />
            </TrayButton>
          )}
        </div>
        <p className="text-body-md text-ink-muted">
          Choose who is invited to this event from your master guest list.
        </p>
        <nav aria-label="Guest tools" className="tool-nav">
          <Link href={`${base}/guests`} className="tool-link">
            Master guest list
          </Link>
          <Link href={`${base}/guests/invitations?tab=event-${eventId}`} className="tool-link">
            Invitations and answers
          </Link>
        </nav>
        {roster.length > 0 ? (
          <EventRosterList workspaceId={id} eventId={eventId} guests={roster} />
        ) : (
          <Card className="space-y-2">
            <CardTitle as="h3">No guests invited yet</CardTitle>
            <p className="text-body-md text-ink-muted">
              {masterCount
                ? "Add guests to start tracking replies for this event."
                : "Add people to the master guest list first."}
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}
