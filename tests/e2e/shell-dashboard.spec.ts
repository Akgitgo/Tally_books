/**
 * The application shell and the dashboard (UI/UX transformation, 2026-12-01), production build: sidebar navigation by
 * permission, breadcrumbs, the dashboard's sections, the phone drawer, and the Settings page. Real Auth, real database.
 */
import { expect, test } from "@playwright/test";
import { company, initDemo, signInAndWait, watchForProblems } from "./support/helpers";

test.beforeAll(initDemo);

test.describe("desktop shell and dashboard", () => {
  test("Alice sees the company sidebar, the dashboard sections, breadcrumbs and the Settings page", async ({
    page,
  }) => {
    const problems = watchForProblems(page);
    await signInAndWait(page, "alice");
    await page.getByRole("link", { name: /Sharma Traders/ }).click();
    await expect(page.getByRole("heading", { name: "Sharma Traders", level: 1 })).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Company sections" });
    for (const link of [
      "Dashboard",
      "Vouchers",
      "Invoices",
      "Parties",
      "Accounts",
      "Reports",
      "Financial years",
      "Members",
      "Roles",
      "Audit log",
      "Settings",
    ]) {
      await expect(nav.getByRole("link", { name: link, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");

    // the dashboard's sections (what is shown inside them depends on the books, the sections do not)
    await expect(page.getByRole("heading", { name: "Money position" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Quick actions" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent vouchers" })).toBeVisible();

    // navigation and breadcrumbs
    await nav.getByRole("link", { name: "Vouchers", exact: true }).click();
    await expect(page).toHaveURL(/\/vouchers$/);
    await expect(nav.getByRole("link", { name: "Vouchers", exact: true })).toHaveAttribute("aria-current", "page");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs).toContainText("Sharma Traders");
    await expect(crumbs).toContainText("Vouchers");

    // Settings holds the profile (Owner may edit it) and the member list
    await nav.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("region", { name: "Company profile" })).toContainText("INR");
    await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();

    // header essentials stay
    await expect(page.getByTestId("signed-in-as")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    expect(problems.filter((p) => !/404|Failed to load resource/.test(p))).toEqual([]);
  });

  test("a Viewer's sidebar offers only what she may open", async ({ page }) => {
    await signInAndWait(page, "carol");
    await page.goto(`/companies/${company("patel").id}`);
    const nav = page.getByRole("navigation", { name: "Company sections" });
    await expect(nav.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Vouchers", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Invoices", exact: true })).toBeVisible(); // vouchers.view is enough to read them
    await expect(nav.getByRole("link", { name: "Roles", exact: true })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Audit log", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Quick actions" })).toBeVisible();
    await expect(page.getByRole("link", { name: "New payment" })).toHaveCount(0); // no vouchers.create
    await expect(page.getByRole("link", { name: "New sales invoice" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "New purchase bill" })).toHaveCount(0);
  });
});

test.describe("phone shell", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("the menu opens the same navigation in a drawer, Escape closes it and focus returns", async ({ page }) => {
    await signInAndWait(page, "carol");
    await page.goto(`/companies/${company("patel").id}`);
    const menu = page.getByRole("button", { name: "Menu" });
    await expect(menu).toBeVisible();
    await menu.click();
    const nav = page.getByRole("navigation", { name: "Company sections" });
    await expect(nav.getByRole("link", { name: "Vouchers", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Roles", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: "Vouchers", exact: true })).toHaveCount(0);
    await expect(menu).toBeFocused();
    // no sideways scrolling of the page
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
});
