/**
 * Browsing saved venues and vendors by place (ADR-043): Country -> State/Province -> Region
 * -> City. Pure. Every level can be skipped; each level's options are narrowed by the levels
 * above it and counted from what is saved, so no option leads to nothing. "No region" is
 * always an option, so records without one are easy to find. Regions are the couple's own.
 */
import { placeSummary, type PlaceFields, type ReviewReason } from "./address";
import { countryByCode } from "./countries";
import { placeKey } from "./keys";
import type { Region } from "./regions";
import { subdivisionByCode, subdivisionLabel } from "./subdivisions";

export const NO_REGION_FILTER = "none";

export type PlaceFilters = {
  country: string | null;
  subdivision: string | null;
  /** A region id, NO_REGION_FILTER, or null for any. */
  region: string | null;
  /** A locality's place key. */
  city: string | null;
  /** Only records whose location needs a check. */
  review: boolean;
};

export const NO_PLACE_FILTERS: PlaceFilters = {
  country: null,
  subdivision: null,
  region: null,
  city: null,
  review: false,
};

export type Placed = {
  place: {
    fields: PlaceFields;
    regionId: string | null;
    reviewReason: ReviewReason | null;
    admin2: string | null;
  };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const one = (params: Record<string, string | string[] | undefined>, k: string) => {
  const v = params[k];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
};

/** Reads place filters from URL params; anything malformed is ignored, not guessed. */
export function parsePlaceFilters(
  params: Record<string, string | string[] | undefined>,
): PlaceFilters {
  const country = countryByCode(one(params, "country"))?.code ?? null;
  const subText = one(params, "state").toUpperCase();
  const subdivision =
    /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(subText) && (!country || subText.startsWith(`${country}-`))
      ? subText
      : null;
  const regionText = one(params, "region").toLowerCase();
  const region = regionText === NO_REGION_FILTER || UUID.test(regionText) ? regionText : null;
  const city = placeKey(one(params, "city")).slice(0, 120) || null;
  return {
    country: country ?? (subdivision ? subdivision.slice(0, 2) : null),
    subdivision,
    region,
    city,
    review: one(params, "review") === "1",
  };
}

export function hasPlaceFilter(f: PlaceFilters): boolean {
  return !!(f.country || f.subdivision || f.region || f.city || f.review);
}

type Level = "country" | "subdivision" | "region" | "city";

function matchesUpTo(item: Placed, f: PlaceFilters, level: Level | "all"): boolean {
  const p = item.place;
  if (f.review && !p.reviewReason) return false;
  if (f.country && p.fields.countryCode !== f.country) return false;
  if (level === "country") return true;
  if (f.subdivision && p.fields.subdivisionCode !== f.subdivision) return false;
  if (level === "subdivision") return true;
  if (f.region) {
    if (f.region === NO_REGION_FILTER ? p.regionId !== null : p.regionId !== f.region) return false;
  }
  if (level === "region") return true;
  if (f.city && placeKey(p.fields.locality) !== f.city) return false;
  return true;
}

export function matchesPlace(item: Placed, f: PlaceFilters): boolean {
  return matchesUpTo(item, f, "all");
}

export type FacetOption = { value: string; label: string; count: number };

export type PlaceFacets = {
  countries: FacetOption[];
  subdivisions: FacetOption[];
  /** The word for the subdivision level in the chosen country. */
  subdivisionLabel: string;
  regions: FacetOption[];
  cities: FacetOption[];
  /** How many need a location check, for the review filter. */
  needsReview: number;
};

function tally(entries: [string, string][]): FacetOption[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const [value, label] of entries) {
    const seen = counts.get(value);
    counts.set(value, { label: seen?.label ?? label, count: (seen?.count ?? 0) + 1 });
  }
  return [...counts.entries()]
    .map(([value, { label, count }]) => ({ value, label, count }))
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
}

/** Options for each level, each counted within the levels chosen above it. */
export function placeFacets(
  items: readonly Placed[],
  f: PlaceFilters,
  regions: readonly Region[],
): PlaceFacets {
  const names = new Map(regions.map((r) => [r.id, r.name]));
  const countries = tally(
    items
      .filter((i) => matchesUpTo(i, { ...NO_PLACE_FILTERS, review: f.review }, "country"))
      .flatMap((i) => {
        const c = countryByCode(i.place.fields.countryCode);
        return c ? [[c.code, c.name] as [string, string]] : [];
      }),
  );
  const subdivisions = tally(
    items
      .filter((i) => matchesUpTo(i, f, "country"))
      .flatMap((i) => {
        const s = subdivisionByCode(i.place.fields.subdivisionCode);
        return s ? [[s.code, s.name] as [string, string]] : [];
      }),
  );
  const inArea = items.filter((i) => matchesUpTo(i, f, "subdivision"));
  const withRegion = tally(
    inArea.flatMap((i) => {
      const id = i.place.regionId;
      const name = id ? names.get(id) : undefined;
      return id && name ? [[id, name] as [string, string]] : [];
    }),
  );
  const without = inArea.filter((i) => i.place.regionId === null).length;
  const regionOptions =
    without > 0
      ? [...withRegion, { value: NO_REGION_FILTER, label: "No region", count: without }]
      : withRegion;
  const cities = tally(
    items
      .filter((i) => matchesUpTo(i, f, "region"))
      .flatMap((i) => {
        const locality = i.place.fields.locality;
        return locality ? [[placeKey(locality), locality] as [string, string]] : [];
      }),
  );
  return {
    countries,
    subdivisions,
    subdivisionLabel: subdivisionLabel(f.country),
    regions: regionOptions,
    cities,
    needsReview: items.filter((i) => i.place.reviewReason !== null).length,
  };
}

/** The chosen steps as a path, each with the filters to go back up to it. */
export function browsePath(
  f: PlaceFilters,
  facets: PlaceFacets,
): { label: string; filters: PlaceFilters }[] {
  const steps: { label: string; filters: PlaceFilters }[] = [];
  const base = { ...NO_PLACE_FILTERS, review: f.review };
  if (f.country)
    steps.push({
      label: countryByCode(f.country)?.name ?? f.country,
      filters: { ...base, country: f.country },
    });
  if (f.subdivision)
    steps.push({
      label: subdivisionByCode(f.subdivision)?.name ?? f.subdivision,
      filters: { ...base, country: f.country, subdivision: f.subdivision },
    });
  if (f.region)
    steps.push({
      label:
        facets.regions.find((r) => r.value === f.region)?.label ??
        (f.region === NO_REGION_FILTER ? "No region" : "Region"),
      filters: { ...base, country: f.country, subdivision: f.subdivision, region: f.region },
    });
  if (f.city)
    steps.push({
      label: facets.cities.find((c) => c.value === f.city)?.label ?? f.city,
      filters: f,
    });
  return steps;
}

/** Place filters as URL params (empty ones left out). */
export function placeParams(f: PlaceFilters): Record<string, string> {
  return {
    ...(f.country && { country: f.country }),
    ...(f.subdivision && { state: f.subdivision }),
    ...(f.region && { region: f.region }),
    ...(f.city && { city: f.city }),
    ...(f.review && { review: "1" }),
  };
}

/**
 * Words a search should match a place by: street, city, county, state or province, postal
 * code, country and the region's name. A search for "Yountville" or "Wine country" finds it.
 */
export function placeSearchText(item: Placed, regions: readonly Region[]): string {
  const p = item.place;
  const region = regions.find((r) => r.id === p.regionId);
  return [placeSummary(p.fields), p.admin2, p.fields.street, p.fields.postalCode, region?.name]
    .filter(Boolean)
    .join(" ");
}
