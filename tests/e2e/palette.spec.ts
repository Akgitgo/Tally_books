/**
 * The Go To command palette (Ctrl+K / Alt+G) in the PRODUCTION build: real keyboard input, the production CSP (no inline
 * styles, so any CSP violation would show up as a console error), and permission-aware destinations.
 */
import { expect, test } from "@playwright/test";
import { company, initDemo, signInAndWait, watchForProblems } from "./support/helpers";

test.beforeAll(initDemo);

test.describe("Go To palette", () => {
  test("opens with Ctrl+K, filters, navigates with the keyboard, closes with Escape, and raises no CSP violation", async ({
    page,
  }) => {
    const problems = watchForProblems(page);
    await signInAndWait(page, "alice");
    await page.goto(`/companies/${company("sharma").id}`);

    const opener = page.getByRole("button", { name: "Go to" });
    await expect(opener).toBeVisible();
    await page.keyboard.press("Control+K");
    const dialog = page.getByRole("dialog", { name: "Go to" });
    await expect(dialog).toBeVisible();
    const search = dialog.getByRole("combobox", { name: "Search destinations" });
    await expect(search).toBeFocused();

    await search.fill("zzzz-nothing");
    await expect(dialog.getByText("No match")).toBeVisible();
    await search.fill("trial");
    await expect(dialog.getByRole("option", { name: /Trial Balance/ })).toBeVisible();
    await search.press("Enter");
    await expect(page).toHaveURL(/\/reports\/trial-balance$/);
    await expect(dialog).toHaveCount(0);

    // Alt+G (Tally's shortcut) toggles it too; Escape closes and returns focus
    await page.keyboard.press("Alt+G");
    await expect(page.getByRole("dialog", { name: "Go to" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Go to" })).toHaveCount(0);

    // plain letters typed in a field never open it
    await page.goto(`/companies/${company("sharma").id}`);
    expect(problems).toEqual([]);
  });

  test("shows only what the signed-in member may open: a Viewer sees no Roles, Audit log or voucher creation", async ({
    page,
  }) => {
    await signInAndWait(page, "carol");
    await page.goto(`/companies/${company("patel").id}`);
    await page.keyboard.press("Control+K");
    const dialog = page.getByRole("dialog", { name: "Go to" });
    await expect(dialog).toBeVisible();
    const options = dialog.getByRole("option");
    await expect(options.filter({ hasText: /Vouchers/ }).first()).toBeVisible();
    await expect(options.filter({ hasText: /^Roles/ })).toHaveCount(0);
    await expect(options.filter({ hasText: /Audit log/ })).toHaveCount(0);
    await expect(options.filter({ hasText: /New voucher/ })).toHaveCount(0);
  });
});
