import "server-only";
import type { ExtractedAddress } from "@/domain/links/extract";
import { fillBlanks, formatAddressLine } from "@/domain/places/address";
import { chooseImportAddress, completeness, type ImportedAddress } from "@/domain/places/import";
import { geocodeUsAddress } from "./census";

/**
 * The address a page lookup offers to fill (ADR-043): the physical event address chosen
 * from the page, checked against the Census geocoder when it is a U.S. street address. A
 * clear Census match fills the blanks (city, state, ZIP); two different matches turn a
 * seemingly clear address into a choice for the member.
 */
export async function importAddress(
  addresses: readonly ExtractedAddress[],
): Promise<ImportedAddress> {
  const chosen = chooseImportAddress(addresses);
  const f = chosen.fields;
  if (!f || !f.street || (f.countryCode ?? "US") !== "US") return chosen;
  const found = await geocodeUsAddress(
    formatAddressLine({ ...f, countryCode: "US" }) ?? f.street,
    f.street,
  );
  if (found.status === "match") {
    if (f.subdivisionCode && f.subdivisionCode !== found.match.fields.subdivisionCode) {
      return {
        ...chosen,
        status: "ambiguous",
        fields: null,
        options: [
          { text: chosen.original ?? f.street, fields: f },
          { text: found.match.matchedAddress ?? f.street, fields: found.match.fields },
        ],
        note: "The address on their page and the official address lookup disagree on the state. Choose the right one.",
      };
    }
    const fields = fillBlanks(f, found.match.fields);
    const status = completeness(fields);
    return {
      ...chosen,
      status,
      fields,
      options: status === "clear" ? [] : chosen.options,
      note: status === "clear" ? null : chosen.note,
    };
  }
  if (found.status === "ambiguous") {
    return {
      ...chosen,
      status: "ambiguous",
      fields: null,
      options: found.matches.map((m) => ({
        text: m.matchedAddress ?? formatAddressLine(m.fields) ?? "",
        fields: m.fields,
      })),
      note: "That address matches more than one place. Choose the right one.",
    };
  }
  return chosen;
}
