import { describe, expect, it } from "vitest";
import {
  DEFAULT_WEIGHTS,
  EMPTY_SCORES,
  formatTenths,
  parseScores,
  parseWeights,
  rankVenues,
  SCORE_CATEGORIES,
  weightTotal,
  weightedScore,
  type ScoreWeights,
  type VenueScores,
} from "./scorecard";

const all = (n: number): VenueScores => ({
  vibe: n,
  costValue: n,
  location: n,
  guestExperience: n,
  layout: n,
  flexibility: n,
  service: n,
});

const only = (w: Partial<ScoreWeights>): ScoreWeights => ({
  vibe: 0,
  costValue: 0,
  location: 0,
  guestExperience: 0,
  layout: 0,
  flexibility: 0,
  service: 0,
  ...w,
});

describe("default weights", () => {
  it("total 100 and match the suggested split, Location included", () => {
    expect(weightTotal(DEFAULT_WEIGHTS)).toBe(100);
    expect(DEFAULT_WEIGHTS).toEqual({
      vibe: 20,
      costValue: 20,
      location: 15,
      guestExperience: 10,
      layout: 15,
      flexibility: 10,
      service: 10,
    });
    expect(SCORE_CATEGORIES.map((c) => c.label)).toEqual([
      "Vibe",
      "Cost & value",
      "Location",
      "Guest experience",
      "Layout & functionality",
      "Flexibility & restrictions",
      "Service & coordination",
    ]);
  });
});

describe("parseWeights", () => {
  const raw = {
    vibe: "30",
    costValue: "20",
    location: "10",
    guestExperience: "10",
    layout: "10",
    flexibility: "10",
    service: "10%",
  };
  it("accepts whole percentages totalling 100", () => {
    expect(parseWeights(raw)).toEqual({
      ok: true,
      value: {
        vibe: 30,
        costValue: 20,
        location: 10,
        guestExperience: 10,
        layout: 10,
        flexibility: 10,
        service: 10,
      },
    });
  });
  it("allows a zero weight", () => {
    expect(parseWeights({ ...raw, service: "0", flexibility: "20" }).ok).toBe(true);
  });
  it("rejects a total other than 100", () => {
    expect(parseWeights({ ...raw, vibe: "31" })).toMatchObject({
      ok: false,
      total: "The weights add up to 101%. Make them total 100%.",
    });
  });
  it("rejects blanks, decimals, negatives and values over 100", () => {
    for (const bad of ["", "12.5", "-5", "101", "abc"]) {
      const r = parseWeights({ ...raw, location: bad });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.location).toBeDefined();
    }
  });
});

describe("parseScores", () => {
  it("keeps blanks as unrated, never zero", () => {
    expect(parseScores({ location: "4" })).toEqual({
      ok: true,
      value: { ...EMPTY_SCORES, location: 4 },
    });
  });
  it("rejects values outside 1 to 5", () => {
    for (const bad of ["0", "6", "3.5", "x"]) expect(parseScores({ vibe: bad }).ok).toBe(false);
  });
});

describe("weightedScore", () => {
  it("returns no score when nothing is rated", () => {
    expect(weightedScore(EMPTY_SCORES, DEFAULT_WEIGHTS)).toMatchObject({
      rated: 0,
      counted: 7,
      complete: false,
      tenths: null,
    });
  });
  it("computes the weighted mean with exact points", () => {
    // 20*5 + 20*3 + 15*4 + 10*4 + 15*4 + 10*2 + 10*5 = 100+60+60+40+60+20+50 = 390 -> 3.9
    const s = weightedScore(
      {
        vibe: 5,
        costValue: 3,
        location: 4,
        guestExperience: 4,
        layout: 4,
        flexibility: 2,
        service: 5,
      },
      DEFAULT_WEIGHTS,
    );
    expect(s).toMatchObject({ complete: true, points: 390, ratedWeight: 100, tenths: 39 });
  });
  it("averages over rated categories only and rounds half up", () => {
    // 15*4 + 10*5 over 25 = 4.4
    const partial = { ...EMPTY_SCORES, layout: 4, service: 5 };
    expect(weightedScore(partial, DEFAULT_WEIGHTS)).toMatchObject({
      rated: 2,
      complete: false,
      tenths: 44,
    });
    // 75*4 + 25*5 over 100 = 4.25 -> 4.3
    const w = only({ vibe: 75, location: 25 });
    expect(weightedScore({ ...EMPTY_SCORES, vibe: 4, location: 5 }, w).tenths).toBe(43);
  });
  it("ignores zero-weight categories for completeness", () => {
    const w = { ...DEFAULT_WEIGHTS, location: 0, vibe: 35 };
    const s = weightedScore({ ...all(3), location: null }, w);
    expect(s).toMatchObject({ counted: 6, rated: 6, complete: true, tenths: 30 });
  });
  it("formats tenths", () => {
    expect(formatTenths(43)).toBe("4.3");
    expect(formatTenths(50)).toBe("5.0");
  });
});

describe("rankVenues", () => {
  it("ranks complete venues with shared ranks for ties and skips incomplete ones", () => {
    const ranks = rankVenues(
      [
        { id: "a", scores: all(4) },
        { id: "b", scores: all(5) },
        { id: "c", scores: all(4) },
        { id: "d", scores: { ...all(5), location: null } },
        { id: "e", scores: all(2) },
      ],
      DEFAULT_WEIGHTS,
    );
    expect(Object.fromEntries(ranks)).toEqual({
      b: { rank: 1, of: 4 },
      a: { rank: 2, of: 4 },
      c: { rank: 2, of: 4 },
      e: { rank: 4, of: 4 },
    });
  });
  it("orders by exact points, not the rounded score", () => {
    // 401 and 399 points both display 4.0; the higher one still ranks first.
    const w = only({ vibe: 1, costValue: 99 });
    const x = { ...all(4), vibe: 5 };
    const y = { ...all(4), vibe: 3 };
    expect(weightedScore(x, w).tenths).toBe(weightedScore(y, w).tenths);
    const ranks = rankVenues(
      [
        { id: "x", scores: x },
        { id: "y", scores: y },
      ],
      w,
    );
    expect(ranks.get("x")).toEqual({ rank: 1, of: 2 });
    expect(ranks.get("y")).toEqual({ rank: 2, of: 2 });
  });
});
