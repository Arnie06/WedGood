/**
 * Where a venue or vendor is (ADR-043). Pure. Every part is optional: a record can be saved
 * with a country only, a city only, a full street address, or nothing at all.
 *
 * Kept separate from the destination (the browsing category people use to find it): a
 * locality stays "Yountville" while the destination is "Napa Valley".
 */
import { countryByCode, countryFromText } from "./countries";
import { placeKey } from "./keys";
import {
  subdivisionByCode,
  subdivisionFromText,
  subdivisionInCountry,
  subdivisionScheme,
} from "./subdivisions";

export const MAX_STREET = 200;
export const MAX_LOCALITY = 120;
export const MAX_POSTAL = 20;
export const MAX_ADMIN2 = 100;
export const MAX_ORIGINAL = 300;

export type PlaceFields = {
  street: string | null;
  locality: string | null;
  postalCode: string | null;
  /** ISO 3166-1 alpha-2. */
  countryCode: string | null;
  /** ISO 3166-2, always inside `countryCode`. */
  subdivisionCode: string | null;
};

export const EMPTY_PLACE: PlaceFields = {
  street: null,
  locality: null,
  postalCode: null,
  countryCode: null,
  subdivisionCode: null,
};

/** A stable place ID from a directory, namespaced by its source. */
export type PlaceId = `uscensus:${string}` | `geonames:${string}`;

export function isPlaceId(value: unknown): value is PlaceId {
  return typeof value === "string" && /^(uscensus|geonames):\d{1,12}$/.test(value);
}

export function hasAnyPlace(p: PlaceFields): boolean {
  return Object.values(p).some((v) => v !== null);
}

/** Same address, ignoring case, accents and spacing. */
export function samePlace(a: PlaceFields, b: PlaceFields): boolean {
  return (
    placeKey(a.street) === placeKey(b.street) &&
    placeKey(a.locality) === placeKey(b.locality) &&
    placeKey(a.postalCode) === placeKey(b.postalCode) &&
    (a.countryCode ?? "") === (b.countryCode ?? "") &&
    (a.subdivisionCode ?? "") === (b.subdivisionCode ?? "")
  );
}

/** Fills only the blanks of `base` from `extra`; never replaces what is there. */
export function fillBlanks(base: PlaceFields, extra: Partial<PlaceFields>): PlaceFields {
  const out = { ...base };
  for (const k of Object.keys(EMPTY_PLACE) as (keyof PlaceFields)[]) {
    if (out[k] === null && extra[k]) out[k] = extra[k] ?? null;
  }
  // A filled subdivision must sit in the country.
  if (
    out.subdivisionCode &&
    out.countryCode &&
    !subdivisionInCountry(out.subdivisionCode, out.countryCode)
  )
    out.subdivisionCode = base.subdivisionCode;
  return out;
}

const clean = (v: string | null | undefined, max: number): string | null => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  if (t === "") return null;
  return t.length > max ? t.slice(0, max).trim() : t;
};

/**
 * A short display line: "Yountville, California, United States". Street and postal code
 * are left to the full address so lists stay readable.
 */
export function placeSummary(p: PlaceFields): string | null {
  const sub = subdivisionByCode(p.subdivisionCode);
  const country = countryByCode(p.countryCode);
  const parts = [p.locality, sub?.name, country?.name].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * The one-line address kept in `candidates.location` for every screen that shows a place:
 * "6526 Yount St, Yountville, CA 94599, United States". U.S. addresses use the postal
 * state code; others use the subdivision name.
 */
export function formatAddressLine(p: PlaceFields): string | null {
  const sub = subdivisionByCode(p.subdivisionCode);
  const subText = sub ? (p.countryCode === "US" ? sub.code.slice(3) : sub.name) : null;
  const region = [subText, p.postalCode].filter(Boolean).join(" ");
  const country = countryByCode(p.countryCode)?.name ?? null;
  const parts = [p.street, p.locality, region || null, country].filter(Boolean);
  const line = parts.join(", ");
  return line === "" ? null : line.slice(0, 200);
}

/** Parts of a schema.org PostalAddress, as text, already stripped of markup. */
export type AddressParts = {
  streetAddress?: string | null;
  addressLocality?: string | null;
  addressRegion?: string | null;
  postalCode?: string | null;
  addressCountry?: string | null;
};

/**
 * Turns the parts of an imported address into fields. The country is read from the address
 * itself; when it names none, a U.S. state in the region field is the only thing that makes
 * it the U.S. Nothing is inferred from the city name.
 */
export function fieldsFromParts(parts: AddressParts): PlaceFields {
  let country = countryFromText(parts.addressCountry);
  const regionText = clean(parts.addressRegion, 100);
  if (!country && regionText && subdivisionFromText("US", regionText))
    country = countryByCode("US");
  const sub = country && regionText ? subdivisionFromText(country.code, regionText) : null;
  return {
    street: clean(parts.streetAddress, MAX_STREET),
    locality: clean(parts.addressLocality, MAX_LOCALITY),
    postalCode: clean(parts.postalCode, MAX_POSTAL),
    countryCode: country?.code ?? null,
    subdivisionCode: sub?.code ?? null,
  };
}

const US_ZIP = /^\d{5}(?:-\d{4})?$/;

/**
 * Reads a one-line address or place ("6526 Yount St, Yountville, CA 94599", "Sonoma,
 * California", "Florence, Tuscany, Italy"). Only takes what it is sure of: a country it can
 * name, a subdivision of that country, and the part before it as the locality. Returns
 * nulls for anything it cannot place, so the caller can ask the member to check.
 */
export function fieldsFromLine(line: string | null | undefined): PlaceFields {
  const parts = (line ?? "")
    .split(",")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const out: PlaceFields = { ...EMPTY_PLACE };
  if (parts.length === 0) return out;

  // Country at the end, when named.
  // A bare two-letter tail is a U.S. state ("Napa, CA"), not Canada; only "US"/"UK" count.
  const lastText = parts.at(-1) ?? "";
  const lastCountry =
    parts.length > 1 && (lastText.length > 2 || /^(US|UK)$/i.test(lastText))
      ? countryFromText(lastText)
      : null;
  // "Atlanta, Georgia": a U.S. state and a country by the same name. Don't guess.
  if (lastCountry && lastCountry.code !== "US" && subdivisionFromText("US", lastText))
    return EMPTY_PLACE;
  if (lastCountry) {
    out.countryCode = lastCountry.code;
    // "London, England": England names the nation as well as the country; keep it.
    if (!(lastCountry.code === "GB" && subdivisionFromText("GB", parts.at(-1)))) parts.pop();
  }
  // "…, CA, 94599"
  if (parts.length > 1 && US_ZIP.test(parts.at(-1) ?? "")) {
    out.postalCode = parts.pop() ?? null;
  }
  const tail = parts.at(-1) ?? "";
  // "CA 94599" or "California 94599"
  const zip = /^(.*?)\s+(\d{5}(?:-\d{4})?)$/.exec(tail);
  const regionText = zip ? (zip[1] ?? "") : tail;
  const country = out.countryCode ?? "US";
  const sub = parts.length > 1 || out.countryCode ? subdivisionFromText(country, regionText) : null;
  if (sub && (out.countryCode !== null || country === "US")) {
    out.countryCode = country;
    out.subdivisionCode = sub.code;
    if (zip) out.postalCode ??= zip[2] ?? null;
    parts.pop();
  } else if (out.countryCode && subdivisionScheme(out.countryCode) === null) {
    // A country we keep no list for: only a lone part is clearly the locality
    // ("Monte Carlo, Monaco"). Anything longer is left for the member to fill in.
    if (parts.length !== 1) return { ...EMPTY_PLACE, countryCode: out.countryCode };
  } else if (!out.countryCode) {
    // Nothing we can place with confidence.
    return EMPTY_PLACE;
  }
  // What is left: [street…, locality]. A part with digits first is a street, not a town.
  const locality = parts.at(-1);
  if (locality && !/\d/.test(locality)) {
    out.locality = clean(locality, MAX_LOCALITY);
    parts.pop();
  }
  if (parts.length > 0) out.street = clean(parts.join(", "), MAX_STREET);
  return out;
}

/** Why a saved location needs a person to check it. */
export type ReviewReason = "incomplete" | "ambiguous" | "not_found" | "conflict";

export function isReviewReason(value: unknown): value is ReviewReason {
  return (
    value === "incomplete" || value === "ambiguous" || value === "not_found" || value === "conflict"
  );
}

export function reviewReasonText(reason: ReviewReason): string {
  switch (reason) {
    case "incomplete":
      return "Only part of the address was found. Check the city, state or country.";
    case "ambiguous":
      return "The page listed more than one address, or the address matched more than one place. Choose the one where events happen.";
    case "not_found":
      return "We couldn't match this location to a country and city. Fill in what you know.";
    case "conflict":
      return "The saved location and the state chosen earlier disagree. Check which is right.";
  }
}

/** Where the address fields came from. */
export type AddressSource = "manual" | "website" | "geocoder" | "location_text";

export function isAddressSource(value: unknown): value is AddressSource {
  return (
    value === "manual" || value === "website" || value === "geocoder" || value === "location_text"
  );
}

export function addressSourceText(source: AddressSource): string {
  switch (source) {
    case "manual":
      return "Entered by you";
    case "website":
      return "From their website";
    case "geocoder":
      return "Matched by the U.S. Census Bureau geocoder";
    case "location_text":
      return "Read from the saved location";
  }
}
