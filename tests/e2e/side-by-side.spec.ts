import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  adminClient,
  anonClient,
  createWedding,
  localStack,
  type TestUser,
} from "../integration/helpers";

// Pick venues or vendors on their list and compare them side by side. Real app, real local stack.
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for side-by-side specs");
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

async function seed(owner: TestUser, wedding: string) {
  const mk = async (extra: Record<string, unknown>) => {
    const { data, error } = await owner.client.rpc("create_candidate", {
      p_wedding: wedding,
      ...extra,
    });
    if (error) throw error;
    return data as string;
  };
  const venue = (name: string, extra: Record<string, unknown> = {}) =>
    mk({ p_kind: "venue", p_category: "venue", p_name: name, ...extra });
  return {
    vineyard: await venue("Vineyard Estate", {
      p_location: "Napa",
      p_price_minor: 850000,
      p_price_basis: "total",
      p_seated_capacity: 180,
    }),
    coastal: await venue("Coastal Terrace", {
      p_location: "Napa",
      p_price_minor: 1200000,
      p_price_basis: "total",
      p_seated_capacity: 150,
    }),
    garden: await venue("Garden House", {
      p_location: "Napa",
      p_price_minor: 650000,
      p_price_basis: "total",
      p_seated_capacity: 120,
    }),
    barn: await venue("Mystery Barn"),
    loft: await venue("City Loft", { p_seated_capacity: 90 }),
    photographer: await mk({
      p_kind: "vendor",
      p_category: "photographer",
      p_name: "Lantern Photography",
      p_price_minor: 450000,
      p_price_basis: "total",
    }),
    florist: await mk({ p_kind: "vendor", p_category: "florist", p_name: "Wild Stems" }),
  };
}

async function noPageOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

const box = (page: Page, name: string) =>
  page.getByRole("checkbox", { name: `Select ${name}` }).first();

test("tick venues, the grey Compare button wakes up, and the picks sit side by side", async ({
  page,
}) => {
  const owner = await appUser("sbs-venues");
  const wedding = await createWedding(owner, { name: "Side by side" });
  const ids = await seed(owner, wedding);
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/discover/venues?layout=list`);

  const bar = page.getByRole("region", { name: "Selected venues" });
  const compare = bar.getByTestId("compare-button");
  await expect(compare).toBeDisabled();
  await expect(bar).toContainText(
    "Tick venues to compare 2 to 4 side by side or change several at once.",
  );
  await axe(page);

  await box(page, "Garden House").check();
  await expect(compare).toBeDisabled();
  await expect(bar).toContainText("Pick one more to compare.");
  await box(page, "Vineyard Estate").check();
  await expect(compare).toBeEnabled();
  await expect(compare).toHaveText("Compare 2");

  // Picks survive a filter, a view switch, and show by name in the bar.
  await page.getByLabel("Search").fill("Napa");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await page.waitForURL(/q=Napa/);
  await expect(box(page, "Garden House")).toBeChecked();
  await expect(bar).toContainText("2 venues selected.");
  await expect(bar).toContainText("Garden House · Vineyard Estate");
  await page.goto(`/app/${wedding}/discover/venues?layout=table`);
  await expect(box(page, "Vineyard Estate")).toBeChecked();
  await page.goto(`/app/${wedding}/discover/venues?layout=grid`);
  await expect(box(page, "Vineyard Estate")).toBeChecked();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/list-grid-1280.png`, fullPage: true });

  // More than four can be selected (for bulk edits), but Compare goes grey again.
  await box(page, "Coastal Terrace").check();
  await box(page, "Mystery Barn").check();
  await box(page, "City Loft").check();
  await expect(compare).toBeDisabled();
  await expect(bar).toContainText("Compare works with 2 to 4.");
  await box(page, "City Loft").uncheck();
  await box(page, "Coastal Terrace").uncheck();
  await expect(compare).toHaveText("Compare 3");

  await compare.click();
  await page.waitForURL(/\/discover\/venues\/compare\?/);
  await expect(page.getByRole("heading", { level: 1, name: "Compare venues" })).toBeVisible();
  const table = page.getByTestId("side-by-side-table");
  await expect(table.locator("thead").getByRole("columnheader")).toHaveText([
    /Garden House/,
    /Vineyard Estate/,
    /Mystery Barn/,
  ]);
  // Best marks rest on known values only; an unknown never wins or reads as zero.
  const priceRow = table
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: "Price" }) });
  await expect(priceRow.getByRole("cell").nth(0)).toContainText("Lowest price");
  await expect(priceRow.getByRole("cell").nth(1)).not.toContainText("Lowest price");
  await expect(priceRow.getByRole("cell").nth(2)).toHaveText("Not entered");
  const seatsRow = table
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: "Seated dinner" }) });
  await expect(seatsRow.getByRole("cell").nth(1)).toContainText("Most seats");
  await axe(page);
  await noPageOverflow(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/compare-1280.png`, fullPage: true });

  // Only differences: "Location" is Napa / Napa / unknown, so stays; "Ceremony" is unknown for all.
  const ceremony = table.getByRole("rowheader", { name: "Ceremony" });
  await expect(ceremony).toBeVisible();
  await page.getByRole("switch", { name: "Show only differences" }).click();
  await expect(ceremony).toBeHidden();
  await expect(table.getByRole("rowheader", { name: "Price" })).toBeVisible();

  // Phone: stacked, every value named, no sideways page scroll.
  await page.setViewportSize({ width: 320, height: 760 });
  await expect(table).toBeHidden();
  await expect(page.getByTestId("side-by-side-stack")).toContainText("Lowest price");
  await noPageOverflow(page);
  await axe(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/compare-320.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Removing a column keeps the rest; with one left, the page asks for another.
  await page.getByRole("link", { name: "Remove Mystery Barn from comparison" }).first().click();
  await expect(table.locator("thead").getByRole("columnheader")).toHaveCount(2);
  await page.getByRole("link", { name: "Remove Vineyard Estate from comparison" }).first().click();
  await expect(
    page.getByRole("heading", { name: "Pick one more venue to compare with Garden House" }),
  ).toBeVisible();

  // "Add or change" returns to the list with the remaining pick ticked.
  await page.getByRole("link", { name: "Add or change venues" }).click();
  await expect(box(page, "Garden House")).toBeChecked();
  await expect(box(page, "Vineyard Estate")).not.toBeChecked();
  expect(ids.garden).toBeTruthy();
});

test("vendors compare too, and say when they do different jobs", async ({ page }) => {
  const owner = await appUser("sbs-vendors");
  const wedding = await createWedding(owner, { name: "Vendors side by side" });
  await seed(owner, wedding);
  await signInViaUi(page, owner);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/app/${wedding}/discover/vendors`);
  const compare = page.getByTestId("compare-button");
  await expect(compare).toBeDisabled();
  await box(page, "Lantern Photography").check();
  await box(page, "Wild Stems").check();
  await noPageOverflow(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/vendors-list-390.png`, fullPage: false });
  await compare.click();
  await expect(page.getByRole("heading", { level: 1, name: "Compare vendors" })).toBeVisible();
  await expect(
    page.getByText(/These vendors do different jobs \(Photographer, Florist\)/),
  ).toBeVisible();
  // One price is too few to mark a lowest.
  await expect(page.getByTestId("side-by-side-stack")).not.toContainText("Lowest price");
  await noPageOverflow(page);
  await axe(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/vendors-compare-390.png`, fullPage: true });
});

test("with one saved vendor the tick box and grey Compare still show, and say what to do", async ({
  page,
}) => {
  const owner = await appUser("sbs-one");
  const wedding = await createWedding(owner, { name: "One vendor" });
  const { error } = await owner.client.rpc("create_candidate", {
    p_wedding: wedding,
    p_kind: "vendor",
    p_category: "florist",
    p_name: "Only Stems",
  });
  if (error) throw error;
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/discover/vendors`);
  const bar = page.getByRole("region", { name: "Selected vendors" });
  await expect(bar.getByTestId("compare-button")).toBeDisabled();
  await expect(bar).toContainText("Save another vendor to compare them side by side.");
  await box(page, "Only Stems").check();
  await expect(bar.getByTestId("compare-button")).toBeDisabled();
});

test("only this wedding's picks of the page's kind can be compared", async ({ page }) => {
  const owner = await appUser("sbs-scope");
  const wedding = await createWedding(owner, { name: "Mine" });
  const mine = await seed(owner, wedding);
  const stranger = await appUser("sbs-stranger");
  const theirs = await seed(stranger, await createWedding(stranger, { name: "Theirs" }));
  await signInViaUi(page, owner);

  const q = (list: string[]) => list.map((id) => `ids=${id}`).join("&");
  await page.goto(
    `/app/${wedding}/discover/venues/compare?${q([mine.garden, theirs.vineyard, mine.photographer, "junk"])}`,
  );
  // The other wedding's venue and this wedding's vendor are ignored, leaving one pick.
  await expect(
    page.getByRole("heading", { name: "Pick one more venue to compare with Garden House" }),
  ).toBeVisible();
  await expect(page.getByText("Vineyard Estate")).toHaveCount(0);
  await expect(page.getByText("Lantern Photography")).toHaveCount(0);
});
