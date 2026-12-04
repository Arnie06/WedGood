import { describe, expect, it } from "vitest";
import { compareSortValues, nextSort, parseSort, sortRows } from "./sort";

const keys = new Set(["title", "due"]);

describe("table sorting", () => {
  it("reads a known column and direction from the URL", () => {
    expect(parseSort({ sort: "due", dir: "desc" }, keys)).toEqual({ key: "due", dir: "desc" });
    expect(parseSort({ sort: "due" }, keys)).toEqual({ key: "due", dir: "asc" });
    expect(parseSort({ sort: ["title", "due"], dir: "sideways" }, keys)).toEqual({
      key: "title",
      dir: "asc",
    });
  });

  it("ignores columns that cannot be sorted", () => {
    expect(parseSort({ sort: "email" }, keys)).toBeNull();
    expect(parseSort({}, keys)).toBeNull();
    expect(parseSort({ sort: 3 }, keys)).toBeNull();
  });

  it("flips the sorted column and starts others ascending", () => {
    expect(nextSort(null, "due")).toEqual({ key: "due", dir: "asc" });
    expect(nextSort({ key: "due", dir: "asc" }, "due")).toEqual({ key: "due", dir: "desc" });
    expect(nextSort({ key: "due", dir: "desc" }, "due")).toEqual({ key: "due", dir: "asc" });
    expect(nextSort({ key: "due", dir: "desc" }, "title")).toEqual({ key: "title", dir: "asc" });
  });

  it("compares numbers as numbers and text naturally, ignoring case", () => {
    expect(compareSortValues(2, 10, "asc")).toBeLessThan(0);
    expect(compareSortValues("Table 2", "Table 10", "asc")).toBeLessThan(0);
    expect(compareSortValues("ada", "Bo", "asc")).toBeLessThan(0);
    expect(compareSortValues("ada", "Bo", "desc")).toBeGreaterThan(0);
    expect(compareSortValues("2027-01-05", "2026-12-31", "asc")).toBeGreaterThan(0);
  });

  it("puts blanks last in both directions", () => {
    const rows = [{ v: null }, { v: 3 }, { v: "" }, { v: 1 }];
    expect(sortRows(rows, (r) => r.v, "asc").map((r) => r.v)).toEqual([1, 3, null, ""]);
    expect(sortRows(rows, (r) => r.v, "desc").map((r) => r.v)).toEqual([3, 1, null, ""]);
  });

  it("keeps the original order for ties", () => {
    const rows = [
      { n: "a", v: 1 },
      { n: "b", v: 0 },
      { n: "c", v: 1 },
    ];
    expect(sortRows(rows, (r) => r.v, "asc").map((r) => r.n)).toEqual(["b", "a", "c"]);
    expect(sortRows(rows, (r) => r.v, "desc").map((r) => r.n)).toEqual(["a", "c", "b"]);
  });
});
