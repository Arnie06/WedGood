import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  adminClient,
  anonClient,
  createWedding,
  localStack,
  type TestUser,
} from "../integration/helpers";

// Light and dark mode (ADR-041): a person's own choice in the app, the couple's choice on guest pages.
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for theme specs");
}
test.skip(!stackUp, "Local Supabase stack is not running (pnpm db:start)");

const password = "correct-horse-battery";
const LIGHT_CANVAS = "rgb(251, 249, 246)";
const DARK_CANVAS = "rgb(28, 25, 23)";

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

async function rpc<T>(user: TestUser, fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await user.client.rpc(fn, args);
  if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  return r.data as T;
}

const background = (target: Locator) =>
  target.evaluate((el) => getComputedStyle(el).backgroundColor);
const htmlTheme = (page: Page) => page.locator("html").getAttribute("data-theme");

async function publishedWedding() {
  const owner = await appUser("theme");
  const wedding = await createWedding(owner, { name: "Alex & Morgan" });
  const event = await rpc<string>(owner, "create_event", {
    p_wedding: wedding,
    p_event: { name: "Reception", kind: "reception", localDate: "2027-06-12" },
  });
  const guest = await rpc<string>(owner, "create_guest", {
    p_wedding: wedding,
    p_guest: { name: "Example Guest" },
  });
  const raw = randomBytes(32).toString("base64url");
  await rpc(owner, "create_invitations", {
    p_wedding: wedding,
    p_event_id: event,
    p_groups: [{ guestIds: [guest], householdId: null }],
    p_plus_one_quota: 0,
    p_expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    p_token_hashes: [createHash("sha256").update(raw).digest("hex")],
    p_idempotency_key: `key-${randomUUID()}`,
  });
  const version = await rpc<number>(owner, "save_site_draft", {
    p_wedding: wedding,
    p_expected_version: 0,
    p_draft: { template: "classic", title: "Alex & Morgan", faq: [], registry: [], events: [] },
  });
  const slug = `theme-${randomUUID().slice(0, 8)}`;
  await rpc(owner, "publish_site", {
    p_wedding: wedding,
    p_expected_version: version,
    p_slug: slug,
  });
  return { owner, wedding, slug, token: raw };
}

test.describe("in the app", () => {
  test.use({ colorScheme: "dark" });

  test("follows the device, switches from the header, remembers it and offers all three choices", async ({
    page,
  }) => {
    const owner = await appUser("theme-app");
    const wedding = await createWedding(owner, { name: "Alex & Morgan" });
    await signInViaUi(page, owner);
    await page.goto(`/app/${wedding}`);

    // Nothing saved: the device is dark, so the app is.
    expect(await htmlTheme(page)).toBe("system");
    await expect.poll(() => background(page.locator("body"))).toBe(DARK_CANVAS);

    // The header button flips what is showing now, and survives a reload.
    await page.getByRole("button", { name: "Switch to light mode" }).click();
    await expect.poll(() => background(page.locator("body"))).toBe(LIGHT_CANVAS);
    await page.reload();
    expect(await htmlTheme(page)).toBe("light");
    await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();

    // Display settings show the saved choice and apply a new one at once.
    await page.goto(`/app/${wedding}/settings/display`);
    await expect(page.getByRole("radio", { name: /^Light/ })).toBeChecked();
    await page.getByRole("radio", { name: /^Dark/ }).check();
    await expect(page.getByRole("status").filter({ hasText: "Appearance: Dark." })).toBeVisible();
    await expect.poll(() => background(page.locator("body"))).toBe(DARK_CANVAS);
    await expect(page.getByRole("button", { name: "Switch to light mode" })).toBeVisible();

    await page.getByRole("radio", { name: /^Match this device/ }).check();
    expect(await htmlTheme(page)).toBe("system");
    expect(await page.evaluate(() => localStorage.getItem("wg-theme"))).toBeNull();

    // Dark pages pass axe, contrast included.
    for (const path of ["", "/settings/display", "/website"]) {
      await page.goto(`/app/${wedding}${path}`);
      await expect.poll(() => background(page.locator("body"))).toBe(DARK_CANVAS);
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(axe.violations, `${path || "home"} in dark`).toEqual([]);
    }
  });

  test("fits a 320px header without page overflow", async ({ page }) => {
    const owner = await appUser("theme-narrow");
    const wedding = await createWedding(owner, { name: "Alex & Morgan" });
    await page.setViewportSize({ width: 320, height: 720 });
    await signInViaUi(page, owner);
    await page.goto(`/app/${wedding}`);
    const toggle = page.getByRole("button", { name: "Switch to light mode" });
    await expect(toggle).toBeVisible();
    const box = await toggle.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });
});

test.describe("guest pages", () => {
  test.use({ colorScheme: "dark" });

  test("stay light by default, whatever the visitor or member prefers, until the couple chooses", async ({
    page,
    browser,
  }) => {
    const { owner, wedding, slug, token } = await publishedWedding();
    await signInViaUi(page, owner);

    // The member has dark mode on for the app.
    await page.goto(`/app/${wedding}/settings/display`);
    await page.getByRole("radio", { name: /^Dark/ }).check();

    // The public page and RSVP link are still light: the couple hasn't chosen otherwise.
    const guest = await browser.newContext({ colorScheme: "dark" });
    const visitor = await guest.newPage();
    await visitor.goto(`/w/${slug}`);
    await expect(visitor.getByRole("heading", { name: "Alex & Morgan" })).toBeVisible();
    await expect.poll(() => background(visitor.locator("body [data-theme]"))).toBe(LIGHT_CANVAS);
    await visitor.goto(`/rsvp/${token}`);
    await expect.poll(() => background(visitor.locator("body [data-theme]"))).toBe(LIGHT_CANVAS);

    // The owner's preview is light too, inside their dark app.
    await page.goto(`/app/${wedding}/website/preview`);
    await expect.poll(() => background(page.locator("body"))).toBe(DARK_CANVAS);
    await expect.poll(() => background(page.locator("main [data-theme]"))).toBe(LIGHT_CANVAS);

    // The owner chooses dark for guests; it applies at once, without republishing.
    await page.goto(`/app/${wedding}/website`);
    const card = page.getByRole("region", { name: "Appearance for guests" });
    await expect(card.getByRole("radio", { name: /^Light/ })).toBeChecked();
    await card.getByRole("radio", { name: /^Dark/ }).check();
    await card.getByRole("button", { name: "Save appearance" }).click();
    await expect(card.getByText("Saved. Guest pages now use: Dark.")).toBeVisible();

    await visitor.goto(`/w/${slug}`);
    await expect.poll(() => background(visitor.locator("body [data-theme]"))).toBe(DARK_CANVAS);
    expect(await htmlTheme(visitor)).toBe("dark");
    const axe = await new AxeBuilder({ page: visitor })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(axe.violations, "public site in dark").toEqual([]);
    await visitor.goto(`/rsvp/${token}`);
    await expect.poll(() => background(visitor.locator("body [data-theme]"))).toBe(DARK_CANVAS);

    // "Match each guest's device" follows the visitor's setting.
    await card.getByRole("radio", { name: /^Match each guest/ }).check();
    await card.getByRole("button", { name: "Save appearance" }).click();
    await expect(card.getByText(/Guest pages now use: Match/)).toBeVisible();
    const lightGuest = await browser.newContext({ colorScheme: "light" });
    const lightVisitor = await lightGuest.newPage();
    await lightVisitor.goto(`/w/${slug}`);
    await expect
      .poll(() => background(lightVisitor.locator("body [data-theme]")))
      .toBe(LIGHT_CANVAS);
    await visitor.goto(`/w/${slug}`);
    await expect.poll(() => background(visitor.locator("body [data-theme]"))).toBe(DARK_CANVAS);

    await guest.close();
    await lightGuest.close();
  });

  test("only owners and partners can change the guest look", async ({ page }) => {
    const { wedding } = await publishedWedding();
    const editor = await appUser("theme-editor");
    const admin = adminClient();
    const added = await admin
      .from("memberships")
      .insert({ wedding_id: wedding, user_id: editor.id, role: "editor" });
    if (added.error) throw added.error;
    // Editors need Guests and Plan to open the website page at all; without site.publish they
    // see the current look but no form.
    await signInViaUi(page, editor);
    await page.goto(`/app/${wedding}/website`);
    await expect(page.getByRole("button", { name: "Save appearance" })).toHaveCount(0);
  });
});
