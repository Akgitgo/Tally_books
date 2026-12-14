/**
 * The invoice total and its round-off (CA-12, owner-confirmed register of 2026-12-01).
 *
 * The register's rule: round only the FINAL invoice total, to the whole rupee; below .50 down, above .50 up; exactly
 * .50 up (the owner's answer of 2026-12-01). The `roundOff` is the signed difference the books must carry so that the
 * posted entry still balances: `total = subtotal + roundOff`, with `-0.49 <= roundOff <= +0.50`.
 *
 * `subtotal` is the exact sum of the (already exact, two-decimal) line amounts less any manual discount; it is never
 * rounded on the way. Pure and exact (BigInt paise); no floating point.
 */
import type { Money } from "./money";

export interface InvoiceRounding {
  /** The exact amount before rounding. */
  readonly subtotal: Money;
  /** The whole-rupee amount the customer owes (or the supplier is owed). */
  readonly total: Money;
  /** total - subtotal: positive when rounded up, negative when rounded down, zero when already whole. */
  readonly roundOff: Money;
}

export function roundInvoiceTotal(subtotal: Money): InvoiceRounding {
  const total = subtotal.roundedToWholeRupee();
  return { subtotal, total, roundOff: total.sub(subtotal) };
}
