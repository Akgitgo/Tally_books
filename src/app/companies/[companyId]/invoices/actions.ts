"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { createRoundOffLedger, saveAndPostInvoice, saveInvoiceDraft, setRoundOffLedger } from "@/modules/invoices";
import { createReplacementDraft, discardDraft, postVoucher, reverseVoucher } from "@/modules/vouchers";
import type { InvoiceActionState } from "./invoice-model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* tenant-input review TIR-003 / TIR-004: `companyId` is bound by the page and is only a selection HINT, verified by
 * withTenant. `voucherId` names the TARGET invoice, picked from a page the person could already open: never the actor,
 * never the tenant. `partyId`, line `ledgerId`s, `ledgerId` and `groupId` are the rows the person picked from lists of
 * their own company. The database functions resolve every one of them inside the verified company ("not found" for
 * anything of another company) and re-check the permission (vouchers.create / .post / .reverse, company.update,
 * accounts.manage). The form fields (dates, party reference, notes, lines, reason) are validated by Zod in the modules;
 * quantities, rates and amounts are decimal STRINGS and are never turned into a JavaScript number. */

/** The invoices section of a company id that is a UUID (it is also verified by the database). */
function sectionPath(companyId: string): string {
  if (!UUID.test(companyId)) notFound();
  return `/companies/${companyId.toLowerCase()}/invoices`;
}

function refresh(companyId: string, voucherId?: string): void {
  const base = sectionPath(companyId);
  revalidatePath(base);
  revalidatePath(`${base}/settings`);
  if (voucherId && UUID.test(voucherId)) revalidatePath(`${base}/${voucherId.toLowerCase()}`);
}

const fieldsOf = (input: unknown): Record<string, unknown> =>
  typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};

/** The fixed message for a refusal, with a hint where the bare message does not say what to do. */
function explain(result: { token: string; error: string }): string {
  switch (result.token) {
    case "kg_reason_required":
      return "Enter a reason of at least 5 characters (at most 500) without control characters.";
    case "kg_conflict":
      return `${result.error} If you recently changed a numbering prefix, the next number may already be taken: choose a different prefix.`;
    default:
      return result.error;
  }
}

const failure = (result: { token: string; error: string }): InvoiceActionState => ({
  error: explain(result),
  token: result.token,
});

/**
 * Save a draft ("save") or save and post it ("post"). `input` is the whole form as typed objects (never a company or
 * user id). A new document goes on to its own page; an existing draft stays in the editor with a confirmation. "Post" is
 * one transaction: if posting is refused nothing is saved and the form stays as the person typed it.
 */
export async function saveInvoiceAction(
  companyId: string,
  intent: "save" | "post",
  input: unknown,
): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const existed = typeof fieldsOf(input).id === "string" && fieldsOf(input).id !== "";
  const base = sectionPath(companyId);
  if (intent === "post") {
    const result = await saveAndPostInvoice(user, companyId, input);
    if (!result.ok) return failure(result);
    refresh(companyId, result.value.id);
    redirect(`${base}/${result.value.id}?notice=posted`);
  }
  const result = await saveInvoiceDraft(user, companyId, input);
  if (!result.ok) return failure(result);
  refresh(companyId, result.value);
  if (existed) return { error: null, message: "Draft saved." };
  redirect(`${base}/${result.value}?notice=saved`);
}

export async function discardInvoiceAction(companyId: string, voucherId: string): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await discardDraft(user, companyId, { id: voucherId });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}?notice=discarded`);
}

/** Posts a draft as it is (for a person who may post but not edit). The form carries no fields. */
export async function postInvoiceDraftAction(companyId: string, voucherId: string): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await postVoucher(user, companyId, { id: voucherId });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}/${voucherId.toLowerCase()}?notice=posted`);
}

/** Reverse a posted invoice: `input` is `{ reason, date }`; the invoice is the bound target. */
export async function reverseInvoiceAction(
  companyId: string,
  voucherId: string,
  input: unknown,
): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const fields = fieldsOf(input);
  const result = await reverseVoucher(user, companyId, { id: voucherId, reason: fields.reason, date: fields.date });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}/${voucherId.toLowerCase()}?notice=reversed`);
}

/** The second step of a correction: an invoice draft pre-filled from the reversed one, opened for editing. */
export async function createInvoiceReplacementAction(
  companyId: string,
  voucherId: string,
): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await createReplacementDraft(user, companyId, { id: voucherId });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}/${result.value}?notice=replacement`);
}

/** Choose the company's Round Off ledger: `input` is `{ ledgerId }` (needs `company.update`). */
export async function setRoundOffLedgerAction(companyId: string, input: unknown): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await setRoundOffLedger(user, companyId, { ledgerId: fieldsOf(input).ledgerId });
  if (!result.ok) return failure(result);
  refresh(companyId);
  return { error: null, message: "Round Off ledger chosen. It is used from the next time an invoice is saved." };
}

/** Create a ledger named "Round Off" in the group the person picked and make it the company's: `input` is `{ groupId }`. */
export async function createRoundOffLedgerAction(companyId: string, input: unknown): Promise<InvoiceActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await createRoundOffLedger(user, companyId, { groupId: fieldsOf(input).groupId });
  if (!result.ok) return failure(result);
  refresh(companyId);
  return { error: null, message: "Round Off ledger created and chosen. You can now save invoices that need rounding." };
}
