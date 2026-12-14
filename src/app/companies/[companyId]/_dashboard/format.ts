import { formatInr, Money } from "@/lib/money";

/**
 * Display helpers for the dashboard. Every amount arrives as a canonical decimal STRING from PostgreSQL
 * (`numeric(18,2)::text`) and is only ever touched through `Money` / `formatInr`: never a JavaScript number.
 */

/** "1234.5" is not an amount the database would produce: it is shown as given rather than guessed. */
export function plain(text: string): string {
  const parsed = Money.tryParse(text);
  return parsed.ok ? formatInr(parsed.value) : text;
}

/** "₹1,23,456.00". */
export function rupees(text: string): string {
  const parsed = Money.tryParse(text);
  return parsed.ok ? formatInr(parsed.value, { symbol: true }) : text;
}

/** A SIGNED balance (positive = debit, negative = credit) as its absolute amount and the side it falls on. */
export function sided(signed: string, symbol = false): { amount: string; side: "Dr" | "Cr" | "" } {
  const parsed = Money.tryParse(signed);
  if (!parsed.ok) return { amount: signed, side: "" };
  const abs = parsed.value.abs();
  return {
    amount: formatInr(abs, { symbol }),
    side: parsed.value.isZero() ? "" : parsed.value.isNegative() ? "Cr" : "Dr",
  };
}

/** The "href" of a company page: `/companies/<id><path>`. */
export function companyHref(companyId: string, path = ""): string {
  return `/companies/${companyId}${path}`;
}
