import { createHash, randomBytes, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  anonClient,
  createUser,
  createWedding,
  withSuperuser,
  type TestUser,
} from "./helpers";

// ADR-041: the look of guest pages, set by owners and partners, read by the public views.

let owner: TestUser;
let other: TestUser;

beforeAll(async () => {
  owner = await createUser("theme-owner");
  other = await createUser("theme-other");
});

async function addMember(wedding: string, role: "partner" | "editor" | "viewer", label: string) {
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

const setTheme = (u: TestUser, w: string, theme: string) =>
  u.client.rpc("set_guest_theme", { p_wedding: w, p_theme: theme });

const row = (w: string) =>
  withSuperuser(async (db) => {
    const r = await db.query<{ guest_theme: string; version: number; revision: number }>(
      "select guest_theme, version, revision from public.weddings where id = $1",
      [w],
    );
    return r.rows[0]!;
  });

const audits = (w: string) =>
  withSuperuser(async (db) => {
    const r = await db.query<{ safe_changes: unknown }>(
      "select safe_changes from public.audit_events where wedding_id = $1 and action = 'wedding.guest_theme_changed' order by occurred_at",
      [w],
    );
    return r.rows.map((x) => x.safe_changes);
  });

describe("set_guest_theme", () => {
  it("starts light for every wedding", async () => {
    const w = await createWedding(owner);
    expect((await row(w)).guest_theme).toBe("light");
  });

  it("lets owners and partners change it, and nobody else", async () => {
    const w = await createWedding(owner);
    const partner = await addMember(w, "partner", "theme-partner");
    const editor = await addMember(w, "editor", "theme-editor");
    const viewer = await addMember(w, "viewer", "theme-viewer");
    for (const u of [editor, viewer, other]) {
      const r = await setTheme(u, w, "dark");
      expect(r.error?.code).toBe("42501");
    }
    expect(
      (await anonClient().rpc("set_guest_theme", { p_wedding: w, p_theme: "dark" })).error,
    ).not.toBeNull();
    expect((await row(w)).guest_theme).toBe("light");

    expect((await setTheme(owner, w, "dark")).error).toBeNull();
    expect((await row(w)).guest_theme).toBe("dark");
    expect((await setTheme(partner, w, "system")).error).toBeNull();
    expect((await row(w)).guest_theme).toBe("system");
  });

  it("refuses an unknown id the same way as another wedding", async () => {
    const r = await setTheme(owner, randomUUID(), "dark");
    expect(r.error?.code).toBe("42501");
  });

  it("refuses values outside light, dark and system", async () => {
    const w = await createWedding(owner);
    for (const bad of ["sepia", "", "DARK"]) {
      expect((await setTheme(owner, w, bad)).error?.code).toBe("22023");
    }
    expect((await row(w)).guest_theme).toBe("light");
  });

  it("audits a change, not a repeat, and never makes Wedding Details stale", async () => {
    const w = await createWedding(owner);
    const before = await row(w);
    await setTheme(owner, w, "dark");
    await setTheme(owner, w, "dark");
    await setTheme(owner, w, "light");
    const after = await row(w);
    expect(after.version).toBe(before.version);
    expect(after.revision).toBe(before.revision);
    expect(await audits(w)).toEqual([
      { from: "light", to: "dark" },
      { from: "dark", to: "light" },
    ]);
  });
});

describe("public views carry the theme", () => {
  async function publishedSite() {
    const w = await createWedding(owner);
    const s = `theme-${randomUUID().slice(0, 8)}`;
    const save = await owner.client.rpc("save_site_draft", {
      p_wedding: w,
      p_expected_version: 0,
      p_draft: { template: "classic", title: "Example", faq: [], registry: [], events: [] },
    });
    if (save.error) throw new Error(save.error.message);
    const pub = await owner.client.rpc("publish_site", {
      p_wedding: w,
      p_expected_version: save.data as number,
      p_slug: s,
    });
    if (pub.error) throw new Error(pub.error.message);
    return { w, s };
  }

  it("adds the current theme to the public site without republishing", async () => {
    const { w, s } = await publishedSite();
    const before = await adminClient().rpc("public_site_view", { p_slug: s });
    expect(before.data).toMatchObject({ theme: "light", title: "Example" });
    await setTheme(owner, w, "dark");
    const after = await adminClient().rpc("public_site_view", { p_slug: s });
    expect(after.data).toMatchObject({ theme: "dark" });
  });

  it("adds it to the invitation view too", async () => {
    const { w, s } = await publishedSite();
    await setTheme(owner, w, "system");
    const ev = await owner.client.rpc("create_event", {
      p_wedding: w,
      p_event: { name: "Dinner", kind: "reception" },
    });
    const guest = await owner.client.rpc("create_guest", {
      p_wedding: w,
      p_guest: { name: "Example Guest" },
    });
    const raw = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(raw).digest("hex");
    const inv = await owner.client.rpc("create_invitations", {
      p_wedding: w,
      p_event_id: ev.data,
      p_groups: [{ guestIds: [guest.data], householdId: null }],
      p_plus_one_quota: 0,
      p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      p_token_hashes: [hash],
      p_idempotency_key: `key-${randomUUID()}`,
    });
    if (inv.error) throw new Error(inv.error.message);
    const view = await adminClient().rpc("public_site_invite_view", {
      p_slug: s,
      p_token_hash: hash,
      p_client: `c-${randomUUID().slice(0, 12)}`,
    });
    expect(view.data).toMatchObject({ theme: "system", invitation: { label: expect.any(String) } });
  });

  it("returns the theme for RSVP pages to the service role only", async () => {
    const w = await createWedding(owner);
    await setTheme(owner, w, "dark");
    expect((await adminClient().rpc("public_guest_theme", { p_wedding: w })).data).toBe("dark");
    expect((await adminClient().rpc("public_guest_theme", { p_wedding: randomUUID() })).data).toBe(
      "light",
    );
    for (const c of [anonClient(), owner.client]) {
      expect((await c.rpc("public_guest_theme", { p_wedding: w })).error).not.toBeNull();
    }
  });
});
