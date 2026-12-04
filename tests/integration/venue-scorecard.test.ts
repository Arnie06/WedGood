import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { anonClient, createUser, createWedding, withSuperuser, type TestUser } from "./helpers";

let owner: TestUser;
let stranger: TestUser;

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

type Profile = {
  version: number;
  general_email: string | null;
  contact_name: string | null;
  contact_email: string | null;
  max_guests: number | null;
  availability: string | null;
  availability_note: string | null;
  country_code: string | null;
  subdivision_code: string | null;
  admin2_name: string | null;
  address_source: string | null;
  score_vibe: number | null;
  score_service: number | null;
  location: string | null;
};

async function profile(id: string): Promise<Profile> {
  return withSuperuser(async (db) => {
    const r = await db.query<Profile>(
      `select c.version, c.general_email, c.contact_name, c.contact_email, c.location,
              c.country_code, c.subdivision_code, c.admin2_name, c.address_source,
              v.max_guests, v.availability, v.availability_note, v.score_vibe, v.score_service
         from public.candidates c left join public.venues v on v.candidate_id = c.id
        where c.id = $1`,
      [id],
    );
    return r.rows[0] as Profile;
  });
}

async function audit(wedding: string): Promise<{ action: string; safe_changes: unknown }[]> {
  return withSuperuser(async (db) => {
    const r = await db.query<{ action: string; safe_changes: unknown }>(
      "select action, safe_changes from public.audit_events where wedding_id=$1 order by occurred_at, id",
      [wedding],
    );
    return r.rows;
  });
}

async function venue(user: TestUser, wedding: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await user.client.rpc("create_candidate_with_profile", {
    p_wedding: wedding,
    p_kind: "venue",
    p_category: "venue",
    p_name: "Garden House",
    ...extra,
  });
  expect(error).toBeNull();
  return data as string;
}

function scores(
  user: TestUser,
  wedding: string,
  id: string,
  version: number,
  s: Record<string, number> = {},
) {
  return user.client.rpc("set_venue_scores", {
    p_wedding: wedding,
    p_candidate: id,
    p_expected_version: version,
    ...s,
  });
}

beforeAll(async () => {
  owner = await createUser("score-owner");
  stranger = await createUser("score-stranger");
});

describe("create_candidate_with_profile", () => {
  it("saves contacts, max guests, availability and location in the same transaction", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w, {
      p_location: "1 Vine Rd, Napa, CA",
      p_general_email: "Events@Garden.example",
      p_contact_name: "  Jo   Planner ",
      p_contact_email: "jo@garden.example",
      p_max_guests: 220,
      p_availability: "limited",
      p_availability_note: "Fridays only in June",
      p_country_code: "US",
      p_subdivision_code: "US-CA",
      p_admin2_name: "Napa County",
      p_address_source: "geocoder",
    });
    expect(await profile(id)).toMatchObject({
      version: 2,
      general_email: "events@garden.example",
      contact_name: "Jo Planner",
      max_guests: 220,
      availability: "limited",
      country_code: "US",
      subdivision_code: "US-CA",
      admin2_name: "Napa County",
      address_source: "geocoder",
    });
    const actions = (await audit(w)).map((a) => a.action).filter((a) => a.startsWith("candidate."));
    expect(actions.sort()).toEqual(["candidate.created", "candidate.profile_updated"]);
    const changes = (await audit(w)).find((a) => a.action === "candidate.profile_updated");
    // The audit names what changed, never the email addresses themselves.
    expect(JSON.stringify(changes?.safe_changes)).not.toContain("@");
  });

  it("leaves everything unknown when nothing is given and is idempotent on retry", async () => {
    const w = await createWedding(owner);
    const key = randomUUID();
    const id = await venue(owner, w, { p_idempotency_key: key, p_general_email: "a@b.example" });
    const again = await venue(owner, w, { p_idempotency_key: key, p_general_email: "a@b.example" });
    expect(again).toBe(id);
    expect(await profile(id)).toMatchObject({ version: 2, max_guests: null, availability: null });
    const plain = await venue(owner, w, { p_name: "Barn" });
    expect(await profile(plain)).toMatchObject({
      version: 1,
      general_email: null,
      country_code: null,
      score_vibe: null,
    });
  });

  it("rolls the whole create back when a profile value is invalid", async () => {
    const w = await createWedding(owner);
    const { error } = await owner.client.rpc("create_candidate_with_profile", {
      p_wedding: w,
      p_kind: "venue",
      p_category: "venue",
      p_name: "Bad email",
      p_general_email: "not an email",
    });
    expect(error?.code).toBe("23514");
    const count = await withSuperuser(async (db) => {
      const r = await db.query("select 1 from public.candidates where wedding_id=$1", [w]);
      return r.rowCount;
    });
    expect(count).toBe(0);
  });

  it("refuses venue-only fields on a vendor", async () => {
    const w = await createWedding(owner);
    const { error } = await owner.client.rpc("create_candidate_with_profile", {
      p_wedding: w,
      p_kind: "vendor",
      p_category: "florist",
      p_name: "Petal",
      p_max_guests: 100,
    });
    expect(error?.code).toBe("22023");
    const ok = await owner.client.rpc("create_candidate_with_profile", {
      p_wedding: w,
      p_kind: "vendor",
      p_category: "florist",
      p_name: "Petal",
      p_contact_name: "Sam",
    });
    expect(ok.error).toBeNull();
  });
});

describe("save_candidate_details", () => {
  it("updates fields and profile atomically and checks the version", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    const base = {
      p_wedding: w,
      p_candidate: id,
      p_category: "venue",
      p_name: "Garden House",
      p_location: "Austin, TX",
    };
    const { data: v2, error } = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: 1,
      p_country_code: "US",
      p_subdivision_code: "US-TX",
      p_address_source: "manual",
      p_availability: "available",
    });
    expect(error).toBeNull();
    expect(v2).toBe(3); // one bump for the fields, one for the profile
    expect(await profile(id)).toMatchObject({
      location: "Austin, TX",
      subdivision_code: "US-TX",
      availability: "available",
    });

    const stale = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: 1,
    });
    expect(stale.error?.code).toBe("55000");

    // A bad profile value undoes the field change made earlier in the same call.
    const bad = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: v2,
      p_location: "Somewhere else",
      p_country_code: "US",
      p_subdivision_code: "IT-52",
      p_address_source: "manual",
    });
    expect(bad.error).not.toBeNull();
    expect(await profile(id)).toMatchObject({ version: 3, location: "Austin, TX" });

    const unchanged = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: v2,
      p_country_code: "US",
      p_subdivision_code: "US-TX",
      p_address_source: "manual",
      p_availability: "available",
    });
    expect(unchanged.data).toBe(3);
  });

  it("saves their website and the venue category with the details, in one version", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    const base = { p_wedding: w, p_candidate: id, p_category: "venue", p_name: "Garden House" };
    const saved = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: 1,
      p_contact_website: "https://gardenhouse.example/",
      p_set_venue_category: true,
      p_venue_category: " Reception ",
    });
    expect(saved.error).toBeNull();
    const row = () =>
      withSuperuser(async (db) => {
        const r = await db.query<{ contact_website: string | null; venue_category: string | null }>(
          "select contact_website, venue_category from public.candidates where id = $1",
          [id],
        );
        return r.rows[0];
      });
    expect(await row()).toEqual({
      contact_website: "https://gardenhouse.example/",
      venue_category: "Reception",
    });

    // A save that does not set the category keeps it; one that does can clear it.
    const kept = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: saved.data,
      p_contact_website: "https://gardenhouse.example/",
    });
    expect(kept.error).toBeNull();
    expect((await row())?.venue_category).toBe("Reception");
    const cleared = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: kept.data,
      p_set_venue_category: true,
    });
    expect(cleared.error).toBeNull();
    expect(await row()).toEqual({ contact_website: null, venue_category: null });

    const bad = await owner.client.rpc("save_candidate_details", {
      ...base,
      p_expected_version: cleared.data,
      p_contact_website: "javascript:alert(1)",
    });
    expect(bad.error).not.toBeNull();
  });

  it("refuses a venue category on a vendor", async () => {
    const w = await createWedding(owner);
    const { data: id } = await owner.client.rpc("create_candidate_with_profile", {
      p_wedding: w,
      p_kind: "vendor",
      p_category: "florist",
      p_name: "Fern",
    });
    const { error } = await owner.client.rpc("save_candidate_details", {
      p_wedding: w,
      p_candidate: id as string,
      p_expected_version: 1,
      p_category: "florist",
      p_name: "Fern",
      p_set_venue_category: true,
      p_venue_category: "Reception",
    });
    expect(error?.code).toBe("22023");
  });

  it("keeps a place ID only with a locality and a note only with a status", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    const placeId = await owner.client.rpc("update_candidate_profile", {
      p_wedding: w,
      p_candidate: id,
      p_expected_version: 1,
      p_country_code: "US",
      p_locality_place_id: "uscensus:0686930",
    });
    expect(placeId.error?.code).toBe("23514");
    const note = await owner.client.rpc("update_candidate_profile", {
      p_wedding: w,
      p_candidate: id,
      p_expected_version: 1,
      p_availability_note: "Maybe",
    });
    expect(note.error?.code).toBe("22023");
  });

  it("is limited to members who manage vendors", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    const viewer = await addMember(w, "viewer", "score-viewer");
    for (const user of [viewer, stranger]) {
      const { error } = await user.client.rpc("update_candidate_profile", {
        p_wedding: w,
        p_candidate: id,
        p_expected_version: 1,
        p_contact_name: "Intruder",
      });
      expect(error?.code).toBe("42501");
    }
    const anon = await anonClient().rpc("update_candidate_profile", {
      p_wedding: w,
      p_candidate: id,
      p_expected_version: 1,
    });
    expect(anon.error).not.toBeNull();
    expect(await profile(id)).toMatchObject({ contact_name: null, version: 1 });
  });
});

describe("set_venue_scores", () => {
  it("saves ratings, clears with null, and records an audit event", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    const { data: v2, error } = await scores(owner, w, id, 1, { p_vibe: 5, p_service: 3 });
    expect(error).toBeNull();
    expect(await profile(id)).toMatchObject({ version: 2, score_vibe: 5, score_service: 3 });
    const same = await scores(owner, w, id, v2 as number, { p_vibe: 5, p_service: 3 });
    expect(same.data).toBe(2);
    const cleared = await scores(owner, w, id, 2, { p_vibe: 4 });
    expect(cleared.data).toBe(3);
    expect(await profile(id)).toMatchObject({ score_vibe: 4, score_service: null });
    expect((await audit(w)).filter((a) => a.action === "venue.scores_updated")).toHaveLength(2);
  });

  it("rejects out-of-range ratings, stale versions, vendors and non-managers", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    expect((await scores(owner, w, id, 1, { p_vibe: 6 })).error?.code).toBe("22023");
    expect((await scores(owner, w, id, 1, { p_vibe: 0 })).error?.code).toBe("22023");
    expect((await scores(owner, w, id, 9, { p_vibe: 3 })).error?.code).toBe("55000");
    const { data: vendor } = await owner.client.rpc("create_candidate", {
      p_wedding: w,
      p_kind: "vendor",
      p_category: "florist",
      p_name: "Petal",
    });
    expect((await scores(owner, w, vendor as string, 1, { p_vibe: 3 })).error?.code).toBe("42501");
    const editor = await addMember(w, "editor", "score-editor");
    const viewer = await addMember(w, "viewer", "score-viewer2");
    for (const user of [editor, viewer, stranger]) {
      expect((await scores(user, w, id, 1, { p_vibe: 3 })).error?.code).toBe("42501");
    }
    // Members can read the ratings they cannot change.
    const read = await viewer.client
      .from("venues")
      .select("score_vibe")
      .eq("candidate_id", id)
      .single();
    expect(read.error).toBeNull();
    // Direct table writes are not granted.
    const write = await owner.client
      .from("venues")
      .update({ score_vibe: 5 })
      .eq("candidate_id", id);
    expect(write.error).not.toBeNull();
  });
});

describe("update_venue_score_weights", () => {
  async function weights(w: string) {
    return withSuperuser(async (db) => {
      const r = await db.query(
        `select version, preferences, venue_weight_vibe, venue_weight_cost_value,
                venue_weight_location, venue_weight_guest_experience, venue_weight_layout,
                venue_weight_flexibility, venue_weight_service
           from public.weddings where id=$1`,
        [w],
      );
      return r.rows[0];
    });
  }
  // Order: vibe, cost & value, location, guest experience, layout, flexibility, service.
  const named = (values: number[]) => ({
    p_vibe: values[0],
    p_cost_value: values[1],
    p_location: values[2],
    p_guest_experience: values[3],
    p_layout: values[4],
    p_flexibility: values[5],
    p_service: values[6],
  });
  const set = (user: TestUser, w: string, version: number, values: number[]) =>
    user.client.rpc("update_venue_score_weights", {
      p_wedding: w,
      p_expected_version: version,
      ...named(values),
    });

  it("starts at the suggested weights, Location included, and saves a split totalling 100", async () => {
    const w = await createWedding(owner);
    const before = await weights(w);
    expect(before).toMatchObject({
      venue_weight_vibe: 20,
      venue_weight_cost_value: 20,
      venue_weight_location: 15,
      venue_weight_guest_experience: 10,
      venue_weight_layout: 15,
      venue_weight_flexibility: 10,
      venue_weight_service: 10,
    });
    const { error } = await set(owner, w, before.version, [40, 20, 10, 10, 10, 5, 5]);
    expect(error).toBeNull();
    expect(await weights(w)).toMatchObject({ venue_weight_vibe: 40, venue_weight_location: 10 });
    expect((await audit(w)).map((a) => a.action)).toContain("wedding.venue_weights_updated");
  });

  it("rejects totals other than 100, negatives, stale versions and non-owners", async () => {
    const w = await createWedding(owner);
    const { version } = await weights(w);
    expect((await set(owner, w, version, [30, 20, 15, 10, 15, 10, 10])).error?.code).toBe("22023");
    expect((await set(owner, w, version, [-5, 35, 15, 10, 15, 15, 15])).error?.code).toBe("22023");
    expect((await set(owner, w, version + 5, [20, 20, 15, 10, 15, 10, 10])).error?.code).toBe(
      "55000",
    );
    const editor = await addMember(w, "editor", "weights-editor");
    const split = [40, 20, 10, 10, 10, 5, 5];
    expect((await set(editor, w, version, split)).error?.code).toBe("42501");
    expect((await set(stranger, w, version, split)).error?.code).toBe("42501");
    const partner = await addMember(w, "partner", "weights-partner");
    expect((await set(partner, w, version, split)).error).toBeNull();
  });

  it("saves preferences and weights together, or neither", async () => {
    const w = await createWedding(owner);
    const { version } = await weights(w);
    const both = (v: number, prefs: unknown, values: number[]) =>
      owner.client.rpc("update_planning_preferences_and_weights", {
        p_wedding: w,
        p_expected_version: v,
        p_preferences: prefs,
        ...named(values),
      });
    const bad = await both(version, { regions: "Sonoma" }, [50, 20, 15, 10, 15, 10, 10]);
    expect(bad.error?.code).toBe("22023");
    expect(await weights(w)).toMatchObject({ version, preferences: {} });

    const ok = await both(version, { regions: "Sonoma" }, [30, 20, 15, 10, 10, 10, 5]);
    expect(ok.error).toBeNull();
    expect(await weights(w)).toMatchObject({
      version: version + 2,
      preferences: { planning: { regions: "Sonoma" } },
      venue_weight_vibe: 30,
      venue_weight_service: 5,
    });
    // The retired "style" and "requirements" preferences are refused.
    const retired = await both(version + 2, { style: "Garden" }, [30, 20, 15, 10, 10, 10, 5]);
    expect(retired.error?.code).toBe("22023");
  });
});

describe("set_venue_scores with Location", () => {
  it("saves and clears the location rating", async () => {
    const w = await createWedding(owner);
    const id = await venue(owner, w);
    expect((await scores(owner, w, id, 1, { p_location: 4 })).error).toBeNull();
    const loc = await withSuperuser(async (db) => {
      const r = await db.query("select score_location from public.venues where candidate_id=$1", [
        id,
      ]);
      return r.rows[0].score_location;
    });
    expect(loc).toBe(4);
    expect((await scores(owner, w, id, 2, { p_location: 9 })).error?.code).toBe("22023");
  });
});
