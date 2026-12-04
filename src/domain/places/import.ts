/**
 * Chooses the physical event address from what a web page publishes (ADR-043). Pure.
 *
 * A venue's page often lists a company or mailing address beside the place where events
 * happen. Event and venue records rank first, then a business's own address, then an
 * organization's (often a head office). Post office boxes and addresses labelled mailing,
 * billing or head office are set aside whenever anything else exists. Two different
 * addresses at the best level are never picked between: the member chooses.
 */
import type { ExtractedAddress } from "@/domain/links/extract";
import { fieldsFromLine, fieldsFromParts, hasAnyPlace, type PlaceFields } from "./address";
import type { ImportStatus } from "./resolve";
import { subdivisionScheme } from "./subdivisions";

export type AddressOption = { text: string; fields: PlaceFields };

export type ImportedAddress = {
  status: ImportStatus | "none";
  /** The fields to fill on a clear or partial match; null when the member must choose. */
  fields: PlaceFields | null;
  /** The page's own text for the chosen address. */
  original: string | null;
  /** Every address worth offering when the choice is not clear. */
  options: AddressOption[];
  /** Plain words for the member about anything uncertain. */
  note: string | null;
};

const RANK = { venue: 0, business: 1, organization: 2 } as const;

/** Fields for one address: structured parts first, the text line when there are none. */
export function addressFields(a: ExtractedAddress): PlaceFields {
  const fromParts = fieldsFromParts(a.parts);
  return hasAnyPlace(fromParts) ? fromParts : fieldsFromLine(a.text);
}

/** Clear when street, locality and country are known, plus the subdivision where the country has one. */
export function completeness(f: PlaceFields): "clear" | "incomplete" | "not_found" {
  if (!hasAnyPlace(f)) return "not_found";
  const needsSub = subdivisionScheme(f.countryCode) !== null;
  return f.street && f.locality && f.countryCode && (!needsSub || f.subdivisionCode)
    ? "clear"
    : "incomplete";
}

export function chooseImportAddress(addresses: readonly ExtractedAddress[]): ImportedAddress {
  if (addresses.length === 0)
    return { status: "none", fields: null, original: null, options: [], note: null };
  const physical = addresses.filter((a) => !a.mailing);
  const pool = physical.length > 0 ? physical : [...addresses];
  const best = Math.min(...pool.map((a) => RANK[a.kind]));
  const top = pool.filter((a) => RANK[a.kind] === best);
  const options = pool
    .slice()
    .sort((a, b) => RANK[a.kind] - RANK[b.kind])
    .slice(0, 5)
    .map((a) => ({ text: a.text, fields: addressFields(a) }));

  if (top.length > 1) {
    return {
      status: "ambiguous",
      fields: null,
      original: null,
      options,
      note: "Their page lists more than one address. Choose the one where events happen.",
    };
  }
  const chosen = top[0] as ExtractedAddress;
  const fields = addressFields(chosen);
  // Only a mailing box or a head-office address: it may not be where events happen.
  if (physical.length === 0 || chosen.kind === "organization") {
    return {
      status: "ambiguous",
      fields: null,
      original: chosen.text,
      options,
      note:
        physical.length === 0
          ? "Their page only lists a mailing address. Check where events actually happen."
          : "Their page only lists the company's address, which may not be where events happen.",
    };
  }
  const status = completeness(fields);
  return {
    status,
    fields: status === "not_found" ? null : fields,
    original: chosen.text,
    options: status === "clear" ? [] : options,
    note:
      status === "incomplete"
        ? "We found only part of the address. Check the fields we filled before saving."
        : status === "not_found"
          ? "We found an address but couldn't read it into fields. Fill them in yourself."
          : null,
  };
}
