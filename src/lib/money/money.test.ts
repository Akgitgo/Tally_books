import { describe, expect, it } from "vitest";
import { Money, MoneyError, type MoneyErrorCode } from "./index";

const MAX = "9999999999999999.99";
const MIN = "-9999999999999999.99";

/** Parse and report the outcome as a code ("OK" or the MoneyError code); any other error type fails the test. */
function outcome(input: unknown): MoneyErrorCode | "OK" {
  try {
    Money.parse(input as string);
    return "OK";
  } catch (error) {
    if (error instanceof MoneyError) return error.code;
    throw error;
  }
}

function codeOf(fn: () => unknown): MoneyErrorCode | "NO_ERROR" {
  try {
    fn();
    return "NO_ERROR";
  } catch (error) {
    if (error instanceof MoneyError) return error.code;
    throw error;
  }
}

const m = (text: string) => Money.parse(text);

describe("Money.parse: valid input is accepted and canonicalised to exactly two decimals (M2, M3)", () => {
  it.each([
    ["0", "0.00"],
    ["0.0", "0.00"],
    ["0.00", "0.00"],
    ["1", "1.00"],
    ["1.5", "1.50"],
    ["10.50", "10.50"],
    ["0.01", "0.01"],
    ["0.1", "0.10"],
    ["0.99", "0.99"],
    ["-0.01", "-0.01"],
    ["-10.5", "-10.50"],
    ["100", "100.00"],
    ["1234567.89", "1234567.89"],
    ["9999999999999999", "9999999999999999.00"],
    [MAX, MAX],
    [MIN, MIN],
    ["-9999999999999999", "-9999999999999999.00"],
  ])("%s -> %s", (input, canonical) => {
    expect(m(input).toString()).toBe(canonical);
  });

  it("equal values parse to equal Money regardless of how many decimals were typed", () => {
    expect(m("10.5").eq(m("10.50"))).toBe(true);
    expect(m("10").eq(m("10.00"))).toBe(true);
  });
});

describe("Money.parse: strict grammar rejects everything else (M3)", () => {
  const invalid: string[] = [
    "",
    " ",
    " 10",
    "10 ",
    "\t5",
    "1\n",
    "5 ",
    "1,234.50",
    "1 000",
    "+5",
    ".5",
    "5.",
    "-.5",
    "1e3",
    "1E3",
    "1.5e1",
    "0x10",
    "0b11",
    "0o7",
    "1_000",
    "--5",
    "-",
    ".",
    "NaN",
    "Infinity",
    "-Infinity",
    "١٢٣", // Arabic-Indic digits
    "٣.٥",
    "１２", // full-width digits
    "007",
    "00",
    "00.5",
    "01.50",
    "1.2.3",
    "abc",
    "10.5.",
    "1..5",
    "- 5",
    "5-",
    "1'000",
    "₹10",
    "10.00 INR",
    "0".repeat(65), // exceeds the input-length bound
    "1".repeat(100),
  ];
  it.each(invalid.map((s) => [JSON.stringify(s), s] as const))("rejects %s as INVALID_FORMAT", (_label, input) => {
    expect(outcome(input)).toBe("INVALID_FORMAT");
  });
});

describe("Money.parse: excess decimals are rejected, never rounded (M4)", () => {
  it.each(["10.505", "10.500", "0.001", "1.000", "-1.234", "0.000", "9999999999999999.999", "5.123456789"])(
    "%s -> TOO_MANY_DECIMALS",
    (input) => {
      expect(outcome(input)).toBe("TOO_MANY_DECIMALS");
    },
  );
});

describe("Money.parse: negative zero is rejected (M5)", () => {
  it.each(["-0", "-0.0", "-0.00"])("%s -> NEGATIVE_ZERO", (input) => {
    expect(outcome(input)).toBe("NEGATIVE_ZERO");
  });
});

describe("Money.parse: out-of-range values are rejected (M6)", () => {
  it.each([
    "10000000000000000",
    "10000000000000000.00",
    "-10000000000000000.01",
    "99999999999999999999",
    "-12345678901234567",
  ])("%s -> OUT_OF_RANGE", (input) => {
    expect(outcome(input)).toBe("OUT_OF_RANGE");
  });
});

describe("Money.parse: non-strings are rejected at runtime too", () => {
  it.each([
    ["number", 10],
    ["fractional number", 10.5],
    ["zero", 0],
    ["NaN", Number.NaN],
    ["null", null],
    ["undefined", undefined],
    ["object", {}],
    ["array", []],
    ["boolean", true],
    ["bigint", 10n],
    ["a Money value", Money.ZERO],
  ])("%s -> NOT_A_STRING", (_label, input) => {
    expect(outcome(input)).toBe("NOT_A_STRING");
  });
});

describe("errors never echo the input", () => {
  it.each(["SECRET-123-ABC", "10.505", "99999999999999999999", "-0"])("message for %s does not contain it", (input) => {
    try {
      Money.parse(input);
      throw new Error("expected a MoneyError");
    } catch (error) {
      expect(error).toBeInstanceOf(MoneyError);
      expect((error as MoneyError).message).not.toContain(input);
      expect((error as MoneyError).name).toBe("MoneyError");
    }
  });

  it("tryParse returns a result object instead of throwing", () => {
    const ok = Money.tryParse("10.50");
    expect(ok.ok && ok.value.toString()).toBe("10.50");
    const bad = Money.tryParse("10.505");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("TOO_MANY_DECIMALS");
  });
});

describe("arithmetic is exact (M10)", () => {
  it("0.10 + 0.20 is exactly 0.30 (the classic float failure)", () => {
    expect(m("0.10").add(m("0.20")).toString()).toBe("0.30");
    expect(m("0.10").add(m("0.20")).eq(m("0.30"))).toBe(true);
  });

  it.each([
    ["0.30", "0.10", "0.20"],
    ["1.00", "2.50", "-1.50"],
    ["0.00", "0.01", "-0.01"],
    ["-5.00", "-5.00", "0.00"],
    [MAX, MAX, "0.00"],
    [MIN, MIN, "0.00"],
    [MAX, "0.01", "9999999999999999.98"],
  ])("%s - %s = %s", (a, b, expected) => {
    expect(m(a).sub(m(b)).toString()).toBe(expected);
  });

  it("negation and absolute value", () => {
    expect(m("5.00").neg().toString()).toBe("-5.00");
    expect(m("-5.00").neg().toString()).toBe("5.00");
    expect(m("-5.25").abs().toString()).toBe("5.25");
    expect(m("5.25").abs().toString()).toBe("5.25");
    expect(Money.ZERO.neg().toString()).toBe("0.00"); // never "-0.00"
    expect(m(MAX).neg().toString()).toBe(MIN);
  });

  it("results outside the range THROW OUT_OF_RANGE (never wrap, saturate or round)", () => {
    expect(codeOf(() => m(MAX).add(m("0.01")))).toBe("OUT_OF_RANGE");
    expect(codeOf(() => m(MIN).add(m("-0.01")))).toBe("OUT_OF_RANGE");
    expect(codeOf(() => m(MIN).sub(m("0.01")))).toBe("OUT_OF_RANGE");
    expect(codeOf(() => m(MAX).sub(m("-0.01")))).toBe("OUT_OF_RANGE");
    expect(m(MAX).add(m(MIN)).toString()).toBe("0.00");
  });
});

describe("comparison (M10)", () => {
  it.each([
    ["1.00", "2.00", -1],
    ["2.00", "1.00", 1],
    ["1.50", "1.5", 0],
    ["-1.00", "1.00", -1],
    ["-2.00", "-1.00", -1],
    ["0.01", "0.00", 1],
    [MIN, MAX, -1],
  ])("cmp(%s, %s) = %i", (a, b, expected) => {
    expect(m(a).cmp(m(b))).toBe(expected);
  });

  it("derived comparisons agree with cmp", () => {
    const a = m("1.00");
    const b = m("2.00");
    expect([a.lt(b), a.lte(b), a.gt(b), a.gte(b), a.eq(b)]).toEqual([true, true, false, false, false]);
    expect([a.lt(a), a.lte(a), a.gt(a), a.gte(a), a.eq(a)]).toEqual([false, true, false, true, true]);
  });

  it("sign, isZero, isPositive, isNegative", () => {
    expect([m("5").sign(), m("-5").sign(), m("0").sign()]).toEqual([1, -1, 0]);
    expect([m("0.01").isPositive(), m("0.00").isPositive(), m("-0.01").isPositive()]).toEqual([true, false, false]);
    expect([m("-0.01").isNegative(), m("0.00").isNegative(), m("0.01").isNegative()]).toEqual([true, false, false]);
    expect([m("0.00").isZero(), m("0.01").isZero()]).toEqual([true, false]);
  });

  it("Money.compare sorts ascending", () => {
    const sorted = [m("3.00"), m("-1.00"), m("2.00"), m("-1.00")].sort(Money.compare).map(String);
    expect(sorted).toEqual(["-1.00", "-1.00", "2.00", "3.00"]);
  });
});

describe("Money.sum (M10, M6)", () => {
  it("the empty sum is 0.00", () => {
    expect(Money.sum([]).toString()).toBe("0.00");
    expect(Money.sum([]).isZero()).toBe(true);
  });

  it("adds exactly, from any iterable", () => {
    expect(Money.sum([m("0.10"), m("0.20"), m("0.30")]).toString()).toBe("0.60");
    expect(Money.sum(new Set([m("1.00"), m("2.00")])).toString()).toBe("3.00");
    function* gen() {
      yield m("1.25");
      yield m("-0.25");
    }
    expect(Money.sum(gen()).toString()).toBe("1.00");
  });

  it("handles a million additions exactly", () => {
    const one = m("12345.67");
    const values = Array.from({ length: 1_000_000 }, () => one);
    expect(Money.sum(values).toString()).toBe("12345670000.00");
  });

  it("checks only the FINAL total: intermediates may exceed the range (M6)", () => {
    expect(Money.sum([m(MAX), m(MAX), m(MIN)]).toString()).toBe(MAX);
    expect(codeOf(() => Money.sum([m(MAX), m("0.01")]))).toBe("OUT_OF_RANGE");
  });

  it("rejects a non-Money element at runtime", () => {
    expect(codeOf(() => Money.sum(["1.00" as unknown as Money]))).toBe("NOT_MONEY");
  });
});

describe("immutability and branding", () => {
  it("instances are frozen and expose no state", () => {
    const x = m("10.50");
    expect(Object.isFrozen(x)).toBe(true);
    expect(Object.keys(x)).toEqual([]);
    expect(() => {
      (x as unknown as Record<string, unknown>).units = 1n;
    }).toThrow(TypeError);
    expect(JSON.stringify(Object.getOwnPropertyNames(x))).toBe("[]");
  });

  it("operations return new values and never mutate their operands", () => {
    const a = m("1.00");
    const b = m("2.00");
    a.add(b);
    a.neg();
    expect([a.toString(), b.toString()]).toEqual(["1.00", "2.00"]);
  });

  it("isMoney is a true brand check that lookalikes cannot pass", () => {
    expect(Money.isMoney(m("1.00"))).toBe(true);
    expect(Money.isMoney(Money.ZERO)).toBe(true);
    expect(Money.isMoney(Object.create(Money.prototype))).toBe(false);
    for (const impostor of [{}, "1.00", 1, null, undefined, { toString: () => "1.00" }, { cmp: () => 0 }]) {
      expect(Money.isMoney(impostor)).toBe(false);
    }
  });

  it("operations reject non-Money operands at runtime (NOT_MONEY)", () => {
    const x = m("1.00");
    expect(codeOf(() => x.add(1 as unknown as Money))).toBe("NOT_MONEY");
    expect(codeOf(() => x.sub(null as unknown as Money))).toBe("NOT_MONEY");
    expect(codeOf(() => x.cmp({} as unknown as Money))).toBe("NOT_MONEY");
    expect(codeOf(() => x.eq("1.00" as unknown as Money))).toBe("NOT_MONEY");
  });
});

describe("serialisation and coercion (M8)", () => {
  const x = m("1234.50");

  it("toString, toJSON, String() and template literals give the canonical string", () => {
    expect(x.toString()).toBe("1234.50");
    expect(x.toJSON()).toBe("1234.50");
    expect(String(x)).toBe("1234.50");
    expect(`${x}`).toBe("1234.50");
    expect([x, m("-0.05")].join(",")).toBe("1234.50,-0.05");
    expect(JSON.stringify({ amount: x })).toBe('{"amount":"1234.50"}');
  });

  it("trailing zeros survive JSON (unlike decimal libraries that print 10.5)", () => {
    expect(JSON.stringify(m("10.50"))).toBe('"10.50"');
    expect(JSON.stringify(m("0"))).toBe('"0.00"');
  });

  it("any numeric or default coercion THROWS COERCION_FORBIDDEN", () => {
    const asNumber = x as unknown as number;
    expect(codeOf(() => x.valueOf())).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => +asNumber)).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => -asNumber)).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => asNumber + 1)).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => asNumber * 2)).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => Number(x))).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => asNumber < (m("2.00") as unknown as number))).toBe("COERCION_FORBIDDEN");
    expect(codeOf(() => asNumber + "")).toBe("COERCION_FORBIDDEN"); // default hint
    expect(codeOf(() => Math.max(asNumber, 1))).toBe("COERCION_FORBIDDEN");
  });

  it("the grammar round-trips: parse(toString(x)) equals x", () => {
    for (const text of ["0.00", "0.01", "-0.01", "1234.50", MAX, MIN]) {
      expect(m(m(text).toString()).eq(m(text))).toBe(true);
    }
  });
});

describe("type-level and runtime exclusion of unsafe construction", () => {
  it("a number, bigint, null or object cannot be passed to the parser (compile-time AND runtime)", () => {
    // @ts-expect-error -- a JavaScript number must not be accepted as money
    expect(codeOf(() => Money.parse(10.5))).toBe("NOT_A_STRING");
    // @ts-expect-error -- a bigint must not be accepted as money
    expect(codeOf(() => Money.parse(10n))).toBe("NOT_A_STRING");
    // @ts-expect-error -- null must not be accepted as money
    expect(codeOf(() => Money.parse(null))).toBe("NOT_A_STRING");
  });

  it("operations do not accept numbers (compile-time AND runtime)", () => {
    // @ts-expect-error -- add takes a Money, not a number
    expect(codeOf(() => m("1.00").add(1))).toBe("NOT_MONEY");
    // @ts-expect-error -- sum takes Money values, not numbers
    expect(codeOf(() => Money.sum([1]))).toBe("NOT_MONEY");
  });

  it("the constructor is private AND guarded at runtime: Money cannot be forged (type cast or plain JS)", () => {
    // @ts-expect-error -- the constructor is private
    expect(codeOf(() => new Money(100n))).toBe("CONSTRUCTION_FORBIDDEN");
    // Bypassing the compiler entirely: wrong token, even with an out-of-range value.
    expect(codeOf(() => Reflect.construct(Money, [Symbol("x"), 10n ** 30n]))).toBe("CONSTRUCTION_FORBIDDEN");
    expect(codeOf(() => Reflect.construct(Money, [undefined, 100n]))).toBe("CONSTRUCTION_FORBIDDEN");
  });
});

describe("D-027 M11: operations that need a rounding policy do not exist", () => {
  const forbidden = [
    "mul",
    "multiply",
    "times",
    "div",
    "divide",
    "dividedBy",
    "percent",
    "percentage",
    "pct",
    "round",
    "toNearest",
    "allocate",
    "split",
    "tax",
    "gst",
    "convert",
    "toNumber",
    "toFixed",
    "toDecimal",
    "fromNumber",
    "fromRounded",
    "fromUnits",
    "fromMinorUnits",
    "toMinorUnits",
    "units",
    "paise",
  ];
  it.each(forbidden)("`%s` is not part of the Money API", (name) => {
    expect(name in Money).toBe(false);
    expect(name in m("1.00")).toBe(false);
  });
});

describe("range constants (M6)", () => {
  it("the extremes parse, print and negate symmetrically", () => {
    expect(m(MAX).toString()).toBe("9999999999999999.99");
    expect(m(MIN).toString()).toBe("-9999999999999999.99");
    expect(m(MAX).neg().eq(m(MIN))).toBe(true);
  });
});
