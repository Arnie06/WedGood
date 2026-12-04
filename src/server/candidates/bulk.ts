"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BULK_MAX, bulkResultMessage, parseBulkAction } from "@/domain/candidates/bulk";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { createUserClient } from "@/server/supabase/server";
import { friendlyCandidateError } from "./errors";

export type BulkActionState =
  { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };

const input = z.object({
  workspaceId: z.uuid(),
  kind: z.enum(["venue", "vendor"]),
  items: z
    .array(z.object({ id: z.uuid(), version: z.number().int().min(1) }))
    .min(1)
    .max(BULK_MAX),
});

const result = z.object({
  changed: z.number().int(),
  unchanged: z.number().int(),
  skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
});

/**
 * Applies one action to every picked venue or vendor in a single transaction
 * (`bulk_update_candidates`). Permission is checked here and again in the database.
 */
export async function bulkUpdateCandidates(
  _: BulkActionState,
  form: FormData,
): Promise<BulkActionState> {
  let items: unknown;
  try {
    items = JSON.parse(String(form.get("items") ?? ""));
  } catch {
    items = null;
  }
  const parsed = input.safeParse({
    workspaceId: form.get("workspaceId"),
    kind: form.get("kind"),
    items,
  });
  if (!parsed.success) return { status: "error", message: "Reload the page and try again." };
  const { workspaceId, kind } = parsed.data;
  const action = parseBulkAction(kind, form.get("action"), form.get("value"));
  if (!action) return { status: "error", message: "Choose what to change, then try again." };

  try {
    await requireCapability(workspaceId, "vendors.manage");
  } catch (error) {
    if (error instanceof ForbiddenError)
      return { status: "error", message: friendlyCandidateError({ code: "42501" }) };
    throw error;
  }

  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("bulk_update_candidates", {
    p_wedding: workspaceId,
    p_kind: kind,
    p_items: parsed.data.items,
    p_action: action.type,
    ...(action.type === "stage" && { p_value: action.stage }),
    ...(action.type === "category" && action.category !== null && { p_value: action.category }),
    ...(action.type === "favorite" && { p_value: String(action.favorite) }),
  });
  if (error) {
    return {
      status: "error",
      message:
        error.code === "55000"
          ? "Some of these changed since you opened the page. Nothing was saved. Reload and try again."
          : friendlyCandidateError(error),
    };
  }
  const counts = result.safeParse(data);
  revalidatePath(`/app/${workspaceId}`, "layout");
  if (!counts.success) return { status: "ok", message: "Saved." };
  return {
    status: "ok",
    message: bulkResultMessage(kind, action, {
      changed: counts.data.changed,
      unchanged: counts.data.unchanged,
      skipped: counts.data.skipped.length,
    }),
  };
}
