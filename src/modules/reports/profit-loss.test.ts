import { describe, expect, it } from "vitest";
import {
  buildProfitLoss,
  buildSection,
  contraSide,
  isDebitNatural,
  resultOf,
  type LedgerPostings,
} from "./profit-loss";
import type { TbGroup } from "./trial-balance";

const period = { from: "2026-04-01", to: "2027-03-31" };

const groups: TbGroup[] = [
  { id: "g-exp", parentId: null, name: "Indirect Expenses", nature: "expense" },
  { id: "g-ca", parentId: null, name: "Current Assets", nature: "asset" },
  { id: "g-bank", parentId: "g-ca", name: "Bank Accounts", nature: "asset" },
  { id: "g-cap", parentId: null, name: "Capital Account", nature: "liability" },
  { id: "g-sales", parentId: null, name: "Sales Accounts", nature: "income" },
  { id: "g-other-inc", parentId: null, name: "Indirect Income", nature: "income" },
  { id: "g-purch", parentId: null, name: "Purchase Accounts", nature: "expense" },
  { id: "g-purch-sub", parentId: "g-purch", name: "Local Purchases", nature: "expense" },
  { id: "g-empty", parentId: null, name: "Direct Expenses", nature: "expense" },
];

const posting = (
  ledgerId: string,
  name: string,
  groupId: string,
  debit: string,
  credit: string,
  opts: Partial<LedgerPostings> = {},
): LedgerPostings => ({ ledgerId, name, code: null, groupId, isActive: true, debit, credit, lineCount: 1, ...opts });

/** The demo books of Sharma Traders (the same figures as the Trial Balance's unit test), worked out by hand. */
const demo: LedgerPostings[] = [
  posting("l-bank", "HDFC Current A/c", "g-bank", "577000.00", "25000.00"),
  posting("l-sales", "Sales", "g-sales", "0.00", "100500.00"),
  posting("l-purch", "Purchases", "g-purch-sub", "38400.50", "0.00"),
  posting("l-rent", "Shop Rent", "g-exp", "25000.00", "0.00"),
  // The wrong 31,200 entry, its reversal and the corrected 3,120 are all posted: 34,320 Dr, 31,200 Cr.
  posting("l-power", "Electricity", "g-exp", "34320.00", "31200.00"),
  posting("l-cap", "Owner's Capital", "g-cap", "0.00", "500000.00"),
];

describe("buildProfitLoss on the demo books", () => {
  const pl = buildProfitLoss(period, groups, demo);

  it("income is credits minus debits, expenses are debits minus credits, net profit is income minus expenses", () => {
    expect(pl.income.total).toBe("100500.00");
    expect(pl.expenses.total).toBe("66520.50"); // 38,400.50 + 25,000 + 3,120
    expect(pl.net).toBe("33979.50");
    expect(pl.result).toBe("profit");
  });

  it("uses only income and expense ledgers: assets and capital never appear", () => {
    const names = [...pl.income.rows, ...pl.expenses.rows].map((r) => r.name);
    expect(names).not.toContain("HDFC Current A/c");
    expect(names).not.toContain("Owner's Capital");
    expect(pl.ledgerCount).toBe(4);
  });

  it("nests ledgers under the same groups the Trial Balance shows, with natural subtotals", () => {
    expect(pl.income.rows.map((r) => `${r.depth}:${r.kind}:${r.name}=${r.amount}`)).toEqual([
      "0:group:Sales Accounts=100500.00",
      "1:ledger:Sales=100500.00",
    ]);
    expect(pl.expenses.rows.map((r) => `${r.depth}:${r.kind}:${r.name}=${r.amount}`)).toEqual([
      "0:group:Indirect Expenses=28120.00",
      "1:ledger:Electricity=3120.00", // reversed and corrected: 34,320 Dr less 31,200 Cr
      "1:ledger:Shop Rent=25000.00",
      "0:group:Purchase Accounts=38400.50",
      "1:group:Local Purchases=38400.50",
      "2:ledger:Purchases=38400.50",
    ]);
  });

  it("leaves out a group with no ledger shown", () => {
    expect([...pl.income.rows, ...pl.expenses.rows].some((r) => r.name === "Direct Expenses")).toBe(false);
    expect(pl.income.rows.some((r) => r.name === "Indirect Income")).toBe(false);
  });

  it("carries the group path on every row (for the CSV)", () => {
    const row = pl.expenses.rows.find((r) => r.id === "l-purch")!;
    expect(row.groupPath).toBe("Purchase Accounts / Local Purchases");
  });

  it("is JSON-serialisable and every amount is a two-decimal string", () => {
    expect(JSON.parse(JSON.stringify(pl))).toEqual(pl);
    for (const r of [...pl.income.rows, ...pl.expenses.rows]) expect(r.amount).toMatch(/^-?\d+\.\d{2}$/);
  });
});

describe("net loss, nil and contra balances", () => {
  it("a net loss is negative and named a loss", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-sales", "Sales", "g-sales", "0.00", "1000.00"),
      posting("l-rent", "Shop Rent", "g-exp", "2500.50", "0.00"),
    ]);
    expect(pl.net).toBe("-1500.50");
    expect(pl.result).toBe("loss");
  });

  it("income equal to expenses is neither profit nor loss", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-sales", "Sales", "g-sales", "0.00", "700.00"),
      posting("l-rent", "Shop Rent", "g-exp", "700.00", "0.00"),
    ]);
    expect(pl.net).toBe("0.00");
    expect(pl.result).toBe("nil");
  });

  it("an income ledger that is debit overall is a contra balance (negative natural amount) and reduces income", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-sales", "Sales", "g-sales", "0.00", "1000.00"),
      posting("l-ret", "Sales Returns", "g-sales", "150.00", "0.00"),
      posting("l-back", "Refunded Income", "g-other-inc", "40.00", "0.00"),
    ]);
    expect(pl.income.rows.find((r) => r.id === "l-ret")!.amount).toBe("-150.00");
    expect(pl.income.rows.find((r) => r.id === "l-back")!.amount).toBe("-40.00");
    expect(pl.income.total).toBe("810.00");
    expect(pl.net).toBe("810.00");
  });

  it("an expense ledger that is credit overall is a contra balance and reduces expenses", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-rent", "Shop Rent", "g-exp", "100.00", "0.00"),
      posting("l-disc", "Discount Received", "g-exp", "0.00", "30.00"),
    ]);
    expect(pl.expenses.rows.find((r) => r.id === "l-disc")!.amount).toBe("-30.00");
    expect(pl.expenses.total).toBe("70.00");
    expect(pl.net).toBe("-70.00");
  });

  it("a ledger posted in the period that nets to zero still appears (like the Trial Balance); one without postings does not", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-zero", "Reversed Sale", "g-sales", "500.00", "500.00", { lineCount: 2 }),
      posting("l-none", "Unused Sales", "g-sales", "0.00", "0.00", { lineCount: 0 }),
    ]);
    expect(pl.income.rows.filter((r) => r.kind === "ledger").map((r) => `${r.name}=${r.amount}`)).toEqual([
      "Reversed Sale=0.00",
    ]);
    expect(pl.ledgerCount).toBe(1);
  });

  it("an empty period has no rows and a nil result", () => {
    const pl = buildProfitLoss(period, groups, []);
    expect(pl.income.rows).toEqual([]);
    expect(pl.expenses.rows).toEqual([]);
    expect(pl.net).toBe("0.00");
    expect(pl.result).toBe("nil");
  });
});

describe("exact arithmetic (no floating point)", () => {
  it("adds paise exactly where a JavaScript number would not (0.10 + 0.20)", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-a", "A", "g-sales", "0.00", "0.10"),
      posting("l-b", "B", "g-sales", "0.00", "0.20"),
      posting("l-c", "C", "g-exp", "0.07", "0.00"),
    ]);
    expect(pl.income.total).toBe("0.30");
    expect(pl.net).toBe("0.23");
    expect(0.1 + 0.2).not.toBe(0.3); // the reason Money exists
  });

  it("handles sums beyond 2^53 paise without losing a paisa", () => {
    const pl = buildProfitLoss(period, groups, [
      posting("l-a", "A", "g-sales", "0.00", "99999999999999.99"),
      posting("l-b", "B", "g-sales", "0.00", "0.01"),
      posting("l-c", "C", "g-exp", "1.00", "0.00"),
    ]);
    expect(pl.income.total).toBe("100000000000000.00");
    expect(pl.net).toBe("99999999999999.00");
  });
});

describe("buildSection and helpers", () => {
  it("a section takes only ledgers of its class, whatever else is passed in", () => {
    const section = buildSection("asset", period, groups, demo);
    expect(section.rows.map((r) => r.name)).toEqual(["Current Assets", "Bank Accounts", "HDFC Current A/c"]);
    expect(section.total).toBe("552000.00");
  });

  it("an asset with a credit balance is a contra amount", () => {
    const section = buildSection("asset", period, groups, [posting("l-cash", "Cash", "g-bank", "10.00", "50.00")]);
    expect(section.total).toBe("-40.00");
  });

  it("knows the natural side of each class and the side of its contra balance", () => {
    expect(isDebitNatural("asset")).toBe(true);
    expect(isDebitNatural("expense")).toBe(true);
    expect(isDebitNatural("liability")).toBe(false);
    expect(isDebitNatural("income")).toBe(false);
    expect(contraSide("asset")).toBe("Cr");
    expect(contraSide("expense")).toBe("Cr");
    expect(contraSide("liability")).toBe("Dr");
    expect(contraSide("income")).toBe("Dr");
  });

  it("resultOf names the sign", () => {
    expect(resultOf("0.01")).toBe("profit");
    expect(resultOf("-0.01")).toBe("loss");
    expect(resultOf("0.00")).toBe("nil");
  });

  it("rejects a malformed amount instead of guessing (MoneyError)", () => {
    expect(() => buildSection("income", period, groups, [posting("l", "X", "g-sales", "1.505", "0.00")])).toThrow();
  });
});
