import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createUser, createWedding, withSuperuser, type TestUser } from "./helpers";

// ADR-040: a to-do can be about one venue/vendor, event or hotel of the same wedding.

let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let stranger: TestUser;
let wedding: string;
let editorMembership: string;
let venue: string;
let archivedVendor: string;
let event: string;
let hotel: string;
let otherVenue: string;

const sql = <T extends Record<string, unknown>>(q: string, args: unknown[] = []) =>
  withSuperuser(async (db) => (await db.query<T>(q, args)).rows);

async function addMember(role: "editor" | "viewer", label: string) {
  const user = await createUser(label);
  const [row] = await sql<{ id: string }>(
    "insert into public.memberships (wedding_id, user_id, role) values ($1,$2,$3) returning id",
    [wedding, user.id, role],
  );
  return { user, id: row!.id };
}

async function candidate(w: string, kind: "venue" | "vendor", name: string, archived = false) {
  const [row] = await sql<{ id: string }>(
    `insert into public.candidates (wedding_id, kind, category, name, archived_at)
     values ($1, $2, $3, $4, $5) returning id`,
    [w, kind, kind === "venue" ? "venue" : "florist", name, archived ? new Date() : null],
  );
  return row!.id;
}

async function links(task: string) {
  const [row] = await sql<{
    candidate_id: string | null;
    event_id: string | null;
    hotel_id: string | null;
    version: number;
  }>("select candidate_id, event_id, hotel_id, version from public.tasks where id = $1", [task]);
  return row!;
}

async function grant(areas: string[]) {
  const rows = (await owner.client.rpc("list_members", { p_wedding: wedding })).data as Array<{
    membership_id: string;
    version: number;
  }>;
  const row = rows.find((r) => r.membership_id === editorMembership)!;
  const r = await owner.client.rpc("set_editor_grants", {
    p_membership: editorMembership,
    p_areas: areas,
    p_expected_version: row.version,
  });
  expect(r.error?.message).toBeUndefined();
}

const create = (user: TestUser, args: Record<string, unknown>) =>
  user.client.rpc("create_task", { p_wedding: wedding, p_title: "Follow up", ...args });

beforeAll(async () => {
  owner = await createUser("links-owner");
  stranger = await createUser("links-stranger");
  wedding = await createWedding(owner, { name: "Links Wedding" });
  const e = await addMember("editor", "links-editor");
  editor = e.user;
  editorMembership = e.id;
  viewer = (await addMember("viewer", "links-viewer")).user;
  venue = await candidate(wedding, "venue", "Garden Hall");
  archivedVendor = await candidate(wedding, "vendor", "Old Florist", true);
  [{ id: event }] = (await sql<{ id: string }>(
    "insert into public.events (wedding_id, name, kind) values ($1, 'Reception', 'reception') returning id",
    [wedding],
  )) as [{ id: string }];
  [{ id: hotel }] = (await sql<{ id: string }>(
    "insert into public.lodging_hotels (wedding_id, name) values ($1, 'Harbor Inn') returning id",
    [wedding],
  )) as [{ id: string }];
  const other = await createWedding(stranger, { name: "Other Wedding" });
  otherVenue = await candidate(other, "venue", "Elsewhere");
});

describe("create_task with a link", () => {
  it("links to a venue, an event or a hotel and audits only the kind", async () => {
    for (const [kind, id, column] of [
      ["candidate", venue, "candidate_id"],
      ["event", event, "event_id"],
      ["hotel", hotel, "hotel_id"],
    ] as const) {
      const r = await create(owner, { p_link_kind: kind, p_link_id: id });
      expect(r.error).toBeNull();
      const row = await links(r.data as string);
      expect(row[column]).toBe(id);
      const [audit] = await sql<{ safe_changes: Record<string, unknown> }>(
        "select safe_changes from public.audit_events where entity_id = $1 and action = 'task.created'",
        [r.data],
      );
      expect(audit!.safe_changes).toEqual({ link: kind });
    }
  });

  it("refuses another wedding's record, an archived one, unknown kinds and half a link", async () => {
    const before = await sql<{ n: string }>(
      "select count(*)::text as n from public.tasks where wedding_id = $1",
      [wedding],
    );
    for (const args of [
      { p_link_kind: "candidate", p_link_id: otherVenue },
      { p_link_kind: "candidate", p_link_id: archivedVendor },
      { p_link_kind: "candidate", p_link_id: randomUUID() },
      { p_link_kind: "event", p_link_id: venue },
      { p_link_kind: "guest", p_link_id: venue },
      { p_link_kind: "candidate" },
      { p_link_id: venue },
    ]) {
      const r = await create(owner, args);
      expect(r.error?.code, JSON.stringify(args)).toBe("22023");
      expect(r.error?.message).toBe("invalid link");
    }
    const after = await sql<{ n: string }>(
      "select count(*)::text as n from public.tasks where wedding_id = $1",
      [wedding],
    );
    expect(after[0]!.n).toBe(before[0]!.n);
  });

  it("includes the link in the idempotency hash", async () => {
    const key = randomUUID();
    const first = await create(owner, {
      p_idempotency_key: key,
      p_link_kind: "candidate",
      p_link_id: venue,
    });
    const replay = await create(owner, {
      p_idempotency_key: key,
      p_link_kind: "candidate",
      p_link_id: venue,
    });
    expect(replay.data).toBe(first.data);
    const changed = await create(owner, {
      p_idempotency_key: key,
      p_link_kind: "event",
      p_link_id: event,
    });
    expect(changed.error?.code).toBe("23505");
  });

  it("the table allows at most one link", async () => {
    const t = (await create(owner, {})).data as string;
    await expect(
      sql("update public.tasks set candidate_id = $2, event_id = $3 where id = $1", [
        t,
        venue,
        event,
      ]),
    ).rejects.toThrow(/tasks_one_link/);
    await expect(
      sql("update public.tasks set candidate_id = $2 where id = $1", [t, otherVenue]),
    ).rejects.toThrow(/tasks_candidate_fk/);
  });
});

describe("update_task links", () => {
  it("changes, clears and keeps a link; keeping one to an archived record still saves", async () => {
    const t = (await create(owner, { p_link_kind: "candidate", p_link_id: venue })).data as string;
    const args = (version: number, extra: Record<string, unknown>) => ({
      p_wedding: wedding,
      p_task: t,
      p_expected_version: version,
      p_title: "Follow up",
      ...extra,
    });

    // Archive the venue after linking: editing the title while keeping the link still works.
    await sql("update public.candidates set archived_at = now() where id = $1", [venue]);
    let r = await owner.client.rpc(
      "update_task",
      args(1, { p_title: "Follow up again", p_link_kind: "candidate", p_link_id: venue }),
    );
    expect(r.error).toBeNull();
    expect((await links(t)).candidate_id).toBe(venue);
    await sql("update public.candidates set archived_at = null where id = $1", [venue]);

    r = await owner.client.rpc("update_task", args(2, { p_link_kind: "event", p_link_id: event }));
    expect(r.error).toBeNull();
    expect(await links(t)).toMatchObject({ candidate_id: null, event_id: event, version: 3 });
    const [audit] = await sql<{ safe_changes: { changed: string[] } }>(
      "select safe_changes from public.audit_events where entity_id = $1 and action = 'task.updated' order by occurred_at desc limit 1",
      [t],
    );
    expect(audit!.safe_changes.changed).toEqual(["title", "link"]);

    // Moving to an archived record is refused.
    r = await owner.client.rpc(
      "update_task",
      args(3, { p_link_kind: "candidate", p_link_id: archivedVendor }),
    );
    expect(r.error?.message).toBe("invalid link");

    r = await owner.client.rpc("update_task", args(3, {}));
    expect(r.error).toBeNull();
    expect(await links(t)).toMatchObject({ candidate_id: null, event_id: null, hotel_id: null });
  });
});

describe("who may link what", () => {
  it("a plan-only editor may link venues and events but not hotels (hidden from them)", async () => {
    await grant(["plan"]);
    expect((await create(editor, { p_link_kind: "candidate", p_link_id: venue })).error).toBeNull();
    expect((await create(editor, { p_link_kind: "event", p_link_id: event })).error).toBeNull();
    const h = await create(editor, { p_link_kind: "hotel", p_link_id: hotel });
    expect(h.error?.message).toBe("invalid link");
    // The hotel itself isn't readable to them either.
    const seen = await editor.client.from("lodging_hotels").select("id").eq("wedding_id", wedding);
    expect(seen.data).toEqual([]);

    await grant(["plan", "guests"]);
    expect((await create(editor, { p_link_kind: "hotel", p_link_id: hotel })).error).toBeNull();
    await grant([]);
  });

  it("every member reads a task's link; viewers and outsiders can't write one", async () => {
    const t = (await create(owner, { p_link_kind: "candidate", p_link_id: venue })).data as string;
    const read = await viewer.client.from("tasks").select("candidate_id").eq("id", t).single();
    expect(read.data?.candidate_id).toBe(venue);
    expect((await create(viewer, { p_link_kind: "candidate", p_link_id: venue })).error?.code).toBe(
      "42501",
    );
    expect(
      (await create(stranger, { p_link_kind: "candidate", p_link_id: venue })).error?.code,
    ).toBe("42501");
    const direct = await owner.client.from("tasks").update({ candidate_id: null }).eq("id", t);
    expect(direct.error).not.toBeNull();
  });
});
