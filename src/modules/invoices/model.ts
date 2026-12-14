/**
 * Invoices: shapes, labels and the pure rules (no database, no server-only API: unit-testable).
 *
 * The ONLY computed-amount rule is CA-12 (D-058): the final invoice total is rounded to the whole rupee, 50 paise or more
 * up; a line amount (quantity x rate) must be exact to the paisa and is otherwise REFUSED, never rounded (D-027). The exact
 * line math and the totals preview live in `@/lib/money` (`lineAmount`, `previewTotals`: foundational and client-safe, so a
 * form can show live totals) and are re-exported here. Everything else here is presentation: payment status and ageing
 * (a CONVENTION, not an accounting rule: payments are matched to the OLDEST invoices first and the screen says so) and the
 * total in words.
 *
 * No GST, tax, discount or stock exists anywhere in this module: none is specified (Q-003, Q-002).
 */
import { Money } from "@/lib/money";

export { checkLine, lineAmount, previewTotals } from "@/lib/money";
export type { LineCheck, LineProblem, TotalsBlocker, TotalsPreview } from "@/lib/money";

// ---------------------------------------------------------------------------------------------------------------------
// Kinds, limits, labels
// ---------------------------------------------------------------------------------------------------------------------

export const INVOICE_KINDS = ["sales", "purchase"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export function isInvoiceKind(value: unknown): value is InvoiceKind {
  return typeof value === "string" && (INVOICE_KINDS as readonly string[]).includes(value);
}

/** What the voucher type is called everywhere (lists, Day Book, Ledger statement). */
export const INVOICE_KIND_LABELS: Readonly<Record<InvoiceKind, string>> = {
  sales: "Sales invoice",
  purchase: "Purchase bill",
};

/** The title of the printed document. */
export const INVOICE_DOCUMENT_TITLES: Readonly<Record<InvoiceKind, string>> = { sales: "Invoice", purchase: "Bill" };

/** The party's label on the document. */
export const INVOICE_PARTY_LABELS: Readonly<Record<InvoiceKind, string>> = { sales: "Customer", purchase: "Supplier" };

/** The party kind a screen offers first for each document kind (any party is accepted for either: AC-7). */
export const DEFAULT_PARTY_KIND: Readonly<Record<InvoiceKind, "customer" | "supplier">> = {
  sales: "customer",
  purchase: "supplier",
};

export const MAX_INVOICE_LINES = 100;
export const MAX_DESCRIPTION_LENGTH = 200;
export const MAX_REFERENCE_LENGTH = 60;
export const MAX_NOTES_LENGTH = 500;

/** The sentence every print carries: no tax is applied by this document (CA-08, Q-003). */
export const NO_GST_NOTE = "GST is not applied by this document.";

/** The Round Off ledger a screen offers to create in one click (the company picks its group; no class is imposed). */
export const ROUND_OFF_LEDGER_NAME = "Round Off";

/** Which message a page shows after an action sent the person here (fixed words only, never text from the URL). */
export const INVOICE_NOTICES = ["saved", "posted", "reversed", "replacement", "discarded", "round-off-set"] as const;
export type InvoiceNotice = (typeof INVOICE_NOTICES)[number];

export function isInvoiceNotice(value: unknown): value is InvoiceNotice {
  return typeof value === "string" && (INVOICE_NOTICES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------------------------------------------------
// Payment status (derived, presentation only)
// ---------------------------------------------------------------------------------------------------------------------

export const PAYMENT_STATUSES = ["unpaid", "partly_paid", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = {
  unpaid: "Unpaid",
  partly_paid: "Partly paid",
  paid: "Paid",
};

/** Unpaid / Partly paid / Paid from what is still outstanding of the invoice (both amounts as decimal strings). */
export function invoiceStatus(total: string, outstanding: string): PaymentStatus {
  const whole = Money.parse(total);
  const left = Money.parse(outstanding);
  if (left.lte(Money.ZERO)) return "paid";
  return left.gte(whole) ? "unpaid" : "partly_paid";
}

// ---------------------------------------------------------------------------------------------------------------------
// Ageing: oldest-first matching (AC-12). A CONVENTION for presentation, labelled on screen, not an accounting rule.
// ---------------------------------------------------------------------------------------------------------------------

export const AGE_BUCKETS = ["not_due", "d1_30", "d31_60", "d61_90", "over_90"] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];

export const AGE_BUCKET_LABELS: Readonly<Record<AgeBucket, string>> = {
  not_due: "Not yet due",
  d1_30: "1-30 days",
  d31_60: "31-60 days",
  d61_90: "61-90 days",
  over_90: "Over 90 days",
};

/** The sentence the ageing screen shows next to its title. */
export const AGEING_RULE_NOTE =
  "Payments are matched to the oldest invoices first (the oldest invoices are taken as paid first). This is a presentation convention, not an allocation recorded in your books. Any balance that invoices do not explain, such as an opening balance or a journal, is shown on its own line.";

export const EARLIER_BALANCE_LABEL = "Earlier balance and other entries";

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Whole days from `from` to `to` ("YYYY-MM-DD" each); negative when `to` is earlier. Calendar arithmetic in UTC, no clock. */
export function daysBetween(from: string, to: string): number {
  const a = ISO.exec(from);
  const b = ISO.exec(to);
  if (!a || !b) throw new RangeError("daysBetween needs two YYYY-MM-DD dates");
  const day = (m: RegExpExecArray) => Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((day(b) - day(a)) / MS_PER_DAY);
}

/** The age bucket of an invoice: days past its due date (its invoice date when it has none) as at `asOf`. */
export function ageBucket(dueDate: string | null, invoiceDate: string, asOf: string): AgeBucket {
  const past = daysBetween(dueDate ?? invoiceDate, asOf);
  if (past <= 0) return "not_due";
  if (past <= 30) return "d1_30";
  if (past <= 60) return "d31_60";
  if (past <= 90) return "d61_90";
  return "over_90";
}

export interface AgeingInput {
  id: string;
  number: string | null;
  /** The invoice date, "YYYY-MM-DD". */
  date: string;
  dueDate: string | null;
  /** The whole-rupee invoice total, a decimal string. */
  total: string;
}

export interface AllocatedInvoice extends AgeingInput {
  /** The part considered paid (oldest first) and the part still outstanding, decimal strings; they add up to the total. */
  paid: string;
  outstanding: string;
  status: PaymentStatus;
  /** `null` once nothing is outstanding. */
  bucket: AgeBucket | null;
  /** Days past the due date as at the report date (zero or negative: not yet due); `null` once nothing is outstanding. */
  daysPastDue: number | null;
}

export interface Allocation {
  /** Oldest first. */
  invoices: AllocatedInvoice[];
  /** The sum of the outstanding amounts of the invoices. */
  outstanding: string;
  /** The balance that the invoices do not explain (an opening balance, journals ...): `balance - outstanding`. May be negative. */
  earlier: string;
  /** Outstanding per age bucket (every bucket present, "0.00" when empty). */
  buckets: Record<AgeBucket, string>;
}

/**
 * AC-12. `balance` is the party's net balance AS AT the report date in the natural direction of the document (receivable
 * for sales: debits minus credits; payable for purchases: credits minus debits), over POSTED entries only. It is matched
 * against the party's posted, not-reversed invoices OLDEST FIRST: the oldest invoices are taken as paid first.
 *
 *   outstanding in total = the balance, but never below zero and never above the sum of the invoices;
 *   earlier              = the balance minus that (an opening balance or journals; negative = the party holds a credit).
 *
 * Invoices are ordered by invoice date; invoices of the same date keep the order they were given (the caller orders them by
 * posting). Exact `Money` arithmetic throughout; the result always satisfies  earlier + outstanding = balance.
 */
export function allocateOldestFirst(input: {
  balance: string;
  invoices: readonly AgeingInput[];
  asOf: string;
}): Allocation {
  const balance = Money.parse(input.balance);
  const ordered = input.invoices
    .map((invoice, index) => ({ invoice, index }))
    .sort((a, b) => (a.invoice.date < b.invoice.date ? -1 : a.invoice.date > b.invoice.date ? 1 : a.index - b.index))
    .map((x) => x.invoice);
  const sumOfInvoices = Money.sum(ordered.map((i) => Money.parse(i.total)));
  const open = balance.lte(Money.ZERO) ? Money.ZERO : balance.gte(sumOfInvoices) ? sumOfInvoices : balance;
  let pool = sumOfInvoices.sub(open); // what is considered paid, handed out oldest first
  const buckets = Object.fromEntries(AGE_BUCKETS.map((b) => [b, Money.ZERO])) as Record<AgeBucket, Money>;
  const invoices = ordered.map((invoice): AllocatedInvoice => {
    const whole = Money.parse(invoice.total);
    const settled = pool.gte(whole) ? whole : pool;
    pool = pool.sub(settled);
    const left = whole.sub(settled);
    const bucket = left.isZero() ? null : ageBucket(invoice.dueDate, invoice.date, input.asOf);
    if (bucket) buckets[bucket] = buckets[bucket].add(left);
    return {
      ...invoice,
      paid: settled.toString(),
      outstanding: left.toString(),
      status: invoiceStatus(invoice.total, left.toString()),
      bucket,
      daysPastDue: left.isZero() ? null : daysBetween(invoice.dueDate ?? invoice.date, input.asOf),
    };
  });
  return {
    invoices,
    outstanding: open.toString(),
    earlier: balance.sub(open).toString(),
    buckets: Object.fromEntries(AGE_BUCKETS.map((b) => [b, buckets[b].toString()])) as Record<AgeBucket, string>,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The total in words (Indian numbering: thousand, lakh, crore)
// ---------------------------------------------------------------------------------------------------------------------

const ONES = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

/** 1..999 in words ("One Hundred Twenty Three"). */
function belowThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest > 0)
    parts.push(
      rest < 20 ? (ONES[rest] ?? "") : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? ` ${ONES[rest % 10]}` : ""}`,
    );
  return parts.join(" ");
}

/** A whole number >= 1 in the Indian system: crore (10^7), lakh (10^5), thousand, hundred. Beyond a crore the crores repeat. */
function indianWords(n: bigint): string {
  const CRORE = 10_000_000n;
  const parts: string[] = [];
  let rest = n;
  if (rest >= CRORE) {
    parts.push(`${indianWords(rest / CRORE)} Crore`);
    rest %= CRORE;
  }
  const lakh = Number(rest / 100_000n);
  rest %= 100_000n;
  const thousand = Number(rest / 1_000n);
  rest %= 1_000n;
  if (lakh > 0) parts.push(`${belowThousand(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${belowThousand(thousand)} Thousand`);
  if (rest > 0n) parts.push(belowThousand(Number(rest)));
  return parts.join(" ");
}

/**
 * The amount in words, Indian numbering: "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only". An invoice
 * total is a whole number of rupees (CA-12); if paise are present they are spoken ("... and Fifty Paise Only"). Pure
 * BigInt/text work on the canonical decimal string; no floating point touches the amount.
 */
export function amountInWords(amount: string): string {
  const value = Money.parse(amount);
  if (value.isNegative()) throw new RangeError("An amount in words is never negative");
  const [wholeText = "0", fractionText = "00"] = value.toString().split(".");
  const whole = BigInt(wholeText);
  const hundredths = Number(fractionText);
  const spoken = whole === 0n ? "Zero" : indianWords(whole);
  return hundredths === 0 ? `Rupees ${spoken} Only` : `Rupees ${spoken} and ${belowThousand(hundredths)} Paise Only`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Small presentation helpers
// ---------------------------------------------------------------------------------------------------------------------

/** "Draft" until the invoice is posted. */
export function invoiceNumberLabel(number: string | null): string {
  return number ?? "Draft";
}

/** The title of an invoice page: "Invoice 12", "Bill 7", "Invoice (draft)". */
export function invoiceTitle(kind: InvoiceKind, number: string | null): string {
  const base = INVOICE_DOCUMENT_TITLES[kind];
  return number ? `${base} ${number}` : `${base} (draft)`;
}
