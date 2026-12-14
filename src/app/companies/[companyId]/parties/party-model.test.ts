import { describe, expect, it } from "vitest";
import { AMOUNT_MESSAGES, amountProblem, isFinancialYearProblem, matchesQuery, partyInitials } from "./party-model";

describe("amountProblem", () => {
  it("accepts positive amounts with at most two decimals", () => {
    for (const ok of ["1", "1500", "1500.5", "1500.50", "0.01", " 25 ", "9999999999999999.99"]) {
      expect(amountProblem(ok), ok).toBeNull();
    }
  });

  it("has a fixed message for each kind of mistake", () => {
    expect(amountProblem("")).toBe(AMOUNT_MESSAGES.empty);
    expect(amountProblem("   ")).toBe(AMOUNT_MESSAGES.empty);
    expect(amountProblem("abc")).toBe(AMOUNT_MESSAGES.format);
    expect(amountProblem("1,500")).toBe(AMOUNT_MESSAGES.format);
    expect(amountProblem("1e3")).toBe(AMOUNT_MESSAGES.format);
    expect(amountProblem(".5")).toBe(AMOUNT_MESSAGES.format);
    expect(amountProblem("12.345")).toBe(AMOUNT_MESSAGES.decimals);
    expect(amountProblem("12.500")).toBe(AMOUNT_MESSAGES.decimals);
    expect(amountProblem("0")).toBe(AMOUNT_MESSAGES.positive);
    expect(amountProblem("0.00")).toBe(AMOUNT_MESSAGES.positive);
    expect(amountProblem("-5")).toBe(AMOUNT_MESSAGES.positive);
    expect(amountProblem("-0")).toBe(AMOUNT_MESSAGES.positive);
    expect(amountProblem("10000000000000000")).toBe(AMOUNT_MESSAGES.range);
  });

  it("never echoes what was typed", () => {
    for (const typed of ["secret-1234", "9876.543", "-77"]) {
      expect(amountProblem(typed) ?? "").not.toContain(typed);
    }
  });
});

describe("isFinancialYearProblem", () => {
  it("recognises the two financial-year refusals", () => {
    expect(isFinancialYearProblem("kg_no_financial_year")).toBe(true);
    expect(isFinancialYearProblem("kg_fy_locked")).toBe(true);
    expect(isFinancialYearProblem("kg_forbidden")).toBe(false);
    expect(isFinancialYearProblem(null)).toBe(false);
    expect(isFinancialYearProblem(undefined)).toBe(false);
  });
});

describe("partyInitials", () => {
  it("takes the first letter of the first two words and skips symbols", () => {
    expect(partyInitials("Mehta & Sons")).toBe("MS");
    expect(partyInitials("rathi wholesale traders")).toBe("RW");
    expect(partyInitials("Cash")).toBe("C");
    expect(partyInitials("  ")).toBe("?");
    expect(partyInitials("& -")).toBe("?");
  });
});

describe("matchesQuery", () => {
  const row = { name: "Mehta & Sons", code: "C-001" };
  it("matches the name or the code, ignoring case and surrounding spaces", () => {
    expect(matchesQuery(row, "")).toBe(true);
    expect(matchesQuery(row, "  MEHTA ")).toBe(true);
    expect(matchesQuery(row, "c-00")).toBe(true);
    expect(matchesQuery(row, "rathi")).toBe(false);
    expect(matchesQuery({ name: "Rathi", code: null }, "c-001")).toBe(false);
  });
});
