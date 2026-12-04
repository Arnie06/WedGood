import "server-only";
import { z } from "zod";
import type { PlaceFields, PlaceId } from "@/domain/places/address";
import { placeKey } from "@/domain/places/keys";
import { usSubdivision } from "@/domain/places/subdivisions";

/**
 * U.S. Census Bureau Geocoder adapter (ADR-036, ADR-043). Free, no key, official: it
 * matches a U.S. street address and returns the state, county, postal city and, inside a
 * town or census-designated place, that place's GEOID (a stable directory ID). It does not
 * match a bare city ("Sonoma, CA"); callers keep what the member or the page gave.
 *
 * Off unless REGION_GEOCODER=census. Only the address text is sent: no member, guest or
 * workspace details. The host is fixed here; nothing user-supplied picks the URL.
 */
const ENDPOINT = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";
const TIMEOUT_MS = 6_000;

export function censusGeocoderEnabled(): boolean {
  return process.env.REGION_GEOCODER?.trim().toLowerCase() === "census";
}

const geography = z.object({
  STUSAB: z.string().optional(),
  NAME: z.string().optional(),
  BASENAME: z.string().optional(),
  GEOID: z.string().optional(),
});
const match = z.object({
  matchedAddress: z.string().optional(),
  addressComponents: z
    .object({
      city: z.string().optional(),
      state: z.string().optional(),
      zip: z.string().optional(),
    })
    .partial()
    .optional(),
  geographies: z.object({
    States: z.array(geography).optional(),
    Counties: z.array(geography).optional(),
    "Incorporated Places": z.array(geography).optional(),
    "Census Designated Places": z.array(geography).optional(),
  }),
});
const response = z.object({
  result: z.object({ addressMatches: z.array(match).max(50) }),
});

export type CensusMatch = {
  fields: PlaceFields;
  /** GEOID of the town or census-designated place, when the address is inside one. */
  placeId: PlaceId | null;
  county: string | null;
  /** The address as the Census matched it, kept for the member to compare. */
  matchedAddress: string | null;
};

export type CensusResult =
  | { status: "match"; match: CensusMatch }
  /** More than one different place matched; the caller must ask. */
  | { status: "ambiguous"; matches: CensusMatch[] }
  | { status: "none" };

/** "YOUNTVILLE" -> "Yountville"; used only when the Census gave no place name. */
function titleCase(text: string): string {
  return text.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

function toMatch(m: z.infer<typeof match>, street: string | null): CensusMatch | null {
  const sub = usSubdivision(m.geographies.States?.[0]?.STUSAB ?? "");
  if (!sub) return null;
  const place =
    m.geographies["Incorporated Places"]?.[0] ?? m.geographies["Census Designated Places"]?.[0];
  const geoid = place?.GEOID && /^\d{1,12}$/.test(place.GEOID) ? place.GEOID : null;
  const city = m.addressComponents?.city?.trim();
  // The place name when the address is inside one; otherwise the postal city.
  const locality = place?.BASENAME?.trim() || (city ? titleCase(city) : null);
  const zip = m.addressComponents?.zip?.trim();
  return {
    fields: {
      street,
      locality: locality ? locality.slice(0, 120) : null,
      postalCode: zip && /^\d{5}$/.test(zip) ? zip : null,
      countryCode: "US",
      subdivisionCode: sub.code,
    },
    placeId: geoid && place?.BASENAME ? `uscensus:${geoid}` : null,
    county: m.geographies.Counties?.[0]?.NAME?.trim().slice(0, 100) || null,
    matchedAddress: m.matchedAddress?.slice(0, 300) ?? null,
  };
}

/**
 * Looks up one U.S. street address. `street` is what the caller will store as the street
 * (the Census upper-cases its own copy). Returns "none" when there is no match, the service
 * fails or times out, or the lookup is turned off.
 */
export async function geocodeUsAddress(
  oneLine: string,
  street: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<CensusResult> {
  if (!censusGeocoderEnabled()) return { status: "none" };
  const text = oneLine.trim();
  // A bare place name never matches; skip the round trip unless there is a house number.
  if (text === "" || text.length > 300 || !/\d/.test(text)) return { status: "none" };
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    address: text,
    benchmark: "Public_AR_Current",
    vintage: "Current_Current",
    layers: "States,Counties,Incorporated Places,Census Designated Places",
    format: "json",
  }).toString();
  try {
    const res = await fetchImpl(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json", "user-agent": "WeddingWorkspace-PlaceLookup/0.2" },
    });
    if (!res.ok) return { status: "none" };
    const parsed = response.safeParse(await res.json());
    if (!parsed.success) return { status: "none" };
    const matches = parsed.data.result.addressMatches
      .map((m) => toMatch(m, street))
      .filter((m): m is CensusMatch => m !== null);
    const first = matches[0];
    if (!first) return { status: "none" };
    // Several matches for the same place (both sides of a street) are still one answer.
    const distinct = new Map(
      matches.map((m) => [
        `${m.fields.subdivisionCode}|${placeKey(m.fields.locality)}|${m.fields.postalCode}`,
        m,
      ]),
    );
    return distinct.size === 1
      ? { status: "match", match: first }
      : { status: "ambiguous", matches: [...distinct.values()].slice(0, 5) };
  } catch {
    // Network failure, timeout or bad JSON: the caller keeps what it has.
    return { status: "none" };
  }
}
