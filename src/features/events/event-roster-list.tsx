"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { TrayButton, useTrayActionState } from "@/components/ui/tray";
import { ANSWER_LABELS } from "@/domain/guests/replies";
import { removeEventGuest, type EventActionState } from "@/server/events/actions";
import type { RosterGuest } from "@/server/events/roster";

const idle: EventActionState = { status: "idle" };
const pageSize = 30;
const link =
  "inline-flex min-h-11 items-center font-semibold text-action-emphasis underline underline-offset-4";

function RemoveGuestForm({
  workspaceId,
  eventId,
  guest,
}: {
  workspaceId: string;
  eventId: string;
  guest: RosterGuest;
}) {
  const [state, action, pending] = useTrayActionState(removeEventGuest, idle);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="memberId" value={guest.memberId} />
      <input type="hidden" name="version" value={guest.version} />
      <p className="text-body-md">
        {guest.closesInvitation
          ? guest.plusOnesRemoved > 0
            ? `This invitation will close and its ${guest.plusOnesRemoved === 1 ? "plus-one will" : `${guest.plusOnesRemoved} plus-ones will`} also be removed from this event.`
            : "This guest’s invitation link will close."
          : "This guest will be removed from the event’s invitation."}
        {" Their record stays on the master guest list. Any seat at this event will be released."}
      </p>
      {state.status === "error" && (
        <p role="alert" className="text-body-md text-danger">
          {state.message}
        </p>
      )}
      <Button type="submit" variant="emphasis" disabled={pending}>
        {pending ? "Removing…" : "Remove from event"}
      </Button>
    </form>
  );
}

export function EventRosterList({
  workspaceId,
  eventId,
  guests,
}: {
  workspaceId: string;
  eventId: string;
  guests: RosterGuest[];
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const term = search.trim().toLowerCase();
  const matches = guests.filter((guest) =>
    `${guest.name} ${guest.household ?? ""}`.toLowerCase().includes(term),
  );
  const base = `/app/${workspaceId}/guests`;
  const invitations = `${base}/invitations`;

  return (
    <section aria-label="Guests invited to this event" className="space-y-3">
      <div className="max-w-sm">
        <TextField
          label="Search this event’s guests"
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(pageSize);
          }}
        />
      </div>
      <p role="status" className="text-body-sm text-ink-muted">
        {term ? `${matches.length} of ` : ""}
        {guests.length} {guests.length === 1 ? "guest" : "guests"}
      </p>
      {matches.length === 0 ? (
        <p className="rounded-card border border-border-hairline bg-surface p-4 text-body-md">
          No guests match your search.
        </p>
      ) : (
        <ul className="divide-y divide-border-hairline rounded-card border border-border-hairline bg-surface">
          {matches.slice(0, limit).map((guest) => (
            <li
              key={guest.memberId}
              className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 px-4 py-2"
            >
              <div className="min-w-0 wrap-anywhere">
                <Link href={`${base}/${guest.id}`} className={link}>
                  {guest.name}
                </Link>
                {(guest.household || guest.isPlusOne) && (
                  <p className="-mt-1 text-body-sm text-ink-muted">
                    {[guest.household, guest.isPlusOne ? "Plus-one" : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Badge
                  tone={
                    guest.answer === "yes"
                      ? "confirmed"
                      : guest.answer === "waiting"
                        ? "pending"
                        : "neutral"
                  }
                >
                  {ANSWER_LABELS[guest.answer]}
                </Badge>
                <Link
                  href={`${invitations}#invitation-${guest.invitationId}`}
                  aria-label={`Manage invitation for ${guest.name}`}
                  className={link}
                >
                  Invitation
                </Link>
                <TrayButton
                  label="Remove"
                  ariaLabel={`Remove ${guest.name} from event`}
                  title={`Remove ${guest.name} from this event?`}
                  triggerStyle="link"
                >
                  {guest.sharedLink ? (
                    <p className="text-body-md">
                      This guest uses a shared multi-event link. Revoke that link before changing
                      this guest’s event list.{" "}
                      <Link href={`${invitations}?tab=party-links`} className={link}>
                        Manage multi-event links
                      </Link>
                    </p>
                  ) : (
                    <RemoveGuestForm workspaceId={workspaceId} eventId={eventId} guest={guest} />
                  )}
                </TrayButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {matches.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + pageSize)}>
          Show more guests
        </Button>
      )}
    </section>
  );
}
