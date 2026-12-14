"use server";

import { redirect } from "next/navigation";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { createCompany, createCompanySchema } from "@/modules/companies";
import type { FormState } from "../_components/form-ui";

/**
 * Create a company. The browser supplies a name, a legal name, the financial-year start month and an optional books
 * begin date: NO tenant id, NO role, NO owner (the creator becomes the Owner inside the database function, from the
 * verified session). Every refusal returns a fixed message.
 */
export async function createCompanyAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const parsed = createCompanySchema.safeParse({
    name: formData.get("name"),
    legalName: formData.get("legalName") || undefined,
    fyStartMonth: formData.get("fyStartMonth"),
    booksBeginDate: formData.get("booksBeginDate") || undefined,
  });
  if (!parsed.success) return { error: "Check the company name (required) and the financial-year start month." };
  const result = await createCompany(user, parsed.data);
  if (!result.ok) return { error: result.error };
  redirect(`/companies/${result.value}`);
}
