/**
 * Money: an exact INR amount with exactly two decimal places (D-027).
 *
 * Design (all from owner-approved decisions M1-M13):
 *  - Representation: BigInt minor units (paise), held in a TRUE private field. No dependency, no
 *    floating point anywhere, and a BigInt cannot be mixed with a JavaScript number (TypeError).
 *  - The ONLY ways to obtain a Money are `Money.parse` / `Money.tryParse` (strict strings), `Money.ZERO`,
 *    and arithmetic on existing Money values. There is deliberately no `fromNumber` and the constructor
 *    is private.
 *  - Input grammar:  ^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$   (no +, spaces, separators, exponent,
 *    hex, ".5", "5.", leading zeros, non-ASCII digits). More than 2 decimals is REJECTED, never rounded.
 *    Negative zero is rejected.
 *  - Range: +/- 9,999,999,999,999,999.99 (NUMERIC(18,2)). A result outside it THROWS; it is never wrapped,
 *    saturated or rounded. `sum` checks only the final total.
 *  - Output: canonical string with exactly two decimals; `toJSON`/`toString` return it.
 *  - Coercion: `valueOf` and numeric/default conversion THROW, so `money + 1`, `+money`, `money < other`
 *    fail loudly instead of silently becoming a float or a concatenated string.
 *
 * The ONE rounding rule (CA-12, owner-confirmed register of 2026-12-01; the owner chose "50 paise or more rounds up"):
 * only the FINAL invoice total is rounded, to the whole rupee, by `roundedToWholeRupee()`: below 50 paise goes down,
 * 50 paise or more goes up. Nothing else in the application rounds (line amounts, discounts and tax are never rounded;
 * an amount with more than two decimals is rejected).
 *
 * STILL DELIBERATELY ABSENT (no approved rule): multiplication, division, percentages, allocation/splitting, tax,
 * currency conversion.
 *
 * Not in this module (separate concerns): display formatting (./format.ts), database and Zod adapters.
 */
import { MoneyError } from "./errors";

/** 10^18 - 1 paise = 9,999,999,999,999,999.99 rupees. */
const MAX_UNITS = 999_999_999_999_999_999n;
/** Hard bound on input length, applied before any pattern matching. */
const MAX_INPUT_LENGTH = 64;
/** Well-formed decimal: optional minus, no leading zeros, optional fraction of 1+ digits. */
const WELL_FORMED = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;
/** Module-private creation token: `private constructor` is erased at runtime, this is not. */
const CREATE = Symbol("Money.create");
const MAX_INTEGER_DIGITS = 16;
const MAX_FRACTION_DIGITS = 2;

export type MoneyParseResult = { ok: true; value: Money } | { ok: false; error: MoneyError };

export class Money {
  /** Minor units (paise). Private: nothing outside this class can read or forge it. */
  readonly #units: bigint;

  private constructor(token: typeof CREATE, units: bigint) {
    // Enforced at RUNTIME so plain JavaScript or a type cast cannot forge a Money (for example an
    // out-of-range one): only this module holds the token.
    if (token !== CREATE || typeof units !== "bigint" || units > MAX_UNITS || units < -MAX_UNITS) {
      throw new MoneyError("CONSTRUCTION_FORBIDDEN");
    }
    this.#units = units;
    Object.freeze(this);
  }

  static readonly ZERO: Money = new Money(CREATE, 0n);

  // ---------------------------------------------------------------------------------------
  // Construction
  // ---------------------------------------------------------------------------------------

  /** Parse a strict money string. Throws `MoneyError` (never any other error type) on bad input. */
  static parse(input: string): Money {
    if (typeof input !== "string") throw new MoneyError("NOT_A_STRING");
    if (input.length === 0 || input.length > MAX_INPUT_LENGTH) throw new MoneyError("INVALID_FORMAT");
    const match = WELL_FORMED.exec(input);
    if (!match) throw new MoneyError("INVALID_FORMAT");

    const negative = match[1] === "-";
    const integerPart = match[2] ?? "";
    const fractionPart = match[3] ?? "";

    if (fractionPart.length > MAX_FRACTION_DIGITS) throw new MoneyError("TOO_MANY_DECIMALS");
    if (integerPart.length > MAX_INTEGER_DIGITS) throw new MoneyError("OUT_OF_RANGE");

    const units = BigInt(integerPart) * 100n + BigInt(fractionPart.padEnd(MAX_FRACTION_DIGITS, "0"));
    if (negative && units === 0n) throw new MoneyError("NEGATIVE_ZERO");
    return new Money(CREATE, negative ? -units : units);
  }

  /** Like `parse` but returns a result object instead of throwing. */
  static tryParse(input: string): MoneyParseResult {
    try {
      return { ok: true, value: Money.parse(input) };
    } catch (error) {
      if (error instanceof MoneyError) return { ok: false, error };
      throw error;
    }
  }

  /** True for a genuine Money created by this class (a brand check no other object can pass). */
  static isMoney(value: unknown): value is Money {
    return typeof value === "object" && value !== null && #units in value;
  }

  /** Exact sum of any number of values; the empty sum is 0.00. Only the FINAL total is range-checked. */
  static sum(values: Iterable<Money>): Money {
    let units = 0n;
    for (const value of values) units += Money.#unitsOf(value);
    return Money.#make(units);
  }

  /** Comparator for `Array.prototype.sort`. */
  static compare(a: Money, b: Money): -1 | 0 | 1 {
    return a.cmp(b);
  }

  // ---------------------------------------------------------------------------------------
  // Arithmetic (exact; range-checked; immutable)
  // ---------------------------------------------------------------------------------------

  add(other: Money): Money {
    return Money.#make(this.#units + Money.#unitsOf(other));
  }

  sub(other: Money): Money {
    return Money.#make(this.#units - Money.#unitsOf(other));
  }

  neg(): Money {
    return this.#units === 0n ? this : Money.#make(-this.#units);
  }

  abs(): Money {
    return this.#units < 0n ? Money.#make(-this.#units) : this;
  }

  /**
   * CA-12: the final invoice total rounded to the whole rupee. Paise below 50 are dropped; 50 paise or more raise the
   * amount to the next rupee (1,234.49 -> 1,234.00; 1,234.50 -> 1,235.00; 1,234.51 -> 1,235.00). Use it ONLY on the
   * total of an invoice, never on a line, a discount or a tax amount. A negative amount is refused (an invoice total
   * is never negative). A result beyond the supported range throws, it is never saturated.
   */
  roundedToWholeRupee(): Money {
    if (this.#units < 0n) throw new MoneyError("ROUNDING_NOT_ALLOWED");
    const remainder = this.#units % 100n; // BigInt minor units: exact, never a float
    const down = this.#units - remainder;
    return Money.#make(remainder >= 50n ? down + 100n : down);
  }

  // ---------------------------------------------------------------------------------------
  // Comparison
  // ---------------------------------------------------------------------------------------

  cmp(other: Money): -1 | 0 | 1 {
    const o = Money.#unitsOf(other);
    return this.#units < o ? -1 : this.#units > o ? 1 : 0;
  }

  eq(other: Money): boolean {
    return this.cmp(other) === 0;
  }

  lt(other: Money): boolean {
    return this.cmp(other) < 0;
  }

  lte(other: Money): boolean {
    return this.cmp(other) <= 0;
  }

  gt(other: Money): boolean {
    return this.cmp(other) > 0;
  }

  gte(other: Money): boolean {
    return this.cmp(other) >= 0;
  }

  sign(): -1 | 0 | 1 {
    return this.#units < 0n ? -1 : this.#units > 0n ? 1 : 0;
  }

  isZero(): boolean {
    return this.#units === 0n;
  }

  isPositive(): boolean {
    return this.#units > 0n;
  }

  isNegative(): boolean {
    return this.#units < 0n;
  }

  // ---------------------------------------------------------------------------------------
  // Serialisation: canonical string only
  // ---------------------------------------------------------------------------------------

  /** Canonical form: optional "-", digits, ".", exactly two decimals. Never an exponent. */
  toString(): string {
    const negative = this.#units < 0n;
    const digits = (negative ? -this.#units : this.#units).toString().padStart(3, "0");
    const text = `${digits.slice(0, -2)}.${digits.slice(-2)}`;
    return negative ? `-${text}` : text;
  }

  toJSON(): string {
    return this.toString();
  }

  /** Forbidden: would let Money silently behave as a JavaScript number. */
  valueOf(): never {
    throw new MoneyError("COERCION_FORBIDDEN");
  }

  /** `${money}` and String(money) work; every numeric or default conversion throws. */
  [Symbol.toPrimitive](hint: string): string {
    if (hint === "string") return this.toString();
    throw new MoneyError("COERCION_FORBIDDEN");
  }

  // ---------------------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------------------

  static #make(units: bigint): Money {
    if (units > MAX_UNITS || units < -MAX_UNITS) throw new MoneyError("OUT_OF_RANGE");
    return new Money(CREATE, units);
  }

  static #unitsOf(value: Money): bigint {
    if (!Money.isMoney(value)) throw new MoneyError("NOT_MONEY");
    return value.#units;
  }
}
