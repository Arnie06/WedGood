import { beforeAll, describe, expect, test } from "vitest";
import { anonClient, createUser, createWedding, withSuperuser, type TestUser } from "./helpers";

let owner: TestUser;
let partner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let wedding: string;

beforeAll(async () => {
  [owner, partner, viewer, outsider] = await Promise.all([
    createUser("preferences-owner"),
    createUser("preferences-partner"),
    createUser("preferences-viewer"),
    createUser("preferences-outsider"),
  ]);
  wedding = await createWedding(owner);
  await withSuperuser((db) =>
    db.query(
      "insert into public.memberships (wedding_id, user_id, role) values ($1, $2, 'partner'), ($1, $3, 'viewer')",
      [wedding, partner.id, viewer.id],
    ),
  );
});

function save(user: TestUser, version: number, preferences: unknown, workspace = wedding) {
  return user.client.rpc("update_planning_preferences", {
    p_wedding: workspace,
    p_expected_version: version,
    p_preferences: preferences,
  });
}

describe("shared planning preferences", () => {
  test("authorized writes preserve other settings, reject a concurrent version, and audit safely", async () => {
    await withSuperuser((db) =>
      db.query("update public.weddings set preferences = '{\"other\":true}' where id = $1", [
        wedding,
      ]),
    );
    const changes = [{ regions: "Sonoma", airportMinutes: 90 }, { priorities: "Garden dinner" }];
    const results = await Promise.all([save(owner, 2, changes[0]), save(partner, 2, changes[1])]);
    expect(results.filter(({ error }) => !error)).toHaveLength(1);
    expect(results.find(({ error }) => error)?.error?.code).toBe("55000");
    const winner = changes[results.findIndex(({ error }) => !error)];
    const row = await viewer.client
      .from("weddings")
      .select("preferences,version")
      .eq("id", wedding)
      .single();
    expect(row.data).toEqual({ preferences: { other: true, planning: winner }, version: 3 });
    expect(await save(partner, 3, winner)).toMatchObject({ data: 3, error: null });
    const audit = await owner.client
      .from("audit_events")
      .select("safe_changes")
      .eq("wedding_id", wedding)
      .eq("action", "wedding.planning_preferences_updated");
    expect(audit.data).toEqual([{ safe_changes: {} }]);
    expect(await save(owner, 3, {})).toMatchObject({ data: 4, error: null });
    const cleared = await owner.client
      .from("weddings")
      .select("preferences")
      .eq("id", wedding)
      .single();
    expect(cleared.data?.preferences).toEqual({ other: true });
  });

  test("only a couple can edit; all reads stay workspace-scoped", async () => {
    expect((await save(viewer, 1, { priorities: "Garden" })).error?.code).toBe("42501");
    expect((await save(outsider, 1, { priorities: "Garden" })).error?.code).toBe("42501");
    const result = await outsider.client.from("weddings").select("preferences").eq("id", wedding);
    expect(result.data).toEqual([]);
    const anonymous = await anonClient().rpc("update_planning_preferences", {
      p_wedding: wedding,
      p_expected_version: 1,
      p_preferences: { priorities: "Garden" },
    });
    expect(anonymous.error).toBeTruthy();
    const direct = await owner.client
      .from("weddings")
      .update({ preferences: {} })
      .eq("id", wedding);
    expect(direct.error?.code).toBe("42501");
  });

  test("malformed preferences fail at the database boundary", async () => {
    const draft = await createWedding(owner);
    for (const preferences of [
      ["Sonoma"],
      { arbitrary: true },
      { airportMinutes: 0 },
      { airportMinutes: "90" },
      { airportMinutes: 90.5 },
      { airportMinutes: 721 },
      { regions: "" },
      { priorities: "x".repeat(601) },
      { style: "Garden" },
      { requirements: "Garden" },
    ]) {
      expect((await save(owner, 1, preferences, draft)).error?.code).toBe("22023");
    }
    expect(await save(owner, 1, { airportMinutes: 720, regions: "Québec" }, draft)).toMatchObject({
      data: 2,
      error: null,
    });
  });
});
