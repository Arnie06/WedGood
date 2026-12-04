import { describe, expect, it } from "vitest";
import {
  chooseEmail,
  extractEmails,
  extractPageFacts,
  guessVendorCategory,
  mergeSitePages,
  pickFollowLinks,
  visibleText,
  type SitePage,
} from "./crawl";
import { extractPageDetails } from "./extract";

const base = new URL("https://www.gardenhouse.com/weddings/barn");

function page(url: string, html: string): SitePage {
  const u = new URL(url);
  const text = visibleText(html);
  const details = extractPageDetails(html, u);
  return {
    url: u,
    details,
    facts: extractPageFacts(html, text),
    summaryText: [details.name, details.description, text].filter(Boolean).join(" "),
  };
}

describe("pickFollowLinks", () => {
  const html = `
    <a href="/">Home</a>
    <a href="/contact-us">Contact</a>
    <a href="https://gardenhouse.com/pricing?ref=nav#top">Pricing</a>
    <a href="/faq">FAQ</a>
    <a href="/about">Our story</a>
    <a href="/weddings/barn">This page</a>
    <a href="/blog/2019/a-lovely-wedding">A lovely wedding</a>
    <a href="/privacy">Privacy</a>
    <a href="/brochure.pdf">Pricing brochure</a>
    <a href="https://instagram.com/gardenhouse">Instagram</a>
    <a href="mailto:hi@gardenhouse.com">Email</a>
    <a href="javascript:void(0)">Menu</a>
    <a href="/spaces">The barn and lawn</a>
    <a href="/shop/gift-card">Gift cards</a>
  `;

  it("reads the home page first, then useful same-site pages, best first", () => {
    const urls = pickFollowLinks(html, base).map((u) => u.href);
    expect(urls[0]).toBe("https://www.gardenhouse.com/");
    expect(urls).toContain("https://www.gardenhouse.com/contact-us");
    expect(urls).toContain("https://gardenhouse.com/pricing");
    expect(urls.length).toBe(5);
  });

  it("skips other sites, files, legal pages, blog posts, shops and the page itself", () => {
    const urls = pickFollowLinks(html, base, 20).map((u) => u.pathname);
    expect(urls).not.toContain("/weddings/barn");
    expect(urls).not.toContain("/privacy");
    expect(urls).not.toContain("/brochure.pdf");
    expect(urls).not.toContain("/blog/2019/a-lovely-wedding");
    expect(urls).not.toContain("/shop/gift-card");
    expect(urls.some((p) => p.includes("instagram"))).toBe(false);
  });

  it("does not add the home page when the member pasted it", () => {
    const urls = pickFollowLinks(html, new URL("https://www.gardenhouse.com/"), 20);
    expect(urls.filter((u) => u.pathname === "/")).toHaveLength(0);
  });

  it("reads nothing more from a page with no useful links", () => {
    expect(pickFollowLinks("<a href='/x'>x</a>", new URL("https://a.com/"))).toEqual([]);
  });
});

describe("extractPageFacts", () => {
  it("reads capacity only from stated figures about guests", () => {
    const facts = extractPageFacts(
      `<p>Our barn accommodates up to 220 guests, with seated dinners for 160.</p>
       <p>The lawn ceremony site seats 250.</p><p>Founded in 1998. Parking for 80 cars.</p>`,
    );
    expect(facts.maxGuests).toBe(220);
    expect(facts.seatedCapacity).toBe(160);
    expect(facts.ceremonyCapacity).toBe(250);
  });

  it("does not read years, phone numbers or small counts as capacity", () => {
    const facts = extractPageFacts(
      `<p>Since 1998. Call 555 0100. Two seats left on the shuttle. Car seats 4.</p>`,
    );
    expect(facts).toMatchObject({ maxGuests: null, seatedCapacity: null, ceremonyCapacity: null });
  });

  it("keeps a stated price as the page's words, and ignores prices without a pricing word", () => {
    expect(
      extractPageFacts(`<p>Welcome. Saturday packages start at $12,500 plus tax. Book now.</p>`)
        .priceText?.text,
    ).toBe("Saturday packages start at $12,500 plus tax");
    expect(extractPageFacts(`<p>We raised $40,000 for charity.</p>`).priceText).toBeNull();
    // A fee with no wedding wording is not offered, and a cut-off first word is dropped.
    expect(extractPageFacts(`<p>A property services fee of $3 applies.</p>`).priceText).toBeNull();
    const long = extractPageFacts(`<p>${"lorem ".repeat(30)}wedding packages from $9,000</p>`)
      .priceText?.text;
    expect(long).toMatch(/^(lorem )+wedding packages from \$9,000$/);
  });

  it("prefers a wedding price over room rates and resort fees", () => {
    const facts = extractPageFacts(
      `<p>Nightly rates include a $65 resort fee plus tax.</p>
       <p>Wedding packages start at $195 per guest.</p>`,
    );
    expect(facts.priceText?.text).toBe("Wedding packages start at $195 per guest");
    expect(
      extractPageFacts(`<p>Room rates from $400 per night, plus a $65 resort fee.</p>`).priceText,
    ).toBeNull();
  });

  it("ignores scripts and styles, and reads a tel: link", () => {
    const facts = extractPageFacts(
      `<script>var x = "up to 900 guests";</script><a href="tel:+1-555-010-0100">Call</a>`,
    );
    expect(facts.maxGuests).toBeNull();
    expect(facts.phone).toBe("+1-555-010-0100");
  });
});

describe("chooseEmail", () => {
  const pick = (html: string, host = "missionranch.example") =>
    chooseEmail(extractEmails(html, visibleText(html)), host);

  it("never offers another department's inbox", () => {
    expect(
      pick(`<p>Tennis: <a href="mailto:tennis@missionranch.example">Email the pro shop</a></p>
            <p>Spa: <a href="mailto:relax@missionranch.example">Book a treatment</a></p>
            <p>Join us: careers@missionranch.example</p>`),
    ).toBeNull();
  });

  it("prefers a wedding or events inbox, then a general one", () => {
    const html = `<a href="mailto:tennis@missionranch.example">Tennis</a>
      <a href="mailto:info@missionranch.example">Contact us</a>
      <p>Weddings and events: <a href="mailto:jane@missionranch.example">Jane</a></p>
      <a href="mailto:events@missionranch.example">Events</a>`;
    expect(pick(html)).toBe("events@missionranch.example");
    expect(
      pick(`<a href="mailto:tennis@missionranch.example">x</a> hello@missionranch.example`),
    ).toBe("hello@missionranch.example");
  });

  it("counts a wedding label next to a personal address", () => {
    expect(
      pick(`<a href="mailto:info@missionranch.example">Info</a>
            <p>For weddings, contact <a href="mailto:jane@missionranch.example">Jane</a></p>`),
    ).toBe("jane@missionranch.example");
  });

  it("ignores website-builder addresses and prefers the business's own domain", () => {
    expect(pick(`<p>Errors: abc@sentry-next.wixpress.com</p>`)).toBeNull();
    expect(pick(`info@designstudio.example hello@missionranch.example`)).toBe(
      "hello@missionranch.example",
    );
  });
});

describe("guessVendorCategory", () => {
  it("names the kind only when one clearly leads", () => {
    expect(
      guessVendorCategory(
        "Lantern Photography. Wedding photographer in Napa. Photography packages.",
      ),
    ).toBe("photographer");
    expect(guessVendorCategory("Flowers and cakes. Florist. Bakery.")).toBeNull();
    expect(guessVendorCategory("Welcome to our site")).toBeNull();
  });

  it("trusts a schema.org type", () => {
    expect(guessVendorCategory("", ["Florist"])).toBe("florist");
  });
});

describe("mergeSitePages", () => {
  it("prefers structured data from any page and the pasted page for the rest", () => {
    const start = page(
      base.href,
      `<title>The Barn | Garden House</title><meta name="description" content="Our barn.">
       <p>The barn hosts up to 180 guests.</p>`,
    );
    const home = page(
      "https://www.gardenhouse.com/",
      `<script type="application/ld+json">{"@type":"EventVenue","name":"Garden House","email":"events@gardenhouse.com","url":"https://gardenhouse.com/","address":"1 Vine Rd, Napa, CA"}</script>`,
    );
    const contact = page(
      "https://www.gardenhouse.com/contact",
      `<a href="mailto:hello@gardenhouse.com">Email</a><p>Packages from $9,000 per event.</p>`,
    );
    const d = mergeSitePages([start, home, contact]);
    expect(d.name).toBe("Garden House");
    expect(d.email).toBe("events@gardenhouse.com");
    expect(d.website).toBe("https://gardenhouse.com/");
    expect(d.maxGuests).toBe(180);
    expect(d.description).toBe("Our barn.");
    expect(d.priceText).toBe("Packages from $9,000 per event");
    expect(d.addresses.map((a) => a.text)).toEqual(["1 Vine Rd, Napa, CA"]);
    expect(d.pagesRead).toBe(3);
    expect(d.host).toBe("gardenhouse.com");
  });

  it("falls back to the site's home page for the website and the page title for the name", () => {
    const d = mergeSitePages([page(base.href, "<title>Barn Weddings</title>")]);
    expect(d.name).toBe("Barn Weddings");
    expect(d.website).toBe("https://www.gardenhouse.com/");
    expect(d.email).toBeNull();
  });
});
