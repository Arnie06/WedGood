/**
 * Reads the location part of the venue and vendor form (ADR-043). Pure. Every field is
 * optional. Codes are checked against our tables; a region ID is checked for shape here,
 * and the database refuses one that is not this wedding's.
 */
import { MAX_LOCALITY, MAX_ORIGINAL, MAX_POSTAL, MAX_STREET, type PlaceFields } from "./address";
import { countryByCode } from "./countries";
import type { ImportStatus, PlaceInput } from "./resolve";
import { subdivisionByCode, subdivisionInCountry } from "./subdivisions";

export const PLACE_FIELDS = [
  "street",
  "locality",
  "subdivision",
  "postalCode",
  "country",
  "region",
  "addressOrigin",
  "addressOriginal",
  "addressSourceUrl",
  "addressImportStatus",
  "addressConfirmed",
  "clearLegacyLocation",
] as const;
export type PlaceField = (typeof PLACE_FIELDS)[number];

/** The region select: "" means no region. */
export const NO_REGION = "";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSTAL = /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u;
const IMPORT_STATUSES: readonly ImportStatus[] = ["clear", "incomplete", "ambiguous", "not_found"];

/** The page the address came from: an http(s) link with a host and no credentials, or null. */
function pageUrl(raw: string): string | null {
  if (raw.length > 2000) return null;
  try {
    const url = new URL(raw);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.hostname !== "" &&
      url.username === "" &&
      url.password === ""
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export type PlaceParseResult =
  { ok: true; value: PlaceInput } | { ok: false; errors: Partial<Record<PlaceField, string>> };

export function parsePlaceInput(
  raw: Partial<Record<PlaceField, string | null | undefined>>,
): PlaceParseResult {
  const errors: Partial<Record<PlaceField, string>> = {};
  const text = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
  const opt = (v: string) => (v === "" ? null : v);

  const street = text(raw.street);
  if (street.length > MAX_STREET) errors.street = `Use ${MAX_STREET} characters or fewer.`;
  const locality = text(raw.locality);
  if (locality.length > MAX_LOCALITY) errors.locality = `Use ${MAX_LOCALITY} characters or fewer.`;
  const postal = text(raw.postalCode);
  if (postal.length > MAX_POSTAL || (postal !== "" && !POSTAL.test(postal)))
    errors.postalCode = "Enter a postal code with letters, numbers, spaces or hyphens.";

  let countryCode: string | null = null;
  const countryText = text(raw.country);
  if (countryText !== "") {
    const country = countryByCode(countryText);
    if (country) countryCode = country.code;
    else errors.country = "Choose a country from the list.";
  }

  let subdivisionCode: string | null = null;
  const subText = text(raw.subdivision);
  if (subText !== "") {
    const sub = subdivisionByCode(subText);
    if (!sub) errors.subdivision = "Choose one from the list.";
    else if (countryCode && !subdivisionInCountry(sub.code, countryCode))
      errors.subdivision = "Choose one in the country you picked.";
    else {
      subdivisionCode = sub.code;
      countryCode ??= sub.code.slice(0, 2);
    }
  }

  let regionId: string | null = null;
  const region = text(raw.region);
  if (region !== NO_REGION) {
    if (UUID.test(region)) regionId = region.toLowerCase();
    else errors.region = "Choose a region from the list.";
  }

  const origin = text(raw.addressOrigin) === "website" ? "website" : "manual";
  const original = text(raw.addressOriginal).slice(0, MAX_ORIGINAL);
  const urlText = text(raw.addressSourceUrl);
  const sourceUrl = urlText === "" ? null : pageUrl(urlText);
  const statusText = text(raw.addressImportStatus);
  const importStatus = IMPORT_STATUSES.find((s) => s === statusText) ?? null;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const fields: PlaceFields = {
    street: opt(street),
    locality: opt(locality),
    postalCode: opt(postal),
    countryCode,
    subdivisionCode,
  };
  return {
    ok: true,
    value: {
      fields,
      regionId,
      provenance: {
        origin,
        original: opt(original),
        sourceUrl,
        importStatus,
        confirmed: raw.addressConfirmed === "1" || raw.addressConfirmed === "on",
        clearLegacy: raw.clearLegacyLocation === "1" || raw.clearLegacyLocation === "on",
      },
    },
  };
}
