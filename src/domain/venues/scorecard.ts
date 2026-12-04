/**
 * Venue scorecard (ADR-036). Pure and deterministic: the couple rates each category
 * from 1 to 5, the wedding sets how much each category counts (weights total 100), and
 * the weighted score is the weighted mean of the ratings. A missing rating is unknown,
 * never zero; a venue only gets a rank once every category that carries weight is rated.
 */

export const SCORE_KEYS = [
  "vibe",
  "costValue",
  "location",
  "guestExperience",
  "layout",
  "flexibility",
  "service",
] as const;
export type ScoreKey = (typeof SCORE_KEYS)[number];

export type ScoreCategory = {
  key: ScoreKey;
  label: string;
  defaultWeight: number;
  consider: string;
};

export const SCORE_CATEGORIES: readonly ScoreCategory[] = [
  {
    key: "vibe",
    label: "Vibe",
    defaultWeight: 20,
    consider: "Scenery, architecture, ambiance, photo opportunities, overall vision",
  },
  {
    key: "costValue",
    label: "Cost & value",
    defaultWeight: 20,
    consider: "All-in cost, inclusions, hidden fees, value for money",
  },
  {
    key: "location",
    label: "Location",
    defaultWeight: 15,
    consider: "Travel distance for guests, airport access, nearby lodging, surroundings",
  },
  {
    key: "guestExperience",
    label: "Guest experience",
    defaultWeight: 10,
    consider: "Comfort, accessibility, parking, amenities",
  },
  {
    key: "layout",
    label: "Layout & functionality",
    defaultWeight: 15,
    consider: "Ceremony and reception spaces, capacity, flow, dance floor, weather contingency",
  },
  {
    key: "flexibility",
    label: "Flexibility & restrictions",
    defaultWeight: 10,
    consider: "Vendor options, catering, alcohol, curfew, décor restrictions",
  },
  {
    key: "service",
    label: "Service & coordination",
    defaultWeight: 10,
    consider: "Responsiveness, professionalism, staffing, planning support",
  },
];

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;
export const SCORE_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very good",
  5: "Excellent",
};

export type ScoreWeights = Record<ScoreKey, number>;
export type VenueScores = Record<ScoreKey, number | null>;

export const DEFAULT_WEIGHTS: ScoreWeights = Object.fromEntries(
  SCORE_CATEGORIES.map((c) => [c.key, c.defaultWeight]),
) as ScoreWeights;

export const EMPTY_SCORES: VenueScores = Object.fromEntries(
  SCORE_KEYS.map((k) => [k, null]),
) as VenueScores;

export function weightTotal(weights: ScoreWeights): number {
  return SCORE_KEYS.reduce((sum, k) => sum + weights[k], 0);
}

export type WeightsParseResult =
  | { ok: true; value: ScoreWeights }
  | { ok: false; errors: Partial<Record<ScoreKey, string>>; total: string | null };

/** Whole percentages from 0 to 100 that add up to exactly 100. */
export function parseWeights(raw: Partial<Record<ScoreKey, string>>): WeightsParseResult {
  const errors: Partial<Record<ScoreKey, string>> = {};
  const value = { ...DEFAULT_WEIGHTS };
  for (const key of SCORE_KEYS) {
    const text = (raw[key] ?? "").trim().replace(/%$/, "").trim();
    if (!/^\d{1,3}$/.test(text) || Number(text) > 100) {
      errors[key] = "Enter a whole number from 0 to 100.";
      continue;
    }
    value[key] = Number(text);
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors, total: null };
  const total = weightTotal(value);
  if (total !== 100) {
    return {
      ok: false,
      errors: {},
      total: `The weights add up to ${total}%. Make them total 100%.`,
    };
  }
  return { ok: true, value };
}

export type ScoresParseResult =
  { ok: true; value: VenueScores } | { ok: false; errors: Partial<Record<ScoreKey, string>> };

/** Blank means "not rated yet". Anything else must be a whole number from 1 to 5. */
export function parseScores(raw: Partial<Record<ScoreKey, string>>): ScoresParseResult {
  const errors: Partial<Record<ScoreKey, string>> = {};
  const value = { ...EMPTY_SCORES };
  for (const key of SCORE_KEYS) {
    const text = (raw[key] ?? "").trim();
    if (text === "") continue;
    if (!/^[1-5]$/.test(text)) {
      errors[key] = `Choose a rating from ${SCORE_MIN} to ${SCORE_MAX}, or leave it unrated.`;
      continue;
    }
    value[key] = Number(text);
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}

export type WeightedScore = {
  /** Categories that carry weight, and how many of them are rated. */
  counted: number;
  rated: number;
  complete: boolean;
  /** Sum of weight × rating over rated categories (exact integer). */
  points: number;
  /** Sum of the weights of the rated categories. */
  ratedWeight: number;
  /** Weighted mean in tenths (43 means 4.3), rounded half up; null when nothing is rated. */
  tenths: number | null;
};

export function weightedScore(scores: VenueScores, weights: ScoreWeights): WeightedScore {
  let counted = 0;
  let rated = 0;
  let points = 0;
  let ratedWeight = 0;
  for (const key of SCORE_KEYS) {
    const w = weights[key];
    if (w <= 0) continue;
    counted += 1;
    const s = scores[key];
    if (s === null) continue;
    rated += 1;
    points += w * s;
    ratedWeight += w;
  }
  const tenths =
    ratedWeight === 0 ? null : Math.floor((20 * points + ratedWeight) / (2 * ratedWeight));
  return {
    counted,
    rated,
    complete: counted > 0 && rated === counted,
    points,
    ratedWeight,
    tenths,
  };
}

export function formatTenths(tenths: number): string {
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

export type VenueRank = { rank: number; of: number };

/**
 * Standard competition ranking ("1, 2, 2, 4") over venues whose weighted categories are
 * all rated. Complete venues share the same denominator (the weight total), so exact
 * integer points order them without rounding. Venues with missing ratings are unranked.
 */
export function rankVenues(
  venues: readonly { id: string; scores: VenueScores }[],
  weights: ScoreWeights,
): Map<string, VenueRank> {
  const complete = venues
    .map((v) => ({ id: v.id, score: weightedScore(v.scores, weights) }))
    .filter((v) => v.score.complete);
  const out = new Map<string, VenueRank>();
  for (const v of complete) {
    const better = complete.filter((o) => o.score.points > v.score.points).length;
    out.set(v.id, { rank: better + 1, of: complete.length });
  }
  return out;
}
