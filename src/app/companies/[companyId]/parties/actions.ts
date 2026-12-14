"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import {
  createParty,
  isPartyKind,
  markAsParty,
  PARTY_KIND_LABELS,
  payMoney,
  receiveMoney,
  unmarkParty,
  VOUCHER_TYPE_NAMES,
  type MoneyDirection,
} from "@/modules/parties";
import { amountProblem, type PartyFormState } from "./party-model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refresh = (companyId: string, ledgerId?: string) => {
  if (!UUID.test(companyId)) return;
  const base = `/companies/${companyId.toLowerCase()}/parties`;
  revalidatePath(base);
  if (ledgerId && UUID.test(ledgerId)) revalidatePath(`${base}/${ledgerId.toLowerCase()}`);
};

/* tenant-input review TIR-003 / TIR-004: `companyId` is bound by the page and is only a selection HINT, verified by
 * withTenant. `ledgerId`, `partyLedgerId`, `cashOrBankLedgerId` and `groupId` name the TARGET party, account or group
 * (chosen from lists the person could already see): never the actor, never the tenant. The database functions resolve
 * them inside the verified company ("not found" for anything of another company) and re-check `accounts.manage` /
 * `vouchers.create` / `vouchers.post`. The amount is read as TEXT and is never turned into a JavaScript number. */

const text = (formData: FormData, key: string): string => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

/** The fixed message for a refusal; a name or code clash gets a hint, because "conflicts" alone does not say what to do. */
function explain(result: { token: string; error: string }): string {
  return result.token === "kg_conflict"
    ? `${result.error} Use a name or code that is not taken yet (capital letters do not make a name different).`
    : result.error;
}

export async function createPartyAction(
  companyId: string,
  _previous: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = {
    kind: text(formData, "kind"),
    name: text(formData, "name"),
    code: text(formData, "code"),
    description: text(formData, "description"),
    groupId: text(formData, "groupId"),
  };
  const result = await createParty(user, companyId, values);
  if (!result.ok) return { error: explain(result), token: result.token };
  refresh(companyId);
  const kind = isPartyKind(values.kind) ? PARTY_KIND_LABELS[values.kind] : "Party";
  return { error: null, message: `${kind} added: ${values.name.trim()}.`, createdId: result.value };
}

export async function markPartyAction(
  companyId: string,
  _previous: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = { ledgerId: text(formData, "ledgerId"), kind: text(formData, "kind") };
  const result = await markAsParty(user, companyId, values);
  if (!result.ok) return { error: explain(result), token: result.token };
  refresh(companyId, values.ledgerId);
  const kind = isPartyKind(values.kind) ? PARTY_KIND_LABELS[values.kind].toLowerCase() : "party";
  return { error: null, message: `The ledger is now listed as a ${kind}. Nothing changes in your books.` };
}

/** Removes the marker and goes back to the list: the ledger, its balance and its postings are not touched. */
export async function unmarkPartyAction(
  companyId: string,
  _previous: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const ledgerId = text(formData, "ledgerId");
  const result = await unmarkParty(user, companyId, { ledgerId });
  if (!result.ok) return { error: explain(result), token: result.token };
  refresh(companyId, ledgerId);
  // `companyId` was verified as a UUID by `refresh` only for revalidation: check it again before building a path.
  redirect(UUID.test(companyId) ? `/companies/${companyId.toLowerCase()}/parties?notice=unmarked` : "/companies");
}

async function runMovement(direction: MoneyDirection, companyId: string, formData: FormData): Promise<PartyFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = {
    partyLedgerId: text(formData, "partyLedgerId"),
    cashOrBankLedgerId: text(formData, "cashOrBankLedgerId"),
    amount: text(formData, "amount"),
    date: text(formData, "date"),
    narration: text(formData, "narration"),
    idempotencyKey: text(formData, "idempotencyKey"),
  };
  const result = await (direction === "receive" ? receiveMoney : payMoney)(user, companyId, values);
  if (!result.ok) {
    // The module's amount message is about debits and credits; the form's own message says what to fix.
    const error =
      result.token === "kg_invalid_amount"
        ? (amountProblem(values.amount) ?? result.error)
        : result.token === "kg_conflict"
          ? `${result.error} Reload the page and try again.`
          : result.error;
    return { error, token: result.token };
  }
  refresh(companyId, values.partyLedgerId);
  const label = VOUCHER_TYPE_NAMES[result.value.voucherType] ?? "Voucher";
  const { voucherId, number } = result.value;
  return {
    error: null,
    message: number ? `${label} ${number} posted.` : "Saved as draft: someone with posting rights must post it.",
    done: { voucherId, number, label },
  };
}

/** Receive money from a party: a Receipt voucher, posted at once when the person may post, else saved as a draft. */
export async function receiveMoneyAction(
  companyId: string,
  _previous: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  return runMovement("receive", companyId, formData);
}

/** Pay money to a party: a Payment voucher, with the same rules. */
export async function payMoneyAction(
  companyId: string,
  _previous: PartyFormState,
  formData: FormData,
): Promise<PartyFormState> {
  return runMovement("pay", companyId, formData);
}
