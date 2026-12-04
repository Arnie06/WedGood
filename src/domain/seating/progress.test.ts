import { describe, expect, it } from "vitest";
import { seatingProgress } from "./progress";

const totals = (accepted: number, seated: number) => ({
  accepted,
  confirmedSeated: seated,
  unassignedAccepted: accepted - seated,
});

describe("seatingProgress", () => {
  it("counts who is left to seat while drafting", () => {
    expect(seatingProgress({ state: "none", totals: totals(4, 2), tableCount: 3 })).toEqual({
      tone: "pending",
      label: "2 to seat",
      summary: "2 of 4 seated · 3 tables",
    });
  });

  it("is ready to finalize once every attending guest has a seat", () => {
    const p = seatingProgress({ state: "none", totals: totals(4, 4), tableCount: 1 });
    expect(p.label).toBe("Ready to finalize");
    expect(p.summary).toBe("4 of 4 seated · 1 table");
  });

  it("asks for tables first, and waits when nobody is attending yet", () => {
    expect(seatingProgress({ state: "none", totals: totals(1, 0), tableCount: 0 })).toEqual({
      tone: "neutral",
      label: "Add tables",
      summary: "No tables yet · 1 guest attending",
    });
    expect(seatingProgress({ state: "none", totals: totals(0, 0), tableCount: 2 }).label).toBe(
      "Waiting for replies",
    );
  });

  it("puts a finalized chart's state ahead of the counts", () => {
    expect(seatingProgress({ state: "current", totals: totals(4, 3), tableCount: 2 }).label).toBe(
      "Finalized",
    );
    const stale = seatingProgress({ state: "stale", totals: totals(4, 3), tableCount: 2 });
    expect(stale).toMatchObject({ tone: "pending", label: "Out of date" });
  });
});
