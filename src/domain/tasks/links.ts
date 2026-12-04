/**
 * What a to-do is about (ADR-040): one venue or vendor, event or hotel in the same workspace.
 * The database re-checks every link (same wedding, active record, the member may see it); these
 * helpers only parse form values and build in-app paths.
 */

export const TASK_LINK_KINDS = ["candidate", "event", "hotel"] as const;
export type TaskLinkKind = (typeof TASK_LINK_KINDS)[number];
export type TaskLink = { kind: TaskLinkKind; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The single form/URL value for a link: `kind:id`. */
export function linkValue(link: TaskLink): string {
  return `${link.kind}:${link.id.toLowerCase()}`;
}

/**
 * Parses a `kind:id` value. Blank means "not linked" (null); anything malformed is an error, never
 * silently dropped, so a tampered form can't turn into an unlinked save without the person knowing.
 */
export function parseLinkValue(
  raw: string | null | undefined,
): { ok: true; link: TaskLink | null } | { ok: false } {
  const value = (raw ?? "").trim();
  if (value === "") return { ok: true, link: null };
  const at = value.indexOf(":");
  if (at < 0) return { ok: false };
  const kind = value.slice(0, at);
  const id = value.slice(at + 1);
  if (!(TASK_LINK_KINDS as readonly string[]).includes(kind) || !UUID.test(id))
    return { ok: false };
  return { ok: true, link: { kind: kind as TaskLinkKind, id: id.toLowerCase() } };
}

/** The link stored on a task row (at most one of the three columns is set). */
export function linkFromColumns(row: {
  candidate_id: string | null;
  event_id: string | null;
  hotel_id: string | null;
}): TaskLink | null {
  if (row.candidate_id) return { kind: "candidate", id: row.candidate_id };
  if (row.event_id) return { kind: "event", id: row.event_id };
  if (row.hotel_id) return { kind: "hotel", id: row.hotel_id };
  return null;
}

export const LINK_COLUMN: Record<TaskLinkKind, "candidate_id" | "event_id" | "hotel_id"> = {
  candidate: "candidate_id",
  event: "event_id",
  hotel: "hotel_id",
};

/** Where the linked record lives, always under the caller's own workspace. Hotels share one page. */
export function linkPath(workspaceId: string, link: TaskLink): string {
  const base = `/app/${workspaceId}`;
  switch (link.kind) {
    case "candidate":
      return `${base}/discover/${link.id}`;
    case "event":
      return `${base}/plan/events/${link.id}`;
    case "hotel":
      return `${base}/plan/lodging`;
  }
}

/** The checklist filtered to one record's to-dos. */
export function checklistPathFor(workspaceId: string, link: TaskLink): string {
  return `/app/${workspaceId}/plan?about=${encodeURIComponent(linkValue(link))}`;
}

/**
 * The record a page is about, read from its path, so quick add can suggest it. Only the top-level
 * record routes count (a venue's page and its sub-pages, an event and its tabs).
 */
export function linkFromPath(pathname: string): TaskLink | null {
  const venue = /^\/app\/[^/]+\/discover\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname);
  if (venue?.[1] && UUID.test(venue[1])) return { kind: "candidate", id: venue[1].toLowerCase() };
  const event = /^\/app\/[^/]+\/plan\/(?:events|day-of)\/([0-9a-f-]{36})(?:\/|$)/i.exec(pathname);
  if (event?.[1] && UUID.test(event[1])) return { kind: "event", id: event[1].toLowerCase() };
  return null;
}

export const LINK_KIND_LABELS: Record<TaskLinkKind, string> = {
  candidate: "Venue or vendor",
  event: "Event",
  hotel: "Hotel",
};

export type LinkGroup = "Venues" | "Vendors" | "Events" | "Hotels";
export const LINK_GROUPS: readonly LinkGroup[] = ["Venues", "Vendors", "Events", "Hotels"];

/** One choice in the "Related to" picker; `value` is the `kind:id` form value. */
export type LinkOption = { value: string; label: string; group: LinkGroup };
