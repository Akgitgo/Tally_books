/**
 * Phase 1C end to end (D-053): the voucher entry grid, posting, refusals, reversal and replacement, in the PRODUCTION
 * build with real Auth and real PostgreSQL. A fresh user and company per journey. Numbering and the voucher-type rules
 * are PROVISIONAL (CA-07, CA-14): these tests check the engine's guarantees, not that the defaults are correct.
 */
import { expect, test, type Page } from "@playwright/test";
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

async function addLedger(page: Page, id: string, group: string, name: string): Promise<void> {
  await page.goto(`/companies/${id}/accounts`);
  await page.getByRole("button", { name: `Add ledger to ${group}` }).click();
  const form = page.getByRole("group", { name: `Add a ledger to ${group}` });
  await form.getByLabel("Ledger name").fill(name);
  await form.getByRole("button", { name: "Create ledger" }).click();
  await expect(page.getByText(`Ledger added: ${name}.`)).toBeVisible();
}

/** Fill line `n` of the entry grid: pick the ledger by typing and pressing Enter, then the amount on one side. */
async function fillLine(
  page: Page,
  n: number,
  ledger: string,
  side: "Debit" | "Credit",
  amount: string,
): Promise<void> {
  const picker = page.getByRole("combobox", { name: `Ledger for line ${n}` });
  await picker.click();
  await picker.fill(ledger);
  await picker.press("Enter");
  await page.getByLabel(`${side} for line ${n}`, { exact: true }).fill(amount);
}

test.describe("vouchers", () => {
  test("enter, refuse, post, reverse and replace a payment; the books follow exactly", async ({ page }) => {
    test.setTimeout(240_000);
    const problems = watchForProblems(page);
    const u = await newUser("vouch");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    const id = await createCompanyAs(page, `Voucher Co ${Date.now()}`, u.email);

    // set-up: a financial year around today, the provisional chart, two ledgers
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("button", { name: "Create financial year" }).click();
    await expect(page.getByRole("list", { name: "Financial years" }).getByText("open", { exact: true })).toBeVisible();
    await page.goto(`/companies/${id}/accounts`);
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();
    await addLedger(page, id, "Cash-in-hand", "Cash");
    await addLedger(page, id, "Indirect Expenses", "Shop Rent");

    // the list starts empty and offers the four types
    await page.goto(`/companies/${id}/vouchers`);
    await expect(page.getByRole("heading", { name: "Vouchers", level: 1 })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Create a voucher" }).getByRole("link")).toHaveCount(4);

    // an UNBALANCED voucher is refused with a fixed message and nothing is saved
    await page.getByRole("link", { name: "New payment" }).click();
    await expect(page.getByRole("heading", { name: "New payment voucher", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await fillLine(page, 1, "Rent", "Debit", "100");
    await fillLine(page, 2, "Cash", "Credit", "90");
    await expect(page.getByText("Not balanced")).toBeVisible();
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "does not balance" })).toBeVisible();

    // a date outside every financial year is refused (with a way to the Financial years page)
    await page.getByLabel("Credit for line 2", { exact: true }).fill("100");
    await page.getByLabel("Date", { exact: true }).fill("2035-01-15");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "No financial year covers that date" })).toBeVisible();

    // keyboard-first entry of a balanced voucher, posted: number 1
    await page.getByLabel("Date", { exact: true }).fill(new Date().toISOString().slice(0, 10));
    await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
    await page.getByLabel("Narration (optional)", { exact: true }).fill("Shop rent");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Posted as 1" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Payment voucher 1", level: 1 })).toBeVisible();
    // a posted voucher has no edit controls, only reverse
    await expect(page.getByRole("button", { name: /Save draft|Discard draft|Save and post/ })).toHaveCount(0);

    // reverse it: a reason is required; the reversal is voucher 2
    await page.getByLabel("Reason for reversal").fill("bad");
    await page.getByRole("button", { name: "Reverse this voucher" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /reason/i })).toBeVisible();
    await page.getByLabel("Reason for reversal").fill("Entered in error");
    await page.getByRole("button", { name: "Reverse this voucher" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Voucher reversed" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Reversed by 2" })).toBeVisible();

    // replacement: pre-filled draft, correct the amount, post: number 3 that "Replaces 1"
    await page.getByRole("button", { name: "Create replacement draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Replacement draft created" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Debit for line 1", { exact: true }).fill("1200");
    await page.getByLabel("Credit for line 2", { exact: true }).fill("1200");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Posted as 3" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Replaces 1" })).toBeVisible();

    // the list shows all three, newest first, with the chain badges
    await page.goto(`/companies/${id}/vouchers`);
    const list = page.getByRole("table", { name: "Vouchers, newest first" });
    await expect(list.getByRole("row")).toHaveCount(4); // header + 3
    await expect(list.getByText("Reversed", { exact: true })).toBeVisible();
    await expect(list.getByText("Reversal of 1", { exact: true })).toBeVisible();

    // the books follow exactly: the reversed pair nets to zero, only the corrected 1,200.00 remains
    await page.goto(`/companies/${id}/reports/trial-balance`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb = page.getByRole("table", { name: /Trial Balance from/ });
    await expect(
      tb.getByRole("row").filter({ hasText: "Shop Rent" }).filter({ hasText: "1,200.00 Dr" }).first(),
    ).toBeVisible();
    await expect(
      tb.getByRole("row").filter({ hasText: "Cash" }).filter({ hasText: "1,200.00 Cr" }).first(),
    ).toBeVisible();
    expect(problems.filter((p) => !/404|Failed to load resource/.test(p))).toEqual([]);
  });

  test("a Viewer reads vouchers without any action, and another company's vouchers are not found", async ({ page }) => {
    await signInAndWait(page, "carol");
    await page.goto(`/companies/${company("patel").id}/vouchers`);
    await expect(page.getByRole("heading", { name: "Vouchers", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /^New (payment|receipt|contra|journal)$/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Numbering" })).toHaveCount(0);
    const refused = await page.goto(`/companies/${company("patel").id}/vouchers/new?type=payment`);
    expect(refused?.status()).toBe(404);
    const other = await page.goto(`/companies/${company("sharma").id}/vouchers`);
    expect(other?.status()).toBe(404);
  });
});
