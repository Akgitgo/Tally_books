import { describe, expect, it } from "vitest";
import { buildDayBook, groupDayBook, type DayBookRow } from "./day-book";

const period = { from: "2026-04-01", to: "2026-04-30" };

const row = (
  voucherId: string,
  date: string,
  type: string,
  number: string,
  lineNo: number,
  ledgerName: string,
  debit: string,
  credit: string,
  narration: string | null = null,
): DayBookRow => ({
  voucherId,
  voucherDate: date,
  voucherType: type,
  number,
  voucherNarration: narration,
  lineNo,
  ledgerId: `ledger-${ledgerName}`,
  ledgerName,
  debit,
  credit,
  lineNarration: null,
});

describe("groupDayBook", () => {
  it("groups the lines of each voucher in the order given and totals each voucher", () => {
    const vouchers = groupDayBook([
      row("v1", "2026-04-01", "journal", "1", 1, "Bank", "500000.00", "0.00", "Capital"),
      row("v1", "2026-04-01", "journal", "1", 2, "Capital", "0.00", "500000.00", "Capital"),
      row("v2", "2026-04-05", "receipt", "1", 1, "Cash", "18500.00", "0.00"),
      row("v2", "2026-04-05", "receipt", "1", 2, "Sales", "0.00", "18500.00"),
    ]);
    expect(vouchers.map((v) => [v.id, v.type, v.number, v.lines.length, v.debit, v.credit])).toEqual([
      ["v1", "journal", "1", 2, "500000.00", "500000.00"],
      ["v2", "receipt", "1", 2, "18500.00", "18500.00"],
    ]);
    expect(vouchers[0]!.narration).toBe("Capital");
    expect(vouchers[1]!.narration).toBeNull();
  });

  it("is empty for no rows", () => {
    expect(groupDayBook([])).toEqual([]);
  });

  it("totals a voucher exactly (no floating point drift)", () => {
    const [v] = groupDayBook([
      row("v1", "2026-04-01", "journal", "1", 1, "A", "0.10", "0.00"),
      row("v1", "2026-04-01", "journal", "1", 2, "B", "0.20", "0.00"),
      row("v1", "2026-04-01", "journal", "1", 3, "C", "0.00", "0.30"),
    ]);
    expect(v!.debit).toBe("0.30");
    expect(v!.credit).toBe("0.30");
  });

  it("keeps a reversed voucher and its reversal as two vouchers that net to zero", () => {
    const vouchers = groupDayBook([
      row("wrong", "2026-04-12", "payment", "3", 1, "Electricity", "31200.00", "0.00"),
      row("wrong", "2026-04-12", "payment", "3", 2, "Cash", "0.00", "31200.00"),
      row(
        "rev",
        "2026-04-16",
        "payment",
        "5",
        1,
        "Electricity",
        "0.00",
        "31200.00",
        "Reversal of 3: Amount keyed wrong",
      ),
      row("rev", "2026-04-16", "payment", "5", 2, "Cash", "31200.00", "0.00", "Reversal of 3: Amount keyed wrong"),
    ]);
    expect(vouchers).toHaveLength(2);
    const electricity = vouchers.flatMap((v) => v.lines).filter((l) => l.ledgerName === "Electricity");
    expect(electricity.map((l) => [l.debit, l.credit])).toEqual([
      ["31200.00", "0.00"],
      ["0.00", "31200.00"],
    ]);
  });
});

describe("buildDayBook", () => {
  const rows = [
    row("v1", "2026-04-01", "journal", "1", 1, "Bank", "100.00", "0.00"),
    row("v1", "2026-04-01", "journal", "1", 2, "Capital", "0.00", "100.00"),
  ];

  it("carries the whole period's totals and agrees when debits equal credits", () => {
    const book = buildDayBook(period, rows, { voucherCount: 1, debit: "100.00", credit: "100.00" }, 1000);
    expect(book).toMatchObject({
      voucherCount: 1,
      truncated: false,
      totalDebit: "100.00",
      totalCredit: "100.00",
      agree: true,
    });
    expect(book.vouchers).toHaveLength(1);
  });

  it("flags a cut list but keeps totals over all vouchers", () => {
    const book = buildDayBook(period, rows, { voucherCount: 1500, debit: "9000.00", credit: "9000.00" }, 1000);
    expect(book.truncated).toBe(true);
    expect(book.voucherCount).toBe(1500);
    expect(book.totalDebit).toBe("9000.00");
  });

  it("is not truncated at exactly the limit", () => {
    expect(buildDayBook(period, rows, { voucherCount: 1000, debit: "1.00", credit: "1.00" }, 1000).truncated).toBe(
      false,
    );
  });

  it("reports disagreement instead of hiding it", () => {
    const book = buildDayBook(period, rows, { voucherCount: 1, debit: "100.00", credit: "99.99" }, 1000);
    expect(book.agree).toBe(false);
  });

  it("an empty period is an empty book with zero totals that agree", () => {
    const book = buildDayBook(period, [], { voucherCount: 0, debit: "0.00", credit: "0.00" }, 1000);
    expect(book.vouchers).toEqual([]);
    expect(book.agree).toBe(true);
  });

  it("refuses an amount that is not an exact two-decimal string", () => {
    expect(() => buildDayBook(period, [], { voucherCount: 0, debit: "1e3", credit: "0.00" }, 1000)).toThrow();
  });
});
