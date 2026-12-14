import { describe, expect, it } from "vitest";
import {
  balanceExplanation,
  badSides,
  balanceStatus,
  buildLines,
  canPostNow,
  computeTotals,
  countLedgers,
  filterGroups,
  ledgerOrder,
  MAX_LINES,
  parseAmount,
  problemOf,
  withSide,
  type Entries,
  type GroupView,
} from "./opening-model";

const CASH = "11111111-1111-4111-8111-111111111111";
const BANK = "22222222-2222-4222-8222-222222222222";
const CAPITAL = "33333333-3333-4333-8333-333333333333";
const LOAN = "44444444-4444-4444-8444-444444444444";

const GROUPS: GroupView[] = [
  {
    path: "Assets / Current Assets",
    nature: "asset",
    ledgers: [
      { id: BANK, name: "HDFC Bank", code: "1010" },
      { id: CASH, name: "Cash in hand", code: null },
    ],
  },
  {
    path: "Liabilities / Capital",
    nature: "liability",
    ledgers: [
      { id: CAPITAL, name: "Owner's capital", code: "3001" },
      { id: LOAN, name: "Bank loan", code: null },
    ],
  },
];

describe("parseAmount", () => {
  it("reads plain, Indian and Western grouped amounts into the canonical string", () => {
    expect(parseAmount("1500")).toMatchObject({ kind: "ok", text: "1500.00" });
    expect(parseAmount("1500.5")).toMatchObject({ kind: "ok", text: "1500.50" });
    expect(parseAmount("1,50,000.25")).toMatchObject({ kind: "ok", text: "150000.25" });
    expect(parseAmount("1,500,000")).toMatchObject({ kind: "ok", text: "1500000.00" });
    expect(parseAmount(".5")).toMatchObject({ kind: "ok", text: "0.50" });
    expect(parseAmount("007")).toMatchObject({ kind: "ok", text: "7.00" });
  });

  it("treats blank as empty and never rounds, never accepts zero, negatives or exponents", () => {
    expect(parseAmount("   ")).toEqual({ kind: "empty" });
    expect(parseAmount("10.005")).toEqual({ kind: "invalid", reason: "decimals" });
    expect(parseAmount("0")).toEqual({ kind: "invalid", reason: "zero" });
    expect(parseAmount("0.00")).toEqual({ kind: "invalid", reason: "zero" });
    expect(parseAmount("-5")).toEqual({ kind: "invalid", reason: "format" });
    expect(parseAmount("1e3")).toEqual({ kind: "invalid", reason: "format" });
    expect(parseAmount("12,34")).toEqual({ kind: "invalid", reason: "format" });
    expect(parseAmount("abc")).toEqual({ kind: "invalid", reason: "format" });
    expect(parseAmount(".")).toEqual({ kind: "invalid", reason: "format" });
  });

  it("keeps amounts beyond the safe-integer range exact", () => {
    expect(parseAmount("9007199254740993.01")).toMatchObject({ kind: "ok", text: "9007199254740993.01" });
    expect(parseAmount("99999999999999999999")).toEqual({ kind: "invalid", reason: "range" });
  });
});

describe("withSide", () => {
  it("clears the other side when a value is typed, and keeps it when a cell is cleared", () => {
    let e: Entries = {};
    e = withSide(e, CASH, "debit", "100");
    expect(e[CASH]).toEqual({ debit: "100", credit: "" });
    e = withSide(e, CASH, "credit", "40");
    expect(e[CASH]).toEqual({ debit: "", credit: "40" });
    e = withSide(e, CASH, "debit", "");
    expect(e[CASH]).toEqual({ debit: "", credit: "40" });
  });

  it("removes an entry that ends up empty and leaves other ledgers alone", () => {
    let e: Entries = {};
    e = withSide(e, CASH, "debit", "5");
    e = withSide(e, BANK, "credit", "7");
    e = withSide(e, CASH, "debit", " ");
    expect(Object.keys(e)).toEqual([BANK]);
  });

  it("does not mutate its input", () => {
    const before: Entries = { [CASH]: { debit: "1", credit: "" } };
    withSide(before, CASH, "credit", "2");
    expect(before[CASH]).toEqual({ debit: "1", credit: "" });
  });
});

describe("problemOf", () => {
  it("is null for a good or empty entry and explains the rest", () => {
    expect(problemOf({ debit: "", credit: "" })).toBeNull();
    expect(problemOf({ debit: "10", credit: "" })).toBeNull();
    expect(problemOf({ debit: "", credit: "1,00,000" })).toBeNull();
    expect(problemOf({ debit: "1.234", credit: "" })).toMatch(/two decimals/);
    expect(problemOf({ debit: "", credit: "0" })).toMatch(/greater than zero/);
    expect(problemOf({ debit: "5", credit: "6" })).toMatch(/not both/);
  });
});

describe("badSides", () => {
  it("marks only the side that cannot be read, or both when both hold an amount", () => {
    expect(badSides({ debit: "", credit: "" })).toEqual([]);
    expect(badSides({ debit: "10", credit: "" })).toEqual([]);
    expect(badSides({ debit: "1.234", credit: "" })).toEqual(["debit"]);
    expect(badSides({ debit: "", credit: "0" })).toEqual(["credit"]);
    expect(badSides({ debit: "5", credit: "6" })).toEqual(["debit", "credit"]);
  });
});

describe("computeTotals and balanceStatus", () => {
  it("is empty until something is entered", () => {
    const t = computeTotals({});
    expect(t.filled).toBe(0);
    expect(t.debit.toString()).toBe("0.00");
    expect(balanceStatus(t)).toBe("empty");
    expect(canPostNow(t)).toBe(false);
  });

  it("sums exactly: 0.1 + 0.2 is 0.30 with no floating-point drift", () => {
    const t = computeTotals({
      [CASH]: { debit: "0.1", credit: "" },
      [BANK]: { debit: "0.2", credit: "" },
      [CAPITAL]: { debit: "", credit: "0.30" },
    });
    expect(t.debit.toString()).toBe("0.30");
    expect(t.credit.toString()).toBe("0.30");
    expect(t.difference.toString()).toBe("0.00");
    expect(t.higher).toBe("none");
    expect(t.filled).toBe(3);
    expect(balanceStatus(t)).toBe("balanced");
    expect(canPostNow(t)).toBe(true);
  });

  it("is not balanced when the sides differ, and says which side is higher", () => {
    const debitHigh = computeTotals({
      [CASH]: { debit: "1000", credit: "" },
      [CAPITAL]: { debit: "", credit: "999.99" },
    });
    expect(debitHigh.difference.toString()).toBe("0.01");
    expect(debitHigh.higher).toBe("debit");
    expect(balanceStatus(debitHigh)).toBe("unbalanced");
    expect(canPostNow(debitHigh)).toBe(false);
    expect(balanceExplanation(debitHigh)).toBe("Debits are higher than credits.");

    const creditHigh = computeTotals({
      [CASH]: { debit: "10", credit: "" },
      [CAPITAL]: { debit: "", credit: "12" },
    });
    expect(creditHigh.higher).toBe("credit");
    expect(balanceExplanation(creditHigh)).toBe("Credits are higher than debits.");
  });

  it("does not call one-sided entries balanced", () => {
    const t = computeTotals({ [CASH]: { debit: "100", credit: "" } });
    expect(balanceStatus(t)).toBe("unbalanced");
  });

  it("never counts an unreadable entry, reports it, and is not balanced while one exists", () => {
    const t = computeTotals({
      [CASH]: { debit: "100", credit: "" },
      [CAPITAL]: { debit: "", credit: "100" },
      [BANK]: { debit: "1.234", credit: "" },
      [LOAN]: { debit: "5", credit: "5" },
    });
    expect(t.invalid.sort()).toEqual([BANK, LOAN].sort());
    expect(t.filled).toBe(2);
    expect(t.debit.toString()).toBe("100.00");
    expect(balanceStatus(t)).toBe("unbalanced");
    expect(balanceExplanation(t)).toBe("Fix the amounts marked on 2 ledgers.");
  });

  it("is not empty (so the chip says not balanced) when the only entry is unreadable", () => {
    const t = computeTotals({ [CASH]: { debit: "abc", credit: "" } });
    expect(t.filled).toBe(0);
    expect(balanceStatus(t)).toBe("unbalanced");
  });

  it("keeps very large totals exact", () => {
    const t = computeTotals({
      [CASH]: { debit: "9007199254740993.01", credit: "" },
      [CAPITAL]: { debit: "", credit: "9007199254740993.01" },
    });
    expect(t.debit.toString()).toBe("9007199254740993.01");
    expect(balanceStatus(t)).toBe("balanced");
  });
});

describe("buildLines", () => {
  const order = ledgerOrder(GROUPS);

  it("lists the table order of the ledgers, one line per ledger with an amount, canonical amounts, no narration", () => {
    const entries: Entries = {
      [CAPITAL]: { debit: "", credit: "1,50,000" },
      [BANK]: { debit: "99000.5", credit: "" },
      [CASH]: { debit: "51000", credit: "" },
    };
    const built = buildLines(order, entries);
    expect(built.problems).toEqual([]);
    expect(built.overflow).toBe(false);
    expect(built.lines).toEqual([
      { ledgerId: BANK, side: "debit", amount: "99000.50" },
      { ledgerId: CASH, side: "debit", amount: "51000.00" },
      { ledgerId: CAPITAL, side: "credit", amount: "150000.00" },
    ]);
  });

  it("skips ledgers with nothing typed and reports each unreadable one with its ledger", () => {
    const built = buildLines(order, {
      [CASH]: { debit: "10", credit: "" },
      [BANK]: { debit: "x", credit: "" },
      [LOAN]: { debit: "", credit: "" },
    });
    expect(built.lines).toEqual([{ ledgerId: CASH, side: "debit", amount: "10.00" }]);
    expect(built.problems).toEqual([{ ledgerId: BANK, message: expect.stringMatching(/Enter an amount/) }]);
  });

  it("ignores entries for ledgers that are not in the table (a stale id is never sent)", () => {
    const built = buildLines(order, { "99999999-9999-4999-8999-999999999999": { debit: "10", credit: "" } });
    expect(built.lines).toEqual([]);
  });

  it("flags more lines than a voucher holds instead of cutting them off", () => {
    const ids = Array.from(
      { length: MAX_LINES + 1 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    const entries: Entries = Object.fromEntries(ids.map((id) => [id, { debit: "1", credit: "" }]));
    const built = buildLines(ids, entries);
    expect(built.lines).toHaveLength(MAX_LINES + 1);
    expect(built.overflow).toBe(true);
    const totals = computeTotals(entries);
    expect(canPostNow(totals)).toBe(false);
    expect(balanceExplanation(totals)).toMatch(/at most 200 lines/);
  });
});

describe("filterGroups", () => {
  const typed: Entries = { [CASH]: { debit: "5", credit: "" } };

  it("returns everything for an empty search", () => {
    expect(filterGroups(GROUPS, "  ", {}, false)).toEqual(GROUPS);
    expect(countLedgers(GROUPS)).toBe(4);
  });

  it("matches every word against the name, code or group path in any case", () => {
    const bank = filterGroups(GROUPS, "BANK", {}, false);
    expect(bank.map((g) => g.ledgers.map((l) => l.name))).toEqual([["HDFC Bank"], ["Bank loan"]]);
    expect(filterGroups(GROUPS, "1010", {}, false)[0]?.ledgers.map((l) => l.id)).toEqual([BANK]);
    expect(filterGroups(GROUPS, "capital owner", {}, false)[0]?.ledgers.map((l) => l.id)).toEqual([CAPITAL]);
    expect(filterGroups(GROUPS, "capital", {}, false)[0]?.ledgers.map((l) => l.id)).toEqual([CAPITAL, LOAN]);
    expect(filterGroups(GROUPS, "nothing like this", {}, false)).toEqual([]);
  });

  it("drops groups without a match and can show only the ledgers that have something typed", () => {
    expect(filterGroups(GROUPS, "capital", {}, false).map((g) => g.path)).toEqual(["Liabilities / Capital"]);
    const only = filterGroups(GROUPS, "", typed, true);
    expect(only.map((g) => g.path)).toEqual(["Assets / Current Assets"]);
    expect(only[0]?.ledgers.map((l) => l.id)).toEqual([CASH]);
  });

  it("never touches the entries, so a search cannot lose a typed value", () => {
    const before = JSON.stringify(typed);
    filterGroups(GROUPS, "zzz", typed, false);
    expect(JSON.stringify(typed)).toBe(before);
  });
});
