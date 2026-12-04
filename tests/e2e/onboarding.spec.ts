import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  adminClient,
  anonClient,
  createWedding,
  localStack,
  withSuperuser,
  type TestUser,
} from "../integration/helpers";

// Drives the real app against the real local Supabase stack (see membership.spec.ts).
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for onboarding specs");
}
test.skip(!stackUp, "Local Supabase stack is not running (pnpm db:start)");

const password = "correct-horse-battery";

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

async function signInViaUi(page: Page, user: { email: string }, next?: string) {
  await page.goto(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  await page.getByLabel(/^Email/).fill(user.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

test("a new user creates a workspace with only a name; unknowns stay unknown", async ({ page }) => {
  const user = await appUser("onb-min");
  await signInViaUi(page, user);
  await page.goto("/app");
  await page.getByRole("link", { name: "Start a new wedding workspace" }).click();
  await expect(page).toHaveURL(/\/app\/onboarding$/);

  await page.getByLabel(/^Wedding name/).fill("Jules & Sam");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/app\/[0-9a-f-]{36}$/);

  await expect(page.getByRole("heading", { name: "Jules & Sam", level: 1 })).toBeVisible();
  await expect(page.getByText("Date to be decided")).toBeVisible();
  const overview = page.getByRole("list", { name: "Planning overview" });
  await expect(overview.getByRole("link", { name: /Budget target/ })).toContainText("To be set");
  await expect(overview.getByRole("link", { name: /Guests on your list/ })).toHaveText(
    /Guests on your list\s*0$/,
  );
  const id = page.url().split("/").pop()!;
  await withSuperuser(async (db) => {
    const r = await db.query(
      "select date, target_budget_minor, target_guest_count, location from public.weddings where id=$1",
      [id],
    );
    expect(r.rows[0]).toEqual({
      date: null,
      target_budget_minor: null,
      target_guest_count: null,
      location: null,
    });
  });
});

test("optional details persist across reload and show a date-only countdown", async ({ page }) => {
  const user = await appUser("onb-full");
  await signInViaUi(page, user);
  await page.goto("/app/onboarding");
  await page.getByLabel(/^Wedding name/).fill("Alex & Morgan");
  await page.getByLabel("Wedding date").fill("2099-05-22");
  await page.getByLabel("Location").fill("Napa Valley");
  await page.getByLabel("Budget target").fill("40,000");
  await page.getByLabel("Guest count target").fill("120");
  await page.getByLabel(/^Time zone/).selectOption("America/Los_Angeles");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/app\/[0-9a-f-]{36}$/);

  await page.reload();
  await expect(page.getByText("May 22, 2099")).toBeVisible();
  await expect(page.getByRole("main").getByText(/days to go/)).toBeVisible();
  await expect(page.getByText("$40,000.00")).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Planning overview" })
      .getByRole("link", { name: /Guests on your list/ }),
  ).toContainText("Target 120");
  await expect(page.getByText("Napa Valley")).toBeVisible();
});

test("the couple's names name the workspace and are kept when details are edited", async ({
  page,
}) => {
  const user = await appUser("onb-names");
  await signInViaUi(page, user);
  await page.goto("/app/onboarding");
  await page.getByLabel("Partner 1 name").fill("Jules");
  await page.getByLabel("Partner 2 name").fill("Sam");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/app\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Jules & Sam", level: 1 })).toBeVisible();

  const id = page.url().split("/").pop()!;
  await page.goto(`/app/${id}/settings/event`);
  const couple = page.getByRole("group", { name: "The couple" });
  await expect(couple.getByLabel("Partner 1 name")).toHaveValue("Jules");
  await expect(couple.getByLabel("Partner 2 name")).toHaveValue("Sam");
  await expect(couple.getByLabel(/^Wedding name/)).toHaveValue("Jules & Sam");
  await expect(page.getByRole("group", { name: "When and where" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Targets" })).toBeVisible();

  // Editing another field keeps the names; the wedding name keeps what was typed.
  await page.getByLabel("Guest count target").fill("80");
  await couple.getByLabel(/^Wedding name/).fill("Jules and Sam's Wedding");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await withSuperuser(async (db) => {
    const r = await db.query(
      "select name, partner_one_name, partner_two_name, target_guest_count from public.weddings where id=$1",
      [id],
    );
    expect(r.rows[0]).toEqual({
      name: "Jules and Sam's Wedding",
      partner_one_name: "Jules",
      partner_two_name: "Sam",
      target_guest_count: 80,
    });
  });

  // The home page's one-field quick set keeps the names too.
  await page.goto(`/app/${id}`);
  await page.getByLabel(/^Budget target/).fill("25000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("$25,000.00").first()).toBeVisible();
  await withSuperuser(async (db) => {
    const r = await db.query(
      "select partner_one_name, partner_two_name from public.weddings where id=$1",
      [id],
    );
    expect(r.rows[0]).toEqual({ partner_one_name: "Jules", partner_two_name: "Sam" });
  });
});

test("invalid details show field errors and keep what was typed", async ({ page }) => {
  const user = await appUser("onb-invalid");
  await signInViaUi(page, user);
  await page.goto("/app/onboarding");
  await page.getByLabel("Budget target").fill("lots");
  await page.getByLabel("Guest count target").fill("-4");
  await page.getByLabel("Location").fill("Somewhere");
  await page.getByRole("button", { name: "Create workspace" }).click();

  await expect(page.getByText("Add your names, or give your wedding a name.")).toBeVisible();
  await expect(page.getByText("Enter an amount like 40000")).toBeVisible();
  await expect(page.getByText("Enter a whole number")).toBeVisible();
  await expect(page.getByLabel("Budget target")).toHaveValue("lots");
  await expect(page.getByLabel("Location")).toHaveValue("Somewhere");
  await expect(page).toHaveURL(/\/app\/onboarding$/);
  await withSuperuser(async (db) => {
    const r = await db.query("select count(*)::int n from public.memberships where user_id=$1", [
      user.id,
    ]);
    expect(r.rows[0].n).toBe(0);
  });
});

test("owner edits event details and clears one back to unknown", async ({ page }) => {
  const owner = await appUser("onb-edit");
  const wedding = await createWedding(owner, {
    name: "Edit Me",
    date: "2099-01-01",
    budgetMinor: 1_000_000,
  });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/settings/event`);
  await expect(page.getByLabel("Budget target")).toHaveValue("10000");
  await page.getByLabel(/^Wedding name/).fill("Edited");
  await page.getByLabel("Wedding date").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.goto(`/app/${wedding}`);
  await expect(page.getByRole("heading", { name: "Edited", level: 1 })).toBeVisible();
  await expect(page.getByText("Date to be decided")).toBeVisible();
});

test("airport travel time is kept in Vendors beside the preferred maximum", async ({ page }) => {
  const owner = await appUser("onb-airport");
  const wedding = await createWedding(owner);
  const legacy = await owner.client.rpc("update_wedding_airport", {
    p_wedding: wedding,
    p_expected_version: 1,
    p_airport: "OAK",
    p_miles: 22.5,
  });
  expect(legacy.error).toBeNull();
  // Wedding details holds only the core facts; the estimate lives in Vendors.
  await signInViaUi(page, owner, `/app/${wedding}/settings/event`);
  await expect(page.getByRole("heading", { level: 1, name: "Wedding details" })).toBeVisible();
  await expect(page.getByRole("button", { name: /travel time/ })).toHaveCount(0);
  await page.goto(`/app/${wedding}/vendors`);
  await page.getByRole("button", { name: "Add travel time" }).click();
  const tray = page.getByRole("dialog", { name: "Estimated airport travel time" });
  const minutes = tray.getByLabel("Travel time (minutes)");
  await expect(tray.getByLabel("Airport name or code")).toHaveCount(0);
  await minutes.fill("-1");
  await tray.getByRole("button", { name: "Save travel time" }).click();
  await expect(tray.getByText("Enter a whole number from 0 to 1,440.")).toBeVisible();
  await minutes.fill("35");
  await tray.getByRole("button", { name: "Save travel time" }).click();
  await expect(tray).toBeHidden();
  await expect(page.getByText("About 35 min from the nearest major airports")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Edit travel time" }).click();
  await expect(minutes).toHaveValue("35");
  await minutes.fill("");
  await tray.getByRole("button", { name: "Save travel time" }).click();
  await expect(
    page.getByText("How long it takes from the nearest major airports to your wedding location."),
  ).toBeVisible();
  const { data } = await owner.client
    .from("weddings")
    .select("nearest_airport, airport_travel_minutes, airport_distance_miles")
    .eq("id", wedding)
    .single();
  expect(data).toEqual({
    nearest_airport: "OAK",
    airport_travel_minutes: null,
    airport_distance_miles: 22.5,
  });
});

test("a stale edit is refused with a reload message and does not overwrite", async ({ page }) => {
  const owner = await appUser("onb-stale");
  const wedding = await createWedding(owner, { name: "Stale" });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/settings/event`);
  // Someone else saves first.
  const { error } = await owner.client.rpc("update_wedding_settings", {
    p_wedding: wedding,
    p_expected_version: 1,
    p_name: "Saved elsewhere",
    p_timezone: "America/Chicago",
    p_base_currency: "USD",
  });
  expect(error).toBeNull();
  await page.getByLabel(/^Wedding name/).fill("My stale edit");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Someone updated these details")).toBeVisible();
  await withSuperuser(async (db) => {
    const r = await db.query("select name from public.weddings where id=$1", [wedding]);
    expect(r.rows[0].name).toBe("Saved elsewhere");
  });
});

test("a viewer sees event details read-only and a non-member gets a 404", async ({ page }) => {
  const owner = await appUser("onb-owner");
  const viewer = await appUser("onb-viewer");
  const outsider = await appUser("onb-outsider");
  const wedding = await createWedding(owner, { name: "Private" });
  await withSuperuser(async (db) => {
    await db.query(
      "insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')",
      [wedding, viewer.id],
    );
  });
  await signInViaUi(page, viewer);
  await page.goto(`/app/${wedding}/settings/event`);
  await expect(page.getByText("Ask the workspace owner to change them.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await expect(page.getByLabel(/^Wedding name/)).toBeDisabled();

  await page.context().clearCookies();
  await signInViaUi(page, outsider);
  const res = await page.goto(`/app/${wedding}/settings/event`);
  expect(res?.status()).toBe(404);
});

test("onboarding and event settings pass axe and reflow at 320px and 1280px", async ({ page }) => {
  const owner = await appUser("onb-a11y");
  const wedding = await createWedding(owner, { name: "A11y" });
  await signInViaUi(page, owner);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, name] of [
      ["/app/onboarding", "onboarding"],
      [`/app/${wedding}/settings/event`, "event-settings"],
      [`/app/${wedding}`, "workspace-home"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((v) => `${name}@${width}: ${v.id}`)).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${name}@${width} overflow`).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: `test-results/screenshots/${width}/${name}.png`,
        fullPage: true,
      });
    }
  }
});
