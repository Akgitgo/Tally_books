import { describe, expect, it } from "vitest";
import { rankDestinations } from "./rank";

interface Item {
  label: string;
  keywords?: string[];
}

const labels = (items: readonly Item[]) => items.map((i) => i.label);

const ITEMS: Item[] = [
  { label: "Overview", keywords: ["company", "profile"] },
  { label: "Members", keywords: ["people", "invite"] },
  { label: "Roles", keywords: ["permissions"] },
  { label: "Financial years", keywords: ["period", "lock"] },
  { label: "Accounts", keywords: ["chart of accounts", "ledgers"] },
  { label: "Vouchers", keywords: ["entries", "payment", "vendor"] },
  { label: "Trial Balance", keywords: ["debit", "credit"] },
  { label: "Day Book", keywords: ["daybook"] },
  { label: "Ledger statement", keywords: ["account statement"] },
  { label: "New voucher: Payment", keywords: ["pay", "vendor", "F5"] },
  { label: "Audit log", keywords: ["history"] },
];

describe("rankDestinations", () => {
  it("returns everything, in the original order, for an empty or blank query", () => {
    expect(rankDestinations("", ITEMS)).toEqual(ITEMS);
    expect(rankDestinations("   ", ITEMS)).toEqual(ITEMS);
  });

  it("returns a new array and never mutates the input", () => {
    const input = [...ITEMS];
    const out = rankDestinations("", input);
    expect(out).not.toBe(input);
    rankDestinations("a", input);
    expect(input).toEqual(ITEMS);
  });

  it("is case-insensitive on the query and on the label", () => {
    expect(labels(rankDestinations("VOU", ITEMS))[0]).toBe("Vouchers");
    expect(labels(rankDestinations("trial", ITEMS))).toEqual(["Trial Balance"]);
    expect(labels(rankDestinations("TRIAL BALANCE", ITEMS))).toEqual(["Trial Balance"]);
  });

  it("ignores accents when comparing", () => {
    expect(labels(rankDestinations("cafe", [{ label: "Café sales" }, { label: "Other" }]))).toEqual(["Café sales"]);
    expect(labels(rankDestinations("café", [{ label: "Cafe sales" }]))).toEqual(["Cafe sales"]);
  });

  it("ranks a label prefix above a later-word start, and that above a plain substring", () => {
    const items: Item[] = [{ label: "Xcounts mid" }, { label: "Big count" }, { label: "Counter" }];
    expect(labels(rankDestinations("count", items))).toEqual(["Counter", "Big count", "Xcounts mid"]);
  });

  it("ranks the whole label above a longer prefix match", () => {
    const items: Item[] = [{ label: "Rolesplus" }, { label: "Roles" }];
    expect(labels(rankDestinations("roles", items))).toEqual(["Roles", "Rolesplus"]);
  });

  it("matches the start of any word, not only the first", () => {
    expect(labels(rankDestinations("bal", ITEMS))).toEqual(["Trial Balance"]);
    expect(labels(rankDestinations("book", ITEMS))).toEqual(["Day Book"]);
  });

  it("matches the initials of the label", () => {
    expect(labels(rankDestinations("tb", ITEMS))).toEqual(["Trial Balance"]);
    expect(labels(rankDestinations("fy", ITEMS))).toEqual(["Financial years"]);
    expect(labels(rankDestinations("db", ITEMS))).toEqual(["Day Book"]);
  });

  it("matches keywords", () => {
    expect(labels(rankDestinations("people", ITEMS))).toEqual(["Members"]);
    expect(labels(rankDestinations("f5", ITEMS))).toEqual(["New voucher: Payment"]);
    expect(labels(rankDestinations("ven", ITEMS))).toEqual(["Vouchers", "New voucher: Payment"]);
  });

  it("ranks a label hit above a keyword hit of the same kind", () => {
    const items: Item[] = [{ label: "Payments", keywords: ["vouchers"] }, { label: "Vouchers" }];
    expect(labels(rankDestinations("vou", items))).toEqual(["Vouchers", "Payments"]);
  });

  it("requires every word of the query to match somewhere", () => {
    expect(labels(rankDestinations("new pay", ITEMS))).toEqual(["New voucher: Payment"]);
    expect(labels(rankDestinations("new roles", ITEMS))).toEqual([]);
    // One word in the label, one in a keyword.
    expect(labels(rankDestinations("voucher vendor", ITEMS))).toEqual(["Vouchers", "New voucher: Payment"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(rankDestinations("zzz", ITEMS)).toEqual([]);
  });

  it("keeps the original order between equally good matches", () => {
    const items: Item[] = [{ label: "Alpha two" }, { label: "Alpha one" }, { label: "Alpha three" }];
    expect(labels(rankDestinations("alp", items))).toEqual(["Alpha two", "Alpha one", "Alpha three"]);
  });

  it("treats regular-expression characters as plain text", () => {
    expect(() => rankDestinations("(", ITEMS)).not.toThrow();
    expect(rankDestinations("[a-z]+", ITEMS)).toEqual([]);
    expect(labels(rankDestinations(".*", [{ label: "Dots .* here" }]))).toEqual(["Dots .* here"]);
  });

  it("keeps extra properties of the items it returns", () => {
    const items = [{ label: "Vouchers", href: "/v", id: "a" }];
    expect(rankDestinations("vou", items)[0]).toBe(items[0]);
  });
});
