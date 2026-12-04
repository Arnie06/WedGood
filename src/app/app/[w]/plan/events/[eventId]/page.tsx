import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { CollectionPhoto } from "@/components/ui/collection-photo";
import { TrayButton } from "@/components/ui/tray";
import {
  CAPACITY_SOURCE_LABELS,
  capacityFit,
  effectiveCapacity,
  fitSentence,
} from "@/domain/events/location";
import { EventLocationForm, type LocationFormContext } from "@/features/events/location-form";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventDemand } from "@/server/events/demand";
import { loadBookedVenueIds, loadEventLocations, loadVenueOptions } from "@/server/events/location";
import { loadEventRecords } from "@/server/events/queries";
import { unscannedDownloadsAllowed } from "@/server/supabase/admin";
import { loadTableSeatTotals } from "@/server/seating/queries";
import { loadEventLabels, loadTimeline } from "@/server/timeline/queries";

export const metadata: Metadata = { title: "Event venue" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

/** The event's Venue tab: where it is held, the room that place gives, and choose/change/remove. */
export default async function EventVenuePage({
  params,
}: {
  params: Promise<{ w: string; eventId: string }>;
}) {
  const { w, eventId } = await params;
  const access = await requireWorkspace(w);
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const canManage = hasCapability(access, "guests.manage");

  const [labels, records, demand, items, venueOptions, locations, booked, tableTotals] =
    await Promise.all([
      loadEventLabels(wid),
      canManage ? loadEventRecords(wid) : Promise.resolve([]),
      loadEventDemand(wid, {
        canManageGuests: canManage,
        shareGuestTotals: access.wedding.shareGuestTotals,
      }),
      loadTimeline(wid, eventId),
      loadVenueOptions(wid),
      loadEventLocations(wid),
      loadBookedVenueIds(wid),
      canManage ? loadTableSeatTotals(wid) : Promise.resolve(new Map<string, number>()),
    ]);
  const label = labels.find((e) => e.id === eventId);
  if (!label) notFound();
  const record = records.find((e) => e.id === eventId) ?? null;
  const counts = demand.byEvent.get(eventId) ?? null;

  // The event's own capacity wins; an archived venue or space gives none (a stale choice), so it is
  // never used to say "fits".
  const place = locations.get(eventId) ?? null;
  const venueRow = place ? venueOptions.find((v) => v.id === place.venue.id) : undefined;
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
  const placeCapacity = place
    ? effectiveCapacity({
        eventCapacity: null,
        eventKind: label.kind,
        venue: {
          seatedCapacity: place.venue.seatedCapacity,
          ceremonyCapacity: place.venue.ceremonyCapacity,
          archived: place.venue.archived,
        },
        space: place.space
          ? { seatedCapacity: place.space.seatedCapacity, archived: place.space.archived }
          : null,
      })
    : null;
  const staleVenue = place?.venue.archived === true;
  const staleSpace = place?.space?.archived === true;
  const isBooked = place !== null && booked.has(place.venue.id);
  const scheduled = items.filter((i) => i.status === "scheduled");

  const ctx: LocationFormContext = {
    workspaceId: wid,
    eventId,
    eventKind: label.kind,
    eventCapacity: record?.capacity ?? null,
    version: place?.version ?? 0,
    venues: venueOptions.map((v) => ({
      id: v.id,
      name: v.name,
      seatedCapacity: v.seatedCapacity,
      ceremonyCapacity: v.ceremonyCapacity,
      spaces: v.spaces.map((s) => ({ id: s.id, name: s.name, seatedCapacity: s.seatedCapacity })),
    })),
    current: {
      venueId: place?.venue.id ?? null,
      venueName: place?.venue.name ?? null,
      spaceId: place?.space?.id ?? null,
      spaceName: place?.space?.name ?? null,
      capacity: placeCapacity,
    },
    planning,
    tableSeats: tableTotals.get(eventId) ?? null,
    agenda: scheduled.map((i) => ({ id: i.id, title: i.title, location: i.location })),
    oldVenueBooked: isBooked,
  };

  const chooseTray = (label_: string, variant: "primary" | "outline") => (
    <TrayButton
      label={label_}
      variant={variant}
      size="sm"
      title={`Where is ${label.name}?`}
      description="Pick a saved venue, then a space at it. Nothing is sent to the venue and no booking changes."
    >
      <EventLocationForm ctx={ctx} />
    </TrayButton>
  );

  if (place === null) {
    return (
      <Card as="section" aria-labelledby="where-heading" className="max-w-3xl space-y-4">
        <CardTitle id="where-heading">Venue</CardTitle>
        <p className="text-body-md text-ink-muted" data-testid="where-empty">
          No place chosen yet.
          {venueOptions.length === 0 ? " Save a venue under Vendors, then choose it here." : ""}
        </p>
        {canManage && (
          <div className="flex flex-wrap gap-3">
            {venueOptions.length > 0 && chooseTray("Choose a venue", "primary")}
            <ButtonLink
              href={`${base}/discover/venues`}
              variant={venueOptions.length > 0 ? "quiet" : "outline"}
              size="sm"
            >
              Find venues
            </ButtonLink>
          </div>
        )}
      </Card>
    );
  }

  const photo =
    venueRow?.photoId && unscannedDownloadsAllowed()
      ? `${base}/discover/${place.venue.id}/photo/${venueRow.photoId}`
      : undefined;
  const spaces = venueRow?.spaces.filter((s) => !s.archived) ?? [];
  return (
    <div className="max-w-3xl space-y-5">
      <Card
        as="section"
        aria-labelledby="where-heading"
        className="space-y-4"
        data-testid="where-summary"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-label-md font-semibold text-ink-muted uppercase">Venue</p>
            <h2 id="where-heading" className="font-serif text-headline-sm wrap-anywhere">
              {place.venue.name}
            </h2>
            {venueRow?.location && (
              <p className="text-body-md text-ink-muted wrap-anywhere">{venueRow.location}</p>
            )}
          </div>
          {isBooked && <Badge tone="confirmed">Booked</Badge>}
        </div>

        {photo && <CollectionPhoto src={photo} className="aspect-video rounded-control" />}

        <div className="space-y-2 text-body-md">
          {staleVenue && (
            <p className="text-danger">This venue is no longer in your saved venues.</p>
          )}
          <p className="break-words">
            <span className="font-semibold">Space: </span>
            {place.space ? (
              <>
                {place.space.name}
                {staleSpace && " (no longer at this venue)"}
              </>
            ) : (
              "Whole venue"
            )}
          </p>
          {capacity !== null ? (
            <p className="text-ink-muted">
              Room for {capacity.value} ({CAPACITY_SOURCE_LABELS[capacity.source]}).
              {capacity.source === "event" &&
                placeCapacity !== null &&
                placeCapacity.value !== capacity.value &&
                ` The ${placeCapacity.source} says ${placeCapacity.value}.`}
            </p>
          ) : (
            <p className="text-ink-muted">
              {staleVenue || staleSpace
                ? "Choose a current place to compare capacity."
                : "No capacity entered for this place yet."}
              {!staleVenue && venueRow && (
                <>
                  {" "}
                  <Link href={`${base}/discover/${place.venue.id}`} className={link}>
                    Add it on the venue page
                  </Link>
                  .
                </>
              )}
            </p>
          )}
          {counts && capacity !== null && (
            <p data-testid="where-fit">
              <Badge tone={fit.state === "short" ? "pending" : "confirmed"}>
                {fit.state === "short" ? "Short" : "Fits"}
              </Badge>{" "}
              <span className="ml-1">{fitSentence(fit)}</span>
              {planning !== null && <span className="text-ink-muted"> (the planning number)</span>}
            </p>
          )}
        </div>

        {venueRow && (spaces.length > 0 || canManage) && (
          <section aria-labelledby="spaces-heading" className="space-y-2">
            <h3 id="spaces-heading" className="text-label-lg font-semibold">
              Spaces at this venue
            </h3>
            {spaces.length === 0 ? (
              <p className="text-body-sm text-ink-muted">
                This venue has no spaces yet.{" "}
                <Link href={`${base}/discover/${place.venue.id}`} className={link}>
                  Add spaces
                </Link>
              </p>
            ) : (
              <ul className="divide-y divide-border-hairline rounded-control border border-border-hairline">
                {spaces.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-body-md"
                  >
                    <span className="wrap-anywhere">
                      {s.name}
                      {s.id === place.space?.id && (
                        <span className="text-ink-muted"> (this event)</span>
                      )}
                    </span>
                    <span className="text-body-sm text-ink-muted">
                      {[
                        s.seatedCapacity !== null ? `Seats ${s.seatedCapacity}` : null,
                        s.standingCapacity !== null ? `Standing ${s.standingCapacity}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "No capacity entered"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-border-hairline pt-4">
          {canManage &&
            (venueOptions.length > 0 || staleVenue) &&
            chooseTray("Change venue", "outline")}
          {canManage && (
            <TrayButton
              label="Remove venue"
              variant="quiet"
              size="sm"
              title={`Remove the venue from ${label.name}?`}
              description="The event will have no place until you choose one again."
            >
              <EventLocationForm ctx={ctx} mode="remove" />
            </TrayButton>
          )}
          {!staleVenue && (
            <Link
              href={`${base}/discover/${place.venue.id}`}
              className={`${link} inline-flex min-h-11 items-center`}
            >
              Open the venue page
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
