"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import {
  applyStarterChart,
  createGroup,
  createLedger,
  setGroupActive,
  setLedgerActive,
  updateGroup,
  updateLedger,
} from "@/modules/accounts";
import type { ChartFormState } from "./chart-model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refresh = (companyId: string) => {
  if (UUID.test(companyId)) revalidatePath(`/companies/${companyId.toLowerCase()}/accounts`);
};

/* tenant-input review TIR-003 / TIR-004: `companyId` is bound by the page and is only a selection HINT, verified by
 * withTenant. `id`, `groupId` and `parentId` name the TARGET group or ledger (chosen from the list the person could
 * already see): never the actor, never the tenant. The database functions resolve them inside the verified company
 * ("not found" for anything of another company), re-check `accounts.manage` and refuse cycles and class changes. No
 * amount of any kind is read here. */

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

export async function createGroupAction(
  companyId: string,
  _previous: ChartFormState,
  formData: FormData,
): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = {
    name: text(formData, "name"),
    parentId: text(formData, "parentId"),
    nature: text(formData, "nature"),
  };
  const result = await createGroup(user, companyId, values);
  if (!result.ok) return { error: explain(result), values };
  refresh(companyId);
  return { error: null, message: `Group added: ${values.name.trim()}.` };
}

export async function updateGroupAction(
  companyId: string,
  _previous: ChartFormState,
  formData: FormData,
): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = { id: text(formData, "id"), name: text(formData, "name"), parentId: text(formData, "parentId") };
  const result = await updateGroup(user, companyId, values);
  if (!result.ok) return { error: explain(result), values };
  refresh(companyId);
  return { error: null, message: "Group saved." };
}

export async function setGroupActiveAction(
  companyId: string,
  _previous: ChartFormState,
  formData: FormData,
): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const active = text(formData, "active") === "true";
  const result = await setGroupActive(user, companyId, { id: text(formData, "id"), active });
  if (!result.ok) return { error: explain(result) };
  refresh(companyId);
  return { error: null, message: active ? "Group re-activated." : "Group deactivated." };
}

export async function createLedgerAction(
  companyId: string,
  _previous: ChartFormState,
  formData: FormData,
): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = {
    groupId: text(formData, "groupId"),
    name: text(formData, "name"),
    code: text(formData, "code"),
    description: text(formData, "description"),
  };
  const result = await createLedger(user, companyId, values);
  if (!result.ok) return { error: explain(result), values };
  refresh(companyId);
  return { error: null, message: `Ledger added: ${values.name.trim()}.` };
}

export async function updateLedgerAction(
  companyId: string,
  _previous: ChartFormState,
  formData: FormData,
): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const values = {
    id: text(formData, "id"),
    groupId: text(formData, "groupId"),
    name: text(formData, "name"),
    code: text(formData, "code"),
    description: text(formData, "description"),
  };
  const result = await updateLedger(user, companyId, values);
  if (!result.ok) return { error: explain(result), values };
  refresh(companyId);
  return { error: null, message: "Ledger saved." };
}

export async function setLedgerActiveAction(
  companyId: string,
  _previous: ChartFormState,
  formData: FormData,
): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const active = text(formData, "active") === "true";
  const result = await setLedgerActive(user, companyId, { id: text(formData, "id"), active });
  if (!result.ok) return { error: explain(result) };
  refresh(companyId);
  return { error: null, message: active ? "Ledger re-activated." : "Ledger deactivated." };
}

/** Takes only the bound `companyId`: the starter chart has no fields. */
export async function applyStarterChartAction(companyId: string): Promise<ChartFormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const result = await applyStarterChart(user, companyId);
  if (!result.ok) return { error: explain(result) };
  refresh(companyId);
  return {
    error: null,
    message: `Starter chart loaded: ${result.value} groups. It is provisional until your Chartered Accountant confirms it.`,
  };
}
