import { z } from "zod";
import type { KgToken } from "@/lib/kg-errors";
import { Money } from "@/lib/money";
import { DISPLAY_VOUCHER_TYPES, VOUCHER_STATUSES, VOUCHER_TYPES } from "./model";

/**
 * Input validation for vouchers. It mirrors the database guards (which stay the authority) so a person gets the right
 * message before a round trip. Amounts arrive as decimal STRINGS in canonical form ("1500.00", at most two decimals,
 * greater than zero): they are checked with the `Money` type (BigInt minor units), never with a JavaScript number.
 * The browser never sends a company, user or role id: only the ids of rows the person picked (a voucher, a ledger).
 */
const emptyToNull = (value: unknown): unknown => (value === "" || value === undefined ? null : value);
const NO_CONTROL = /^[^\p{Cc}]*$/u;

const id = z.string().uuid();
const optionalId = z.preprocess(emptyToNull, id.nullable());

/** Optional text: trimmed, "" and missing become null. */
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : emptyToNull(v)),
    z.string().max(max).regex(NO_CONTROL).nullable(),
  );

const daysInMonth = (year: number, month: number): number =>
  month === 2
    ? year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31;

/** A real calendar date "YYYY-MM-DD" between 2000 and 2100 (the database range). */
export function isValidIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export const isoDate = z.string().refine(isValidIsoDate);

/** A positive amount with at most two decimals, as the canonical decimal string the database accepts. */
export const amountSchema = z.string().refine((value) => {
  const parsed = Money.tryParse(value);
  return parsed.ok && parsed.value.isPositive();
});

export const lineSchema = z.object({
  ledgerId: id,
  side: z.enum(["debit", "credit"]),
  amount: amountSchema,
  narration: optionalText(200),
});

const idempotencyKey = z.preprocess(
  emptyToNull,
  z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .nullable(),
);

/** Create or edit a draft (and, for "Save and post", the same input is posted afterwards). `id` null = a new draft. */
export const saveVoucherSchema = z.object({
  id: optionalId,
  type: z.enum(VOUCHER_TYPES),
  date: isoDate,
  narration: optionalText(500),
  lines: z.array(lineSchema).max(200),
  idempotencyKey,
});
export type SaveVoucherInput = z.output<typeof saveVoucherSchema>;

/** A voucher picked from a list (discard, post, create the replacement). */
export const voucherTargetSchema = z.object({ id });

export const reverseVoucherSchema = z.object({
  id,
  reason: z.string().trim().min(5).max(500).regex(NO_CONTROL),
  date: isoDate,
});

const digits = z.preprocess(
  (v) => (typeof v === "string" && /^\d{1,2}$/.test(v.trim()) ? Number.parseInt(v.trim(), 10) : v),
  z.number().int().min(1).max(10),
);
export const numberFormatSchema = z.object({
  // all six types are numbered (the invoice types too: Phase 3a, AC-6); only four of them are created by the generic grid
  type: z.enum(DISPLAY_VOUCHER_TYPES),
  prefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9/_-]{0,10}$/),
  minDigits: digits,
});

/* ---------------------------------------------------------------------------------------------------------------
   The voucher LIST query (search parameters in the address bar). Everything here is untrusted text, so every field is
   TOLERANT: a value that is not valid is ignored and replaced by its default, never an error page. Nothing in it is a
   company, user or role id.
   --------------------------------------------------------------------------------------------------------------- */

export const VOUCHER_SORTS = ["date", "number", "amount"] as const;
export type VoucherSort = (typeof VOUCHER_SORTS)[number];
export const VOUCHER_SORT_DIRECTIONS = ["asc", "desc"] as const;
export type VoucherSortDirection = (typeof VOUCHER_SORT_DIRECTIONS)[number];
export const DEFAULT_VOUCHER_SORT: VoucherSort = "date";
export const DEFAULT_VOUCHER_SORT_DIRECTION: VoucherSortDirection = "desc";

/** Rows per page a person may ask for (`?size=`); anything else is the default. */
export const VOUCHER_PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_VOUCHER_PAGE_SIZE = 50;
export const MAX_VOUCHER_SEARCH_LENGTH = 100;

/** A search parameter may be repeated (`?q=a&q=b`): the first one counts. */
const firstOf = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

const choice = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(firstOf, z.enum(values).nullable()).catch(null);

const searchText = z
  .preprocess((value) => {
    const first = firstOf(value);
    return typeof first === "string" ? first.trim().replace(/\s+/g, " ").slice(0, MAX_VOUCHER_SEARCH_LENGTH) : first;
  }, z.string().min(1).regex(NO_CONTROL).nullable())
  .catch(null);

const optionalIsoDate = z.preprocess(firstOf, isoDate.nullable()).catch(null);

/** A whole number from a search parameter ("3"); anything else is `fallback`. */
const wholeParam = (fallback: number, max: number) =>
  z
    .preprocess((value) => {
      const first = firstOf(value);
      return typeof first === "string" && /^\d{1,9}$/.test(first) ? Number.parseInt(first, 10) : first;
    }, z.number().int().min(1).max(max))
    .catch(fallback);

const pageSize = z
  .preprocess(
    (value) => {
      const first = firstOf(value);
      return typeof first === "string" && /^\d{1,3}$/.test(first) ? Number.parseInt(first, 10) : first;
    },
    z.number().refine((n) => (VOUCHER_PAGE_SIZES as readonly number[]).includes(n)),
  )
  .catch(DEFAULT_VOUCHER_PAGE_SIZE);

export const voucherListQuerySchema = z.object({
  status: choice(VOUCHER_STATUSES),
  type: choice(VOUCHER_TYPES),
  /** Case-insensitive text found in the narration or the number. */
  q: searchText,
  /** Voucher date range, both ends inclusive. */
  from: optionalIsoDate,
  to: optionalIsoDate,
  sort: z.preprocess(firstOf, z.enum(VOUCHER_SORTS)).catch(DEFAULT_VOUCHER_SORT),
  dir: z.preprocess(firstOf, z.enum(VOUCHER_SORT_DIRECTIONS)).catch(DEFAULT_VOUCHER_SORT_DIRECTION),
  page: wholeParam(1, 1_000_000),
  size: pageSize,
});
export type VoucherListQuery = z.output<typeof voucherListQuerySchema>;

/** Reads the search parameters of the voucher list. Never throws: bad values fall back to their defaults. */
export function parseVoucherListQuery(raw: Record<string, unknown> = {}): VoucherListQuery {
  return voucherListQuerySchema.parse(raw);
}

/** Escapes `!`, `%` and `_` (with `!` as the escape character) so typed text is matched literally by ILIKE. */
export function escapeLike(text: string): string {
  return text.replace(/[!%_]/g, (character) => `!${character}`);
}

/** "%text%" for `ILIKE ... ESCAPE '!'`; `null` when there is nothing to search for. */
export function likePattern(text: string | null | undefined): string | null {
  return text ? `%${escapeLike(text)}%` : null;
}

const FIELD_TOKENS: Readonly<Record<string, KgToken>> = {
  id: "kg_not_found",
  type: "kg_invalid_voucher_type",
  date: "kg_invalid_date",
  narration: "kg_invalid_narration",
  reason: "kg_reason_required",
  prefix: "kg_invalid_number_format",
  minDigits: "kg_invalid_number_format",
  idempotencyKey: "kg_invalid_argument",
};

const LINE_FIELD_TOKENS: Readonly<Record<string, KgToken>> = {
  ledgerId: "kg_invalid_lines",
  side: "kg_invalid_amount",
  amount: "kg_invalid_amount",
  narration: "kg_invalid_narration",
};

/** Which fixed message to show for a failed validation: decided by the first offending field. */
export function tokenForInvalid(error: z.ZodError): KgToken {
  const path = error.issues[0]?.path ?? [];
  const field = path[0];
  if (field === "lines") {
    const inner = path[2];
    return (typeof inner === "string" ? LINE_FIELD_TOKENS[inner] : undefined) ?? "kg_invalid_lines";
  }
  return (typeof field === "string" ? FIELD_TOKENS[field] : undefined) ?? "kg_invalid_argument";
}
