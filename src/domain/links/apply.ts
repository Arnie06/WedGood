import type { SiteDetails } from "./crawl";

/** Form fields a lookup can fill. A key that is absent means the form has no such field. */
export type LookupFormValues = {
  name: string;
  sourceUrl: string;
  sourceCheckedOn: string;
  notes: string;
  category?: string;
  contactWebsite?: string;
  generalEmail?: string;
  maxGuests?: string;
  seatedCapacity?: string;
  ceremonyCapacity?: string;
  pricingDisplay?: string;
};

export type AppliedLookup = {
  values: LookupFormValues;
  /** Human labels of the fields that were filled, in form order. */
  filled: string[];
};

const PRICING_NOTE_MAX = 200;

/**
 * Applies a website lookup to the form (ADR-029, amended 2026-12-03). It only ever fills
 * fields the member has left empty, so nothing they typed is overwritten. Capacity is
 * filled only from a figure the site states; a price the site states goes into the
 * Pricing note as their words, never into the Price amount. Availability, region, price
 * amount and ratings are never filled: a website cannot know them for the couple's
 * dates. Notes and the pricing note are labelled as coming from the site. The address is
 * chosen and filled separately (`chooseImportAddress`, ADR-043).
 */
export function applyLookup(
  current: LookupFormValues,
  details: SiteDetails,
  finalUrl: string,
  today: string,
): AppliedLookup {
  const values = { ...current };
  const filled: string[] = [];
  const fill = (key: keyof LookupFormValues, label: string, next: string | null) => {
    const now = current[key];
    if (next && now !== undefined && now.trim() === "") {
      values[key] = next;
      filled.push(label);
    }
  };
  const count = (n: number | null) => (n === null ? null : String(n));
  fill("name", "Name", details.name);
  fill("category", "What they do", details.vendorCategory);
  fill("sourceUrl", "Source page", finalUrl);
  fill("sourceCheckedOn", "Last checked", today);
  fill("maxGuests", "Max guests", count(details.maxGuests));
  fill("seatedCapacity", "Seated capacity", count(details.seatedCapacity));
  fill("ceremonyCapacity", "Ceremony capacity", count(details.ceremonyCapacity));
  if (details.priceText) {
    const note = `From ${details.host}: ${details.priceText}`;
    fill(
      "pricingDisplay",
      "Pricing note",
      note.length > PRICING_NOTE_MAX ? `${note.slice(0, PRICING_NOTE_MAX - 1).trimEnd()}…` : note,
    );
  }
  fill("contactWebsite", "Website", details.website);
  fill("generalEmail", "General email", details.email);
  const noteBits = [
    details.description ? `From ${details.host}: ${details.description}` : null,
    details.phone ? `Phone on their site: ${details.phone}` : null,
  ].filter((p): p is string => p !== null);
  fill("notes", "Notes", noteBits.length > 0 ? noteBits.join("\n") : null);
  return { values, filled };
}
