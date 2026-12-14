import { describe, expect, it } from "vitest";
import {
  groupLedgers,
  isOpeningNotice,
  OPENING_NARRATION,
  pickYear,
  splitOpening,
  type OpeningLedgerRow,
  type OpeningVoucher,
  type YearOption,
} from "./model";
import { saveOpeningSchema, tokenForInvalidOpening } from "./schemas";

const row = (id: string, name: string, path: string, nature: string, code: string | null = null): OpeningLedgerRow => ({
  id,
  name,
  code,
  path,
  nature,
});

describe("groupLedgers", () => {
  const rows = [
    row("e1", "Rent", "Expenses / Indirect Expenses", "expense"),
    row("l1", "Sundry Creditors", "Liabilities / Current Liabilities", "liability"),
    row("a2", "HDFC Bank", "Assets / Current Assets / Bank Accounts", "asset", "1010"),
    row("a1", "Cash in hand", "Assets / Current Assets / Cash", "asset"),
    row("a3", "SBI Bank", "Assets / Current Assets / Bank Accounts", "asset"),
    row("i1", "Sales", "Income / Direct Income", "income"),
    row("a0", "Furniture", "Assets / Fixed Assets", "asset"),
  ];

  it("orders groups by class (assets, liabilities, income, expenses) then by path, and ledgers by name", () => {
    const groups = groupLedgers(rows);
    expect(groups.map((g) => g.path)).toEqual([
      "Assets / Current Assets / Bank Accounts",
      "Assets / Current Assets / Cash",
      "Assets / Fixed Assets",
      "Liabilities / Current Liabilities",
      "Income / Direct Income",
      "Expenses / Indirect Expenses",
    ]);
    expect(groups[0]?.ledgers.map((l) => l.name)).toEqual(["HDFC Bank", "SBI Bank"]);
    expect(groups[0]?.ledgers[0]).toEqual({ id: "a2", name: "HDFC Bank", code: "1010" });
  });

  it("neither adds nor drops a ledger, and puts an unknown class last", () => {
    const groups = groupLedgers([...rows, row("z", "Odd", "Other", "equity")]);
    expect(groups.reduce((n, g) => n + g.ledgers.length, 0)).toBe(rows.length + 1);
    expect(groups.at(-1)?.path).toBe("Other");
    expect(groupLedgers([])).toEqual([]);
  });
});

describe("pickYear", () => {
  const y = (id: string, start: string, end: string, status: "open" | "locked" = "open"): YearOption => ({
    id,
    label: id,
    startDate: start,
    endDate: end,
    status,
  });
  const y2526 = y("a", "2025-04-01", "2026-03-31", "locked");
  const y2627 = y("b", "2026-04-01", "2027-03-31");
  const y2728 = y("c", "2027-04-01", "2028-03-31");

  it("uses the year that was asked for when the company has it, even a locked one", () => {
    expect(pickYear([y2526, y2627], "a", "2026-12-01")?.id).toBe("a");
  });

  it("ignores a hint that is not one of the company's own years", () => {
    expect(pickYear([y2526, y2627], "zzz", "2026-12-01")?.id).toBe("b");
  });

  it("defaults to the open year that contains today", () => {
    expect(pickYear([y2526, y2627, y2728], null, "2026-12-01")?.id).toBe("b");
    expect(pickYear([y2728, y2627, y2526], null, "2027-04-01")?.id).toBe("c");
  });

  it("falls back to the latest open year, then to the latest year of any kind", () => {
    expect(pickYear([y2526, y2627], null, "2030-01-01")?.id).toBe("b");
    expect(pickYear([y2526], null, "2026-01-01")?.id).toBe("a");
    expect(pickYear([], null, "2026-01-01")).toBeNull();
  });

  it("prefers an open year that does not contain today over a locked year that does", () => {
    expect(pickYear([y2526, y2627], null, "2025-06-01")?.id).toBe("b");
  });
});

describe("splitOpening", () => {
  const v = (id: string, reversed: boolean): OpeningVoucher => ({
    id,
    status: "posted",
    number: "J-1",
    date: "2026-04-01",
    lineCount: 2,
    totalDebit: "10.00",
    reversed,
  });

  it("separates the vouchers that count from the ones already reversed", () => {
    const split = splitOpening([v("1", true), v("2", false)]);
    expect(split.live.map((x) => x.id)).toEqual(["2"]);
    expect(split.reversed.map((x) => x.id)).toEqual(["1"]);
    expect(splitOpening([])).toEqual({ live: [], reversed: [] });
  });
});

describe("isOpeningNotice and the narration", () => {
  it("accepts only the fixed words", () => {
    expect(isOpeningNotice("saved")).toBe(true);
    expect(isOpeningNotice("posted")).toBe(true);
    expect(isOpeningNotice("<b>posted</b>")).toBe(false);
    expect(isOpeningNotice(undefined)).toBe(false);
  });

  it("uses the exact narration that makes the voucher recognisable", () => {
    expect(OPENING_NARRATION).toBe("Opening balances");
  });
});

describe("saveOpeningSchema", () => {
  const year = "11111111-1111-4111-8111-111111111111";
  const ledger = "22222222-2222-4222-8222-222222222222";
  const good = { intent: "post", yearId: year, lines: [{ ledgerId: ledger, side: "debit", amount: "10.00" }] };

  it("accepts a well-formed request and treats a blank key as none", () => {
    expect(saveOpeningSchema.safeParse({ ...good, idempotencyKey: "" }).success).toBe(true);
    const parsed = saveOpeningSchema.parse({ ...good, idempotencyKey: "abcdefgh12345678" });
    expect(parsed.idempotencyKey).toBe("abcdefgh12345678");
  });

  it("carries no company, user or role id and no date: the date comes from the year on the server", () => {
    const parsed = saveOpeningSchema.parse({ ...good, companyId: "x", date: "2020-01-01", role: "owner" });
    expect(Object.keys(parsed).sort()).toEqual(["idempotencyKey", "intent", "lines", "yearId"]);
  });

  it("refuses a bad intent, a bad year, a bad ledger id and more than 200 lines, each with its own token", () => {
    const bad = (patch: object) => saveOpeningSchema.safeParse({ ...good, ...patch });
    expect(bad({ intent: "publish" }).success).toBe(false);
    const year_ = bad({ yearId: "nope" });
    expect(year_.success).toBe(false);
    if (!year_.success) expect(tokenForInvalidOpening(year_.error)).toBe("kg_not_found");
    const line = bad({ lines: [{ ledgerId: "nope", side: "debit", amount: "1" }] });
    expect(line.success).toBe(false);
    if (!line.success) expect(tokenForInvalidOpening(line.error)).toBe("kg_invalid_lines");
    const many = bad({ lines: Array.from({ length: 201 }, () => ({ ledgerId: ledger, side: "debit", amount: "1" })) });
    expect(many.success).toBe(false);
    const key = bad({ idempotencyKey: "short" });
    expect(key.success).toBe(false);
    if (!key.success) expect(tokenForInvalidOpening(key.error)).toBe("kg_invalid_argument");
  });
});
