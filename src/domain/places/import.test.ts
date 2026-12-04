import { describe, expect, it } from "vitest";
import type { ExtractedAddress } from "@/domain/links/extract";
import { chooseImportAddress } from "./import";

const venue = (text: string, extra: Partial<ExtractedAddress> = {}): ExtractedAddress => ({
  parts: {},
  text,
  kind: "venue",
  mailing: false,
  ...extra,
});

describe("chooseImportAddress", () => {
  it("fills a clear physical address", () => {
    const r = chooseImportAddress([venue("6526 Yount St, Yountville, CA 94599")]);
    expect(r.status).toBe("clear");
    expect(r.fields).toMatchObject({ locality: "Yountville", subdivisionCode: "US-CA" });
    expect(r.original).toBe("6526 Yount St, Yountville, CA 94599");
    expect(r.options).toEqual([]);
  });

  it("prefers the venue's address over the company's and sets aside a PO box", () => {
    const r = chooseImportAddress([
      venue("500 Market St, San Francisco, CA", { kind: "organization" }),
      venue("PO Box 12, Napa, CA", { kind: "business", mailing: true }),
      venue("1 Vine Rd, Napa, CA 94558"),
    ]);
    expect(r.status).toBe("clear");
    expect(r.fields?.locality).toBe("Napa");
  });

  it("asks when two different addresses rank the same", () => {
    const r = chooseImportAddress([
      venue("1 Vine Rd, Napa, CA 94558"),
      venue("2 Hill St, Sonoma, CA 95476"),
    ]);
    expect(r.status).toBe("ambiguous");
    expect(r.fields).toBeNull();
    expect(r.options.map((o) => o.text)).toEqual([
      "1 Vine Rd, Napa, CA 94558",
      "2 Hill St, Sonoma, CA 95476",
    ]);
  });

  it("asks when the only address is a company or mailing address", () => {
    expect(
      chooseImportAddress([venue("500 Market St, San Francisco, CA", { kind: "organization" })])
        .status,
    ).toBe("ambiguous");
    const mailing = chooseImportAddress([venue("PO Box 12, Napa, CA", { mailing: true })]);
    expect(mailing.status).toBe("ambiguous");
    expect(mailing.note).toMatch(/mailing address/);
  });

  it("fills part of an address and says so", () => {
    const r = chooseImportAddress([venue("Sonoma, California")]);
    expect(r.status).toBe("incomplete");
    expect(r.fields).toMatchObject({ locality: "Sonoma", street: null });
    expect(r.note).toMatch(/only part/);
  });

  it("keeps an address it cannot read as text, for the member to place", () => {
    const r = chooseImportAddress([venue("Down the lane past the old mill")]);
    expect(r).toMatchObject({ status: "not_found", fields: null });
    expect(r.original).toBe("Down the lane past the old mill");
  });

  it("has nothing to say about a page without addresses", () => {
    expect(chooseImportAddress([]).status).toBe("none");
  });
});
