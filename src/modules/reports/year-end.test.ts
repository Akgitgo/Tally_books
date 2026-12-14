import { describe, expect, it } from "vitest";
import { Money } from "@/lib/money";
import type { TbGroup, TbLedgerSums } from "./trial-balance";
import {
  BALANCE_FORWARD_STATEMENT,
  buildYearEnd,
  suggestNextYear,
  type YearEndInput,
  type YearEndYear,
} from "./year-end";

const groups: TbGroup[] = [
  { id: "g-ca", parentId: null, name: "Current Assets", nature: "asset" },
  { id: "g-bank", parentId: "g-ca", name: "Bank Accounts", nature: "asset" },
  { id: "g-cash", parentId: "g-ca", name: "Cash-in-hand", nature: "asset" },
  { id: "g-cap", parentId: null, name: "Capital Account", nature: "liability" },
  { id: "g-loan", parentId: null, name: "Loans", nature: "liability" },
  { id: "g-sales", parentId: null, name: "Sales Accounts", nature: "income" },
  { id: "g-exp", parentId: null, name: "Indirect Expenses", nature: "expense" },
];

const sums = (
  ledgerId: string,
  name: string,
  groupId: string,
  opening: string,
  debit: string,
  credit: string,
  lineCount = 1,
): TbLedgerSums => ({ ledgerId, name, code: null, groupId, isActive: true, opening, debit, credit, lineCount });

const year: YearEndYear = {
  id: "fy2",
  label: "2026-27",
  startDate: "2026-04-01",
  endDate: "2027-03-31",
  status: "open",
  statusReason: null,
};
const next = { id: "fy3", label: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31" };

/**
 * Year 2 of the books worked out by hand. Opening (end of year 1): bank 87,999.50 Dr, cash 30,000 Dr, capital 100,000 Cr
 * and income 30,000 Cr less expense 12,000.50 Dr = 17,999.50 profit. Year 2: sales 49,500 (a 500 return netted), rent
 * 0 (a 777 voucher and its reversal), electricity 3,120, a 20,000 loan received in cash.
 */
const ledgers: TbLedgerSums[] = [
  sums("l-bank", "Bank", "g-bank", "87999.50", "50000.00", "0.00"),
  sums("l-cash", "Cash", "g-cash", "30000.00", "21077.00", "4397.00", 5),
  sums("l-cap", "Owner Capital", "g-cap", "-100000.00", "0.00", "0.00", 0),
  sums("l-loan", "Loan", "g-loan", "0.00", "0.00", "20000.00"),
  sums("l-sales", "Sales", "g-sales", "-30000.00", "500.00", "50300.00", 3),
  sums("l-rent", "Rent", "g-exp", "12000.50", "777.00", "777.00", 2),
  sums("l-power", "Electricity", "g-exp", "0.00", "3120.00", "0.00"),
  // a real ledger that nets to zero at the end of the year (a credit sale, then paid): nothing carries forward
  sums("l-debtor", "Paid Customer", "g-cash", "0.00", "300.00", "300.00", 2),
];

const base: YearEndInput = { year, nextYear: next, draftVouchers: 0, draftInvoices: 0, groups, ledgers };

describe("buildYearEnd: the carry-forward preview", () => {
  const view = buildYearEnd(base);

  it("lists the real ledgers with their closing balance, signed, and leaves out zero balances and nominal ledgers", () => {
    const real = view.carryForward.rows.filter((r) => r.ledgerId !== null);
    expect(real.map((r) => `${r.name}=${r.balance}`)).toEqual([
      "Owner Capital=-100000.00",
      "Bank=137999.50",
      "Cash=46680.00", // 30,000 + 21,077 - 4,397
      "Loan=-20000.00",
    ]);
    const names = view.carryForward.rows.map((r) => r.name);
    expect(names).not.toContain("Sales");
    expect(names).not.toContain("Rent");
    expect(names).not.toContain("Paid Customer");
  });

  it("orders by group path, then name, and carries the group path", () => {
    expect(view.carryForward.rows.map((r) => r.groupPath)).toEqual([
      "Capital Account",
      "Current Assets / Bank Accounts",
      "Current Assets / Cash-in-hand",
      "Loans",
      "Profit carried forward",
    ]);
  });

  it("the profit carried forward is the whole result so far, earlier years included (income minus expense)", () => {
    // income 30,000 + (50,300 - 500) = 79,800; expense 12,000.50 + 0 + 3,120 = 15,120.50
    expect(view.carryForward.profit).toBe("64679.50");
    const line = view.carryForward.rows.find((r) => r.ledgerId === null)!;
    expect(line.name).toBe("Profit and loss account");
    expect(line.balance).toBe("-64679.50"); // a profit is a credit
  });

  it("debit and credit balances agree (double entry), so the preview agrees with the Trial Balance", () => {
    expect(view.carryForward.debitTotal).toBe("184679.50"); // 137,999.50 + 46,680
    expect(view.carryForward.creditTotal).toBe("184679.50"); // 100,000 + 20,000 + 64,679.50
    expect(view.carryForward.agree).toBe(true);
    expect(view.trialBalance.agree).toBe(true);
  });

  it("a loss carried forward is a debit line", () => {
    const loss = buildYearEnd({
      ...base,
      ledgers: [
        sums("l-bank", "Bank", "g-bank", "0.00", "1000.00", "1500.00", 2), // overdrawn by 500
        sums("l-cap", "Capital", "g-cap", "0.00", "0.00", "1000.00"),
        sums("l-rent", "Rent", "g-exp", "0.00", "1500.00", "0.00"),
      ],
    });
    expect(loss.carryForward.profit).toBe("-1500.00");
    const line = loss.carryForward.rows.find((r) => r.ledgerId === null)!;
    expect(line.balance).toBe("1500.00");
    expect(line.groupPath).toBe("Loss carried forward");
    // Real balances: bank 500 Cr and capital 1,000 Cr = 1,500 Cr; the loss is 1,500 Dr.
    expect(loss.carryForward.debitTotal).toBe("1500.00");
    expect(loss.carryForward.creditTotal).toBe("1500.00");
    expect(loss.carryForward.agree).toBe(true);
  });

  it("no postings at all: nothing carries forward and nothing disagrees", () => {
    const empty = buildYearEnd({ ...base, ledgers: [] });
    expect(empty.carryForward.rows).toEqual([]);
    expect(empty.carryForward.profit).toBe("0.00");
    expect(empty.carryForward.agree).toBe(true);
  });

  it("is exact where floating point is not (0.1 + 0.2)", () => {
    const exact = buildYearEnd({
      ...base,
      ledgers: [
        sums("l-a", "A", "g-bank", "0.00", "0.10", "0.00"),
        sums("l-b", "B", "g-cash", "0.00", "0.20", "0.00"),
        sums("l-c", "C", "g-cap", "0.00", "0.00", "0.30"),
      ],
    });
    expect(exact.carryForward.debitTotal).toBe("0.30");
    expect(exact.carryForward.agree).toBe(true);
    expect(Money.parse(exact.carryForward.profit).isZero()).toBe(true);
  });

  it("is JSON-serialisable", () => {
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });
});

describe("buildYearEnd: the checklist and the lock", () => {
  it("every check passes: the year can be locked", () => {
    const view = buildYearEnd(base);
    expect(view.checks.map((c) => `${c.key}:${c.passed}`)).toEqual([
      "drafts:true",
      "invoice-drafts:true",
      "trial-balance:true",
      "next-year:true",
    ]);
    expect(view.allChecksPass).toBe(true);
    expect(view.canLock).toBe(true);
    expect(view.suggestion).toBeNull();
  });

  it("names every check exactly as the page shows it", () => {
    expect(buildYearEnd(base).checks.map((c) => c.label)).toEqual([
      "No draft vouchers dated in this year",
      "No unposted invoice drafts",
      "Trial Balance debits equal credits for the year",
      "The next financial year exists",
    ]);
    expect(BALANCE_FORWARD_STATEMENT).toBe("Balances carry forward automatically; no closing entry is posted.");
  });

  it("a draft voucher blocks the lock and says how many", () => {
    const view = buildYearEnd({ ...base, draftVouchers: 2 });
    const check = view.checks.find((c) => c.key === "drafts")!;
    expect(check.passed).toBe(false);
    expect(check.detail).toContain("2 draft vouchers");
    expect(view.canLock).toBe(false);
    expect(buildYearEnd({ ...base, draftVouchers: 1 }).checks[0]!.detail).toContain("1 draft voucher dated");
  });

  it("an unposted invoice draft blocks the lock on its own check", () => {
    const view = buildYearEnd({ ...base, draftInvoices: 1 });
    expect(view.checks.find((c) => c.key === "invoice-drafts")!.passed).toBe(false);
    expect(view.checks.find((c) => c.key === "drafts")!.passed).toBe(true);
    expect(view.canLock).toBe(false);
  });

  it("a Trial Balance that does not agree blocks the lock", () => {
    const view = buildYearEnd({
      ...base,
      ledgers: [
        sums("l-bank", "Bank", "g-bank", "0.00", "100.00", "0.00"),
        sums("l-cap", "Capital", "g-cap", "0.00", "0.00", "99.99"),
      ],
    });
    expect(view.trialBalance.agree).toBe(false);
    expect(view.checks.find((c) => c.key === "trial-balance")!.passed).toBe(false);
    expect(view.canLock).toBe(false);
  });

  it("a missing next financial year blocks the lock and offers a suggestion", () => {
    const view = buildYearEnd({ ...base, nextYear: null });
    expect(view.checks.find((c) => c.key === "next-year")!.passed).toBe(false);
    expect(view.canLock).toBe(false);
    expect(view.suggestion).toEqual({ label: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31" });
  });

  it("an already locked year never offers the lock, even when every check passes", () => {
    const view = buildYearEnd({ ...base, year: { ...year, status: "locked", statusReason: "closed for audit" } });
    expect(view.allChecksPass).toBe(true);
    expect(view.canLock).toBe(false);
  });
});

describe("suggestNextYear", () => {
  it("starts the day after and lasts a year", () => {
    expect(suggestNextYear("2027-03-31")).toEqual({ label: "2027-28", startDate: "2027-04-01", endDate: "2028-03-31" });
    expect(suggestNextYear("2026-03-31")).toEqual({ label: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" });
  });
  it("a calendar year is labelled with the year only", () => {
    expect(suggestNextYear("2026-12-31")).toEqual({ label: "2027", startDate: "2027-01-01", endDate: "2027-12-31" });
  });
  it("labels across the century and handles a leap year", () => {
    expect(suggestNextYear("2099-03-31")).toEqual({ label: "2099-00", startDate: "2099-04-01", endDate: "2100-03-31" });
    expect(suggestNextYear("2027-02-28")?.endDate).toBe("2028-02-29"); // starts 1 March 2027; a year ends on 29 February 2028
    expect(suggestNextYear("2028-02-28")).toEqual({ label: "2028-29", startDate: "2028-02-29", endDate: "2029-02-28" });
  });
  it("is null when the dates leave 2000..2100 or are not dates", () => {
    expect(suggestNextYear("2100-12-31")).toBeNull();
    expect(suggestNextYear("2100-03-31")).toBeNull();
    expect(suggestNextYear("soon")).toBeNull();
  });
});
