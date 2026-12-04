import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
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
  throw new Error("CI must provide the local Supabase stack for design specs");
}
test.skip(!stackUp, "Local Supabase stack is not running (pnpm db:start)");

const password = "correct-horse-battery";
// A real 1x1 PNG so the browser can decode it.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");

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
  await page.waitForURL((url) =>
    next ? url.pathname === next : !url.pathname.startsWith("/sign-in"),
  );
}

async function rpc<T>(user: TestUser, fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await user.client.rpc(fn, args);
  if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  return r.data as T;
}

async function seedImage(owner: TestUser, wedding: string, board: string, title: string) {
  const id = await rpc<string>(owner, "create_design_image_intent", {
    p_wedding: wedding,
    p_board: board,
    p_title: title,
    p_rights: "own",
    p_mime: "image/png",
    p_bytes: PNG.byteLength,
  });
  await adminClient().storage.from("wedding-design").upload(`${wedding}/${id}`, PNG, {
    contentType: "image/png",
  });
  await adminClient().rpc("complete_design_image", {
    p_item: id,
    p_checksum: createHash("sha256").update(PNG).digest("hex"),
    p_bytes: PNG.byteLength,
  });
  return id;
}

async function titles(page: Page): Promise<string[]> {
  return page.locator("article h2").allTextContents();
}

test("build a board: palette, link, note, image, favourite, reorder, edit and remove", async ({
  page,
}) => {
  const owner = await appUser("design-flow");
  const wedding = await createWedding(owner, { name: "Design" });
  await rpc(owner, "create_candidate", {
    p_wedding: wedding,
    p_kind: "vendor",
    p_category: "florist",
    p_name: "Petal Co",
  });
  await signInViaUi(page, owner, `/app/${wedding}/design`);
  await expect(page.getByRole("heading", { level: 1, name: "Mood boards" })).toBeVisible();
  await expect(page.getByText("No boards yet")).toBeVisible();

  await expect(page.getByLabel(/^Board name/)).toHaveCount(0);
  const newBoard = page.getByRole("button", { name: "New board" });
  await newBoard.press("Enter");
  await expect(page.getByLabel(/^Board name/)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(newBoard).toBeFocused();
  await newBoard.click();
  await page.getByLabel("Category").fill("Ceremony");

  // An invalid palette is explained and the typed values stay.
  await page.getByLabel(/^Board name/).fill("Florals");
  await page.getByLabel(/^Palette/).fill("#D88C9A, blush");
  await page.getByRole("button", { name: "Create board" }).click();
  await expect(page.getByText(/blush isn't a colour/)).toBeVisible();
  await expect(page.getByLabel(/^Board name/)).toHaveValue("Florals");

  await page.getByLabel(/^Palette/).fill("#D88C9A #3d5a50 abc");
  await page.getByRole("button", { name: "Create board" }).click();
  await page.waitForURL(/\/design\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Florals" })).toBeVisible();
  const palette = page.getByRole("list", { name: "Palette" });
  await expect(palette.getByRole("listitem")).toHaveText(["#d88c9a", "#3d5a50", "#aabbcc"]);

  // Links: unsafe schemes are refused; a good one is stored and rendered as a plain outbound link.
  await page.getByRole("button", { name: "Save a link" }).click();
  const linkForm = page.getByRole("dialog", { name: "Save a link" });
  await linkForm.getByLabel(/^Link \(required\)/).fill("javascript:alert(1)");
  await linkForm.getByLabel(/^Title/).fill("Bad link");
  await linkForm.getByRole("button", { name: "Save link" }).click();
  await expect(linkForm.getByText(/Only web links/)).toBeVisible();
  await expect(page.getByText("Bad link")).toHaveCount(0);

  await linkForm.getByLabel(/^Link \(required\)/).fill("example.com/arch?ref=1");
  await linkForm.getByLabel(/^Title/).fill("Ceremony arch");
  await linkForm.getByRole("textbox", { name: /^Why you saved it/ }).fill("Love the wild greenery");
  await linkForm.getByLabel(/^Link to a vendor/).selectOption({ label: "Petal Co (florist)" });
  await linkForm.getByRole("button", { name: "Save link" }).click();
  await expect(linkForm).toBeHidden();
  const arch = page.locator("article").filter({ hasText: "Ceremony arch" });
  await expect(arch).toBeVisible();
  const anchor = arch.getByRole("link", { name: /Open example.com/ });
  await expect(anchor).toHaveAttribute("href", "https://example.com/arch?ref=1");
  await expect(anchor).toHaveAttribute("target", "_blank");
  await expect(anchor).toHaveAttribute("rel", /noopener/);
  await expect(anchor).toHaveAttribute("rel", /noreferrer/);
  await expect(arch.getByText("For Petal Co")).toBeVisible();

  // Notes.
  await page.getByRole("button", { name: "Add a note" }).click();
  const noteForm = page.getByRole("dialog", { name: "Add a note" });
  await noteForm.getByLabel(/^Note title/).fill("Colour idea");
  await noteForm.getByRole("button", { name: "Add note" }).click();
  await expect(noteForm).toBeHidden();
  await expect(page.locator("article").filter({ hasText: "Colour idea" })).toBeVisible();

  // Images: validated from the bytes, rights required, shown through the authorized route.
  await page.getByRole("button", { name: "Add image", exact: true }).click();
  const imageForm = page.getByRole("dialog", { name: "Add an image" });
  await imageForm
    .getByLabel(/^Image/)
    .setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: PDF });
  await imageForm.getByLabel(/^Can you use this image/).selectOption("own");
  await imageForm.getByRole("button", { name: "Add image" }).click();
  await expect(imageForm.getByText(/Only JPEG, PNG and WebP/)).toBeVisible();

  await imageForm
    .getByLabel(/^Image/)
    .setInputFiles({ name: "bouquet.png", mimeType: "image/png", buffer: PNG });
  await imageForm.getByLabel(/^Can you use this image/).selectOption("");
  await imageForm.getByRole("button", { name: "Add image" }).click();
  await expect(imageForm.getByText(/Tell us whether you can use this image/)).toBeVisible();
  await imageForm
    .getByLabel(/^Image/)
    .setInputFiles({ name: "bouquet.png", mimeType: "image/png", buffer: PNG });
  await imageForm.getByLabel(/^Can you use this image/).selectOption("permission");
  await imageForm.getByRole("button", { name: "Add image" }).click();
  await expect(imageForm).toBeHidden();
  const bouquet = page.locator("article").filter({ hasText: "bouquet" });
  await expect(bouquet).toBeVisible();
  await expect(bouquet.getByText("Used with permission")).toBeVisible();
  const img = bouquet.getByRole("img", { name: "bouquet" });
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  const src = await img.getAttribute("src");
  const res = await page.request.get(src!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["cache-control"]).toContain("private");
  expect((await res.body()).equals(PNG)).toBe(true);

  expect(await titles(page)).toEqual(["Ceremony arch", "Colour idea", "bouquet"]);

  // Reorder with buttons (no drag needed), then favourite.
  await page.getByRole("button", { name: "Move earlier: bouquet" }).click();
  await expect.poll(() => titles(page)).toEqual(["Ceremony arch", "bouquet", "Colour idea"]);
  await expect(page.getByRole("button", { name: "Move earlier: Ceremony arch" })).toBeDisabled();
  await page.getByRole("button", { name: "Mark as favourite: bouquet" }).click();
  await expect(
    page.getByRole("button", { name: "Remove from favourites: bouquet" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: /^Favourites \(1\)/ }).click();
  await expect.poll(() => titles(page)).toEqual(["bouquet"]);
  await page.getByRole("link", { name: /^All \(3\)/ }).click();

  // Edit, then confirm persistence across a reload.
  const note = page.locator("article").nth(2);
  await note.getByText("Edit or remove").click();
  await note.getByLabel(/^Title/).fill("Colour story");
  await note.getByRole("button", { name: "Save changes" }).click();
  await expect(note.getByText("Saved.")).toBeVisible();
  await page.reload();
  expect(await titles(page)).toEqual(["Ceremony arch", "bouquet", "Colour story"]);

  await page.getByRole("button", { name: "Edit board" }).click();
  const edit = page.getByRole("dialog", { name: "Edit board" });
  await expect(edit.getByLabel("Category")).toHaveValue("Ceremony");
  await edit.getByLabel("Cover photo").selectOption({ label: "bouquet" });
  await edit.getByRole("button", { name: "Save board" }).click();
  await expect(edit).toBeHidden();
  await page.getByRole("link", { name: "All boards" }).click();
  await page.getByLabel("Category").selectOption("ceremony");
  await page.getByRole("button", { name: "Apply" }).click();
  const card = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "Florals", exact: true }) });
  await expect(card.locator("img")).toHaveAttribute("src", src!);
  await card.getByRole("link", { name: "Florals", exact: true }).click();

  // Remove the image: the row and the object are gone.
  const again = page.locator("article").filter({ hasText: "bouquet" });
  await again.getByText("Edit or remove").click();
  await again.getByRole("button", { name: "Remove from board: bouquet" }).click();
  await expect(page.locator("article").filter({ hasText: "bouquet" })).toHaveCount(0);
  expect((await page.request.get(src!)).status()).toBe(404);
  const left = await withSuperuser(async (db) =>
    Number(
      (
        await db.query(
          "select count(*)::int as v from storage.objects where bucket_id='wedding-design' and name like $1",
          [`${wedding}/%`],
        )
      ).rows[0].v,
    ),
  );
  expect(left).toBe(0);

  // Archive the board.
  await page.getByRole("button", { name: "Edit board" }).click();
  await expect(page.getByLabel("Cover photo")).toHaveCount(0);
  await page.getByRole("button", { name: "Archive this board" }).click();
  await page.waitForURL(`**/app/${wedding}/design`);
  await expect(page.getByText("No boards yet")).toBeVisible();
});

test("viewers can look but not change; non-members get a 404 for pages and images", async ({
  page,
  browser,
}) => {
  const owner = await appUser("design-roles");
  const wedding = await createWedding(owner);
  const board = await rpc<string>(owner, "create_design_board", {
    p_wedding: wedding,
    p_title: "Attire",
    p_palette: ["#ffffff"],
  });
  await rpc(owner, "add_design_item", {
    p_wedding: wedding,
    p_board: board,
    p_kind: "note",
    p_title: "Veil length",
  });
  const image = await seedImage(owner, wedding, board, "Dress");

  const viewer = await appUser("design-viewer");
  await withSuperuser((db) =>
    db.query("insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')", [
      wedding,
      viewer.id,
    ]),
  );
  await signInViaUi(page, viewer);
  await page.goto(`/app/${wedding}/design/${board}`);
  await expect(page.getByRole("heading", { level: 1, name: "Attire" })).toBeVisible();
  await expect(page.getByText("Veil length")).toBeVisible();
  await expect(page.getByText("View only", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Add image|Save link|Add note|Create/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Move|favourite/i })).toHaveCount(0);
  expect((await page.request.get(`/app/${wedding}/design/${board}/image/${image}`)).status()).toBe(
    200,
  );

  const ctx = await browser.newContext();
  const outsider = await appUser("design-outsider");
  const op = await ctx.newPage();
  await signInViaUi(op, outsider);
  expect((await op.goto(`/app/${wedding}/design/${board}`))?.status()).toBe(404);
  expect((await op.request.get(`/app/${wedding}/design/${board}/image/${image}`)).status()).toBe(
    404,
  );
  await ctx.close();

  // Owner-only: a viewer's direct server-action style write is denied by the database too.
  const denied = await viewer.client.rpc("add_design_item", {
    p_wedding: wedding,
    p_board: board,
    p_kind: "note",
    p_title: "sneaky",
  });
  expect(denied.error?.code).toBe("42501");
});

test("design pages pass axe and reflow at 320px and 1280px", async ({ page }) => {
  const owner = await appUser("design-a11y");
  const wedding = await createWedding(owner);
  const board = await rpc<string>(owner, "create_design_board", {
    p_wedding: wedding,
    p_title: "A board name that is long enough to need wrapping on a narrow phone screen",
    p_description: "Soft ivory, eucalyptus and blush with a touch of gold.",
    p_palette: ["#d88c9a", "#3d5a50", "#d4af37", "#1b1c1a", "#fbf9f5", "#8b4b58"],
  });
  await seedImage(
    owner,
    wedding,
    board,
    "Table setting with a long descriptive title for wrapping",
  );
  await rpc(owner, "add_design_item", {
    p_wedding: wedding,
    p_board: board,
    p_kind: "link",
    p_title: "Arch inspiration",
    p_url: `https://example.com/${"very-long-path-".repeat(8)}`,
    p_note: "Keep the greenery loose.",
  });
  await rpc(owner, "add_design_item", {
    p_wedding: wedding,
    p_board: board,
    p_kind: "note",
    p_title: "Linen colour",
  });
  await signInViaUi(page, owner);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["design-index", `/app/${wedding}/design`],
      ["design-board", `/app/${wedding}/design/${board}`],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (name === "design-board") {
        await page.getByText("Edit or remove").first().click();
        await expect
          .poll(() =>
            page.evaluate(() =>
              [...document.images].every((i) => i.complete && i.naturalWidth > 0),
            ),
          )
          .toBe(true);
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

test("venue photos and categories work in list and grid views", async ({ page, browser }) => {
  const owner = await appUser("venue-photo");
  const outsider = await appUser("venue-photo-outsider");
  const wedding = await createWedding(owner, { name: "Venue Photos" });
  const venue = await rpc<string>(owner, "create_candidate", {
    p_wedding: wedding,
    p_kind: "venue",
    p_category: "venue",
    p_name: "Oak Garden",
  });
  await rpc(owner, "create_candidate", {
    p_wedding: wedding,
    p_kind: "venue",
    p_category: "venue",
    p_name: "Town Hall",
  });
  const path = `/app/${wedding}/discover`;
  await signInViaUi(page, owner, `${path}/${venue}`);
  // Photo and category are part of Edit details; there are no separate buttons for them.
  await expect(page.getByRole("button", { name: /^(Add|Edit) (photo|category)$/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Oak Garden" });
  await dialog.getByLabel("Category", { exact: true }).fill("Garden reception");
  await dialog
    .getByLabel("Upload a photo")
    .setInputFiles({ name: "oak.png", mimeType: "image/png", buffer: PNG });
  await expect(dialog.getByRole("img", { name: "The photo you chose" })).toBeVisible();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Changes saved with the new photo.")).toBeVisible();

  await page.goto(`${path}/venues`);
  await expect(page.getByRole("link", { name: "List", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const photo = page.locator(`img[src*="/${venue}/photo/"]`);
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const src = (await photo.getAttribute("src"))!;
  await page.getByRole("link", { name: "Grid", exact: true }).click();
  await expect(page.getByRole("link", { name: "Grid", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByLabel("Category", { exact: true }).selectOption("garden reception");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("link", { name: "Oak Garden" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Town Hall" })).toHaveCount(0);
  for (const width of [320, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 320 || width === 1280) {
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(results.violations.map((rule) => rule.id)).toEqual([]);
      await page.screenshot({
        path: `test-results/screenshots/${width}/venue-grid.png`,
        fullPage: true,
      });
    }
  }

  const viewer = await browser.newPage();
  await signInViaUi(viewer, outsider);
  expect((await viewer.request.get(src)).status()).toBe(404);
  await viewer.close();

  await page.getByRole("link", { name: "Oak Garden" }).click();
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  await expect(dialog.getByRole("img", { name: "The current photo" })).toBeVisible();
  await expect(dialog.getByLabel("Category", { exact: true })).toHaveValue("Garden reception");
  await dialog.getByRole("button", { name: "Remove photo" }).click();
  await expect(dialog.getByText("The current photo is removed when you save.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  expect((await page.request.get(src)).status()).toBe(404);
  await expect(page.getByText("Garden reception", { exact: true }).first()).toBeVisible();
});

test("venue and vendor records reflow and the vendor photo survives website changes", async ({
  page,
}) => {
  const owner = await appUser("record-photos");
  const wedding = await createWedding(owner, { name: "Record Photos" });
  const venueName = "Oak Garden and The Glasshouse";
  const vendorName = "Fern & Finch Floral";
  const venue = await rpc<string>(owner, "create_candidate", {
    p_wedding: wedding,
    p_kind: "venue",
    p_category: "venue",
    p_name: venueName,
    p_location: "Sonoma, California",
    p_seated_capacity: 100,
  });
  const vendor = await rpc<string>(owner, "create_candidate", {
    p_wedding: wedding,
    p_kind: "vendor",
    p_category: "florist",
    p_name: vendorName,
    p_source_url: "https://example.test/floral",
  });
  const path = `/app/${wedding}/discover`;
  await signInViaUi(page, owner, `${path}/${vendor}`);
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  const edit = page.getByRole("dialog", { name: `Edit ${vendorName}` });
  await edit.getByLabel("Upload a photo").setInputFiles({
    name: "floral.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  const photo = page.locator(`img[src*="/${vendor}/photo/"]`);
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const src = await photo.getAttribute("src");
  await page.getByRole("button", { name: /^Edit (venue|vendor)$/ }).click();
  await edit.getByLabel("Page to read", { exact: true }).fill("https://example.test/new-site");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(edit).toBeHidden();
  expect(await photo.getAttribute("src")).toBe(src);

  for (const [id, name, kind] of [
    [vendor, vendorName, "vendor"],
    [venue, venueName, "venue"],
  ] as const) {
    await page.goto(`${path}/${id}`);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Record sections" })
      .getByRole("link", { name: kind === "venue" ? "Spaces" : "Events", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: kind === "venue" ? "Spaces" : "Works at" }),
    ).toBeVisible();
    for (const width of [320, 390, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
      if (width === 320 || width === 1280) {
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(results.violations.map((rule) => rule.id)).toEqual([]);
        await page.screenshot({
          path: `test-results/screenshots/${width}/${kind}-detail.png`,
          fullPage: true,
        });
      }
    }
  }
});
