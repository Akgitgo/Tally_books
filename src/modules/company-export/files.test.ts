import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/csv";
import { buildExportFiles, memberRows, partyRows, personName, voucherLineRows, voucherRows } from "./files";
import { sampleData } from "./sample.fixture";

const csvOf = (rows: Parameters<typeof toCsv>[0]): string => toCsv(rows);

describe("personName", () => {
  it("is empty for no person, a fixed phrase for a person without a name, and tidies a real name", () => {
    expect(personName(null)).toBe("");
    expect(personName("")).toBe("(no name recorded)");
    expect(personName("   \t ")).toBe("(no name recorded)");
    expect(personName("  Vera \n  Owner  ")).toBe("Vera Owner");
    expect(personName("अर्जुन शर्मा")).toBe("अर्जुन शर्मा");
  });

  it("never lets an e-mail address through, even when someone typed one as their name", () => {
    for (const name of ["alice@example.test", "Alice <alice@example.test>", "a.b+c@sub.example.co.in"]) {
      expect(personName(name)).toBe("(name hidden: it looks like an e-mail address)");
    }
  });

  it("cuts an absurdly long name at 120 characters", () => {
    expect(Array.from(personName("x".repeat(500))).length).toBe(120);
  });
});

describe("the files", () => {
  const files = buildExportFiles(sampleData());
  const byName = (name: string) => files.find((f) => f.name === name)!;

  it("lists every file the brief asks for, once, in a fixed order, with a description and a header row", () => {
    expect(files.map((f) => f.name)).toEqual([
      "company.csv",
      "financial_years.csv",
      "ledger_groups.csv",
      "ledgers.csv",
      "parties.csv",
      "opening_balances.csv",
      "vouchers.csv",
      "voucher_lines.csv",
      "invoices.csv",
      "invoice_lines.csv",
      "items.csv",
      "stock_movements.csv",
      "stock_adjustment_lines.csv",
      "trial_balance_2026-27.csv",
      "audit_log.csv",
      "members.csv",
    ]);
    expect(new Set(files.map((f) => f.name)).size).toBe(files.length);
    for (const file of files) {
      expect(file.description.length, file.name).toBeGreaterThan(20);
      expect(file.rows.length, file.name).toBeGreaterThanOrEqual(1); // the header
      expect(
        file.rows[0]!.every((cell) => typeof cell === "string" && cell !== ""),
        file.name,
      ).toBe(true);
    }
  });

  it("writes one row per record and the header's width on every row", () => {
    for (const file of files) {
      const width = file.rows[0]!.length;
      file.rows.forEach((row, i) => expect(row.length, `${file.name} row ${i}`).toBe(width));
    }
    expect(byName("vouchers.csv").rows).toHaveLength(1 + 2);
    expect(byName("voucher_lines.csv").rows).toHaveLength(1 + 2);
    expect(byName("ledgers.csv").rows).toHaveLength(1 + 2);
    expect(byName("financial_years.csv").rows).toHaveLength(1 + 2);
  });

  it("marks drafts by their status and keeps their lines", () => {
    const vouchers = csvOf(voucherRows(sampleData()));
    expect(vouchers).toContain(",payment,,2026-06-15,2026-27,draft,"); // no number yet, status draft
    expect(csvOf(voucherLineRows(sampleData()))).toContain(",draft,1,");
  });

  it("puts the parties in their own file: ledgers marked as a customer or a supplier", () => {
    const rows = partyRows(sampleData());
    expect(rows).toHaveLength(2);
    expect(rows[1]![2]).toBe("customer");
  });

  it("writes amounts as plain numbers exactly as given (negative and two decimals) and quantities with three", () => {
    const text = csvOf(buildExportFiles(sampleData()).find((f) => f.name === "invoices.csv")!.rows);
    expect(text).toContain(",1000.40,-0.40,1000.00\r\n"); // a negative round-off is NOT quote-guarded
    expect(csvOf(byName("invoice_lines.csv").rows)).toContain(",10.000,100.04,1000.40,");
    expect(csvOf(byName("items.csv").rows)).toContain(",20.000,2200.00,");
    expect(csvOf(byName("voucher_lines.csv").rows)).toContain(",0.00,123456.50,normal,");
  });

  it("guards every typed text cell against spreadsheet formulas, and only those", () => {
    const vouchers = csvOf(byName("vouchers.csv").rows);
    expect(vouchers).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`); // quoted (comma, quotes) and apostrophe-prefixed
    expect(csvOf(byName("ledgers.csv").rows)).toContain("'@SUM(A1:A9) Traders");
    expect(csvOf(byName("voucher_lines.csv").rows)).toContain("'-5 starting float");
    expect(csvOf(byName("invoices.csv").rows)).toContain("'+91 98765 43210");
    expect(csvOf(byName("company.csv").rows)).toContain("'=1+1 Private Limited");
    // a real amount keeps its minus sign
    expect(csvOf(byName("invoices.csv").rows)).not.toContain("'-0.40");
  });

  it("quotes commas, quotes and line breaks and keeps non-Latin text", () => {
    expect(csvOf(byName("ledgers.csv").rows)).toContain('"line one\nline two, with a ""quote"""');
    expect(csvOf(byName("company.csv").rows)).toContain('"Sharma Traders, “North”"');
    expect(csvOf(byName("invoice_lines.csv").rows)).toContain("Steel rod स्टील");
  });

  it("writes the company profile and every policy with its plain label and the retention sentence", () => {
    const text = csvOf(byName("company.csv").rows);
    expect(text).toContain("Policy,Year-end treatment,balance_forward,Balance forward");
    expect(text).toContain(
      'Policy,Stock valuation,fifo,"First in, first out (FIFO). Not verified by a Chartered Accountant',
    );
    expect(text).toContain("Not verified by a Chartered Accountant"); // the non-default option says so
    expect(text).toContain("Policy,Retention period (years),10,");
    expect(text).toContain("at least 7 years from the date the audit report is issued");
  });

  it("gives the retention dates of every year as recorded, and blank where none was recorded", () => {
    const text = csvOf(byName("financial_years.csv").rows);
    expect(text).toContain(
      "2025-26,2025-04-01,2026-03-31,locked,Year closed,2026-04-10T11:00:00+05:30,Vera Owner,2026-06-30,2036-06-30",
    );
    expect(text).toMatch(/2026-27,2026-04-01,2027-03-31,open,,,,,\r\n/);
  });

  it("never writes an e-mail address or a user id: members are a name, a role and a state", () => {
    const rows = memberRows(sampleData());
    expect(rows[0]).toEqual(["Name", "Role", "Status", "Added on (IST)"]);
    expect(rows.slice(1).map((r) => r[0])).toEqual([
      "Vera Owner",
      "(name hidden: it looks like an e-mail address)",
      "(no name recorded)",
    ]);
    const everything = files.map((f) => csvOf(f.rows)).join("\n");
    expect(everything).not.toMatch(/alice@example\.test/);
    expect(everything).not.toMatch(/owner@example\.test/);
    // the only UUID-shaped values are record ids (the fixture's), never a user id
    expect(csvOf(rows)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("names a repeated year label once each, and gives a year with no usable label a name", () => {
    const data = sampleData();
    const report = data.trialBalances[0]!.report;
    const many = buildExportFiles({
      ...data,
      trialBalances: [
        { yearLabel: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", report },
        { yearLabel: "2026/27", startDate: "2027-04-01", endDate: "2028-03-31", report },
        { yearLabel: "साल", startDate: "2028-04-01", endDate: "2029-03-31", report },
      ],
    })
      .map((f) => f.name)
      .filter((n) => n.startsWith("trial_balance_"));
    expect(many).toEqual(["trial_balance_2026-27.csv", "trial_balance_2026-27_2.csv", "trial_balance_year.csv"]);
  });

  it("has a trial balance per financial year that says posted vouchers only", () => {
    const tb = byName("trial_balance_2026-27.csv");
    expect(tb.description).toMatch(/Posted vouchers only/);
    expect(tb.rows[1]).toEqual(expect.arrayContaining(["Assets", "Cash"]));
  });
});
