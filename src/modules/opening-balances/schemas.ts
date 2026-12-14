import { z } from "zod";
import type { KgToken } from "@/lib/kg-errors";
import { MAX_OPENING_LINES } from "./model";

/**
 * Input of the "Save draft" / "Save and post" actions of the opening-balances screen. The browser sends the financial
 * year it picked (a TARGET id that the server resolves among the company's own years: the voucher DATE is taken from
 * that year on the server, never from the browser), the one-sided lines it filled and an idempotency key. It never
 * sends a company, user or role id. The amounts are checked again, exactly, by the voucher module that saves them.
 */
const idempotencyKey = z.preprocess(
  (v) => (v === "" || v === undefined ? null : v),
  z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .nullable(),
);

export const saveOpeningSchema = z.object({
  intent: z.enum(["save", "post"]),
  yearId: z.string().uuid(),
  lines: z
    .array(
      z.object({
        ledgerId: z.string().uuid(),
        side: z.enum(["debit", "credit"]),
        amount: z.string().min(1).max(40),
      }),
    )
    .max(MAX_OPENING_LINES),
  idempotencyKey,
});
export type SaveOpeningInput = z.output<typeof saveOpeningSchema>;

/** Which fixed message to show for a failed validation, decided by the first offending field. */
export function tokenForInvalidOpening(error: z.ZodError): KgToken {
  const field = error.issues[0]?.path[0];
  if (field === "lines") return "kg_invalid_lines";
  if (field === "yearId") return "kg_not_found";
  return "kg_invalid_argument";
}
