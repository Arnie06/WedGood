import type { EventDemand } from "@/domain/events/demand";

/** How many attending guests have a seat, from the shared reply counts (no names). */
export function SeatingTotals({ counts }: { counts: EventDemand }) {
  return (
    <p className="text-body-md" data-testid="seating-totals">
      {counts.seatedConfirmed} of {counts.yes} attending{" "}
      {counts.yes === 1 ? "guest has" : "guests have"} a seat.
      {counts.needSeat > 0
        ? ` ${counts.needSeat} still ${counts.needSeat === 1 ? "needs" : "need"} one.`
        : ""}
      {counts.seatedTentative > 0
        ? ` ${counts.seatedTentative} more ${counts.seatedTentative === 1 ? "is" : "are"} held for guests who haven't answered.`
        : ""}
    </p>
  );
}
