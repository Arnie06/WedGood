import "server-only";
import type { GuestEventAnswer, GuestReplies } from "@/domain/guests/replies";
import { createUserClient } from "@/server/supabase/server";
import { readGuestEventAnswers, readGuestReplies } from "./replies-read";

/** Answer, meal and seat per guest for one event, as the signed-in user. Pages also check guests.manage. */
export async function loadGuestReplies(
  workspaceId: string,
  eventId: string,
): Promise<GuestReplies> {
  return readGuestReplies(await createUserClient(), workspaceId, eventId);
}

/** Each guest's answer to every event, as the signed-in user. Pages also check guests.manage. */
export async function loadGuestEventAnswers(
  workspaceId: string,
): Promise<ReadonlyMap<string, readonly GuestEventAnswer[]>> {
  return readGuestEventAnswers(await createUserClient(), workspaceId);
}
