/**
 * Pulls a few plain-text facts out of a web page for a member to review (ADR-029).
 * This is parsing, not interpretation: page content is untrusted data, is never run
 * or followed as instructions, and nothing here invents prices, capacity, availability
 * or ratings. Output is text only, truncated, and safe to put in a form field. Max guests
 * is read only from an explicit JSON-LD maximumAttendeeCapacity (ADR-036). Addresses are
 * every structured address the page publishes, each labelled by what published it, so
 * the event address can be told from a company or mailing address (ADR-043).
 */
import type { AddressParts } from "@/domain/places/address";

/** What kind of record published an address. */
export type AddressKind = "venue" | "business" | "organization";

export type ExtractedAddress = {
  parts: AddressParts;
  /** The address as one line of plain text, as the page gave it. */
  text: string;
  kind: AddressKind;
  /** A post office box, or an address the page labels as mailing, billing or head office. */
  mailing: boolean;
};

export type PageDetails = {
  name: string | null;
  /** The name came from the business's own structured data, not the page title. */
  nameFromStructuredData: boolean;
  addresses: ExtractedAddress[];
  phone: string | null;
  email: string | null;
  /** The email the business published in structured data, if any (preferred over a mailto link). */
  structuredEmail: string | null;
  maxGuests: number | null;
  description: string | null;
  /** Lower-case host of the page, for "from example.com" labels. */
  host: string;
  /** schema.org types of the business records on the page, such as "Florist". */
  types: string[];
  /** The business's own website from its structured data (`url`), http(s) only. */
  website: string | null;
};

const LIMITS = { name: 160, address: 300, phone: 40, description: 500 } as const;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body[1]?.toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (
        !Number.isFinite(code) ||
        code < 32 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      )
        return " ";
      return String.fromCodePoint(code);
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Strips tags and control characters, decodes entities, collapses whitespace. */
export function toPlainText(raw: string, max: number): string | null {
  const noTags = raw.replace(/<[^>]*>/g, " ");
  const cleaned = decodeEntities(noTags).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ");
  // Decoding can reintroduce angle brackets (&lt;b&gt;); plain text never contains them.
  const collapsed = cleaned.replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
  if (collapsed === "") return null;
  return collapsed.length > max ? `${collapsed.slice(0, max - 1).trimEnd()}…` : collapsed;
}

function metaContent(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const tag of html.match(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? []) {
    const key = /\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const k = (key?.[1] ?? key?.[2])?.toLowerCase();
    const v = value?.[1] ?? value?.[2];
    if (k && v !== undefined && !out.has(k)) out.set(k, v);
  }
  return out;
}

type Json = unknown;

function* walk(node: Json, depth = 0): Generator<Record<string, unknown>> {
  if (depth > 6 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node.slice(0, 50)) yield* walk(item, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  yield obj;
  const graph = obj["@graph"];
  if (graph) yield* walk(graph, depth + 1);
}

const BUSINESS_TYPES =
  /LocalBusiness|Organization|EventVenue|Place|Restaurant|Hotel|LodgingBusiness|Store|Photographer|FoodEstablishment|ProfessionalService|CivicStructure|LandmarksOrHistoricalBuildings|Winery|Resort|BedAndBreakfast|Park|Museum/i;

function typeMatches(value: unknown): boolean {
  const types = Array.isArray(value) ? value : [value];
  return types.some((t) => typeof t === "string" && BUSINESS_TYPES.test(t));
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

const VENUE_TYPES =
  /EventVenue|Place|Restaurant|Hotel|LodgingBusiness|FoodEstablishment|CivicStructure|LandmarksOrHistoricalBuildings|Winery|Resort|BedAndBreakfast|Park|Museum/i;
const ORGANIZATION_TYPES = /^(Organization|Corporation|NGO)$/i;
const EVENT_TYPES = /Event$/i;

function addressKind(type: unknown): AddressKind {
  const types = (Array.isArray(type) ? type : [type]).filter(
    (t): t is string => typeof t === "string",
  );
  if (types.some((t) => VENUE_TYPES.test(t))) return "venue";
  if (types.length > 0 && types.every((t) => ORGANIZATION_TYPES.test(t))) return "organization";
  return "business";
}

const PO_BOX = /\bp\.?\s*o\.?\s*box\b|\bpost\s+office\s+box\b/i;
const MAILING_LABEL = /mailing|billing|postal|corporate|head\s*-?\s*(?:office|quarters)|\bhq\b/i;

function partText(value: unknown, max: number): string | null {
  if (typeof value === "string") return toPlainText(value, max);
  // addressCountry may be a Country object.
  if (value && typeof value === "object") {
    const name = (value as Record<string, unknown>).name;
    return typeof name === "string" ? toPlainText(name, max) : null;
  }
  return null;
}

/** One schema.org address (a PostalAddress or plain text) as parts and a line of text. */
function readAddress(address: unknown, kind: AddressKind): ExtractedAddress | null {
  if (typeof address === "string") {
    const text = toPlainText(address, LIMITS.address);
    return text ? { parts: {}, text, kind, mailing: PO_BOX.test(text) } : null;
  }
  if (address === null || typeof address !== "object") return null;
  const a = address as Record<string, unknown>;
  const parts: AddressParts = {
    streetAddress: partText(a.streetAddress, 200),
    addressLocality: partText(a.addressLocality, 120),
    addressRegion: partText(a.addressRegion, 100),
    postalCode: partText(a.postalCode, 20),
    addressCountry: partText(a.addressCountry, 60),
  };
  const line = [
    parts.streetAddress,
    parts.addressLocality,
    [parts.addressRegion, parts.postalCode].filter(Boolean).join(" ") || null,
    parts.addressCountry,
  ]
    .filter(Boolean)
    .join(", ");
  const text = toPlainText(line, LIMITS.address);
  if (!text) return null;
  const label = [a.name, a.description, a.contactType]
    .filter((v) => typeof v === "string")
    .join(" ");
  return {
    parts,
    text,
    kind,
    mailing: PO_BOX.test(parts.streetAddress ?? "") || MAILING_LABEL.test(label),
  };
}

function readAddresses(value: unknown, kind: AddressKind): ExtractedAddress[] {
  return (Array.isArray(value) ? value.slice(0, 5) : [value])
    .map((a) => readAddress(a, kind))
    .filter((a): a is ExtractedAddress => a !== null);
}

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

/** A plain address, lower-cased, or null. Drops "mailto:" and any ?subject= part. */
export function cleanEmail(raw: string | null): string | null {
  if (!raw) return null;
  let text =
    decodeEntities(raw)
      .trim()
      .replace(/^mailto:/i, "")
      .split("?")[0] ?? "";
  try {
    text = decodeURIComponent(text);
  } catch {
    return null;
  }
  text = text.trim();
  return text.length <= 254 && EMAIL.test(text) ? text.toLowerCase() : null;
}

function capacity(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : null;
}

function webUrl(value: unknown, base: URL): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(decodeEntities(value).trim(), base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function fromJsonLd(
  html: string,
  pageUrl: URL,
): {
  name: string | null;
  addresses: ExtractedAddress[];
  phone: string | null;
  email: string | null;
  maxGuests: number | null;
  types: string[];
  website: string | null;
} {
  const found = {
    name: null as string | null,
    addresses: [] as ExtractedAddress[],
    phone: null as string | null,
    email: null as string | null,
    maxGuests: null as number | null,
    types: [] as string[],
    website: null as string | null,
  };
  const blocks =
    html.match(
      /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ) ?? [];
  for (const block of blocks.slice(0, 10)) {
    const body = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "");
    let parsed: Json;
    try {
      parsed = JSON.parse(body);
    } catch {
      continue;
    }
    for (const obj of walk(parsed)) {
      // An event's own location is where it happens: the best address there is.
      if (EVENT_TYPES.test(String(obj["@type"] ?? "")) && obj.location) {
        for (const loc of Array.isArray(obj.location) ? obj.location.slice(0, 3) : [obj.location]) {
          if (loc && typeof loc === "object")
            found.addresses.push(
              ...readAddresses((loc as Record<string, unknown>).address, "venue"),
            );
        }
      }
      if (!typeMatches(obj["@type"])) continue;
      for (const t of Array.isArray(obj["@type"]) ? obj["@type"] : [obj["@type"]])
        if (typeof t === "string" && found.types.length < 10) found.types.push(t.slice(0, 60));
      found.name ??= str(obj.name);
      found.website ??= webUrl(obj.url, pageUrl);
      found.addresses.push(...readAddresses(obj.address, addressKind(obj["@type"])));
      found.phone ??= str(obj.telephone);
      found.email ??= cleanEmail(str(obj.email));
      found.maxGuests ??= capacity(obj.maximumAttendeeCapacity);
    }
  }
  return found;
}

/** The first usable mailto: link on the page, the usual "general enquiries" address. */
function firstMailto(html: string): string | null {
  const hrefs = html.match(/\bhref\s*=\s*(?:"mailto:[^"]*"|'mailto:[^']*')/gi) ?? [];
  for (const href of hrefs.slice(0, 20)) {
    const email = cleanEmail(href.replace(/^href\s*=\s*["']/i, "").replace(/["']$/, ""));
    if (email) return email;
  }
  return null;
}

/** "Garden House | Weddings in Napa" and similar: keep the part before the separator. */
function cleanTitle(title: string): string {
  const first = title.split(/\s[|–—·-]\s/)[0]?.trim();
  return first && first.length >= 2 ? first : title;
}

/** The same address published twice (say by the venue and its organization) counts once, as the better kind. */
export function dedupeAddresses(list: ExtractedAddress[]): ExtractedAddress[] {
  const rank: Record<AddressKind, number> = { venue: 0, business: 1, organization: 2 };
  const byKey = new Map<string, ExtractedAddress>();
  for (const a of list) {
    const key = a.text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    const seen = byKey.get(key);
    if (!seen || rank[a.kind] < rank[seen.kind]) byKey.set(key, a);
  }
  return [...byKey.values()];
}

export function extractPageDetails(html: string, pageUrl: URL): PageDetails {
  const head = html.slice(0, 600_000);
  const meta = metaContent(head);
  const ld = fromJsonLd(head, pageUrl);
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];

  const nameRaw =
    ld.name ??
    meta.get("og:site_name") ??
    meta.get("og:title") ??
    (titleTag ? cleanTitle(toPlainText(titleTag, 300) ?? "") : null);
  const descRaw =
    meta.get("og:description") ??
    meta.get("description") ??
    meta.get("twitter:description") ??
    null;

  const name = nameRaw ? toPlainText(nameRaw, LIMITS.name) : null;
  return {
    name,
    nameFromStructuredData: name !== null && ld.name !== null,
    addresses: dedupeAddresses(ld.addresses).slice(0, 8),
    phone: ld.phone ? toPlainText(ld.phone, LIMITS.phone) : null,
    email: ld.email ?? firstMailto(head),
    structuredEmail: ld.email,
    maxGuests: ld.maxGuests,
    description: descRaw ? toPlainText(descRaw, LIMITS.description) : null,
    host: pageUrl.hostname.toLowerCase().replace(/^www\./, ""),
    types: ld.types,
    website: ld.website,
  };
}

/** Image URLs named by a JSON-LD business record: a string, an ImageObject or a list of either. */
function jsonLdImages(html: string): string[] {
  const out: string[] = [];
  const blocks =
    html.match(
      /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ) ?? [];
  const take = (value: unknown) => {
    for (const item of (Array.isArray(value) ? value : [value]).slice(0, 5)) {
      if (typeof item === "string") out.push(item);
      else if (item && typeof item === "object") {
        const url =
          (item as Record<string, unknown>).url ?? (item as Record<string, unknown>).contentUrl;
        if (typeof url === "string") out.push(url);
      }
    }
  };
  for (const block of blocks.slice(0, 10)) {
    const body = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "");
    let parsed: Json;
    try {
      parsed = JSON.parse(body);
    } catch {
      continue;
    }
    for (const obj of walk(parsed)) if (typeMatches(obj["@type"])) take(obj.image);
  }
  return out;
}

/** `<link rel="image_src" href="…">`, an older way of naming a page's preview image. */
function linkImageSrc(html: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? []) {
    if (!/\brel\s*=\s*(?:"image_src"|'image_src'|image_src\b)/i.test(tag)) continue;
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = href?.[1] ?? href?.[2];
    if (value) out.push(value);
  }
  return out;
}

const MAX_IMAGE_CANDIDATES = 4;

/**
 * The page's published preview images, best first, resolved against the final page URL:
 * Open Graph, then Twitter, then the JSON-LD business image, then `link rel=image_src`.
 * Only http(s) URLs; duplicates removed; at most four, so a failed first choice can fall
 * back without the lookup turning into a crawl. Nothing is fetched here.
 */
export function extractPageImages(html: string, pageUrl: URL): URL[] {
  const head = html.slice(0, 600_000);
  const meta = metaContent(head);
  const raw = [
    ...[
      "og:image:secure_url",
      "og:image",
      "og:image:url",
      "twitter:image",
      "twitter:image:src",
    ].map((key) => meta.get(key) ?? ""),
    ...jsonLdImages(head),
    ...linkImageSrc(head),
  ];
  const seen = new Set<string>();
  const out: URL[] = [];
  for (const candidate of raw) {
    const value = decodeEntities(candidate).trim();
    if (!value || value.length > 2048) continue;
    let url: URL;
    try {
      url = new URL(value, pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    out.push(url);
    if (out.length === MAX_IMAGE_CANDIDATES) break;
  }
  return out;
}

/** The page's best published preview image, or null. */
export function extractPageImage(html: string, pageUrl: URL): URL | null {
  return extractPageImages(html, pageUrl)[0] ?? null;
}
