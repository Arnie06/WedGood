import type { WorkspaceCrumb } from "./breadcrumb-trail";

/**
 * Static sections used by the sample workspace. Live navigation uses the
 * workspace sections below. All paths are relative to the workspace.
 */
type PreviewGroupKey = "home" | "discover" | "plan" | "guests" | "more";
export type PhaseKey = "vendors" | "plan" | "guests" | "money" | "share";
export type NavGroupKey = PreviewGroupKey | PhaseKey | "settings";

export type NavTool = { name: string; description: string };

export type NavSection = {
  key: NavGroupKey;
  label: string;
  segment: string;
};

export type NavGroup = NavSection & {
  summary: string;
  tools: readonly NavTool[];
};

export const navGroups: readonly NavGroup[] = [
  {
    key: "home",
    label: "Home",
    segment: "",
    summary: "Your next steps and an overview of the plan.",
    tools: [],
  },
  {
    key: "discover",
    label: "Discover",
    segment: "discover",
    summary: "Gather venues and vendors you love, then compare them fairly.",
    tools: [
      {
        name: "Venues & vendors",
        description: "Save candidates with their source link, capacity and pricing details.",
      },
      {
        name: "Compare",
        description:
          "Line up two to four proposals on the same guest count, with unknown costs kept visible.",
      },
    ],
  },
  {
    key: "plan",
    label: "Plan",
    segment: "plan",
    summary: "Tasks, money, vendors and the day itself, all in one place.",
    tools: [
      {
        name: "Tasks & calendar",
        description: "A date-aware checklist and agenda you can adjust.",
      },
      {
        name: "Budget",
        description: "Targets, estimates, commitments and recorded payments, kept distinct.",
      },
      { name: "Vendor pipeline", description: "Track each vendor from first contact to booked." },
      { name: "Mood boards", description: "Photos, palettes, links and notes." },
      { name: "Wedding day", description: "An ordered timeline with owners and contacts." },
    ],
  },
  {
    key: "guests",
    label: "Guests",
    segment: "guests",
    summary: "Households, invitations, responses and seating.",
    tools: [
      { name: "Guest list", description: "People and households, with private details protected." },
      {
        name: "Invitations & RSVPs",
        description: "Event-specific invitations guests answer without an account.",
      },
      {
        name: "Seating",
        description: "Tables within capacity, with meal counts that stay current.",
      },
      { name: "Guest website", description: "Share only the details you choose to publish." },
    ],
  },
  {
    key: "more",
    label: "More",
    segment: "more",
    summary: "Packages for the people helping you, and workspace settings.",
    tools: [
      {
        name: "Packages",
        description: "Preview and create recipient-specific PDF and CSV handoffs.",
      },
      { name: "Settings", description: "Wedding details, collaborators and data export." },
    ],
  },
];

/**
 * The five workspace sections between Home and Settings, in menu order. Each lands on an
 * overview page; the tools inside keep their own URLs (docs/04-UX-FLOWS.md, ADR-042).
 */
export const planningPhases = {
  vendors: { key: "vendors", label: "Vendors", segment: "vendors" },
  plan: { key: "plan", label: "Plan", segment: "plan/overview" },
  guests: { key: "guests", label: "Guests", segment: "guests/overview" },
  money: { key: "money", label: "Money", segment: "money" },
  share: { key: "share", label: "Share", segment: "share" },
} satisfies Record<PhaseKey, NavSection>;

export const workspaceSections: readonly NavSection[] = [
  { key: "home", label: "Home", segment: "" },
  ...Object.values(planningPhases),
  { key: "settings", label: "Settings", segment: "settings" },
];

export function navHref(basePath: string, group: NavSection): string {
  return group.segment ? `${basePath}/${group.segment}` : basePath;
}

export function getNavGroup(key: PreviewGroupKey): NavGroup {
  const group = navGroups.find((candidate) => candidate.key === key);
  if (!group) throw new Error(`Unknown navigation group ${key}`);
  return group;
}

export type WorkspaceNavItem = {
  path: string;
  label: string;
  description?: string;
  exact?: boolean;
  aliases?: readonly string[];
};
export type WorkspaceNavItems = Partial<Record<NavGroupKey, readonly WorkspaceNavItem[]>>;

export function workspaceNavLocation(
  path: string,
  items: WorkspaceNavItems,
  sections: readonly NavSection[],
): { group: NavSection; item?: WorkspaceNavItem } | undefined {
  const landing = sections.find(({ segment }) => path === segment);
  if (landing) return { group: landing };
  const grouped = sections.flatMap((group) =>
    (items[group.key] ?? []).flatMap((item) =>
      [item.path, ...(item.aliases ?? [])].map((prefix) => ({ group, item, prefix })),
    ),
  );
  return grouped
    .filter(
      ({ item, prefix }) =>
        path === prefix || ((!item.exact || prefix !== item.path) && path.startsWith(prefix + "/")),
    )
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
}

const detailRoutes: readonly { match: RegExp; label: string }[] = [
  { match: /^discover\/new$/, label: "Save a venue or vendor" },
  {
    match: /^discover\/(?!compare$|venues$|vendors$|destinations$)[^/]+$/,
    label: "Venue or vendor",
  },
  { match: /^discover\/[^/]+\/book$/, label: "Record a booking" },
  { match: /^discover\/[^/]+\/quotes\/new$/, label: "New quote" },
  { match: /^discover\/[^/]+\/quotes\/[^/]+$/, label: "Quote details" },
  { match: /^discover\/(venues|vendors)\/compare$/, label: "Side by side" },
  { match: /^discover\/compare\/new$/, label: "New comparison" },
  { match: /^discover\/compare\/[^/]+$/, label: "Comparison details" },
  { match: /^plan\/tasks\/[^/]+$/, label: "Task details" },
  { match: /^plan\/review-dates$/, label: "Review dates" },
  { match: /^plan\/events\/[^/]+\/guests$/, label: "Event guest list" },
  { match: /^plan\/events\/[^/]+$/, label: "Event details" },
  { match: /^plan\/events\/[^/]+\/shuttles$/, label: "Shuttles" },
  { match: /^plan\/events\/[^/]+\/meals$/, label: "Meal plan" },
  { match: /^plan\/events\/[^/]+\/vendors$/, label: "Vendors" },
  { match: /^plan\/events\/[^/]+\/agenda$/, label: "Agenda" },
  { match: /^plan\/events\/[^/]+\/budget$/, label: "Budget" },
  { match: /^plan\/day-of\/[^/]+$/, label: "Event timeline" },
  { match: /^plan\/day-of\/[^/]+\/check-in$/, label: "Check-in" },
  { match: /^plan\/day-of\/[^/]+\/handoff$/, label: "Handoff" },
  { match: /^plan\/budget\/bookings\/[^/]+$/, label: "Booking details" },
  { match: /^plan\/budget\/bookings\/[^/]+\/amend$/, label: "Amend booking" },
  { match: /^plan\/packages\/new$/, label: "New package" },
  { match: /^plan\/packages\/[^/]+$/, label: "Package details" },
  { match: /^guests\/import$/, label: "Import guests" },
  { match: /^guests\/(?!invitations$|messages$|overview$)[^/]+$/, label: "Guest details" },
  { match: /^plan\/events\/[^/]+\/seating$/, label: "Seating plan" },
  { match: /^plan\/events\/[^/]+\/seating\/versions\/[^/]+$/, label: "Saved version" },
  { match: /^design\/[^/]+$/, label: "Mood board" },
  { match: /^website\/preview$/, label: "Website preview" },
];

export function workspaceCrumbs(
  path: string,
  items: WorkspaceNavItems,
  sections: readonly NavSection[],
): WorkspaceCrumb[] {
  if (!path) return [];
  const location = workspaceNavLocation(path, items, sections);
  const group = location?.group ?? sections.find(({ segment }) => path.startsWith(segment + "/"));
  if (!group) return [];

  const crumbs: WorkspaceCrumb[] = [{ path: "", label: "Home" }];
  if (group.segment) crumbs.push({ path: group.segment, label: group.label });
  if (path === group.segment) return crumbs;
  if (location?.item?.aliases?.some((prefix) => path === prefix || path.startsWith(prefix + "/"))) {
    crumbs.push(location.item);
  }
  const segments = path.split("/");
  for (let count = 1; count <= segments.length; count++) {
    const current = segments.slice(0, count).join("/");
    if (current === group.segment) continue;
    // All saved is a sibling of the specialist directories.
    if (current === "discover" && location?.item?.path !== current) continue;
    const label =
      items[group.key]?.find((item) => item.path === current && (!item.exact || current === path))
        ?.label ?? detailRoutes.find(({ match }) => match.test(current))?.label;
    if (label) crumbs.push({ path: current, label });
  }
  return crumbs;
}
