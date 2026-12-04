import "server-only";

import { cookies } from "next/headers";
import {
  parseViewDefault,
  resolveView,
  VIEW_PARAM,
  type ListView,
  type ViewDefault,
} from "@/domain/display/view";

/**
 * The default list view is a per-browser display preference like list spacing (UX-18), not wedding
 * data, so it lives in a cookie scoped to one workspace's path and is never shared with anyone.
 */
export function viewCookie(workspaceId: string): { name: string; path: string } {
  return { name: `wg-view-${workspaceId}`, path: `/app/${workspaceId}` };
}

export async function readDefaultView(workspaceId: string): Promise<ViewDefault> {
  const store = await cookies();
  return parseViewDefault(store.get(viewCookie(workspaceId).name)?.value);
}

/** The view a listing page shows: `?layout=`, else the saved default, else the page's usual one. */
export async function pageView(
  workspaceId: string,
  query: Readonly<Record<string, string | readonly string[] | undefined>>,
  usual: ListView,
): Promise<ListView> {
  return resolveView({
    requested: query[VIEW_PARAM],
    saved: await readDefaultView(workspaceId),
    usual,
  });
}
