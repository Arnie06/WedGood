import { hasAnyPlace } from "@/domain/places/address";
import { NO_REGION } from "@/domain/places/input";
import type { SavedPlace } from "@/domain/places/resolve";
import type { PlaceDefaults, SavedPlaceInfo } from "./place-fields";

/** The edit form starts from what is saved. */
export function placeFormDefaults(place: SavedPlace): PlaceDefaults {
  const f = place.fields;
  return {
    street: f.street ?? "",
    locality: f.locality ?? "",
    postalCode: f.postalCode ?? "",
    country: f.countryCode ?? "",
    subdivision: f.subdivisionCode ?? "",
    region: place.regionId ?? NO_REGION,
  };
}

export function savedPlaceInfo(place: SavedPlace): SavedPlaceInfo {
  return {
    legacyText: !hasAnyPlace(place.fields) ? place.location : null,
    reviewReason: place.reviewReason,
  };
}
