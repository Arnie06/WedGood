"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseRegionName, type Region } from "@/domain/places/regions";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { createUserClient } from "@/server/supabase/server";

export type RegionActionState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | { status: "error"; message: string; fieldError?: string | undefined };

const uuid = z.uuid();
const version = z.coerce.number().int().min(1);

function friendly(error: { code?: string }): string {
  switch (error.code) {
    case "42501":
      return "You don't have permission to change regions. Ask the workspace owner.";
    case "55000":
      return "Someone changed this region while you were looking. Reload and try again.";
    case "23505":
      return "You already have a region with that name.";
    case "22023":
    case "23514":
      return "Please check the name and try again.";
    default:
      return "We couldn't save this. Try again.";
  }
}

async function allowed(workspaceId: string): Promise<boolean> {
  try {
    await requireCapability(workspaceId, "vendors.manage");
    return true;
  } catch (e) {
    if (e instanceof ForbiddenError) return false;
    throw e;
  }
}

function text(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}

/** Add a region (the form carries a fresh id, so a double submit adds it once). */
export async function addRegion(_: RegionActionState, form: FormData): Promise<RegionActionState> {
  const workspaceId = uuid.safeParse(form.get("workspaceId"));
  const id = uuid.safeParse(form.get("regionId"));
  if (!workspaceId.success || !id.success)
    return { status: "error", message: "Reload the page and try again." };
  if (!(await allowed(workspaceId.data)))
    return { status: "error", message: friendly({ code: "42501" }) };
  const name = parseRegionName(text(form, "name"));
  if (!name.ok) return { status: "error", message: name.error, fieldError: name.error };
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("create_region", {
    p_wedding: workspaceId.data,
    p_id: id.data,
    p_name: name.name,
  });
  if (error) {
    const message = friendly(error);
    return { status: "error", message, fieldError: error.code === "23505" ? message : undefined };
  }
  revalidatePath(`/app/${workspaceId.data}`, "layout");
  return { status: "ok", message: `${name.name} added.` };
}

export async function renameRegion(
  _: RegionActionState,
  form: FormData,
): Promise<RegionActionState> {
  const ids = z.object({ workspaceId: uuid, id: uuid, version }).safeParse({
    workspaceId: form.get("workspaceId"),
    id: form.get("regionId"),
    version: form.get("version"),
  });
  if (!ids.success) return { status: "error", message: "Reload the page and try again." };
  if (!(await allowed(ids.data.workspaceId)))
    return { status: "error", message: friendly({ code: "42501" }) };
  const name = parseRegionName(text(form, "name"));
  if (!name.ok) return { status: "error", message: name.error, fieldError: name.error };
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("rename_region", {
    p_wedding: ids.data.workspaceId,
    p_id: ids.data.id,
    p_expected_version: ids.data.version,
    p_name: name.name,
  });
  if (error) {
    const message = friendly(error);
    return { status: "error", message, fieldError: error.code === "23505" ? message : undefined };
  }
  revalidatePath(`/app/${ids.data.workspaceId}`, "layout");
  return { status: "ok", message: "Region renamed." };
}

export async function removeRegion(
  _: RegionActionState,
  form: FormData,
): Promise<RegionActionState> {
  const ids = z.object({ workspaceId: uuid, id: uuid, version }).safeParse({
    workspaceId: form.get("workspaceId"),
    id: form.get("regionId"),
    version: form.get("version"),
  });
  if (!ids.success) return { status: "error", message: "Reload the page and try again." };
  if (!(await allowed(ids.data.workspaceId)))
    return { status: "error", message: friendly({ code: "42501" }) };
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("delete_region", {
    p_wedding: ids.data.workspaceId,
    p_id: ids.data.id,
    p_expected_version: ids.data.version,
  });
  if (error) return { status: "error", message: friendly(error) };
  revalidatePath(`/app/${ids.data.workspaceId}`, "layout");
  const cleared = data ?? 0;
  return {
    status: "ok",
    message:
      cleared === 0
        ? "Region removed."
        : `Region removed. ${cleared} saved ${cleared === 1 ? "place no longer has" : "places no longer have"} a region.`,
  };
}

/** "Create region …" in the venue form's picker. Returns the new region to select. */
export async function createRegionFromPicker(input: {
  workspaceId: string;
  name: string;
}): Promise<{ status: "ok"; region: Region } | { status: "error"; message: string }> {
  if (!uuid.safeParse(input.workspaceId).success)
    return { status: "error", message: "Reload the page and try again." };
  if (!(await allowed(input.workspaceId)))
    return { status: "error", message: friendly({ code: "42501" }) };
  const name = parseRegionName(input.name);
  if (!name.ok) return { status: "error", message: name.error };
  const id = randomUUID();
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("create_region", {
    p_wedding: input.workspaceId,
    p_id: id,
    p_name: name.name,
  });
  if (error) return { status: "error", message: friendly(error) };
  revalidatePath(`/app/${input.workspaceId}`, "layout");
  return { status: "ok", region: { id, name: name.name, version: 1 } };
}
