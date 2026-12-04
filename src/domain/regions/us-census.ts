/**
 * U.S. Census Bureau regions and divisions (ADR-036). The four regions and nine
 * divisions are the Bureau's official statistical groupings of the 50 states and the
 * District of Columbia. Mapping a state to its region is a fixed table, not a guess.
 */

export type CensusRegion = "Northeast" | "Midwest" | "South" | "West";

export type UsState = {
  code: string;
  name: string;
  region: CensusRegion;
  division: string;
};

const GROUPS: readonly [CensusRegion, string, readonly (readonly [string, string])[]][] = [
  [
    "Northeast",
    "New England",
    [
      ["CT", "Connecticut"],
      ["ME", "Maine"],
      ["MA", "Massachusetts"],
      ["NH", "New Hampshire"],
      ["RI", "Rhode Island"],
      ["VT", "Vermont"],
    ],
  ],
  [
    "Northeast",
    "Middle Atlantic",
    [
      ["NJ", "New Jersey"],
      ["NY", "New York"],
      ["PA", "Pennsylvania"],
    ],
  ],
  [
    "Midwest",
    "East North Central",
    [
      ["IL", "Illinois"],
      ["IN", "Indiana"],
      ["MI", "Michigan"],
      ["OH", "Ohio"],
      ["WI", "Wisconsin"],
    ],
  ],
  [
    "Midwest",
    "West North Central",
    [
      ["IA", "Iowa"],
      ["KS", "Kansas"],
      ["MN", "Minnesota"],
      ["MO", "Missouri"],
      ["NE", "Nebraska"],
      ["ND", "North Dakota"],
      ["SD", "South Dakota"],
    ],
  ],
  [
    "South",
    "South Atlantic",
    [
      ["DE", "Delaware"],
      ["DC", "District of Columbia"],
      ["FL", "Florida"],
      ["GA", "Georgia"],
      ["MD", "Maryland"],
      ["NC", "North Carolina"],
      ["SC", "South Carolina"],
      ["VA", "Virginia"],
      ["WV", "West Virginia"],
    ],
  ],
  [
    "South",
    "East South Central",
    [
      ["AL", "Alabama"],
      ["KY", "Kentucky"],
      ["MS", "Mississippi"],
      ["TN", "Tennessee"],
    ],
  ],
  [
    "South",
    "West South Central",
    [
      ["AR", "Arkansas"],
      ["LA", "Louisiana"],
      ["OK", "Oklahoma"],
      ["TX", "Texas"],
    ],
  ],
  [
    "West",
    "Mountain",
    [
      ["AZ", "Arizona"],
      ["CO", "Colorado"],
      ["ID", "Idaho"],
      ["MT", "Montana"],
      ["NV", "Nevada"],
      ["NM", "New Mexico"],
      ["UT", "Utah"],
      ["WY", "Wyoming"],
    ],
  ],
  [
    "West",
    "Pacific",
    [
      ["AK", "Alaska"],
      ["CA", "California"],
      ["HI", "Hawaii"],
      ["OR", "Oregon"],
      ["WA", "Washington"],
    ],
  ],
];

export const US_STATES: readonly UsState[] = GROUPS.flatMap(([region, division, states]) =>
  states.map(([code, name]) => ({ code, name, region, division })),
);

const BY_CODE = new Map(US_STATES.map((s) => [s.code, s]));
const BY_NAME = new Map(US_STATES.map((s) => [s.name.toLowerCase(), s]));

export function stateByCode(code: string | null | undefined): UsState | null {
  return code ? (BY_CODE.get(code.toUpperCase()) ?? null) : null;
}

export type RegionSource = "census_geocoder" | "location_text" | "manual";

export function isRegionSource(value: unknown): value is RegionSource {
  return value === "census_geocoder" || value === "location_text" || value === "manual";
}

/** "Pacific · West" style label: division first, it is the more specific grouping. */
export function regionLabel(state: UsState): string {
  return `${state.division} · ${state.region}`;
}

export function regionSourceLabel(source: RegionSource): string {
  return source === "census_geocoder"
    ? "Matched by the U.S. Census Bureau geocoder"
    : source === "location_text"
      ? "Matched from the state in the location"
      : "Chosen by you";
}

const COUNTRY_SUFFIX = /^(?:usa|u\.s\.a\.?|us|u\.s\.?|united states(?: of america)?)$/i;
const ZIP = /\s+\d{5}(?:-\d{4})?$/;

/**
 * Finds a U.S. state named at the end of a location ("Sonoma, CA", "Austin, Texas 78701",
 * "123 Main St, Boise, ID, USA"). Looks only at the last comma-separated part (after an
 * optional country), so a city named after a state ("Kansas City, MO") resolves to the
 * trailing state. Two-letter codes must be upper case to avoid words like "in" or "or".
 */
export function stateFromLocation(location: string | null | undefined): UsState | null {
  const parts = (location ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 1 && COUNTRY_SUFFIX.test(parts.at(-1) ?? "")) parts.pop();
  // Structured addresses often end "..., CA, 94558".
  if (parts.length > 1 && /^\d{5}(?:-\d{4})?$/.test(parts.at(-1) ?? "")) parts.pop();
  const last = (parts.at(-1) ?? "").replace(ZIP, "").trim();
  if (last === "") return null;
  if (/^[A-Z]{2}$/.test(last)) return BY_CODE.get(last) ?? null;
  if (/^[A-Z]\.[A-Z]\.$/.test(last)) return BY_CODE.get(last.replace(/\./g, "")) ?? null;
  return BY_NAME.get(last.toLowerCase().replace(/\s+/g, " ")) ?? null;
}
