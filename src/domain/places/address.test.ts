import { describe, expect, it } from "vitest";
import {
  EMPTY_PLACE,
  fieldsFromLine,
  fieldsFromParts,
  fillBlanks,
  formatAddressLine,
  placeSummary,
  samePlace,
} from "./address";
import { countryFromText } from "./countries";
import { placeKey } from "./keys";
import { subdivisionFromText, subdivisionLabel, subdivisionScheme } from "./subdivisions";

describe("fieldsFromLine", () => {
  it("reads a full U.S. street address", () => {
    expect(fieldsFromLine("6526 Yount St, Yountville, CA 94599")).toEqual({
      street: "6526 Yount St",
      locality: "Yountville",
      postalCode: "94599",
      countryCode: "US",
      subdivisionCode: "US-CA",
    });
    expect(fieldsFromLine("1 Vine Rd, Napa, CA, 94558, USA")).toMatchObject({
      street: "1 Vine Rd",
      locality: "Napa",
      postalCode: "94558",
      subdivisionCode: "US-CA",
    });
  });

  it("treats a two-letter tail as a U.S. state, never as a country", () => {
    expect(fieldsFromLine("Napa, CA").countryCode).toBe("US");
    expect(fieldsFromLine("Sonoma, California").subdivisionCode).toBe("US-CA");
  });

  it("leaves what it cannot place with confidence", () => {
    expect(fieldsFromLine("Napa")).toEqual(EMPTY_PLACE);
    expect(fieldsFromLine("Truckee, ca")).toEqual(EMPTY_PLACE);
    // A U.S. state and a country share the name.
    expect(fieldsFromLine("Atlanta, Georgia")).toEqual(EMPTY_PLACE);
  });

  it("reads other countries' structures: region, prefecture, nation, none", () => {
    expect(fieldsFromLine("Florence, Tuscany, Italy")).toEqual({
      ...EMPTY_PLACE,
      locality: "Florence",
      countryCode: "IT",
      subdivisionCode: "IT-52",
    });
    expect(fieldsFromLine("Arashiyama, Kyoto, Japan")).toMatchObject({
      locality: "Arashiyama",
      subdivisionCode: "JP-26",
    });
    expect(fieldsFromLine("Bath, England")).toMatchObject({
      locality: "Bath",
      countryCode: "GB",
      subdivisionCode: "GB-ENG",
    });
    // Monaco has no subdivision we keep; the lone part is the locality.
    expect(fieldsFromLine("Monte Carlo, Monaco")).toEqual({
      ...EMPTY_PLACE,
      locality: "Monte Carlo",
      countryCode: "MC",
    });
    // France has none in our tables, and two parts are not clearly a locality.
    expect(fieldsFromLine("12 Rue X, 75001 Paris, France")).toEqual({
      ...EMPTY_PLACE,
      countryCode: "FR",
    });
  });
});

describe("fieldsFromParts", () => {
  it("reads a schema.org address, with the country from the address itself", () => {
    expect(
      fieldsFromParts({
        streetAddress: "Via Roma 1",
        addressLocality: "Positano",
        addressRegion: "Campania",
        addressCountry: "IT",
      }),
    ).toEqual({
      street: "Via Roma 1",
      locality: "Positano",
      postalCode: null,
      countryCode: "IT",
      subdivisionCode: "IT-72",
    });
  });

  it("takes the U.S. only from a U.S. state, and never guesses a country from a city", () => {
    expect(fieldsFromParts({ addressLocality: "Napa", addressRegion: "CA" })).toMatchObject({
      countryCode: "US",
      subdivisionCode: "US-CA",
    });
    expect(fieldsFromParts({ addressLocality: "Napa" })).toMatchObject({
      countryCode: null,
      locality: "Napa",
    });
  });
});

describe("helpers", () => {
  it("formats a display line and a short summary", () => {
    const p = fieldsFromLine("6526 Yount St, Yountville, CA 94599");
    expect(formatAddressLine(p)).toBe("6526 Yount St, Yountville, CA 94599, United States");
    expect(placeSummary(p)).toBe("Yountville, California, United States");
    expect(formatAddressLine(fieldsFromLine("Florence, Tuscany, Italy"))).toBe(
      "Florence, Toscana, Italy",
    );
  });

  it("fills only blanks, and only with a subdivision of the same country", () => {
    const typed = { ...EMPTY_PLACE, street: "1 Main", locality: "My town", countryCode: "US" };
    const merged = fillBlanks(typed, {
      locality: "Other",
      subdivisionCode: "US-CA",
      postalCode: "94599",
    });
    expect(merged).toMatchObject({
      locality: "My town",
      subdivisionCode: "US-CA",
      postalCode: "94599",
    });
    expect(fillBlanks(typed, { subdivisionCode: "IT-52" }).subdivisionCode).toBeNull();
  });

  it("compares addresses ignoring case, accents and spacing", () => {
    const a = { ...EMPTY_PLACE, locality: "São Paulo" };
    expect(samePlace(a, { ...EMPTY_PLACE, locality: "sao  paulo" })).toBe(true);
    expect(placeKey("St. Helena")).toBe("st helena");
  });

  it("names countries and the local subdivision level", () => {
    expect(countryFromText("USA")?.code).toBe("US");
    expect(countryFromText("Italia")?.code).toBe("IT");
    expect(countryFromText("Narnia")).toBeNull();
    expect(subdivisionLabel("JP")).toBe("Prefecture");
    expect(subdivisionLabel("IT")).toBe("Region");
    expect(subdivisionLabel("FR")).toBe("State, province or region");
    expect(subdivisionScheme("FR")).toBeNull();
    expect(subdivisionFromText("US", "in")).toBeNull();
    expect(subdivisionFromText("JP", "26")?.name).toBe("Kyoto");
    expect(subdivisionFromText("CA", "Québec")?.code).toBe("CA-QC");
  });
});
