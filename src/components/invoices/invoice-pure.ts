/**
 * The PURE, browser-safe part of the invoices module, for the invoice entry form (a Client Component).
 *
 * `@/modules/invoices` (the module's public index) is `server-only` because it reads the database, and an app route may
 * not import a module's internals (`@/modules/invoices/model`). The model file itself has no server API at all (exact
 * BigInt text work, labels, limits), so the form takes the very same functions from here instead of keeping a second copy
 * that could drift: the total in words on the form and on the printed page are produced by ONE function.
 * Nothing here touches the database, a session or a company id.
 */
export {
  amountInWords,
  MAX_DESCRIPTION_LENGTH,
  MAX_INVOICE_LINES,
  MAX_NOTES_LENGTH,
  MAX_REFERENCE_LENGTH,
  type InvoiceKind,
} from "@/modules/invoices/model";
