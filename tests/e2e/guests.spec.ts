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
  throw new Error("CI must provide the local Supabase stack for guest specs");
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

async function signInViaUi(page: Page, user: { email: string }) {
  await page.goto("/sign-in");
  await page.getByLabel(/^Email/).fill(user.email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

async function guestNames(wedding: string): Promise<string[]> {
  return withSuperuser(async (db) =>
    (
      await db.query<{ full_name: string }>(
        "select full_name from public.guests where wedding_id=$1 order by full_name",
        [wedding],
      )
    ).rows.map((r) => r.full_name),
  );
}

async function householdOf(wedding: string, name: string): Promise<string | null> {
  return withSuperuser(
    async (db) =>
      (
        await db.query<{ name: string | null }>(
          "select h.name from public.guests g left join public.households h on h.id = g.household_id where g.wedding_id=$1 and g.full_name=$2",
          [wedding, name],
        )
      ).rows[0]?.name ?? null,
  );
}

async function dietaryOf(wedding: string, name: string): Promise<string | null> {
  return withSuperuser(
    async (db) =>
      (
        await db.query<{ dietary: string | null }>(
          "select d.dietary from public.guests g join public.guest_private_details d on d.guest_id = g.id where g.wedding_id=$1 and g.full_name=$2",
          [wedding, name],
        )
      ).rows[0]?.dietary ?? null,
  );
}

async function seedGuests(owner: TestUser, wedding: string, rows: Record<string, unknown>[]) {
  const r = await owner.client.rpc("commit_guest_import", {
    p_wedding: wedding,
    p_rows: rows,
    p_idempotency_key: `seed-${randomUUID()}`,
  });
  if (r.error) throw new Error(r.error.message);
}

test("adds multiple guests to a household and preserves a guest needing correction", async ({
  page,
}) => {
  const owner = await appUser("guest-multiple");
  const wedding = await createWedding(owner, { name: "Guests" });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests`);
  await page.getByRole("button", { name: "Add a guest" }).click();
  await page.getByLabel("Household (optional)").fill("Example household");
  const first = page.getByRole("group", { name: "Guest 1" });
  await first.getByLabel(/^Name/).fill("Alex Example");
  await first.getByRole("button", { name: "Alex Example" }).click();
  await expect(first.getByLabel(/^Name/)).toBeHidden();
  await expect(first.getByRole("button", { name: "Alex Example" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.getByRole("button", { name: "Add another guest" }).click();
  const second = page.getByRole("group", { name: "Guest 2" });
  await second.getByLabel(/^Name/).fill("Sam Example");
  const ageBox = await second.getByLabel("Adult or child").boundingBox();
  const tagsBox = await second.getByLabel("Tags").boundingBox();
  expect(ageBox).not.toBeNull();
  expect(tagsBox).not.toBeNull();
  expect(ageBox?.y).toBe(tagsBox?.y);
  await second.getByLabel("Email").fill("invalid");
  await page.getByRole("button", { name: "Add 2 guests" }).click();
  await expect(
    page.getByText("1 saved. Check the remaining guest card and try again."),
  ).toBeVisible();
  await expect(page.getByLabel(/^Name/)).toHaveValue("Sam Example");
  await page.getByLabel("Email", { exact: true }).fill("sam@example.test");
  await page.getByRole("button", { name: "Add guest" }).click();
  await expect(page.getByText("1 guest added.")).toBeVisible();
  expect(await guestNames(wedding)).toEqual(["Alex Example", "Sam Example"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Example household" })).toBeVisible();
});

test("add a guest, find it, edit it with private details, archive and restore it", async ({
  page,
}) => {
  const owner = await appUser("guest-flow");
  const wedding = await createWedding(owner, { name: "Guests" });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByRole("heading", { level: 1, name: "Guest list" })).toBeVisible();
  await expect(page.getByText("No guests yet")).toBeVisible();

  await page.getByRole("button", { name: "Add a guest" }).click();
  await page.getByLabel(/^Name/).fill("Ada Example");
  await page.getByLabel("Household", { exact: false }).fill("The Examples");
  await page.getByLabel("Tags").fill("Family, College");
  await page.getByRole("button", { name: "Add guest" }).click();
  await expect(page.getByText("1 guest added.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Ada Example" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The Examples" })).toBeVisible();
  await page.getByRole("button", { name: "Add a guest" }).click();

  // Validation keeps what was typed and says what is wrong.
  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await page.getByLabel(/^Name/).fill("Bad Email");
  await page.getByRole("button", { name: "Add guest" }).click();
  await expect(page.getByText("That email address doesn't look right.")).toBeVisible();
  await expect(page.getByLabel(/^Name/)).toHaveValue("Bad Email");
  expect(await guestNames(wedding)).toEqual(["Ada Example"]);

  // The sheet is modal; close it to reach the list behind it.
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Ada Example" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ada Example" })).toBeVisible();
  await page.getByRole("button", { name: "Edit guest" }).click();
  const tray = page.getByRole("dialog", { name: "Edit guest" });
  await tray.getByText("Details", { exact: true }).click();
  await tray.getByRole("textbox", { name: "Dietary needs or allergies" }).fill("Vegetarian");
  await tray.getByLabel("Phone").fill("+1 555 010 2000");
  await tray.getByRole("button", { name: "Save guest" }).click();
  await expect(tray).toBeHidden();
  await expect(page.getByText("Saved.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Vegetarian")).toBeVisible();
  await expect(page.getByText("+1 555 010 2000")).toBeVisible();

  // Remove sits beside Save in Edit guest and asks once more before removing.
  await page.getByRole("button", { name: "Edit guest" }).click();
  await tray.getByRole("button", { name: "Remove guest" }).click();
  await tray.getByRole("button", { name: "Cancel" }).click();
  await expect(tray.getByRole("button", { name: "Remove guest" })).toBeFocused();
  await tray.getByRole("button", { name: "Remove guest" }).click();
  await tray.getByRole("button", { name: "Yes, remove guest" }).click();
  await expect(tray).toBeHidden();
  await expect(page.getByRole("button", { name: "Restore this guest" })).toBeVisible();
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByText("No guests yet")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ada Example" })).toHaveCount(0);
  await page.getByRole("link", { name: /View 1 archived guest/ }).click();
  await page.getByRole("link", { name: "Ada Example" }).click();
  await page.getByRole("button", { name: "Restore this guest" }).click();
  await page.getByRole("button", { name: "Restore Ada Example" }).click();
  await expect(page.getByRole("button", { name: "Edit guest" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Restore this guest" })).toHaveCount(0);
});

test("import a CSV: mapping, preview, duplicates, formulas stay text, export is safe", async ({
  page,
}) => {
  const owner = await appUser("guest-import");
  const wedding = await createWedding(owner, { name: "Import" });
  await seedGuests(owner, wedding, [{ name: "Existing Person", email: "existing@example.test" }]);
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests/import`);

  const csv = [
    "Guest,E-mail,Party,Allergies,Mobile",
    'Cleo One,cleo@example.test,The Ones,"Nuts, shellfish",+1 555 010 3000',
    "Dan One,,the ones,,",
    '"=HYPERLINK(""http://example.test"")",,,,',
    "Existing Person,,,,",
    ",no-name@example.test,,,",
    "Eve Bad,not-an-email,,,",
  ].join("\n");
  await page.getByLabel(/^CSV file/).setInputFiles({
    name: "guests.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("0");
  await expect(page.getByLabel("Household")).toHaveValue("2");
  await expect(page.getByText("3 ready · 1 possible duplicates · 2 need fixing")).toBeVisible();
  await expect(page.getByText("Looks like a guest already on your list")).toBeVisible();
  await expect(page.getByText("Email: That email address doesn't look right.")).toBeVisible();

  // Nothing is stored yet, and importing needs the consent confirmation.
  expect(await guestNames(wedding)).toEqual(["Existing Person"]);
  const importButton = page.getByRole("button", { name: "Import 3 guests" });
  await expect(importButton).toBeDisabled();
  await page.getByLabel(/I have these guests/).check();
  await importButton.click();
  await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();
  await expect(page.getByText(/Added 3 guests\./)).toBeVisible();
  expect(await guestNames(wedding)).toEqual([
    "=HYPERLINK(" + '"http://example.test")',
    "Cleo One",
    "Dan One",
    "Existing Person",
  ]);
  const households = await withSuperuser(
    async (db) =>
      (
        await db.query("select count(*)::int as n from public.households where wedding_id=$1", [
          wedding,
        ])
      ).rows[0].n,
  );
  expect(households).toBe(1);

  // The formula is shown as inert text.
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByRole("link", { name: /HYPERLINK/ })).toBeVisible();

  // Export: formulas are neutralized, private details and addresses are not included.
  const res = await page.request.get(`/app/${wedding}/guests/export`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect(res.headers()["content-disposition"]).toContain("attachment");
  const body = await res.text();
  expect(body).toContain("'=HYPERLINK");
  expect(body).not.toMatch(/(^|[\r\n,])"?=HYPERLINK/);
  expect(body).not.toContain("shellfish");
  expect(body).toContain("Cleo One");
});

test("search and filters narrow the list on a phone", async ({ page }) => {
  const owner = await appUser("guest-filter");
  const wedding = await createWedding(owner, { name: "Filter" });
  await seedGuests(owner, wedding, [
    { name: "Ada Adult", age_group: "adult", tags: ["Family"] },
    { name: "Kit Child", age_group: "child", tags: ["Family"] },
    { name: "Bo Friend", age_group: "adult", tags: ["Friends"] },
  ]);
  await page.setViewportSize({ width: 320, height: 800 });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByText("Showing 3 guests.")).toBeVisible();
  await page.getByLabel("Search by name or email").fill("kit");
  await expect(page.getByText("Showing 1 guest that match.")).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByText("Showing 3 guests.")).toBeVisible();
  await page.getByRole("search").getByLabel("Tag").selectOption("Family");
  await page.getByRole("search").getByLabel("Adult or child").selectOption("adult");
  await expect(page.getByText("Showing 1 guest that match.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ada Adult" })).toBeVisible();
});

test("viewer and outsider cannot see guests or export them", async ({ page, browser }) => {
  const owner = await appUser("guest-owner");
  const wedding = await createWedding(owner, { name: "Private" });
  await seedGuests(owner, wedding, [{ name: "Private Pat", dietary: "Secret allergy" }]);
  const viewer = await appUser("guest-viewer");
  await withSuperuser((db) =>
    db.query("insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')", [
      wedding,
      viewer.id,
    ]),
  );
  await signInViaUi(page, viewer);
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByText(/limited to the workspace owner and partner/)).toBeVisible();
  await expect(page.getByText("Private Pat")).toHaveCount(0);
  expect((await page.request.get(`/app/${wedding}/guests/export`)).status()).toBe(404);
  const imp = await page.goto(`/app/${wedding}/guests/import`);
  await expect(page.getByText(/limited to the workspace owner and partner/)).toBeVisible();
  expect(imp?.status()).toBe(200);
  await expect(page.getByLabel(/^CSV file/)).toHaveCount(0);

  const ctx = await browser.newContext();
  const outsider = await appUser("guest-outsider");
  const op = await ctx.newPage();
  await signInViaUi(op, outsider);
  expect((await op.goto(`/app/${wedding}/guests`))?.status()).toBe(404);
  expect((await op.request.get(`/app/${wedding}/guests/export`)).status()).toBe(404);
  await ctx.close();
});

test("guest pages pass axe and reflow at 320px and 1280px", async ({ page }) => {
  const owner = await appUser("guest-a11y");
  const wedding = await createWedding(owner, { name: "A11y" });
  await seedGuests(owner, wedding, [
    {
      name: "A guest with a very long name that has to wrap neatly on a narrow phone screen",
      household: "A household name that is also fairly long to check wrapping",
      email: "long.address.for.testing@example.test",
      tags: ["Family", "College friends"],
      age_group: "adult",
    },
    { name: "Second Guest" },
  ]);
  const first = await withSuperuser(
    async (db) =>
      (
        await db.query(
          "select id from public.guests where wedding_id=$1 order by full_name limit 1",
          [wedding],
        )
      ).rows[0].id as string,
  );
  await signInViaUi(page, owner);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["guests", `/app/${wedding}/guests`],
      ["guest-detail", `/app/${wedding}/guests/${first}`],
      ["guest-import", `/app/${wedding}/guests/import`],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (name === "guest-import") {
        await page.getByLabel(/^CSV file/).setInputFiles({
          name: "g.csv",
          mimeType: "text/csv",
          buffer: Buffer.from("Name,Email\nNew Person,new@example.test\nBad,nope\n"),
        });
        await expect(page.getByRole("heading", { name: "Review before importing" })).toBeVisible();
      }
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((x) => `${name}@${width}: ${x.id}`)).toEqual([]);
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

test("removing an extra guest card keeps the other entry", async ({ page }) => {
  const owner = await appUser("guest-cards");
  const wedding = await createWedding(owner, { name: "Guests" });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests`);
  await page.getByRole("button", { name: "Add a guest" }).click();
  await page.getByLabel(/^Name/).fill("Quinn Example");
  await page.getByRole("button", { name: "Add another guest" }).click();
  await page.getByRole("button", { name: "Remove guest 2" }).click();
  await expect(page.getByLabel(/^Name/)).toHaveValue("Quinn Example");
  await page.getByRole("button", { name: "Add guest" }).click();
  await expect(page.getByText("1 guest added.")).toBeVisible();
  expect(await guestNames(wedding)).toEqual(["Quinn Example"]);
});

test("filters apply as you type, with no apply button", async ({ page }) => {
  const owner = await appUser("guest-filter");
  const wedding = await createWedding(owner, { name: "Filter Guests" });
  await seedGuests(owner, wedding, [{ name: "Ada Adult" }, { name: "Kit Child" }]);
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByRole("button", { name: "Apply filters" })).toHaveCount(0);
  await page.getByLabel("Search by name or email").fill("kit");
  await expect(page.getByText("Showing 1 guest that match.")).toBeVisible();
  await expect(page.getByLabel("Search by name or email")).toBeFocused();
  await page.getByLabel("Search by name or email").fill("");
  await expect(page.getByText("Showing 2 guests.")).toBeVisible();
});

test("each guest row has a three-dot menu with Edit and Delete", async ({ page }) => {
  const owner = await appUser("guest-menu");
  const wedding = await createWedding(owner, { name: "Menu Wedding" });
  await seedGuests(owner, wedding, [
    { name: "Ada Example", dietary: "Shellfish allergy" },
    { name: "Bo Example" },
  ]);
  await signInViaUi(page, owner);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/app/${wedding}/guests`);
  await expect(page.getByTestId("guest-row")).toHaveCount(2);

  // Escape closes the menu and puts focus back on its button.
  const adaButton = page.getByRole("button", { name: "More actions for Ada Example" });
  await adaButton.click();
  await expect(adaButton).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(adaButton).toBeFocused();

  // Edit slides the sheet out in place (no page change). Details start collapsed, with the guest's
  // private notes loaded inside; the household can be set and then cleared.
  const listUrl = page.url();
  await adaButton.click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit guest" });
  await expect(edit).toBeVisible();
  expect(page.url()).toBe(listUrl);
  await expect(edit.getByLabel(/^Name/)).toHaveValue("Ada Example");
  const diet = edit.getByRole("textbox", { name: "Dietary needs or allergies" });
  await expect(diet).toBeHidden();
  await page.screenshot({ path: "test-results/screenshots/390/guest-edit-sheet.png" });
  await edit.getByText("Details", { exact: true }).click();
  await expect(diet).toContainText("Shellfish allergy");
  await edit.getByLabel(/^Household/).fill("The Examples");
  await edit.getByRole("button", { name: "Save guest" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole("heading", { name: "The Examples" })).toBeVisible();
  expect(await householdOf(wedding, "Ada Example")).toBe("The Examples");
  // Private notes survive an edit that did not touch them, and clearing the household takes them out.
  await adaButton.click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(edit.getByLabel(/^Household/)).toHaveValue("The Examples");
  await edit.getByLabel(/^Household/).fill("");
  await edit.getByRole("button", { name: "Save guest" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole("heading", { name: "The Examples" })).toHaveCount(0);
  expect(await householdOf(wedding, "Ada Example")).toBeNull();
  expect(await dietaryOf(wedding, "Ada Example")).toBe("Shellfish allergy");

  // Delete asks first; Cancel changes nothing.
  const boButton = page.getByRole("button", { name: "More actions for Bo Example" });
  await boButton.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Bo Example?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(await guestNames(wedding)).toEqual(["Ada Example", "Bo Example"]);
  await expect(page.getByTestId("guest-row")).toHaveCount(2);

  // Confirming takes them off the list but keeps the record, restorable from Archived guests.
  await boButton.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete Bo Example" }).click();
  await expect(page.getByTestId("guest-row")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Bo Example" })).toHaveCount(0);
  const archived = await withSuperuser(async (db) =>
    (
      await db.query<{ archived_at: string | null }>(
        "select archived_at from public.guests where wedding_id=$1 and full_name='Bo Example'",
        [wedding],
      )
    ).rows.map((r) => r.archived_at !== null),
  );
  expect(archived).toEqual([true]);
  await page.goto(`/app/${wedding}/guests?view=archived`);
  await expect(page.getByRole("link", { name: "Bo Example" })).toBeVisible();
  // Archived guests are restored from their page, so their rows have no menu.
  await expect(page.getByRole("button", { name: /More actions for/ })).toHaveCount(0);
});

test("the row menu passes axe and fits at 320, 390 and 1280 with the menu open", async ({
  page,
}) => {
  const owner = await appUser("guest-menu-a11y");
  const wedding = await createWedding(owner, { name: "Menu A11y" });
  await seedGuests(owner, wedding, [
    { name: "Ada Example", email: "ada.with.a.very.long.address@example.test" },
    { name: "A Guest With An Extremely Long Name That Should Wrap Without Pushing The Menu" },
  ]);
  await signInViaUi(page, owner);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/app/${wedding}/guests`);
    await page.getByRole("button", { name: "More actions for Ada Example" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((x) => `guest-menu@${width}: ${x.id}`)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `guest-menu@${width} overflow`).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `test-results/screenshots/${width}/guest-row-menu.png`,
      fullPage: true,
    });
  }
});

test("household information saves separately in add and edit guest trays", async ({ page }) => {
  const owner = await appUser("household-trays");
  const wedding = await createWedding(owner, { name: "Households" });
  await signInViaUi(page, owner);
  await page.goto(`/app/${wedding}/guests`);
  await page.getByRole("button", { name: "Add a guest" }).click();
  let tray = page.getByRole("dialog", { name: "Add a guest" });
  await tray.getByLabel(/^Name/).fill("Alex Example");
  await tray.getByLabel("Household (optional)").fill("Examples");
  await tray.getByRole("button", { name: "Add household information" }).click();
  await expect(tray.getByLabel("Household name")).toBeFocused();
  await tray.getByLabel("Mailing address").fill("123 Example Lane");
  await tray.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(tray.getByLabel(/^Name/)).toHaveValue("Alex Example");
  await tray.getByRole("button", { name: "Add household information" }).click();
  await expect(tray.getByLabel("Mailing address")).toHaveValue("");
  await tray.getByLabel("Mailing address").fill("123 Example Lane");
  await tray.getByRole("button", { name: "Save household", exact: true }).click();
  await expect(tray.getByText("Household saved.")).toBeVisible();
  await expect(tray.getByRole("button", { name: "Edit household", exact: true })).toBeFocused();
  expect(await guestNames(wedding)).toEqual([]);
  await expect(tray.getByLabel(/^Name/)).toHaveValue("Alex Example");
  await tray.getByRole("button", { name: "Add guest", exact: true }).click();
  await expect(tray.getByText("1 guest added.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Alex Example", exact: true }).click();
  await page.getByRole("button", { name: "Edit guest", exact: true }).click();
  tray = page.getByRole("dialog", { name: "Edit guest" });
  await tray.getByLabel("Phone").fill("555 010 2000");
  await tray.getByRole("button", { name: "Edit household", exact: true }).click();
  await expect(tray.getByLabel("Mailing address")).toHaveValue("123 Example Lane");
  await tray.getByRole("button", { name: "Save guest", exact: true }).click();
  await expect(tray).toBeVisible();
  await expect(tray.getByLabel("Mailing address")).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(tray.getByLabel("Mailing address")).toBeVisible();
    await tray.getByText("Household (optional)", { exact: true }).scrollIntoViewIfNeeded();
    const action = await tray
      .getByRole("button", { name: "Edit household", exact: true })
      .boundingBox();
    const input = await tray.getByLabel("Household (optional)").boundingBox();
    const label = await tray.getByText("Household (optional)", { exact: true }).boundingBox();
    expect(action).not.toBeNull();
    expect(input).not.toBeNull();
    expect(label).not.toBeNull();
    if (action && input && label) {
      expect(Math.abs(action.x + action.width - input.x - input.width)).toBeLessThan(1);
      expect(Math.abs(action.y + action.height / 2 - label.y - label.height / 2)).toBeLessThan(1);
    }
    const fits = await tray.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth);
    expect(fits).toBe(true);
    await tray.screenshot({ path: `/tmp/wedgood-household-${width}.png` });
  }
  await tray.getByLabel("Household name").fill("");
  await tray.getByRole("button", { name: "Save household", exact: true }).click();
  await expect(tray.getByText("Add a household name.", { exact: true })).toBeVisible();
  await tray.getByLabel("Household name").fill("Renamed Examples");
  await tray.getByRole("button", { name: "Save household", exact: true }).click();
  await expect(tray.getByText("Household saved.")).toBeVisible();
  await expect(tray.getByLabel("Household (optional)")).toHaveValue("Renamed Examples");
  await expect(tray.getByLabel("Phone")).toHaveValue("555 010 2000");
  await tray.getByRole("button", { name: "Save guest", exact: true }).click();
  await expect(tray).toBeHidden();
  await page.reload();
  await expect(page.getByText("Renamed Examples", { exact: true }).first()).toBeVisible();
});
