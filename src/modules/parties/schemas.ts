import { z } from "zod";
import type { KgToken } from "@/lib/kg-errors";
import { Money } from "@/lib/money";
import { isRealDate, PARTY_KINDS } from "./model";

/**
 * Input validation for parties and for receiving / paying money. It mirrors the database CHECKs and function guards
 * (which stay the authority) so a person gets the right message before a round trip. A form sends "" for an empty
 * field and `FormData.get` can return `null`: both mean "not given". A money amount is only ever a STRING here (a JSON
 * or form number is refused) and is parsed by the `Money` module, never by a JavaScript number.
 */
const emptyToNull = (value: unknown): unknown => (value === "" || value === undefined ? null : value);
const NO_CONTROL = /^[^\p{Cc}]*$/u;

const id = z.string().uuid();
const name = z.string().trim().min(1).max(100).regex(NO_CONTROL);
/** Optional text: trimmed, "" and missing become null. */
const optionalText = (max: number, pattern: RegExp) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : emptyToNull(v)),
    z.string().max(max).regex(pattern).nullable(),
  );

/** Same shape as a ledger code in the chart of accounts (the database CHECK is the authority). */
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,19}$/;
const code = optionalText(20, CODE_PATTERN);
const description = optionalText(200, NO_CONTROL);
const kind = z.enum(PARTY_KINDS);
const nullableKind = z.preprocess(emptyToNull, z.enum(PARTY_KINDS).nullable());

export const createPartySchema = z.object({ kind, name, code, description, groupId: id });
export const markPartySchema = z.object({ ledgerId: id, kind: nullableKind });
export const partyTargetSchema = z.object({ ledgerId: id });

/** A positive amount with at most two decimals, as its canonical string ("1500" -> "1500.00"). */
const amount = z
  .string()
  .trim()
  .superRefine((text, ctx) => {
    const parsed = Money.tryParse(text);
    if (!parsed.ok || !parsed.value.isPositive()) ctx.addIssue({ code: "custom", message: "amount" });
  })
  .transform((text) => Money.parse(text).toString());

const date = z.string().trim().refine(isRealDate, "date");
const narration = optionalText(500, NO_CONTROL);
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,64}$/;
const idempotencyKey = z.string().regex(IDEMPOTENCY_KEY);

/** Receive money from, or pay money to, a party: the two ledgers are TARGETS the database resolves in the company. */
export const moneyMovementSchema = z
  .object({ partyLedgerId: id, cashOrBankLedgerId: id, amount, date, narration, idempotencyKey })
  .superRefine((value, ctx) => {
    if (value.partyLedgerId.toLowerCase() === value.cashOrBankLedgerId.toLowerCase()) {
      ctx.addIssue({ code: "custom", path: ["accounts"], message: "same ledger" });
    }
  });

const FIELD_TOKENS: Readonly<Record<string, KgToken>> = {
  kind: "kg_invalid_party_kind",
  name: "kg_invalid_name",
  code: "kg_invalid_code",
  description: "kg_invalid_description",
  amount: "kg_invalid_amount",
  date: "kg_invalid_date",
  narration: "kg_invalid_narration",
  idempotencyKey: "kg_invalid_argument",
  // A malformed id names something that cannot exist.
  ledgerId: "kg_not_found",
  groupId: "kg_not_found",
  partyLedgerId: "kg_not_found",
  cashOrBankLedgerId: "kg_not_found",
};

/** Which fixed message to show for a failed validation: decided by the first offending field. */
export function tokenForInvalid(error: z.ZodError): KgToken {
  const field = error.issues[0]?.path[0];
  return (typeof field === "string" ? FIELD_TOKENS[field] : undefined) ?? "kg_invalid_argument";
}
