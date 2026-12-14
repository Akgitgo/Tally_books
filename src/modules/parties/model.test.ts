import { describe, expect, it } from "vitest";
import {
  balanceLabel,
  cashOrBankChoices,
  defaultNarration,
  defaultPartyGroupId,
  filterParties,
  isRealDate,
  matchesMovement,
  parseFilter,
  partyTotals,
  readableDate,
  sideOfSign,
  todayInIndia,
  unmarkedLedgerChoices,
  type GroupChoice,
  type LedgerRef,
  type PartyRow,
  type StoredVoucher,
} from "./model";

const group = (id: string, name: string, nature: string, isActive = true, path = name): GroupChoice => ({
  id,
  name,
  nature,
  isActive,
  path,
});
const ledger = (id: string, groupId: string, name: string, over: Partial<LedgerRef> = {}): LedgerRef => ({
  id,
  groupId,
  name,
  code: null,
  isActive: true,
  partyKind: null,
  ...over,
});
const party = (
  id: string,
  kind: PartyRow["kind"],
  balance: string | null,
  side: PartyRow["side"],
  isActive = true,
): PartyRow => ({
  id,
  name: id,
  code: null,
  kind,
  isActive,
  balance,
  side,
});

describe("balanceLabel", () => {
  it("says what a person needs to do, in plain words", () => {
    expect(balanceLabel("customer", "debit")).toBe("To receive");
    expect(balanceLabel("supplier", "credit")).toBe("To pay");
    expect(balanceLabel("customer", "credit")).toBe("Advance received");
    expect(balanceLabel("supplier", "debit")).toBe("Advance paid");
    expect(balanceLabel("customer", "zero")).toBe("Settled");
    expect(balanceLabel("supplier", "zero")).toBe("Settled");
  });
});

describe("sideOfSign", () => {
  it("maps the sign of debit minus credit to a side", () => {
    expect(sideOfSign(1)).toBe("debit");
    expect(sideOfSign(-1)).toBe("credit");
    expect(sideOfSign(0)).toBe("zero");
  });
});

describe("partyTotals", () => {
  it("adds positive debit balances to 'receive' and positive credit balances to 'pay', exactly", () => {
    const rows = [
      party("a", "customer", "20000.00", "debit"),
      party("b", "customer", "0.10", "debit"),
      party("c", "supplier", "0.20", "credit"),
      party("d", "supplier", "15000.50", "credit"),
      party("e", "supplier", "7.00", "debit"), // an advance paid still counts on the "receive" side
      party("f", "customer", "0.00", "zero"),
    ];
    expect(partyTotals(rows)).toEqual({ toReceive: "20007.10", toPay: "15000.70" });
  });

  it("ignores hidden balances and an empty list is zero", () => {
    expect(partyTotals([party("a", "customer", null, null)])).toEqual({ toReceive: "0.00", toPay: "0.00" });
    expect(partyTotals([])).toEqual({ toReceive: "0.00", toPay: "0.00" });
  });

  it("is exact where a float would not be (0.1 + 0.2)", () => {
    const rows = [party("a", "customer", "0.10", "debit"), party("b", "customer", "0.20", "debit")];
    expect(partyTotals(rows).toReceive).toBe("0.30");
  });
});

describe("filterParties / parseFilter", () => {
  const rows = [
    party("c1", "customer", "1.00", "debit"),
    party("c2", "customer", "1.00", "debit", false),
    party("s1", "supplier", "1.00", "credit"),
  ];
  it("shows inactive ledgers only on the 'all' view", () => {
    expect(filterParties(rows, "all").map((r) => r.id)).toEqual(["c1", "c2", "s1"]);
    expect(filterParties(rows, "customer").map((r) => r.id)).toEqual(["c1"]);
    expect(filterParties(rows, "supplier").map((r) => r.id)).toEqual(["s1"]);
  });
  it("reads the search parameter defensively", () => {
    expect(parseFilter("customer")).toBe("customer");
    expect(parseFilter(["supplier", "customer"])).toBe("supplier");
    expect(parseFilter("everyone")).toBe("all");
    expect(parseFilter(undefined)).toBe("all");
  });
});

describe("defaultPartyGroupId", () => {
  const groups = [
    group("g-assets", "Current Assets", "asset"),
    group("g-debtors", "Sundry Debtors", "asset", true),
    group("g-liab", "Current Liabilities", "liability"),
    group("g-creditors", "Sundry Creditors", "liability"),
  ];
  it("prefers Sundry Debtors / Sundry Creditors", () => {
    expect(defaultPartyGroupId(groups, "customer")).toBe("g-debtors");
    expect(defaultPartyGroupId(groups, "supplier")).toBe("g-creditors");
  });
  it("is case-insensitive and skips inactive groups", () => {
    const g = [group("x", "SUNDRY DEBTORS", "asset", false), group("y", "sundry debtors", "asset", true)];
    expect(defaultPartyGroupId(g, "customer")).toBe("y");
  });
  it("falls back to the first active group of class asset (customers) or liability (suppliers)", () => {
    const g = [
      group("e", "Expenses", "expense"),
      group("a1", "Stock", "asset", false),
      group("a2", "Bank", "asset"),
      group("l1", "Loans", "liability"),
    ];
    expect(defaultPartyGroupId(g, "customer")).toBe("a2");
    expect(defaultPartyGroupId(g, "supplier")).toBe("l1");
  });
  it("is null when nothing fits", () => {
    expect(defaultPartyGroupId([group("e", "Expenses", "expense")], "customer")).toBeNull();
    expect(defaultPartyGroupId([], "supplier")).toBeNull();
  });
});

describe("account choices", () => {
  const groups = [
    group("asset", "Cash-in-hand", "asset", true, "Current Assets / Cash-in-hand"),
    group("sales", "Sales", "income"),
    group("debtors", "Sundry Debtors", "asset", true, "Current Assets / Sundry Debtors"),
  ];
  const ledgers = [
    ledger("1", "asset", "Cash"),
    ledger("2", "sales", "Sales"),
    ledger("3", "asset", "Old safe", { isActive: false }),
    ledger("4", "debtors", "Mehta", { partyKind: "customer" }),
    ledger("5", "asset", "bank"),
  ];
  it("lists only active ledgers of class asset (not the parties) for cash or bank, by name", () => {
    expect(cashOrBankChoices(ledgers, groups).map((c) => c.name)).toEqual(["bank", "Cash"]);
    expect(cashOrBankChoices(ledgers, groups)[1]?.groupPath).toBe("Current Assets / Cash-in-hand");
  });
  it("lists only active ledgers that are not parties yet for marking", () => {
    expect(unmarkedLedgerChoices(ledgers, groups).map((c) => c.id)).toEqual(["5", "1", "2"]);
  });
});

describe("dates", () => {
  it("todayInIndia uses the Indian calendar day", () => {
    expect(todayInIndia(new Date("2026-11-29T20:00:00Z"))).toBe("2026-11-30");
    expect(todayInIndia(new Date("2026-11-29T18:00:00Z"))).toBe("2026-11-29");
  });
  it("isRealDate accepts only real calendar dates between 2000 and 2100", () => {
    for (const ok of ["2026-04-01", "2024-02-29", "2000-01-01", "2100-12-31"]) expect(isRealDate(ok)).toBe(true);
    for (const bad of [
      "2026-02-30",
      "2025-02-29",
      "2026-13-01",
      "2026-00-10",
      "1999-12-31",
      "2101-01-01",
      "",
      "26-04-01",
      "2026-4-1",
      "2026-04-01x",
    ]) {
      expect(isRealDate(bad)).toBe(false);
    }
  });
  it("readableDate is pure string work", () => {
    expect(readableDate("2026-04-15")).toBe("15 Apr 2026");
    expect(readableDate("nonsense")).toBe("nonsense");
  });
});

describe("defaultNarration", () => {
  it("names the party", () => {
    expect(defaultNarration("receive", "Mehta & Sons")).toBe("Received from Mehta & Sons");
    expect(defaultNarration("pay", "Rathi Wholesale")).toBe("Paid to Rathi Wholesale");
  });
});

describe("matchesMovement (a repeated idempotency key must be the same request)", () => {
  const P = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const receipt: StoredVoucher = {
    type: "receipt",
    date: "2026-11-30",
    lines: [
      { ledgerId: B, debit: "5000.00", credit: "0.00" },
      { ledgerId: P, debit: "0.00", credit: "5000.00" },
    ],
  };
  const wantReceive = {
    direction: "receive" as const,
    partyLedgerId: P,
    cashOrBankLedgerId: B,
    amount: "5000.00",
    date: "2026-11-30",
  };
  it("accepts the exact request", () => {
    expect(matchesMovement(receipt, wantReceive)).toBe(true);
    expect(
      matchesMovement(
        {
          type: "payment",
          date: "2026-11-30",
          lines: [
            { ledgerId: P, debit: "5000.00", credit: "0.00" },
            { ledgerId: B, debit: "0.00", credit: "5000.00" },
          ],
        },
        { ...wantReceive, direction: "pay" },
      ),
    ).toBe(true);
  });
  it("refuses a different amount, date, party, type or side", () => {
    expect(matchesMovement(receipt, { ...wantReceive, amount: "5000.01" })).toBe(false);
    expect(matchesMovement(receipt, { ...wantReceive, date: "2026-12-01" })).toBe(false);
    expect(matchesMovement(receipt, { ...wantReceive, partyLedgerId: "33333333-3333-4333-8333-333333333333" })).toBe(
      false,
    );
    expect(matchesMovement(receipt, { ...wantReceive, direction: "pay" })).toBe(false);
    // right ledgers, wrong sides
    const flipped: StoredVoucher = {
      ...receipt,
      lines: [
        { ledgerId: B, debit: "0.00", credit: "5000.00" },
        { ledgerId: P, debit: "5000.00", credit: "0.00" },
      ],
    };
    expect(matchesMovement(flipped, wantReceive)).toBe(false);
  });
  it("refuses a voucher with a different number of lines", () => {
    expect(matchesMovement({ ...receipt, lines: receipt.lines.slice(0, 1) }, wantReceive)).toBe(false);
  });
});
