import { describe, expect, it } from "vitest";
import { CSV_BOM, csvAmount, encodeCsvCell, guardFormula, toCsv } from "./csv";

describe("guardFormula (formula-injection guard)", () => {
  it.each([
    ['=HYPERLINK("http://x","y")', `'=HYPERLINK("http://x","y")`],
    ["=1+1", "'=1+1"],
    ["+1", "'+1"],
    ["-2", "'-2"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tcmd", "'\tcmd"],
    ["\rcmd", "'\rcmd"],
    ["-", "'-"],
    ["=", "'="],
  ])("prefixes a single quote to %j", (input, expected) => {
    expect(guardFormula(input)).toBe(expected);
  });

  it.each([
    "Shop rent for April",
    "",
    "Rent = 25000",
    "a=b",
    "Mehta & Sons",
    "1+1",
    "x-y",
    "name@example.com",
    " =space first",
    "'already quoted",
    "₹ 500",
  ])("leaves %j unchanged", (input) => {
    expect(guardFormula(input)).toBe(input);
  });

  it("does not double-guard in a way that hides the original text", () => {
    // The guard is applied once per cell; the original text stays readable after the quote.
    expect(guardFormula("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
  });
});

describe("csvAmount", () => {
  it.each(["0.00", "1234.50", "-20.00", "9999999999999999.99", "5", "0"])("accepts the plain decimal %j", (text) => {
    const cell = csvAmount(text);
    expect(typeof cell).toBe("object");
    expect(encodeCsvCell(cell)).toBe(text);
  });

  it("writes a negative amount as a plain number, not as a guarded text cell", () => {
    expect(encodeCsvCell(csvAmount("-31200.00"))).toBe("-31200.00");
  });

  it.each(["=1+1", "+5", "1,234.50", "1e3", " 5", "5 ", "-0x1", "", "abc", "01.00", ".5", "5.", "--5"])(
    "treats %j as text (guarded), never as an amount",
    (text) => {
      const cell = csvAmount(text);
      expect(typeof cell).toBe("string");
      expect(encodeCsvCell(cell)).toBe(encodeCsvCell(text));
    },
  );

  it("cannot be forged by a plain object from outside", () => {
    // A look-alike object is not an amount: it is not a string either, so TypeScript rejects it; at runtime it is
    // written through the text path only if it is a string. Only csvAmount() issues the brand.
    const forged = { text: "=1+1" } as unknown as string;
    expect(() => encodeCsvCell(forged)).toThrow();
  });
});

describe("encodeCsvCell (RFC 4180 quoting)", () => {
  it("writes null and undefined as an empty field", () => {
    expect(encodeCsvCell(null)).toBe("");
    expect(encodeCsvCell(undefined)).toBe("");
    expect(encodeCsvCell("")).toBe("");
  });

  it("leaves a simple value unquoted", () => {
    expect(encodeCsvCell("Cash")).toBe("Cash");
    expect(encodeCsvCell("Mehta & Sons")).toBe("Mehta & Sons");
  });

  it("quotes a field with a comma", () => {
    expect(encodeCsvCell("Sales, cash")).toBe('"Sales, cash"');
  });

  it("doubles embedded double quotes and wraps the field", () => {
    expect(encodeCsvCell('The "big" order')).toBe('"The ""big"" order"');
  });

  it("quotes a field with an LF, a CR or a CRLF and keeps it as written", () => {
    expect(encodeCsvCell("line one\nline two")).toBe('"line one\nline two"');
    expect(encodeCsvCell("line one\rline two")).toBe('"line one\rline two"');
    expect(encodeCsvCell("line one\r\nline two")).toBe('"line one\r\nline two"');
  });

  it("guards first, then quotes: a hostile formula stays text and stays one cell", () => {
    expect(encodeCsvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });

  it("guards a plain formula and does not quote it when no special character follows", () => {
    expect(encodeCsvCell("+1")).toBe("'+1");
    expect(encodeCsvCell("-2")).toBe("'-2");
    expect(encodeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(encodeCsvCell("=1+1")).toBe("'=1+1");
  });

  it("guards a formula that starts with a tab or a carriage return and quotes the carriage return", () => {
    expect(encodeCsvCell("\t=1+1")).toBe("'\t=1+1");
    expect(encodeCsvCell("\r=1+1")).toBe(`"'\r=1+1"`);
  });

  it("handles a formula that also has commas, quotes and a newline", () => {
    expect(encodeCsvCell('=A1,"x"\n=B2')).toBe(`"'=A1,""x""\n=B2"`);
  });

  it("keeps non-ASCII text as it is", () => {
    expect(encodeCsvCell("शर्मा ट्रेडर्स")).toBe("शर्मा ट्रेडर्स");
    expect(encodeCsvCell("Café, Bar")).toBe('"Café, Bar"');
  });
});

describe("toCsv", () => {
  it("starts with the UTF-8 byte-order mark", () => {
    expect(toCsv([["a"]]).startsWith(CSV_BOM)).toBe(true);
    expect(CSV_BOM).toBe("﻿");
  });

  it("ends every row with CRLF, including the last", () => {
    expect(toCsv([["a", "b"], ["c"]])).toBe(`${CSV_BOM}a,b\r\nc\r\n`);
  });

  it("is just the BOM for no rows", () => {
    expect(toCsv([])).toBe(CSV_BOM);
  });

  it("writes a row of empty cells as commas", () => {
    expect(toCsv([[null, undefined, ""]])).toBe(`${CSV_BOM},,\r\n`);
  });

  it("mixes text and amount cells, as a report row does", () => {
    const csv = toCsv([
      ["Date", "Narration", "Debit", "Credit"],
      ["2026-04-12", '=HYPERLINK("http://x","y")', csvAmount("3120.00"), null],
      ["2026-04-16", "Reversal of 6: Amount keyed as 31,200 instead of 3,120", null, csvAmount("-0.01")],
    ]);
    expect(csv).toBe(
      `${CSV_BOM}Date,Narration,Debit,Credit\r\n` +
        `2026-04-12,"'=HYPERLINK(""http://x"",""y"")",3120.00,\r\n` +
        `2026-04-16,"Reversal of 6: Amount keyed as 31,200 instead of 3,120",,-0.01\r\n`,
    );
  });

  it("never lets a cell's content add a row or a column", () => {
    const csv = toCsv([["a", "b,c", 'd"e', "f\ng"]]);
    // Re-parse with a minimal RFC 4180 reader: exactly one record of four fields.
    const body = csv.slice(CSV_BOM.length);
    const fields: string[] = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i]!;
      if (quoted) {
        if (ch === '"' && body[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") {
        fields.push(field);
        field = "";
      } else if (ch === "\r" && body[i + 1] === "\n") {
        fields.push(field);
        field = "";
        i++;
        break;
      } else field += ch;
    }
    expect(fields).toEqual(["a", "b,c", 'd"e', "f\ng"]);
  });
});
