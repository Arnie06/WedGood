import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  adminClient,
  anonClient,
  createWedding,
  localStack,
  type TestUser,
} from "../integration/helpers";

// Every listing page offers Table, List and Grid, and Settings > Display picks the default.
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for list view specs");
}
test.skip(!stackUp, "Local Supabase stack is not running (pnpm db:start)");

const password = "correct-horse-battery";
const sha = (raw: string) => createHash("sha256").update(raw).digest("hex");

async function appUser(label: string): Promise<TestUser> {
  const email = `${label}-${randomUUID()}@example.test`;
  const { data, error } = await adminClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  const client = anonClient();
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, email, client };
}

async function signIn(page: Page, user: { email: string }) {
  await page.goto("/sign-in");
  await page.getByLabel(/^Email/).fill(user.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

async function rpc<T>(
  p: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

/** A Reception with two guests invited (one attending), a seating chart, a task, a venue and a board. */
async function setup() {
  const owner = await appUser("views");
  const w = await createWedding(owner, { name: "Views Wedding", tz: "America/New_York" });
  const reception = await rpc<string>(
    owner.client.rpc("create_event", {
      p_wedding: w,
      p_event: { name: "Reception", kind: "reception", localDate: "2027-06-12" },
    }),
  );
  await rpc(
    owner.client.rpc("add_meal_option", { p_wedding: w, p_event_id: reception, p_name: "Chicken" }),
  );
  const guests: string[] = [];
  for (const name of ["Ada Example", "Bo Example"]) {
    guests.push(
      await rpc<string>(owner.client.rpc("create_guest", { p_wedding: w, p_guest: { name } })),
    );
  }
  const created = await rpc<{ o_invitation_id: string }[]>(
    owner.client.rpc("create_invitations", {
      p_wedding: w,
      p_event_id: reception,
      p_groups: [{ guestIds: guests, householdId: null }],
      p_plus_one_quota: 0,
      p_expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      p_token_hashes: [sha(randomBytes(32).toString("base64url"))],
      p_idempotency_key: `key-${randomUUID()}`,
    }),
  );
  const members = await rpc<{ id: string; guest_id: string }[]>(
    adminClient()
      .from("invitation_members")
      .select("id, guest_id")
      .eq("invitation_id", created[0]!.o_invitation_id),
  );
  await rpc(
    owner.client.rpc("override_rsvp_response", {
      p_wedding: w,
      p_member_id: members.find((m) => m.guest_id === guests[0])!.id,
      p_status: "accepted",
      p_reason: "test",
    }),
  );
  await rpc(owner.client.rpc("ensure_seating_layout", { p_wedding: w, p_event_id: reception }));
  await rpc(owner.client.rpc("create_task", { p_wedding: w, p_title: "Book the florist" }));
  await rpc(
    owner.client.rpc("create_candidate", {
      p_wedding: w,
      p_kind: "venue",
      p_category: "venue",
      p_name: "Old Barn",
      p_source_url: "https://www.dancingpineseventsandweddingsofthesierra.example.com/venue",
      p_source_checked_on: "2026-11-24",
    }),
  );
  await rpc(owner.client.rpc("create_design_board", { p_wedding: w, p_title: "Florals" }));
  return { owner, w };
}

/** Each page, the toggle's name, and text that must show in every view. */
const PAGES = [
  { path: "plan/events", toggle: "Events view", shows: "Reception" },
  { path: "guests", toggle: "Guest list view", shows: "Ada Example" },
  { path: "seating", toggle: "Seating view", shows: "Reception" },
  { path: "plan/meals", toggle: "Meals view", shows: "Reception" },
  { path: "guests/invitations", toggle: "Invitations view", shows: "Ada Example" },
  { path: "plan", toggle: "Checklist view", shows: "Book the florist" },
  { path: "discover/venues", toggle: "Venue view", shows: "Old Barn" },
  { path: "discover", toggle: "Saved view", shows: "Old Barn" },
  { path: "plan/day-of", toggle: "Wedding day view", shows: "Reception" },
  { path: "settings/members", toggle: "Members view", shows: "(you)" },
  { path: "design", toggle: "Mood boards view", shows: "Florals" },
  { path: "plan/lodging", toggle: "Who's staying where view", shows: "Ada Example" },
] as const;

async function noOverflow(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(width);
}

test("every listing page offers Table, List and Grid in that order", async ({ page }) => {
  test.setTimeout(240_000);
  const f = await setup();
  await signIn(page, f.owner);
  for (const p of PAGES) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/app/${f.w}/${p.path}`);
    const toggle = page.getByRole("navigation", { name: p.toggle });
    await expect(toggle.getByRole("link")).toHaveText(["Table", "List", "Grid"]);
    for (const view of ["Table", "List", "Grid"] as const) {
      await toggle.getByRole("link", { name: view, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`layout=${view.toLowerCase()}`));
      await expect(toggle.getByRole("link", { name: view, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(page.getByText(p.shows).first()).toBeVisible();
      if (view === "Table") {
        await expect(page.getByRole("table").first()).toBeVisible();
      }
      for (const width of [320, 1280]) {
        await noOverflow(page, width);
        const axe = await new AxeBuilder({ page }).analyze();
        expect(axe.violations, `${p.path} ${view} at ${width}px`).toEqual([]);
      }
    }
  }
});

test("the guest table is one sortable run with a Household column; a filter keeps it", async ({
  page,
}) => {
  const f = await setup();
  await signIn(page, f.owner);
  await page.goto(`/app/${f.w}/guests?layout=table`);
  const table = page.getByRole("table", { name: "Your guests" });
  const names = () => table.getByRole("rowheader");
  await expect(table.getByRole("columnheader", { name: "Household" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "No household" }).first()).toBeVisible();
  await expect(names()).toHaveText(["Ada Example", "Bo Example"]);

  // Sorting: first press ascending, second descending, then clear back to the page's order.
  await table.getByRole("link", { name: "Guest" }).click();
  await expect(page).toHaveURL(/sort=title&dir=asc/);
  await expect(table.getByRole("columnheader", { name: "Guest" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await table.getByRole("link", { name: "Guest" }).click();
  await expect(page).toHaveURL(/sort=title&dir=desc/);
  await expect(names()).toHaveText(["Bo Example", "Ada Example"]);
  await expect(
    page.getByRole("status").filter({ hasText: "Sorted by Guest, descending" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/layout=table/);
  await page.getByRole("link", { name: "Clear sort" }).click();
  await expect(page).not.toHaveURL(/sort=/);
  await expect(names()).toHaveText(["Ada Example", "Bo Example"]);

  // A filter keeps the table, and the row menu still works from it.
  await page.getByLabel("Search by name or email").fill("Ada");
  await expect(page).toHaveURL(/q=Ada/);
  await expect(page).toHaveURL(/layout=table/);
  await expect(names()).toHaveText(["Ada Example"]);
  await expect(page.getByRole("button", { name: "More actions for Ada Example" })).toBeVisible();

  // The list is a summary instead: no column headers, household as a heading.
  await page
    .getByRole("navigation", { name: "Guest list view" })
    .getByRole("link", { name: "List" })
    .click();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Individual guests" })).toBeVisible();
});

test("the checklist table lists every task in one run, its section as the status", async ({
  page,
}) => {
  const f = await setup();
  await signIn(page, f.owner);
  await page.goto(`/app/${f.w}/plan?layout=table`);
  const table = page.getByRole("table", { name: "Checklist" });
  await expect(table).toHaveCount(1);
  await expect(table.getByRole("row", { name: /Book the florist/ })).toContainText("No date yet");
  await expect(page.getByRole("heading", { name: /^No date yet/ })).toHaveCount(0);
  await table.getByRole("link", { name: "Due" }).click();
  await expect(page).toHaveURL(/sort=due&dir=asc/);
  await page.goto(`/app/${f.w}/plan?layout=list`);
  await expect(page.getByRole("heading", { name: /^No date yet/ })).toBeVisible();
});

test("the venue table's source cell keeps the link and checked date apart", async ({ page }) => {
  const f = await setup();
  await signIn(page, f.owner);
  await page.goto(`/app/${f.w}/discover/venues?layout=table`);
  const cell = page
    .getByRole("row", { name: /Old Barn/ })
    .getByRole("cell")
    .last();
  const link = cell.getByRole("link", { name: /dancingpines/ });
  const checked = cell.getByText("Checked Nov 24, 2026");
  await expect(link).toBeVisible();
  await expect(checked).toBeVisible();
  // One line each, the date below the link, and no overlap between them.
  const a = (await link.boundingBox())!;
  const b = (await checked.boundingBox())!;
  expect(a.height).toBeLessThanOrEqual(48);
  expect(b.height).toBeLessThanOrEqual(24);
  expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 10);
  await expect(link).toHaveAttribute("title", /dancingpines/);
  await page.screenshot({ path: "test-results/screenshots/venues-table-source.png" });
});

test("Settings > Display sets the default view, and a page link still overrides it", async ({
  page,
}) => {
  const f = await setup();
  await signIn(page, f.owner);
  // Until someone chooses, each page keeps its usual view: cards for events, rows for guests.
  await page.goto(`/app/${f.w}/plan/events`);
  await expect(
    page.getByRole("navigation", { name: "Events view" }).getByRole("link", { name: "Grid" }),
  ).toHaveAttribute("aria-current", "page");

  await page.goto(`/app/${f.w}/settings`);
  await page.getByRole("link", { name: /^Display Choose how lists look/ }).click();
  await expect(page.getByRole("heading", { name: "Display", level: 1 })).toBeVisible();
  await expect(page.getByLabel(/Each page’s usual view/)).toBeChecked();
  await page.getByLabel(/^Table/).check();
  await page.getByRole("button", { name: "Save default view" }).click();
  await expect(page.getByRole("region", { name: "Default view" }).getByRole("status")).toHaveText(
    "Saved. Lists now open as: Table.",
  );
  await expect(page.getByLabel(/^Table/)).toBeChecked();
  for (const width of [320, 1280]) {
    await noOverflow(page, width);
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations).toEqual([]);
  }

  for (const [path, toggle] of [
    ["plan/events", "Events view"],
    ["guests", "Guest list view"],
    ["seating", "Seating view"],
  ] as const) {
    await page.goto(`/app/${f.w}/${path}`);
    await expect(
      page.getByRole("navigation", { name: toggle }).getByRole("link", { name: "Table" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("table").first()).toBeVisible();
  }
  await page.goto(`/app/${f.w}/plan/events?layout=list`);
  await expect(
    page.getByRole("navigation", { name: "Events view" }).getByRole("link", { name: "List" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table")).toHaveCount(0);

  // Back to each page's usual view.
  await page.goto(`/app/${f.w}/settings/display`);
  await page.getByLabel(/Each page’s usual view/).check();
  await page.getByRole("button", { name: "Save default view" }).click();
  await expect(page.getByRole("region", { name: "Default view" }).getByRole("status")).toHaveText(
    "Saved. Lists now open as: Each page’s usual view.",
  );
  await page.goto(`/app/${f.w}/plan/events`);
  await expect(
    page.getByRole("navigation", { name: "Events view" }).getByRole("link", { name: "Grid" }),
  ).toHaveAttribute("aria-current", "page");
});
