/**
 * The MVP journeys end to end (post-push verification, 2026-12-01): one fresh company, driven with real clicks and typing
 * in the PRODUCTION build against real Auth and real PostgreSQL, then every report is reconciled THREE ways: against
 * the test's own hand-kept bookkeeping, against SQL run directly on the posted voucher lines, and against what the
 * screen and the CSV exports show. Numbering and the voucher-type rules are PROVISIONAL (CA-07, CA-14); this test
 * checks the engine's guarantees, never that a default is the correct accounting treatment.
 *
 * A throwaway user and company are created for the run: no demo data is changed. Money in this file is BigInt paise
 * (never a JavaScript float), like the application.
 */
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { createCompanyAs, initDemo, newUser, signInWith, watchForProblems } from "./support/helpers";
import { passMfaIfAsked } from "./support/mfa";

test.beforeAll(initDemo);

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

// ---------------------------------------------------------------------------------------------------------------------
// exact money for the test's own bookkeeping

const toPaise = (decimal: string): bigint => {
  const [whole = "0", fraction = ""] = decimal.replace(/,/g, "").split(".");
  return BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
};
const fromPaise = (paise: bigint): string => `${paise / 100n}.${String(paise % 100n).padStart(2, "0")}`;
/** Indian digit grouping, as the screens show amounts (1,23,456.00). */
function inr(paise: bigint): string {
  const whole = String(paise / 100n);
  const head =
    whole.length > 3 ? `${whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${whole.slice(-3)}` : whole;
  return `${head}.${String(paise % 100n).padStart(2, "0")}`;
}

/** What the books must show, kept by hand from the journey's own inputs. */
const expected = new Map<string, { dr: bigint; cr: bigint }>();
function book(lines: Array<[ledger: string, side: "dr" | "cr", amount: string]>): void {
  for (const [ledger, side, amount] of lines) {
    const row = expected.get(ledger) ?? { dr: 0n, cr: 0n };
    row[side] += toPaise(amount);
    expected.set(ledger, row);
  }
}
const netOf = (ledger: string): { paise: bigint; side: "Dr" | "Cr" | "" } => {
  const row = expected.get(ledger) ?? { dr: 0n, cr: 0n };
  if (row.dr === row.cr) return { paise: 0n, side: "" }; // the app shows a settled balance as plain 0.00
  return row.dr > row.cr ? { paise: row.dr - row.cr, side: "Dr" } : { paise: row.cr - row.dr, side: "Cr" };
};

// ---------------------------------------------------------------------------------------------------------------------
// SQL straight on the posted lines (the superuser of the LOCAL stack is used only to READ, as the database tests do)

async function sql<T extends Record<string, string>>(text: string, params: unknown[] = []): Promise<T[]> {
  const lib = await import("../../scripts/db/lib.mjs");
  const client = new pg.Client(lib.localConnection("supabase_admin"));
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

const POSTED_BY_LEDGER = `
  SELECT l.name, COALESCE(SUM(x.debit), 0)::text AS dr, COALESCE(SUM(x.credit), 0)::text AS cr
    FROM app.ledgers l
    LEFT JOIN (SELECT vl.ledger_id, vl.debit, vl.credit
                 FROM app.voucher_lines vl JOIN app.vouchers v ON v.id = vl.voucher_id
                WHERE v.company_id = $1 AND v.status = 'posted') x ON x.ledger_id = l.id
   WHERE l.company_id = $1 GROUP BY l.name ORDER BY l.name`;

// ---------------------------------------------------------------------------------------------------------------------
// small CSV reader (the exports quote only when needed; a BOM leads the file)

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const body = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += c;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function csvOf(page: Page, href: string): Promise<string[][]> {
  const response = await page.request.get(href);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["content-disposition"]).toContain("attachment");
  const text = await response.text();
  expect(text.charCodeAt(0)).toBe(0xfeff);
  return parseCsv(text);
}

// ---------------------------------------------------------------------------------------------------------------------
// page helpers (the same selectors the other journeys use)

async function addLedger(page: Page, id: string, group: string, name: string): Promise<void> {
  await page.goto(`/companies/${id}/accounts`);
  await page.getByRole("button", { name: `Add ledger to ${group}` }).click();
  const form = page.getByRole("group", { name: `Add a ledger to ${group}` });
  await form.getByLabel("Ledger name").fill(name);
  await form.getByRole("button", { name: "Create ledger" }).click();
  await expect(page.getByText(`Ledger added: ${name}.`)).toBeVisible();
}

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

async function openNew(page: Page, id: string, type: "payment" | "receipt" | "contra" | "journal"): Promise<void> {
  await page.goto(`/companies/${id}/vouchers/new?type=${type}`);
  await expect(page.getByRole("heading", { name: `New ${type} voucher`, level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

/** Posts a two-line voucher with the keyboard-first grid; returns the number the books gave it. */
async function enterAndPost(
  page: Page,
  id: string,
  type: "payment" | "receipt" | "contra" | "journal",
  dr: [string, string],
  cr: [string, string],
  narration: string,
): Promise<string> {
  await openNew(page, id, type);
  await fillLine(page, 1, dr[0], "Debit", dr[1]);
  await fillLine(page, 2, cr[0], "Credit", cr[1]);
  await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
  await page.getByLabel("Narration (optional)", { exact: true }).fill(narration);
  await page.getByRole("button", { name: "Save and post" }).click();
  const posted = page.getByRole("status").filter({ hasText: /Posted as \d+/ });
  await expect(posted).toBeVisible();
  book([
    [dr[0], "dr", dr[1]],
    [cr[0], "cr", cr[1]],
  ]);
  return /Posted as (\d+)/.exec(await posted.innerText())![1]!;
}

// ---------------------------------------------------------------------------------------------------------------------

test.describe("MVP journeys", () => {
  // a wrong selector must fail in seconds, not sit until the test timeout
  test.use({ actionTimeout: 30_000 });

  test("set up, enter every voucher type, correct, lock, and reconcile every report against the posted lines", async ({
    page,
  }) => {
    test.setTimeout(480_000);
    const problems = watchForProblems(page);

    // 1-3. login, company selection, dashboard ------------------------------------------------------------------------
    const u = await newUser("mvp");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    await expect(page.getByText("You are not an active member of any company yet.")).toBeVisible();
    const name = `MVP Check Co ${Date.now()}`;
    const id = await createCompanyAs(page, name, u.email);
    await page.goto("/companies");
    // a brand-new Owner is asked for two-step verification on the next request (D-048): pass it like a person would
    await passMfaIfAsked(page, u.email);
    await expect(page).toHaveURL(/\/companies$/);
    await page.getByRole("link", { name: new RegExp(name) }).click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    for (const section of ["Money position", "Quick actions", "Recent vouchers", "Getting started"]) {
      await expect(page.getByRole("heading", { name: section })).toBeVisible();
    }

    // financial year settings, then the provisional chart (journeys 23 and 4) ------------------------------------------
    await page.goto(`/companies/${id}/financial-years`);
    const label = await page.getByLabel("Label").inputValue();
    await page.getByRole("button", { name: "Create financial year" }).click();
    const years = page.getByRole("list", { name: "Financial years" });
    await expect(years.getByText("open", { exact: true })).toBeVisible();
    await page.goto(`/companies/${id}/accounts`);
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();

    // 5. create and configure ledgers ------------------------------------------------------------------------------------
    await addLedger(page, id, "Cash-in-hand", "Cash");
    await addLedger(page, id, "Bank Accounts", "HDFC Bank");
    await addLedger(page, id, "Indirect Expenses", "Shop Rent");
    await addLedger(page, id, "Sales Accounts", "Sales");
    await addLedger(page, id, "Capital Account", "Owner Capital");
    await page.goto(`/companies/${id}/accounts`);
    for (const ledger of ["Cash", "HDFC Bank", "Shop Rent", "Sales", "Owner Capital"]) {
      await expect(page.getByText(ledger, { exact: true }).first()).toBeVisible();
    }

    // 7. customers and suppliers ------------------------------------------------------------------------------------------
    await page.goto(`/companies/${id}/parties`);
    await page.getByRole("button", { name: "Add party", exact: true }).click();
    const addCustomer = page.getByRole("group", { name: "Add a party" });
    await addCustomer.getByLabel("Name").fill("Mehta & Sons");
    await addCustomer.getByRole("button", { name: "Save party" }).click();
    const parties = page.getByRole("table", { name: "Parties" });
    await expect(parties.getByText("Mehta & Sons")).toBeVisible();
    // the form stays open after saving, so the supplier goes through the same form (a second click would close it)
    const addSupplier = page.getByRole("group", { name: "Add a party" });
    await expect(addSupplier).toBeVisible();
    await addSupplier.getByRole("radio", { name: "Supplier" }).check();
    await addSupplier.getByLabel("Name").fill("Rathi Wholesale");
    await addSupplier.getByRole("button", { name: "Save party" }).click();
    await expect(parties.getByText("Rathi Wholesale")).toBeVisible();
    await expect(parties.getByRole("row").filter({ hasText: "Mehta & Sons" })).toContainText("Customer");
    await expect(parties.getByRole("row").filter({ hasText: "Rathi Wholesale" })).toContainText("Supplier");

    // 6. opening balances: unbalanced cannot be posted, balanced posts as one journal ----------------------------------------
    await page.goto(`/companies/${id}/vouchers/opening`);
    await expect(page.getByRole("heading", { name: "Opening balances", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Debit amount for Cash", { exact: true }).fill("10000");
    await expect(page.getByText("Not balanced")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save and post" })).toBeDisabled();
    await page.getByLabel("Debit amount for HDFC Bank", { exact: true }).fill("40000");
    await page.getByLabel("Debit amount for Mehta & Sons", { exact: true }).fill("5000");
    await page.getByLabel("Credit amount for Rathi Wholesale", { exact: true }).fill("3000");
    await page.getByLabel("Credit amount for Owner Capital", { exact: true }).fill("52000");
    await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("heading", { name: "Opening balances already entered" })).toBeVisible();
    book([
      ["Cash", "dr", "10000"],
      ["HDFC Bank", "dr", "40000"],
      ["Mehta & Sons", "dr", "5000"],
      ["Rathi Wholesale", "cr", "3000"],
      ["Owner Capital", "cr", "52000"],
    ]);

    // 8-9, 11-13. payment: SAVE DRAFT first, edit it, then post ---------------------------------------------------------
    await openNew(page, id, "payment");
    await fillLine(page, 1, "Shop Rent", "Debit", "2000");
    await fillLine(page, 2, "Cash", "Credit", "2000");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(new RegExp(`/vouchers/${UUID}\\?notice=saved`));
    await expect(page.getByText("Draft saved. Keep editing it, or post it when it is ready.")).toBeVisible();
    await page.waitForLoadState("networkidle");
    // the list shows a draft with no number, and the books do not include it yet
    expect(
      (
        await sql<{ n: string }>(
          `SELECT count(*)::text AS n FROM app.vouchers WHERE company_id=$1 AND status='draft'`,
          [id],
        )
      )[0]!.n,
    ).toBe("1");
    // the draft is editable: correct the amount, then post it
    await page.getByLabel("Debit for line 1", { exact: true }).fill("3000");
    await page.getByLabel("Credit for line 2", { exact: true }).fill("3000");
    await page.getByLabel("Narration (optional)", { exact: true }).fill("Shop rent for the month");
    await page.getByRole("button", { name: "Save and post" }).click();
    const paymentPosted = page.getByRole("status").filter({ hasText: /Posted as \d+/ });
    await expect(paymentPosted).toBeVisible();
    const paymentNo = /Posted as (\d+)/.exec(await paymentPosted.innerText())![1]!;
    await expect(page.getByRole("heading", { name: `Payment voucher ${paymentNo}`, level: 1 })).toBeVisible();
    book([
      ["Shop Rent", "dr", "3000"],
      ["Cash", "cr", "3000"],
    ]);
    // 15. a POSTED voucher has no edit controls at all (the database also refuses any change: tests/db/vouchers.test.ts)
    await expect(page.getByRole("button", { name: /Save draft|Discard draft|Save and post/ })).toHaveCount(0);
    await expect(page.getByLabel("Debit for line 1", { exact: true })).toHaveCount(0);
    const paymentUrl = page.url().split("?")[0]!;
    expect(
      (
        await sql<{ n: string }>(
          `SELECT count(*)::text AS n FROM app.vouchers WHERE company_id=$1 AND status='draft'`,
          [id],
        )
      )[0]!.n,
    ).toBe("0");

    // 9. receipt, 10. contra --------------------------------------------------------------------------------------------
    await enterAndPost(page, id, "receipt", ["HDFC Bank", "8000"], ["Sales", "8000"], "Cash sale banked");
    await enterAndPost(page, id, "contra", ["Cash", "5000"], ["HDFC Bank", "5000"], "Cash withdrawn from bank");

    // 14. unbalanced journal cannot be posted, and nothing is saved -----------------------------------------------------
    const before = (
      await sql<{ n: string }>(`SELECT count(*)::text AS n FROM app.vouchers WHERE company_id=$1`, [id])
    )[0]!.n;
    await openNew(page, id, "journal");
    await fillLine(page, 1, "Shop Rent", "Debit", "100");
    await fillLine(page, 2, "Owner Capital", "Credit", "90");
    await expect(page.getByText("Not balanced")).toBeVisible();
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "does not balance" })).toBeVisible();
    expect(
      (await sql<{ n: string }>(`SELECT count(*)::text AS n FROM app.vouchers WHERE company_id=$1`, [id]))[0]!.n,
    ).toBe(before);

    // 11. journal, then 16. reverse and replace it ---------------------------------------------------------------------
    await page.getByLabel("Credit for line 2", { exact: true }).fill("1500");
    await page.getByLabel("Debit for line 1", { exact: true }).fill("1500");
    await page.getByRole("button", { name: "Save and post" }).click();
    const journalPosted = page.getByRole("status").filter({ hasText: /Posted as \d+/ });
    await expect(journalPosted).toBeVisible();
    const journalNo = /Posted as (\d+)/.exec(await journalPosted.innerText())![1]!;
    book([
      ["Shop Rent", "dr", "1500"],
      ["Owner Capital", "cr", "1500"],
    ]);
    await page.getByLabel("Reason for reversal").fill("Entered against the wrong ledger");
    await page.getByRole("button", { name: "Reverse this voucher" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Voucher reversed" })).toBeVisible();
    book([
      ["Shop Rent", "cr", "1500"],
      ["Owner Capital", "dr", "1500"],
    ]); // the reversal is the mirror image
    await page.getByRole("button", { name: "Create replacement draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Replacement draft created" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Debit for line 1", { exact: true }).fill("1800");
    await page.getByLabel("Credit for line 2", { exact: true }).fill("1800");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("link", { name: `Replaces ${journalNo}` })).toBeVisible();
    book([
      ["Shop Rent", "dr", "1800"],
      ["Owner Capital", "cr", "1800"],
    ]);

    // 7 again: pay the supplier and receive from the customer through Parties (ordinary vouchers under the hood) ----------
    await page.goto(`/companies/${id}/parties`);
    await page.getByRole("table", { name: "Parties" }).getByRole("link", { name: "Rathi Wholesale" }).first().click();
    await page.getByRole("button", { name: "Pay money" }).click();
    const pay = page.getByRole("group", { name: "Pay money to Rathi Wholesale" });
    const bankValue = await pay
      .getByLabel("Cash or bank account")
      .locator("option")
      .filter({ hasText: "HDFC Bank" })
      .first()
      .getAttribute("value");
    await pay.getByLabel("Cash or bank account").selectOption(bankValue!);
    await pay.getByLabel("Amount (₹)").fill("3000");
    await pay.getByRole("button", { name: "Pay money" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Payment \d+ posted/ })).toBeVisible();
    book([
      ["Rathi Wholesale", "dr", "3000"],
      ["HDFC Bank", "cr", "3000"],
    ]);
    await page.goto(`/companies/${id}/parties`);
    await page.getByRole("table", { name: "Parties" }).getByRole("link", { name: "Mehta & Sons" }).first().click();
    await page.getByRole("button", { name: "Receive money" }).click();
    const receive = page.getByRole("group", { name: "Receive money from Mehta & Sons" });
    const cashValue = await receive
      .getByLabel("Cash or bank account")
      .locator("option")
      .filter({ hasText: "Cash" })
      .first()
      .getAttribute("value");
    await receive.getByLabel("Cash or bank account").selectOption(cashValue!);
    await receive.getByLabel("Amount (₹)").fill("5000");
    await receive.getByRole("button", { name: "Receive money" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Receipt \d+ posted/ })).toBeVisible();
    book([
      ["Cash", "dr", "5000"],
      ["Mehta & Sons", "cr", "5000"],
    ]);
    await page.goto(`/companies/${id}/parties`);
    const register = page.getByRole("table", { name: "Parties" });
    await expect(register.getByRole("row").filter({ hasText: "Rathi Wholesale" })).toContainText("Settled");
    await expect(register.getByRole("row").filter({ hasText: "Mehta & Sons" })).toContainText("Settled");

    // 23. financial year LOCKED: a draft cannot be posted into it; re-open with a reason and it can --------------------------
    await openNew(page, id, "payment");
    await fillLine(page, 1, "Shop Rent", "Debit", "100");
    await fillLine(page, 2, "Cash", "Credit", "100");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved. Keep editing it, or post it when it is ready.")).toBeVisible();
    const draftUrl = page.url().split("?")[0]!;
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("button", { name: `Lock ${label}` }).click();
    await expect(years.getByText("locked", { exact: true })).toBeVisible();
    await page.goto(draftUrl);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That financial year is locked" })).toBeVisible();
    await page.goto(`/companies/${id}/financial-years`);
    await page
      .getByLabel(`Reason for re-opening ${label} (required)`)
      .fill("Posting a rent payment that was still owed");
    await page.getByRole("button", { name: `Re-open ${label}` }).click();
    await expect(years.getByText("open", { exact: true })).toBeVisible();
    await page.goto(draftUrl);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Posted as \d+/ })).toBeVisible();
    book([
      ["Shop Rent", "dr", "100"],
      ["Cash", "cr", "100"],
    ]);

    // the posted payment from earlier is still untouched and still has no edit controls
    await page.goto(paymentUrl);
    await expect(page.getByRole("heading", { name: `Payment voucher ${paymentNo}`, level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: /Save draft|Save and post/ })).toHaveCount(0);

    // 17-20. reports: reconcile screen, CSV, SQL and the hand-kept books -----------------------------------------------------
    const fy = (
      await sql<{ s: string; e: string }>(
        `SELECT start_date::text AS s, end_date::text AS e FROM app.financial_years WHERE company_id=$1`,
        [id],
      )
    )[0]!;
    const period = `from=${fy.s}&to=${fy.e}`;

    // SQL on the posted lines versus the hand-kept books: nothing but posted vouchers counts
    const sqlRows = await sql<{ name: string; dr: string; cr: string }>(POSTED_BY_LEDGER, [id]);
    expect(sqlRows.map((r) => r.name).sort()).toEqual([...expected.keys()].sort());
    for (const r of sqlRows) {
      expect({ ledger: r.name, dr: toPaise(r.dr), cr: toPaise(r.cr) }).toEqual({
        ledger: r.name,
        dr: expected.get(r.name)!.dr,
        cr: expected.get(r.name)!.cr,
      });
    }
    const totalDr = sqlRows.reduce((s, r) => s + toPaise(r.dr), 0n);
    const totalCr = sqlRows.reduce((s, r) => s + toPaise(r.cr), 0n);
    expect(totalDr).toBe(totalCr); // INV-01 across the whole company

    // Trial Balance on screen
    await page.goto(`/companies/${id}/reports/trial-balance?${period}`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb = page.getByRole("table", { name: /Trial Balance from/ });
    for (const [ledger] of expected) {
      const { paise, side } = netOf(ledger);
      const row = tb.getByRole("row").filter({ hasText: ledger });
      // a settled ledger (customer paid in full, supplier paid in full) is plain 0.00; its exact figures are checked in the CSV
      await expect(
        paise === 0n ? row.first() : row.filter({ hasText: `${inr(paise)} ${side}` }).first(),
        `Trial Balance row for ${ledger}`,
      ).toBeVisible();
    }

    // Trial Balance CSV: every ledger's Debit, Credit and Closing equals the SQL sums and the hand-kept books
    const tbCsv = await csvOf(page, `/companies/${id}/reports/trial-balance/export?${period}`);
    expect(tbCsv[0]).toEqual([
      "Group",
      "Ledger",
      "Opening",
      "Opening Dr/Cr",
      "Debit",
      "Credit",
      "Closing",
      "Closing Dr/Cr",
    ]);
    const tbLedgers = tbCsv.filter((r) => r[1] !== "" && r[0] !== "Group");
    expect(tbLedgers.map((r) => r[1]).sort()).toEqual([...expected.keys()].sort());
    for (const r of tbLedgers) {
      const want = expected.get(r[1]!)!;
      const { paise, side } = netOf(r[1]!);
      expect({ ledger: r[1], dr: toPaise(r[4]!), cr: toPaise(r[5]!), closing: toPaise(r[6]!), side: r[7] }).toEqual({
        ledger: r[1],
        dr: want.dr,
        cr: want.cr,
        closing: paise,
        side,
      });
    }
    const tbTotal = tbCsv.find((r) => r[0] === "Total")!;
    expect(toPaise(tbTotal[4]!)).toBe(totalDr);
    expect(toPaise(tbTotal[5]!)).toBe(totalCr);

    // Day Book: every posted line of every voucher (including the reversal and replacement), totals equal SQL
    await page.goto(`/companies/${id}/reports/day-book?${period}`);
    for (const type of ["Payment", "Receipt", "Contra", "Journal"]) {
      await expect(page.getByText(new RegExp(`${type} \\d+`)).first()).toBeVisible();
    }
    const dbCsv = await csvOf(page, `/companies/${id}/reports/day-book/export?${period}`);
    const lineCount = (
      await sql<{ n: string }>(
        `SELECT count(*)::text AS n FROM app.voucher_lines vl JOIN app.vouchers v ON v.id=vl.voucher_id WHERE v.company_id=$1 AND v.status='posted'`,
        [id],
      )
    )[0]!.n;
    const dbLines = dbCsv.slice(1).filter((r) => r[0] !== "Total");
    expect(String(dbLines.length)).toBe(lineCount);
    const dbTotal = dbCsv.find((r) => r[0] === "Total")!;
    expect(toPaise(dbTotal[5]!)).toBe(totalDr);
    expect(toPaise(dbTotal[6]!)).toBe(totalCr);

    // Ledger statement for Cash: opens from the Trial Balance, closing balance equals the books, CSV agrees
    await page.goto(`/companies/${id}/reports/trial-balance?${period}`);
    await page
      .getByRole("table", { name: /Trial Balance from/ })
      .getByRole("link", { name: "Cash", exact: true })
      .click();
    // wait for the ledger page itself: the Trial Balance also says "Closing balance" and shows the same amount
    await page.waitForURL(/\/reports\/ledger\?/);
    await expect(page.getByRole("heading", { name: /Ledger statement/i, level: 1 })).toBeVisible();
    const cash = netOf("Cash");
    await expect(page.getByText(/Closing balance/).first()).toBeVisible();
    await expect(page.getByText(`${inr(cash.paise)} ${cash.side}`).first()).toBeVisible();
    const ledgerCsv = await csvOf(page, (await page.getByRole("link", { name: "Export CSV" }).getAttribute("href"))!);
    expect(ledgerCsv.map((r) => r.join("|")).join("\n"), "ledger statement CSV").toContain("Closing balance");
    const closing = ledgerCsv.find((r) => r[3] === "Closing balance")!;
    expect({ amount: toPaise(closing[6]!), side: closing[7] }).toEqual({ amount: cash.paise, side: cash.side });
    const periodTotal = ledgerCsv.find((r) => r[3] === "Period total")!;
    expect(toPaise(periodTotal[4]!)).toBe(expected.get("Cash")!.dr);
    expect(toPaise(periodTotal[5]!)).toBe(expected.get("Cash")!.cr);

    // 21. user roles and permissions ---------------------------------------------------------------------------------------
    await page.goto(`/companies/${id}/roles`);
    await expect(page.getByRole("heading", { name: "Roles and permissions", level: 1 })).toBeVisible();
    for (const role of ["Owner", "Accountant", "Viewer"]) {
      await expect(page.getByText(role, { exact: true }).first()).toBeVisible();
    }
    await page.goto(`/companies/${id}/members`);
    await expect(page.getByRole("cell", { name: "Owner" })).toBeVisible();

    // 22. audit history: who did what, for every kind of change made above ---------------------------------------------------
    // The page shows 50 rows per page: for each kind of change the rows on screen must equal the rows the database holds.
    const audit = async (entity: string, action: "insert" | "update", exactly?: number) => {
      const inDb = Number(
        (
          await sql<{ n: string }>(
            `SELECT count(*)::text AS n FROM app.audit_log WHERE company_id=$1 AND entity_type=$2 AND action=$3`,
            [id, entity, action],
          )
        )[0]!.n,
      );
      expect(inDb, `${entity} ${action} in the audit log`).toBeGreaterThanOrEqual(1);
      if (exactly !== undefined) expect(inDb).toBe(exactly);
      expect(inDb).toBeLessThanOrEqual(50);
      await page.goto(`/companies/${id}/audit?entity=${entity}`);
      await expect(page.getByRole("row").filter({ hasText: `${entity} ${action}` })).toHaveCount(inDb);
    };
    await audit("vouchers", "insert");
    await audit("vouchers", "update"); // postings and draft edits
    await audit("ledgers", "insert", 7); // 5 ledgers + 2 parties
    await audit("voucher_reversals", "insert", 1);
    await audit("financial_years", "update", 2); // locked, then re-opened

    expect(problems.filter((p) => !/404|Failed to load resource/.test(p))).toEqual([]);
    expect(fromPaise(totalDr)).toBe(fromPaise(totalCr));
  });
});
