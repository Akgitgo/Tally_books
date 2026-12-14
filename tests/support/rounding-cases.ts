/**
 * The CA-12 rounding table shared by the TypeScript model tests and the database tests (tests/db/invoices.test.ts), so the
 * TypeScript mirror (`roundInvoiceTotal`, `previewTotals`) and the SQL (`save_invoice_draft`, the CHECK
 * `invoices_amounts_valid`) are proven to agree on the SAME cases. Each row is [subtotal, total, round-off]: below 50 paise
 * the total goes down, 50 paise or more goes up (the owner's answer to the case the register does not state).
 */
export const ROUNDING_CASES: readonly (readonly [subtotal: string, total: string, roundOff: string])[] = [
  ["1234.00", "1234.00", "0.00"],
  ["1234.01", "1234.00", "-0.01"],
  ["1234.49", "1234.00", "-0.49"],
  ["1234.50", "1235.00", "0.50"],
  ["1234.51", "1235.00", "0.49"],
  ["1234.99", "1235.00", "0.01"],
  ["199.99", "200.00", "0.01"],
  ["0.30", "0.00", "-0.30"],
  ["0.49", "0.00", "-0.49"],
  ["0.50", "1.00", "0.50"],
  ["1.00", "1.00", "0.00"],
  ["99999.50", "100000.00", "0.50"],
  ["9999999999999998.49", "9999999999999998.00", "-0.49"],
  ["9999999999999998.50", "9999999999999999.00", "0.50"],
];
