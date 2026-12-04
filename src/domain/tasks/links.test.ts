import { describe, expect, it } from "vitest";
import {
  checklistPathFor,
  linkFromColumns,
  linkFromPath,
  linkPath,
  linkValue,
  parseLinkValue,
} from "./links";

const ID = "3f2c1b6e-8a4d-4c1e-9b7a-0d5e6f7a8b9c";
const W = "11111111-2222-4333-8444-555555555555";

describe("parseLinkValue", () => {
  it("treats blank as not linked", () => {
    expect(parseLinkValue("")).toEqual({ ok: true, link: null });
    expect(parseLinkValue("  ")).toEqual({ ok: true, link: null });
    expect(parseLinkValue(undefined)).toEqual({ ok: true, link: null });
  });

  it("round-trips every kind and lowercases ids", () => {
    for (const kind of ["candidate", "event", "hotel"] as const) {
      const parsed = parseLinkValue(`${kind}:${ID.toUpperCase()}`);
      expect(parsed).toEqual({ ok: true, link: { kind, id: ID } });
      if (parsed.ok && parsed.link) expect(linkValue(parsed.link)).toBe(`${kind}:${ID}`);
    }
  });

  it("rejects unknown kinds, bad ids and missing separators", () => {
    expect(parseLinkValue(`guest:${ID}`).ok).toBe(false);
    expect(parseLinkValue("candidate:not-an-id").ok).toBe(false);
    expect(parseLinkValue(ID).ok).toBe(false);
    expect(parseLinkValue(`candidate:${ID}:x`).ok).toBe(false);
  });
});

describe("linkFromColumns", () => {
  it("reads whichever column is set", () => {
    expect(linkFromColumns({ candidate_id: null, event_id: null, hotel_id: null })).toBeNull();
    expect(linkFromColumns({ candidate_id: ID, event_id: null, hotel_id: null })).toEqual({
      kind: "candidate",
      id: ID,
    });
    expect(linkFromColumns({ candidate_id: null, event_id: null, hotel_id: ID })?.kind).toBe(
      "hotel",
    );
  });
});

describe("paths", () => {
  it("points each kind at its page inside the workspace", () => {
    expect(linkPath(W, { kind: "candidate", id: ID })).toBe(`/app/${W}/discover/${ID}`);
    expect(linkPath(W, { kind: "event", id: ID })).toBe(`/app/${W}/plan/events/${ID}`);
    expect(linkPath(W, { kind: "hotel", id: ID })).toBe(`/app/${W}/plan/lodging`);
    expect(checklistPathFor(W, { kind: "event", id: ID })).toBe(
      `/app/${W}/plan?about=event%3A${ID}`,
    );
  });

  it("recognizes the record a page is about", () => {
    expect(linkFromPath(`/app/${W}/discover/${ID}`)).toEqual({ kind: "candidate", id: ID });
    expect(linkFromPath(`/app/${W}/discover/${ID}/quotes/new`)?.kind).toBe("candidate");
    expect(linkFromPath(`/app/${W}/plan/events/${ID}/seating`)).toEqual({ kind: "event", id: ID });
    expect(linkFromPath(`/app/${W}/plan/day-of/${ID}/check-in`)?.kind).toBe("event");
    expect(linkFromPath(`/app/${W}/discover/venues`)).toBeNull();
    expect(linkFromPath(`/app/${W}/discover/compare/${ID}`)).toBeNull();
    expect(linkFromPath(`/app/${W}/plan`)).toBeNull();
  });
});
