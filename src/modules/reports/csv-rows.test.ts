import { describe, expect, it } from "vitest";
import { CSV_BOM, toCsv } from "@/lib/csv";
import { buildBalanceSheet } from "./balance-sheet";
import { balanceSheetCsv, dayBookCsv, ledgerStatementCsv, profitLossCsv, trialBalanceCsv } from "./csv-rows";
import { buildDayBook, type DayBookRow } from "./day-book";
import { buildStatement } from "./ledger-statement";
import { buildProfitLoss } from "./profit-loss";
import { buildTrialBalance } from "./trial-balance";

const period = { from: "2026-04-01", to: "2027-03-31" };
const body = (csv: string): string[] => csv.slice(CSV_BOM.length).split("\r\n").slice(0, -1);

const rows: DayBookRow[] = [
  {
    voucherId: "v1",
    voucherDate: "2026-04-12",
    voucherType: "payment",
    number: "=1+1",
    voucherNarration: '=HYPERLINK("http://x","y")',
    lineNo: 1,
    ledgerId: "l1",
    ledgerName: "-Electricity, main",
    debit: "3120.00",
    credit: "0.00",
    lineNarration: null,
  },
  {
    voucherId: "v1",
    voucherDate: "2026-04-12",
    voucherType: "payment",
    number: "=1+1",
    voucherNarration: '=HYPERLINK("http://x","y")',
    lineNo: 2,
    ledgerId: "l2",
    ledgerName: "@Cash",
    debit: "0.00",
    credit: "3120.00",
    lineNarration: "+1",
  },
];

describe("dayBookCsv", () => {
  const csv = toCsv(
    dayBookCsv(buildDayBook(period, rows, { voucherCount: 1, debit: "3120.00", credit: "3120.00" }, 1000)),
  );

  it("has a header, one row per line (with the voucher repeated) and a total row", () => {
    const lines = body(csv);
    expect(lines[0]).toBe("Date,Voucher type,Voucher number,Voucher narration,Ledger,Debit,Credit,Line narration");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe("Total,,,,,3120.00,3120.00,");
  });

  it("guards every typed field against formulas but writes amounts as plain numbers", () => {
    const lines = body(csv);
    expect(lines[1]).toBe(`2026-04-12,Payment,'=1+1,"'=HYPERLINK(""http://x"",""y"")","'-Electricity, main",3120.00,,`);
    expect(lines[2]).toBe(`2026-04-12,Payment,'=1+1,"'=HYPERLINK(""http://x"",""y"")",'@Cash,,3120.00,'+1`);
  });
});

describe("ledgerStatementCsv", () => {
  const statement = buildStatement(
    { id: "l1", name: "Electricity", code: null, isActive: true, groupName: "Indirect Expenses" },
    period,
    [
      {
        voucherId: "v1",
        voucherDate: "2026-04-12",
        voucherType: "payment",
        number: "3",
        voucherNarration: "Bill",
        lineNarration: "April",
        debit: "31200.00",
        credit: "0.00",
        balance: "-100.00",
      },
    ],
    { opening: "-31300.00", debit: "31200.00", credit: "0.00", lineCount: 1 },
    2000,
  );
  const lines = body(toCsv(ledgerStatementCsv(statement)));

  it("starts with the opening row labelled as coming from earlier postings", () => {
    expect(lines[0]).toBe("Date,Voucher type,Voucher number,Narration,Debit,Credit,Balance,Dr/Cr");
    expect(lines[1]).toBe(
      `2026-04-01,,,Opening (from earlier postings; opening balances are not available yet),,,31300.00,Cr`,
    );
  });

  it("writes lines with the absolute running balance and its side, then period totals and the closing balance", () => {
    expect(lines[2]).toBe("2026-04-12,Payment,3,Bill | April,31200.00,,100.00,Cr");
    expect(lines[3]).toBe(",,,Period total,31200.00,0.00,,");
    expect(lines[4]).toBe("2027-03-31,,,Closing balance,,,100.00,Cr");
  });
});

describe("trialBalanceCsv", () => {
  const tb = buildTrialBalance(
    period,
    [
      { id: "g1", parentId: null, name: "Current Assets", nature: "asset" },
      { id: "g2", parentId: "g1", name: "Bank, main", nature: "asset" },
      { id: "g3", parentId: null, name: "Capital Account", nature: "liability" },
    ],
    [
      {
        ledgerId: "l1",
        name: "HDFC",
        code: null,
        groupId: "g2",
        isActive: true,
        opening: "0.00",
        debit: "500.00",
        credit: "0.00",
        lineCount: 1,
      },
      {
        ledgerId: "l2",
        name: "=Owner",
        code: null,
        groupId: "g3",
        isActive: true,
        opening: "0.00",
        debit: "0.00",
        credit: "500.00",
        lineCount: 1,
      },
    ],
  );
  const lines = body(toCsv(trialBalanceCsv(tb)));

  it("lists ledger rows only (no group subtotals) with the group path", () => {
    expect(lines[0]).toBe("Group,Ledger,Opening,Opening Dr/Cr,Debit,Credit,Closing,Closing Dr/Cr");
    expect(lines[1]).toBe(`"Current Assets / Bank, main",HDFC,0.00,,500.00,0.00,500.00,Dr`);
    expect(lines[2]).toBe(`Capital Account,'=Owner,0.00,,0.00,500.00,500.00,Cr`);
  });

  it("ends with the agreeing totals", () => {
    expect(lines[3]).toBe("Total,,,,500.00,500.00,,");
    expect(lines[4]).toBe("Debit-side balances,,0.00,Dr,,,500.00,Dr");
    expect(lines[5]).toBe("Credit-side balances,,0.00,Cr,,,500.00,Cr");
  });
});

describe("balance forward in the exports (profit of earlier years)", () => {
  const groups = [
    { id: "g-bank", parentId: null, name: "Bank Accounts", nature: "asset" },
    { id: "g-cap", parentId: null, name: "Capital Account", nature: "liability" },
    { id: "g-inc", parentId: null, name: "Sales Accounts", nature: "income" },
  ];
  // Year 1 sold for 1,000 into the bank (capital 500 was put in). Year 2 (this period) sells 200 more.
  const tb = buildTrialBalance(period, groups, [
    {
      ledgerId: "l1",
      name: "Bank",
      code: null,
      groupId: "g-bank",
      isActive: true,
      opening: "1500.00",
      debit: "200.00",
      credit: "0.00",
      lineCount: 1,
    },
    {
      ledgerId: "l2",
      name: "Capital",
      code: null,
      groupId: "g-cap",
      isActive: true,
      opening: "-500.00",
      debit: "0.00",
      credit: "0.00",
      lineCount: 0,
    },
    {
      ledgerId: "l3",
      name: "Sales",
      code: null,
      groupId: "g-inc",
      isActive: true,
      opening: "-1000.00",
      debit: "0.00",
      credit: "200.00",
      lineCount: 1,
      earlierYears: "-1000.00",
    },
  ]);

  it("Trial Balance: one extra row for the profit brought forward, so the balance columns still add up", () => {
    const lines = body(toCsv(trialBalanceCsv(tb)));
    expect(lines).toEqual([
      "Group,Ledger,Opening,Opening Dr/Cr,Debit,Credit,Closing,Closing Dr/Cr",
      "Bank Accounts,Bank,1500.00,Dr,200.00,0.00,1700.00,Dr",
      "Capital Account,Capital,500.00,Cr,0.00,0.00,500.00,Cr",
      "Sales Accounts,Sales,0.00,,0.00,200.00,200.00,Cr",
      ",Profit and loss account brought forward (previous years),1000.00,Cr,0.00,0.00,1000.00,Cr",
      "Total,,,,200.00,200.00,,",
      "Debit-side balances,,1500.00,Dr,,,1700.00,Dr",
      "Credit-side balances,,1500.00,Cr,,,1700.00,Cr",
    ]);
  });

  it("Trial Balance: no extra row when nothing is brought forward", () => {
    const none = body(toCsv(trialBalanceCsv(buildTrialBalance(period, groups, []))));
    expect(none.some((l) => l.includes("brought forward"))).toBe(false);
  });

  it("Balance Sheet: the two profit and loss lines carry the split, and the sheet still agrees", () => {
    const bs = buildBalanceSheet(
      "2027-03-31",
      groups,
      [
        {
          ledgerId: "l1",
          name: "Bank",
          code: null,
          groupId: "g-bank",
          isActive: true,
          debit: "1700.00",
          credit: "0.00",
          lineCount: 2,
        },
        {
          ledgerId: "l2",
          name: "Capital",
          code: null,
          groupId: "g-cap",
          isActive: true,
          debit: "0.00",
          credit: "500.00",
          lineCount: 1,
        },
        {
          ledgerId: "l3",
          name: "Sales",
          code: null,
          groupId: "g-inc",
          isActive: true,
          debit: "0.00",
          credit: "1200.00",
          lineCount: 2,
          earlierYears: "-1000.00",
        },
      ],
      "2025-04-01",
      "2026-04-01",
    );
    expect(body(toCsv(balanceSheetCsv(bs)))).toEqual([
      "Section,Group,Ledger,Amount,Dr/Cr",
      "Assets,Bank Accounts,Bank,1700.00,Dr",
      "Liabilities and capital,Capital Account,Capital,500.00,Cr",
      "Liabilities and capital,,Profit and loss account brought forward (previous years),1000.00,Cr",
      "Liabilities and capital,,Profit and loss account (current year),200.00,Cr",
      "Total assets,,,1700.00,Dr",
      "Total liabilities and capital,,,1700.00,Cr",
      "Difference (assets less liabilities and capital; must be 0.00),,,0.00,",
    ]);
  });
});

describe("profitLossCsv and balanceSheetCsv", () => {
  const groups = [
    { id: "g-ca", parentId: null, name: "Current Assets", nature: "asset" },
    { id: "g-bank", parentId: "g-ca", name: "Bank, main", nature: "asset" },
    { id: "g-cap", parentId: null, name: "Capital Account", nature: "liability" },
    { id: "g-inc", parentId: null, name: "Sales Accounts", nature: "income" },
    { id: "g-exp", parentId: null, name: "Indirect Expenses", nature: "expense" },
  ];
  const posting = (
    ledgerId: string,
    name: string,
    groupId: string,
    debit: string,
    credit: string,
  ): Parameters<typeof buildProfitLoss>[2][number] => ({
    ledgerId,
    name,
    code: null,
    groupId,
    isActive: true,
    debit,
    credit,
    lineCount: 1,
  });
  const ledgers = [
    posting("l1", "HDFC", "g-bank", "1530.00", "200.00"),
    posting("l2", "=Owner", "g-cap", "0.00", "1000.00"),
    posting("l3", "Sales", "g-inc", "50.00", "900.00"),
    posting("l4", "Sales Returns", "g-inc", "20.00", "0.00"),
    posting("l5", "Rent", "g-exp", "600.00", "0.00"),
    posting("l6", "-Discount Received", "g-exp", "0.00", "100.00"),
  ];
  // Income 850.00 - 20.00 = 830.00; expenses 600.00 - 100.00 = 500.00; net profit 330.00.

  it("Profit and Loss: ledger rows with group path, natural amounts with the side they fall on, then the totals", () => {
    const lines = body(toCsv(profitLossCsv(buildProfitLoss(period, groups, ledgers))));
    expect(lines).toEqual([
      "Section,Group,Ledger,Amount,Dr/Cr",
      "Income,Sales Accounts,Sales,850.00,Cr",
      "Income,Sales Accounts,Sales Returns,20.00,Dr", // contra: a debit balance in an income group
      "Expenses,Indirect Expenses,'-Discount Received,100.00,Cr", // contra, and a name a spreadsheet would run as a formula
      "Expenses,Indirect Expenses,Rent,600.00,Dr",
      "Total income,,,830.00,Cr",
      "Total expenses,,,500.00,Dr",
      "Net profit,,,330.00,Cr",
    ]);
  });

  it("Profit and Loss: a loss is named a loss and falls on the debit side", () => {
    const loss = buildProfitLoss(period, groups, [
      posting("l3", "Sales", "g-inc", "0.00", "100.00"),
      posting("l5", "Rent", "g-exp", "250.00", "0.00"),
    ]);
    const lines = body(toCsv(profitLossCsv(loss)));
    expect(lines.at(-1)).toBe("Net loss,,,150.00,Dr");
  });

  it("Balance Sheet: assets, liabilities, the two explicit profit and loss lines, the totals and a zero difference", () => {
    const lines = body(toCsv(balanceSheetCsv(buildBalanceSheet("2027-03-31", groups, ledgers))));
    expect(lines).toEqual([
      "Section,Group,Ledger,Amount,Dr/Cr",
      'Assets,"Current Assets / Bank, main",HDFC,1330.00,Dr',
      "Liabilities and capital,Capital Account,'=Owner,1000.00,Cr",
      "Liabilities and capital,,Profit and loss account brought forward (previous years),0.00,",
      "Liabilities and capital,,Profit and loss account (current year),330.00,Cr",
      "Total assets,,,1330.00,Dr",
      "Total liabilities and capital,,,1330.00,Cr",
      "Difference (assets less liabilities and capital; must be 0.00),,,0.00,",
    ]);
  });
});
