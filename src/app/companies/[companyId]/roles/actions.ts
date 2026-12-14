"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { createCustomRole, roleInputSchema, updateCustomRole } from "@/modules/members";
import type { FormState } from "../../_components/form-ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* tenant-input review TIR-003 / TIR-004: `companyId` is a bound selection hint; `roleId` names the TARGET role. The
 * database re-verifies membership, `roles.manage`, that the role belongs to THIS company and is not a system
 * template, and that every permission is one the caller holds (no escalation). */
function parse(formData: FormData) {
  return roleInputSchema.safeParse({
    name: formData.get("name"),
    permissions: formData.getAll("permissions").map(String),
  });
}

export async function createRoleAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const parsed = parse(formData);
  if (!parsed.success)
    return { error: "Enter a role name (up to 60 characters) and choose permissions from the list." };
  const result = await createCustomRole(user, companyId, parsed.data);
  if (!result.ok) return { error: result.error };
  if (UUID.test(companyId)) revalidatePath(`/companies/${companyId.toLowerCase()}/roles`);
  return { error: null, message: "Role created." };
}

export async function updateRoleAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const parsed = parse(formData);
  if (!parsed.success)
    return { error: "Enter a role name (up to 60 characters) and choose permissions from the list." };
  const result = await updateCustomRole(user, companyId, String(formData.get("roleId")), parsed.data);
  if (!result.ok) return { error: result.error };
  if (UUID.test(companyId)) revalidatePath(`/companies/${companyId.toLowerCase()}/roles`);
  return { error: null, message: "Role saved." };
}
