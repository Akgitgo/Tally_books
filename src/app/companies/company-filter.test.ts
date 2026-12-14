import { describe, expect, it } from "vitest";
import { filterCompanies, initialOf, sortCompanies, type CompanyRow } from "./company-filter";

const row = (id: string, name: string, over: Partial<CompanyRow> = {}): CompanyRow => ({
  id,
  name,
  legalName: null,
  role: "Owner",
  requiresMfa: false,
  ...over,
});

const ROWS = [
  row("3", "patel hardware", { legalName: "Patel Hardware LLP", role: "Viewer" }),
  row("1", "Sharma Traders", { legalName: "Sharma Traders Private Limited", requiresMfa: true }),
  row("2", "Acme Exports", { role: "Accountant" }),
];

describe("sortCompanies", () => {
  it("orders by name ignoring case, and does not change the input", () => {
    const input = [...ROWS];
    expect(sortCompanies(input).map((c) => c.id)).toEqual(["2", "3", "1"]);
    expect(input).toEqual(ROWS);
  });

  it("breaks ties by id", () => {
    expect(sortCompanies([row("b", "Same"), row("a", "same")]).map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("filterCompanies", () => {
  it("returns everything for an empty or blank query", () => {
    expect(filterCompanies(ROWS, "")).toHaveLength(3);
    expect(filterCompanies(ROWS, "   ")).toHaveLength(3);
  });

  it("matches the name, the legal name and the role, case-insensitively", () => {
    expect(filterCompanies(ROWS, "SHARMA").map((c) => c.id)).toEqual(["1"]);
    expect(filterCompanies(ROWS, "llp").map((c) => c.id)).toEqual(["3"]);
    expect(filterCompanies(ROWS, "accountant").map((c) => c.id)).toEqual(["2"]);
  });

  it("requires every word to match, in any order", () => {
    expect(filterCompanies(ROWS, "traders sharma").map((c) => c.id)).toEqual(["1"]);
    expect(filterCompanies(ROWS, "sharma patel")).toEqual([]);
  });
});

describe("initialOf", () => {
  it("takes the first character, upper-cased", () => {
    expect(initialOf("  patel hardware")).toBe("P");
  });

  it("does not cut an emoji or a non-Latin letter in half", () => {
    expect(initialOf("😀 Cafe")).toBe("😀");
    expect(initialOf("खाता")).toBe("ख");
  });

  it("falls back for an empty name", () => {
    expect(initialOf("   ")).toBe("?");
  });
});
