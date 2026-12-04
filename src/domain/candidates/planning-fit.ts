import type { FilterableCandidate } from "./filter";

export type PlanningFitTargets = {
  regions?: string | undefined;
  targetGuestCount: number | null;
  targetBudgetMinor: number | null;
  baseCurrency: string;
};

type FitCheck = {
  label: string;
  state: "match" | "miss" | "unknown";
  reason: string;
};

function locationWords(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function planningFit(candidate: FilterableCandidate, targets: PlanningFitTargets) {
  const checks: FitCheck[] = [];
  const regions = (targets.regions ?? "").split("\n").map(locationWords).filter(Boolean);
  if (regions.length > 0) {
    // The saved text plus its city, state, country and region names (ADR-043).
    const location = locationWords([candidate.location ?? "", candidate.placeText ?? ""].join(" "));
    const matches = regions.some((region) => ` ${location} `.includes(` ${region} `));
    checks.push({
      label: "Region",
      state: !location ? "unknown" : matches ? "match" : "miss",
      reason: !location
        ? "No location entered"
        : matches
          ? "Saved location or region includes a preferred region"
          : "Preferred region absent from saved location and region",
    });
  }
  const guestTarget = targets.targetGuestCount;
  const capacity = candidate.seatedCapacity;
  const capacityShort =
    candidate.kind === "venue" &&
    guestTarget !== null &&
    guestTarget > 0 &&
    capacity !== null &&
    capacity < guestTarget;
  if (candidate.kind === "venue" && guestTarget !== null && guestTarget > 0) {
    checks.push({
      label: "Seating",
      state: capacity === null ? "unknown" : capacityShort ? "miss" : "match",
      reason:
        capacity === null
          ? "No seated capacity entered"
          : `${capacity} seats against a target of ${guestTarget} guests`,
    });
  }
  if (targets.targetBudgetMinor !== null) {
    const price =
      candidate.priceBasis === "total" && candidate.priceCurrency === targets.baseCurrency
        ? candidate.priceMinor
        : null;
    const withinBudget = price !== null && price <= targets.targetBudgetMinor;
    checks.push({
      label: "Price",
      state: price === null ? "unknown" : withinBudget ? "match" : "miss",
      reason:
        price === null
          ? "No comparable whole-event price"
          : withinBudget
            ? "Listed price is within the overall wedding budget"
            : "Listed price exceeds the overall wedding budget",
    });
  }

  const known = checks.filter(({ state }) => state !== "unknown").length;
  const matches = checks.filter(({ state }) => state === "match").length;
  return {
    checks,
    known,
    capacityShort,
    score: known === 0 || capacityShort ? null : Math.round((100 * matches) / known),
  };
}
