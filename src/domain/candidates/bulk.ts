/**
 * Bulk actions on saved venues and vendors (ADR-040). Pure: decides, for each picked record,
 * whether an action changes it, leaves it as it is, or must skip it and why. The database
 * function `bulk_update_candidates` applies the same rules inside one transaction; an
 * integration test keeps the two in step.
 */
import { parseCollectionCategory } from "@/domain/collections/categories";
import { categoryLabel, isVendorCategory, type CandidateKind } from "./categories";
import {
  canMoveStage,
  isPipelineStage,
  stageLabel,
  type PipelineStage,
} from "@/domain/proposals/stages";

/** The most records one bulk action may touch (the list loads at most 500). */
export const BULK_MAX = 500;

export type BulkAction =
  | { type: "stage"; stage: PipelineStage }
  /** Venues: free-text "type of venue" (null clears). Vendors: what they do. */
  | { type: "category"; category: string | null }
  | { type: "favorite"; favorite: boolean }
  | { type: "remove" };

export type BulkActionType = BulkAction["type"];

export type BulkItem = {
  id: string;
  name: string;
  stage: PipelineStage;
  category: string;
  venueCategory: string | null;
  isFavorite: boolean;
};

export type BulkPlan = {
  change: BulkItem[];
  /** Already as asked; nothing to write. */
  unchanged: BulkItem[];
  skipped: { item: BulkItem; reason: string }[];
};

/** Reads an action from form values; null when it doesn't apply to this kind or is malformed. */
export function parseBulkAction(
  kind: CandidateKind,
  type: unknown,
  value: unknown,
): BulkAction | null {
  const text = typeof value === "string" ? value : "";
  switch (type) {
    case "stage":
      return isPipelineStage(text) && canMoveStage("saved", text)
        ? { type: "stage", stage: text }
        : null;
    case "category": {
      if (kind === "vendor")
        return isVendorCategory(text) ? { type: "category", category: text } : null;
      const category = parseCollectionCategory(text);
      return category === null ? null : { type: "category", category: category || null };
    }
    case "favorite":
      return text === "true" || text === "false"
        ? { type: "favorite", favorite: text === "true" }
        : null;
    case "remove":
      return { type: "remove" };
    default:
      return null;
  }
}

const BOOKED_REASON = "Booked, so it keeps its stage. Change it from the booking.";

export function planBulk(
  kind: CandidateKind,
  items: readonly BulkItem[],
  action: BulkAction,
): BulkPlan {
  const plan: BulkPlan = { change: [], unchanged: [], skipped: [] };
  for (const item of items) {
    const locked = item.stage === "booked" || item.stage === "cancelled";
    switch (action.type) {
      case "stage":
        if (locked) {
          plan.skipped.push({
            item,
            reason:
              item.stage === "booked" ? BOOKED_REASON : "Cancelled booking, so it keeps its stage.",
          });
        } else if (item.stage === action.stage) plan.unchanged.push(item);
        else plan.change.push(item);
        break;
      case "category": {
        const current = kind === "venue" ? item.venueCategory : item.category;
        if (current === action.category) plan.unchanged.push(item);
        else plan.change.push(item);
        break;
      }
      case "favorite":
        if (item.isFavorite === action.favorite) plan.unchanged.push(item);
        else plan.change.push(item);
        break;
      case "remove":
        if (item.stage === "booked")
          plan.skipped.push({ item, reason: "Booked. Cancel the booking before removing it." });
        else plan.change.push(item);
        break;
    }
  }
  return plan;
}

/** "Move to Contacted", "Set type to Barn", for the confirm button and the result message. */
export function describeBulkAction(kind: CandidateKind, action: BulkAction): string {
  switch (action.type) {
    case "stage":
      return `Move to ${stageLabel(action.stage)}`;
    case "category":
      if (kind === "vendor") return `Change to ${categoryLabel(action.category ?? "other")}`;
      return action.category ? `Set type to ${action.category}` : "Clear the type";
    case "favorite":
      return action.favorite ? "Add to favorites" : "Remove from favorites";
    case "remove":
      return "Remove from your list";
  }
}

/** Result sentence: "Moved 4 venues to Contacted. 1 was skipped." */
export function bulkResultMessage(
  kind: CandidateKind,
  action: BulkAction,
  counts: { changed: number; unchanged: number; skipped: number },
): string {
  const n = (count: number) => `${count} ${kind}${count === 1 ? "" : "s"}`;
  const done =
    counts.changed === 0
      ? "Nothing needed changing."
      : action.type === "stage"
        ? `Moved ${n(counts.changed)} to ${stageLabel(action.stage)}.`
        : action.type === "category"
          ? kind === "vendor"
            ? `Changed ${n(counts.changed)} to ${categoryLabel(action.category ?? "other")}.`
            : action.category
              ? `Set ${n(counts.changed)} to ${action.category}.`
              : `Cleared the type on ${n(counts.changed)}.`
          : action.type === "favorite"
            ? `${action.favorite ? "Added" : "Removed"} ${n(counts.changed)} ${action.favorite ? "to" : "from"} favorites.`
            : `Removed ${n(counts.changed)} from your list.`;
  const extras = [
    counts.unchanged > 0 ? `${counts.unchanged} already matched` : null,
    counts.skipped > 0 ? `${counts.skipped} skipped` : null,
  ].filter(Boolean);
  return extras.length ? `${done} ${extras.join(", ")}.` : done;
}
