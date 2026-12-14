"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import {
  createReplacementDraft,
  discardDraft,
  isDisplayVoucherType,
  postVoucher,
  reverseVoucher,
  saveAndPost,
  saveDraft,
  setNumberFormat,
  VOUCHER_TYPE_LABELS,
} from "@/modules/vouchers";
import type { VoucherActionState } from "./entry-model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* tenant-input review TIR-003 / TIR-004: `companyId` is bound by the page and is only a selection HINT, verified by
 * withTenant. `voucherId` names the TARGET voucher, picked from a page the person could already open: never the actor,
 * never the tenant. The database functions resolve it inside the verified company ("not found" for anything of another
 * company) and re-check the permission (vouchers.create / .post / .reverse, company.update). The form fields (date,
 * narration, lines, reason, numbering) are validated by Zod in the module; amounts are decimal STRINGS and are never
 * turned into a JavaScript number. */

/** The page of the vouchers section for a company id that is a UUID (it is also verified by the database). */
function sectionPath(companyId: string): string {
  if (!UUID.test(companyId)) notFound();
  return `/companies/${companyId.toLowerCase()}/vouchers`;
}

function refresh(companyId: string, voucherId?: string): void {
  const base = sectionPath(companyId);
  revalidatePath(base);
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

const failure = (result: { token: string; error: string }): VoucherActionState => ({
  error: explain(result),
  token: result.token,
});

/**
 * Save a draft ("save") or save and post it ("post"). `input` is the whole form as typed objects (never a company or
 * user id). A new voucher goes on to its own page; an existing draft stays in the editor with a confirmation. "Post"
 * is one transaction: if posting is refused nothing is saved and the form stays as the person typed it.
 */
export async function saveVoucherAction(
  companyId: string,
  intent: "save" | "post",
  input: unknown,
): Promise<VoucherActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const existed = typeof fieldsOf(input).id === "string" && fieldsOf(input).id !== "";
  const base = sectionPath(companyId);
  if (intent === "post") {
    const result = await saveAndPost(user, companyId, input);
    if (!result.ok) return failure(result);
    refresh(companyId, result.value.id);
    redirect(`${base}/${result.value.id}?notice=posted`);
  }
  const result = await saveDraft(user, companyId, input);
  if (!result.ok) return failure(result);
  refresh(companyId, result.value);
  if (existed) return { error: null, message: "Draft saved." };
  redirect(`${base}/${result.value}?notice=saved`);
}

export async function discardVoucherAction(companyId: string, voucherId: string): Promise<VoucherActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await discardDraft(user, companyId, { id: voucherId });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}?notice=discarded`);
}

/** Posts a draft as it is (for a person who may post but not edit). The form carries no fields. */
export async function postDraftAction(companyId: string, voucherId: string): Promise<VoucherActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await postVoucher(user, companyId, { id: voucherId });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}/${voucherId.toLowerCase()}?notice=posted`);
}

/** Reverse a posted voucher: `input` is `{ reason, date }`; the voucher is the bound target. */
export async function reverseVoucherAction(
  companyId: string,
  voucherId: string,
  input: unknown,
): Promise<VoucherActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const fields = fieldsOf(input);
  const result = await reverseVoucher(user, companyId, { id: voucherId, reason: fields.reason, date: fields.date });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}/${voucherId.toLowerCase()}?notice=reversed`);
}

/** The second step of a correction: a draft pre-filled from the reversed voucher, opened for editing. */
export async function createReplacementAction(companyId: string, voucherId: string): Promise<VoucherActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await createReplacementDraft(user, companyId, { id: voucherId });
  if (!result.ok) return failure(result);
  refresh(companyId, voucherId);
  redirect(`${sectionPath(companyId)}/${result.value}?notice=replacement`);
}

/** Numbering of one voucher type (PROVISIONAL): `input` is `{ type, prefix, minDigits }`. */
export async function setNumberFormatAction(companyId: string, input: unknown): Promise<VoucherActionState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const fields = fieldsOf(input);
  const result = await setNumberFormat(user, companyId, fields);
  if (!result.ok) return failure(result);
  refresh(companyId);
  const label = isDisplayVoucherType(fields.type) ? VOUCHER_TYPE_LABELS[fields.type] : "Voucher";
  return {
    error: null,
    message: `${label} numbering saved. It applies to numbers given from now on; numbers already given never change.`,
  };
}
