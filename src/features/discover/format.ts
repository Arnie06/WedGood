import type { PriceBasis } from "@/domain/candidates/categories";
import { formatMinor } from "@/domain/money/money";

/** "$8,500 for the whole event" or "$95 per guest"; null when no price is known. Never "$0". */
export function priceLabel(
  priceMinor: number | null,
  basis: PriceBasis | null,
  currency: string | null,
): string | null {
  if (priceMinor === null || basis === null || currency === null) return null;
  const amount = formatMinor(priceMinor, currency);
  return basis === "per_guest" ? `${amount} per guest` : `${amount} for the whole event`;
}

/** "Truckee, ca" -> "Truckee, CA": a trailing two-letter state is shown uppercase; nothing else changes. */
export function displayLocation(location: string): string {
  return location.replace(/,\s*([a-z]{2})$/i, (_, state: string) => `, ${state.toUpperCase()}`);
}
