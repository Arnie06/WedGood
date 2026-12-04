import "server-only";
import type { ReplyAnswer } from "@/domain/guests/replies";
import { createUserClient } from "@/server/supabase/server";

type Client = Awaited<ReturnType<typeof createUserClient>>;

async function collectPages<Row>(
  read: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>,
) {
  const size = 500;
  const rows: Row[] = [];
  for (;;) {
    const result = await read(rows.length, rows.length + size - 1);
    if (result.error || !result.data) throw new Error("Could not load the event guest list");
    rows.push(...result.data);
    if (result.data.length < size) return rows;
  }
}

export function listActiveWeddingGuests(client: Client, workspaceId: string) {
  return collectPages((from, to) =>
    client
      .from("guests")
      .select("id, household_id, full_name")
      .eq("wedding_id", workspaceId)
      .is("archived_at", null)
      .order("full_name")
      .order("id")
      .range(from, to),
  );
}

export function listEventInvitationMembers(client: Client, workspaceId: string, eventId: string) {
  return collectPages((from, to) =>
    client
      .from("invitation_members")
      .select("id, guest_id, invitation_id, is_plus_one, rsvp_status")
      .eq("wedding_id", workspaceId)
      .eq("event_id", eventId)
      .eq("active", true)
      .order("id")
      .range(from, to),
  );
}

export type RosterGuest = {
  id: string;
  name: string;
  household: string | null;
  memberId: string;
  version: number;
  invitationId: string;
  answer: Exclude<ReplyAnswer, "not_invited">;
  isPlusOne: boolean;
  closesInvitation: boolean;
  plusOnesRemoved: number;
  sharedLink: boolean;
};

/** RLS and the route both require guest management. Only names and RSVP eligibility leave this read. */
export async function loadEventRoster(workspaceId: string, eventId: string) {
  const client = await createUserClient();
  const [guests, members, invites, households, parties] = await Promise.all([
    listActiveWeddingGuests(client, workspaceId),
    listEventInvitationMembers(client, workspaceId, eventId),
    collectPages((from, to) =>
      client
        .from("invitations")
        .select("id, version, party_id")
        .eq("wedding_id", workspaceId)
        .eq("event_id", eventId)
        .is("revoked_at", null)
        .order("id")
        .range(from, to),
    ),
    collectPages((from, to) =>
      client
        .from("households")
        .select("id, name")
        .eq("wedding_id", workspaceId)
        .is("archived_at", null)
        .order("name")
        .order("id")
        .range(from, to),
    ),
    collectPages((from, to) =>
      client
        .from("invitation_parties")
        .select("id")
        .eq("wedding_id", workspaceId)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("id")
        .range(from, to),
    ),
  ]);
  const byId = new Map(invites.map((invite) => [invite.id, invite]));
  const byGuest = new Map(members.map((member) => [member.guest_id, member]));
  const partyIds = new Set(parties.map((party) => party.id));
  const householdNames = new Map(households.map((household) => [household.id, household.name]));
  const invitationSizes = new Map<string, { named: number; plusOnes: number }>();
  for (const member of members) {
    const size = invitationSizes.get(member.invitation_id) ?? { named: 0, plusOnes: 0 };
    if (member.is_plus_one) size.plusOnes += 1;
    else size.named += 1;
    invitationSizes.set(member.invitation_id, size);
  }
  const roster: RosterGuest[] = [];
  const available = [];
  const householdCounts = new Map<string, { total: number; invitable: number }>();
  for (const guest of guests) {
    const member = byGuest.get(guest.id);
    const household = guest.household_id ? (householdNames.get(guest.household_id) ?? null) : null;
    if (guest.household_id && household) {
      const count = householdCounts.get(guest.household_id) ?? { total: 0, invitable: 0 };
      count.total += 1;
      if (!member) count.invitable += 1;
      householdCounts.set(guest.household_id, count);
    }
    if (!member) {
      available.push({ id: guest.id, name: guest.full_name, household });
      continue;
    }
    const invite = byId.get(member.invitation_id);
    const size = invitationSizes.get(member.invitation_id);
    if (!invite || !size) continue;
    const closesInvitation = !member.is_plus_one && size.named === 1;
    roster.push({
      id: guest.id,
      name: guest.full_name,
      household,
      memberId: member.id,
      version: invite.version,
      invitationId: invite.id,
      isPlusOne: member.is_plus_one,
      answer:
        member.rsvp_status === "accepted"
          ? "yes"
          : member.rsvp_status === "declined"
            ? "no"
            : "waiting",
      closesInvitation,
      plusOnesRemoved: closesInvitation ? size.plusOnes : 0,
      sharedLink: invite.party_id !== null && partyIds.has(invite.party_id),
    });
  }
  return {
    roster,
    available,
    households: households.flatMap((household) => {
      const count = householdCounts.get(household.id);
      return count && count.invitable > 0 ? [{ ...household, ...count }] : [];
    }),
    masterCount: guests.length,
  };
}
