import { expect, type Locator, type Page } from "@playwright/test";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Chooses an option in a SearchSelect (the searchable picker): opens it by its label, types
 * to filter, and clicks the option whose name starts with `option`.
 */
export async function pick(scope: Page | Locator, label: string, option: string) {
  await scope.getByRole("button", { name: new RegExp(`^${escape(label)}`) }).click();
  const search = scope.getByRole("combobox", { name: new RegExp(`^Search ${escape(label)}`) });
  await search.fill(option);
  await scope
    .getByRole("option", { name: new RegExp(`^${escape(option)}`) })
    .first()
    .click();
  await expect(search).toHaveCount(0);
}

/** The picker's trigger, whose name is its label followed by the chosen value. */
export function picker(scope: Page | Locator, label: string): Locator {
  return scope.getByRole("button", { name: new RegExp(`^${escape(label)}`) });
}

/**
 * Opens the venue/vendor form's collapsible sections (all of them, or those named) so the
 * fields inside can be filled. Sections that are already open stay open.
 */
export async function openSections(scope: Page | Locator, ...names: string[]) {
  const summaries = scope.locator("details > summary");
  await expect(summaries.first()).toBeVisible();
  for (const summary of await summaries.all()) {
    const title = (await summary.textContent()) ?? "";
    if (names.length > 0 && !names.some((n) => title.startsWith(n))) continue;
    if (!(await summary.evaluate((s) => (s.parentElement as HTMLDetailsElement).open)))
      await summary.click();
  }
}
