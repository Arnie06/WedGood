import "server-only";
import { z } from "zod";
import type { PlaceId } from "@/domain/places/address";
import { placeKey } from "@/domain/places/keys";
import { subdivisionFromText } from "@/domain/places/subdivisions";

/**
 * GeoNames adapter (ADR-043): finds a populated place by exact name in a country and
 * returns its GeoNames ID and first-level subdivision. Used for localities the U.S. Census
 * geocoder cannot place (outside the U.S., or without a street address).
 *
 * Off unless GEONAMES_USERNAME is set (a free GeoNames account; data is CC BY 4.0, so the
 * venue page credits GeoNames when an ID came from it). Only the locality name, country and
 * subdivision are sent. The host is fixed here.
 */
const ENDPOINT = "https://secure.geonames.org/searchJSON";
const TIMEOUT_MS = 6_000;

export function geonamesUsername(): string | null {
  const name = process.env.GEONAMES_USERNAME?.trim();
  return name && /^[A-Za-z0-9_.-]{1,64}$/.test(name) ? name : null;
}

const place = z.object({
  geonameId: z.number().int().positive(),
  name: z.string(),
  countryCode: z.string().optional(),
  adminName1: z.string().optional(),
  adminCodes1: z.object({ ISO3166_2: z.string().optional() }).partial().optional(),
});
const response = z.object({ geonames: z.array(place).max(50) });

export type GeonamesMatch = {
  placeId: PlaceId;
  name: string;
  subdivisionCode: string | null;
};

export type GeonamesResult =
  { status: "match"; match: GeonamesMatch } | { status: "ambiguous" } | { status: "none" };

export async function findLocality(
  input: { locality: string; countryCode: string; subdivisionCode: string | null },
  fetchImpl: typeof fetch = fetch,
): Promise<GeonamesResult> {
  const username = geonamesUsername();
  const name = input.locality.trim();
  if (!username || name === "" || name.length > 120 || !/^[A-Z]{2}$/.test(input.countryCode))
    return { status: "none" };
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    name_equals: name,
    country: input.countryCode,
    featureClass: "P",
    maxRows: "10",
    style: "FULL",
    username,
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
    const key = placeKey(name);
    const found = parsed.data.geonames
      .filter((g) => (g.countryCode ?? input.countryCode) === input.countryCode)
      .filter((g) => placeKey(g.name) === key)
      .map((g) => ({
        placeId: `geonames:${g.geonameId}` as const,
        name: g.name.slice(0, 120),
        subdivisionCode:
          (
            subdivisionFromText(input.countryCode, g.adminCodes1?.ISO3166_2) ??
            subdivisionFromText(input.countryCode, g.adminName1)
          )?.code ?? null,
      }))
      .filter((g) => !input.subdivisionCode || g.subdivisionCode === input.subdivisionCode);
    const first = found[0];
    if (!first) return { status: "none" };
    // Several towns by this name in the country, and no subdivision to tell them apart.
    return found.length === 1 ? { status: "match", match: first } : { status: "ambiguous" };
  } catch {
    return { status: "none" };
  }
}
