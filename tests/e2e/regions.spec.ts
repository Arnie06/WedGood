import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { pick, picker, openSections } from "./pick";
import {
  adminClient,
  anonClient,
  createWedding,
  localStack,
  withSuperuser,
  type TestUser,
} from "../integration/helpers";

// Couple-managed regions, the searchable picker, and the single Website field (ADR-043).
// Drives the real app against the real local Supabase stack.
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) throw new Error("CI must provide the local Supabase stack");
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

async function signInViaUi(page: Page, user: { email: string }) {
  await page.goto("/sign-in");
  await page.getByLabel(/^Email/).fill(user.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

async function venue(owner: TestUser, wedding: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await owner.client.rpc("create_candidate_with_profile", {
    p_wedding: wedding,
    p_kind: "venue",
    p_category: "venue",
    p_name: "Hill House",
    ...extra,
  });
  if (error) throw error;
  return data as string;
}

const regionOf = (id: string) =>
  withSuperuser(
    async (db) =>
      (await db.query("select region_id from public.candidates where id=$1", [id])).rows[0]
        ?.region_id as string | null,
  );

test("regions are added, renamed and removed in Settings, and chosen by hand on venues", async ({
  page,
}) => {
  const owner = await appUser("region-manage");
  const wedding = await createWedding(owner, { name: "Regions" });
  const hall = await venue(owner, wedding, { p_locality_name: "Yountville" });
  await signInViaUi(page, owner);

  await page.goto(`/app/${wedding}/settings`);
  await page
    .getByRole("list", { name: "Settings tools" })
    .getByRole("link", { name: /Regions/ })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Regions" })).toBeVisible();
  await expect(page.getByText("No regions yet.")).toBeVisible();
  // No starter list: the page lists only the couple's own.
  await expect(page.getByText("Napa Valley")).toHaveCount(0);

  await page.getByRole("button", { name: "Add a region" }).click();
  const add = page.getByRole("dialog", { name: "Add a region" });
  await add.getByLabel(/^Name/).fill("Wine country");
  await add.getByRole("button", { name: "Add region" }).click();
  await expect(add).toBeHidden();
  const list = page.getByTestId("regions");
  await expect(list).toContainText("Wine country");

  // Choose it on the venue.
  await page.goto(`/app/${wedding}/discover/${hall}`);
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  await openSections(page.getByRole("dialog"));
  const edit = page.getByRole("dialog", { name: /Edit Hill House/ });
  await pick(edit, "Region", "Wine country");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  const details = page.getByRole("region", { name: "Details" });
  await expect(details.getByTestId("place-region")).toHaveText("Wine country");

  // Rename shows everywhere; the count says where it is used.
  await page.goto(`/app/${wedding}/settings/regions`);
  await expect(list).toContainText("1 saved");
  await page.getByRole("button", { name: "Rename Wine country" }).click();
  const rename = page.getByRole("dialog", { name: "Rename Wine country" });
  await rename.getByLabel(/^Name/).fill("Vineyards");
  await rename.getByRole("button", { name: "Save name" }).click();
  await expect(rename).toBeHidden();
  await expect(list).toContainText("Vineyards");

  // A second region with the same name is refused, with the reason on the field.
  await page.getByRole("button", { name: "Add a region" }).click();
  await add.getByLabel(/^Name/).fill("vineyards");
  await add.getByRole("button", { name: "Add region" }).click();
  await expect(add.getByText("You already have a region with that name.")).toBeVisible();
  await add.getByRole("button", { name: "Close" }).click();

  // Removing it says what happens and takes it off the venue.
  await page.getByRole("button", { name: "Remove Vineyards" }).click();
  const remove = page.getByRole("dialog", { name: "Remove Vineyards?" });
  await expect(remove).toContainText("1 saved venue or vendor is in Vineyards");
  await remove.getByRole("button", { name: "Remove Vineyards" }).click();
  await expect(remove).toBeHidden();
  await expect(page.getByText("No regions yet.")).toBeVisible();
  expect(await regionOf(hall)).toBeNull();
});

test("a region can be created from the picker by keyboard", async ({ page }) => {
  const owner = await appUser("region-picker");
  const wedding = await createWedding(owner, { name: "Picker" });
  const id = await venue(owner, wedding);
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/discover/${id}`);
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  await openSections(page.getByRole("dialog"));
  const edit = page.getByRole("dialog", { name: /Edit Hill House/ });

  await picker(edit, "Region").focus();
  await page.keyboard.press("ArrowDown");
  const search = edit.getByRole("combobox", { name: "Search Region" });
  await expect(search).toBeFocused();
  await search.fill("Up the coast");
  await expect(edit.getByText("Create new", { exact: true })).toBeVisible();
  await expect(edit.getByRole("option", { name: "Create region “Up the coast”" })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(edit.getByText(/Created the region “Up the coast”/)).toBeVisible();
  await expect(picker(edit, "Region")).toHaveAccessibleName("Region Up the coast");
  await expect(picker(edit, "Region")).toBeFocused();
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  expect(await regionOf(id)).toMatch(/^[0-9a-f-]{36}$/);

  // Escape closes the picker without closing the tray or changing the choice.
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  await openSections(page.getByRole("dialog"));
  await picker(edit, "Region").click();
  await page.keyboard.press("Escape");
  await expect(edit).toBeVisible();
  await expect(picker(edit, "Region")).toHaveAccessibleName("Region Up the coast");
});

test("one Website field fills from the site on Add and Edit; old location text can be removed", async ({
  page,
}) => {
  const owner = await appUser("region-web");
  const wedding = await createWedding(owner, { name: "Website" });
  await signInViaUi(page, owner);

  // Add: the page to read sits first, with Fill from website; their own Website is under Contact.
  await page.goto(`/app/${wedding}/discover/venues`);
  await page.getByRole("button", { name: "Add a venue" }).click();
  await openSections(page.getByRole("dialog"));
  const add = page.getByRole("dialog", { name: "Add a venue" });
  const website = add.getByLabel("Page to read", { exact: true });
  await expect(website).toBeVisible();
  await expect(
    add.getByRole("group", { name: "Contact" }).getByLabel("Website", { exact: true }),
  ).toBeVisible();
  await expect(add.getByLabel("Paste a link")).toHaveCount(0);
  await expect(add.getByLabel(/^Source link/)).toHaveCount(0);
  await expect(add.getByRole("button", { name: "Fill from website" })).toBeDisabled();
  await website.fill("https://example.test/hall");
  await expect(add.getByRole("button", { name: "Fill from website" })).toBeEnabled();
  // Or fill it all in by hand: the typed page is saved as the source page.
  await add.getByLabel(/^Name/).fill("By hand hall");
  await add.getByRole("button", { name: "Save", exact: true }).click();
  await expect(add).toBeHidden();
  const saved = await withSuperuser(
    async (db) =>
      (await db.query("select source_url from public.candidates where wedding_id=$1", [wedding]))
        .rows[0],
  );
  expect(saved.source_url).toBe("https://example.test/hall");

  // Edit: same field and button, plus the photo and category; old free text can be removed.
  const id = await venue(owner, wedding, {
    p_location: "Down the old mill lane",
    p_address_original: "Down the old mill lane",
    p_address_review_reason: "not_found",
  });
  await page.goto(`/app/${wedding}/discover/${id}`);
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  await openSections(page.getByRole("dialog"));
  const edit = page.getByRole("dialog", { name: /Edit Hill House/ });
  await expect(edit.getByRole("group", { name: "Fill in from their website" })).toContainText(
    "we fill only empty fields",
  );
  await expect(edit.getByRole("button", { name: "Fill from website" })).toBeVisible();
  await expect(edit.getByLabel("Upload a photo")).toBeVisible();
  await expect(edit.getByLabel("Category", { exact: true })).toBeVisible();
  await edit.getByLabel("Remove this old location text").check();
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText("Check location")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Details" }).getByTestId("place-address"),
  ).toHaveText("Not entered yet");
});

test("a viewer can see regions but not change them; pages pass axe and reflow", async ({
  page,
}) => {
  const owner = await appUser("region-axe");
  const wedding = await createWedding(owner, { name: "Axe" });
  const { error } = await owner.client.rpc("create_region", {
    p_wedding: wedding,
    p_id: randomUUID(),
    p_name: "A region with a rather long name for small screens",
  });
  expect(error).toBeNull();
  await signInViaUi(page, owner);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/app/${wedding}/settings/regions`);
    await expect(page.getByTestId("regions")).toContainText("rather long name");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => `${width}: ${v.id}`)).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    // The picker open inside the Add a venue tray, too.
    await page.goto(`/app/${wedding}/discover/venues`);
    await page.getByRole("button", { name: "Add a venue" }).click();
    await openSections(page.getByRole("dialog"));
    const add = page.getByRole("dialog", { name: "Add a venue" });
    await picker(add, "Region").click();
    await expect(add.getByRole("listbox")).toBeVisible();
    const open = await new AxeBuilder({ page })
      .include("dialog[open]")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(open.violations.map((v) => `${width} open picker: ${v.id}`)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }

  const viewer = await appUser("region-viewer");
  await withSuperuser((db) =>
    db.query("insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')", [
      wedding,
      viewer.id,
    ]),
  );
  await page.context().clearCookies();
  await signInViaUi(page, viewer);
  await page.goto(`/app/${wedding}/settings/regions`);
  await expect(page.getByTestId("regions")).toContainText("rather long name");
  await expect(page.getByRole("button", { name: "Add a region" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Rename/ })).toHaveCount(0);
  // Old links to destinations land here.
  await page.goto(`/app/${wedding}/settings/destinations`);
  await expect(page).toHaveURL(/\/settings\/regions$/);
});
