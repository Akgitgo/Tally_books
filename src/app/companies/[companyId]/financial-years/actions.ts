"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { createFinancialYear, createYearSchema, setFinancialYearStatus } from "@/modules/financial-years";
import type { FormState } from "../../_components/form-ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refresh = (companyId: string) => {
  if (UUID.test(companyId)) revalidatePath(`/companies/${companyId.toLowerCase()}/financial-years`);
};

/* tenant-input review TIR-003 / TIR-004: `companyId` is a bound selection hint (verified by withTenant); `yearId` names
 * the TARGET year and must belong to THIS company (the database function filters by the verified company). */

export async function createYearAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const parsed = createYearSchema.safeParse({
    label: formData.get("label"),
    startDate: formData.get("startDate"),
    endDate: formData.get("endDate"),
  });
  if (!parsed.success) return { error: "Enter a label and both dates." };
  const result = await createFinancialYear(user, companyId, parsed.data);
  if (!result.ok) return { error: result.error };
  refresh(companyId);
  return { error: null, message: "Financial year created." };
}

export async function setStatusAction(companyId: string, _p: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const status = String(formData.get("status"));
  const result = await setFinancialYearStatus(
    user,
    companyId,
    String(formData.get("yearId")),
    status,
    String(formData.get("reason") ?? ""),
  );
  if (!result.ok) return { error: result.error };
  refresh(companyId);
  return { error: null, message: status === "locked" ? "Financial year locked." : "Financial year re-opened." };
}
