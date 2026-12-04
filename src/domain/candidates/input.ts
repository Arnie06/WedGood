import { parseCollectionCategory } from "@/domain/collections/categories";
import { isDateOnly } from "@/domain/dates/date-only";
import { parsePlaceInput, type PlaceField } from "@/domain/places/input";
import type { PlaceInput } from "@/domain/places/resolve";
import { parseMajorToMinor } from "@/domain/wedding/settings";
import {
  isVendorCategory,
  type CandidateCategory,
  type CandidateKind,
  type PriceBasis,
} from "./categories";

export const MAX_NAME = 160;
export const MAX_NOTES = 2000;
export const MAX_URL = 2000;
export const MAX_CAPACITY = 100000;
export const MAX_EMAIL = 254;
export const MAX_CONTACT_NAME = 120;
export const MAX_AVAILABILITY_NOTE = 300;

export const AVAILABILITY_OPTIONS = [
  { value: "available", label: "Available" },
  { value: "limited", label: "Limited availability" },
  { value: "unavailable", label: "Not available" },
] as const;
export type Availability = (typeof AVAILABILITY_OPTIONS)[number]["value"];

export function availabilityLabel(value: Availability | null): string {
  return AVAILABILITY_OPTIONS.find((o) => o.value === value)?.label ?? "Not checked yet";
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Lower-cased address, null for blank, undefined when it is not a usable email. */
export function parseEmail(raw: string | null | undefined): string | null | undefined {
  const text = (raw ?? "").trim().replace(/^mailto:/i, "");
  if (text === "") return null;
  if (text.length > MAX_EMAIL || !EMAIL.test(text)) return undefined;
  return text.toLowerCase();
}

export type CandidateField =
  | "name"
  | "category"
  | "venueCategory"
  | "sourceUrl"
  | "sourceCheckedOn"
  | PlaceField
  | "pricingDisplay"
  | "price"
  | "priceBasis"
  | "notes"
  | "seatedCapacity"
  | "ceremonyCapacity"
  | "generalEmail"
  | "contactName"
  | "contactEmail"
  | "contactWebsite"
  | "maxGuests"
  | "availability"
  | "availabilityNote";

export type RawCandidateInput = Partial<Record<CandidateField, string | null | undefined>>;

export type CandidateInput = {
  name: string;
  category: CandidateCategory;
  /** The couple's own grouping for a venue, such as "Reception" (venues only). */
  venueCategory: string | null;
  sourceUrl: string | null;
  sourceCheckedOn: string | null;
  /** Where it is and its region (ADR-043); every part optional. */
  place: PlaceInput;
  pricingDisplay: string | null;
  priceMinor: number | null;
  priceBasis: PriceBasis | null;
  notes: string | null;
  seatedCapacity: number | null;
  ceremonyCapacity: number | null;
  generalEmail: string | null;
  contactName: string | null;
  contactEmail: string | null;
  /** Their own website, shown under Contact. Not the page details were read from. */
  contactWebsite: string | null;
  maxGuests: number | null;
  availability: Availability | null;
  availabilityNote: string | null;
};

export type CandidateParseResult =
  | { ok: true; value: CandidateInput }
  | { ok: false; errors: Partial<Record<CandidateField, string>> };

/**
 * A source link is only ever stored and shown as a link the person clicks; the app never
 * fetches it. Accepts http(s) with a host and no embedded credentials. Returns the
 * normalized URL, or null when it isn't acceptable.
 */
export function parseSourceUrl(raw: string): string | null {
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_URL || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.hostname === "" || url.username !== "" || url.password !== "") return null;
  return url.href;
}

/** People type "example.com"; a bare host gets https:// so it can be checked and linked. */
function withScheme(text: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
}

/** Host without "www." for compact display; falls back to the raw text. */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function parseCapacity(raw: string): number | null | undefined {
  const t = raw.trim().replace(/,/g, "");
  if (t === "") return null;
  if (!/^\d{1,6}$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= MAX_CAPACITY ? n : undefined;
}

/**
 * Validates raw form strings. Blank optional fields become null (unknown), never zero or
 * a default. Price is read in the workspace currency and needs a basis when present.
 */
export function parseCandidateInput(
  kind: CandidateKind,
  currency: string,
  raw: RawCandidateInput,
): CandidateParseResult {
  const errors: Partial<Record<CandidateField, string>> = {};
  const text = (v: string | null | undefined) => (v ?? "").trim();

  const name = text(raw.name).replace(/\s+/g, " ");
  if (name === "") errors.name = "Give it a name.";
  else if (name.length > MAX_NAME) errors.name = `Keep the name under ${MAX_NAME} characters.`;

  let category: CandidateCategory = "venue";
  if (kind === "vendor") {
    const c = text(raw.category);
    if (isVendorCategory(c)) category = c;
    else errors.category = "Choose what kind of vendor this is.";
  }

  let venueCategory: string | null = null;
  if (kind === "venue") {
    const parsedCategory = parseCollectionCategory(raw.venueCategory ?? "");
    if (parsedCategory === null) errors.venueCategory = "Use up to 60 characters on one line.";
    else venueCategory = parsedCategory === "" ? null : parsedCategory;
  }

  let sourceUrl: string | null = null;
  if (text(raw.sourceUrl) !== "") {
    sourceUrl = parseSourceUrl(raw.sourceUrl ?? "");
    if (sourceUrl === null) errors.sourceUrl = "Enter a full web address starting with https://.";
  }

  let sourceCheckedOn: string | null = null;
  if (text(raw.sourceCheckedOn) !== "") {
    if (isDateOnly(text(raw.sourceCheckedOn))) sourceCheckedOn = text(raw.sourceCheckedOn);
    else errors.sourceCheckedOn = "Enter a valid date.";
  }

  const place = parsePlaceInput(raw);
  if (!place.ok) Object.assign(errors, place.errors);

  const pricingDisplay = text(raw.pricingDisplay).replace(/\s+/g, " ");
  if (pricingDisplay.length > 200) errors.pricingDisplay = "Use 200 characters or fewer.";

  let priceMinor: number | null = null;
  const price = parseMajorToMinor(text(raw.price), currency);
  if (price === undefined)
    errors.price = "Enter an amount like 8500 or 8,500.50, or leave it blank.";
  else priceMinor = price;

  let priceBasis: PriceBasis | null = null;
  if (priceMinor !== null) {
    const b = text(raw.priceBasis);
    if (b === "total" || b === "per_guest") priceBasis = b;
    else errors.priceBasis = "Say whether this is for the whole event or per guest.";
  }

  const notes = text(raw.notes);
  if (notes.length > MAX_NOTES) errors.notes = `Keep notes under ${MAX_NOTES} characters.`;

  let seatedCapacity: number | null = null;
  let ceremonyCapacity: number | null = null;
  if (kind === "venue") {
    const seated = parseCapacity(raw.seatedCapacity ?? "");
    if (seated === undefined) errors.seatedCapacity = "Enter a whole number, or leave it blank.";
    else seatedCapacity = seated;
    const ceremony = parseCapacity(raw.ceremonyCapacity ?? "");
    if (ceremony === undefined)
      errors.ceremonyCapacity = "Enter a whole number, or leave it blank.";
    else ceremonyCapacity = ceremony;
  }

  const generalEmail = parseEmail(raw.generalEmail);
  if (generalEmail === undefined) errors.generalEmail = "Enter an email like hello@example.com.";
  const contactEmail = parseEmail(raw.contactEmail);
  if (contactEmail === undefined) errors.contactEmail = "Enter an email like name@example.com.";
  let contactWebsite: string | null = null;
  if (text(raw.contactWebsite) !== "") {
    contactWebsite = parseSourceUrl(withScheme(text(raw.contactWebsite)));
    if (contactWebsite === null)
      errors.contactWebsite = "Enter a web address like https://example.com.";
  }
  const contactName = text(raw.contactName).replace(/\s+/g, " ");
  if (contactName.length > MAX_CONTACT_NAME)
    errors.contactName = `Use ${MAX_CONTACT_NAME} characters or fewer.`;

  let maxGuests: number | null = null;
  let availability: Availability | null = null;
  let availabilityNote: string | null = null;
  if (kind === "venue") {
    const max = parseCapacity(raw.maxGuests ?? "");
    if (max === undefined) errors.maxGuests = "Enter a whole number, or leave it blank.";
    else maxGuests = max;

    const a = text(raw.availability);
    if (a !== "") {
      const option = AVAILABILITY_OPTIONS.find((o) => o.value === a);
      if (option) availability = option.value;
      else errors.availability = "Choose one of the options.";
    }
    const note = text(raw.availabilityNote).replace(/\s+/g, " ");
    if (note.length > MAX_AVAILABILITY_NOTE)
      errors.availabilityNote = `Use ${MAX_AVAILABILITY_NOTE} characters or fewer.`;
    else if (note !== "" && a === "")
      errors.availabilityNote = "Choose an availability status to go with this note.";
    else availabilityNote = note === "" ? null : note;
  }

  if (Object.keys(errors).length > 0 || !place.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      category,
      venueCategory,
      sourceUrl,
      sourceCheckedOn,
      place: place.value,
      pricingDisplay: pricingDisplay === "" ? null : pricingDisplay,
      priceMinor,
      priceBasis,
      notes: notes === "" ? null : notes,
      seatedCapacity,
      ceremonyCapacity,
      generalEmail: generalEmail ?? null,
      contactName: contactName === "" ? null : contactName,
      contactEmail: contactEmail ?? null,
      contactWebsite,
      maxGuests,
      availability,
      availabilityNote,
    },
  };
}
