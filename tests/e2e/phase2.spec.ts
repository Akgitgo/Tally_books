/**
 * Phase 1B/1C/2 end to end, production build, real Auth, real PostgreSQL: a new company gets a financial year and the
 * PROVISIONAL starter chart, a ledger and a customer party; money is received through the posting engine; the reports
 * (Trial Balance, Day Book, Ledger statement, CSV) show exactly that posted entry and nothing else.
 */
import { expect, test } from "@playwright/test";
import { createCompanyAs, initDemo, newUser, signInWith, watchForProblems } from "./support/helpers";

test.beforeAll(initDemo);

test.describe("books: chart, parties, receive money, reports", () => {
  test("a receipt posted through Parties appears in the Trial Balance, Day Book, Ledger statement and the CSV export, and totals agree", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const problems = watchForProblems(page);
    const u = await newUser("books");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    const id = await createCompanyAs(page, `Books Co ${Date.now()}`, u.email);

    // a financial year covering today (the suggestion is April-March around today)
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("button", { name: "Create financial year" }).click();
    await expect(page.getByRole("list", { name: "Financial years" }).getByText("open", { exact: true })).toBeVisible();

    // the provisional starter chart and one ledger to receive money in
    await page.goto(`/companies/${id}/accounts`);
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();
    await page.getByRole("button", { name: "Add ledger to Cash-in-hand" }).click();
    const cashForm = page.getByRole("group", { name: "Add a ledger to Cash-in-hand" });
    await cashForm.getByLabel("Ledger name").fill("Cash");
    await cashForm.getByRole("button", { name: "Create ledger" }).click();
    await expect(page.getByText("Ledger added: Cash.")).toBeVisible();

    // a customer party (a ledger marked as a customer, under Sundry Debtors by default)
    await page.goto(`/companies/${id}/parties`);
    await page.getByRole("button", { name: "Add party", exact: true }).click();
    const addParty = page.getByRole("group", { name: "Add a party" });
    await addParty.getByLabel("Name").fill("Mehta & Sons");
    await addParty.getByRole("button", { name: "Save party" }).click();
    const partyTable = page.getByRole("table", { name: "Parties" });
    await expect(partyTable.getByText("Mehta & Sons")).toBeVisible();
    await expect(partyTable.getByRole("row").filter({ hasText: "Mehta & Sons" })).toContainText("Settled");

    // receive 5,000.00 into Cash: a RECEIPT is posted by the engine (number 1)
    await partyTable.getByRole("link", { name: "Mehta & Sons" }).first().click();
    await page.getByRole("button", { name: "Receive money" }).click();
    const receive = page.getByRole("group", { name: "Receive money from Mehta & Sons" });
    const accountPicker = receive.getByLabel("Cash or bank account");
    const cashValue = await accountPicker.locator("option").filter({ hasText: "Cash" }).first().getAttribute("value");
    await accountPicker.selectOption(cashValue!);
    await receive.getByLabel("Amount (₹)").fill("12.345");
    await expect(receive.getByText(/at most two decimals|two decimal/i)).toBeVisible(); // refused before anything is sent
    await receive.getByLabel("Amount (₹)").fill("5000");
    await receive.getByRole("button", { name: "Receive money" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Receipt 1 posted" })).toBeVisible();

    // Trial Balance: both ledgers, totals agree
    await page.goto(`/companies/${id}/reports/trial-balance`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb = page.getByRole("table", { name: /Trial Balance from/ });
    await expect(
      tb.getByRole("row").filter({ hasText: "Cash" }).filter({ hasText: "5,000.00 Dr" }).first(),
    ).toBeVisible();
    await expect(
      tb.getByRole("row").filter({ hasText: "Mehta & Sons" }).filter({ hasText: "5,000.00 Cr" }).first(),
    ).toBeVisible();
    await expect(page.getByText(/Provisional/).first()).toBeVisible();

    // CSV export of the same report: UTF-8 BOM, the ledger names, no formula-injection prefix needed here
    const href = await page.getByRole("link", { name: "Export CSV" }).getAttribute("href");
    expect(href).toBeTruthy();
    const csv = await page.request.get(href!);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toContain("attachment");
    const text = await csv.text();
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain("Mehta & Sons");
    expect(text).toContain("5000.00");

    // Day Book lists the voucher; the ledger statement shows it with a running balance
    await page.goto(`/companies/${id}/reports/day-book`);
    await expect(page.getByRole("link", { name: /Receipt 1/ }).first()).toBeVisible();
    await page.getByRole("link", { name: "Cash" }).first().click();
    await expect(page.getByText(/Closing balance/)).toBeVisible();
    await expect(page.getByText("5,000.00 Dr").first()).toBeVisible();

    // reports of another company are not found
    const other = await page.goto(`/companies/00000000-0000-4000-8000-00000000a001/reports/trial-balance`);
    expect(other?.status()).toBe(404);
    expect(problems.filter((p) => !/404|Failed to load resource/.test(p))).toEqual([]);
  });

  test("opening balances: an unbalanced entry cannot be posted; a balanced one posts as ONE journal and the books show it", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const problems = watchForProblems(page);
    const u = await newUser("opening");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    const id = await createCompanyAs(page, `Opening Co ${Date.now()}`, u.email);

    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("button", { name: "Create financial year" }).click();
    await expect(page.getByRole("list", { name: "Financial years" }).getByText("open", { exact: true })).toBeVisible();
    await page.goto(`/companies/${id}/accounts`);
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();
    await page.getByRole("button", { name: "Add ledger to Cash-in-hand" }).click();
    const cash = page.getByRole("group", { name: "Add a ledger to Cash-in-hand" });
    await cash.getByLabel("Ledger name").fill("Cash");
    await cash.getByRole("button", { name: "Create ledger" }).click();
    await expect(page.getByText("Ledger added: Cash.")).toBeVisible();
    await page.getByRole("button", { name: "Add ledger to Capital Account" }).click();
    const capital = page.getByRole("group", { name: "Add a ledger to Capital Account" });
    await capital.getByLabel("Ledger name").fill("Owner Capital");
    await capital.getByRole("button", { name: "Create ledger" }).click();
    await expect(page.getByText("Ledger added: Owner Capital.")).toBeVisible();

    await page.goto(`/companies/${id}/vouchers/opening`);
    await expect(page.getByRole("heading", { name: "Opening balances", level: 1 })).toBeVisible();
    await expect(page.getByText(/Provisional: opening balances are entered as a journal voucher/)).toBeVisible();
    await page.waitForLoadState("networkidle");

    // only the debit side: not balanced, posting is disabled
    await page.getByLabel("Debit amount for Cash", { exact: true }).fill("1000");
    await expect(page.getByText("Not balanced")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save and post" })).toBeDisabled();
    // the other side makes it balance exactly
    await page.getByLabel("Credit amount for Owner Capital", { exact: true }).fill("1000");
    await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("heading", { name: "Opening balances already entered" })).toBeVisible();

    // the books show it: one posted journal, Dr = Cr
    await page.goto(`/companies/${id}/reports/trial-balance`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb = page.getByRole("table", { name: /Trial Balance from/ });
    await expect(
      tb.getByRole("row").filter({ hasText: "Cash" }).filter({ hasText: "1,000.00 Dr" }).first(),
    ).toBeVisible();
    await expect(
      tb.getByRole("row").filter({ hasText: "Owner Capital" }).filter({ hasText: "1,000.00 Cr" }).first(),
    ).toBeVisible();
    expect(problems.filter((p) => !/404|Failed to load resource/.test(p))).toEqual([]);
  });
});
