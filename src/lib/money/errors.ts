/**
 * Errors raised by the Money module (D-027).
 *
 * Messages are CONSTANT per code and never echo the offending input: input can be user-typed
 * financial data and must not end up in logs, error pages or monitoring (build standard §3).
 */
export type MoneyErrorCode =
  /** The value given to a parser was not a JavaScript string (e.g. a number, null, a bigint). */
  | "NOT_A_STRING"
  /** The string does not match the strict money grammar (separators, sign, exponent, hex, ...). */
  | "INVALID_FORMAT"
  /** More than 2 decimal places (including trailing zeros). Money never rounds (D-027 M4). */
  | "TOO_MANY_DECIMALS"
  /** `-0`, `-0.0`, `-0.00` (D-027 M5). */
  | "NEGATIVE_ZERO"
  /** Outside +/- 9,999,999,999,999,999.99 (D-027 M6). Never wrapped, saturated or rounded. */
  | "OUT_OF_RANGE"
  /** An operand that is not a Money (for example a JavaScript number passed at runtime). */
  | "NOT_MONEY"
  /** `new Money(...)` called outside the module: Money can only come from parse / arithmetic. */
  | "CONSTRUCTION_FORBIDDEN"
  /** Money was used as a JavaScript number (+m, m + 1, m < n, Number(m), valueOf ...). */
  | "COERCION_FORBIDDEN"
  /** Whole-rupee rounding (CA-12) was asked of a negative amount: only a final invoice total is ever rounded. */
  | "ROUNDING_NOT_ALLOWED";

const MESSAGES: Record<MoneyErrorCode, string> = {
  NOT_A_STRING: "Money can only be created from a string.",
  INVALID_FORMAT:
    "Invalid money format. Use plain digits with an optional minus sign and at most 2 decimal places (for example 1234.50).",
  TOO_MANY_DECIMALS: "A money amount can have at most 2 decimal places; it is never rounded.",
  NEGATIVE_ZERO: "Negative zero is not a valid money amount.",
  OUT_OF_RANGE: "The amount is outside the supported range of +/- 9,999,999,999,999,999.99.",
  NOT_MONEY: "Expected a Money value.",
  CONSTRUCTION_FORBIDDEN: "Money cannot be constructed directly. Use Money.parse(...).",
  COERCION_FORBIDDEN:
    "A Money value cannot be used as a JavaScript number. Use its methods (add, sub, cmp, ...) or its string form.",
  ROUNDING_NOT_ALLOWED: "Only a final, non-negative invoice total can be rounded to the whole rupee.",
};

export class MoneyError extends Error {
  readonly code: MoneyErrorCode;

  constructor(code: MoneyErrorCode) {
    super(MESSAGES[code]);
    this.name = "MoneyError";
    this.code = code;
  }
}
