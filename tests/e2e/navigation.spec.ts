import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { pick, openSections } from "./pick";
import { adminClient, anonClient, createWedding, localStack } from "../integration/helpers";

// Drives the real app against the real local Supabase stack (see membership.spec.ts).
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for navigation specs");
}
test.skip(!stackUp, "Local Supabase stack is not running (pnpm db:start)");

const password = "correct-horse-battery";

async function ownerWithWorkspace(label: string) {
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
  const wedding = await createWedding({ id: data.user.id, email, client }, { name: "Nav, Test" });
  return { email, wedding };
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

test("the mobile section bar opens five sections in order and Home returns to the dashboard", async ({
  page,
}) => {
  const { email, wedding } = await ownerWithWorkspace("nav");
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, email);
  await page.goto(`/app/${wedding}`);

  const nav = page.getByRole("navigation", { name: "Workspace" });
  const phases = ["Vendors", "Plan", "Guests", "Money", "Share"];
  await expect(nav.getByRole("link")).toHaveText(phases);
  for (const label of phases) {
    const phase = nav.getByRole("link", { name: label, exact: true });
    await phase.click();
    await expect(phase).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1, name: label, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Coordinator handoffs" })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(`/app/${wedding}`);
});

test("section pages reflow at five widths and pass axe on mobile and desktop", async ({
  page,
}, info) => {
  const { email, wedding } = await ownerWithWorkspace("nav-a11y");
  await signIn(page, email);
  for (const width of [320, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["vendors", "plan/overview", "guests/overview", "money", "share"]) {
      await page.goto(`/app/${wedding}/${path}`);
      if (width === 320 || width === 1280) {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations, path).toEqual([]);
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
      if (path === "plan/overview" || (path === "money" && (width === 320 || width === 1280))) {
        await page.screenshot({ path: info.outputPath(`${path.replace("/", "-")}-${width}.png`) });
      }
    }
  }
});

test("landing offers sign-up and sign-in and no longer says accounts are closed", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText(/accounts aren't open/i)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Create account" })).toHaveAttribute(
    "href",
    "/sign-up",
  );
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
});

test("the rail and mobile section menu show ordered subpages with breadcrumbs", async ({
  page,
}) => {
  const { email, wedding } = await ownerWithWorkspace("nav-sections");
  await signIn(page, email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/app/${wedding}`);
  const rail = page.getByRole("navigation", { name: "Workspace" });
  const toggle = rail.getByRole("button", { name: "Vendors pages" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await rail.getByRole("link").allTextContents()).toEqual([
    "Home",
    "Vendors",
    "Venues",
    "Vendor list",
    "Compare quotes",
    "Mood boards",
    "All saved",
    "Plan",
    "Guests",
    "Money",
    "Share",
    "Settings",
  ]);
  await rail.getByRole("link", { name: "Venues", exact: true }).click();
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("listitem")).toHaveText(["Home", "Vendors", "Venues"]);
  await expect(rail.getByRole("link", { name: "Venues", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );

  for (const [old, now] of [
    ["prospect", "vendors"],
    ["prepare", "vendors"],
    ["prepare?weights=1", "vendors?weights=1"],
    ["promote", "guests/overview"],
    ["package", "share"],
    ["pay", "money"],
  ]) {
    await page.goto(`/app/${wedding}/${old}`);
    await expect(page).toHaveURL(`/app/${wedding}/${now}`);
  }
  await page.goto(`/app/${wedding}/more`);
  await expect(page).toHaveURL(`/app/${wedding}`);
  await page.goto(`/app/${wedding}/discover/venues`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("summary").filter({ hasText: "Vendors pages" }).click();
  const mobile = page.getByRole("navigation", { name: "Vendors pages" });
  await mobile.getByRole("link", { name: "Vendor list", exact: true }).click();
  await expect(crumbs.getByRole("listitem")).toHaveText(["Home", "Vendors", "Vendor list"]);
  await expect(mobile).toBeHidden();
});

test("Vendors saves preferences and saved venues explain fit using the saved criteria", async ({
  page,
}) => {
  const { email, wedding } = await ownerWithWorkspace("planning-preferences");
  await signIn(page, email);
  await page.goto(`/app/${wedding}/vendors`);
  await page.getByRole("button", { name: "Set preferences" }).click();
  const form = page.getByRole("dialog", { name: "Planning preferences" });
  await form.getByLabel("Preferred regions").fill("Sonoma\nSanta Barbara");
  await expect(form.getByLabel("Style and atmosphere")).toHaveCount(0);
  await expect(form.getByLabel("Venue and vendor requirements")).toHaveCount(0);
  await form.getByLabel("Priorities and non-negotiables").fill("Garden dinner");
  await form.getByLabel("Maximum travel time").fill("900");
  await form.getByRole("button", { name: "Save preferences" }).click();
  await expect(form.getByText("Enter a whole number from 1 to 720.")).toBeVisible();
  await form.getByLabel("Maximum travel time").fill("90");
  await form.getByRole("button", { name: "Save preferences" }).click();
  await expect(form).toBeHidden();
  await page.reload();
  await expect(page.getByText("Garden dinner")).toBeVisible();
  await expect(page.getByText("Up to 90 minutes")).toBeVisible();

  await page.goto(`/app/${wedding}/discover/venues`);
  await page.getByRole("button", { name: "Add a venue" }).click();
  await openSections(page.getByRole("dialog"));
  const venue = page.getByRole("dialog", { name: "Add a venue" });
  await venue.getByLabel(/^Name/).fill("Garden venue");
  await venue.getByLabel(/^City or town/).fill("Sonoma");
  await pick(venue, "Country", "United States");
  await pick(venue, "State", "California");
  await venue.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("100% match · 1 of 1 checks known")).toBeVisible();
  await page.getByText("100% match · 1 of 1 checks known").click();
  await expect(
    page.getByText("Saved location or region includes a preferred region"),
  ).toBeVisible();
});

test("documents has no standalone page or navigation entry", async ({ page }) => {
  const { email, wedding } = await ownerWithWorkspace("nav-documents");
  await signIn(page, email);
  for (const path of ["plan/overview", "money", "share"]) {
    await page.goto(`/app/${wedding}/${path}`);
    await expect(page.getByRole("link", { name: "Documents", exact: true })).toHaveCount(0);
  }
  const response = await page.goto(`/app/${wedding}/plan/documents`);
  expect(response?.status()).toBe(404);
});

test("checklist is in Plan, guest tools in Guests, and wedding details in Settings", async ({
  page,
}) => {
  const { email, wedding } = await ownerWithWorkspace("nav-settings");
  await signIn(page, email);
  const base = `/app/${wedding}`;
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${base}/plan/overview`);
    const tools = page.getByRole("list", { name: "Plan tools" });
    await expect(tools.getByRole("link", { name: /Checklist/ })).toBeVisible();
    await expect(tools.getByRole("link", { name: /Wedding details/ })).toHaveCount(0);
    await page.goto(`${base}/guests/overview`);
    const guestTools = page.getByRole("list", { name: "Guests tools" });
    for (const name of [/Guest list/, /Invitations & RSVPs/, /Seating/, /Meals/]) {
      await expect(guestTools.getByRole("link", { name })).toBeVisible();
    }
    if (width < 1024) {
      await page.getByRole("banner").getByRole("link", { name: "Settings" }).click();
    } else {
      await page
        .getByRole("navigation", { name: "Workspace" })
        .getByRole("link", { name: "Settings", exact: true })
        .click();
    }
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    const settings = page.getByRole("list", { name: "Settings tools" });
    await expect(settings.getByRole("link", { name: /Wedding details/ })).toBeVisible();
    await settings.getByRole("link", { name: /People & access/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "People and access" })).toBeVisible();
    await page.goto(`${base}/plan`);
    await expect(
      page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Plan" }),
    ).toBeVisible();
  }
});
