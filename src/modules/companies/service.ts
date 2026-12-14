import "server-only";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { withUser } from "@/lib/db";
import type { Permission } from "@/lib/permissions";
import { readInCompany } from "@/lib/tenant.server";
import {
  getCompanyProfile,
  listCompaniesForCurrentUser,
  listCompanyMembers,
  type CompanyMember,
  type CompanyProfile,
  type CompanySummary,
} from "./repo";

export interface CompanyOverview {
  profile: CompanyProfile;
  /** The member list, only for holders of `members.view` (otherwise `null`: the database shows them nothing). */
  members: CompanyMember[] | null;
  /** What the signed-in user may do in this company (drives which links and forms the page shows). */
  permissions: readonly Permission[];
}

/** The companies the verified user actively belongs to. */
export async function listMyCompanies(user: VerifiedUser): Promise<CompanySummary[]> {
  return withUser(user, (tx) => listCompaniesForCurrentUser(tx));
}

/**
 * Profile (and member list, with `members.view`) of one company, or `null` when the user may not see it.
 *
 * `companyIdHint` comes from the URL and is only a SELECTION HINT (D-006): `withTenant` verifies an active
 * membership in the database before any company data is read. A company that does not exist, one the user does
 * not belong to, one where the role lacks `company.view`, and a malformed id are indistinguishable: all return
 * `null` (SD-12).
 */
export async function getCompanyOverview(user: VerifiedUser, companyIdHint: string): Promise<CompanyOverview | null> {
  return readInCompany(user, companyIdHint, "company.view", async ({ tx, companyId, permissions }) => {
    const profile = await getCompanyProfile(tx, companyId);
    if (!profile) return null;
    const members = permissions.has("members.view") ? await listCompanyMembers(tx, companyId) : null;
    return { profile, members, permissions: [...permissions].sort() };
  });
}
