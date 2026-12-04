/**
 * First-level subdivisions by ISO 3166-2 code (ADR-043). Countries name this level
 * differently (state, province, prefecture, region, nation) and some have none we use, so
 * the level is optional everywhere. Only the countries below have a list; for others the
 * subdivision stays blank and nothing is guessed.
 */
import { US_STATES } from "@/domain/regions/us-census";
import { placeKey } from "./keys";

export type Subdivision = {
  /** Full ISO 3166-2 code, e.g. "US-CA", "JP-26", "IT-52". */
  code: string;
  name: string;
  /** Other names an address may use ("Tuscany" for Toscana). */
  aliases?: readonly string[];
};

export type SubdivisionScheme = {
  /** The local word for the level, shown as the field label. */
  label: string;
  subdivisions: readonly Subdivision[];
};

const list = (country: string, rows: readonly (readonly [string, string, ...string[]])[]) =>
  rows.map(([suffix, name, ...aliases]) => ({
    code: `${country}-${suffix}`,
    name,
    ...(aliases.length > 0 && { aliases }),
  }));

const SCHEMES: Record<string, SubdivisionScheme> = {
  US: {
    label: "State",
    subdivisions: [...US_STATES]
      .sort((a, b) => a.name.localeCompare(b.name, "en"))
      .map((s) => ({ code: `US-${s.code}`, name: s.name })),
  },
  CA: {
    label: "Province or territory",
    subdivisions: list("CA", [
      ["AB", "Alberta"],
      ["BC", "British Columbia"],
      ["MB", "Manitoba"],
      ["NB", "New Brunswick"],
      ["NL", "Newfoundland and Labrador"],
      ["NS", "Nova Scotia"],
      ["NT", "Northwest Territories"],
      ["NU", "Nunavut"],
      ["ON", "Ontario"],
      ["PE", "Prince Edward Island"],
      ["QC", "Quebec", "Québec"],
      ["SK", "Saskatchewan"],
      ["YT", "Yukon"],
    ]),
  },
  MX: {
    label: "State",
    subdivisions: list("MX", [
      ["AGU", "Aguascalientes"],
      ["BCN", "Baja California"],
      ["BCS", "Baja California Sur"],
      ["CAM", "Campeche"],
      ["CHP", "Chiapas"],
      ["CHH", "Chihuahua"],
      ["CMX", "Ciudad de México", "Mexico City", "CDMX"],
      ["COA", "Coahuila"],
      ["COL", "Colima"],
      ["DUR", "Durango"],
      ["GUA", "Guanajuato"],
      ["GRO", "Guerrero"],
      ["HID", "Hidalgo"],
      ["JAL", "Jalisco"],
      ["MEX", "México", "State of Mexico", "Estado de México"],
      ["MIC", "Michoacán"],
      ["MOR", "Morelos"],
      ["NAY", "Nayarit"],
      ["NLE", "Nuevo León"],
      ["OAX", "Oaxaca"],
      ["PUE", "Puebla"],
      ["QUE", "Querétaro"],
      ["ROO", "Quintana Roo"],
      ["SLP", "San Luis Potosí"],
      ["SIN", "Sinaloa"],
      ["SON", "Sonora"],
      ["TAB", "Tabasco"],
      ["TAM", "Tamaulipas"],
      ["TLA", "Tlaxcala"],
      ["VER", "Veracruz"],
      ["YUC", "Yucatán"],
      ["ZAC", "Zacatecas"],
    ]),
  },
  AU: {
    label: "State or territory",
    subdivisions: list("AU", [
      ["ACT", "Australian Capital Territory"],
      ["NSW", "New South Wales"],
      ["NT", "Northern Territory"],
      ["QLD", "Queensland"],
      ["SA", "South Australia"],
      ["TAS", "Tasmania"],
      ["VIC", "Victoria"],
      ["WA", "Western Australia"],
    ]),
  },
  GB: {
    label: "Nation",
    subdivisions: list("GB", [
      ["ENG", "England"],
      ["NIR", "Northern Ireland"],
      ["SCT", "Scotland"],
      ["WLS", "Wales"],
    ]),
  },
  IT: {
    label: "Region",
    subdivisions: list("IT", [
      ["65", "Abruzzo"],
      ["77", "Basilicata"],
      ["78", "Calabria"],
      ["72", "Campania"],
      ["45", "Emilia-Romagna"],
      ["36", "Friuli Venezia Giulia"],
      ["62", "Lazio", "Latium"],
      ["42", "Liguria"],
      ["25", "Lombardia", "Lombardy"],
      ["57", "Marche", "The Marches"],
      ["67", "Molise"],
      ["21", "Piemonte", "Piedmont"],
      ["75", "Puglia", "Apulia"],
      ["88", "Sardegna", "Sardinia"],
      ["82", "Sicilia", "Sicily"],
      ["52", "Toscana", "Tuscany"],
      ["32", "Trentino-Alto Adige", "Trentino-South Tyrol"],
      ["55", "Umbria"],
      ["23", "Valle d'Aosta", "Aosta Valley"],
      ["34", "Veneto"],
    ]),
  },
  JP: {
    label: "Prefecture",
    subdivisions: list("JP", [
      ["01", "Hokkaido"],
      ["02", "Aomori"],
      ["03", "Iwate"],
      ["04", "Miyagi"],
      ["05", "Akita"],
      ["06", "Yamagata"],
      ["07", "Fukushima"],
      ["08", "Ibaraki"],
      ["09", "Tochigi"],
      ["10", "Gunma"],
      ["11", "Saitama"],
      ["12", "Chiba"],
      ["13", "Tokyo"],
      ["14", "Kanagawa"],
      ["15", "Niigata"],
      ["16", "Toyama"],
      ["17", "Ishikawa"],
      ["18", "Fukui"],
      ["19", "Yamanashi"],
      ["20", "Nagano"],
      ["21", "Gifu"],
      ["22", "Shizuoka"],
      ["23", "Aichi"],
      ["24", "Mie"],
      ["25", "Shiga"],
      ["26", "Kyoto"],
      ["27", "Osaka"],
      ["28", "Hyogo", "Hyōgo"],
      ["29", "Nara"],
      ["30", "Wakayama"],
      ["31", "Tottori"],
      ["32", "Shimane"],
      ["33", "Okayama"],
      ["34", "Hiroshima"],
      ["35", "Yamaguchi"],
      ["36", "Tokushima"],
      ["37", "Kagawa"],
      ["38", "Ehime"],
      ["39", "Kochi", "Kōchi"],
      ["40", "Fukuoka"],
      ["41", "Saga"],
      ["42", "Nagasaki"],
      ["43", "Kumamoto"],
      ["44", "Oita", "Ōita"],
      ["45", "Miyazaki"],
      ["46", "Kagoshima"],
      ["47", "Okinawa"],
    ]),
  },
};

const BY_CODE = new Map(
  Object.values(SCHEMES).flatMap((s) => s.subdivisions.map((d) => [d.code, d] as const)),
);

/** The country's list and the word for its level, or null when we keep no list for it. */
export function subdivisionScheme(
  countryCode: string | null | undefined,
): SubdivisionScheme | null {
  return countryCode ? (SCHEMES[countryCode.toUpperCase()] ?? null) : null;
}

/** The field label for a country: its own word, or a neutral one when we have no list. */
export function subdivisionLabel(countryCode: string | null | undefined): string {
  return subdivisionScheme(countryCode)?.label ?? "State, province or region";
}

export function subdivisionByCode(code: string | null | undefined): Subdivision | null {
  return code ? (BY_CODE.get(code.trim().toUpperCase()) ?? null) : null;
}

/** "US-CA" belongs to "US". */
export function subdivisionInCountry(code: string, countryCode: string): boolean {
  return code.toUpperCase().startsWith(`${countryCode.toUpperCase()}-`);
}

/**
 * A subdivision of the given country from address text: its code with or without the
 * country prefix ("CA", "US-CA", "26"), its name or an alias ("Tuscany"). Two-letter
 * U.S. codes must be upper case so words like "in" or "or" never match.
 */
export function subdivisionFromText(
  countryCode: string,
  text: string | null | undefined,
): Subdivision | null {
  const scheme = subdivisionScheme(countryCode);
  const raw = (text ?? "").trim();
  if (!scheme || raw === "") return null;
  const country = countryCode.toUpperCase();
  const byCode =
    BY_CODE.get(raw.toUpperCase()) ??
    (countryCode === "US" && !/^[A-Z]{2}$/.test(raw)
      ? undefined
      : BY_CODE.get(`${country}-${raw.toUpperCase()}`));
  if (byCode && subdivisionInCountry(byCode.code, country)) return byCode;
  const key = placeKey(raw);
  return (
    scheme.subdivisions.find(
      (d) => placeKey(d.name) === key || (d.aliases ?? []).some((a) => placeKey(a) === key),
    ) ?? null
  );
}

/** The subdivision a U.S. state code points at ("CA" -> US-CA). */
export function usSubdivision(stateCode: string): Subdivision | null {
  return BY_CODE.get(`US-${stateCode.toUpperCase()}`) ?? null;
}
