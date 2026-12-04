import { describe, expect, it } from "vitest";
import { applyLookup, type LookupFormValues } from "./apply";
import type { SiteDetails } from "./crawl";

const empty: LookupFormValues = {
  name: "",
  sourceUrl: "",
  sourceCheckedOn: "",
  notes: "",
};
const details: SiteDetails = {
  name: "Garden House",
  nameFromStructuredData: true,
  addresses: [],
  phone: "+1 555 010 0100",
  email: "events@gardenhouse.com",
  structuredEmail: "events@gardenhouse.com",
  maxGuests: 180,
  seatedCapacity: 150,
  ceremonyCapacity: 200,
  priceText: "Saturday packages start at $12,000",
  vendorCategory: null,
  description: "A walled garden.",
  host: "gardenhouse.com",
  types: ["EventVenue"],
  website: "https://gardenhouse.com/",
  pagesRead: 4,
};
const venueForm: LookupFormValues = {
  ...empty,
  contactWebsite: "",
  generalEmail: "",
  maxGuests: "",
  seatedCapacity: "",
  ceremonyCapacity: "",
  pricingDisplay: "",
};

describe("applyLookup", () => {
  it("fills empty fields, names them, and labels notes as coming from the site", () => {
    const r = applyLookup(empty, details, "https://gardenhouse.com/w", "2027-01-05");
    expect(r.values).toEqual({
      name: "Garden House",
      sourceUrl: "https://gardenhouse.com/w",
      sourceCheckedOn: "2027-01-05",
      notes: "From gardenhouse.com: A walled garden.\nPhone on their site: +1 555 010 0100",
    });
    expect(r.filled).toEqual(["Name", "Source page", "Last checked", "Notes"]);
  });

  it("fills capacity, pricing note, website and email when the form has them", () => {
    const r = applyLookup(venueForm, details, "https://gardenhouse.com/w", "2027-01-05");
    expect(r.values).toMatchObject({
      maxGuests: "180",
      seatedCapacity: "150",
      ceremonyCapacity: "200",
      pricingDisplay: "From gardenhouse.com: Saturday packages start at $12,000",
      contactWebsite: "https://gardenhouse.com/",
      generalEmail: "events@gardenhouse.com",
    });
    expect(r.filled).toEqual([
      "Name",
      "Source page",
      "Last checked",
      "Max guests",
      "Seated capacity",
      "Ceremony capacity",
      "Pricing note",
      "Website",
      "General email",
      "Notes",
    ]);
    // A stated price is their words in the note; the amount stays the couple's to enter.
    expect(r.values).not.toHaveProperty("price");
    expect(r.values).not.toHaveProperty("availability");
  });

  it("fills a vendor's kind only when the form asks and the site was clear", () => {
    const vendorForm = { ...empty, category: "" };
    expect(
      applyLookup(
        vendorForm,
        { ...details, vendorCategory: "florist" },
        "https://x.com/",
        "2027-01-05",
      ).values.category,
    ).toBe("florist");
    expect(applyLookup(vendorForm, details, "https://x.com/", "2027-01-05").values.category).toBe(
      "",
    );
  });

  it("keeps a long pricing note within the field's limit", () => {
    const long = { ...details, priceText: "x".repeat(300) };
    const r = applyLookup(venueForm, long, "https://x.com/", "2027-01-05");
    expect(r.values.pricingDisplay?.length).toBe(200);
    expect(r.values.pricingDisplay?.endsWith("…")).toBe(true);
  });

  it("never overwrites what the member already typed", () => {
    const typed = { ...venueForm, name: "My name", notes: "my note", maxGuests: "90" };
    const r = applyLookup(typed, details, "https://gardenhouse.com/w", "2027-01-05");
    expect(r.values.name).toBe("My name");
    expect(r.values.notes).toBe("my note");
    expect(r.values.maxGuests).toBe("90");
    expect(r.filled).not.toContain("Name");
    expect(r.filled).not.toContain("Notes");
    expect(r.filled).not.toContain("Max guests");
  });

  it("fills nothing it was not given", () => {
    const r = applyLookup(
      venueForm,
      {
        ...details,
        name: null,
        phone: null,
        email: null,
        maxGuests: null,
        seatedCapacity: null,
        ceremonyCapacity: null,
        priceText: null,
        website: null,
        description: null,
      },
      "https://x.com/",
      "2027-01-05",
    );
    expect(r.values.name).toBe("");
    expect(r.values.notes).toBe("");
    expect(r.filled).toEqual(["Source page", "Last checked"]);
  });
});
