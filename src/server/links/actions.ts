"use server";

import { z } from "zod";
import {
  extractPageFacts,
  mergeSitePages,
  pickFollowLinks,
  sameSite,
  visibleText,
  type SiteDetails,
  type SitePage,
} from "@/domain/links/crawl";
import { extractPageDetails } from "@/domain/links/extract";
import type { ImportedAddress } from "@/domain/places/import";
import { importAddress } from "@/server/places/import";
import { parseLookupUrl } from "@/domain/links/url";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { fetchPublicPage, fetchPublicPages, photoForPublicPage } from "./fetch-page";
import { lookupLimiter } from "./rate-limit";

/** The website photo, as a data: URL the form can preview and send back with Save. */
export type LookupPhoto = { dataUrl: string; mime: string };

export type LookupResult =
  | {
      status: "ok";
      /** What the pasted page and the few site pages read after it said, merged. */
      details: SiteDetails;
      /** The physical event address to fill, or a choice when the page is not clear (ADR-043). */
      address: ImportedAddress;
      finalUrl: string;
      photo: LookupPhoto | null;
    }
  | { status: "error"; message: string };

const input = z.object({ workspaceId: z.uuid(), url: z.string().max(4000) });

/** The extra pages share this much time after the first page arrives, so a lookup stays quick. */
const EXTRA_PAGES_MS = 6_000;

function sitePage(url: URL, html: string): SitePage {
  const details = extractPageDetails(html, url);
  const text = visibleText(html);
  return {
    url,
    details,
    facts: extractPageFacts(html, text),
    summaryText: [details.name, details.description, text.slice(0, 3000)].filter(Boolean).join(" "),
  };
}

const COULD_NOT_READ =
  "We couldn't read details from that page. You can still save the link and fill in the details yourself.";

/**
 * Member-initiated lookup for one pasted link (ADR-029, amended 2026-12-03). Reads the
 * page, then up to five pages of the same site it links to (home, contact, pricing,
 * capacity, FAQ, about) in parallel within a shared time limit, and merges what they say.
 * Returns text to prefill the form and the validated preview photo (ADR-034); saves nothing. Requires the
 * same capability as adding a venue or vendor. All network failures share one message so this cannot be used to probe the network.
 */
export async function lookupLink(workspaceId: string, url: string): Promise<LookupResult> {
  const parsed = input.safeParse({ workspaceId, url });
  if (!parsed.success) return { status: "error", message: "Reload the page and try again." };

  let access;
  try {
    access = await requireCapability(parsed.data.workspaceId, "vendors.manage");
  } catch (e) {
    if (e instanceof ForbiddenError) {
      return { status: "error", message: "You don't have permission to add to this list." };
    }
    throw e;
  }

  const target = parseLookupUrl(parsed.data.url);
  if (!target.ok) {
    return {
      status: "error",
      message:
        target.reason === "empty" || target.reason === "invalid" || target.reason === "long"
          ? "Paste a full web address, like https://example.com/venue."
          : "That address can't be read. Use the public web page for the venue or vendor.",
    };
  }

  if (!lookupLimiter.take(access.user.id)) {
    return {
      status: "error",
      message: "That's a lot of lookups. Please wait a minute and try again.",
    };
  }

  const page = await fetchPublicPage(target.url);
  if (!page.ok) {
    return {
      status: "error",
      message:
        page.reason === "blocked_site"
          ? "We can't read details from that site. Please enter them by hand."
          : page.reason === "invalid_url"
            ? "That address can't be read. Use the public web page for the venue or vendor."
            : COULD_NOT_READ,
    };
  }
  // One lookup, one rate-limit token: the extra pages and the photo are part of it.
  const photo = photoForPublicPage(page.html, page.finalUrl);
  const extra = await fetchPublicPages(
    pickFollowLinks(page.html, page.finalUrl),
    Date.now() + EXTRA_PAGES_MS,
  );
  const seen = new Set([page.finalUrl.href]);
  const pages = [sitePage(page.finalUrl, page.html)];
  for (const e of extra) {
    // A link that redirects to another site, or back to a page already read, is ignored.
    if (!sameSite(e.finalUrl, page.finalUrl) || seen.has(e.finalUrl.href)) continue;
    seen.add(e.finalUrl.href);
    pages.push(sitePage(e.finalUrl, e.html));
  }
  const details = mergeSitePages(pages);
  const home = extra.find(
    (e) => e.finalUrl.pathname === "/" && e.finalUrl.href !== page.finalUrl.href,
  );
  const [image, address] = await Promise.all([
    photo.then((found) => found ?? (home ? photoForPublicPage(home.html, home.finalUrl) : null)),
    importAddress(details.addresses),
  ]);
  return {
    status: "ok",
    details,
    address,
    finalUrl: page.finalUrl.href,
    photo: image && {
      mime: image.mime,
      dataUrl: `data:${image.mime};base64,${image.bytes.toString("base64")}`,
    },
  };
}
