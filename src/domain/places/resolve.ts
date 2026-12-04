/**
 * Decides what a save stores for a venue's or vendor's location (ADR-043). Pure: the
 * directory lookups are passed in, so this is tested without the network or the database.
 *
 * Rules:
 * - What the member typed is never replaced. Lookups only fill blanks and add a place ID
 *   and county, and only when they agree with what is there.
 * - An unchanged location keeps its earlier lookups (no repeat requests).
 * - A website address that was incomplete or ambiguous is flagged until the member
 *   confirms it. A record can always be saved, flagged or not, with or without a region.
 * - The region is only ever what the member chose; nothing assigns one automatically.
 */
import {
  EMPTY_PLACE,
  fieldsFromLine,
  fillBlanks,
  formatAddressLine,
  hasAnyPlace,
  samePlace,
  type AddressSource,
  type PlaceFields,
  type PlaceId,
  type ReviewReason,
} from "./address";
import { placeKey } from "./keys";

/** How an imported address looked when the lookup read it. */
export type ImportStatus = "clear" | "incomplete" | "ambiguous" | "not_found";

export type PlaceProvenance = {
  /** "website" while the address fields still hold what a page lookup filled in. */
  origin: "manual" | "website";
  /** The address as the page gave it. */
  original: string | null;
  sourceUrl: string | null;
  importStatus: ImportStatus | null;
  /** The member ticked "This is where events happen". */
  confirmed: boolean;
  /** The member ticked "Remove this old location text" (only offered with no fields). */
  clearLegacy?: boolean | undefined;
};

export type PlaceInput = {
  fields: PlaceFields;
  /** The member's own region, or null for none. */
  regionId: string | null;
  provenance: PlaceProvenance;
};

export type SavedPlace = {
  fields: PlaceFields;
  placeId: string | null;
  admin2: string | null;
  source: AddressSource | null;
  original: string | null;
  sourceUrl: string | null;
  reviewReason: ReviewReason | null;
  regionId: string | null;
  /** The one-line text other screens show (`candidates.location`). */
  location: string | null;
};

export type CensusLookup = (
  oneLine: string,
  street: string | null,
) => Promise<
  | {
      status: "match";
      match: { fields: PlaceFields; placeId: PlaceId | null; county: string | null };
    }
  | { status: "ambiguous" }
  | { status: "none" }
>;

export type LocalityLookup = (input: {
  locality: string;
  countryCode: string;
  subdivisionCode: string | null;
}) => Promise<
  | { status: "match"; match: { placeId: PlaceId; subdivisionCode: string | null } }
  | { status: "ambiguous" }
  | { status: "none" }
>;

export type PlaceDeps = {
  census: CensusLookup;
  locality: LocalityLookup;
};

const IMPORT_REVIEW: Record<ImportStatus, ReviewReason | null> = {
  clear: null,
  incomplete: "incomplete",
  ambiguous: "ambiguous",
  not_found: "not_found",
};

export async function resolvePlace(
  input: PlaceInput,
  previous: SavedPlace | null,
  deps: PlaceDeps,
): Promise<SavedPlace> {
  let fields = input.fields;
  const { provenance } = input;

  // A whole address pasted into Street with nothing else: read it.
  if (
    fields.street?.includes(",") &&
    !fields.locality &&
    !fields.subdivisionCode &&
    !fields.countryCode &&
    !fields.postalCode
  ) {
    const read = fieldsFromLine(fields.street);
    if (read.locality || read.countryCode) fields = read;
  }

  // Nothing structured. An older free-text location stays exactly as it was, still flagged.
  // A page address we could not read into fields is kept as text and flagged the same way.
  if (!hasAnyPlace(fields) && provenance.clearLegacy && provenance.origin !== "website") {
    return {
      fields: EMPTY_PLACE,
      placeId: null,
      admin2: null,
      source: null,
      original: null,
      sourceUrl: null,
      reviewReason: null,
      regionId: input.regionId,
      location: null,
    };
  }
  if (!hasAnyPlace(fields)) {
    const imported = provenance.origin === "website" && provenance.original !== null;
    const legacy = imported
      ? provenance.original
      : previous && !hasAnyPlace(previous.fields)
        ? previous.location
        : null;
    return {
      fields: EMPTY_PLACE,
      placeId: null,
      admin2: null,
      source: null,
      original: imported ? provenance.original : (previous?.original ?? null),
      sourceUrl: imported ? provenance.sourceUrl : (previous?.sourceUrl ?? null),
      reviewReason:
        legacy && !provenance.confirmed
          ? imported
            ? "not_found"
            : (previous?.reviewReason ?? "not_found")
          : null,
      regionId: input.regionId,
      location: legacy ? legacy.slice(0, 200) : null,
    };
  }

  let placeId: string | null = null;
  let admin2: string | null = null;
  let source: AddressSource;
  let review: ReviewReason | null = null;
  let original = previous?.original ?? null;
  let sourceUrl = previous?.sourceUrl ?? null;

  if (previous && samePlace(fields, previous.fields)) {
    placeId = previous.placeId;
    admin2 = previous.admin2;
    source = previous.source ?? "manual";
    review = previous.reviewReason;
  } else {
    source = provenance.origin === "website" ? "website" : "manual";
    // The page's own text and link stay beside the fields even after the member edits them.
    if (provenance.original) {
      original = provenance.original;
      sourceUrl = provenance.sourceUrl;
    }
    // A U.S. street address: the Census adds the place ID, county and any blanks.
    if ((fields.countryCode ?? "US") === "US" && fields.street) {
      const oneLine = formatAddressLine({ ...fields, countryCode: "US" }) ?? fields.street;
      const found = await deps.census(oneLine, fields.street);
      if (found.status === "match") {
        const m = found.match;
        if (!fields.subdivisionCode || fields.subdivisionCode === m.fields.subdivisionCode) {
          const sameLocality =
            !fields.locality || placeKey(fields.locality) === placeKey(m.fields.locality);
          fields = fillBlanks(fields, m.fields);
          admin2 = m.county;
          if (sameLocality) placeId = m.placeId;
        } else {
          review = "conflict";
        }
      } else if (found.status === "ambiguous") {
        review = "ambiguous";
      }
    }
    // Otherwise a directory ID for the locality, when it is the only one by that name.
    if (!placeId && !review && fields.locality && fields.countryCode) {
      const found = await deps.locality({
        locality: fields.locality,
        countryCode: fields.countryCode,
        subdivisionCode: fields.subdivisionCode,
      });
      if (found.status === "match") {
        placeId = found.match.placeId;
        fields = fillBlanks(fields, { subdivisionCode: found.match.subdivisionCode });
      }
    }
    if (provenance.origin === "website") {
      review ??= provenance.importStatus ? IMPORT_REVIEW[provenance.importStatus] : null;
      if (!review && (!fields.locality || !fields.countryCode)) review = "incomplete";
    }
  }
  if (provenance.confirmed) review = null;

  return {
    fields,
    placeId: fields.locality ? placeId : null,
    admin2,
    source,
    original,
    sourceUrl,
    reviewReason: review,
    regionId: input.regionId,
    location: formatAddressLine(fields),
  };
}
