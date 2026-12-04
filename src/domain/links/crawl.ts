/**
 * The "read a few pages" part of the website autofill (ADR-029 amendment, 2026-12-03).
 * Pure: nothing here fetches. It picks which links on the first page are worth reading
 * (contact, about, pricing, capacity and similar pages on the same site), reads plain facts
 * from page text, and merges what each page said into one proposal for the form.
 *
 * Page content is untrusted data. Facts are only taken when the page states them outright
 * ("seats 120 guests", "packages from $8,500"); nothing is estimated or invented, and the
 * member reviews every filled field before saving.
 */
import { VENDOR_CATEGORIES, type VendorCategory } from "@/domain/candidates/categories";
import {
  cleanEmail,
  dedupeAddresses,
  decodeEntities,
  toPlainText,
  type ExtractedAddress,
  type PageDetails,
} from "./extract";

/** At most this many extra pages are read after the first, so a lookup stays quick. */
export const MAX_EXTRA_PAGES = 5;

/** Hosts compare without a leading "www.". */
function siteHost(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}

export function sameSite(a: URL, b: URL): boolean {
  return siteHost(a.hostname) === siteHost(b.hostname);
}

const SKIP_PATH =
  /\.(?:pdf|jpe?g|png|gif|webp|avif|svg|ico|zip|mp4|mov|mp3|docx?|xlsx?|pptx?|css|js|json|xml|ics|txt)$|\/(?:wp-admin|wp-login|wp-json|login|log-in|signin|sign-in|signup|register|account|my-account|cart|basket|checkout|privacy|terms|cookies?|legal|accessibility|feed|rss|tag|tags|category|categories|author|search|careers|jobs|shop|store|product|products)(?:\/|$)|\/(?:blog|news|journal|press|stories|posts?)\/./i;

/** Groups of words that mark a useful page; a link scores the best weight of each group it hits. */
const LINK_GROUPS: readonly { words: RegExp; weight: number }[] = [
  {
    words: /contact|enquir|inquir|get[-\s]?in[-\s]?touch|reach[-\s]?us|book[-\s]?a[-\s]?tour/,
    weight: 10,
  },
  { words: /pric|rates?\b|packages?|investment|cost|menus?\b|collections?\b/, weight: 9 },
  {
    words:
      /capacit|spaces?\b|venues?\b|rooms?\b|floor[-\s]?plans?|facilit|weddings?\b|events?\b|ceremon|reception|celebrat/,
    weight: 8,
  },
  {
    words: /faq|questions|details|info\b|information|visit|location|directions|find[-\s]?us/,
    weight: 7,
  },
  { words: /about|our[-\s]?story|who[-\s]?we[-\s]?are|team|meet\b/, weight: 6 },
  { words: /services|what[-\s]?we[-\s]?do|offerings|portfolio|gallery|work\b/, weight: 3 },
];

const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/i;

function linkScore(path: string, text: string): number {
  const haystack = `${path.toLowerCase()} ${text.toLowerCase()}`;
  let score = 0;
  for (const group of LINK_GROUPS) if (group.words.test(haystack)) score += group.weight;
  return score;
}

/**
 * The same-site pages worth reading after `pageUrl`, best first: the home page when the
 * member pasted a deeper page, then links whose path or text names contact, pricing,
 * capacity, FAQ or about pages. Files, log-in, legal and individual blog posts are skipped.
 * Query strings and fragments are dropped so one page is not read twice.
 */
export function pickFollowLinks(html: string, pageUrl: URL, max = MAX_EXTRA_PAGES): URL[] {
  const seen = new Set<string>([normalPath(pageUrl)]);
  const scored: { url: URL; score: number; order: number }[] = [];
  const root = new URL("/", pageUrl);
  if (!seen.has(normalPath(root))) {
    // Reading the home page is how a deep link finds the business name, email and photo.
    scored.push({ url: root, score: 1000, order: -1 });
    seen.add(normalPath(root));
  }
  let order = 0;
  for (const match of html.slice(0, 600_000).matchAll(ANCHOR)) {
    if (order > 600) break;
    order++;
    const href = HREF.exec(match[1] ?? "");
    const raw = decodeEntities(href?.[1] ?? href?.[2] ?? href?.[3] ?? "").trim();
    if (!raw || raw.startsWith("#") || /^(?:mailto|tel|javascript|data|sms):/i.test(raw)) continue;
    let url: URL;
    try {
      url = new URL(raw, pageUrl);
    } catch {
      continue;
    }
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !sameSite(url, pageUrl))
      continue;
    if (url.username || url.password || SKIP_PATH.test(url.pathname)) continue;
    url.search = "";
    url.hash = "";
    const key = normalPath(url);
    if (seen.has(key)) continue;
    const text = toPlainText(match[2] ?? "", 120) ?? "";
    const score = linkScore(url.pathname, text);
    if (score === 0) continue;
    seen.add(key);
    // Shallow pages ("/contact") beat deep ones ("/weddings/2019/a-wedding").
    const depth = url.pathname.split("/").filter(Boolean).length;
    scored.push({ url, score: score - Math.max(0, depth - 1) * 3, order });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, max)
    .map((s) => s.url);
}

function normalPath(url: URL): string {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${siteHost(url.hostname)}${path.toLowerCase()}`;
}

/** Marks where one block of a page ends, so facts are not read across two blocks. */
const BLOCK_BREAK = " • ";
const BLOCK_END =
  /<\/(?:p|div|li|ul|ol|h[1-6]|td|th|tr|table|section|article|header|footer|nav|aside|a|button|label|dt|dd|blockquote|figcaption)\s*>|<br\s*\/?>/gi;

/**
 * The words a person sees: scripts, styles and other non-text blocks removed, and each
 * block (paragraph, heading, list item, link) ending in " • ".
 */
export function visibleText(html: string): string {
  const body = html
    .slice(0, 600_000)
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(BLOCK_END, BLOCK_BREAK);
  return toPlainText(body, 200_000) ?? "";
}

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d{2,5})`;
const PEOPLE = String.raw`(?:wedding\s+)?(?:guests|people|persons|attendees|visitors|pax)`;
const MIN_GUESTS = 10;
const MAX_GUESTS = 5000;

function toCount(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/,/g, ""));
  return Number.isInteger(n) && n >= MIN_GUESTS && n <= MAX_GUESTS ? n : null;
}

/** The largest stated figure; `unless` skips a match whose lead-in (same block) names something else. */
function largest(text: string, patterns: RegExp[], unless?: RegExp): number | null {
  let best: number | null = null;
  for (const pattern of patterns) {
    for (const m of text.matchAll(pattern)) {
      if (unless) {
        const before =
          text
            .slice(Math.max(0, m.index - 40), m.index)
            .split("•")
            .pop() ?? "";
        if (unless.test(before + m[0])) continue;
      }
      const n = toCount(m[1]);
      if (n !== null && (best === null || n > best)) best = n;
    }
  }
  return best;
}

const MAX_PATTERNS = [
  new RegExp(
    String.raw`\b(?:up\s+to|accommodat\w*(?:\s+up\s+to)?|hosts?(?:\s+up\s+to)?|capacity\s+(?:of|for)|max(?:imum)?(?:\s+capacity)?\s+(?:of|is)|as\s+many\s+as|welcomes?\s+up\s+to)\s+${NUMBER}\s+${PEOPLE}\b`,
    "gi",
  ),
  new RegExp(String.raw`\b(?:guest\s+)?capacity\s*(?::|is|of)?\s*(?:up\s+to\s+)?${NUMBER}\b`, "gi"),
  new RegExp(String.raw`\b${NUMBER}\s+${PEOPLE}\s+(?:max(?:imum)?|capacity)\b`, "gi"),
];
const SEATED_PATTERNS = [
  new RegExp(
    String.raw`\b(?:seated\s+(?:dinners?|receptions?|meals?|capacity)?\s*(?:for|of|:)?|seats|seating\s+(?:for|capacity\s+(?:of|for)?))\s*(?:up\s+to\s+)?${NUMBER}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`\b${NUMBER}\s+(?:guests?\s+|people\s+)?(?:seated|for\s+a\s+seated)\b`,
    "gi",
  ),
];
const CEREMONY_PATTERNS = [
  new RegExp(
    String.raw`\bceremon(?:y|ies)\b[^.!?•]{0,40}?\b(?:up\s+to|for|of|seats|accommodat\w*)\s+${NUMBER}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`\b${NUMBER}\s+(?:guests?\s+|people\s+)?(?:for\s+(?:a|the|your)\s+)?ceremon`,
    "gi",
  ),
];

const MONEY = String.raw`(?:[$£€]\s?\d[\d,]*(?:\.\d{2})?(?:\s?k\b)?|\d[\d,]*(?:\.\d{2})?\s?(?:USD|CAD|AUD|EUR|GBP|dollars)\b)`;
const PRICE_WORDS =
  /start|from|begin|price|pricing|rates?\b|package|per\s+(?:person|guest|head|hour)|fee|rental|investment|minimum|cost|range/i;
const PRICE_WINDOW = new RegExp(String.raw`[^.!?•|]{0,90}${MONEY}[^.!?•|]{0,70}`, "gi");

const WEDDING_PRICE =
  /wedding|package|venue|rental|site\s+fee|minimum|ceremony|reception|event|collection|starting|per\s+(?:person|guest)/gi;
const OTHER_PRICE =
  /nightly|per\s+(?:night|room|stay)|room\s+rates?|resort\s+fee|parking|gift\s+card|shipping|spa\b|tickets?|admission|membership/gi;

/** A stated price, as the page wrote it, with how much it reads like a wedding price. */
export type PriceSentence = { text: string; score: number };

/**
 * The page's best price sentence: it must have a pricing word, and wedding wording
 * (package, venue, rental, minimum, per guest) counts for it while room rates, resort
 * fees and parking count against it. Only a sentence that reads as a wedding price is
 * offered.
 */
function priceSentence(text: string): PriceSentence | null {
  let best: PriceSentence | null = null;
  for (const m of text.matchAll(PRICE_WINDOW)) {
    // The window may start inside a word; drop that fragment.
    const cut = m.index > 0 && /\w/.test(text[m.index - 1] ?? "") ? m[0].replace(/^\w+/, "") : m[0];
    const candidate = cut.replace(/^[^\w$£€]+/, "").trim();
    if (!PRICE_WORDS.test(candidate)) continue;
    const score =
      (candidate.match(WEDDING_PRICE) ?? []).length -
      2 * (candidate.match(OTHER_PRICE) ?? []).length;
    if (score <= 0 || (best && score <= best.score)) continue;
    const plain = toPlainText(candidate, 150);
    if (plain) best = { text: plain, score };
  }
  return best;
}

const CATEGORY_WORDS: Record<Exclude<VendorCategory, "other">, RegExp> = {
  photographer: /\bphotograph(?:er|ers|y)\b/gi,
  videographer: /\bvideograph(?:er|ers|y)\b|\bwedding\s+films?\b|\bcinematograph/gi,
  caterer: /\bcater(?:er|ers|ing)\b/gi,
  florist: /\bflorists?\b|\bfloral\b|\bflowers\b/gi,
  music: /\b(?:dj|djs|disc\s+jockey|live\s+band|wedding\s+band|musicians?|string\s+quartet)\b/gi,
  planner:
    /\b(?:wedding\s+planners?|planning\s+and\s+design|event\s+planners?|coordinators?|coordination)\b/gi,
  bakery: /\b(?:cakes?|bakery|bakers?|patisserie|desserts?)\b/gi,
  attire:
    /\b(?:bridal\s+(?:gowns?|boutique|shop)|wedding\s+dress(?:es)?|gowns?|tuxedos?|suits?\s+hire|menswear)\b/gi,
  beauty:
    /\b(?:hair\s+(?:and|&)\s+makeup|makeup\s+artists?|bridal\s+(?:hair|beauty|makeup)|hairstylists?)\b/gi,
  rentals: /\b(?:rentals?|tent\s+hire|furniture\s+hire|linens?)\b/gi,
  officiant: /\b(?:officiants?|celebrants?|ministers?)\b/gi,
  transportation:
    /\b(?:limo(?:usine)?s?|shuttles?|chauffeurs?|transportation|party\s+bus|vintage\s+cars?)\b/gi,
  stationery:
    /\b(?:stationery|invitations?\s+(?:suites?|design)|calligraph(?:y|er)|letterpress)\b/gi,
};

const CATEGORY_TYPES: [RegExp, VendorCategory][] = [
  [/Photograph/i, "photographer"],
  [/Florist/i, "florist"],
  [/Bakery/i, "bakery"],
  [/Caterer|FoodService|FoodEstablishment/i, "caterer"],
  [/MusicGroup|DJ/i, "music"],
  [/BeautySalon|HairSalon|HealthAndBeautyBusiness/i, "beauty"],
  [/ClothingStore/i, "attire"],
  [/TaxiService|LimousineService|AutoRental/i, "transportation"],
];

/**
 * What kind of vendor the site describes, only when one kind clearly leads: a schema.org
 * type, or the kind named most in the title, description and opening text.
 */
export function guessVendorCategory(
  text: string,
  types: readonly string[] = [],
): VendorCategory | null {
  for (const type of types) for (const [re, cat] of CATEGORY_TYPES) if (re.test(type)) return cat;
  const counts = (Object.entries(CATEGORY_WORDS) as [VendorCategory, RegExp][])
    .map(([cat, re]) => ({ cat, n: (text.match(re) ?? []).length }))
    .sort((a, b) => b.n - a.n);
  const [first, second] = counts;
  if (!first || first.n < 2) return null;
  if (second && second.n * 2 > first.n) return null;
  return VENDOR_CATEGORIES.some((c) => c.value === first.cat) ? first.cat : null;
}

/** An email the page shows, with the words around it (link text and the text before it). */
export type EmailCandidate = { email: string; context: string };

/** Inboxes for another part of a business: never a venue's or vendor's wedding contact. */
const OTHER_DEPARTMENT =
  /tennis|golf|pickleball|spa\b|salon|fitness|gym|pool|careers?|jobs?|hiring|recruit|\bhr\b|human\s*resources|press|media|\bpr\b|marketing|billing|accounts?|payable|invoice|finance|privacy|legal|webmaster|web\s*master|support|help\s*desk|noreply|no-reply|donotreply|gift|membership|members|reservations?|rooms?\b|front\s*desk|frontdesk|concierge|valet|security|abuse|unsubscribe|newsletter|feedback|accessibility|\bada\b|lost\s*and\s*found|dining|restaurant|bar\b|tickets?|admissions?|volunteer|donat|sponsor|vendors?@|partners?hip|affiliate/i;
/** Department names that, just before an address, say whose inbox it is. */
const OTHER_DEPARTMENT_NEARBY =
  /tennis|golf|pickleball|\bspa\b|salon|fitness|careers|jobs|employment|press|media\s+inquir|room\s+reservations|hotel\s+reservations|reservations|front\s+desk|concierge|dining|restaurant|membership|gift\s+cards?|billing|accounts\s+payable/i;
const WEDDING_WORDS =
  /wedd|bride|bridal|marr|elope|celebrat|events?|banquet|cater|private\s*(?:dining|events?)|groups?|sales|venue|ceremon|reception/i;
const GENERAL_LOCAL =
  /^(?:info|hello|hi|hey|contact|contactus|inquir\w*|enquir\w*|office|admin|mail|bookings?|book|team|studio|general|connect|letstalk|talk)$/i;
/** Addresses of website builders and services, not the business. */
const SERVICE_DOMAINS =
  /(?:^|\.)(?:sentry\w*\.\w+|wixpress\.com|wix\.com|squarespace\.com|godaddy\.com|mailchimp\.com|example\.(?:com|org|net)|domain\.com|email\.com|yoursite\.com|cloudflare\.com|shopify\.com|hubspot\.com)$/i;

const MAILTO =
  /<a\b([^>]*\bhref\s*=\s*(?:"mailto:([^"]*)"|'mailto:([^']*)')[^>]*)>([\s\S]*?)<\/a>/gi;
const TEXT_EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

/** Every email the page shows as a link or in its text, with nearby words, in page order. */
export function extractEmails(html: string, text: string): EmailCandidate[] {
  const out: EmailCandidate[] = [];
  const page = html.slice(0, 600_000);
  for (const m of page.matchAll(MAILTO)) {
    if (out.length >= 40) break;
    const email = cleanEmail(m[2] ?? m[3] ?? null);
    if (!email) continue;
    const before = visibleText(page.slice(Math.max(0, m.index - 400), m.index));
    const label = toPlainText(m[4] ?? "", 120) ?? "";
    out.push({ email, context: `${before.slice(-100)} ${label}` });
  }
  for (const m of text.matchAll(TEXT_EMAIL)) {
    if (out.length >= 60) break;
    const email = cleanEmail(m[0]);
    if (!email) continue;
    // The words just before it, within the same block.
    const before =
      text
        .slice(Math.max(0, m.index - 100), m.index)
        .split("•")
        .pop() ?? "";
    out.push({ email, context: before });
  }
  return out;
}

/**
 * How well an email fits as a venue's or vendor's wedding contact, or null when it belongs
 * to another department (tennis, spa, careers, press, room reservations…) or to a website
 * service. Wedding and event inboxes rank first, then general ones (info@, hello@), then
 * any other address; an address on the business's own domain ranks above another domain.
 */
export function emailFit(candidate: EmailCandidate, siteHost: string): number | null {
  const [local = "", domain = ""] = candidate.email.split("@");
  if (SERVICE_DOMAINS.test(domain)) return null;
  const nearby = candidate.context.slice(-80);
  if (OTHER_DEPARTMENT.test(local) || OTHER_DEPARTMENT.test(`${local}@`)) return null;
  const weddingNearby = WEDDING_WORDS.test(nearby);
  // "Tennis: tennis-desk@…" or "Spa reservations" just before a generic address.
  if (!weddingNearby && OTHER_DEPARTMENT_NEARBY.test(nearby.slice(-40))) return null;
  let score = WEDDING_WORDS.test(local) ? 6 : GENERAL_LOCAL.test(local) ? 3 : 1;
  if (weddingNearby) score += 3;
  const site = siteHost.replace(/^www\./, "");
  if (domain === site || domain.endsWith(`.${site}`) || site.endsWith(`.${domain}`)) score += 1;
  return score;
}

/** The best-fitting email across what the pages showed (earlier pages win a tie), or null. */
export function chooseEmail(
  candidates: readonly EmailCandidate[],
  siteHost: string,
): string | null {
  let best: { email: string; score: number } | null = null;
  for (const c of candidates) {
    const score = emailFit(c, siteHost);
    if (score !== null && (!best || score > best.score)) best = { email: c.email, score };
  }
  return best?.email ?? null;
}

export type PageFacts = {
  maxGuests: number | null;
  seatedCapacity: number | null;
  ceremonyCapacity: number | null;
  /** A price sentence from the page, for the Pricing note; never a number in Price. */
  priceText: PriceSentence | null;
  /** A tel: link, when the page has no structured phone. */
  phone: string | null;
  /** Every email the page shows, for `chooseEmail`. */
  emails: EmailCandidate[];
};

const TEL = /\bhref\s*=\s*(?:"tel:([^"]{4,40})"|'tel:([^']{4,40})')/i;

/** Plain facts the page states in its text. */
export function extractPageFacts(html: string, text = visibleText(html)): PageFacts {
  const tel = TEL.exec(html.slice(0, 600_000));
  const phoneRaw = tel?.[1] ?? tel?.[2] ?? null;
  let phone: string | null = null;
  if (phoneRaw) {
    try {
      phone = toPlainText(decodeURIComponent(decodeEntities(phoneRaw)), 40);
    } catch {
      phone = null;
    }
    if (phone && !/^[+()\d\s.-]{6,}$/.test(phone)) phone = null;
  }
  return {
    maxGuests: largest(text, MAX_PATTERNS),
    seatedCapacity: largest(text, SEATED_PATTERNS, /ceremon/i),
    ceremonyCapacity: largest(text, CEREMONY_PATTERNS),
    priceText: priceSentence(text),
    emails: extractEmails(html, text),
    phone,
  };
}

export type SitePage = {
  url: URL;
  details: PageDetails;
  facts: PageFacts;
  /** Title, description and opening text, for guessing a vendor's kind. */
  summaryText: string;
};

/** Everything a lookup found across the pages it read, for `applyLookup`. */
export type SiteDetails = PageDetails & {
  seatedCapacity: number | null;
  ceremonyCapacity: number | null;
  priceText: string | null;
  vendorCategory: VendorCategory | null;
  /** Their own website (the business's published URL, else the site's home page). */
  website: string | null;
  /** How many pages were read, the first included. */
  pagesRead: number;
};

function first<T>(pages: readonly SitePage[], pick: (p: SitePage) => T | null): T | null {
  for (const p of pages) {
    const v = pick(p);
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

/**
 * Merges the pages a lookup read; `pages[0]` is the one the member pasted, then the home
 * page, then the others best first. Structured data (JSON-LD) wins over page text, and the
 * pasted page wins over the others for anything it states itself.
 */
export function mergeSitePages(pages: readonly SitePage[]): SiteDetails {
  const start = pages[0];
  if (!start) throw new Error("mergeSitePages needs the page the member pasted");
  const addresses: ExtractedAddress[] = pages.flatMap((p) => p.details.addresses);
  const structuredName = first(pages, (p) =>
    p.details.nameFromStructuredData ? p.details.name : null,
  );
  const website = first(pages, (p) => p.details.website) ?? `${new URL("/", start.url).href}`;
  const types = pages.flatMap((p) => p.details.types);
  return {
    name: structuredName ?? start.details.name ?? first(pages, (p) => p.details.name),
    nameFromStructuredData: structuredName !== null,
    addresses: dedupeAddresses(addresses).slice(0, 8),
    phone: first(pages, (p) => p.details.phone) ?? first(pages, (p) => p.facts.phone),
    // Structured emails count as a general inbox; every email is checked for fit.
    email: chooseEmail(
      [
        ...pages.flatMap((p) =>
          p.details.structuredEmail ? [{ email: p.details.structuredEmail, context: "" }] : [],
        ),
        ...pages.flatMap((p) => p.facts.emails),
      ],
      start.details.host,
    ),
    structuredEmail: first(pages, (p) => p.details.structuredEmail),
    maxGuests: first(pages, (p) => p.details.maxGuests) ?? first(pages, (p) => p.facts.maxGuests),
    seatedCapacity: first(pages, (p) => p.facts.seatedCapacity),
    ceremonyCapacity: first(pages, (p) => p.facts.ceremonyCapacity),
    // The best-reading price sentence on any page; the earlier page wins a tie.
    priceText:
      pages
        .map((p) => p.facts.priceText)
        .reduce<PriceSentence | null>((a, b) => (b && (!a || b.score > a.score) ? b : a), null)
        ?.text ?? null,
    description: start.details.description ?? first(pages, (p) => p.details.description),
    host: start.details.host,
    types,
    website,
    vendorCategory: guessVendorCategory(
      pages
        .slice(0, 2)
        .map((p) => p.summaryText)
        .join(" "),
      types,
    ),
    pagesRead: pages.length,
  };
}
