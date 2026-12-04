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

// ADR-040: the list's tick boxes also drive bulk changes. Real app, real local stack.
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for bulk edit specs");
}
test.skip(!stackUp, "Local Supabase stack is not running (pnpm db:start)");

const password = "correct-horse-battery";
const SHOTS = process.env.E2E_SHOTS_DIR;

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

async function signInViaUi(page: Page, user: { email: string }) {
  await page.goto("/sign-in");
  await page.getByLabel(/^Email/).fill(user.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

async function mk(owner: TestUser, wedding: string, name: string, kind = "venue", category = kind) {
  const { data, error } = await owner.client.rpc("create_candidate", {
    p_wedding: wedding,
    p_kind: kind,
    p_category: category,
    p_name: name,
  });
  if (error) throw error;
  return data as string;
}

async function stages_(wedding: string) {
  return withSuperuser(async (db) => {
    const r = await db.query<{
      name: string;
      stage: string;
      category: string;
      venue_category: string | null;
      archived: boolean;
    }>(
      `select name, stage, category, venue_category, archived_at is not null as archived
         from public.candidates where wedding_id = $1 order by name`,
      [wedding],
    );
    return r.rows;
  });
}

/** Whole page, or just `within` (an open menu floats over list controls, which axe then reads as crowded). */
async function axe(page: Page, within?: string) {
  const builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]);
  const results = await (within ? builder.include(within) : builder).analyze();
  expect(results.violations).toEqual([]);
}

const box = (page: Page, name: string) =>
  page.getByRole("checkbox", { name: `Select ${name}` }).first();

test("venues: every bar action previews first and saves only on confirm", async ({ page }) => {
  const owner = await appUser("bulk-venues");
  const wedding = await createWedding(owner, { name: "Bulk venues" });
  for (const name of ["Alder Hall", "Birch Barn", "Cedar Court"]) await mk(owner, wedding, name);
  const booked = await mk(owner, wedding, "Dogwood Estate");
  await withSuperuser((db) =>
    db.query("update public.candidates set stage = 'booked' where id = $1", [booked]),
  );
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/discover/venues?layout=list`);

  const bar = page.getByRole("region", { name: "Selected venues" });
  await expect(bar.getByRole("button", { name: /stage/i })).toHaveCount(0);
  await page.getByTestId("select-all").check();
  await expect(bar).toContainText("4 venues selected.");

  // Keyboard: the menu opens on the first item, arrows move, Escape returns to the button.
  const stage = bar.getByRole("button", { name: "Move 4 venues to a stage" });
  await stage.focus();
  await page.keyboard.press("Enter");
  const stages = page.getByRole("menu", { name: "Stages" });
  await expect(stages.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(stages.getByRole("menuitem", { name: "Contacted" })).toBeFocused();
  await axe(page, '[role="menu"]');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bulk-menu-1280.png` });
  await page.keyboard.press("Escape");
  await expect(stages).toBeHidden();
  await expect(stage).toBeFocused();

  // The booked venue would be skipped, so this one asks first.
  await stage.click();
  await stages.getByRole("menuitem", { name: "Considering" }).click();
  const confirm = page.getByRole("dialog", { name: "Move to Considering: 4 venues" });
  await expect(confirm.getByTestId("bulk-preview")).toContainText("3 will change.");
  await expect(confirm.getByTestId("bulk-preview")).toContainText("Dogwood Estate skipped.");
  await expect(confirm.getByLabel("New stage")).toHaveCount(0);
  await axe(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bulk-confirm-1280.png` });
  await confirm.getByRole("button", { name: "Move to Considering (3)" }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText("Moved 3 venues to Considering. 1 skipped.")).toBeVisible();
  expect((await stages_(wedding)).map((r) => r.stage)).toEqual([
    "considering",
    "considering",
    "considering",
    "booked",
  ]);

  // A new type needs a value, so it asks for one.
  await bar.getByRole("button", { name: "Clear" }).click();
  await box(page, "Alder Hall").check();
  await box(page, "Birch Barn").check();
  await bar.getByRole("button", { name: "Type of venue for 2 venues" }).click();
  await page.getByRole("menuitem", { name: "New type…" }).click();
  const typeTray = page.getByRole("dialog", { name: "Set type for 2 venues" });
  await typeTray.getByLabel("New venue type").fill("Barn");
  await typeTray.getByRole("button", { name: "Set type to Barn (2)" }).click();
  await expect(typeTray).toBeHidden();

  // An existing type also opens the preview first; closing it saves nothing.
  await bar.getByRole("button", { name: "Clear" }).click();
  await box(page, "Cedar Court").check();
  await bar.getByRole("button", { name: "Type of venue for 1 venue" }).click();
  await page
    .getByRole("menu", { name: "Venue types" })
    .getByRole("menuitem", { name: "Barn" })
    .click();
  const typeConfirm = page.getByRole("dialog", { name: "Set type to Barn: 1 venue" });
  await expect(typeConfirm.getByTestId("bulk-preview")).toContainText("1 will change.");
  expect((await stages_(wedding)).map((r) => r.venue_category)).toEqual([
    "Barn",
    "Barn",
    null,
    null,
  ]);
  await typeConfirm.getByRole("button", { name: "Cancel" }).click();
  await expect(typeConfirm).toBeHidden();
  expect((await stages_(wedding))[2]!.venue_category).toBeNull();
  await bar.getByRole("button", { name: "Type of venue for 1 venue" }).click();
  await page
    .getByRole("menu", { name: "Venue types" })
    .getByRole("menuitem", { name: "Barn" })
    .click();
  await page
    .getByRole("dialog", { name: "Set type to Barn: 1 venue" })
    .getByRole("button", { name: "Set type to Barn (1)" })
    .click();
  await expect(page.getByText("Set 1 venue to Barn.")).toBeVisible();
  expect((await stages_(wedding)).map((r) => r.venue_category)).toEqual([
    "Barn",
    "Barn",
    "Barn",
    null,
  ]);

  // Favorite is not saved by the click either.
  await bar.getByRole("button", { name: "Add 1 venue to favorites" }).click();
  const fav = page.getByRole("dialog", { name: "Add to favorites: 1 venue" });
  await expect(fav.getByTestId("bulk-preview")).toContainText("1 will change.");
  await fav.getByRole("button", { name: "Add to favorites (1)" }).click();
  await expect(page.getByText("Added 1 venue to favorites.")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Remove 1 venue from favorites" })).toBeVisible();
});

test("vendors on a phone: one Actions menu, type change, then Remove (a booked one stays)", async ({
  page,
}) => {
  const owner = await appUser("bulk-vendors");
  const wedding = await createWedding(owner, { name: "Bulk vendors" });
  await mk(owner, wedding, "Lantern Photo", "vendor", "photographer");
  await mk(owner, wedding, "Petal Co", "vendor", "other");
  const booked = await mk(owner, wedding, "Sound Waves", "vendor", "music");
  await withSuperuser((db) =>
    db.query("update public.candidates set stage = 'booked' where id = $1", [booked]),
  );
  await signInViaUi(page, owner);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto(`/app/${wedding}/discover/vendors`);

  await box(page, "Petal Co").check();
  const bar = page.getByRole("region", { name: "Selected vendors" });
  await expect(bar.getByRole("button", { name: "Move 1 vendor to a stage" })).toBeHidden();
  await bar.getByRole("button", { name: "Actions for 1 vendor" }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bulk-actions-320.png` });
  await page.getByRole("menuitem", { name: "Change type of vendor…" }).click();
  const tray = page.getByRole("dialog", { name: "Change type of 1 vendor" });
  await tray.getByLabel("New vendor type").selectOption("florist");
  await axe(page);
  await tray.getByRole("button", { name: "Change to Florist (1)" }).click();
  await expect(tray).toBeHidden();
  expect((await stages_(wedding)).find((r) => r.name === "Petal Co")?.category).toBe("florist");

  await page.getByTestId("select-all").check();
  await bar.getByRole("button", { name: "Actions for 3 vendors" }).click();
  await page.getByRole("menuitem", { name: "Remove vendors…" }).click();
  const remove = page.getByRole("dialog", { name: "Remove 2 vendors?" });
  await expect(remove.getByTestId("bulk-preview")).toContainText("Sound Waves skipped.");
  await remove.getByRole("button", { name: "Remove from your list (2)" }).click();
  await expect(remove).toBeHidden();
  await expect(page.getByText("Removed 2 vendors from your list. 1 skipped.")).toBeVisible();
  expect((await stages_(wedding)).map((r) => [r.name, r.archived])).toEqual([
    ["Lantern Photo", true],
    ["Petal Co", true],
    ["Sound Waves", false],
  ]);
  await expect(bar).toContainText("1 vendor selected.");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Remove on a wide screen always asks first", async ({ page }) => {
  const owner = await appUser("bulk-remove");
  const wedding = await createWedding(owner, { name: "Bulk remove" });
  await mk(owner, wedding, "Alder Hall");
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/discover/venues`);
  await box(page, "Alder Hall").check();
  await page.getByRole("button", { name: "Remove 1 venue" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove 1 venue?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect((await stages_(wedding))[0]!.archived).toBe(false);
});

test("a viewer can tick and compare but gets no bulk actions", async ({ page }) => {
  const owner = await appUser("bulk-owner");
  const wedding = await createWedding(owner, { name: "Bulk viewer" });
  await mk(owner, wedding, "Alder Hall");
  await mk(owner, wedding, "Birch Barn");
  const viewer = await appUser("bulk-viewer");
  await withSuperuser((db) =>
    db.query("insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')", [
      wedding,
      viewer.id,
    ]),
  );
  await signInViaUi(page, viewer);
  await page.goto(`/app/${wedding}/discover/venues`);
  await page.getByTestId("select-all").check();
  const bar = page.getByRole("region", { name: "Selected venues" });
  await expect(bar.getByTestId("compare-button")).toBeEnabled();
  await expect(bar.getByRole("button", { name: /stage|Actions|Remove|favorites/ })).toHaveCount(0);
});
