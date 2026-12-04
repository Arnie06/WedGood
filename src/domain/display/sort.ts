/**
 * Column sorting for Table views. The URL carries the choice (`?sort=<column>&dir=asc|desc`), so a
 * sorted table can be shared and survives a reload. With no choice the page's own order stands
 * (date order for events, household order for guests). Pure.
 */
export type SortDir = "asc" | "desc";
export type SortValue = string | number | null | undefined;
export type SortState = { key: string; dir: SortDir } | null;

export const SORT_PARAM = "sort";
export const DIR_PARAM = "dir";

const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);

/** The requested sort, if it names a column that can be sorted; anything else means no sort. */
export function parseSort(
  query: Readonly<Record<string, unknown>>,
  sortable: ReadonlySet<string>,
): SortState {
  const key = first(query[SORT_PARAM]);
  if (typeof key !== "string" || !sortable.has(key)) return null;
  return { key, dir: first(query[DIR_PARAM]) === "desc" ? "desc" : "asc" };
}

/** Choosing the sorted column again flips it; choosing another starts ascending. */
export function nextSort(current: SortState, key: string): { key: string; dir: SortDir } {
  return { key, dir: current?.key === key && current.dir === "asc" ? "desc" : "asc" };
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const isEmpty = (v: SortValue) => v === null || v === undefined || v === "";

/**
 * Compares two values for the given direction. Blanks (unknown dates, no owner) always go last, in
 * either direction, so flipping a column never buries the records that have a value.
 */
export function compareSortValues(a: SortValue, b: SortValue, dir: SortDir): number {
  if (isEmpty(a) && isEmpty(b)) return 0;
  if (isEmpty(a)) return 1;
  if (isEmpty(b)) return -1;
  const raw =
    typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
  return dir === "asc" ? raw : -raw;
}

/** A stable sort: rows that compare equal keep the page's own order. */
export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, dir: SortDir): T[] {
  return rows
    .map((row, index) => ({ row, index, v: value(row) }))
    .sort((x, y) => compareSortValues(x.v, y.v, dir) || x.index - y.index)
    .map(({ row }) => row);
}
