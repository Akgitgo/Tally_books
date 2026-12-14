/**
 * Sales invoices and purchase bills end to end (Phase 3a, D-058), production build, real Auth, real PostgreSQL: a new
 * company gets a financial year, the PROVISIONAL starter chart, ledgers and parties; a sales invoice is refused until the
 * company chooses a Round Off ledger (the one rule: only the FINAL total is rounded, to the whole rupee, CA-12); it is
 * posted with a number, printed, paid through a receipt, reversed and replaced; a purchase bill follows; the receivables
 * and payables ageing show exact figures; a Viewer reads everything and changes nothing; another company is a 404.
 * Numbering and the voucher-type rules are PROVISIONAL (CA-07, CA-14): these tests check the engine's guarantees.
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

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

async function addLedger(page: Page, id: string, group: string, name: string): Promise<void> {
  await page.goto(`/companies/${id}/accounts`);
  await page.getByRole("button", { name: `Add ledger to ${group}` }).click();
  const form = page.getByRole("group", { name: `Add a ledger to ${group}` });
  await form.getByLabel("Ledger name").fill(name);
  await form.getByRole("button", { name: "Create ledger" }).click();
  await expect(page.getByText(`Ledger added: ${name}.`)).toBeVisible();
}

/** Pick a party in the header's party picker by typing and pressing Enter. */
async function pickParty(page: Page, label: "Customer" | "Supplier", search: string): Promise<void> {
  const picker = page.getByRole("combobox", { name: label });
  await picker.click();
  await picker.fill(search);
  await picker.press("Enter");
}

/** Fill line `n`: description, quantity, rate, and (when given) the ledger by typing and pressing Enter. */
async function fillLine(
  page: Page,
  n: number,
  description: string,
  quantity: string,
  rate: string,
  ledger?: string,
): Promise<void> {
  await page.getByLabel(`Description for line ${n}`, { exact: true }).fill(description);
  await page.getByLabel(`Quantity for line ${n}`, { exact: true }).fill(quantity);
  await page.getByLabel(`Rate for line ${n}`, { exact: true }).fill(rate);
  if (ledger) {
    const picker = page.getByRole("combobox", { name: `Ledger for line ${n}` });
    await picker.click();
    await picker.fill(ledger);
    await picker.press("Enter");
  }
}

test.describe("invoices and bills", () => {
  test("a sales invoice is refused until a Round Off ledger is chosen, then posts, prints, is paid, reversed and replaced; a purchase bill and the ageing follow", async ({
    page,
    context,
  }) => {
    test.setTimeout(420_000);
    const problems = watchForProblems(page);
    const u = await newUser("invoice");
    await signInWith(page, u.email, u.password);
    await expect(page).toHaveURL(/\/companies$/);
    const id = await createCompanyAs(page, `Invoice Co ${Date.now()}`, u.email);

    // set-up: a financial year around today, the provisional chart, ledgers (a Round Off ledger exists but is NOT chosen yet)
    await page.goto(`/companies/${id}/financial-years`);
    await page.getByRole("button", { name: "Create financial year" }).click();
    await expect(page.getByRole("list", { name: "Financial years" }).getByText("open", { exact: true })).toBeVisible();
    await page.goto(`/companies/${id}/accounts`);
    await page.getByRole("button", { name: "Load the starter chart" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Starter chart loaded: 26 groups" })).toBeVisible();
    await addLedger(page, id, "Cash-in-hand", "Cash");
    await addLedger(page, id, "Sales Accounts", "Sales");
    await addLedger(page, id, "Purchase Accounts", "Purchases");
    await addLedger(page, id, "Indirect Expenses", "Round Off");

    // a customer and a supplier (parties are ledgers with a label)
    await page.goto(`/companies/${id}/parties`);
    await page.getByRole("button", { name: "Add party", exact: true }).click();
    const addParty = page.getByRole("group", { name: "Add a party" });
    await addParty.getByLabel("Name").fill("Mehta & Sons");
    await addParty.getByRole("button", { name: "Save party" }).click();
    const parties = page.getByRole("table", { name: "Parties" });
    await expect(parties.getByText("Mehta & Sons")).toBeVisible();
    await addParty.getByRole("radio", { name: "Supplier" }).check();
    await addParty.getByLabel("Name").fill("Rathi Wholesale");
    await addParty.getByRole("button", { name: "Save party" }).click();
    await expect(parties.getByText("Rathi Wholesale")).toBeVisible();

    // the list starts empty with a next step, and offers both kinds
    await page.goto(`/companies/${id}/invoices`);
    await expect(page.getByRole("heading", { name: "Invoices", level: 1 })).toBeVisible();
    await expect(page.getByText("No invoices or bills yet.")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Create an invoice or bill" }).getByRole("link")).toHaveCount(2);
    await page.getByRole("link", { name: "New sales invoice" }).click();
    await expect(page.getByRole("heading", { name: "New sales invoice", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");

    // the exact lines: 3 x 33.33 = 99.99 and 100.00 give a subtotal of 199.99; ONLY the total is rounded, to 200.00
    await pickParty(page, "Customer", "Mehta");
    await fillLine(page, 1, "Bolts", "3", "33.33", "Sales");
    await fillLine(page, 2, "Washers", "1", "100");
    await expect(page.getByRole("combobox", { name: "Ledger for line 2" })).toHaveValue("Sales"); // a later blank line inherits it
    await expect(page.getByTestId("line-amount-1")).toHaveText("99.99");
    await expect(page.getByTestId("invoice-subtotal")).toHaveText("₹199.99");
    await expect(page.getByTestId("invoice-round-off")).toHaveText("+0.01");
    await expect(page.getByTestId("invoice-total")).toHaveText("₹200.00");
    await expect(page.getByTestId("invoice-total-words")).toContainText("Rupees Two Hundred Only");
    await expect(page.getByRole("group", { name: "Round Off ledger needed" })).toBeVisible();

    // a line that is not exact to the paisa is refused INLINE with the exact product; nothing is rounded
    await page.getByLabel("Description for line 3", { exact: true }).fill("Odd line");
    await page.getByLabel("Quantity for line 3", { exact: true }).fill("0.5");
    await page.getByLabel("Rate for line 3", { exact: true }).fill("33.33");
    await expect(page.getByText("The exact product is 16.665.")).toBeVisible();
    await expect(page.getByTestId("line-amount-3")).toHaveText("—");
    await expect(page.getByTestId("invoice-subtotal")).toHaveText("₹199.99"); // the refused line counts as nothing
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Fix these before saving" })).toBeVisible();
    await page.getByLabel("Description for line 3", { exact: true }).focus();
    await page.keyboard.press("Alt+Backspace"); // remove the odd line from the keyboard
    await expect(page.getByLabel("Description for line 3", { exact: true })).toHaveCount(0);

    // without a chosen Round Off ledger the database refuses (fixed message) and the form keeps what was typed
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "needs a rounding adjustment" })).toBeVisible();
    await expect(page.getByLabel("Description for line 1", { exact: true })).toHaveValue("Bolts");

    // choose the Round Off ledger on the settings page (another tab: the unsaved invoice stays as typed)
    const settings = await context.newPage();
    await settings.goto(`/companies/${id}/invoices/settings`);
    await expect(settings.getByRole("heading", { name: "Invoice settings", level: 1 })).toBeVisible();
    await expect(settings.getByTestId("round-off-current")).toContainText("Not chosen");
    const choose = settings.getByRole("form", { name: "Choose the Round Off ledger" });
    await choose.getByLabel("Round Off ledger").selectOption({ label: "Round Off (Indirect Expenses)" });
    await choose.getByRole("button", { name: "Use this ledger" }).click();
    await expect(settings.getByRole("status").filter({ hasText: "Round Off ledger chosen" })).toBeVisible();
    await settings.close();

    // post: the number appears; the books hold exactly the three generated postings
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page).toHaveURL(new RegExp(`/invoices/${UUID}\\?notice=posted`));
    await expect(page.getByRole("status").filter({ hasText: "Posted as 1" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Invoice 1", level: 1 })).toBeVisible();
    await expect(page.getByTestId("doc-subtotal")).toHaveText("199.99");
    await expect(page.getByTestId("doc-round-off")).toHaveText("+0.01");
    await expect(page.getByTestId("doc-total")).toHaveText("₹200.00");
    await expect(page.getByTestId("doc-words")).toHaveText("Rupees Two Hundred Only");
    await expect(page.getByRole("heading", { name: /^Payment/ }).getByText("Unpaid", { exact: true })).toBeVisible();
    const postings = page.getByRole("region", { name: "Generated postings" });
    await expect(postings.getByRole("row").filter({ hasText: "Mehta & Sons" })).toContainText("200.00");
    await expect(postings.getByRole("row").filter({ hasText: "Sales" })).toContainText("199.99");
    await expect(postings.getByRole("row").filter({ hasText: "Round Off" })).toContainText("0.01");
    // a posted invoice has no edit controls
    await expect(page.getByRole("button", { name: /Save draft|Discard draft|Save and post/ })).toHaveCount(0);
    const invoiceUrl = page.url().split("?")[0]!;

    // the print page (AC-13): company name, title, number, party, lines, totals, words and the no-GST sentence
    await page.getByRole("link", { name: "Print", exact: true }).first().click();
    await expect(page).toHaveURL(/\/print$/);
    await expect(page.getByRole("heading", { name: "Invoice", level: 1, exact: true })).toBeVisible();
    await expect(page.getByTestId("print-company")).toContainText("Invoice Co");
    await expect(page.getByTestId("print-number")).toHaveText("1");
    await expect(page.getByTestId("print-subtotal")).toHaveText("199.99");
    await expect(page.getByTestId("print-round-off")).toHaveText("+0.01");
    await expect(page.getByTestId("print-total")).toHaveText("₹200.00");
    await expect(page.getByTestId("print-words")).toHaveText("Rupees Two Hundred Only");
    await expect(page.getByTestId("print-gst-note")).toHaveText("GST is not applied by this document.");
    await expect(page.getByRole("table", { name: /Lines of this invoice/ }).getByText("Bolts")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/GSTIN/i);
    await page.emulateMedia({ media: "print" }); // the app chrome is hidden when printing
    await expect(page.locator("aside")).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
    await page.emulateMedia({ media: "screen" });

    // the customer pays: receive 200.00 through Parties; the invoice then shows Paid (oldest invoices are matched first)
    await page.goto(`/companies/${id}/parties`);
    await parties.getByRole("link", { name: "Mehta & Sons" }).first().click();
    await page.getByRole("button", { name: "Receive money" }).click();
    const receive = page.getByRole("group", { name: "Receive money from Mehta & Sons" });
    const accountPicker = receive.getByLabel("Cash or bank account");
    const cashValue = await accountPicker.locator("option").filter({ hasText: "Cash" }).first().getAttribute("value");
    await accountPicker.selectOption(cashValue!);
    await receive.getByLabel("Amount (₹)").fill("200");
    await receive.getByRole("button", { name: "Receive money" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Receipt 1 posted" })).toBeVisible();
    await page.goto(invoiceUrl);
    await expect(page.getByRole("heading", { name: /^Payment/ }).getByText("Paid", { exact: true })).toBeVisible();
    await expect(page.getByTestId("payment-outstanding")).toHaveText("₹0.00");

    // a mistake: reverse with a reason (the reversal is an ordinary voucher), then create and post a replacement
    await page.getByLabel("Reason for reversal").fill("bad");
    await page.getByRole("button", { name: "Reverse this invoice" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /reason/i })).toBeVisible();
    await page.getByLabel("Reason for reversal").fill("Quantity was keyed wrongly");
    await page.getByRole("button", { name: "Reverse this invoice" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Invoice reversed" })).toBeVisible();
    const reversal = page.getByRole("link", { name: /Reversed by voucher 2/ }).first();
    await expect(reversal).toHaveAttribute("href", new RegExp(`/vouchers/${UUID}$`)); // a reversal has no invoice page
    await page.getByRole("button", { name: "Create replacement draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Replacement draft created" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByLabel("Description for line 1", { exact: true })).toHaveValue("Bolts");
    await page.getByLabel("Quantity for line 1", { exact: true }).fill("4"); // 4 x 33.33 = 133.32; subtotal 233.32
    await expect(page.getByTestId("invoice-subtotal")).toHaveText("₹233.32");
    await expect(page.getByTestId("invoice-round-off")).toHaveText("-0.32");
    await expect(page.getByTestId("invoice-total")).toHaveText("₹233.00");
    await expect(page.getByTestId("invoice-total-words")).toContainText("Rupees Two Hundred Thirty Three Only");
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Posted as 3" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Replaces 1" })).toBeVisible();
    await expect(page.getByTestId("doc-round-off")).toHaveText("-0.32");
    // the 200.00 already received is matched to the replacement: partly paid, 33.00 outstanding
    await expect(
      page.getByRole("heading", { name: /^Payment/ }).getByText("Partly paid", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("payment-outstanding")).toHaveText("₹33.00");

    // a purchase bill: its own number series, the supplier's own bill number, no rounding needed
    await page.goto(`/companies/${id}/invoices/new?kind=purchase`);
    await expect(page.getByRole("heading", { name: "New purchase bill", level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await pickParty(page, "Supplier", "Rathi");
    await page.getByLabel("Supplier bill number (optional)").fill("RW/2026/77");
    await fillLine(page, 1, "Steel rods, 12 mm", "100", "42.35", "Purchases");
    await fillLine(page, 2, "Loading and unloading", "1", "265");
    await expect(page.getByTestId("invoice-total")).toHaveText("₹4,500.00");
    await expect(page.getByTestId("invoice-round-off")).toHaveText("0.00");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(new RegExp(`/invoices/${UUID}\\?notice=saved`));
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByLabel("Supplier bill number (optional)")).toHaveValue("RW/2026/77"); // the draft reopens as saved
    await page.getByRole("button", { name: "Save and post" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Posted as 1" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Bill 1", level: 1 })).toBeVisible();

    // the list: both kinds, newest first, Paid / Partly paid / Unpaid and the chain badges; the filters work
    await page.goto(`/companies/${id}/invoices`);
    const list = page.getByRole("table", { name: "Invoices and bills, newest first" });
    await expect(list.getByRole("row")).toHaveCount(4); // header + the bill + the replacement + the reversed original (a reversal is no invoice)
    // the state badges are rendered twice (one layout per screen width, the other hidden by CSS): match the visible one
    await expect(list.getByText("Reversed", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(list.getByText("Replacement", { exact: true }).filter({ visible: true })).toBeVisible();
    await page.goto(`/companies/${id}/invoices?kind=purchase`);
    await expect(page.getByRole("table", { name: /Invoices and bills/ }).getByRole("row")).toHaveCount(2);
    await expect(page.getByTestId("matched-total")).toContainText("₹4,500.00");

    // receivables ageing: the 200.00 receipt is matched to the oldest invoice first; 33.00 is still outstanding
    await page.goto(`/companies/${id}/reports/ageing`);
    await expect(page.getByRole("heading", { name: /Receivables ageing/, level: 1 })).toBeVisible();
    await expect(page.getByTestId("ageing-rule")).toContainText(
      "Payments are matched to the oldest invoices first. Age is counted from the due date (the invoice date when there is none). Buckets are default presentation choices.",
    );
    await expect(page.getByTestId("ageing-total-outstanding")).toHaveText("33.00");
    await expect(page.getByTestId("ageing-earlier")).toHaveText("0.00");
    await expect(page.getByTestId("ageing-balance")).toHaveText("33.00");
    const customerRow = page
      .getByRole("table", { name: /Receivables ageing as at/ })
      .getByRole("row")
      .filter({ hasText: "Mehta & Sons" });
    await expect(customerRow.getByRole("link", { name: /see invoices/ })).toHaveAttribute("href", /\/invoices\?party=/);
    // payables ageing: the bill; a quick date keeps the choice of Payables
    await page.getByRole("link", { name: "Payables (suppliers)" }).click();
    await expect(page).toHaveURL(/kind=payables/);
    await expect(page.getByTestId("ageing-total-outstanding")).toHaveText("4,500.00");
    await expect(page.getByTestId("ageing-balance")).toHaveText("4,500.00");
    await page.getByRole("link", { name: "End of last month" }).click();
    await expect(page).toHaveURL(/kind=payables/);
    await expect(page.getByText("Nothing is outstanding as at")).toBeVisible(); // the bill is dated today, after that date
    // CSV export: UTF-8 BOM, exact decimals, the totals row
    const csv = await page.request.get(`/companies/${id}/reports/ageing/export?kind=payables&asOn=2099-12-31`); // far ahead: every open bill is in a bucket whatever today is
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toContain("attachment");
    const text = await csv.text();
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain("Rathi Wholesale,4500.00");
    expect((await page.request.get(`/companies/${id}/reports/ageing/export?asOn=nonsense`)).status()).toBe(400);

    // the books agree: the Trial Balance balances with the invoices, the reversal and the replacement in it
    await page.goto(`/companies/${id}/reports/trial-balance`);
    await expect(page.getByText("Totals agree")).toBeVisible();
    const tb = page.getByRole("table", { name: /Trial Balance from/ });
    await expect(
      tb.getByRole("row").filter({ hasText: "Mehta & Sons" }).filter({ hasText: "33.00 Dr" }).first(),
    ).toBeVisible();
    await expect(
      tb.getByRole("row").filter({ hasText: "Rathi Wholesale" }).filter({ hasText: "4,500.00 Cr" }).first(),
    ).toBeVisible();
    expect(problems.filter((p) => !/404|Failed to load resource/.test(p))).toEqual([]);
  });

  test("a Viewer reads invoices, settings and ageing without any action, and another company's invoices are not found", async ({
    page,
  }) => {
    await signInAndWait(page, "carol");
    const patel = company("patel").id;
    await page.goto(`/companies/${patel}/invoices`);
    await expect(page.getByRole("heading", { name: "Invoices", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /^New (sales invoice|purchase bill)$/ })).toHaveCount(0);
    await expect(
      page.getByRole("navigation", { name: "Company sections" }).getByRole("link", { name: "Invoices", exact: true }),
    ).toBeVisible();
    const refused = await page.goto(`/companies/${patel}/invoices/new?kind=sales`);
    expect(refused?.status()).toBe(404);
    await page.goto(`/companies/${patel}/invoices/settings`);
    await expect(page.getByRole("heading", { name: "Invoice settings", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: /Use this ledger|Create Round Off ledger/ })).toHaveCount(0);
    await expect(
      page.getByText("Only a member who may edit the company can choose or create the Round Off ledger."),
    ).toBeVisible();
    await page.goto(`/companies/${patel}/reports/ageing`);
    await expect(page.getByRole("heading", { name: /Receivables ageing/, level: 1 })).toBeVisible();
    const other = await page.goto(`/companies/${company("sharma").id}/invoices`);
    expect(other?.status()).toBe(404);
    const otherAgeing = await page.goto(`/companies/${company("sharma").id}/reports/ageing`);
    expect(otherAgeing?.status()).toBe(404);
    const exportOther = await page.request.get(
      `/companies/${company("sharma").id}/reports/ageing/export?asOn=2026-12-01`,
    );
    expect(exportOther.status()).toBe(404);
  });
});
