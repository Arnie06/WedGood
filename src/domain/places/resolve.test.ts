import { describe, expect, it, vi } from "vitest";
import { EMPTY_PLACE, type PlaceFields } from "./address";
import {
  resolvePlace,
  type PlaceDeps,
  type PlaceInput,
  type PlaceProvenance,
  type SavedPlace,
} from "./resolve";

const MANUAL: PlaceProvenance = {
  origin: "manual",
  original: null,
  sourceUrl: null,
  importStatus: null,
  confirmed: false,
};

const YOUNTVILLE: PlaceFields = {
  street: "6526 Yount St",
  locality: "Yountville",
  postalCode: "94599",
  countryCode: "US",
  subdivisionCode: "US-CA",
};

function deps(over: Partial<PlaceDeps> = {}): PlaceDeps {
  return {
    census: vi.fn(async () => ({ status: "none" as const })),
    locality: vi.fn(async () => ({ status: "none" as const })),
    ...over,
  };
}

const input = (fields: Partial<PlaceFields>, more: Partial<PlaceInput> = {}): PlaceInput => ({
  fields: { ...EMPTY_PLACE, ...fields },
  regionId: null,
  provenance: MANUAL,
  ...more,
});

const saved = (over: Partial<SavedPlace>): SavedPlace => ({
  fields: EMPTY_PLACE,
  placeId: null,
  admin2: null,
  source: null,
  original: null,
  sourceUrl: null,
  reviewReason: null,
  regionId: null,
  location: null,
  ...over,
});

describe("resolvePlace", () => {
  it("keeps the locality as typed and assigns no region by itself", async () => {
    const r = await resolvePlace(
      input({ locality: "Yountville", subdivisionCode: "US-CA", countryCode: "US" }),
      null,
      deps(),
    );
    expect(r).toMatchObject({
      fields: { locality: "Yountville" },
      regionId: null,
      source: "manual",
      reviewReason: null,
      location: "Yountville, CA, United States",
    });
  });

  it("adds the Census place ID and county without replacing what was typed", async () => {
    const census = vi.fn(async () => ({
      status: "match" as const,
      match: {
        fields: { ...YOUNTVILLE, locality: "Yountville" },
        placeId: "uscensus:0686930" as const,
        county: "Napa County",
      },
    }));
    const r = await resolvePlace(
      input({ street: "6526 Yount St", locality: "Yountville" }),
      null,
      deps({ census }),
    );
    expect(r.fields).toEqual(YOUNTVILLE);
    expect(r).toMatchObject({ placeId: "uscensus:0686930", admin2: "Napa County" });
    // A different locality typed by the member is kept, without the Census ID.
    const typed = await resolvePlace(
      input({ street: "6526 Yount St", locality: "Napa Valley floor" }),
      null,
      deps({ census }),
    );
    expect(typed.fields.locality).toBe("Napa Valley floor");
    expect(typed.placeId).toBeNull();
  });

  it("flags an address the Census matches to two places, and still saves it", async () => {
    const r = await resolvePlace(
      input({ street: "1 Main St", countryCode: "US" }),
      null,
      deps({ census: vi.fn(async () => ({ status: "ambiguous" as const })) }),
    );
    expect(r.reviewReason).toBe("ambiguous");
    expect(r.location).toBe("1 Main St, United States");
  });

  it("reads a whole address pasted into Street", async () => {
    const r = await resolvePlace(
      input({ street: "6526 Yount St, Yountville, CA 94599" }),
      null,
      deps(),
    );
    expect(r.fields).toEqual(YOUNTVILLE);
  });

  it("flags an incomplete website address until the member confirms it", async () => {
    const website: PlaceProvenance = {
      origin: "website",
      original: "Sonoma, California",
      sourceUrl: "https://example.com/venue",
      importStatus: "incomplete",
      confirmed: false,
    };
    const fields = { locality: "Sonoma", countryCode: "US", subdivisionCode: "US-CA" };
    const r = await resolvePlace(input(fields, { provenance: website }), null, deps());
    expect(r).toMatchObject({
      source: "website",
      reviewReason: "incomplete",
      original: "Sonoma, California",
      sourceUrl: "https://example.com/venue",
    });
    const ok = await resolvePlace(
      input(fields, { provenance: { ...website, confirmed: true } }),
      null,
      deps(),
    );
    expect(ok.reviewReason).toBeNull();
  });

  it("keeps an unreadable page address as text, flagged", async () => {
    const r = await resolvePlace(
      input(
        {},
        {
          provenance: {
            origin: "website",
            original: "Down the lane",
            sourceUrl: "https://example.com/",
            importStatus: "not_found",
            confirmed: false,
          },
        },
      ),
      null,
      deps(),
    );
    expect(r).toMatchObject({
      location: "Down the lane",
      reviewReason: "not_found",
      original: "Down the lane",
    });
  });

  it("keeps an older free-text location, still flagged, when nothing is filled in", async () => {
    const prev = saved({ location: "Napa", original: "Napa", reviewReason: "not_found" });
    const r = await resolvePlace(input({}), prev, deps());
    expect(r).toMatchObject({ location: "Napa", reviewReason: "not_found", original: "Napa" });
  });

  it("removes an older free-text location when the member asks", async () => {
    const prev = saved({ location: "Napa", original: "Napa", reviewReason: "not_found" });
    const r = await resolvePlace(
      input({}, { provenance: { ...MANUAL, clearLegacy: true } }),
      prev,
      deps(),
    );
    expect(r).toMatchObject({
      location: null,
      original: null,
      reviewReason: null,
      fields: EMPTY_PLACE,
    });
  });

  it("keeps earlier lookups for an unchanged address, without asking again", async () => {
    const prev = saved({
      fields: YOUNTVILLE,
      placeId: "uscensus:0686930",
      admin2: "Napa County",
      source: "geocoder",
      location: "x",
    });
    const d = deps();
    const r = await resolvePlace(input({ ...YOUNTVILLE, locality: "yountville" }), prev, d);
    expect(r).toMatchObject({
      placeId: "uscensus:0686930",
      admin2: "Napa County",
      source: "geocoder",
    });
    expect(d.census).not.toHaveBeenCalled();
  });

  it("stores exactly the region the member chose", async () => {
    const yountville = { locality: "Yountville", countryCode: "US", subdivisionCode: "US-CA" };
    const region = "4f0b8f0e-8a8f-4a52-9a43-3b0c6f1f2a11";
    const chosen = await resolvePlace(input(yountville, { regionId: region }), null, deps());
    expect(chosen.regionId).toBe(region);
    // A region is kept with no address at all, too.
    const bare = await resolvePlace(input({}, { regionId: region }), null, deps());
    expect(bare.regionId).toBe(region);
  });

  it("lets a website re-import add to an address, never replace a manual one", async () => {
    // The form fills only empty address fields; the server keeps typed values on save.
    const prev = saved({
      fields: { ...EMPTY_PLACE, locality: "Healdsburg", countryCode: "US" },
      source: "manual",
    });
    const r = await resolvePlace(
      input({ locality: "Healdsburg", countryCode: "US" }),
      prev,
      deps(),
    );
    expect(r).toMatchObject({ source: "manual", fields: { locality: "Healdsburg" } });
  });
});
