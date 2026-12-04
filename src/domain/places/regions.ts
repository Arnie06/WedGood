/**
 * Regions (ADR-043, amendment 2): names a couple gives to groups of places, such as "Wine
 * country" or "Up the coast". Wholly the couple's own: nothing suggests or assigns one;
 * each venue or vendor gets a region only when someone chooses it. Pure.
 */
export type Region = { id: string; name: string; version: number };

export const MAX_REGION_NAME = 120;

export function parseRegionName(
  raw: string | null | undefined,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = (raw ?? "").replace(/\s+/g, " ").trim();
  if (name === "") return { ok: false, error: "Give the region a name." };
  if (name.length > MAX_REGION_NAME)
    return { ok: false, error: `Use ${MAX_REGION_NAME} characters or fewer.` };
  return { ok: true, name };
}

/** Regions in name order, for pickers and lists. */
export function sortRegions<T extends { name: string }>(regions: readonly T[]): T[] {
  return [...regions].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}
