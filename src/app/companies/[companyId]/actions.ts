"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { updateCompanyProfile, updateProfileSchema } from "@/modules/companies";
import type { FormState } from "../_components/form-ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `companyId` is bound by the page (tenant-input review TIR-003): a selection HINT that `withTenant` verifies against
 * an active membership in the database, and that the database function re-verifies with the permission.
 */
export async function updateProfileAction(
  companyId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const parsed = updateProfileSchema.safeParse({
    name: formData.get("name"),
    legalName: formData.get("legalName") || undefined,
  });
  if (!parsed.success) return { error: "Enter a company name of up to 200 characters." };
  const result = await updateCompanyProfile(user, companyId, parsed.data);
  if (!result.ok) return { error: result.error };
  if (UUID.test(companyId)) revalidatePath(`/companies/${companyId.toLowerCase()}`);
  return { error: null, message: "Profile saved." };
}
