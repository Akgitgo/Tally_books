import { formatInr, Money } from "@/lib/money";

/** An amount from the database (a decimal string) as it is shown: "1,23,456.00". Never goes through a JS number. */
export function showAmount(text: string, symbol = false): string {
  const parsed = Money.tryParse(text);
  return parsed.ok ? formatInr(parsed.value, { symbol }) : text;
}

/** The first value of a search parameter (it may be repeated, or missing). */
export function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Whether a zero side should be left blank in a table (a voucher line is a debit OR a credit). */
export function showSide(text: string): string {
  const parsed = Money.tryParse(text);
  return parsed.ok && parsed.value.isZero() ? "" : showAmount(text);
}
