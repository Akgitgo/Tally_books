/**
 * Phase 1B end to end: the chart of accounts (D-051). Real browser, production build, real Auth, real PostgreSQL.
 * Each journey uses a brand-new Auth user and company so nothing depends on the demo data.
 * The starter chart is PROVISIONAL (CA-05): the tests check that it says so, not that it is correct accounting.
 */
import { expect, test } from "@playwright/test";
import {
  company,
  createCompanyAs,
  initDemo,
  newUser,
  signInAndWait,
  signInWith,
  watchForProblems,
} from "./support/helpers";

test.beforeAll(initDemo);

test.describe("chart of accounts", () => {
  test("an Owner loads the provisional starter chart, adds a group and a ledger, is refused duplicates, and deactivates in the right order", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const problems = watchForProblems(page);
    const u = await newUser("coa");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    const id = await createCompanyAs(page, `Chart Co ${Date.now()}`, u.email);

    // the Accounts tab exists and the empty chart offers two clear choices, with the provisional notice
    const nav = page.getByRole("navigation", { name: "Company sections" });
    await nav.getByRole("link", { name: "Accounts" }).click();
    await expect(page).toHaveURL(new RegExp(`/companies/${id}/accounts$`));
    await expect(page.getByRole("heading", { name: "Chart of accounts", level: 1 })).toBeVisible();
    await expect(
      page
        .getByRole("main")
        .getByText(/provisional until your Chartered Accountant confirms/i)
        .first(),
    ).toBeVisible();
    await expect(page.getByText("Start empty: add your own groups")).toBeVisible();

    // load the starter chart: 26 provisional groups, nothing locked
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();
    const tree = page.getByRole("list", { name: "Groups and ledgers" });
    for (const name of ["Current Assets", "Sundry Debtors", "Sales Accounts", "Duties & Taxes"]) {
      await expect(tree.getByText(name, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Load the starter chart" })).toHaveCount(0); // only into an empty chart

    // add a ledger under Bank Accounts
    await page.getByRole("button", { name: "Add ledger to Bank Accounts" }).click();
    const addLedger = page.getByRole("group", { name: "Add a ledger to Bank Accounts" });
    await addLedger.getByLabel("Ledger name").fill("HDFC Current");
    await addLedger.getByLabel("Code (optional)").fill("BANK-01");
    await addLedger.getByRole("button", { name: "Create ledger" }).click();
    await expect(page.getByText("Ledger added: HDFC Current.")).toBeVisible();
    await expect(tree.getByText("HDFC Current", { exact: true })).toBeVisible();

    // a duplicate name (ignoring case) and a malformed code are refused with fixed messages
    const again = page.getByRole("group", { name: "Add a ledger to Bank Accounts" });
    // the panel toggles: open it only when it is not still open after the first save
    if ((await again.count()) === 0) await page.getByRole("button", { name: "Add ledger to Bank Accounts" }).click();
    await again.getByLabel("Ledger name").fill("hdfc current");
    await again.getByRole("button", { name: "Create ledger" }).click();
    await expect(again.getByRole("alert")).toContainText("conflicts with something that already exists");
    await again.getByLabel("Ledger name").fill("Other bank");
    await again.getByLabel("Code (optional)").fill("bad code");
    await again.getByRole("button", { name: "Create ledger" }).click();
    await expect(again.getByRole("alert")).toContainText("A code is 1 to 20 letters");
    await again.getByRole("button", { name: "Cancel" }).click();

    // a group with an active ledger cannot be deactivated; after the ledger is, it can
    await page.getByRole("button", { name: "Deactivate Bank Accounts" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Deactivate or move the sub-groups and ledgers" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Deactivate HDFC Current" }).click();
    await expect(tree.getByText("Inactive").first()).toBeVisible();
    await page.getByRole("button", { name: "Deactivate Bank Accounts" }).click();
    await expect(page.getByRole("button", { name: "Re-activate Bank Accounts" })).toBeVisible();

    // the audit log records the changes
    await page.goto(`/companies/${id}/audit?entity=ledgers`);
    await expect(page.getByRole("row").filter({ hasText: "ledgers insert" })).toHaveCount(1);
    await page.goto(`/companies/${id}/audit?entity=account_groups`);
    await expect(page.getByRole("row").filter({ hasText: "account_groups insert" }).first()).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("a read-only member sees the chart without any action, and another company's chart is not found", async ({
    page,
  }) => {
    const problems = watchForProblems(page);
    // Carol is a Viewer of the demo company Patel Hardware: view only; she has no code step (not Owner/Admin)
    await signInAndWait(page, "carol");
    await page.goto(`/companies/${company("patel").id}/accounts`);
    await expect(page.getByRole("heading", { name: "Chart of accounts", level: 1 })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Load the starter chart|Add a group|Add a ledger|Edit |Deactivate /i }),
    ).toHaveCount(0);
    // Sharma Traders is not Carol's company (only an invitation exists there): a plain 404, no detail
    const response = await page.goto(`/companies/${company("sharma").id}/accounts`);
    expect(response?.status()).toBe(404);
    expect(problems.filter((p) => !/404/.test(p))).toEqual([]);
  });
});
