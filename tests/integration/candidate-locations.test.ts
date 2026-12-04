import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createUser, createWedding, withSuperuser, type TestUser } from "./helpers";

let owner: TestUser;

type Place = {
  version: number;
  location: string | null;
  country_code: string | null;
  subdivision_code: string | null;
  locality_name: string | null;
  locality_place_id: string | null;
  address_review_reason: string | null;
  region_id: string | null;
};

async function place(id: string): Promise<Place> {
  return withSuperuser(async (db) => {
    const r = await db.query<Place>(
      `select version, location, country_code, subdivision_code, locality_name, locality_place_id,
              address_review_reason, region_id
         from public.candidates where id = $1`,
      [id],
    );
    return r.rows[0] as Place;
  });
}

async function create(wedding: string, kind: "venue" | "vendor", extra: Record<string, unknown>) {
  const { data, error } = await owner.client.rpc("create_candidate_with_profile", {
    p_wedding: wedding,
    p_kind: kind,
    p_category: kind === "venue" ? "venue" : "florist",
    p_name: "Test place",
    ...extra,
  });
  expect(error).toBeNull();
  return data as string;
}

beforeAll(async () => {
  owner = await createUser("place-owner");
});

describe("app_private.place_from_legacy (the migration backfill rule)", () => {
  async function legacy(
    location: string | null,
    state: string | null = null,
    source: string | null = null,
  ) {
    return withSuperuser(async (db) => {
      const r = await db.query("select * from app_private.place_from_legacy($1, $2, null, $3)", [
        location,
        state,
        source,
      ]);
      return r.rows[0];
    });
  }

  it("backfills clear matches only", async () => {
    expect(await legacy("1 Vine Rd, Napa, CA 94558")).toMatchObject({
      country_code: "US",
      subdivision_code: "US-CA",
      locality_name: "Napa",
      street_address: "1 Vine Rd",
      postal_code: "94558",
      address_source: "location_text",
      address_review_reason: null,
    });
    expect(await legacy("Sonoma, California")).toMatchObject({
      locality_name: "Sonoma",
      address_review_reason: null,
    });
  });

  it("flags what it cannot place, and a hand-picked state the text disagrees with", async () => {
    expect(await legacy("Napa")).toMatchObject({
      country_code: null,
      address_review_reason: "not_found",
    });
    expect(await legacy("Truckee, ca")).toMatchObject({ address_review_reason: "not_found" });
    expect(await legacy("Austin, TX", "CA", "manual")).toMatchObject({
      subdivision_code: "US-CA",
      locality_name: null,
      address_source: "manual",
      address_review_reason: "conflict",
    });
    expect(await legacy(null, "WA", "manual")).toMatchObject({
      subdivision_code: "US-WA",
      address_review_reason: "incomplete",
    });
    expect(await legacy(null)).toMatchObject({ country_code: null, address_review_reason: null });
  });
});

describe("location on create and save", () => {
  it("saves a venue with no region, and finds it by its fields", async () => {
    const w = await createWedding(owner);
    const id = await create(w, "venue", {
      p_location: "Fresno, CA, United States",
      p_country_code: "US",
      p_subdivision_code: "US-CA",
      p_locality_name: "Fresno",
      p_address_source: "manual",
    });
    expect(await place(id)).toMatchObject({
      locality_name: "Fresno",
      region_id: null,
    });
  });

  it("saves vendors' locations too, in a country with a different structure", async () => {
    const w = await createWedding(owner);
    const id = await create(w, "vendor", {
      p_country_code: "JP",
      p_subdivision_code: "JP-26",
      p_locality_name: "Arashiyama",
      p_address_source: "manual",
    });
    expect(await place(id)).toMatchObject({
      country_code: "JP",
      subdivision_code: "JP-26",
      region_id: null,
    });
    const noSub = await create(w, "vendor", {
      p_country_code: "MC",
      p_locality_name: "Monte Carlo",
    });
    expect((await place(noSub)).subdivision_code).toBeNull();
  });

  it("refuses a subdivision outside the country and a region that doesn't exist", async () => {
    const w = await createWedding(owner);
    const id = await create(w, "venue", {});
    const base = { p_wedding: w, p_candidate: id, p_expected_version: 1 };
    const wrongCountry = await owner.client.rpc("update_candidate_profile", {
      ...base,
      p_country_code: "US",
      p_subdivision_code: "IT-52",
    });
    expect(wrongCountry.error?.code).toBe("23514");
    const unknown = await owner.client.rpc("update_candidate_profile", {
      ...base,
      p_region_id: randomUUID(),
    });
    expect(unknown.error?.code).toBe("23503");
    expect((await place(id)).version).toBe(1);
  });

  it("audits that the address changed, never the address itself", async () => {
    const w = await createWedding(owner);
    const id = await create(w, "venue", {});
    const { error } = await owner.client.rpc("update_candidate_profile", {
      p_wedding: w,
      p_candidate: id,
      p_expected_version: 1,
      p_country_code: "US",
      p_subdivision_code: "US-CA",
      p_locality_name: "Yountville",
      p_street_address: "6526 Yount St",
      p_address_source: "manual",
    });
    expect(error).toBeNull();
    const rows = await withSuperuser(
      async (db) =>
        (
          await db.query<{ safe_changes: unknown }>(
            "select safe_changes from public.audit_events where wedding_id=$1 and action='candidate.profile_updated'",
            [w],
          )
        ).rows,
    );
    const text = JSON.stringify(rows.map((r) => r.safe_changes));
    expect(text).toContain("address");
    expect(text).not.toContain("Yount");
  });
});
