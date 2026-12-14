import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { Money, MoneyError } from "@/lib/money";
import { moneyFromDecimal, moneyToDecimal } from "./money-adapter";

describe("moneyToDecimal / moneyFromDecimal", () => {
  it.each([
    "0.00",
    "0.01",
    "0.10",
    "1.50",
    "100.00",
    "123456789012345.67",
    "9999999999999999.99",
    "-9999999999999999.99",
    "9007199254740993.01", // above 2^53: a JS number cannot hold it
  ])("round-trips %s exactly", (text) => {
    const back = moneyFromDecimal(moneyToDecimal(Money.parse(text)));
    expect(back.toString()).toBe(text);
  });

  it("is exact where a JS number is not (the reason money is never a float)", () => {
    expect(String(Number("9007199254740993.01"))).not.toBe("9007199254740993.01"); // sanity: a float loses digits
    const back = moneyFromDecimal(new Prisma.Decimal("9007199254740993.01"));
    expect(back.toString()).toBe("9007199254740993.01");
  });

  it("accepts trailing-zero scales that PostgreSQL may return (1.5, 1.500)", () => {
    expect(moneyFromDecimal(new Prisma.Decimal("1.5")).toString()).toBe("1.50");
    expect(moneyFromDecimal(new Prisma.Decimal("1.500")).toString()).toBe("1.50");
    expect(moneyFromDecimal(new Prisma.Decimal("1e2")).toString()).toBe("100.00");
  });

  it("REJECTS (never rounds) excess decimals, NaN, Infinity and out-of-range values", () => {
    const code = (d: Prisma.Decimal) => {
      try {
        moneyFromDecimal(d);
        return "no error";
      } catch (e) {
        return e instanceof MoneyError ? e.code : "other";
      }
    };
    expect(code(new Prisma.Decimal("1.005"))).toBe("TOO_MANY_DECIMALS");
    expect(code(new Prisma.Decimal("0.001"))).toBe("TOO_MANY_DECIMALS");
    expect(code(new Prisma.Decimal("NaN"))).toBe("INVALID_FORMAT");
    expect(code(new Prisma.Decimal("Infinity"))).toBe("INVALID_FORMAT");
    expect(code(new Prisma.Decimal("-Infinity"))).toBe("INVALID_FORMAT");
    expect(code(new Prisma.Decimal("10000000000000000.00"))).toBe("OUT_OF_RANGE");
    expect(code(new Prisma.Decimal("-10000000000000000"))).toBe("OUT_OF_RANGE");
  });

  it("refuses values of the wrong type instead of coercing", () => {
    expect(() => moneyToDecimal(1.5 as unknown as Money)).toThrow(TypeError);
    expect(() => moneyToDecimal("1.50" as unknown as Money)).toThrow(TypeError);
    expect(() => moneyFromDecimal(1.5 as unknown as Prisma.Decimal)).toThrow(TypeError);
    expect(() => moneyFromDecimal("1.50" as unknown as Prisma.Decimal)).toThrow(TypeError);
  });
});
