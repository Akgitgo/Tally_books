/**
 * Property-based tests for Money (D-027 M12): fast-check generates thousands of random cases and a
 * SEPARATE implementation (big.js 7.0.1 in strict mode, used as a test-only oracle) must agree with
 * the BigInt implementation on every one, including values at and beyond the range limits.
 *
 * Reproducibility: the seed is logged once per run; re-run a failure with FC_SEED=<seed>.
 * Volume: FC_RUNS overrides the default of 1,000 runs per property.
 */
import Big from "big.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Money, MoneyError } from "./index";

Big.strict = true; // the oracle also refuses JS numbers and valueOf()

const SEED = Number(process.env.FC_SEED ?? Math.floor(Math.random() * 2 ** 31));
const NUM_RUNS = Number(process.env.FC_RUNS ?? 1000);
console.info(`[fast-check] Money property tests: seed=${SEED} runs=${NUM_RUNS}`);
const cfg = { numRuns: NUM_RUNS, seed: SEED };

const MAX = 999_999_999_999_999_999n; // paise
const LIMIT = new Big("9999999999999999.99");
const CANONICAL = /^-?(0|[1-9][0-9]{0,15})\.[0-9]{2}$/;
const GRAMMAR = /^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

/** Independent canonical formatter (oracle side): paise -> "rupees.paise" via big.js, no shared code. */
const canon = (units: bigint): string => new Big(units.toString()).div("100").toFixed(2);

/** Values across the whole range, biased toward zero crossings and the extremes. */
const unitsArb = fc.oneof(
  { weight: 5, arbitrary: fc.bigInt({ min: -MAX, max: MAX }) },
  { weight: 3, arbitrary: fc.bigInt({ min: -100_000n, max: 100_000n }) },
  { weight: 2, arbitrary: fc.constantFrom(0n, 1n, -1n, 99n, 100n, 101n, MAX, -MAX, MAX - 1n, 1n - MAX) },
);
/** Small enough that sums of three can never overflow (for associativity-style laws). */
const smallArb = fc.bigInt({ min: -(10n ** 17n), max: 10n ** 17n });

const money = (units: bigint) => Money.parse(canon(units));

/** Run `fn`; return its string result or the MoneyError code it threw. */
function settle(fn: () => Money): string {
  try {
    return fn().toString();
  } catch (error) {
    if (error instanceof MoneyError) return `ERR:${error.code}`;
    throw error;
  }
}
const inRange = (value: Big) => value.abs().lte(LIMIT);
const expectedOrOverflow = (value: Big) => (inRange(value) ? value.toFixed(2) : "ERR:OUT_OF_RANGE");

describe("serialisation round-trip (oracle formatter vs Money)", () => {
  it("parse(oracle string).toString() reproduces the oracle string exactly", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        expect(money(u).toString()).toBe(canon(u));
      }),
      cfg,
    );
  });

  it("every output is canonical: two decimals, no exponent, no plus sign, no separators, never -0.00", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, (a, b) => {
        for (const out of [money(a), money(a).neg(), money(a).abs(), settle(() => money(a).add(money(b)))].map(
          String,
        )) {
          if (out.startsWith("ERR:")) continue;
          expect(out).toMatch(CANONICAL);
          expect(out).not.toMatch(/[eE+,\s]/);
          expect(out).not.toBe("-0.00");
        }
      }),
      cfg,
    );
  });

  it("toJSON equals toString and survives JSON.stringify/parse", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        const x = money(u);
        expect(x.toJSON()).toBe(x.toString());
        const back = JSON.parse(JSON.stringify({ v: x })) as { v: string };
        expect(Money.parse(back.v).eq(x)).toBe(true);
      }),
      cfg,
    );
  });
});

describe("arithmetic agrees with the independent oracle, including overflow", () => {
  it("add", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, (a, b) => {
        const expected = expectedOrOverflow(new Big(canon(a)).plus(canon(b)));
        expect(settle(() => money(a).add(money(b)))).toBe(expected);
      }),
      cfg,
    );
  });

  it("sub", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, (a, b) => {
        const expected = expectedOrOverflow(new Big(canon(a)).minus(canon(b)));
        expect(settle(() => money(a).sub(money(b)))).toBe(expected);
      }),
      cfg,
    );
  });

  it("cmp, eq, lt, lte, gt, gte", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, (a, b) => {
        const expected = new Big(canon(a)).cmp(canon(b));
        const x = money(a);
        const y = money(b);
        expect(x.cmp(y)).toBe(expected);
        expect(x.eq(y)).toBe(expected === 0);
        expect(x.lt(y)).toBe(expected < 0);
        expect(x.lte(y)).toBe(expected <= 0);
        expect(x.gt(y)).toBe(expected > 0);
        expect(x.gte(y)).toBe(expected >= 0);
      }),
      cfg,
    );
  });

  it("sum of many values (only the final total is range-checked)", () => {
    fc.assert(
      fc.property(fc.array(unitsArb, { maxLength: 60 }), (list) => {
        const expected = expectedOrOverflow(list.reduce((acc, u) => acc.plus(canon(u)), new Big("0")));
        expect(settle(() => Money.sum(list.map(money)))).toBe(expected);
      }),
      cfg,
    );
  });

  it("neg and abs", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        expect(money(u).neg().toString()).toBe(
          new Big(canon(u))
            .times("-1")
            .toFixed(2)
            .replace(/^-0\.00$/, "0.00"),
        );
        expect(money(u).abs().toString()).toBe(new Big(canon(u)).abs().toFixed(2));
      }),
      cfg,
    );
  });
});

describe("algebraic laws", () => {
  it("add is commutative (including the overflow outcome)", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, (a, b) => {
        expect(settle(() => money(a).add(money(b)))).toBe(settle(() => money(b).add(money(a))));
      }),
      cfg,
    );
  });

  it("add is associative (domain where overflow is impossible)", () => {
    fc.assert(
      fc.property(smallArb, smallArb, smallArb, (a, b, c) => {
        const x = money(a);
        const y = money(b);
        const z = money(c);
        expect(
          x
            .add(y)
            .add(z)
            .eq(x.add(y.add(z))),
        ).toBe(true);
      }),
      cfg,
    );
  });

  it("zero is the identity and a + (-a) = 0", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        const x = money(u);
        expect(x.add(Money.ZERO).eq(x)).toBe(true);
        expect(x.sub(Money.ZERO).eq(x)).toBe(true);
        expect(x.add(x.neg()).toString()).toBe("0.00");
        expect(x.sub(x).toString()).toBe("0.00");
      }),
      cfg,
    );
  });

  it("a - b equals a + (-b) (including the overflow outcome)", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, (a, b) => {
        expect(settle(() => money(a).sub(money(b)))).toBe(settle(() => money(a).add(money(b).neg())));
      }),
      cfg,
    );
  });

  it("neg is an involution; abs is idempotent, non-negative and equals x or -x", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        const x = money(u);
        expect(x.neg().neg().eq(x)).toBe(true);
        expect(x.abs().abs().eq(x.abs())).toBe(true);
        expect(x.abs().isNegative()).toBe(false);
        expect(x.abs().eq(x) || x.abs().eq(x.neg())).toBe(true);
      }),
      cfg,
    );
  });

  it("comparison is a total order: antisymmetric and transitive; consistent with equality of strings", () => {
    fc.assert(
      fc.property(unitsArb, unitsArb, unitsArb, (a, b, c) => {
        const x = money(a);
        const y = money(b);
        const z = money(c);
        expect(x.cmp(y)).toBe(-y.cmp(x) || 0);
        if (x.lte(y) && y.lte(z)) expect(x.lte(z)).toBe(true);
        expect(x.eq(y)).toBe(x.toString() === y.toString());
      }),
      cfg,
    );
  });

  it("cmp agrees with the sign of the difference (no-overflow domain); sign/isZero/isPositive agree", () => {
    fc.assert(
      fc.property(smallArb, smallArb, (a, b) => {
        const x = money(a);
        const y = money(b);
        expect(x.cmp(y)).toBe(x.sub(y).sign());
        expect(x.isZero()).toBe(x.sign() === 0);
        expect(x.isPositive()).toBe(x.sign() === 1);
        expect(x.isNegative()).toBe(x.sign() === -1);
      }),
      cfg,
    );
  });

  it("sum is permutation-invariant and equals the left fold when no intermediate can overflow", () => {
    fc.assert(
      fc.property(fc.array(unitsArb, { maxLength: 40 }), (list) => {
        const forward = settle(() => Money.sum(list.map(money)));
        const backward = settle(() => Money.sum([...list].reverse().map(money)));
        const sorted = settle(() => Money.sum(list.map(money).sort(Money.compare)));
        expect(backward).toBe(forward);
        expect(sorted).toBe(forward);
      }),
      cfg,
    );
    fc.assert(
      fc.property(fc.array(smallArb, { maxLength: 8 }), (list) => {
        const fold = list.map(money).reduce((acc, x) => acc.add(x), Money.ZERO);
        expect(Money.sum(list.map(money)).eq(fold)).toBe(true);
      }),
      cfg,
    );
  });
});

describe("validation properties", () => {
  it("one extra digit after a canonical amount is ALWAYS TOO_MANY_DECIMALS (never rounded)", () => {
    fc.assert(
      fc.property(unitsArb, fc.integer({ min: 0, max: 9 }), (u, digit) => {
        const text = `${canon(u)}${digit}`;
        expect(settle(() => Money.parse(text))).toBe("ERR:TOO_MANY_DECIMALS");
      }),
      cfg,
    );
  });

  it("a 17+ digit integer part with at most 2 decimals is ALWAYS OUT_OF_RANGE", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[1-9][0-9]{16,24}$/),
        fc.option(fc.stringMatching(/^\.[0-9]{1,2}$/), { nil: "" }),
        fc.boolean(),
        (integerPart, fraction, negative) => {
          expect(settle(() => Money.parse(`${negative ? "-" : ""}${integerPart}${fraction}`))).toBe("ERR:OUT_OF_RANGE");
        },
      ),
      cfg,
    );
  });

  it("random number-like garbage either yields a canonical Money matching the grammar, or a MoneyError (nothing else)", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 30 }), fc.stringMatching(/^[-+0-9.,eExXbB_ ٠-٩]{0,26}$/)), (text) => {
        const result = Money.tryParse(text); // tryParse rethrows anything that is not a MoneyError
        if (result.ok) {
          expect(text).toMatch(GRAMMAR); // it only parsed because it matched the documented grammar
          expect(result.value.toString()).toMatch(CANONICAL);
          expect(Money.parse(result.value.toString()).eq(result.value)).toBe(true);
        } else {
          expect(result.error).toBeInstanceOf(MoneyError);
        }
      }),
      cfg,
    );
  });

  it("grammar-conforming input (except negative zero) is ALWAYS accepted", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/), (text) => {
        const isNegativeZero = /^-0(\.0{1,2})?$/.test(text);
        expect(settle(() => Money.parse(text))).toBe(
          isNegativeZero ? "ERR:NEGATIVE_ZERO" : Money.parse(text).toString(),
        );
      }),
      cfg,
    );
  });

  it("forbidden forms are never accepted", () => {
    const forbidden = fc.oneof(
      fc.stringMatching(/^\+[0-9]{1,5}(\.[0-9]{1,2})?$/),
      fc.stringMatching(/^[0-9]{1,5}[eE][-+]?[0-9]{1,2}$/),
      fc.stringMatching(/^0[xXbBoO][0-9a-fA-F]{1,6}$/),
      fc.stringMatching(/^[0-9]{1,3}(,[0-9]{3}){1,3}(\.[0-9]{1,2})?$/),
      fc.stringMatching(/^[0-9]{1,3}(_[0-9]{3}){1,3}$/),
      fc.stringMatching(/^ [0-9]{1,5}$| [0-9]{1,5} $|^[0-9]{1,5} $/),
      fc.stringMatching(/^0[0-9]{1,5}(\.[0-9]{1,2})?$/),
    );
    fc.assert(
      fc.property(forbidden, (text) => {
        expect(Money.tryParse(text).ok).toBe(false);
      }),
      cfg,
    );
  });
});

describe("coercion is always forbidden", () => {
  it("every numeric or default conversion of any Money throws; the string form always works", () => {
    fc.assert(
      fc.property(unitsArb, (u) => {
        const x = money(u);
        const asNumber = x as unknown as number;
        expect(() => asNumber + 1).toThrow(MoneyError);
        expect(() => +asNumber).toThrow(MoneyError);
        expect(() => Number(x)).toThrow(MoneyError);
        expect(() => x.valueOf()).toThrow(MoneyError);
        expect(`${x}`).toBe(x.toString());
      }),
      cfg,
    );
  });
});

// Documentation of the run so a failing CI log is self-explanatory.
it("property-test configuration is recorded", () => {
  expect(NUM_RUNS).toBeGreaterThanOrEqual(1000);
  expect(Number.isInteger(SEED)).toBe(true);
});
