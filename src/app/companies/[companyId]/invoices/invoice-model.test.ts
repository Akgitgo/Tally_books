import { describe, expect, it } from "vitest";
import { KG_MESSAGES } from "@/lib/kg-errors";
import { Money } from "@/lib/money";
import {
  blockerText,
  canonicalDecimal,
  computeInvoiceTotals,
  emptyLine,
  exactProduct,
  exceedsOnHand,
  isBlankLine,
  itemPatch,
  lineFromSaved,
  needsNoLedger,
  padRows,
  prepareLines,
  rowIssues,
  signedRoundOff,
  type InvoiceLineState,
  type ItemChoice,
} from "./invoice-model";

const LEDGER = "11111111-2222-4333-8444-555555555555";
const line = (patch: Partial<InvoiceLineState> = {}): InvoiceLineState => ({
  ...emptyLine("line-0", LEDGER),
  ...patch,
});
const full = (description: string, quantity: string, rate: string, key = "line-0"): InvoiceLineState =>
  line({ key, description, quantity, rate });

describe("canonicalDecimal", () => {
  it("accepts grouped, leading-dot and trailing-dot forms without touching a digit", () => {
    expect(canonicalDecimal("1,50,000.5")).toBe("150000.5");
    expect(canonicalDecimal("1,500")).toBe("1500");
    expect(canonicalDecimal(".5")).toBe("0.5");
    expect(canonicalDecimal("5.")).toBe("5");
    expect(canonicalDecimal("007.250")).toBe("7.250");
    expect(canonicalDecimal("  12  ")).toBe("12");
    expect(canonicalDecimal("")).toBe("");
  });

  it("leaves what is not a plain decimal alone, so the checks can refuse it", () => {
    for (const bad of ["abc", "1,23", "1e3", "-5", "1.2.3", "."]) expect(canonicalDecimal(bad)).toBe(bad);
  });
});

describe("exactProduct", () => {
  it("writes quantity x rate out exactly, with every digit", () => {
    expect(exactProduct("0.5", "33.33")).toBe("16.665");
    expect(exactProduct("3", "33.33")).toBe("99.99");
    expect(exactProduct("2.500", "10")).toBe("25.00");
    expect(exactProduct("0.001", "0.01")).toBe("0.00001");
    expect(exactProduct("123456789012", "0.01")).toBe("1234567890.12");
  });

  it("is null when either text is not valid", () => {
    expect(exactProduct("", "5")).toBeNull();
    expect(exactProduct("1.2345", "5")).toBeNull();
    expect(exactProduct("1", "5.123")).toBeNull();
    expect(exactProduct("x", "5")).toBeNull();
  });
});

describe("rowIssues", () => {
  it("says nothing about a blank row, even one that carries a copied ledger", () => {
    expect(isBlankLine(line())).toBe(true);
    expect(rowIssues(line(), true)).toEqual([]);
  });

  it("refuses a product that is not exact to the paisa, showing the exact product, never rounding", () => {
    const issues = rowIssues(full("Bolts", "0.5", "33.33"), false);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.field).toBe("amount");
    expect(issues[0]?.message).toContain(KG_MESSAGES.kg_line_amount_inexact);
    expect(issues[0]?.message).toContain("The exact product is 16.665.");
  });

  it("accepts a quantity with three decimals when the product is exact", () => {
    expect(rowIssues(full("Cable", "2.5", "10"), true)).toEqual([]);
    expect(rowIssues(full("Cable", "0.250", "4"), true)).toEqual([]);
  });

  it("reports an unreadable quantity or rate at once, and what is merely missing only when strict", () => {
    expect(rowIssues(full("Bolts", "abc", "10"), false).map((i) => i.field)).toEqual(["quantity"]);
    expect(rowIssues(full("Bolts", "2", "1.234"), false).map((i) => i.field)).toEqual(["rate"]);
    expect(rowIssues(line({ description: "Bolts" }), false)).toEqual([]);
    expect(rowIssues(line({ description: "Bolts" }), true).map((i) => i.field)).toEqual(["quantity", "rate"]);
    expect(rowIssues(line({ quantity: "2", rate: "5", ledgerId: "" }), true).map((i) => i.field)).toEqual([
      "description",
      "ledger",
    ]);
  });

  it("refuses a zero quantity, accepts a zero rate only as a refused zero amount", () => {
    expect(rowIssues(full("Bolts", "0", "10"), false).map((i) => i.message)).toEqual([KG_MESSAGES.kg_invalid_quantity]);
    expect(rowIssues(full("Free sample", "1", "0"), false).map((i) => i.message)).toEqual([
      KG_MESSAGES.kg_line_amount_zero,
    ]);
  });
});

describe("computeInvoiceTotals", () => {
  it("rounds only the total: 33.33 x 3 and 100.00 give subtotal 199.99, total 200.00, round off +0.01", () => {
    const totals = computeInvoiceTotals([full("A", "3", "33.33", "a"), full("B", "1", "100", "b")]);
    expect(totals.preview.subtotal.toString()).toBe("199.99");
    expect(totals.preview.total.toString()).toBe("200.00");
    expect(totals.preview.roundOff.toString()).toBe("0.01");
    expect(totals.preview.blocker).toBeNull();
    expect(totals.amountByKey.get("a")?.toString()).toBe("99.99");
    expect(signedRoundOff(totals.preview.roundOff)).toBe("+0.01");
  });

  it("rounds 49 paise down and 50 paise up, as the database does", () => {
    const down = computeInvoiceTotals([full("A", "1", "1234.49")]);
    expect(down.preview.total.toString()).toBe("1234.00");
    expect(signedRoundOff(down.preview.roundOff)).toBe("-0.49");
    const half = computeInvoiceTotals([full("A", "1", "1234.50")]);
    expect(half.preview.total.toString()).toBe("1235.00");
    expect(signedRoundOff(half.preview.roundOff)).toBe("+0.50");
  });

  it("shows a settled whole-rupee total with a zero round off and no sign", () => {
    const totals = computeInvoiceTotals([full("A", "4", "250")]);
    expect(totals.preview.total.toString()).toBe("1000.00");
    expect(signedRoundOff(totals.preview.roundOff)).toBe("0.00");
    expect(signedRoundOff(Money.parse("-0.30"))).toBe("-0.30");
  });

  it("leaves blank rows out and blocks on a row with a problem or a zero total", () => {
    const blank = computeInvoiceTotals([line({ key: "x" }), line({ key: "y" })]);
    expect(blank.filledLines).toBe(0);
    expect(blockerText(blank)).toBe("Add at least one line.");
    const inexact = computeInvoiceTotals([full("A", "0.5", "33.33")]);
    expect(inexact.preview.blocker).toBe("line_problem");
    expect(inexact.amountByKey.get("line-0")).toBeNull();
    expect(blockerText(inexact)).toContain("Fix the lines");
    const zero = computeInvoiceTotals([full("A", "1", "0.30")]);
    expect(zero.preview.blocker).toBe("total_zero");
    expect(blockerText(zero)).toBe(KG_MESSAGES.kg_invoice_total_zero);
  });
});

describe("prepareLines", () => {
  it("drops blank rows and sends trimmed text with canonical decimal strings", () => {
    const prepared = prepareLines([
      line({ key: "a", description: "  Steel rod  ", quantity: "1,000", rate: ".5", ledgerId: LEDGER }),
      line({ key: "b" }),
    ]);
    expect(prepared.problems).toEqual([]);
    expect(prepared.lines).toEqual([{ description: "Steel rod", quantity: "1000", rate: "0.5", ledgerId: LEDGER }]);
  });

  it("lists the problems of every row with the position the person sees", () => {
    const prepared = prepareLines([
      full("Ok", "1", "10", "a"),
      line({ key: "b", description: "Half done", quantity: "2" }),
      full("Inexact", "0.5", "33.33", "c"),
    ]);
    expect(prepared.lines).toEqual([{ description: "Ok", quantity: "1", rate: "10", ledgerId: LEDGER }]);
    expect(prepared.problems.map((p) => p.row)).toEqual([2, 3]);
    expect(prepared.problems[0]?.message).toBe(`Line 2: ${KG_MESSAGES.kg_invalid_rate}`);
    expect(prepared.problems[1]?.message).toContain("exact product is 16.665");
  });

  it("asks for at least one line when everything is blank", () => {
    expect(prepareLines(padRows([])).problems).toEqual([{ row: 1, message: "Add at least one line." }]);
  });
});

describe("padRows", () => {
  it("starts a new document with three rows and keeps a longer draft as it is", () => {
    expect(padRows([]).map((l) => l.key)).toEqual(["line-0", "line-1", "line-2"]);
    expect(padRows([full("A", "1", "1", "k0"), full("B", "1", "1", "k1")], 1)).toHaveLength(2);
  });
});

describe("lineFromSaved", () => {
  it("edits a saved quantity without its trailing zeros and keeps the rate and ledger", () => {
    const saved = lineFromSaved("line-0", {
      description: "Cable",
      quantity: "2.500",
      rate: "10.00",
      ledgerId: LEDGER,
      ledgerName: "Sales",
    });
    expect(saved).toMatchObject({ quantity: "2.5", rate: "10.00", ledgerId: LEDGER, ledgerLabel: "Sales" });
    expect(lineFromSaved("k", { ...saved, quantity: "10.000", ledgerName: "Sales" }).quantity).toBe("10");
  });
});

const ITEM_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const ITEM: ItemChoice = {
  id: ITEM_ID,
  name: "Steel rod",
  code: "SR-10",
  unit: "kg",
  saleRate: "120.00",
  purchaseRate: "100.00",
  onHand: "12.500",
};

describe("item lines (Phase 3b)", () => {
  it("choosing an item fills the description and the default rate for the document kind, only where nothing is typed", () => {
    const blank = line({ key: "line-0", ledgerId: "" });
    expect(itemPatch(blank, ITEM, "sales")).toEqual({
      itemId: ITEM_ID,
      itemLabel: "Steel rod",
      description: "Steel rod",
      rate: "120.00",
    });
    expect(itemPatch(blank, ITEM, "purchase")).toMatchObject({ rate: "100.00" });
    // Nothing a person typed is overwritten.
    expect(itemPatch(full("My own words", "2", "99"), ITEM, "sales")).toEqual({
      itemId: ITEM_ID,
      itemLabel: "Steel rod",
    });
    // An item without a default rate leaves the rate alone.
    expect(itemPatch(blank, { ...ITEM, saleRate: null }, "sales")).not.toHaveProperty("rate");
  });

  it("clearing the item clears only the item", () => {
    expect(itemPatch(line({ itemId: ITEM_ID, itemLabel: "Steel rod" }), undefined, "sales")).toEqual({
      itemId: "",
      itemLabel: "",
    });
  });

  it("compares the typed quantity with the stock on hand exactly, never rounding", () => {
    expect(exceedsOnHand("12.5", "12.500")).toBe(false);
    expect(exceedsOnHand("12.501", "12.500")).toBe(true);
    expect(exceedsOnHand("1,000", "999.999")).toBe(true);
    expect(exceedsOnHand("", "5.000")).toBe(false);
    expect(exceedsOnHand("abc", "5.000")).toBe(false);
    expect(exceedsOnHand("1", "-2.000")).toBe(true);
  });

  it("a purchase line for an item needs no ledger (the database posts it to Inventory); a sales line and a plain line do", () => {
    const itemLine = line({ ledgerId: "", itemId: ITEM_ID, description: "Steel rod", quantity: "1", rate: "5" });
    expect(needsNoLedger(itemLine, "purchase")).toBe(true);
    expect(needsNoLedger(itemLine, "sales")).toBe(false);
    expect(needsNoLedger(line({ ledgerId: "" }), "purchase")).toBe(false);
    expect(rowIssues(itemLine, true, "purchase")).toEqual([]);
    expect(rowIssues(itemLine, true, "sales").map((i) => i.field)).toContain("ledger");
    expect(rowIssues(itemLine, true).map((i) => i.field)).toContain("ledger");
  });

  it("sends the item id, and no ledger for a purchase item line", () => {
    const itemLine = line({ ledgerId: "", itemId: ITEM_ID, description: " Steel rod ", quantity: "2", rate: "100" });
    expect(prepareLines([itemLine], "purchase")).toEqual({
      lines: [{ description: "Steel rod", quantity: "2", rate: "100", ledgerId: "", itemId: ITEM_ID }],
      problems: [],
    });
    const sales = prepareLines([{ ...itemLine, ledgerId: LEDGER }], "sales");
    expect(sales.lines[0]).toEqual({
      description: "Steel rod",
      quantity: "2",
      rate: "100",
      ledgerId: LEDGER,
      itemId: ITEM_ID,
    });
    // A plain line never carries an item id.
    expect(prepareLines([full("Freight", "1", "50")], "purchase").lines[0]).not.toHaveProperty("itemId");
    // A sales item line with no income ledger is still refused.
    expect(prepareLines([itemLine], "sales").problems).toHaveLength(1);
  });

  it("a saved item line comes back with its item, and a plain one without", () => {
    const saved = {
      description: "Steel rod",
      quantity: "2.000",
      rate: "100.00",
      ledgerId: LEDGER,
      ledgerName: "Sales",
    };
    expect(lineFromSaved("k", { ...saved, itemId: ITEM_ID, itemName: "Steel rod" })).toMatchObject({
      itemId: ITEM_ID,
      itemLabel: "Steel rod",
    });
    expect(lineFromSaved("k", { ...saved, itemId: null, itemName: null })).not.toHaveProperty("itemId");
  });
});
