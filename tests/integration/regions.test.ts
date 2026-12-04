import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createUser, createWedding, withSuperuser, type TestUser } from "./helpers";

let owner: TestUser;
let other: TestUser;

async function addMember(wedding: string, role: "viewer" | "partner", label: string) {
  const user = await createUser(label);
  await withSuperuser((db) =>
    db.query("insert into public.memberships (wedding_id, user_id, role) values ($1,$2,$3)", [
      wedding,
      user.id,
      role,
    ]),
  );
  return user;
}

const create = (
  user: TestUser,
  wedding: string,
  name = "Wine country",
  id: string = randomUUID(),
) => user.client.rpc("create_region", { p_wedding: wedding, p_id: id, p_name: name });

async function venue(user: TestUser, wedding: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await user.client.rpc("create_candidate_with_profile", {
    p_wedding: wedding,
    p_kind: "venue",
    p_category: "venue",
    p_name: "Hall",
    ...extra,
  });
  expect(error).toBeNull();
  return data as string;
}

const regionOf = (id: string) =>
  withSuperuser(
    async (db) =>
      (await db.query("select version, region_id from public.candidates where id=$1", [id]))
        .rows[0],
  );

beforeAll(async () => {
  owner = await createUser("region-owner");
  other = await createUser("region-other");
});

describe("regions", () => {
  it("are created once per id, renamed with a version check, and unique by name", async () => {
    const w = await createWedding(owner);
    const id = randomUUID();
    expect((await create(owner, w, "  Wine   country ", id)).data).toBe(id);
    // A retried create returns the same region.
    expect((await create(owner, w, "Wine country", id)).data).toBe(id);
    expect((await create(owner, w, "WINE COUNTRY")).error?.code).toBe("23505");
    expect((await create(owner, w, "   ")).error?.code).toBe("22023");

    const renamed = await owner.client.rpc("rename_region", {
      p_wedding: w,
      p_id: id,
      p_expected_version: 1,
      p_name: "Vineyards",
    });
    expect(renamed.data).toBe(2);
    const stale = await owner.client.rpc("rename_region", {
      p_wedding: w,
      p_id: id,
      p_expected_version: 1,
      p_name: "Other",
    });
    expect(stale.error?.code).toBe("55000");
    const rows = await owner.client.from("regions").select("name").eq("wedding_id", w);
    expect(rows.data).toEqual([{ name: "Vineyards" }]);
  });

  it("are chosen by hand on a venue, and never filled in automatically", async () => {
    const w = await createWedding(owner);
    const id = (await create(owner, w)).data as string;
    const chosen = await venue(owner, w, { p_region_id: id, p_locality_name: "Yountville" });
    expect(await regionOf(chosen)).toMatchObject({ region_id: id });
    const none = await venue(owner, w, {
      p_country_code: "US",
      p_subdivision_code: "US-CA",
      p_locality_name: "Yountville",
    });
    expect(await regionOf(none)).toMatchObject({ region_id: null });
  });

  it("stay inside their wedding: unseen, unusable and unchangeable from another", async () => {
    const w = await createWedding(owner);
    const id = (await create(owner, w)).data as string;
    const theirs = await createWedding(other);

    expect((await other.client.from("regions").select("id").eq("id", id)).data).toEqual([]);
    const { data: theirVenue } = await other.client.rpc("create_candidate", {
      p_wedding: theirs,
      p_kind: "venue",
      p_category: "venue",
      p_name: "Their hall",
    });
    const use = await other.client.rpc("update_candidate_profile", {
      p_wedding: theirs,
      p_candidate: theirVenue,
      p_expected_version: 1,
      p_region_id: id,
    });
    expect(use.error?.code).toBe("23503");
    // Re-using the id in their own wedding does not take it over.
    expect((await create(other, theirs, "Mine", id)).error?.code).toBe("42501");
    for (const [fn, args] of [
      ["rename_region", { p_name: "Taken", p_expected_version: 1 }],
      ["delete_region", { p_expected_version: 1 }],
    ] as const) {
      const viaTheirs = await other.client.rpc(fn, { p_wedding: theirs, p_id: id, ...args });
      expect(viaTheirs.error?.code).toBe("42501");
      const viaOwners = await other.client.rpc(fn, { p_wedding: w, p_id: id, ...args });
      expect(viaOwners.error?.code).toBe("42501");
    }
  });

  it("can be read but not changed by a viewer", async () => {
    const w = await createWedding(owner);
    await create(owner, w);
    const viewer = await addMember(w, "viewer", "region-viewer");
    const seen = await viewer.client.from("regions").select("name").eq("wedding_id", w);
    expect(seen.data).toEqual([{ name: "Wine country" }]);
    expect((await create(viewer, w, "Coast")).error?.code).toBe("42501");
  });

  it("removal takes the region off the wedding's venues in the same step, audited", async () => {
    const w = await createWedding(owner);
    const id = (await create(owner, w)).data as string;
    const v = await venue(owner, w, { p_region_id: id });
    const { data, error } = await owner.client.rpc("delete_region", {
      p_wedding: w,
      p_id: id,
      p_expected_version: 1,
    });
    expect(error).toBeNull();
    expect(data).toBe(1);
    expect(await regionOf(v)).toEqual({ version: 3, region_id: null });
    const actions = await withSuperuser(
      async (db) =>
        (
          await db.query(
            "select action from public.audit_events where wedding_id=$1 and entity_type='region' order by occurred_at",
            [w],
          )
        ).rows,
    );
    expect(actions.map((a) => a.action)).toEqual(["region.created", "region.deleted"]);
  });
});
