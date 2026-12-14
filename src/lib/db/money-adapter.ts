import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { Money } from "@/lib/money";

/**
 * The ONLY place a Prisma `Decimal` meets a `Money` (D-027 M13; build standard: money is never a float).
 *
 * - `moneyToDecimal`: Money -> Decimal through the canonical decimal STRING (never a JS number).
 * - `moneyFromDecimal`: Decimal -> Money through `toFixed()` WITHOUT a digit count (exact, no rounding),
 *   then the strict `Money.parse`. A value PostgreSQL somehow holds with more than 2 decimals, NaN, Infinity
 *   or a magnitude outside the Money range is REJECTED with a MoneyError, never rounded or clamped.
 */
export function moneyToDecimal(money: Money): Prisma.Decimal {
  if (!Money.isMoney(money)) throw new TypeError("moneyToDecimal expects a Money value");
  return new Prisma.Decimal(money.toString());
}

export function moneyFromDecimal(value: Prisma.Decimal): Money {
  if (!Prisma.Decimal.isDecimal(value)) throw new TypeError("moneyFromDecimal expects a Prisma Decimal");
  return Money.parse(value.toFixed());
}
