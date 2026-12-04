"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { effectiveEventZone, validateEvent } from "@/domain/events/event";
import { buildInvitationGroups } from "@/domain/events/invitation";
import { endOfLocalDay } from "@/domain/timeline/zoned";
import { parsePublicEnv } from "@/lib/env";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { generateInviteToken } from "@/server/members/invite-token";
import { createUserClient } from "@/server/supabase/server";
import { listActiveWeddingGuests, listEventInvitationMembers } from "./roster";
import { friendlyEventError } from "./errors";
import { readOverridePreview, type OverridePreview } from "./override-preview-read";

export type IssuedLink = { invitationId: string; label: string; url: string | null };

export type EventActionState =
  | { status: "idle" }
  | { status: "ok"; message: string; links?: IssuedLink[] }
  | {
      status: "error";
      message: string;
      fieldErrors: Record<string, string>;
      values: Record<string, string>;
    };

const uuid = z.uuid();
const version = z.coerce.number().int().min(0);
const idemKey = z.string().min(8).max(128);

function fail(
  message: string,
  fieldErrors: Record<string, string> = {},
  values: Record<string, string> = {},
): EventActionState {
  return { status: "error", message, fieldErrors, values };
}

async function authorize(workspaceId: string): Promise<EventActionState | null> {
  try {
    await requireCapability(workspaceId, "guests.manage");
    return null;
  } catch (e) {
    if (e instanceof ForbiddenError) return fail(friendlyEventError({ code: "42501" }));
    throw e;
  }
}

const refresh = (workspaceId: string) => revalidatePath(`/app/${workspaceId}`, "layout");

function readValues(form: FormData, fields: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = form.get(f);
    out[f] = typeof v === "string" ? v : "";
  }
  return out;
}

function linkFor(raw: string): string | null {
  try {
    return new URL(`/rsvp/${raw}`, parsePublicEnv(process.env).appUrl).toString();
  } catch {
    return null;
  }
}

const EVENT_FIELDS = [
  "name",
  "kind",
  "localDate",
  "targetAttendance",
  "capacity",
  "planningBasis",
  "planOpenPlusOnes",
  "invitationsFinal",
  "timeZone",
] as const;

export async function saveEvent(_: EventActionState, form: FormData): Promise<EventActionState> {
  const values = readValues(form, EVENT_FIELDS);
  const ids = z
    .object({
      workspaceId: uuid,
      eventId: uuid.optional(),
      version: version.optional(),
      key: idemKey.optional(),
    })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      eventId: form.get("eventId") || undefined,
      version: form.get("version") || undefined,
      key: form.get("idempotencyKey") || undefined,
    });
  if (!ids.success) return fail("Reload the page and try again.", {}, values);
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const checked = validateEvent(values);
  if (!checked.ok) return fail("Please check the highlighted details.", checked.errors, values);
  const supabase = await createUserClient();
  if (ids.data.eventId) {
    if (ids.data.version === undefined) return fail("Reload the page and try again.", {}, values);
    const { error } = await supabase.rpc("update_event", {
      p_wedding: ids.data.workspaceId,
      p_event_id: ids.data.eventId,
      p_expected_version: ids.data.version,
      p_event: checked.event,
    });
    if (error) return failEvent(error, values);
    refresh(ids.data.workspaceId);
    return { status: "ok", message: "Saved." };
  }
  const { error } = await supabase.rpc("create_event", {
    p_wedding: ids.data.workspaceId,
    p_event: checked.event,
    ...(ids.data.key && { p_idempotency_key: ids.data.key }),
  });
  if (error) return failEvent(error, values);
  refresh(ids.data.workspaceId);
  return { status: "ok", message: `Added ${checked.event.name}.` };
}

function failEvent(error: { code?: string }, values: Record<string, string>): EventActionState {
  return error.code === "23505"
    ? fail(
        "Please check the highlighted details.",
        { name: "You already have an event with that name." },
        values,
      )
    : fail(friendlyEventError(error), {}, values);
}

export async function addMealOption(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const ids = z.object({ workspaceId: uuid, eventId: uuid }).safeParse({
    workspaceId: form.get("workspaceId"),
    eventId: form.get("eventId"),
  });
  const values = readValues(form, ["name"]);
  if (!ids.success) return fail("Reload the page and try again.", {}, values);
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const name = (values.name ?? "").replace(/\s+/g, " ").trim();
  if (name === "") return fail("Add a name.", { name: "Add a name for this meal." }, values);
  if (name.length > 80)
    return fail(
      "Please check the highlighted details.",
      { name: "Use 80 characters or fewer." },
      values,
    );
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("add_meal_option", {
    p_wedding: ids.data.workspaceId,
    p_event_id: ids.data.eventId,
    p_name: name,
  });
  if (error) {
    return error.code === "23505"
      ? fail(
          "Please check the highlighted details.",
          { name: "That meal is already listed for this event." },
          values,
        )
      : fail(friendlyEventError(error), {}, values);
  }
  refresh(ids.data.workspaceId);
  return { status: "ok", message: `Added ${name}.` };
}

export async function setMealOptionActive(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const ids = z
    .object({ workspaceId: uuid, optionId: uuid, version, active: z.enum(["true", "false"]) })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      optionId: form.get("optionId"),
      version: form.get("version"),
      active: form.get("active"),
    });
  if (!ids.success) return fail("Reload the page and try again.");
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const supabase = await createUserClient();
  const active = ids.data.active === "true";
  const { error } = await supabase.rpc("set_meal_option_active", {
    p_wedding: ids.data.workspaceId,
    p_option_id: ids.data.optionId,
    p_expected_version: ids.data.version,
    p_active: active,
  });
  if (error) return fail(friendlyEventError(error));
  refresh(ids.data.workspaceId);
  return {
    status: "ok",
    message: active
      ? "Offered again."
      : "No longer offered. Guests who chose it keep their choice.",
  };
}

/**
 * Parses a date picked in the form as the end of that day in the event's zone (UX-04): "1 May"
 * closes at 1 May 23:59:59 where the event happens. Null when blank.
 */
function endOfDay(raw: string, timeZone: string): string | null | "invalid" {
  if (raw === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "invalid";
  return endOfLocalDay(raw, timeZone)?.toISOString() ?? "invalid";
}

/** The event's own zone, else the wedding's. Null when the event is not in this workspace. */
async function loadEventZone(workspaceId: string, eventId: string): Promise<string | null> {
  const supabase = await createUserClient();
  const [event, wedding] = await Promise.all([
    supabase
      .from("events")
      .select("time_zone")
      .eq("wedding_id", workspaceId)
      .eq("id", eventId)
      .maybeSingle(),
    supabase.from("weddings").select("timezone").eq("id", workspaceId).maybeSingle(),
  ]);
  if (event.error || wedding.error) throw new Error("Could not load the event's time zone");
  if (!event.data || !wedding.data) return null;
  return effectiveEventZone(event.data.time_zone, wedding.data.timezone);
}

export async function createInvitations(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const values = readValues(form, ["deadline", "expires", "plusOnes"]);
  const ids = z.object({ workspaceId: uuid, eventId: uuid, key: idemKey }).safeParse({
    workspaceId: form.get("workspaceId"),
    eventId: form.get("eventId"),
    key: form.get("idempotencyKey"),
  });
  if (!ids.success) return fail("Reload the page and try again.", {}, values);
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;

  const zone = await loadEventZone(ids.data.workspaceId, ids.data.eventId);
  if (zone === null) return fail("This event no longer exists. Reload the page.", {}, values);

  const errors: Record<string, string> = {};
  const quota = /^[0-5]$/.test(values.plusOnes ?? "") ? Number(values.plusOnes) : null;
  if (quota === null) errors.plusOnes = "Choose 0 to 5.";
  const deadline = endOfDay((values.deadline ?? "").trim(), zone);
  if (deadline === "invalid") errors.deadline = "Use a real date.";
  const expiresRaw = (values.expires ?? "").trim();
  const expires = endOfDay(expiresRaw, zone);
  if (expires === "invalid" || expires === null)
    errors.expires = "Choose when the link stops working.";
  const now = Date.now();
  if (
    typeof deadline === "string" &&
    deadline !== "invalid" &&
    new Date(deadline).getTime() <= now
  ) {
    errors.deadline = "Choose a date in the future.";
  }
  if (typeof expires === "string" && new Date(expires).getTime() <= now) {
    errors.expires = "Choose a date in the future.";
  }
  if (
    typeof expires === "string" &&
    typeof deadline === "string" &&
    deadline !== "invalid" &&
    deadline > expires
  ) {
    errors.deadline = "The response deadline should not be after the link stops working.";
  }

  const pickedHouseholds = form
    .getAll("household")
    .filter((v): v is string => typeof v === "string" && uuid.safeParse(v).success);
  const pickedGuests = form
    .getAll("guest")
    .filter((v): v is string => typeof v === "string" && uuid.safeParse(v).success);
  if (pickedHouseholds.length + pickedGuests.length === 0) {
    errors.picks = "Choose at least one household or guest.";
  }
  if (Object.keys(errors).length > 0 || quota === null || typeof expires !== "string") {
    return fail("Please check the highlighted details.", errors, values);
  }

  const supabase = await createUserClient();
  const lists = await Promise.all([
    listActiveWeddingGuests(supabase, ids.data.workspaceId),
    listEventInvitationMembers(supabase, ids.data.workspaceId, ids.data.eventId),
  ]).catch(() => null);
  if (!lists) return fail("We couldn't load the guest list. Try again.", {}, values);
  const [guests, invited] = lists;
  const alreadyInvited = new Set(invited.map((m) => m.guest_id));
  const selectedHouseholds = new Set(pickedHouseholds);
  const pendingByHousehold = new Map<string, number>();
  for (const guest of guests) {
    if (
      !guest.household_id ||
      alreadyInvited.has(guest.id) ||
      !selectedHouseholds.has(guest.household_id)
    )
      continue;
    const count = (pendingByHousehold.get(guest.household_id) ?? 0) + 1;
    if (count > 12) {
      return fail(
        "An invitation link can cover up to 12 named guests.",
        {
          picks: "For a larger household, add its guests individually from the event guest list.",
        },
        values,
      );
    }
    pendingByHousehold.set(guest.household_id, count);
  }
  const built = buildInvitationGroups({
    guests: guests.map((g) => ({ id: g.id, householdId: g.household_id })),
    pickedHouseholdIds: pickedHouseholds,
    pickedGuestIds: pickedGuests,
    alreadyInvited,
  });
  if (built.groups.length > 200) {
    return fail(
      "Invite up to 200 guests or households at a time.",
      { picks: "Choose fewer guests." },
      values,
    );
  }
  if (built.groups.length === 0) {
    return fail(
      "Everyone you chose is already invited to this event.",
      { picks: "Choose guests who aren't invited yet." },
      values,
    );
  }
  const tokens = built.groups.map(() => generateInviteToken());
  const { data, error } = await supabase.rpc("create_invitations", {
    p_wedding: ids.data.workspaceId,
    p_event_id: ids.data.eventId,
    p_groups: built.groups,
    p_plus_one_quota: quota,
    ...(typeof deadline === "string" && deadline !== "invalid" && { p_deadline: deadline }),
    p_expires_at: expires,
    p_token_hashes: tokens.map((t) => t.hash),
    p_idempotency_key: ids.data.key,
  });
  if (error) return fail(friendlyEventError(error), {}, values);
  refresh(ids.data.workspaceId);
  // The database returns rows in creation order, matching the token order we sent. On an
  // idempotent replay the raw links are gone by design; the owner reissues a link instead.
  const rows = data ?? [];
  const replay = rows.some((r) => r.o_replayed);
  const links: IssuedLink[] = rows.map((r, i) => ({
    invitationId: r.o_invitation_id,
    label: r.o_label,
    url: replay ? null : linkFor(tokens[i]?.raw ?? ""),
  }));
  const skipped = built.skipped > 0 ? ` ${built.skipped} already invited were skipped.` : "";
  return {
    status: "ok",
    message: `Created ${rows.length} ${rows.length === 1 ? "invitation" : "invitations"}. Nothing has been sent. Copy each link and share it yourself.${skipped}`,
    links,
  };
}

export async function removeEventGuest(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const ids = z.object({ workspaceId: uuid, eventId: uuid, memberId: uuid, version }).safeParse({
    workspaceId: form.get("workspaceId"),
    eventId: form.get("eventId"),
    memberId: form.get("memberId"),
    version: form.get("version"),
  });
  if (!ids.success) return fail("Reload the page and try again.");
  const { workspaceId, eventId, memberId } = ids.data;
  const denied = await authorize(workspaceId);
  if (denied) return denied;
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("remove_event_guest", {
    p_wedding: workspaceId,
    p_event: eventId,
    p_member: memberId,
    p_invitation_version: ids.data.version,
  });
  if (error) {
    return fail(
      error.code === "55006"
        ? "Revoke the shared multi-event link in Invitations and answers before removing this guest."
        : friendlyEventError(error),
    );
  }
  refresh(workspaceId);
  return { status: "ok", message: "Event guest list updated." };
}

export async function reissueInvitation(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const ids = z
    .object({ workspaceId: uuid, invitationId: uuid, version, label: z.string().max(120) })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      invitationId: form.get("invitationId"),
      version: form.get("version"),
      label: form.get("label") ?? "",
    });
  if (!ids.success) return fail("Reload the page and try again.");
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const token = generateInviteToken();
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("reissue_invitation", {
    p_wedding: ids.data.workspaceId,
    p_invitation_id: ids.data.invitationId,
    p_expected_version: ids.data.version,
    p_token_hash: token.hash,
  });
  if (error) return fail(friendlyEventError(error));
  refresh(ids.data.workspaceId);
  return {
    status: "ok",
    message: "New link created. The old link no longer works.",
    links: [
      { invitationId: ids.data.invitationId, label: ids.data.label, url: linkFor(token.raw) },
    ],
  };
}

export async function revokeInvitation(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const ids = z.object({ workspaceId: uuid, invitationId: uuid, version }).safeParse({
    workspaceId: form.get("workspaceId"),
    invitationId: form.get("invitationId"),
    version: form.get("version"),
  });
  if (!ids.success) return fail("Reload the page and try again.");
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("revoke_invitation", {
    p_wedding: ids.data.workspaceId,
    p_invitation_id: ids.data.invitationId,
    p_expected_version: ids.data.version,
  });
  if (error) return fail(friendlyEventError(error));
  refresh(ids.data.workspaceId);
  return { status: "ok", message: "Revoked. The link stops working now." };
}

/** Records what the owner did ("I shared this link"). The app never claims delivery or a read. */
export async function setInvitationDelivery(
  _: EventActionState,
  form: FormData,
): Promise<EventActionState> {
  const ids = z
    .object({ workspaceId: uuid, invitationId: uuid, version, shared: z.enum(["yes", "no"]) })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      invitationId: form.get("invitationId"),
      version: form.get("version"),
      shared: form.get("shared"),
    });
  if (!ids.success) return fail("Reload the page and try again.");
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const supabase = await createUserClient();
  const shared = ids.data.shared === "yes";
  const { error } = await supabase.rpc("set_invitation_delivery", {
    p_wedding: ids.data.workspaceId,
    p_invitation_id: ids.data.invitationId,
    p_expected_version: ids.data.version,
    p_shared: shared,
  });
  if (error) return fail(friendlyEventError(error));
  refresh(ids.data.workspaceId);
  return {
    status: "ok",
    message: shared ? "Marked as shared by you." : "Marked as not shared.",
  };
}

const overrideInput = z.object({
  workspaceId: uuid,
  memberId: uuid,
  status: z.enum(["pending", "accepted", "declined"]),
  meal: z.union([uuid, z.literal("")]),
});

export type OverridePreviewState =
  { status: "ok"; preview: OverridePreview } | { status: "error"; message: string };

/**
 * Read-only: what "Change an answer" would touch (UX-02). Same permission as saving it. Nothing is
 * written; saving still goes through overrideResponse and override_rsvp_response.
 */
export async function previewOverride(input: {
  workspaceId: string;
  memberId: string;
  status: string;
  meal: string;
}): Promise<OverridePreviewState> {
  const ids = overrideInput.safeParse(input);
  if (!ids.success) return { status: "error", message: "Reload the page and try again." };
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return { status: "error", message: friendlyEventError({ code: "42501" }) };
  try {
    const preview = await readOverridePreview(
      await createUserClient(),
      ids.data.workspaceId,
      ids.data.memberId,
      { status: ids.data.status, mealOptionId: ids.data.meal === "" ? null : ids.data.meal },
    );
    if (!preview) return { status: "error", message: "This guest is no longer on the invitation." };
    return { status: "ok", preview };
  } catch {
    return {
      status: "error",
      message: "We couldn't check what this would change. Try again in a moment.",
    };
  }
}

export type OverrideActionState =
  | EventActionState
  | { status: "stale"; message: string; preview: OverridePreview; values: Record<string, string> };

export async function overrideResponse(
  _: OverrideActionState,
  form: FormData,
): Promise<OverrideActionState> {
  const ids = overrideInput.safeParse({
    workspaceId: form.get("workspaceId"),
    memberId: form.get("memberId"),
    status: form.get("status"),
    meal: form.get("meal") ?? "",
  });
  const values = readValues(form, ["reason"]);
  if (!ids.success) return fail("Reload the page and try again.", {}, values);
  const denied = await authorize(ids.data.workspaceId);
  if (denied) return denied;
  const reason = (values.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason === "")
    return fail("Add a short reason.", { reason: "Say why you are changing this." }, values);
  if (reason.length > 200)
    return fail(
      "Please check the highlighted details.",
      { reason: "Use 200 characters or fewer." },
      values,
    );
  const supabase = await createUserClient();
  // Recompute what the person was shown. If replies moved since (the guest answered, a seat or
  // count changed), show the new picture instead of saving. Without a preview (no script), the
  // first press shows it. The window between this read and the RPC remains (see the ledger).
  let preview: OverridePreview | null;
  try {
    preview = await readOverridePreview(supabase, ids.data.workspaceId, ids.data.memberId, {
      status: ids.data.status,
      mealOptionId: ids.data.meal === "" ? null : ids.data.meal,
    });
  } catch {
    return fail("We couldn't check what this would change. Try again in a moment.", {}, values);
  }
  if (!preview) return fail("This guest is no longer on the invitation. Reload the page.");
  const seen = form.get("basis");
  if (typeof seen !== "string" || seen !== preview.basis) {
    return {
      status: "stale",
      message:
        typeof seen === "string" && seen !== ""
          ? "Replies changed since you opened this. Check what it would change now, then record the change again."
          : "Check what this would change, then record the change again.",
      preview,
      values,
    };
  }
  if (!preview.changed)
    return { status: "ok", message: "Nothing to change: that is the saved answer." };
  const { error } = await supabase.rpc("override_rsvp_response", {
    p_wedding: ids.data.workspaceId,
    p_member_id: ids.data.memberId,
    p_status: ids.data.status,
    ...(ids.data.meal !== "" && { p_meal_option_id: ids.data.meal }),
    p_reason: reason,
  });
  if (error) return fail(friendlyEventError(error), {}, values);
  refresh(ids.data.workspaceId);
  return { status: "ok", message: "Response updated and recorded." };
}
