/**
 * Countries by ISO 3166-1 alpha-2 code (ADR-043). Codes are what we store; names are for
 * display and for reading a country out of an imported address.
 */
import { COUNTRY_NAMES } from "./country-names";
import { placeKey } from "./keys";

export type Country = { code: string; name: string };

export const COUNTRIES: readonly Country[] = COUNTRY_NAMES.map(([code, name]) => ({
  code,
  name,
})).sort((a, b) => a.name.localeCompare(b.name, "en"));

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

/** Other ways addresses name a country. Keys are place keys (lower case, no accents). */
const ALIASES: Record<string, string> = {
  usa: "US",
  "u s a": "US",
  "u s": "US",
  "united states of america": "US",
  america: "US",
  uk: "GB",
  "u k": "GB",
  "great britain": "GB",
  britain: "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  italia: "IT",
  espana: "ES",
  deutschland: "DE",
  nippon: "JP",
  nihon: "JP",
  "the netherlands": "NL",
  holland: "NL",
  "republic of ireland": "IE",
  eire: "IE",
  mexique: "MX",
  "estados unidos mexicanos": "MX",
  turkey: "TR",
  "czech republic": "CZ",
  "south korea": "KR",
  korea: "KR",
};

const BY_KEY = new Map<string, string>([
  ...COUNTRIES.map((c) => [placeKey(c.name), c.code] as const),
  ...COUNTRIES.map((c) => [placeKey(c.name.replace(/ and /g, " & ")), c.code] as const),
  ...Object.entries(ALIASES),
]);

export function countryByCode(code: string | null | undefined): Country | null {
  return code ? (BY_CODE.get(code.trim().toUpperCase()) ?? null) : null;
}

/**
 * A country from address text: an alpha-2 code ("US", "it"), a name ("Italy") or a common
 * alias ("USA", "UK"). Null when it is not one of these; never a guess from a city name.
 */
export function countryFromText(text: string | null | undefined): Country | null {
  const raw = (text ?? "").trim();
  if (raw === "") return null;
  if (/^[A-Za-z]{2}$/.test(raw)) return countryByCode(raw);
  const code = BY_KEY.get(placeKey(raw));
  return code ? countryByCode(code) : null;
}
