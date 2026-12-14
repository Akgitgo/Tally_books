import { describe, expect, it } from "vitest";
import { buildStatement, type StatementLedger, type StatementRow } from "./ledger-statement";

const ledger: StatementLedger = {
  id: "l1",
  name: "Electricity",
  code: null,
  isActive: true,
  groupName: "Indirect Expenses",
};
const period = { from: "2026-04-01", to: "2026-04-30" };

const line = (
  voucherId: string,
  date: string,
  number: string,
  debit: string,
  credit: string,
  balance: string,
  narration: string | null = null,
): StatementRow => ({
  voucherId,
  voucherDate: date,
  voucherType: "payment",
  number,
  voucherNarration: narration,
  lineNarration: null,
  debit,
  credit,
  balance,
});

describe("buildStatement: the Electricity ledger of the demo books", () => {
  // Wrong entry 31,200 Dr, its reversal 31,200 Cr, then the corrected 3,120 Dr.
  const rows = [
    line("v6", "2026-04-12", "3", "31200.00", "0.00", "31200.00", "Electricity bill for April"),
    line("v10", "2026-04-12", "6", "3120.00", "0.00", "34320.00", "Electricity bill for April (corrected)"),
    line(
      "v9",
      "2026-04-16",
      "5",
      "0.00",
      "31200.00",
      "3120.00",
      "Reversal of 3: Amount keyed as 31,200 instead of 3,120",
    ),
  ];

  it("nets to the corrected 3,120 and is consistent", () => {
    const s = buildStatement(
      ledger,
      period,
      rows,
      { opening: "0.00", debit: "34320.00", credit: "31200.00", lineCount: 3 },
      2000,
    );
    expect(s.opening).toBe("0.00");
    expect(s.periodDebit).toBe("34320.00");
    expect(s.periodCredit).toBe("31200.00");
    expect(s.closing).toBe("3120.00");
    expect(s.consistent).toBe(true);
    expect(s.truncated).toBe(false);
    expect(s.lines.map((l) => l.balance)).toEqual(["31200.00", "34320.00", "3120.00"]);
    expect(s.lines[2]!.voucherNumber).toBe("5");
  });

  it("starts from an opening balance made of earlier postings (signed: credit is negative)", () => {
    const s = buildStatement(
      ledger,
      period,
      [
        line("a", "2026-04-02", "1", "0.00", "100.00", "-600.00"),
        line("b", "2026-04-03", "2", "250.00", "0.00", "-350.00"),
      ],
      { opening: "-500.00", debit: "250.00", credit: "100.00", lineCount: 2 },
      2000,
    );
    expect(s.closing).toBe("-350.00");
    expect(s.consistent).toBe(true);
  });

  it("an empty period has its opening as the closing", () => {
    const s = buildStatement(
      ledger,
      period,
      [],
      { opening: "1200.00", debit: "0.00", credit: "0.00", lineCount: 0 },
      2000,
    );
    expect(s.closing).toBe("1200.00");
    expect(s.lines).toEqual([]);
    expect(s.consistent).toBe(true);
  });

  it("detects a wrong running balance", () => {
    const bad = [line("v6", "2026-04-12", "3", "100.00", "0.00", "100.01")];
    const s = buildStatement(
      ledger,
      period,
      bad,
      { opening: "0.00", debit: "100.00", credit: "0.00", lineCount: 1 },
      2000,
    );
    expect(s.consistent).toBe(false);
  });

  it("detects totals that do not match the lines shown", () => {
    const s = buildStatement(
      ledger,
      period,
      [line("v6", "2026-04-12", "3", "100.00", "0.00", "100.00")],
      { opening: "0.00", debit: "150.00", credit: "0.00", lineCount: 1 },
      2000,
    );
    expect(s.consistent).toBe(false);
  });

  it("when cut, shows the lines it has, flags truncation and still checks the shown balances", () => {
    const shown = [
      line("a", "2026-04-02", "1", "10.00", "0.00", "10.00"),
      line("b", "2026-04-03", "2", "10.00", "0.00", "20.00"),
    ];
    const s = buildStatement(
      ledger,
      period,
      shown,
      { opening: "0.00", debit: "30.00", credit: "0.00", lineCount: 3 },
      2,
    );
    expect(s.truncated).toBe(true);
    expect(s.closing).toBe("30.00");
    expect(s.consistent).toBe(true);
  });

  it("is exact where floating point is not", () => {
    const s = buildStatement(
      ledger,
      period,
      [line("a", "2026-04-02", "1", "0.10", "0.00", "0.10"), line("b", "2026-04-03", "2", "0.20", "0.00", "0.30")],
      { opening: "0.00", debit: "0.30", credit: "0.00", lineCount: 2 },
      2000,
    );
    expect(s.closing).toBe("0.30");
    expect(s.consistent).toBe(true);
  });
});

describe("buildStatement: balance forward for an income or expense ledger", () => {
  it("says where the opening starts only when earlier-year postings were left out", () => {
    const base = { opening: "0.00", debit: "100.00", credit: "0.00", lineCount: 1 };
    const rows = [line("v1", "2026-04-12", "1", "100.00", "0.00", "100.00")];
    const left = buildStatement(ledger, period, rows, { ...base, yearStart: "2026-04-01", earlierYearsLines: 3 }, 2000);
    expect(left.openingStartsAt).toBe("2026-04-01");
    expect(left.opening).toBe("0.00");
    expect(left.closing).toBe("100.00");
    expect(left.consistent).toBe(true);
    // nothing left out, or a ledger of another kind (the database reports 0 lines), or no financial year: no note
    expect(
      buildStatement(ledger, period, rows, { ...base, yearStart: "2026-04-01", earlierYearsLines: 0 }, 2000)
        .openingStartsAt,
    ).toBeNull();
    expect(
      buildStatement(ledger, period, rows, { ...base, yearStart: null, earlierYearsLines: 2 }, 2000).openingStartsAt,
    ).toBeNull();
    expect(buildStatement(ledger, period, rows, base, 2000).openingStartsAt).toBeNull();
  });
});
