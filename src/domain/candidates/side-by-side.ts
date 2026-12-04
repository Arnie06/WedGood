/**
 * Side-by-side comparison of saved venues or vendors. Pure and deterministic.
 *
 * This is a quick look at what the couple saved, not a quote comparison (ADR-031 keeps those
 * normalized to one scenario). So a "best" mark is only given where the values really are
 * comparable: a known value on the same footing for at least two of the picks. Unknown values
 * are never treated as zero and never win.
 */
import type { PriceBasis } from "./categories";

export const SIDE_BY_SIDE_MIN = 2;
export const SIDE_BY_SIDE_MAX = 4;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The ids to compare, from `?ids=a&ids=b` or `?ids=a,b`: well-formed, de-duplicated, in the
 * order given, and at most SIDE_BY_SIDE_MAX of them.
 */
export function parseSideBySideIds(raw: string | string[] | undefined): string[] {
  const values = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw])
    .flatMap((value) => value.split(","))
    .map((value) => value.trim().toLowerCase())
    .filter((value) => UUID.test(value));
  return [...new Set(values)].slice(0, SIDE_BY_SIDE_MAX);
}

/** `ids=a&ids=b`, for links that add or remove one pick. */
export function sideBySideQuery(ids: readonly string[]): string {
  const query = new URLSearchParams();
  for (const id of ids) query.append("ids", id);
  return query.toString();
}

type Ranked = { id: string; value: number | null };

/**
 * Ids holding the highest (or lowest) known value. Ties all win. Nothing wins when fewer than
 * two picks have a known value, or when every known value is the same (nothing stands out).
 */
export function bestIds(values: readonly Ranked[], direction: "high" | "low"): Set<string> {
  const known = values.filter((v): v is { id: string; value: number } => v.value !== null);
  if (known.length < 2) return new Set();
  const numbers = known.map((v) => v.value);
  const best = direction === "high" ? Math.max(...numbers) : Math.min(...numbers);
  if (numbers.every((n) => n === best)) return new Set();
  return new Set(known.filter((v) => v.value === best).map((v) => v.id));
}

export type PriceFacts = {
  id: string;
  priceMinor: number | null;
  priceBasis: PriceBasis | null;
  priceCurrency: string | null;
};

export type LowestPrice =
  | { status: "marked"; ids: Set<string> }
  /** Fewer than two prices to set against each other. */
  | { status: "too_few" }
  /** Prices exist but are quoted on different bases or in another currency. */
  | { status: "not_comparable" };

/**
 * The lowest price, but only between prices in the wedding's currency on the same basis
 * (whole event against whole event, per guest against per guest). Per-guest prices are not
 * multiplied out here: that is an estimate, and a "lowest" mark must rest on what was quoted.
 */
export function lowestPrice(items: readonly PriceFacts[], currency: string): LowestPrice {
  const priced = items.filter(
    (i) => i.priceMinor !== null && i.priceBasis !== null && i.priceCurrency !== null,
  );
  if (priced.length < 2) return { status: "too_few" };
  const comparable = priced.filter((i) => i.priceCurrency === currency);
  const bases = new Set(comparable.map((i) => i.priceBasis));
  if (comparable.length !== priced.length || bases.size !== 1) return { status: "not_comparable" };
  return {
    status: "marked",
    ids: bestIds(
      comparable.map((i) => ({ id: i.id, value: i.priceMinor })),
      "low",
    ),
  };
}

/**
 * Whether a row shows the same thing for every pick, for "Show only differences". Values are
 * the visible text of each cell, so two unknowns count as the same.
 */
export function allSame(values: readonly string[]): boolean {
  return values.length < 2 || values.every((v) => v === values[0]);
}
