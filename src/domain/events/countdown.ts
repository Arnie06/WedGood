/**
 * A short, calm countdown beside an event's date ("In 5 days"). Pure. Both dates are calendar dates;
 * `today` is today in the wedding's time zone, so the answer never shifts with the server's zone.
 *
 * Near dates count days, the next few months count weeks, and further out the date speaks for itself.
 */
import { daysBetween, isDateOnly, type DateOnly } from "@/domain/dates/date-only";

export function eventCountdown(localDate: string | null, today: DateOnly): string | null {
  if (!localDate || !isDateOnly(localDate)) return null;
  const days = daysBetween(today, localDate);
  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 14) return `In ${days} days`;
  if (days < 91) return `In ${Math.floor(days / 7)} weeks`;
  return null;
}
