import "server-only";
import { resolvePlace, type PlaceInput, type SavedPlace } from "@/domain/places/resolve";
import { geocodeUsAddress } from "./census";
import { findLocality } from "./geonames";

/** `resolvePlace` with the real directory lookups. */
export function resolveCandidatePlace(
  input: PlaceInput,
  previous: SavedPlace | null,
): Promise<SavedPlace> {
  return resolvePlace(input, previous, {
    census: (oneLine, street) => geocodeUsAddress(oneLine, street),
    locality: (q) => findLocality(q),
  });
}
