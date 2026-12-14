import { describe, expect, it } from "vitest";
import { encodeCsvCell, toCsv } from "@/lib/csv";
import type { AgeBucket, AgeingParty, AgeingReport } from "@/modules/invoices";
import { AGEING_WORDS, ageingCsv, buildAgeingView, readAgeingKind } from "./ageing-view";

const zero = (): Record<AgeBucket, string> => ({
  not_due: "0.00",
  d1_30: "0.00",
  d31_60: "0.00",
  d61_90: "0.00",
  over_90: "0.00",
});

const party = (patch: Partial<AgeingParty> & Pick<AgeingParty, "partyId" | "name">): AgeingParty => ({
  balance: "0.00",
  outstanding: "0.00",
  earlier: "0.00",
  invoices: [],
  buckets: zero(),
  ...patch,
});

const invoice = {
  id: "i1",
  number: "1",
  date: "2026-10-01",
  dueDate: "2026-10-31",
  total: "1000.00",
  paid: "0.00",
  outstanding: "1000.00",
  status: "unpaid" as const,
  bucket: "d1_30" as const,
  daysPastDue: 12,
};

const report = (): AgeingReport => ({
  kind: "sales",
  asOf: "2026-11-12",
  parties: [
    party({
      partyId: "p1",
      name: "Mehta & Sons",
      balance: "123456.50",
      outstanding: "100000.00",
      earlier: "23456.50",
      invoices: [invoice],
      buckets: { ...zero(), d1_30: "40000.00", over_90: "60000.00" },
    }),
    party({ partyId: "p2", name: "=Evil Co", balance: "-500.00", earlier: "-500.00" }),
  ],
  totals: {
    balance: "122956.50",
    outstanding: "100000.00",
    earlier: "22956.50",
    buckets: { ...zero(), d1_30: "40000.00", over_90: "60000.00" },
  },
  rule: "rule",
});

describe("readAgeingKind", () => {
  it("defaults to receivables and accepts payables only by that word", () => {
    expect(readAgeingKind(undefined)).toBe("receivables");
    expect(readAgeingKind("payables")).toBe("payables");
    expect(readAgeingKind(["payables", "receivables"])).toBe("payables");
    expect(readAgeingKind("purchase")).toBe("receivables");
    expect(AGEING_WORDS.purchase.param).toBe("payables");
  });
});

describe("buildAgeingView", () => {
  it("shows party rows with Indian grouping and every bucket, and a separate earlier-balance list", () => {
    const view = buildAgeingView(report());
    expect(view.rows).toHaveLength(1);
    const row = view.rows[0]!;
    expect(row.name).toBe("Mehta & Sons");
    expect(row.outstanding).toBe("1,00,000.00");
    expect(row.buckets.map((c) => [c.label, c.amount, c.zero])).toEqual([
      ["Not yet due", "0.00", true],
      ["1-30 days", "40,000.00", false],
      ["31-60 days", "0.00", true],
      ["61-90 days", "0.00", true],
      ["Over 90 days", "60,000.00", false],
    ]);
    expect(view.earlierRows).toEqual([
      { partyId: "p1", name: "Mehta & Sons", amount: "23,456.50", credit: false },
      { partyId: "p2", name: "=Evil Co", amount: "-500.00", credit: true },
    ]);
    expect(view.totals.balance).toBe("1,22,956.50");
    expect(view.totals.earlier).toBe("22,956.50");
    expect(view.totals.earlierLabel).toBe("Earlier balance and other entries");
    expect(view.empty).toBe(false);
  });

  it("is empty when nothing is outstanding and nothing is earlier", () => {
    const none: AgeingReport = {
      kind: "purchase",
      asOf: "2026-11-12",
      parties: [],
      totals: { balance: "0.00", outstanding: "0.00", earlier: "0.00", buckets: zero() },
      rule: "rule",
    };
    expect(buildAgeingView(none).empty).toBe(true);
  });
});

describe("ageingCsv", () => {
  it("writes amounts as plain decimals and guards a party name that would run as a formula", () => {
    const rows = ageingCsv(report());
    expect(rows[0]).toEqual([
      "Customer",
      "Outstanding on invoices",
      "Not yet due",
      "1-30 days",
      "31-60 days",
      "61-90 days",
      "Over 90 days",
      "Earlier balance and other entries",
      "Total receivable",
    ]);
    const csv = toCsv(rows);
    expect(csv).toContain("Mehta & Sons,100000.00,0.00,40000.00,0.00,0.00,60000.00,23456.50,123456.50");
    expect(csv).toContain(`'=Evil Co,0.00,0.00,0.00,0.00,0.00,0.00,-500.00,-500.00`);
    expect(csv).toContain("Total,100000.00,0.00,40000.00,0.00,0.00,60000.00,22956.50,122956.50");
    expect(encodeCsvCell(rows[2]![0])).toBe("'=Evil Co");
  });
});
