import { describe, expect, it } from "vitest";
import { regionLabel, stateByCode, stateFromLocation, US_STATES } from "./us-census";

describe("Census region table", () => {
  it("covers the 50 states and DC exactly once", () => {
    expect(US_STATES).toHaveLength(51);
    expect(new Set(US_STATES.map((s) => s.code)).size).toBe(51);
  });
  it("has four regions and nine divisions", () => {
    expect(new Set(US_STATES.map((s) => s.region)).size).toBe(4);
    expect(new Set(US_STATES.map((s) => s.division)).size).toBe(9);
  });
  it("labels division then region", () => {
    expect(regionLabel(stateByCode("CA")!)).toBe("Pacific · West");
    expect(regionLabel(stateByCode("dc")!)).toBe("South Atlantic · South");
    expect(stateByCode("PR")).toBeNull();
  });
});

describe("stateFromLocation", () => {
  it.each([
    ["Sonoma, CA", "CA"],
    ["Austin, Texas 78701", "TX"],
    ["123 Main St, Boise, ID 83702, USA", "ID"],
    ["Kansas City, MO", "MO"],
    ["Washington, DC", "DC"],
    ["Seattle, washington", "WA"],
    ["New York", "NY"],
    ["Charleston, South Carolina, United States", "SC"],
    ["Portland, OR 97201-1234", "OR"],
    ["1 Vine Rd, Napa, CA, 94558", "CA"],
  ])("%s -> %s", (location, code) => {
    expect(stateFromLocation(location)?.code).toBe(code);
  });

  it.each([
    "Hudson Valley",
    "Napa Valley",
    "Lake Como, Italy",
    "Banff, AB",
    "somewhere in or near town",
    "Portland, or",
    "",
  ])("%s -> no state", (location) => {
    expect(stateFromLocation(location)).toBeNull();
  });
  it("handles null", () => {
    expect(stateFromLocation(null)).toBeNull();
  });
});
