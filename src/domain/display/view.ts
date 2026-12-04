/**
 * How a page shows its records: a table, a list or a grid of cards. Every listing page offers all
 * three, always in this order. The URL (`?layout=`) wins for one visit; otherwise the person's saved
 * default; otherwise the page's own usual view, so nothing changes until someone chooses.
 */
export const LIST_VIEWS = ["table", "list", "grid"] as const;
export type ListView = (typeof LIST_VIEWS)[number];

export const LIST_VIEW_LABELS: Record<ListView, string> = {
  table: "Table",
  list: "List",
  grid: "Grid",
};

/** The saved default: one of the views, or "auto" for each page's usual view. */
export const VIEW_DEFAULTS = ["auto", ...LIST_VIEWS] as const;
export type ViewDefault = (typeof VIEW_DEFAULTS)[number];

export const VIEW_DEFAULT_LABELS: Record<ViewDefault, string> = {
  auto: "Each page’s usual view",
  table: "Table",
  list: "List",
  grid: "Grid",
};

/** The query parameter a view link sets. `view` is already taken by some pages (archived guests). */
export const VIEW_PARAM = "layout";

export function isListView(value: unknown): value is ListView {
  return typeof value === "string" && (LIST_VIEWS as readonly string[]).includes(value);
}

export function isViewDefault(value: unknown): value is ViewDefault {
  return typeof value === "string" && (VIEW_DEFAULTS as readonly string[]).includes(value);
}

/** Anything missing or unrecognised falls back to "auto". */
export function parseViewDefault(value: unknown): ViewDefault {
  return isViewDefault(value) ? value : "auto";
}

export function resolveView({
  requested,
  saved,
  usual,
}: {
  requested: unknown;
  saved: unknown;
  usual: ListView;
}): ListView {
  const wanted = Array.isArray(requested) ? requested[0] : requested;
  if (isListView(wanted)) return wanted;
  if (isListView(saved)) return saved;
  return usual;
}

/**
 * The link for one view, keeping every other query value (filters, tabs, archived) as it is.
 * Params that are empty or absent are dropped.
 */
export function viewHref(
  path: string,
  query: Readonly<Record<string, string | readonly string[] | undefined>>,
  view: ListView,
): string {
  const next = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) {
    if (key === VIEW_PARAM) continue;
    const value = typeof raw === "string" ? raw : raw?.[0];
    if (value) next.set(key, value);
  }
  next.set(VIEW_PARAM, view);
  return `${path}?${next}`;
}
