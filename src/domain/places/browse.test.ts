import { describe, expect, it } from "vitest";
import { EMPTY_PLACE, type PlaceFields } from "./address";
import {
  browsePath,
  matchesPlace,
  NO_PLACE_FILTERS,
  NO_REGION_FILTER,
  parsePlaceFilters,
  placeFacets,
  placeSearchText,
  type Placed,
} from "./browse";
import { parsePlaceInput } from "./input";
import { parseRegionName, sortRegions, type Region } from "./regions";

const WINE = "4f0b8f0e-8a8f-4a52-9a43-3b0c6f1f2a11";
const regions: Region[] = [{ id: WINE, name: "Wine country", version: 1 }];

const at = (f: Partial<PlaceFields>, regionId: string | null = null, review = false): Placed => ({
  place: {
    fields: { ...EMPTY_PLACE, ...f },
    regionId,
    reviewReason: review ? "not_found" : null,
    admin2: null,
  },
});

const yountville = at(
  { locality: "Yountville", countryCode: "US", subdivisionCode: "US-CA" },
  WINE,
);
const fresno = at({ locality: "Fresno", countryCode: "US", subdivisionCode: "US-CA" });
const kyoto = at({ locality: "Arashiyama", countryCode: "JP", subdivisionCode: "JP-26" });
const legacy = at({}, null, true);
const all = [yountville, fresno, kyoto, legacy];

describe("place browsing", () => {
  it("reads filters from the URL and ignores what does not fit", () => {
    expect(
      parsePlaceFilters({ country: "us", state: "US-CA", region: "none", city: "Yountville" }),
    ).toEqual({
      country: "US",
      subdivision: "US-CA",
      region: NO_REGION_FILTER,
      city: "yountville",
      review: false,
    });
    expect(parsePlaceFilters({ region: WINE.toUpperCase() }).region).toBe(WINE);
    expect(parsePlaceFilters({ region: "napa-valley" }).region).toBeNull();
    // A subdivision from another country is dropped, not guessed.
    expect(parsePlaceFilters({ country: "JP", state: "US-CA" }).subdivision).toBeNull();
    expect(parsePlaceFilters({ state: "JP-26" }).country).toBe("JP");
  });

  it("lets any level be skipped, and finds records with no region", () => {
    const none = { ...NO_PLACE_FILTERS, region: NO_REGION_FILTER };
    expect(all.filter((i) => matchesPlace(i, none))).toEqual([fresno, kyoto, legacy]);
    const wine = { ...NO_PLACE_FILTERS, region: WINE };
    expect(all.filter((i) => matchesPlace(i, wine))).toEqual([yountville]);
    const city = { ...NO_PLACE_FILTERS, city: "yountville" };
    expect(all.filter((i) => matchesPlace(i, city))).toEqual([yountville]);
    const review = { ...NO_PLACE_FILTERS, review: true };
    expect(all.filter((i) => matchesPlace(i, review))).toEqual([legacy]);
  });

  it("counts each level's options within the levels above it", () => {
    const f = { ...NO_PLACE_FILTERS, country: "US" };
    const facets = placeFacets(all, f, regions);
    expect(facets.countries.map((o) => [o.value, o.count])).toEqual([
      ["JP", 1],
      ["US", 2],
    ]);
    expect(facets.subdivisions.map((o) => o.label)).toEqual(["California"]);
    expect(facets.subdivisionLabel).toBe("State");
    expect(facets.regions).toEqual([
      { value: WINE, label: "Wine country", count: 1 },
      { value: NO_REGION_FILTER, label: "No region", count: 1 },
    ]);
    expect(facets.cities.map((o) => o.label)).toEqual(["Fresno", "Yountville"]);
    expect(placeFacets(all, { ...NO_PLACE_FILTERS, country: "JP" }, regions).subdivisionLabel).toBe(
      "Prefecture",
    );
  });

  it("shows the path with a way back up each step", () => {
    const f = { ...NO_PLACE_FILTERS, country: "US", subdivision: "US-CA", region: WINE };
    const path = browsePath(f, placeFacets(all, f, regions));
    expect(path.map((s) => s.label)).toEqual(["United States", "California", "Wine country"]);
    expect(path[0]?.filters).toMatchObject({ country: "US", subdivision: null });
  });

  it("lets search find a venue by its region or its city", () => {
    const text = placeSearchText(yountville, regions);
    expect(text).toContain("Yountville");
    expect(text).toContain("Wine country");
    expect(text).toContain("California");
  });
});

describe("regions", () => {
  it("need a name of a sensible length, and sort by name", () => {
    expect(parseRegionName("  Wine   country ")).toEqual({ ok: true, name: "Wine country" });
    expect(parseRegionName("").ok).toBe(false);
    expect(parseRegionName("x".repeat(121)).ok).toBe(false);
    expect(sortRegions([{ name: "b" }, { name: "A" }]).map((r) => r.name)).toEqual(["A", "b"]);
  });
});

describe("parsePlaceInput", () => {
  it("accepts an empty location and a country with no subdivision", () => {
    expect(parsePlaceInput({}).ok).toBe(true);
    const r = parsePlaceInput({ country: "MC", locality: "Monte Carlo" });
    expect(r.ok && r.value.fields).toMatchObject({ countryCode: "MC", subdivisionCode: null });
  });

  it("checks codes, and takes the country from a subdivision", () => {
    expect(parsePlaceInput({ country: "ZZ" })).toMatchObject({
      ok: false,
      errors: { country: expect.any(String) },
    });
    expect(parsePlaceInput({ country: "IT", subdivision: "US-CA" })).toMatchObject({
      ok: false,
      errors: { subdivision: expect.any(String) },
    });
    const r = parsePlaceInput({ subdivision: "JP-26" });
    expect(r.ok && r.value.fields.countryCode).toBe("JP");
  });

  it("reads the chosen region and the import provenance", () => {
    const r = parsePlaceInput({
      region: WINE,
      addressOrigin: "website",
      addressOriginal: "1 Vine Rd",
      addressSourceUrl: "javascript:alert(1)",
      addressImportStatus: "ambiguous",
      addressConfirmed: "1",
    });
    expect(r.ok && r.value).toMatchObject({
      regionId: WINE,
      provenance: {
        origin: "website",
        original: "1 Vine Rd",
        sourceUrl: null,
        importStatus: "ambiguous",
        confirmed: true,
      },
    });
    expect(parsePlaceInput({ region: "" }).ok && parsePlaceInput({ region: "" })).toMatchObject({
      value: { regionId: null },
    });
    expect(parsePlaceInput({ region: "Wine country" }).ok).toBe(false);
  });
});
