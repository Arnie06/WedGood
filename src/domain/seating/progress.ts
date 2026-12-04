/**
 * One seating plan's progress in words, for the Seating index card. Pure.
 *
 * The counts come from `buildSeatingPlan`, so this card and the plan page always agree. A finalized
 * chart that changed afterwards says so first: that is the state that needs action.
 */
import type { SeatingPlan, SnapshotState } from "./plan";

export type SeatingProgressTone = "confirmed" | "pending" | "info" | "neutral";

export type SeatingProgress = {
  tone: SeatingProgressTone;
  label: string;
  /** Plain facts for the card, such as "2 of 4 seated · 3 tables". */
  summary: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function seatingProgress(input: {
  state: SnapshotState;
  totals: Pick<SeatingPlan["totals"], "accepted" | "confirmedSeated" | "unassignedAccepted">;
  tableCount: number;
}): SeatingProgress {
  const { state, totals, tableCount } = input;
  const summary =
    tableCount === 0
      ? `No tables yet · ${plural(totals.accepted, "guest", "guests")} attending`
      : `${totals.confirmedSeated} of ${totals.accepted} seated · ${plural(tableCount, "table", "tables")}`;

  if (state === "stale") return { tone: "pending", label: "Out of date", summary };
  if (state === "current") return { tone: "confirmed", label: "Finalized", summary };
  if (tableCount === 0) return { tone: "neutral", label: "Add tables", summary };
  if (totals.accepted === 0) return { tone: "neutral", label: "Waiting for replies", summary };
  if (totals.unassignedAccepted > 0)
    return { tone: "pending", label: `${totals.unassignedAccepted} to seat`, summary };
  return { tone: "info", label: "Ready to finalize", summary };
}
