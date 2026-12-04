import { describe, expect, it } from "vitest";
import {
  allSame,
  bestIds,
  lowestPrice,
  parseSideBySideIds,
  sideBySideQuery,
  SIDE_BY_SIDE_MAX,
} from "./side-by-side";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("side-by-side ids", () => {
  it("reads repeated and comma-separated ids in order, without duplicates", () => {
    expect(parseSideBySideIds([id(2), `${id(1)},${id(2)}`])).toEqual([id(2), id(1)]);
    expect(parseSideBySideIds(id(3).toUpperCase())).toEqual([id(3)]);
  });

  it("drops anything that is not an id and caps the count", () => {
    expect(parseSideBySideIds(["nope", "", "1; drop table"])).toEqual([]);
    expect(parseSideBySideIds(undefined)).toEqual([]);
    const many = [1, 2, 3, 4, 5, 6].map(id);
    expect(parseSideBySideIds(many)).toEqual(many.slice(0, SIDE_BY_SIDE_MAX));
  });

  it("builds a query that reads back the same ids", () => {
    const ids = [id(1), id(2)];
    expect(parseSideBySideIds(new URLSearchParams(sideBySideQuery(ids)).getAll("ids"))).toEqual(
      ids,
    );
  });
});

describe("best values", () => {
  it("marks every pick that ties for best", () => {
    const values = [
      { id: "a", value: 120 },
      { id: "b", value: 150 },
      { id: "c", value: 150 },
    ];
    expect([...bestIds(values, "high")]).toEqual(["b", "c"]);
    expect([...bestIds(values, "low")]).toEqual(["a"]);
  });

  it("never lets an unknown win or count as zero", () => {
    const values = [
      { id: "a", value: null },
      { id: "b", value: 80 },
      { id: "c", value: 90 },
    ];
    expect([...bestIds(values, "low")]).toEqual(["b"]);
  });

  it("marks nothing with fewer than two known values or when all are equal", () => {
    expect(
      bestIds(
        [
          { id: "a", value: 5 },
          { id: "b", value: null },
        ],
        "high",
      ).size,
    ).toBe(0);
    expect(
      bestIds(
        [
          { id: "a", value: 5 },
          { id: "b", value: 5 },
        ],
        "high",
      ).size,
    ).toBe(0);
  });
});

describe("lowest price", () => {
  const p = (
    i: string,
    priceMinor: number | null,
    priceBasis: "total" | "per_guest" | null = "total",
    priceCurrency: string | null = "USD",
  ) => ({ id: i, priceMinor, priceBasis, priceCurrency });

  it("marks the lowest when prices share the currency and basis", () => {
    const result = lowestPrice([p("a", 900_000), p("b", 750_000), p("c", null)], "USD");
    expect(result.status).toBe("marked");
    expect(result.status === "marked" && [...result.ids]).toEqual(["b"]);
  });

  it("refuses to compare whole-event and per-guest prices", () => {
    expect(lowestPrice([p("a", 900_000), p("b", 9_500, "per_guest")], "USD")).toEqual({
      status: "not_comparable",
    });
  });

  it("refuses to compare across currencies", () => {
    expect(lowestPrice([p("a", 900_000), p("b", 700_000, "total", "EUR")], "USD")).toEqual({
      status: "not_comparable",
    });
  });

  it("needs two prices", () => {
    expect(lowestPrice([p("a", 900_000), p("b", null)], "USD")).toEqual({ status: "too_few" });
  });
});

describe("differences", () => {
  it("treats a single column or identical text as the same", () => {
    expect(allSame(["Seats 120"])).toBe(true);
    expect(allSame(["Not entered", "Not entered"])).toBe(true);
    expect(allSame(["Seats 120", "Seats 150"])).toBe(false);
  });
});
