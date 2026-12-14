"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { saveOpeningBalances } from "@/modules/opening-balances";
import type { OpeningActionState } from "./opening-model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* tenant-input review TIR-003 (the `companyId` argument bound by the page with `.bind(null, companyId)`) and TIR-004
 * (the financial year the person picked, `yearId`, is a TARGET chosen from a list this person could already see). The
 * company is only a selection HINT, verified by withTenant; the module resolves the year among the verified company's
 * own years and takes the voucher DATE from it on the server; the database functions re-check membership and the
 * permission (vouchers.create / vouchers.post). The browser sends no company, user or role id, and no date. The lines
 * are one-sided amounts as decimal STRINGS (never a JavaScript number), re-validated by the voucher module. */

function sectionPath(companyId: string): string {
  if (!UUID.test(companyId)) notFound();
  return `/companies/${companyId.toLowerCase()}/vouchers`;
}

/** The fixed message for a refusal, with a hint where the bare message does not say what to do. */
function explain(result: { token: string; error: string }): string {
  switch (result.token) {
    case "kg_conflict":
      return "Opening balances for this financial year have already been entered (perhaps a moment ago). Reload the page to see them.";
    case "kg_voucher_unbalanced":
      return "Total debits and total credits are not equal, so the opening balances were not posted. Nothing was saved: a difference is not accepted.";
    default:
      return result.error;
  }
}

/**
 * Save the opening balances as a draft or save and post them. `input` is `{ intent, yearId, lines, idempotencyKey }`.
 * On success the person goes back to the screen, which now shows the voucher that was created (a closed list of
 * notices, never text from the address). "Post" is one transaction: if posting is refused nothing is saved and the
 * entries on the screen stay as they were typed.
 */
export async function saveOpeningBalancesAction(companyId: string, input: unknown): Promise<OpeningActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const base = sectionPath(companyId);
  const result = await saveOpeningBalances(user, companyId, input);
  if (!result.ok) return { error: explain(result), token: result.token };
  revalidatePath(base);
  revalidatePath(`${base}/opening`);
  redirect(`${base}/opening?year=${result.value.yearId}&done=${result.value.status === "posted" ? "posted" : "saved"}`);
}
