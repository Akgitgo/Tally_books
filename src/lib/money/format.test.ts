import { describe, expect, it } from "vitest";
import { Money, formatInr } from "./index";

const f = (text: string, symbol = false) => formatInr(Money.parse(text), { symbol });

describe("formatInr (display only; exact; en-IN lakh/crore grouping) - D-027 M9", () => {
  it.each([
    ["0", "0.00"],
    ["0.1", "0.10"],
    ["100", "100.00"],
    ["999.99", "999.99"],
    ["1000", "1,000.00"],
    ["100000", "1,00,000.00"],
    ["1234567.89", "12,34,567.89"],
    ["12345678.9", "1,23,45,678.90"],
    ["-1234.5", "-1,234.50"],
    ["-0.01", "-0.01"],
  ])("%s -> %s", (input, expected) => {
    expect(f(input)).toBe(expected);
  });

  it("is exact at the extremes (a JS number would corrupt these)", () => {
    expect(f("9999999999999999.99")).toBe("9,99,99,99,99,99,99,999.99");
    expect(f("-9999999999999999.99")).toBe("-9,99,99,99,99,99,99,999.99");
    expect(f("1234567890123456.01")).toBe("1,23,45,67,89,01,23,456.01");
  });

  it("never rounds or drops digits: every stored paisa is shown", () => {
    for (const text of ["0.01", "1.01", "123456789.99", "9999999999999999.98"]) {
      const shown = f(text).replace(/,/g, "");
      expect(shown).toBe(Money.parse(text).toString());
    }
  });

  it("optionally prefixes the rupee sign", () => {
    expect(f("1234567.89", true)).toBe("₹12,34,567.89");
    expect(f("0", true)).toBe("₹0.00");
    expect(f("-1234.5", true)).toBe("-₹1,234.50");
  });
});
