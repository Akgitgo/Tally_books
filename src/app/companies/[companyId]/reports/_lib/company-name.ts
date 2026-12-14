import "server-only";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { getCompanyOverview } from "@/modules/companies";

/**
 * The company's name for the printed report header, or `null` when the signed-in member may not read the company
 * profile (then the printout simply has no company line). `companyId` is only a SELECTION HINT: the module verifies
 * membership and permission in the database, exactly as the report itself does (TIR-002).
 */
export async function getCompanyName(user: VerifiedUser, companyId: string): Promise<string | null> {
  const overview = await getCompanyOverview(user, companyId);
  return overview?.profile.name ?? null;
}
