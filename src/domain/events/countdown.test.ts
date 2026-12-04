import { describe, expect, it } from "vitest";
import { parseDateOnly } from "@/domain/dates/date-only";
import { eventCountdown } from "./countdown";

const today = parseDateOnly("2026-11-25");

describe("eventCountdown", () => {
  it("has nothing to say without a valid date", () => {
    expect(eventCountdown(null, today)).toBeNull();
    expect(eventCountdown("2026-02-30", today)).toBeNull();
  });

  it("counts days up close", () => {
    expect(eventCountdown("2026-11-24", today)).toBe("Past");
    expect(eventCountdown("2026-11-25", today)).toBe("Today");
    expect(eventCountdown("2026-11-26", today)).toBe("Tomorrow");
    expect(eventCountdown("2026-11-30", today)).toBe("In 5 days");
    expect(eventCountdown("2026-12-08", today)).toBe("In 13 days");
  });

  it("counts whole weeks for the next few months, then stops", () => {
    expect(eventCountdown("2026-12-09", today)).toBe("In 2 weeks");
    expect(eventCountdown("2027-02-23", today)).toBe("In 12 weeks");
    expect(eventCountdown("2027-02-24", today)).toBeNull();
  });

  it("crosses a year boundary by calendar days", () => {
    expect(eventCountdown("2027-01-01", parseDateOnly("2026-12-31"))).toBe("Tomorrow");
  });
});
