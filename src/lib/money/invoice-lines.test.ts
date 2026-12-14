/**
 * Exact invoice line math (AC-2, AC-3): worked examples, edge cases, and properties against an independent big.js oracle.
 * The totals preview also agrees with the shared CA-12 table that the database tests use (tests/support/rounding-cases.ts).
 */
import Big from "big.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ROUNDING_CASES } from "../../../tests/support/rounding-cases";
import { checkLine, lineAmount, Money, previewTotals, roundInvoiceTotal } from "./index";

Big.strict = true;
const text = (m: Money | null) => (m === null ? null : m.toString());

describe("lineAmount: quantity x rate, exact or nothing", () => {
  it.each([
    ["1", "100.00", "100.00"],
    ["3", "33.33", "99.99"],
    ["2.500", "10.00", "25.00"],
    ["0.001", "1000.00", "1.00"],
    ["1.5", "3.34", "5.01"],
    ["0.125", "8.00", "1.00"],
    ["1000000", "0.01", "10000.00"],
    ["0.5", "34.00", "17.00"],
    ["12", "0.5", "6.00"],
    ["007", "5", "35.00"], // the database grammar allows leading zeros
  ])("%s x %s = %s", (quantity, rate, expected) => {
    expect(text(lineAmount(quantity, rate))).toBe(expected);
    expect(new Big(quantity).times(new Big(rate)).toFixed(2)).toBe(expected); // the oracle agrees
  });

  it("REFUSES an amount with more than two decimals instead of rounding it (D-027)", () => {
    const inexact: [string, string][] = [
      ["0.5", "33.33"], // 16.665: the spec's example
      ["0.333", "3.00"], // 0.999
      ["1.5", "3.33"], // 4.995
      ["0.001", "1.00"], // 0.001
      ["2.5", "0.01"], // 0.025
      ["0.125", "1.00"], // 0.125
      ["0.003", "3.33"], // 0.00999
    ];
    for (const [quantity, rate] of inexact) {
      expect(lineAmount(quantity, rate), `${quantity} x ${rate}`).toBeNull();
      expect(checkLine(quantity, rate)).toEqual({ ok: false, problem: "inexact" });
    }
  });

  it("says why there is no amount: empty, unreadable, zero, or out of range", () => {
    expect(checkLine("", "5")).toEqual({ ok: false, problem: "incomplete" });
    expect(checkLine("5", " ")).toEqual({ ok: false, problem: "incomplete" });
    for (const quantity of ["0", "0.000", "-1", "1.0001", "abc", "1e3", ".5", "5.", "1,000", "1234567890123", "+1"]) {
      expect(checkLine(quantity, "1"), quantity).toEqual({ ok: false, problem: "invalid_quantity" });
    }
    for (const rate of ["-1", "1.005", "abc", "1e2", ".5", "5.", "12345678901234567", "1,5"]) {
      expect(checkLine("1", rate), rate).toEqual({ ok: false, problem: "invalid_rate" });
    }
    expect(checkLine("5", "0")).toEqual({ ok: false, problem: "zero" }); // a zero rate is a valid rate, not a valid line
    expect(checkLine("5", "0.00")).toEqual({ ok: false, problem: "zero" });
    expect(checkLine("999999999999", "9999999999999999.99")).toEqual({ ok: false, problem: "out_of_range" });
    expect(lineAmount("999999999999", "9999999999999999.99")).toBeNull();
    expect(text(lineAmount("1", "9999999999999999.99"))).toBe("9999999999999999.99"); // the largest amount
  });

  it("trims spaces around the text and never reads a JavaScript number", () => {
    expect(text(lineAmount(" 2 ", " 10.50 "))).toBe("21.00");
  });
});

describe("lineAmount: properties against an independent oracle (big.js)", () => {
  const SEED = Number(process.env.FC_SEED ?? Math.floor(Math.random() * 2 ** 31));
  const cfg = { numRuns: Number(process.env.FC_RUNS ?? 1500), seed: SEED };
  // thousandths and hundredths as exact integers, formatted back to canonical decimal text
  const milliArb = fc.bigInt({ min: 1n, max: 999_999_999_999_999n });
  const hundredthsArb = fc.bigInt({ min: 0n, max: 99_999_999_999_999_999n });
  const decimal = (u: bigint, places: number) => new Big(u.toString()).div(new Big("10").pow(places)).toFixed(places);

  it("is exact exactly when the product has at most two decimals, and then equals the oracle", () => {
    fc.assert(
      fc.property(milliArb, hundredthsArb, (m, h) => {
        const quantity = decimal(m, 3);
        const rate = decimal(h, 2);
        const oracle = new Big(quantity).times(new Big(rate));
        const result = checkLine(quantity, rate);
        if (!oracle.round(2, Big.roundDown).eq(oracle)) {
          expect(result).toEqual({ ok: false, problem: "inexact" });
        } else if (oracle.eq("0")) {
          expect(result).toEqual({ ok: false, problem: "zero" });
        } else if (oracle.gt("9999999999999999.99")) {
          expect(result).toEqual({ ok: false, problem: "out_of_range" });
        } else {
          expect(result.ok).toBe(true);
          if (result.ok) expect(result.amount.toString()).toBe(oracle.toFixed(2));
        }
      }),
      cfg,
    );
  });

  it("whole quantities are always exact (a whole number times a two-decimal rate has two decimals at most)", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: 999_999n }), hundredthsArb, (w, h) => {
        const rate = decimal(h, 2);
        const oracle = new Big(w.toString()).times(new Big(rate));
        const result = checkLine(w.toString(), rate);
        if (oracle.eq("0")) {
          expect(result).toEqual({ ok: false, problem: "zero" });
        } else if (oracle.gt("9999999999999999.99")) {
          expect(result).toEqual({ ok: false, problem: "out_of_range" });
        } else {
          expect(result.ok).toBe(true);
          if (result.ok) expect(result.amount.toString()).toBe(oracle.toFixed(2));
        }
      }),
      cfg,
    );
  });
});

describe("previewTotals: live totals for the form", () => {
  it("the worked examples: 33.33 x 3 and 100.00 give subtotal 199.99, total 200.00, round-off +0.01", () => {
    const p = previewTotals([
      { quantity: "3", rate: "33.33" },
      { quantity: "1", rate: "100.00" },
    ]);
    expect(p.amounts.map(text)).toEqual(["99.99", "100.00"]);
    expect([p.subtotal.toString(), p.total.toString(), p.roundOff.toString(), p.blocker]).toEqual([
      "199.99",
      "200.00",
      "0.01",
      null,
    ]);
  });

  it("a line that is inexact counts as nothing and blocks saving; the other lines are still totalled", () => {
    const p = previewTotals([
      { quantity: "0.5", rate: "33.33" },
      { quantity: "2", rate: "10.00" },
    ]);
    expect(p.problems).toEqual(["inexact", null]);
    expect(p.amounts.map(text)).toEqual([null, "20.00"]);
    expect([p.subtotal.toString(), p.total.toString(), p.blocker]).toEqual(["20.00", "20.00", "line_problem"]);
  });

  it("no lines and a zero total are blockers; a total beyond the range is out_of_range, not an exception", () => {
    expect(previewTotals([]).blocker).toBe("no_lines");
    const zero = previewTotals([{ quantity: "3", rate: "0.10" }]); // 0.30 rounds to 0.00
    expect([zero.subtotal.toString(), zero.total.toString(), zero.roundOff.toString(), zero.blocker]).toEqual([
      "0.30",
      "0.00",
      "-0.30",
      "total_zero",
    ]);
    expect(
      previewTotals([
        { quantity: "1", rate: "9999999999999999.99" },
        { quantity: "1", rate: "1.00" },
      ]).blocker,
    ).toBe("out_of_range");
    expect(previewTotals([{ quantity: "1", rate: "9999999999999999.50" }]).blocker).toBe("out_of_range"); // rounds beyond
    expect(previewTotals([{ quantity: "1", rate: "9999999999999999.00" }]).blocker).toBeNull();
  });

  it("agrees with the shared CA-12 table that the database tests use, and with roundInvoiceTotal", () => {
    for (const [subtotal, total, roundOff] of ROUNDING_CASES) {
      const rounded = roundInvoiceTotal(Money.parse(subtotal));
      expect([rounded.total.toString(), rounded.roundOff.toString()], subtotal).toEqual([total, roundOff]);
      if (subtotal === "0.00") continue; // no line can have a zero amount
      const p = previewTotals([{ quantity: "1", rate: subtotal }]);
      expect([p.subtotal.toString(), p.total.toString(), p.roundOff.toString()], subtotal).toEqual([
        subtotal,
        total,
        roundOff,
      ]);
      expect(p.subtotal.add(p.roundOff).eq(p.total)).toBe(true); // the books balance
    }
  });
});
