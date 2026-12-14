/**
 * CA-12 (owner-confirmed register of 2026-12-01): only the final invoice total is rounded, to the whole rupee; below
 * 50 paise down, 50 paise or more up. These cases are the register's rule written as examples, checked against an
 * independent big.js oracle, plus the property that the books still balance (total = subtotal + roundOff).
 */
import Big from "big.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Money, MoneyError, roundInvoiceTotal } from "./index";

Big.strict = true;
const M = (s: string) => Money.parse(s);

describe("roundInvoiceTotal: the CA-12 rule as worked examples", () => {
  it.each([
    ["1234.00", "1234.00", "0.00"],
    ["1234.01", "1234.00", "-0.01"],
    ["1234.49", "1234.00", "-0.49"], // below .50 goes down
    ["1234.50", "1235.00", "0.50"], // exactly .50 goes up (owner's answer)
    ["1234.51", "1235.00", "0.49"], // above .50 goes up
    ["1234.99", "1235.00", "0.01"],
    ["0.49", "0.00", "-0.49"],
    ["0.50", "1.00", "0.50"],
    ["0.00", "0.00", "0.00"],
    ["99999.50", "100000.00", "0.50"],
    ["9999999999999998.49", "9999999999999998.00", "-0.49"],
  ])("%s rounds to %s with round-off %s", (subtotal, total, roundOff) => {
    const r = roundInvoiceTotal(M(subtotal));
    expect(r.subtotal.toString()).toBe(subtotal);
    expect(r.total.toString()).toBe(total);
    expect(r.roundOff.toString()).toBe(roundOff);
    expect(r.subtotal.add(r.roundOff).eq(r.total)).toBe(true); // the books balance
  });

  it("refuses a negative amount: only a non-negative final invoice total is rounded", () => {
    for (const bad of ["-0.01", "-100.50"]) {
      expect(() => roundInvoiceTotal(M(bad))).toThrowError(MoneyError);
      expect(() => M(bad).roundedToWholeRupee()).toThrowError(
        expect.objectContaining({ code: "ROUNDING_NOT_ALLOWED" }),
      );
    }
  });

  it("never saturates: rounding up beyond the supported range throws", () => {
    expect(() => M("9999999999999999.50").roundedToWholeRupee()).toThrowError(
      expect.objectContaining({ code: "OUT_OF_RANGE" }),
    );
    expect(M("9999999999999999.49").roundedToWholeRupee().toString()).toBe("9999999999999999.00");
  });
});

describe("roundInvoiceTotal: properties against an independent oracle", () => {
  const SEED = Number(process.env.FC_SEED ?? Math.floor(Math.random() * 2 ** 31));
  const cfg = { numRuns: Number(process.env.FC_RUNS ?? 1000), seed: SEED };
  const unitsArb = fc.bigInt({ min: 0n, max: 99_999_999_999_999_999n }); // keeps +0.50 inside the range
  const canon = (u: bigint) => new Big(u.toString()).div("100").toFixed(2);

  it("matches round-half-up to the rupee, is whole, is within (-0.50, +0.50], and balances", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        const subtotal = M(canon(u));
        const r = roundInvoiceTotal(subtotal);
        const oracle = new Big(canon(u)).round(0, Big.roundHalfUp).toFixed(2); // Big: 0.5 rounds up
        expect(r.total.toString()).toBe(oracle);
        expect(r.total.toString().endsWith(".00")).toBe(true);
        expect(r.roundOff.cmp(M("0.50"))).toBeLessThanOrEqual(0);
        expect(r.roundOff.cmp(M("-0.50"))).toBeGreaterThan(0);
        expect(r.subtotal.add(r.roundOff).eq(r.total)).toBe(true);
        expect(roundInvoiceTotal(r.total).roundOff.isZero()).toBe(true); // whole rupees are left alone
      }),
      cfg,
    );
  });
});
