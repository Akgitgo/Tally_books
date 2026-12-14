/**
 * Display formatting for Money (D-027 M9) -- deliberately separate from the Money type.
 *
 * Uses `Intl.NumberFormat("en-IN")` for lakh/crore grouping (12,34,567.89) and is fed the canonical
 * decimal STRING: Intl formats decimal strings exactly, whereas the same value passed through a
 * JavaScript number is corrupted (verified: 9999999999999999.99 became 10,00,00,00,00,00,00,000.00).
 *
 * Display ROUNDING (for example "Rs 12.3 L" or "1.2 Cr") is an open decision and is NOT provided.
 * Every amount is shown with exactly its two stored decimals.
 */
import type { Money } from "./money";

const GROUPED = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CURRENCY = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export interface FormatInrOptions {
  /** Prefix the rupee sign. Default false: plain grouped digits. */
  symbol?: boolean;
}

/** Format a Money for display, e.g. `12,34,567.89` or `₹12,34,567.89`. Exact; never rounds. */
export function formatInr(money: Money, options: FormatInrOptions = {}): string {
  // The canonical string is always a valid decimal literal, which Intl formats without float conversion.
  const text = money.toString() as `${number}`;
  return (options.symbol ? CURRENCY : GROUPED).format(text);
}
