/**
 * Exact invoice line math (D-058, CA-12; docs/features/3a-invoices.md AC-2, AC-3): the same rules `app.save_invoice_draft`
 * applies in the database, for the live totals on an invoice form and for tests. Pure, no floating point: BigInt.
 *
 *  - a quantity is a decimal string with at most 3 decimals (up to 12 integer digits), greater than zero;
 *  - a rate is a decimal string with at most 2 decimals (up to 16 integer digits), zero or more;
 *  - the line amount is quantity x rate EXACTLY. If the product has more than two decimals it is NOT rounded: the line is
 *    refused ("inexact", D-027). Only the FINAL total is ever rounded (`roundInvoiceTotal`: whole rupee, 50 paise up).
 *
 * The database stays the authority; this mirror gives the person the answer before a round trip, and a shared table of
 * cases (tests/support/rounding-cases.ts) keeps the two in agreement.
 */
import { MoneyError } from "./errors";
import { roundInvoiceTotal } from "./invoice-rounding";
import { Money } from "./money";

const QUANTITY = /^([0-9]{1,12})(?:\.([0-9]{1,3}))?$/;
const RATE = /^([0-9]{1,16})(?:\.([0-9]{1,2}))?$/;
/** 10^18 - 1 paise: the largest supported amount, 9,999,999,999,999,999.99 rupees. */
const MAX_UNITS = 999_999_999_999_999_999n;

/** "12.5" with `places` decimals -> 12500 (BigInt, exact); `null` when the text does not fit the grammar. */
function scaled(text: string, grammar: RegExp, places: number): bigint | null {
  const match = grammar.exec(text);
  if (!match) return null;
  const fraction = (match[2] ?? "").padEnd(places, "0");
  return BigInt(match[1] ?? "0") * 10n ** BigInt(places) + BigInt(fraction === "" ? "0" : fraction);
}

export type LineProblem =
  | "incomplete" // quantity or rate is empty
  | "invalid_quantity" // not greater than zero, more than 3 decimals, or not a plain decimal
  | "invalid_rate" // negative, more than 2 decimals, or not a plain decimal
  | "inexact" // quantity x rate has more than two decimals: refused, never rounded
  | "zero" // the amount is zero: every line amount must be greater than zero
  | "out_of_range";

export type LineCheck = { ok: true; amount: Money } | { ok: false; problem: LineProblem };

/** The exact amount of a line, or the reason there is none. Never rounds. */
export function checkLine(quantity: string, rate: string): LineCheck {
  const q = quantity.trim();
  const r = rate.trim();
  if (q === "" || r === "") return { ok: false, problem: "incomplete" };
  const milli = scaled(q, QUANTITY, 3);
  if (milli === null || milli <= 0n) return { ok: false, problem: "invalid_quantity" };
  const rateUnits = scaled(r, RATE, 2);
  if (rateUnits === null) return { ok: false, problem: "invalid_rate" };
  // quantity (thousandths) x rate (hundredths) = hundred-thousandths of a rupee: whole paise only when divisible by 1000.
  const product = milli * rateUnits;
  if (product % 1000n !== 0n) return { ok: false, problem: "inexact" };
  const units = product / 1000n;
  if (units === 0n) return { ok: false, problem: "zero" };
  if (units > MAX_UNITS) return { ok: false, problem: "out_of_range" };
  const whole = (units / 100n).toString();
  const cents = (units % 100n).toString().padStart(2, "0");
  return { ok: true, amount: Money.parse(`${whole}.${cents}`) };
}

/**
 * The exact line amount quantity x rate as `Money`, or `null` when there is none: the product has more than two decimals
 * (refused, never rounded), a field is empty or unreadable, or the amount is zero or beyond the supported range.
 * Use `checkLine` to learn WHICH of these it was.
 */
export function lineAmount(quantity: string, rate: string): Money | null {
  const checked = checkLine(quantity, rate);
  return checked.ok ? checked.amount : null;
}

export type TotalsBlocker = "no_lines" | "line_problem" | "total_zero" | "out_of_range";

export interface TotalsPreview {
  /** Per line: its exact amount, or `null` where `problems` says why not. */
  readonly amounts: readonly (Money | null)[];
  readonly problems: readonly (LineProblem | null)[];
  /** The exact sum of the lines that have an amount. */
  readonly subtotal: Money;
  /** The whole-rupee total (CA-12) and the round-off that makes the books balance: total = subtotal + roundOff. */
  readonly total: Money;
  readonly roundOff: Money;
  /** `null` when the database would accept these lines; otherwise the first reason it would not. */
  readonly blocker: TotalsBlocker | null;
}

/**
 * Live totals for an invoice form: every line's exact amount, the exact subtotal, the whole-rupee total and the round-off.
 * A line with a problem counts as nothing and sets `blocker`; the totals shown are then those of the lines that are fine.
 */
export function previewTotals(lines: readonly { quantity: string; rate: string }[]): TotalsPreview {
  const checks = lines.map((l) => checkLine(l.quantity, l.rate));
  const amounts = checks.map((c) => (c.ok ? c.amount : null));
  const problems = checks.map((c) => (c.ok ? null : c.problem));
  try {
    const subtotal = Money.sum(amounts.filter((a): a is Money => a !== null));
    const rounding = roundInvoiceTotal(subtotal);
    const blocker: TotalsBlocker | null =
      lines.length === 0
        ? "no_lines"
        : problems.some((p) => p !== null)
          ? "line_problem"
          : rounding.total.isZero()
            ? "total_zero"
            : null;
    return { amounts, problems, subtotal, total: rounding.total, roundOff: rounding.roundOff, blocker };
  } catch (error) {
    if (!(error instanceof MoneyError)) throw error;
    // The sum or its rounding is beyond the supported range: nothing can be promised.
    return {
      amounts,
      problems,
      subtotal: Money.ZERO,
      total: Money.ZERO,
      roundOff: Money.ZERO,
      blocker: "out_of_range",
    };
  }
}
