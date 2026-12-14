import { describe, expect, it } from "vitest";
import { Money } from "@/lib/money";
import {
  AS_ON_MESSAGE,
  buildBalanceSheet,
  PROFIT_LOSS_BROUGHT_FORWARD_LABEL,
  PROFIT_LOSS_CURRENT_LABEL,
  readAsOnParam,
} from "./balance-sheet";
import type { LedgerPostings } from "./profit-loss";
import type { TbGroup } from "./trial-balance";

const asOn = "2027-03-31";

const groups: TbGroup[] = [
  { id: "g-exp", parentId: null, name: "Indirect Expenses", nature: "expense" },
  { id: "g-ca", parentId: null, name: "Current Assets", nature: "asset" },
  { id: "g-bank", parentId: "g-ca", name: "Bank Accounts", nature: "asset" },
  { id: "g-cash", parentId: "g-ca", name: "Cash-in-hand", nature: "asset" },
  { id: "g-debt", parentId: "g-ca", name: "Sundry Debtors", nature: "asset" },
  { id: "g-fa", parentId: null, name: "Fixed Assets", nature: "asset" },
  { id: "g-cap", parentId: null, name: "Capital Account", nature: "liability" },
  { id: "g-cl", parentId: null, name: "Current Liabilities", nature: "liability" },
  { id: "g-cred", parentId: "g-cl", name: "Sundry Creditors", nature: "liability" },
  { id: "g-sales", parentId: null, name: "Sales Accounts", nature: "income" },
  { id: "g-purch", parentId: null, name: "Purchase Accounts", nature: "expense" },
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
  posting("l-cash", "Cash", "g-cash", "49700.00", "87720.50"),
  posting("l-mehta", "Mehta & Sons", "g-debt", "20000.00", "0.00"),
  posting("l-sales", "Sales", "g-sales", "0.00", "100500.00"),
  posting("l-purch", "Purchases", "g-purch", "38400.50", "0.00"),
  posting("l-rent", "Shop Rent", "g-exp", "25000.00", "0.00"),
  posting("l-power", "Electricity", "g-exp", "34320.00", "31200.00"),
  posting("l-cap", "Owner's Capital", "g-cap", "0.00", "500000.00"),
];

describe("buildBalanceSheet on the demo books", () => {
  const bs = buildBalanceSheet(asOn, groups, demo, "2026-04-03");

  it("assets are debits minus credits; a credit-balance cash ledger is a contra amount", () => {
    expect(bs.assets.total).toBe("533979.50"); // 552,000 - 38,020.50 + 20,000
    const cash = bs.assets.rows.find((r) => r.id === "l-cash")!;
    expect(cash.amount).toBe("-38020.50");
    expect(bs.assets.rows.find((r) => r.id === "l-bank")!.amount).toBe("552000.00");
  });

  it("liabilities and capital are credits minus debits", () => {
    expect(bs.liabilities.total).toBe("500000.00");
    expect(bs.liabilities.rows.map((r) => `${r.depth}:${r.kind}:${r.name}=${r.amount}`)).toEqual([
      "0:group:Capital Account=500000.00",
      "1:ledger:Owner's Capital=500000.00",
    ]);
  });

  it("the profit and loss line is cumulative income minus expenses, and with it Assets = Liabilities and capital", () => {
    expect(bs.profitAndLoss).toBe("33979.50"); // 100,500 - (38,400.50 + 25,000 + 3,120)
    expect(bs.profitAndLossResult).toBe("profit");
    expect(bs.liabilitiesAndCapitalTotal).toBe("533979.50");
    expect(bs.assetsTotal).toBe("533979.50");
    expect(bs.difference).toBe("0.00");
    expect(bs.agree).toBe(true);
  });

  it("income and expense ledgers are not rows of the balance sheet", () => {
    const names = [...bs.assets.rows, ...bs.liabilities.rows].map((r) => r.name);
    expect(names).not.toContain("Sales");
    expect(names).not.toContain("Purchases");
    expect(names).not.toContain("Shop Rent");
  });

  it("leaves out an asset group with no ledger and keeps the first posting date", () => {
    expect(bs.assets.rows.some((r) => r.name === "Fixed Assets")).toBe(false);
    expect(bs.firstPostingDate).toBe("2026-04-03");
    expect(bs.asOn).toBe(asOn);
  });

  it("the labels of the two profit and loss lines are exact", () => {
    expect(PROFIT_LOSS_BROUGHT_FORWARD_LABEL).toBe("Profit and loss account brought forward (previous years)");
    expect(PROFIT_LOSS_CURRENT_LABEL).toBe("Profit and loss account (current year)");
  });

  it("in a single financial year nothing is brought forward: the current-year line is the whole result", () => {
    expect(bs.profitAndLossBroughtForward).toBe("0.00");
    expect(bs.profitAndLossBroughtForwardResult).toBe("nil");
    expect(bs.profitAndLossCurrent).toBe("33979.50");
    expect(bs.profitAndLossCurrentResult).toBe("profit");
    expect(bs.yearStart).toBeNull();
    expect(bs.previousYearsEnd).toBeNull();
  });

  it("is JSON-serialisable", () => {
    expect(JSON.parse(JSON.stringify(bs))).toEqual(bs);
  });
});

describe("balance forward across a financial-year boundary", () => {
  // Year 1 (before 2026-04-01): capital 100,000 into the bank, sales 30,000 in cash, rent 12,000.50 from the bank.
  // Year 2 (from 2026-04-01): sales 50,000 into the bank, electricity 3,120 paid in cash.
  const yearStart = "2026-04-01";
  const books: LedgerPostings[] = [
    posting("l-bank", "Bank", "g-bank", "150000.00", "12000.50"), // capital + year-2 sales, less rent
    posting("l-cash", "Cash", "g-cash", "30000.00", "3120.00"),
    posting("l-cap", "Capital", "g-cap", "0.00", "100000.00"),
    // earlierYears = net (Dr - Cr) of the lines before the year: sales 30,000 Cr = -30,000; rent 12,000.50 Dr
    posting("l-sales", "Sales", "g-sales", "0.00", "80000.00", { earlierYears: "-30000.00" }),
    posting("l-rent", "Rent", "g-exp", "12000.50", "0.00", { earlierYears: "12000.50" }),
    posting("l-power", "Electricity", "g-exp", "3120.00", "0.00"), // only this year: earlierYears absent
  ];
  const bs = buildBalanceSheet("2026-12-31", groups, books, "2025-04-01", yearStart);

  it("splits the cumulative result into the earlier years' result and the current year's, which add up", () => {
    expect(bs.profitAndLossBroughtForward).toBe("17999.50"); // 30,000 - 12,000.50
    expect(bs.profitAndLossBroughtForwardResult).toBe("profit");
    expect(bs.profitAndLossCurrent).toBe("46880.00"); // 50,000 - 3,120
    expect(bs.profitAndLossCurrentResult).toBe("profit");
    expect(bs.profitAndLoss).toBe("64879.50");
    expect(Money.parse(bs.profitAndLossBroughtForward).add(Money.parse(bs.profitAndLossCurrent)).toString()).toBe(
      bs.profitAndLoss,
    );
  });

  it("Assets = Liabilities and capital with both lines, and the totals are unchanged by the split", () => {
    expect(bs.assetsTotal).toBe("164879.50"); // 137,999.50 + 26,880
    expect(bs.liabilities.total).toBe("100000.00");
    expect(bs.liabilitiesAndCapitalTotal).toBe("164879.50");
    expect(bs.difference).toBe("0.00");
    expect(bs.agree).toBe(true);
    // No financial year known: the database reports no earlier-year net, so nothing is split.
    const unsplit = buildBalanceSheet(
      "2026-12-31",
      groups,
      books.map((l) => ({ ...l, earlierYears: "0.00" })),
      "2025-04-01",
      null,
    );
    expect(unsplit.liabilitiesAndCapitalTotal).toBe(bs.liabilitiesAndCapitalTotal);
    expect(unsplit.profitAndLossBroughtForward).toBe("0.00");
    expect(unsplit.profitAndLossCurrent).toBe("64879.50");
  });

  it("knows where each line starts and ends", () => {
    expect(bs.yearStart).toBe("2026-04-01");
    expect(bs.previousYearsEnd).toBe("2026-03-31");
    expect(bs.firstPostingDate).toBe("2025-04-01");
  });

  it("a loss of earlier years is a negative (contra) brought-forward line and the sheet still agrees", () => {
    const loss = buildBalanceSheet(
      "2027-03-31",
      groups,
      [
        posting("l-bank", "Bank", "g-bank", "1000.00", "1600.00"),
        posting("l-cap", "Capital", "g-cap", "0.00", "1000.00"),
        posting("l-rent", "Rent", "g-exp", "1600.00", "0.00", { earlierYears: "1600.00" }),
      ],
      null,
      "2026-04-01",
    );
    expect(loss.profitAndLossBroughtForward).toBe("-1600.00");
    expect(loss.profitAndLossBroughtForwardResult).toBe("loss");
    expect(loss.profitAndLossCurrent).toBe("0.00");
    expect(loss.agree).toBe(true);
  });

  it("an asset or liability ledger's earlierYears is ignored (only income and expense ledgers use it)", () => {
    const same = buildBalanceSheet(
      "2026-12-31",
      groups,
      books.map((l) => (l.ledgerId === "l-bank" ? { ...l, earlierYears: "99999.00" } : l)),
      null,
      yearStart,
    );
    expect(same.profitAndLossBroughtForward).toBe(bs.profitAndLossBroughtForward);
    expect(same.assetsTotal).toBe(bs.assetsTotal);
  });
});

describe("a loss and other shapes", () => {
  it("a cumulative loss is negative (a contra amount under Liabilities and capital) and the sheet still agrees", () => {
    const bs = buildBalanceSheet(asOn, groups, [
      posting("l-bank", "Bank", "g-bank", "1000.00", "1600.00"), // -600 (credit): overdrawn
      posting("l-cap", "Capital", "g-cap", "0.00", "1000.00"),
      posting("l-rent", "Rent", "g-exp", "1600.00", "0.00"),
    ]);
    expect(bs.profitAndLoss).toBe("-1600.00");
    expect(bs.profitAndLossResult).toBe("loss");
    expect(bs.assets.total).toBe("-600.00");
    expect(bs.liabilitiesAndCapitalTotal).toBe("-600.00"); // 1,000 capital - 1,600 loss
    expect(bs.agree).toBe(true);
  });

  it("no postings: everything is zero, the result is nil and the sheet agrees", () => {
    const bs = buildBalanceSheet(asOn, groups, []);
    expect(bs.assets.rows).toEqual([]);
    expect(bs.liabilities.rows).toEqual([]);
    expect(bs.profitAndLoss).toBe("0.00");
    expect(bs.profitAndLossResult).toBe("nil");
    expect(bs.agree).toBe(true);
    expect(bs.firstPostingDate).toBeNull();
  });

  it("books that do not balance are reported, with the difference, never hidden", () => {
    // Impossible under the database's double entry; the report must still say so if it ever happens.
    const bs = buildBalanceSheet(asOn, groups, [
      posting("l-bank", "Bank", "g-bank", "100.00", "0.00"),
      posting("l-cap", "Capital", "g-cap", "0.00", "99.99"),
    ]);
    expect(bs.agree).toBe(false);
    expect(bs.difference).toBe("0.01");
  });

  it("a ledger with postings that net to zero still appears; one without postings does not", () => {
    const bs = buildBalanceSheet(asOn, groups, [
      posting("l-debtor", "Paid Customer", "g-debt", "300.00", "300.00", { lineCount: 2 }),
      posting("l-none", "Unused", "g-debt", "0.00", "0.00", { lineCount: 0 }),
    ]);
    expect(bs.assets.rows.filter((r) => r.kind === "ledger").map((r) => `${r.name}=${r.amount}`)).toEqual([
      "Paid Customer=0.00",
    ]);
  });

  it("nests sub-groups under their parent", () => {
    const bs = buildBalanceSheet(asOn, groups, [
      posting("l-supplier", "Gupta Traders", "g-cred", "0.00", "250.00"),
      posting("l-bank", "Bank", "g-bank", "250.00", "0.00"),
    ]);
    expect(bs.liabilities.rows.map((r) => `${r.depth}:${r.kind}:${r.name}`)).toEqual([
      "0:group:Current Liabilities",
      "1:group:Sundry Creditors",
      "2:ledger:Gupta Traders",
    ]);
    expect(bs.liabilities.rows[0]!.amount).toBe("250.00");
    expect(bs.liabilities.rows[2]!.groupPath).toBe("Current Liabilities / Sundry Creditors");
  });
});

describe("Assets = Liabilities and capital for any balanced set of postings (deterministic pseudo-random check)", () => {
  // A tiny Park-Miller generator (products stay below 2^53) keeps the test reproducible without a dependency. Every
  // "voucher" debits one ledger and credits another by the same decimal amount, and every sum is `Money`.
  let seed = 20261201;
  const next = (n: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const ledgerIds = ["l-bank", "l-cash", "l-mehta", "l-sales", "l-purch", "l-rent", "l-cap", "l-supplier"];
  const groupOf: Record<string, string> = {
    "l-bank": "g-bank",
    "l-cash": "g-cash",
    "l-mehta": "g-debt",
    "l-sales": "g-sales",
    "l-purch": "g-purch",
    "l-rent": "g-exp",
    "l-cap": "g-cap",
    "l-supplier": "g-cred",
  };
  const randomAmount = (): Money => Money.parse(`${1 + next(99_999)}.${String(next(100)).padStart(2, "0")}`);

  it("holds for 200 random books of 1 to 40 vouchers", () => {
    for (let round = 0; round < 200; round++) {
      const debit = new Map<string, Money>();
      const credit = new Map<string, Money>();
      const counted = new Map<string, number>();
      const vouchers = 1 + next(40);
      for (let i = 0; i < vouchers; i++) {
        const from = ledgerIds[next(ledgerIds.length)]!;
        let to = ledgerIds[next(ledgerIds.length)]!;
        if (to === from) to = ledgerIds[(ledgerIds.indexOf(from) + 1) % ledgerIds.length]!;
        const amount = randomAmount();
        debit.set(from, (debit.get(from) ?? Money.ZERO).add(amount));
        credit.set(to, (credit.get(to) ?? Money.ZERO).add(amount));
        counted.set(from, (counted.get(from) ?? 0) + 1);
        counted.set(to, (counted.get(to) ?? 0) + 1);
      }
      const ledgers = ledgerIds
        .filter((id) => counted.has(id))
        .map((id) =>
          posting(
            id,
            id,
            groupOf[id]!,
            (debit.get(id) ?? Money.ZERO).toString(),
            (credit.get(id) ?? Money.ZERO).toString(),
            {
              lineCount: counted.get(id)!,
            },
          ),
        );
      const bs = buildBalanceSheet(asOn, groups, ledgers);
      expect(bs.agree, `round ${round}: difference ${bs.difference}`).toBe(true);
      expect(Money.parse(bs.assetsTotal).eq(Money.parse(bs.liabilitiesAndCapitalTotal))).toBe(true);
    }
  });
});

describe("readAsOnParam", () => {
  it("none when absent or empty; ok for a real date; invalid otherwise", () => {
    expect(readAsOnParam({})).toEqual({ kind: "none" });
    expect(readAsOnParam({ asOn: "" })).toEqual({ kind: "none" });
    expect(readAsOnParam({ asOn: "2027-03-31" })).toEqual({ kind: "ok", asOn: "2027-03-31" });
    expect(readAsOnParam({ asOn: "2027-02-29" })).toEqual({ kind: "invalid", message: AS_ON_MESSAGE });
    expect(readAsOnParam({ asOn: "1999-12-31" })).toEqual({ kind: "invalid", message: AS_ON_MESSAGE });
    expect(readAsOnParam({ asOn: "2101-01-01" })).toEqual({ kind: "invalid", message: AS_ON_MESSAGE });
    expect(readAsOnParam({ asOn: "31/03/2027" })).toEqual({ kind: "invalid", message: AS_ON_MESSAGE });
    expect(readAsOnParam({ asOn: ["2027-03-31", "2027-03-30"] })).toEqual({ kind: "invalid", message: AS_ON_MESSAGE });
  });
});
