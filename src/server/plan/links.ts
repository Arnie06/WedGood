import "server-only";
import {
  linkValue,
  type LinkGroup,
  type LinkOption,
  type TaskLink,
  type TaskLinkKind,
} from "@/domain/tasks/links";
import { createUserClient } from "@/server/supabase/server";
import { loadEventLabels } from "@/server/timeline/queries";

export type LinkTarget = {
  kind: TaskLinkKind;
  id: string;
  /** The picker group it is listed under. */
  group: LinkGroup;
  name: string;
  archived: boolean;
};

/**
 * Everything a to-do can be about, read through the member's own RLS: venues and vendors and event
 * names for every member; hotels only for people who manage guests (others get none, so a task
 * linked to a hotel shows a generic label to them). Archived records are kept so an existing link
 * still has a name; pickers drop them unless already chosen.
 */
export async function loadLinkTargets(workspaceId: string): Promise<LinkTarget[]> {
  const supabase = await createUserClient();
  const [candidates, events, hotels] = await Promise.all([
    supabase
      .from("candidates")
      .select("id, name, kind, archived_at")
      .eq("wedding_id", workspaceId)
      .order("name")
      .limit(500),
    loadEventLabels(workspaceId),
    supabase
      .from("lodging_hotels")
      .select("id, name, archived_at")
      .eq("wedding_id", workspaceId)
      .order("name")
      .limit(100),
  ]);
  if (candidates.error || hotels.error) throw new Error("Could not load what tasks can be about");
  return [
    ...candidates.data.map((c): LinkTarget => ({
      kind: "candidate",
      id: c.id,
      group: c.kind === "venue" ? "Venues" : "Vendors",
      name: c.name,
      archived: c.archived_at !== null,
    })),
    ...events.map((e): LinkTarget => ({
      kind: "event",
      id: e.id,
      group: "Events",
      name: e.name,
      archived: false,
    })),
    ...hotels.data.map((h): LinkTarget => ({
      kind: "hotel",
      id: h.id,
      group: "Hotels",
      name: h.name,
      archived: h.archived_at !== null,
    })),
  ];
}

/** Picker choices: active records, plus `keep` (a task's current link) even when archived. */
export function linkOptions(targets: readonly LinkTarget[], keep?: TaskLink | null): LinkOption[] {
  const kept = keep ? linkValue(keep) : null;
  return targets
    .filter((t) => !t.archived || linkValue(t) === kept)
    .map((t) => ({
      value: linkValue(t),
      label: t.archived ? `${t.name} (archived)` : t.name,
      group: t.group,
    }));
}

const GENERIC: Record<TaskLinkKind, string> = {
  candidate: "A venue or vendor",
  event: "An event",
  hotel: "A hotel",
};

/** The name to show for a task's link; a generic label when the member can't read the record. */
export function linkLabel(
  targets: ReadonlyMap<string, LinkTarget>,
  link: TaskLink,
): { name: string; known: boolean; archived: boolean } {
  const t = targets.get(linkValue(link));
  return t
    ? { name: t.name, known: true, archived: t.archived }
    : { name: GENERIC[link.kind], known: false, archived: false };
}

export function targetsByValue(targets: readonly LinkTarget[]): Map<string, LinkTarget> {
  return new Map(targets.map((t) => [linkValue(t), t]));
}
