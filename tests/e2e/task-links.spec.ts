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

// ADR-040: to-dos about a venue, vendor or event, and the floating quick add.
let stackUp = true;
try {
  localStack();
} catch {
  stackUp = false;
}
if (process.env.CI && !stackUp) {
  throw new Error("CI must provide the local Supabase stack for task link specs");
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

const sql = <T extends Record<string, unknown>>(q: string, args: unknown[] = []) =>
  withSuperuser(async (db) => (await db.query<T>(q, args)).rows);

async function setup(label: string) {
  const owner = await appUser(label);
  const wedding = await createWedding(owner, { name: "Links", date: "2031-06-15" });
  const [venue] = await sql<{ id: string }>(
    "insert into public.candidates (wedding_id, kind, category, name) values ($1,'venue','venue','Garden Hall') returning id",
    [wedding],
  );
  const [vendor] = await sql<{ id: string }>(
    "insert into public.candidates (wedding_id, kind, category, name) values ($1,'vendor','florist','Petal Co') returning id",
    [wedding],
  );
  const [event] = await sql<{ id: string }>(
    "insert into public.events (wedding_id, name, kind) values ($1,'Reception','reception') returning id",
    [wedding],
  );
  return { owner, wedding, venue: venue!.id, vendor: vendor!.id, event: event!.id };
}

async function taskLinks(wedding: string) {
  return sql<{ title: string; candidate_id: string | null; event_id: string | null }>(
    "select title, candidate_id, event_id from public.tasks where wedding_id=$1 and archived_at is null order by created_at",
    [wedding],
  );
}

test("add a to-do from a venue's page, then filter the checklist to that venue", async ({
  page,
}) => {
  const { owner, wedding, venue, vendor } = await setup("links-venue");
  await owner.client.rpc("create_task", {
    p_wedding: wedding,
    p_title: "Book the florist tasting",
    p_link_kind: "candidate",
    p_link_id: vendor,
  });
  await owner.client.rpc("create_task", { p_wedding: wedding, p_title: "Unrelated chore" });
  await signInViaUi(page, owner);

  await page.goto(`/app/${wedding}/discover/${venue}?tab=todos`);
  const section = page.getByTestId("related-tasks");
  await expect(section.getByText(/Nothing to do for Garden Hall yet/)).toBeVisible();
  await section.getByRole("button", { name: "Add a to-do" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a to-do" });
  await expect(dialog.getByLabel("Related to")).toHaveValue(`candidate:${venue}`);
  await dialog.getByLabel(/^Task/).fill("Email the venue about parking");
  await dialog.getByRole("button", { name: "Add to-do" }).click();
  await expect(page.getByText("Task added.")).toBeVisible();
  await expect(section.getByText("Email the venue about parking")).toBeVisible();
  await expect(page.getByRole("link", { name: "To-dos (1)" })).toBeVisible();
  expect((await taskLinks(wedding)).find((t) => t.title.startsWith("Email"))?.candidate_id).toBe(
    venue,
  );

  // Checklist: the "Related to" filter lists only records with to-dos, with counts.
  await section.getByRole("link", { name: "Open on the checklist" }).click();
  await expect(page).toHaveURL(new RegExp(`/plan\\?about=candidate%3A${venue}`));
  await expect(page.getByText("Email the venue about parking")).toBeVisible();
  await expect(page.getByText("Unrelated chore")).toHaveCount(0);
  const filter = page.getByLabel("Related to");
  await expect(filter.locator("option")).toHaveText([
    "All tasks",
    "Garden Hall (1)",
    "Petal Co (1)",
  ]);
  await filter.selectOption(`candidate:${vendor}`);
  await expect(page.getByText("Book the florist tasting")).toBeVisible();
  await expect(page.getByText("Email the venue about parking")).toHaveCount(0);
  await page.getByRole("link", { name: "Show all tasks" }).click();
  await expect(page.getByText("Unrelated chore")).toBeVisible();

  // Each task names what it's about, linking to it; the table can sort by it.
  await page.goto(`/app/${wedding}/plan?layout=table&sort=related&dir=asc`);
  const rows = page.locator("tbody tr");
  await expect(rows.first()).toContainText("Garden Hall");
  await expect(rows.nth(1)).toContainText("Petal Co");

  // Editing keeps or changes the link.
  await page.goto(`/app/${wedding}/plan`);
  await page.getByRole("button", { name: 'Edit "Book the florist tasting"' }).click();
  const edit = page.getByRole("dialog", { name: "Edit task" });
  await expect(edit.getByLabel("Related to")).toHaveValue(`candidate:${vendor}`);
  await edit.getByLabel("Related to").selectOption("");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Task saved.")).toBeVisible();
  expect((await taskLinks(wedding)).find((t) => t.title.startsWith("Book"))?.candidate_id).toBe(
    null,
  );
});

test("quick add from any page stays on the page and links to the record being viewed", async ({
  page,
}) => {
  const { owner, wedding, vendor, event } = await setup("links-quick");
  await signInViaUi(page, owner);

  // On a vendor page the to-do is linked to that vendor by default.
  await page.goto(`/app/${wedding}/discover/${vendor}`);
  const url = page.url();
  await page.getByRole("button", { name: "Quick add a to-do" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a to-do" });
  await expect(dialog.getByText(/Linked to Petal Co/)).toBeVisible();
  await expect(dialog.getByLabel(/^Task/)).toBeFocused();
  await expect(dialog.getByLabel("Related to")).toHaveValue(`candidate:${vendor}`);
  await dialog.getByLabel(/^Task/).fill("Send a follow-up email");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Task added.")).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(page.url()).toBe(url);
  await expect(page.getByRole("button", { name: "Quick add a to-do" })).toBeFocused();

  // On a page about nothing in particular it isn't linked; it can be pointed at an event.
  await page.goto(`/app/${wedding}/guests`);
  await page.getByRole("button", { name: "Quick add a to-do" }).click();
  await expect(dialog.getByLabel("Related to")).toHaveValue("");
  await dialog.getByLabel(/^Task/).fill("Order the cake topper");
  await dialog.getByLabel("Related to").selectOption(`event:${event}`);
  await dialog.getByRole("button", { name: "Add to-do" }).click();
  await expect(page.getByText("Task added.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/${wedding}/guests$`));

  // A second quick add right away is a new task, not a replay of the first.
  await page.getByRole("button", { name: "Quick add a to-do" }).click();
  await dialog.getByLabel(/^Task/).fill("Order the cake topper");
  await dialog.getByRole("button", { name: "Add to-do" }).click();
  await expect(dialog).toBeHidden();

  await expect
    .poll(async () => (await taskLinks(wedding)).map((t) => [t.title, t.candidate_id, t.event_id]))
    .toEqual([
      ["Send a follow-up email", vendor, null],
      ["Order the cake topper", null, event],
      ["Order the cake topper", null, null],
    ]);

  // The event page lists its to-dos in the header.
  await page.goto(`/app/${wedding}/plan/events/${event}`);
  const todos = page.getByTestId("event-todos");
  await todos.getByText("To-do for this event").click();
  await expect(todos.getByText("Order the cake topper")).toBeVisible();
  await page.getByRole("button", { name: "Quick add a to-do" }).click();
  await expect(dialog.getByLabel("Related to")).toHaveValue(`event:${event}`);
});

test("viewers see linked to-dos but get no quick add", async ({ page }) => {
  const { owner, wedding, venue } = await setup("links-viewer");
  await owner.client.rpc("create_task", {
    p_wedding: wedding,
    p_title: "Confirm the menu",
    p_link_kind: "candidate",
    p_link_id: venue,
  });
  const viewer = await appUser("links-viewer-member");
  await sql("insert into public.memberships (wedding_id, user_id, role) values ($1,$2,'viewer')", [
    wedding,
    viewer.id,
  ]);
  await signInViaUi(page, viewer);
  await page.goto(`/app/${wedding}/discover/${venue}?tab=todos`);
  await expect(page.getByTestId("related-tasks").getByText("Confirm the menu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a to-do" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Quick add a to-do" })).toHaveCount(0);
});

for (const width of [320, 1280]) {
  test(`quick add and to-dos pass axe with no overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const { owner, wedding, venue } = await setup(`links-a11y-${width}`);
    await signInViaUi(page, owner);
    await page.goto(`/app/${wedding}/discover/${venue}?tab=todos`);
    const fab = page.getByRole("button", { name: "Quick add a to-do" });
    await expect(fab).toBeVisible();
    const box = (await fab.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await fab.click();
    await expect(
      page.getByRole("dialog", { name: "Add a to-do" }).getByLabel(/^Task/),
    ).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(fab).toBeFocused();

    await page.goto(`/app/${wedding}/plan?about=candidate%3A${venue}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
