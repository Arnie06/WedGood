"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { VIEW_DEFAULTS } from "@/domain/display/view";
import { requireWorkspace } from "@/server/auth/workspace-guard";
import { viewCookie } from "./view";

const viewInput = z.object({ workspaceId: z.uuid(), view: z.enum(VIEW_DEFAULTS) });

/**
 * Saves the default list view (Table, List, Grid or each page's usual view) for this browser and
 * workspace. Any member may choose their own; it changes nothing anyone else sees.
 */
export async function setDefaultView(form: FormData): Promise<void> {
  const parsed = viewInput.safeParse({
    workspaceId: form.get("workspaceId"),
    view: form.get("view"),
  });
  if (!parsed.success) return;
  const { workspaceId, view } = parsed.data;
  await requireWorkspace(workspaceId);
  const { name, path } = viewCookie(workspaceId);
  const store = await cookies();
  store.set(name, view, {
    path,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath(path, "layout");
  redirect(`${path}/settings/display?saved=view`);
}
