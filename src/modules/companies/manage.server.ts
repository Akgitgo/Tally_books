import "server-only";
import { z } from "zod";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { withUser } from "@/lib/db";
import { kgTokenOf, refused, type ActionResult } from "@/lib/kg-errors";
import { writeInCompany } from "@/lib/tenant.server";

/** Input contract for creating a company. The browser supplies NO tenant id and NO role: the creator becomes the Owner
 *  inside `app.create_company()`, from the verified identity (D-006, D-040). */
export const createCompanySchema = z.object({
  name: z.string().trim().min(1).max(200),
  legalName: z.string().trim().max(200).optional(),
  fyStartMonth: z.coerce.number().int().min(1).max(12),
  booksBeginDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(200),
  legalName: z.string().trim().max(200).optional(),
});

/** Create a company and become its Owner (one transaction in the database). Returns the new company id. */
export async function createCompany(user: VerifiedUser, input: CreateCompanyInput): Promise<ActionResult<string>> {
  try {
    const id = await withUser(user, async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT app.create_company(${input.name}, ${input.legalName ?? null}, ${input.fyStartMonth}::int,
                                  ${input.booksBeginDate ?? null}::date)::text AS id`;
      return rows[0]!.id;
    });
    return { ok: true, value: id };
  } catch (error) {
    const token = kgTokenOf(error);
    if (token) return refused(token);
    throw error;
  }
}

/** Edit name and legal name (needs `company.update`; re-checked by the database). */
export async function updateCompanyProfile(
  user: VerifiedUser,
  companyIdHint: string,
  input: z.infer<typeof updateProfileSchema>,
): Promise<ActionResult> {
  return writeInCompany(user, companyIdHint, "company.update", async ({ tx }) => {
    await tx.$executeRaw`SELECT app.update_company_profile(${input.name}, ${input.legalName ?? null})`;
    return undefined;
  });
}
