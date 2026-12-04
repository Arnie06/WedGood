import { describe, expect, it } from "vitest";
import { bulkResultMessage, parseBulkAction, planBulk, type BulkItem } from "./bulk";

const item = (id: string, extra: Partial<BulkItem> = {}): BulkItem => ({
  id,
  name: id,
  stage: "saved",
  category: "venue",
  venueCategory: null,
  isFavorite: false,
  ...extra,
});

describe("parsing a bulk action", () => {
  it("only offers stages a person can move to", () => {
    expect(parseBulkAction("venue", "stage", "contacted")).toEqual({
      type: "stage",
      stage: "contacted",
    });
    expect(parseBulkAction("venue", "stage", "booked")).toBeNull();
    expect(parseBulkAction("venue", "stage", "cancelled")).toBeNull();
    expect(parseBulkAction("venue", "stage", "nope")).toBeNull();
  });

  it("takes a known vendor type, never 'venue'", () => {
    expect(parseBulkAction("vendor", "category", "florist")).toEqual({
      type: "category",
      category: "florist",
    });
    expect(parseBulkAction("vendor", "category", "venue")).toBeNull();
    expect(parseBulkAction("vendor", "category", "")).toBeNull();
  });

  it("takes free text for a venue type, trims it, and blank clears it", () => {
    expect(parseBulkAction("venue", "category", "  Barn ")).toEqual({
      type: "category",
      category: "Barn",
    });
    expect(parseBulkAction("venue", "category", "")).toEqual({ type: "category", category: null });
    expect(parseBulkAction("venue", "category", "x".repeat(61))).toBeNull();
  });

  it("reads favorites and remove, and rejects unknown actions", () => {
    expect(parseBulkAction("vendor", "favorite", "true")).toEqual({
      type: "favorite",
      favorite: true,
    });
    expect(parseBulkAction("vendor", "favorite", "yes")).toBeNull();
    expect(parseBulkAction("venue", "remove", undefined)).toEqual({ type: "remove" });
    expect(parseBulkAction("venue", "delete-everything", "")).toBeNull();
  });
});

describe("planning a bulk action", () => {
  it("never moves a booked or cancelled record's stage, and says why", () => {
    const plan = planBulk(
      "venue",
      [
        item("a"),
        item("b", { stage: "booked" }),
        item("c", { stage: "cancelled" }),
        item("d", { stage: "contacted" }),
      ],
      { type: "stage", stage: "contacted" },
    );
    expect(plan.change.map((i) => i.id)).toEqual(["a"]);
    expect(plan.unchanged.map((i) => i.id)).toEqual(["d"]);
    expect(plan.skipped.map((s) => s.item.id)).toEqual(["b", "c"]);
    expect(plan.skipped[0]!.reason).toMatch(/Booked/);
  });

  it("never removes a booked record, but a cancelled one can go", () => {
    const plan = planBulk(
      "vendor",
      [item("a", { stage: "booked" }), item("b", { stage: "cancelled" })],
      {
        type: "remove",
      },
    );
    expect(plan.change.map((i) => i.id)).toEqual(["b"]);
    expect(plan.skipped.map((s) => s.item.id)).toEqual(["a"]);
  });

  it("compares a venue's own type and a vendor's job", () => {
    expect(
      planBulk("venue", [item("a", { venueCategory: "Barn" }), item("b")], {
        type: "category",
        category: "Barn",
      }).change.map((i) => i.id),
    ).toEqual(["b"]);
    expect(
      planBulk("vendor", [item("a", { category: "florist" }), item("b", { category: "music" })], {
        type: "category",
        category: "florist",
      }).unchanged.map((i) => i.id),
    ).toEqual(["a"]);
  });

  it("lets booked records be recategorized and favorited", () => {
    const booked = item("a", { stage: "booked" });
    expect(planBulk("venue", [booked], { type: "category", category: "Barn" }).change).toHaveLength(
      1,
    );
    expect(planBulk("venue", [booked], { type: "favorite", favorite: true }).change).toHaveLength(
      1,
    );
  });
});

describe("result message", () => {
  it("counts what changed, matched and was skipped", () => {
    expect(
      bulkResultMessage(
        "venue",
        { type: "stage", stage: "contacted" },
        { changed: 3, unchanged: 1, skipped: 1 },
      ),
    ).toBe("Moved 3 venues to Contacted. 1 already matched, 1 skipped.");
    expect(
      bulkResultMessage("vendor", { type: "remove" }, { changed: 1, unchanged: 0, skipped: 0 }),
    ).toBe("Removed 1 vendor from your list.");
    expect(
      bulkResultMessage(
        "venue",
        { type: "category", category: null },
        { changed: 0, unchanged: 2, skipped: 0 },
      ),
    ).toBe("Nothing needed changing. 2 already matched.");
  });
});
