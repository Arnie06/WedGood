import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { IMAGE_MIME_TYPES, MAX_IMAGE_BYTES, validateImageBytes } from "@/domain/design/board";
import { extractPageImages } from "@/domain/links/extract";
import { isBlockedHostname } from "@/domain/links/url";
import { isPublicAddress } from "./ip-policy";
import { siteDecision } from "./site-rules";

/**
 * Reads one public web page for the member-initiated link lookup (ADR-029). Every
 * connection is made to an address this module has just validated (the DNS lookup used
 * by the socket is the validating one, so there is no rebinding gap), redirects are
 * re-validated hop by hop, and size and time are capped. Nothing from the page is
 * executed. Callers receive bounded HTML or validated raster image bytes.
 */
export type FetchPolicy = {
  ports: readonly number[];
  maxRedirects: number;
  timeoutMs: number;
  maxBytes: number;
  isAllowedAddress: (address: string) => boolean;
  /** Hostname rules; tests relax this for a local server. */
  isAllowedHost: (hostname: string) => boolean;
};

export const STRICT_POLICY: FetchPolicy = {
  ports: [80, 443],
  maxRedirects: 3,
  timeoutMs: 8_000,
  maxBytes: 512 * 1024,
  isAllowedAddress: isPublicAddress,
  isAllowedHost: (hostname) => !isBlockedHostname(hostname),
};

export type FetchFailure =
  "invalid_url" | "blocked_site" | "unreachable" | "timeout" | "unsupported" | "too_large";

export type FetchResult =
  { ok: true; html: string; finalUrl: URL } | { ok: false; reason: FetchFailure; message?: string };

const USER_AGENT = "WeddingWorkspace-LinkLookup/0.1 (page read requested by a member)";

class Refused extends Error {
  constructor(readonly reason: FetchFailure) {
    super(reason);
  }
}

function validatingLookup(policy: FetchPolicy): net_Lookup {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
      if (error) return callback(error, "", 0);
      const usable = addresses.filter((a) => policy.isAllowedAddress(a.address));
      // One non-public answer is enough to refuse: never "pick the safe one".
      if (usable.length === 0 || usable.length !== addresses.length) {
        return callback(new Refused("unreachable"), "", 0);
      }
      if (options.all) return callback(null, usable as never, 0 as never);
      const first = usable[0]!;
      return callback(null, first.address, first.family);
    });
  };
}
type net_Lookup = NonNullable<http.RequestOptions["lookup"]>;

function decoderFor(encoding: string | undefined) {
  switch ((encoding ?? "").toLowerCase().trim()) {
    case "":
    case "identity":
      return null;
    case "gzip":
    case "x-gzip":
      return createGunzip();
    case "deflate":
      return createInflate();
    case "br":
      return createBrotliDecompress();
    default:
      throw new Refused("unsupported");
  }
}

const HTML_TYPES = ["text/html", "application/xhtml+xml"];
type Body = { bytes: Buffer; mime: string; contentType: string };
type Hop = { location: string } | { body: Body };

function requestOnce(
  url: URL,
  policy: FetchPolicy,
  deadline: number,
  accepted: readonly string[],
): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new Refused("timeout"));
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port === "" ? undefined : Number(url.port),
        path: `${url.pathname}${url.search}`,
        method: "GET",
        agent: false,
        lookup: validatingLookup(policy),
        headers: {
          "user-agent": USER_AGENT,
          accept: accepted.join(", "),
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "en",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.destroy();
          const location = res.headers.location ?? null;
          return location ? resolve({ location }) : reject(new Refused("unreachable"));
        }
        if (status < 200 || status >= 300) {
          res.destroy();
          return reject(new Refused("unreachable"));
        }
        const type = String(res.headers["content-type"] ?? "").toLowerCase();
        const mime = type.split(";", 1)[0]?.trim() ?? "";
        if (!accepted.includes(mime)) {
          res.destroy();
          return reject(new Refused("unsupported"));
        }
        let decoder: ReturnType<typeof decoderFor>;
        try {
          decoder = decoderFor(res.headers["content-encoding"]);
        } catch (e) {
          res.destroy();
          return reject(e);
        }
        const maxBytes = HTML_TYPES.includes(mime) ? policy.maxBytes : MAX_IMAGE_BYTES;
        const chunks: Buffer[] = [];
        let size = 0;
        const stream = decoder ? res.pipe(decoder) : res;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy();
            reject(new Refused("too_large"));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () =>
          resolve({ body: { bytes: Buffer.concat(chunks), mime, contentType: type } }),
        );
        stream.on("error", () => reject(new Refused("unreachable")));
        res.on("error", () => reject(new Refused("unreachable")));
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Refused("timeout"));
    }, remaining);
    req.on("close", () => clearTimeout(timer));
    req.on("error", (error) =>
      reject(error instanceof Refused ? error : new Refused("unreachable")),
    );
    req.end();
  });
}

function checkUrl(url: URL, policy: FetchPolicy): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Refused("invalid_url");
  if (url.username !== "" || url.password !== "") throw new Refused("invalid_url");
  const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
  if (!policy.ports.includes(port)) throw new Refused("invalid_url");
  if (!policy.isAllowedHost(url.hostname)) throw new Refused("invalid_url");
  if (!siteDecision(url.hostname).allowed) throw new Refused("blocked_site");
}

type ReadResult = { ok: true; body: Body; finalUrl: URL } | Extract<FetchResult, { ok: false }>;

async function fetchResource(
  start: URL,
  policy: FetchPolicy,
  deadline: number,
  accepted: readonly string[],
): Promise<ReadResult> {
  let url = start;
  try {
    for (let hop = 0; hop <= policy.maxRedirects; hop++) {
      checkUrl(url, policy);
      const result = await requestOnce(url, policy, deadline, accepted);
      if ("body" in result) return { ok: true, body: result.body, finalUrl: url };
      url = new URL(result.location, url);
    }
    return { ok: false, reason: "unreachable" };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.reason };
    return { ok: false, reason: "unreachable" };
  }
}

function decodeHtml({ bytes, contentType }: Body): string {
  const charset = /charset=([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString("utf-8");
  }
}

export async function fetchWithPolicy(start: URL, policy: FetchPolicy): Promise<FetchResult> {
  const result = await fetchResource(start, policy, Date.now() + policy.timeoutMs, HTML_TYPES);
  if (!result.ok) return result;
  return { ok: true, html: decodeHtml(result.body), finalUrl: result.finalUrl };
}

export function fetchPublicPage(url: URL): Promise<FetchResult> {
  return fetchWithPolicy(url, STRICT_POLICY);
}

/**
 * Reads several pages of one site at once for the website autofill, all finishing by
 * `deadline` (epoch ms). Each page gets the same checks as `fetchPublicPage`; a page that
 * fails or runs out of time is simply left out. Results keep the order of `urls`.
 */
export async function fetchPagesWithPolicy(
  urls: readonly URL[],
  policy: FetchPolicy,
  deadline: number,
): Promise<{ url: URL; html: string; finalUrl: URL }[]> {
  const results = await Promise.all(
    urls.map(async (url) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      const page = await fetchWithPolicy(url, { ...policy, timeoutMs: remaining });
      return page.ok ? { url, html: page.html, finalUrl: page.finalUrl } : null;
    }),
  );
  return results.filter((r): r is NonNullable<typeof r> => r !== null);
}

export function fetchPublicPages(urls: readonly URL[], deadline: number) {
  return fetchPagesWithPolicy(urls, STRICT_POLICY, deadline);
}

/**
 * Content types an image server may label a real JPEG, PNG or WebP with. The bytes decide
 * what is kept (validateImageBytes sniffs them), so a CDN's loose or wrong label is not a
 * reason to miss the photo; anything that does not sniff as an accepted image is refused.
 */
const IMAGE_BODY_TYPES = [
  ...IMAGE_MIME_TYPES,
  "image/jpg",
  "image/pjpeg",
  "application/octet-stream",
  "binary/octet-stream",
];

export type FetchedPhoto = { bytes: Buffer; mime: (typeof IMAGE_MIME_TYPES)[number] };

function checkPhoto(body: Body): FetchedPhoto | null {
  // Sniffed bytes, not the server's label, decide the type (see IMAGE_BODY_TYPES).
  const checked = validateImageBytes(body.bytes, "");
  return checked.ok ? { bytes: body.bytes, mime: checked.mime } : null;
}

/** Tries the page's preview images in order until one is a usable photo, within the deadline. */
async function photoFromHtml(
  html: string,
  pageUrl: URL,
  policy: FetchPolicy,
  deadline: number,
): Promise<FetchedPhoto | null> {
  for (const image of extractPageImages(html, pageUrl)) {
    if (Date.now() >= deadline) return null;
    const result = await fetchResource(image, policy, deadline, IMAGE_BODY_TYPES);
    const photo = result.ok ? checkPhoto(result.body) : null;
    if (photo) return photo;
  }
  return null;
}

export async function fetchPhotoWithPolicy(url: URL, policy: FetchPolicy) {
  const deadline = Date.now() + policy.timeoutMs;
  const result = await fetchResource(url, policy, deadline, [...HTML_TYPES, ...IMAGE_BODY_TYPES]);
  if (!result.ok) return null;
  if (HTML_TYPES.includes(result.body.mime)) {
    return photoFromHtml(decodeHtml(result.body), result.finalUrl, policy, deadline);
  }
  return checkPhoto(result.body);
}

export function fetchPublicPhoto(url: URL) {
  return fetchPhotoWithPolicy(url, STRICT_POLICY);
}

/** Photo for a page the lookup has already read, so the page is not fetched twice. */
export function photoForPageWithPolicy(html: string, pageUrl: URL, policy: FetchPolicy) {
  return photoFromHtml(html, pageUrl, policy, Date.now() + policy.timeoutMs);
}

export function photoForPublicPage(html: string, pageUrl: URL) {
  return photoForPageWithPolicy(html, pageUrl, STRICT_POLICY);
}
