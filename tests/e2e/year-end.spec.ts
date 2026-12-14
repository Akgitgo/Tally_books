/**
 * Year-end ("balance forward, Tally style": owner rule, Q-005, 2026-12-08) end to end, production build, real Auth, real
 * PostgreSQL. A new company gets TWO financial years (2025-26 and 2026-27) and the PROVISIONAL starter chart; capital,
 * income and an expense are posted in each year as journals through the entry grid. Then:
 *   - the Trial Balance of year 2 opens the real ledgers with year 1's closing balances, opens income and expense
 *     ledgers at zero and shows the profit of year 1 as ONE line "Profit and loss account brought forward (previous years)";
 *   - the Balance Sheet shows that line and "Profit and loss account (current year)" and still agrees;
 *   - the year-end page is a read-only checklist plus a preview of what carries forward, states that no closing entry is
 *     posted, blocks the lock until every check is done, and locks with the existing lock.
 * Nothing here posts a closing entry: the figures are the ones the journeys post, never anything computed by year-end.
 * Written for the lead's browser run; hand-worked figures are in the comments.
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

/** A balanced journal on `date`, posted: debit one ledger, credit another. */
async function postJournal(
  page: Page,
  id: string,
  date: string,
  debit: string,
  credit: string,
  amount: string,
): Promise<void> {
  await page.goto(`/companies/${id}/vouchers/new?type=journal`);
  await expect(page.getByRole("heading", { name: "New journal voucher", level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Date", { exact: true }).fill(date);
  await fillLine(page, 1, debit, "Debit", amount);
  await fillLine(page, 2, credit, "Credit", amount);
  await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save and post" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Posted as \d+/ })).toBeVisible();
}

/** Create a financial year with the form on the Financial years page (its dates are editable). */
async function createYear(page: Page, id: string, label: string, first: string, last: string): Promise<void> {
  await page.goto(`/companies/${id}/financial-years`);
  await page.getByLabel("Label").fill(label);
  await page.getByLabel("First day").fill(first);
  await page.getByLabel("Last day (inclusive)").fill(last);
  await page.getByRole("button", { name: "Create financial year" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Financial year created." })).toBeVisible();
}

async function noSidewaysScroll(page: Page): Promise<void> {
  const { sw, cw } = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  expect(sw).toBeLessThanOrEqual(cw);
}

test.describe("year-end: balance forward", () => {
  test("two years: reports carry balances forward and open income and expense at zero; the year-end page checks, previews and locks", async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const problems = watchForProblems(page);
    const u = await newUser("yearend");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    const id = await createCompanyAs(page, `Year End Co ${Date.now()}`, u.email);

    // ---- set-up: two financial years, the provisional chart, four ledgers (one per class) ---------------------------
    await createYear(page, id, "2025-26", "2025-04-01", "2026-03-31");
    await createYear(page, id, "2026-27", "2026-04-01", "2027-03-31");
    const years = page.getByRole("list", { name: "Financial years" });
    await expect(years.getByText("2025-26", { exact: true })).toBeVisible();
    await expect(years.getByText("2026-27", { exact: true })).toBeVisible();
    await page.goto(`/companies/${id}/accounts`);
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();
    await addLedger(page, id, "Cash-in-hand", "Cash");
    await addLedger(page, id, "Capital Account", "Owner Capital");
    await addLedger(page, id, "Sales Accounts", "Sales");
    await addLedger(page, id, "Indirect Expenses", "Shop Rent");

    // year 1: capital 50,000, sales 12,000, rent 4,500.50  -> cash 57,499.50 Dr, profit 7,499.50
    await postJournal(page, id, "2025-04-01", "Cash", "Owner Capital", "50000");
    await postJournal(page, id, "2025-06-10", "Cash", "Sales", "12000");
    await postJournal(page, id, "2025-07-05", "Shop Rent", "Cash", "4500.50");
    // year 2: sales 3,000, rent 1,000  -> cash 59,499.50 Dr, this year's profit 2,000.00
    await postJournal(page, id, "2026-05-10", "Cash", "Sales", "3000");
    await postJournal(page, id, "2026-06-01", "Shop Rent", "Cash", "1000");

    // ---- Trial Balance of year 1: nothing is brought forward -----------------------------------------------------------
    await page.goto(`/companies/${id}/reports/trial-balance?from=2025-04-01&to=2026-03-31`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb1 = page.getByRole("table", { name: /Trial Balance from/ });
    await expect(
      tb1.getByRole("row").filter({ hasText: "Cash" }).filter({ hasText: "57,499.50 Dr" }).first(),
    ).toBeVisible();
    await expect(tb1.getByText("Profit and loss account brought forward (previous years)")).toHaveCount(0);

    // ---- Trial Balance of year 2: real ledgers carry, nominal ledgers open at zero, the profit is one line ------------
    await page.goto(`/companies/${id}/reports/trial-balance?from=2026-04-01&to=2027-03-31`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb2 = page.getByRole("table", { name: /Trial Balance from/ });
    // Cash opens with year 1's closing and closes at 59,499.50; the capital carries unchanged
    const cashRow = tb2.getByRole("row").filter({ hasText: "Ledger: Cash" });
    await expect(cashRow).toContainText("57,499.50 Dr");
    await expect(cashRow).toContainText("59,499.50 Dr");
    await expect(tb2.getByRole("row").filter({ hasText: "Ledger: Owner Capital" })).toContainText("50,000.00 Cr");
    // Sales and Shop Rent start the year at zero: only this year's postings are in their closing balance
    const salesRow = tb2.getByRole("row").filter({ hasText: "Ledger: Sales" });
    await expect(salesRow).toContainText("3,000.00 Cr");
    await expect(salesRow).not.toContainText("12,000.00");
    await expect(salesRow).not.toContainText("15,000.00");
    const rentRow = tb2.getByRole("row").filter({ hasText: "Ledger: Shop Rent" });
    await expect(rentRow).toContainText("1,000.00 Dr");
    await expect(rentRow).not.toContainText("4,500.50");
    // the profit of year 1 (12,000 - 4,500.50) is ONE line, opening and closing on the credit side
    const broughtForward = tb2
      .getByRole("row")
      .filter({ hasText: "Profit and loss account brought forward (previous years)" });
    await expect(broughtForward).toHaveCount(1);
    await expect(broughtForward).toContainText("7,499.50 Cr");

    // the CSV of the same report carries the same line, so its balance columns still add up
    const tbHref = await page.getByRole("link", { name: "Export CSV" }).getAttribute("href");
    const tbCsv = await page.request.get(tbHref!);
    expect(tbCsv.status()).toBe(200);
    const tbText = await tbCsv.text();
    expect(tbText).toContain("Cash-in-hand,Cash,57499.50,Dr,3000.00,1000.00,59499.50,Dr");
    expect(tbText).toContain(
      ",Profit and loss account brought forward (previous years),7499.50,Cr,0.00,0.00,7499.50,Cr",
    );
    expect(tbText).toContain("Total,,,,");

    // a nominal ledger's statement for year 2 agrees with its Trial Balance row: it opens at zero and says why
    await tb2.getByRole("link", { name: "Sales" }).click();
    await expect(page.getByText(/Income and expense ledgers start each financial year at zero/)).toBeVisible();
    await expect(page.getByText("3,000.00 Cr").first()).toBeVisible();

    // ---- Balance Sheet: two profit and loss lines, and Assets = Liabilities and capital ------------------------------
    await page.goto(`/companies/${id}/reports/balance-sheet?asOn=2027-03-31`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const bs = page.getByRole("table", { name: /Balance Sheet as at/ });
    await expect(bs.getByRole("row", { name: /Ledger: Cash/ })).toContainText("59,499.50");
    await expect(bs.getByRole("row", { name: /Ledger: Owner Capital/ })).toContainText("50,000.00");
    await expect(
      bs.getByRole("row", { name: /Profit and loss account brought forward \(previous years\)/ }),
    ).toContainText("7,499.50");
    await expect(bs.getByRole("row", { name: /Profit and loss account \(current year\)/ })).toContainText("2,000.00");
    await expect(bs.getByRole("row", { name: /^Total assets/ })).toContainText("59,499.50");
    await expect(bs.getByRole("row", { name: /^Total liabilities and capital/ })).toContainText("59,499.50");
    await expect(bs.getByText("Sales", { exact: true })).toHaveCount(0); // income and expense ledgers are not on the sheet
    const bsHref = await page.getByRole("link", { name: "Export CSV" }).getAttribute("href");
    const bsText = await (await page.request.get(bsHref!)).text();
    expect(bsText).toContain(
      "Liabilities and capital,,Profit and loss account brought forward (previous years),7499.50,Cr",
    );
    expect(bsText).toContain("Liabilities and capital,,Profit and loss account (current year),2000.00,Cr");
    expect(bsText).toContain("must be 0.00),,,0.00,");
    // the end of year 1: nothing brought forward, the whole result is the current year's
    await page.goto(`/companies/${id}/reports/balance-sheet?asOn=2026-03-31`);
    const bs1 = page.getByRole("table", { name: /Balance Sheet as at/ });
    await expect(
      bs1.getByRole("row", { name: /Profit and loss account brought forward \(previous years\)/ }),
    ).toContainText("0.00");
    await expect(bs1.getByRole("row", { name: /Profit and loss account \(current year\)/ })).toContainText("7,499.50");
    await expect(bs1.getByRole("row", { name: /^Total assets/ })).toContainText("57,499.50");

    // ---- year-end page of year 2: a draft and the missing next year block the lock ------------------------------------
    await page.goto(`/companies/${id}/vouchers/new?type=journal`);
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Date", { exact: true }).fill("2026-08-01");
    await fillLine(page, 1, "Shop Rent", "Debit", "999999");
    await fillLine(page, 2, "Cash", "Credit", "999999");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved. Keep editing it, or post it when it is ready.")).toBeVisible();
    const draftUrl = page.url().split("?")[0]!;

    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("link", { name: "Year-end for 2026-27" }).click();
    await expect(page.getByRole("heading", { name: "Year-end for 2026-27", level: 1 })).toBeVisible();
    await expect(page.getByText("Balances carry forward automatically; no closing entry is posted.")).toBeVisible();
    const checklist = page.getByRole("list", { name: "Year-end checklist" });
    await expect(
      checklist.getByRole("listitem").filter({ hasText: "No draft vouchers dated in this year" }),
    ).toContainText("Needs attention");
    await expect(checklist.getByRole("listitem").filter({ hasText: "No unposted invoice drafts" })).toContainText(
      "Done",
    );
    await expect(
      checklist.getByRole("listitem").filter({ hasText: "Trial Balance debits equal credits" }),
    ).toContainText("Done");
    await expect(checklist.getByRole("listitem").filter({ hasText: "The next financial year exists" })).toContainText(
      "Needs attention",
    );
    const lock = page.getByRole("button", { name: "Lock this year" });
    await expect(lock).toBeDisabled();
    // the preview: closing balances of the real ledgers and the profit so far (12,000 + 3,000 - 4,500.50 - 1,000 = 9,499.50)
    const preview = page.getByRole("table", { name: "Balances that carry forward from 2026-27" });
    await expect(preview.getByRole("row").filter({ hasText: "Cash" })).toContainText("59,499.50 Dr");
    await expect(preview.getByRole("row").filter({ hasText: "Owner Capital" })).toContainText("50,000.00 Cr");
    await expect(preview.getByRole("row").filter({ hasText: "Profit and loss account" })).toContainText("9,499.50 Cr");
    await expect(preview.getByRole("row").filter({ hasText: "Debit balances" })).toContainText("59,499.50");
    await expect(preview.getByRole("row").filter({ hasText: "Credit balances" })).toContainText("59,499.50");
    // Sales and Shop Rent are not carried forward: they start the new year at zero
    await expect(preview.getByText("Sales", { exact: true })).toHaveCount(0);
    await expect(preview.getByText("Shop Rent")).toHaveCount(0);
    // the page posts nothing: still the same five posted journals (the reports above are unchanged)

    // the way to fix the missing next year leads to the create form, pre-filled with the next year
    await page.getByRole("link", { name: "Create the next financial year" }).click();
    await expect(page.getByLabel("Label")).toHaveValue("2027-28");
    await expect(page.getByLabel("First day")).toHaveValue("2027-04-01");
    await expect(page.getByLabel("Last day (inclusive)")).toHaveValue("2028-03-31");
    await page.getByRole("button", { name: "Create financial year" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Financial year created." })).toBeVisible();

    // the draft is discarded (it never reached the books): the checklist is then all done
    await page.goto(draftUrl);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Discard draft" }).click();
    await page.getByRole("button", { name: "Confirm discard" }).click();
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("link", { name: "Year-end for 2026-27" }).click();
    await expect(page.getByText("Needs attention")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Lock this year" })).toBeEnabled();

    // ---- year 1: lock it from its year-end page; the existing lock and re-open rules stay ---------------------------------
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("link", { name: "Year-end for 2025-26" }).click();
    await expect(page.getByRole("heading", { name: "Year-end for 2025-26", level: 1 })).toBeVisible();
    await expect(page.getByText("Needs attention")).toHaveCount(0);
    const year1Preview = page.getByRole("table", { name: "Balances that carry forward from 2025-26" });
    await expect(year1Preview.getByRole("row").filter({ hasText: "Cash" })).toContainText("57,499.50 Dr");
    await expect(year1Preview.getByRole("row").filter({ hasText: "Profit and loss account" })).toContainText(
      "7,499.50 Cr",
    );
    await page.getByRole("button", { name: "Lock this year" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Financial year locked." })).toBeVisible();
    await expect(page.getByText(/This year is locked/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Lock this year" })).toHaveCount(0);

    // the list shows it locked; re-opening is the existing rule: a written reason of at least 30 characters
    await page.goto(`/companies/${id}/financial-years`);
    await expect(
      page.getByRole("list", { name: "Financial years" }).getByText("locked", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Reason for re-opening 2025-26 (required)")).toHaveAttribute("minlength", "30");

    // locking posted nothing: year 2's opening is still year 1's closing and the books still agree
    await page.goto(`/companies/${id}/reports/trial-balance?from=2026-04-01&to=2027-03-31`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    await expect(
      page
        .getByRole("table", { name: /Trial Balance from/ })
        .getByRole("row")
        .filter({ hasText: "Ledger: Cash" }),
    ).toContainText("57,499.50 Dr");

    // another company's or a made-up year is the same 404; a phone does not scroll sideways
    for (const path of [
      `/companies/${id}/financial-years/00000000-0000-4000-8000-000000000001/close`,
      `/companies/00000000-0000-4000-8000-00000000a001/financial-years/00000000-0000-4000-8000-000000000001/close`,
      `/companies/${id}/financial-years/not-a-year/close`,
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("link", { name: "Year-end for 2026-27" }).click();
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(page.getByRole("heading", { name: "Year-end for 2026-27", level: 1 })).toBeVisible();
    await noSidewaysScroll(page);
    expect(problems.filter((p) => !/404|400|Failed to load resource/.test(p))).toEqual([]);
  });

  test("a member without fy.manage has no year-end link and gets the same 404 as a missing page", async ({ page }) => {
    await signInAndWait(page, "bob"); // an Accountant at Sharma Traders: may view financial years, may not manage them
    const sharma = company("sharma").id;
    await page.goto(`/companies/${sharma}/financial-years`);
    await expect(page.getByRole("heading", { name: "Financial years", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Year-end for/ })).toHaveCount(0);
    const response = await page.goto(`/companies/${sharma}/financial-years/00000000-0000-4000-8000-000000000001/close`);
    expect(response?.status()).toBe(404);
  });
});
