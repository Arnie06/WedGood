import { beforeAll, describe, expect, it } from "vitest";
import { planBulk, type BulkAction, type BulkItem } from "@/domain/candidates/bulk";
import { createUser, createWedding, withSuperuser, type TestUser } from "./helpers";

// ADR-040: bulk_update_candidates is one transaction, checks permission, kind, wedding and
// versions, and applies the same rules as planBulk.

let owner: TestUser;
let stranger: TestUser;

type Row = {
  id: string;
  name: string;
  stage: string;
  category: string;
  venue_category: string | null;
  is_favorite: boolean;
  archived_at: string | null;
  version: number;
};

async function rows(ids: string[]): Promise<Row[]> {
  return withSuperuser(async (db) => {
    const r = await db.query<Row>(
      `select id, name, stage, category, venue_category, is_favorite, archived_at, version
         from public.candidates where id = any($1) order by name`,
      [ids],
    );
    return r.rows;
  });
}

async function mk(user: TestUser, wedding: string, name: string, kind = "venue", category = kind) {
  const { data, error } = await user.client.rpc("create_candidate", {
    p_wedding: wedding,
    p_kind: kind,
    p_category: category,
    p_name: name,
  });
  if (error) throw error;
  return data as string;
}

async function setStage(id: string, stage: string) {
  await withSuperuser((db) =>
    db.query("update public.candidates set stage = $2 where id = $1", [id, stage]),
  );
}

async function items(ids: string[]) {
  return (await rows(ids)).map((r) => ({ id: r.id, version: r.version }));
}

function bulk(
  user: TestUser,
  wedding: string,
  kind: string,
  list: { id: string; version: number }[],
  action: string,
  value?: string,
) {
  return user.client.rpc("bulk_update_candidates", {
    p_wedding: wedding,
    p_kind: kind,
    p_items: list,
    p_action: action,
    ...(value !== undefined && { p_value: value }),
  });
}

beforeAll(async () => {
  owner = await createUser("bulk-owner");
  stranger = await createUser("bulk-stranger");
});

describe("bulk_update_candidates", () => {
  it("moves open venues, leaves matches alone, skips booked and cancelled, and audits each", async () => {
    const wedding = await createWedding(owner, { name: "Bulk stage" });
    const ids = [
      await mk(owner, wedding, "A open"),
      await mk(owner, wedding, "B booked"),
      await mk(owner, wedding, "C cancelled"),
      await mk(owner, wedding, "D contacted"),
    ];
    await setStage(ids[1]!, "booked");
    await setStage(ids[2]!, "cancelled");
    await setStage(ids[3]!, "contacted");
    const before = await rows(ids);

    const { data, error } = await bulk(
      owner,
      wedding,
      "venue",
      await items(ids),
      "stage",
      "contacted",
    );
    expect(error).toBeNull();
    expect(data).toMatchObject({ changed: 1, unchanged: 1 });
    expect((data as { skipped: unknown[] }).skipped).toHaveLength(2);

    const after = await rows(ids);
    expect(after.map((r) => r.stage)).toEqual(["contacted", "booked", "cancelled", "contacted"]);
    expect(after[0]!.version).toBe(before[0]!.version + 1);
    expect(after[1]!.version).toBe(before[1]!.version);

    // The same rules as the preview.
    const action: BulkAction = { type: "stage", stage: "contacted" };
    const plan = planBulk("venue", before.map(toItem), action);
    expect(plan.change.map((i) => i.id)).toEqual([ids[0]]);
    expect(plan.skipped.map((s) => s.item.id).sort()).toEqual([ids[1], ids[2]].sort());

    const audit = await withSuperuser(
      async (db) =>
        (
          await db.query(
            "select entity_id, safe_changes from public.audit_events where wedding_id=$1 and action='candidate.stage_changed'",
            [wedding],
          )
        ).rows,
    );
    expect(audit).toEqual([
      { entity_id: ids[0], safe_changes: { from: "saved", to: "contacted", bulk: true } },
    ]);

    // A retry of the same batch (now with stale versions) is a no-op, not an error.
    const retry = await bulk(
      owner,
      wedding,
      "venue",
      before.map((r) => ({ id: r.id, version: r.version })),
      "stage",
      "contacted",
    );
    expect(retry.error).toBeNull();
    expect(retry.data).toMatchObject({ changed: 0, unchanged: 2 });
  });

  it("changes nothing at all when one picked record changed since the page loaded", async () => {
    const wedding = await createWedding(owner, { name: "Bulk stale" });
    const ids = [await mk(owner, wedding, "A"), await mk(owner, wedding, "B")];
    const list = await items(ids);
    await withSuperuser((db) =>
      db.query("update public.candidates set version = version + 1 where id = $1", [ids[1]]),
    );
    const { error } = await bulk(owner, wedding, "venue", list, "stage", "considering");
    expect(error?.code).toBe("55000");
    expect((await rows(ids)).map((r) => r.stage)).toEqual(["saved", "saved"]);
  });

  it("refuses another wedding's record, the wrong kind, and viewers, all or nothing", async () => {
    const wedding = await createWedding(owner, { name: "Bulk scope" });
    const mine = await mk(owner, wedding, "Mine");
    const vendor = await mk(owner, wedding, "Vendor", "vendor", "florist");
    const otherWedding = await createWedding(stranger, { name: "Theirs" });
    const theirs = await mk(stranger, otherWedding, "Theirs");

    const cross = await bulk(owner, wedding, "venue", await items([mine, theirs]), "remove");
    expect(cross.error?.code).toBe("42501");
    const wrongKind = await bulk(owner, wedding, "venue", await items([mine, vendor]), "remove");
    expect(wrongKind.error?.code).toBe("42501");
    expect((await rows([mine, theirs, vendor])).every((r) => r.archived_at === null)).toBe(true);

    const viewer = await createUser("bulk-viewer");
    await withSuperuser((db) =>
      db.query(
        "insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')",
        [wedding, viewer.id],
      ),
    );
    const denied = await bulk(viewer, wedding, "venue", await items([mine]), "favorite", "true");
    expect(denied.error?.code).toBe("42501");
    expect((await rows([mine]))[0]!.is_favorite).toBe(false);
  });

  it("rejects malformed batches and values", async () => {
    const wedding = await createWedding(owner, { name: "Bulk invalid" });
    const id = await mk(owner, wedding, "A");
    const list = await items([id]);
    expect((await bulk(owner, wedding, "venue", [], "remove")).error?.code).toBe("22023");
    expect((await bulk(owner, wedding, "venue", [...list, ...list], "remove")).error?.code).toBe(
      "22023",
    );
    expect((await bulk(owner, wedding, "venue", list, "stage", "booked")).error?.code).toBe(
      "22023",
    );
    expect((await bulk(owner, wedding, "venue", list, "explode")).error?.code).toBe("22023");
    expect((await bulk(owner, wedding, "venue", list, "favorite", "maybe")).error?.code).toBe(
      "22023",
    );
  });

  it("sets and clears a venue's type, and changes a vendor's job but never to 'venue'", async () => {
    const wedding = await createWedding(owner, { name: "Bulk category" });
    const venues = [await mk(owner, wedding, "A"), await mk(owner, wedding, "B")];
    expect(
      (await bulk(owner, wedding, "venue", await items(venues), "category", "  Barn ")).data,
    ).toMatchObject({
      changed: 2,
    });
    expect((await rows(venues)).map((r) => r.venue_category)).toEqual(["Barn", "Barn"]);
    expect(
      (await bulk(owner, wedding, "venue", await items(venues), "category")).data,
    ).toMatchObject({
      changed: 2,
    });
    expect((await rows(venues)).map((r) => r.venue_category)).toEqual([null, null]);

    const vendors = [
      await mk(owner, wedding, "V1", "vendor", "photographer"),
      await mk(owner, wedding, "V2", "vendor", "florist"),
    ];
    expect(
      (await bulk(owner, wedding, "vendor", await items(vendors), "category", "florist")).data,
    ).toMatchObject({ changed: 1, unchanged: 1 });
    expect((await rows(vendors)).map((r) => r.category)).toEqual(["florist", "florist"]);
    expect(
      (await bulk(owner, wedding, "vendor", await items(vendors), "category", "venue")).error?.code,
    ).toBe("22023");
  });

  it("removes in bulk but keeps booked ones, and a repeat is harmless", async () => {
    const wedding = await createWedding(owner, { name: "Bulk remove" });
    const ids = [await mk(owner, wedding, "A"), await mk(owner, wedding, "B booked")];
    await setStage(ids[1]!, "booked");
    const list = await items(ids);
    const first = await bulk(owner, wedding, "venue", list, "remove");
    expect(first.data).toMatchObject({ changed: 1 });
    expect((await rows(ids)).map((r) => r.archived_at !== null)).toEqual([true, false]);
    const again = await bulk(owner, wedding, "venue", list, "remove");
    expect(again.error).toBeNull();
    expect(again.data).toMatchObject({ changed: 0, unchanged: 1 });
  });

  it("favorites without a version check, like the single star", async () => {
    const wedding = await createWedding(owner, { name: "Bulk favorite" });
    const ids = [await mk(owner, wedding, "A"), await mk(owner, wedding, "B")];
    const stale = (await items(ids)).map((i) => ({ ...i, version: i.version + 5 }));
    expect((await bulk(owner, wedding, "venue", stale, "favorite", "true")).data).toMatchObject({
      changed: 2,
    });
    expect((await rows(ids)).every((r) => r.is_favorite)).toBe(true);
  });
});

function toItem(r: Row): BulkItem {
  return {
    id: r.id,
    name: r.name,
    stage: r.stage as BulkItem["stage"],
    category: r.category,
    venueCategory: r.venue_category,
    isFavorite: r.is_favorite,
  };
}
