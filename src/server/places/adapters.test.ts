import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { geocodeUsAddress } = await import("./census");
const { findLocality } = await import("./geonames");

function fakeFetch(body: unknown, ok = true) {
  return vi.fn(async () => ({ ok, json: async () => body }) as Response);
}

const census = (city: string, place?: { BASENAME: string; GEOID: string }) => ({
  matchedAddress: `6526 YOUNT ST, ${city.toUpperCase()}, CA, 94599`,
  addressComponents: { city: city.toUpperCase(), state: "CA", zip: "94599" },
  geographies: {
    States: [{ STUSAB: "CA", NAME: "California" }],
    Counties: [{ NAME: "Napa County" }],
    ...(place && { "Incorporated Places": [place] }),
  },
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("geocodeUsAddress", () => {
  it("is off unless REGION_GEOCODER=census, and then makes no request", async () => {
    const f = fakeFetch({ result: { addressMatches: [] } });
    expect(await geocodeUsAddress("6526 Yount St, Yountville, CA", "6526 Yount St", f)).toEqual({
      status: "none",
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("returns the place, its GEOID, county and ZIP, keeping the caller's street", async () => {
    vi.stubEnv("REGION_GEOCODER", "census");
    const f = fakeFetch({
      result: {
        addressMatches: [census("Yountville", { BASENAME: "Yountville", GEOID: "0686930" })],
      },
    });
    const r = await geocodeUsAddress("6526 Yount St, Yountville, CA", "6526 Yount St", f);
    expect(r).toEqual({
      status: "match",
      match: {
        fields: {
          street: "6526 Yount St",
          locality: "Yountville",
          postalCode: "94599",
          countryCode: "US",
          subdivisionCode: "US-CA",
        },
        placeId: "uscensus:0686930",
        county: "Napa County",
        matchedAddress: "6526 YOUNT ST, YOUNTVILLE, CA, 94599",
      },
    });
    const url = new URL(String((f.mock.calls[0] as unknown[])[0]));
    expect(url.host).toBe("geocoding.geo.census.gov");
    expect(url.searchParams.get("layers")).toContain("Incorporated Places");
  });

  it("uses the postal city, with no ID, outside a town", async () => {
    vi.stubEnv("REGION_GEOCODER", "census");
    const r = await geocodeUsAddress(
      "1 A St, Carmel, CA",
      "1 A St",
      fakeFetch({ result: { addressMatches: [census("Carmel")] } }),
    );
    expect(r.status === "match" && r.match).toMatchObject({
      fields: { locality: "Carmel" },
      placeId: null,
    });
  });

  it("calls two different places ambiguous", async () => {
    vi.stubEnv("REGION_GEOCODER", "census");
    const r = await geocodeUsAddress(
      "1 Main St, CA",
      "1 Main St",
      fakeFetch({ result: { addressMatches: [census("Napa"), census("Sonoma")] } }),
    );
    expect(r.status).toBe("ambiguous");
  });

  it("returns none for no match, an error status, malformed JSON, a throw or no number", async () => {
    vi.stubEnv("REGION_GEOCODER", "census");
    const none = { status: "none" };
    expect(
      await geocodeUsAddress("1 A St", null, fakeFetch({ result: { addressMatches: [] } })),
    ).toEqual(none);
    expect(await geocodeUsAddress("1 A St", null, fakeFetch({}, false))).toEqual(none);
    expect(await geocodeUsAddress("1 A St", null, fakeFetch({ nope: 1 }))).toEqual(none);
    const thrower = vi.fn(async () => {
      throw new Error("down");
    });
    expect(await geocodeUsAddress("1 A St", null, thrower)).toEqual(none);
    const f = fakeFetch({});
    expect(await geocodeUsAddress("Napa, CA", null, f)).toEqual(none);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("findLocality (GeoNames)", () => {
  const firenze = {
    geonameId: 3176959,
    name: "Firenze",
    countryCode: "IT",
    adminName1: "Tuscany",
    adminCodes1: { ISO3166_2: "52" },
  };

  it("is off without GEONAMES_USERNAME", async () => {
    const f = fakeFetch({ geonames: [firenze] });
    expect(
      await findLocality({ locality: "Firenze", countryCode: "IT", subdivisionCode: null }, f),
    ).toEqual({
      status: "none",
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("returns the GeoNames ID and subdivision for the one exact match", async () => {
    vi.stubEnv("GEONAMES_USERNAME", "demo_user");
    const f = fakeFetch({ geonames: [firenze] });
    const r = await findLocality(
      { locality: "Firenze", countryCode: "IT", subdivisionCode: null },
      f,
    );
    expect(r).toEqual({
      status: "match",
      match: { placeId: "geonames:3176959", name: "Firenze", subdivisionCode: "IT-52" },
    });
    const url = new URL(String((f.mock.calls[0] as unknown[])[0]));
    expect(url.host).toBe("secure.geonames.org");
    expect(url.searchParams.get("name_equals")).toBe("Firenze");
  });

  it("calls two towns of the same name ambiguous unless the subdivision tells them apart", async () => {
    vi.stubEnv("GEONAMES_USERNAME", "demo_user");
    const body = {
      geonames: [
        { geonameId: 1, name: "Springfield", countryCode: "US", adminCodes1: { ISO3166_2: "IL" } },
        { geonameId: 2, name: "Springfield", countryCode: "US", adminCodes1: { ISO3166_2: "MO" } },
      ],
    };
    expect(
      (
        await findLocality(
          { locality: "Springfield", countryCode: "US", subdivisionCode: null },
          fakeFetch(body),
        )
      ).status,
    ).toBe("ambiguous");
    const r = await findLocality(
      { locality: "Springfield", countryCode: "US", subdivisionCode: "US-MO" },
      fakeFetch(body),
    );
    expect(r.status === "match" && r.match.placeId).toBe("geonames:2");
  });
});
