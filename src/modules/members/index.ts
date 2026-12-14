import "server-only";
import { z } from "zod";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { listCompanyMembers, type CompanyMember } from "@/modules/companies";
import type { ActionResult } from "@/lib/kg-errors";
import { PERMISSIONS, isPermission, type Permission } from "@/lib/permissions";
import { readInCompany, writeInCompany, type CompanyContext } from "@/lib/tenant.server";

export interface RoleSummary {
  id: string;
  name: string;
  isSystem: boolean;
  permissions: Permission[];
  /** How many memberships hold it (for the current company's view). */
  members: number;
}

export interface MembersView {
  members: CompanyMember[];
  roles: RoleSummary[];
  permissions: readonly Permission[];
  currentUserId: string;
}

async function loadRoles({ tx }: CompanyContext): Promise<RoleSummary[]> {
  const rows = await tx.$queryRaw<
    { id: string; name: string; is_system: boolean; permissions: string[]; members: number }[]
  >`
    SELECT r.id::text AS id, r.name, r.is_system, r.permissions,
           (SELECT count(*)::int FROM app.memberships m WHERE m.role_id = r.id AND m.company_id = app.current_company_id()) AS members
      FROM app.roles r
     ORDER BY r.is_system DESC, r.name`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isSystem: r.is_system,
    permissions: r.permissions.filter(isPermission),
    members: r.members,
  }));
}

/** Members + roles for the members page (needs `members.view`); `null` = not found / not allowed (SD-12). */
export async function getMembersView(user: VerifiedUser, companyIdHint: string): Promise<MembersView | null> {
  return readInCompany(user, companyIdHint, "members.view", async (ctx) => ({
    members: await listCompanyMembers(ctx.tx, ctx.companyId),
    roles: await loadRoles(ctx),
    permissions: [...ctx.permissions].sort(),
    currentUserId: ctx.user.id,
  }));
}

/** Roles and what each allows (needs `roles.view`). */
export async function getRolesView(
  user: VerifiedUser,
  companyIdHint: string,
): Promise<{ roles: RoleSummary[]; permissions: readonly Permission[] } | null> {
  return readInCompany(user, companyIdHint, "roles.view", async (ctx) => ({
    roles: await loadRoles(ctx),
    permissions: [...ctx.permissions].sort(),
  }));
}

const uuid = z.string().uuid();

/** `memberUserId` is the TARGET of the change (a hint from the member list, re-verified by the database: it must be a
 *  member of THIS company, the caller must hold members.manage and cover both roles). The actor is the verified user. */
export async function changeMemberRole(
  user: VerifiedUser,
  companyIdHint: string,
  memberUserId: string,
  roleId: string,
): Promise<ActionResult> {
  const input = z.object({ memberUserId: uuid, roleId: uuid }).safeParse({ memberUserId, roleId });
  if (!input.success) return { ok: false, token: "kg_not_found", error: "That item could not be found." };
  return writeInCompany(user, companyIdHint, "members.manage", async ({ tx }) => {
    await tx.$executeRaw`SELECT app.change_member_role(${input.data.memberUserId}::uuid, ${input.data.roleId}::uuid)`;
    return undefined;
  });
}

export async function setMemberStatus(
  user: VerifiedUser,
  companyIdHint: string,
  memberUserId: string,
  status: string,
): Promise<ActionResult> {
  const input = z
    .object({ memberUserId: uuid, status: z.enum(["active", "suspended"]) })
    .safeParse({ memberUserId, status });
  if (!input.success) return { ok: false, token: "kg_invalid_status", error: "That status is not allowed here." };
  return writeInCompany(user, companyIdHint, "members.manage", async ({ tx }) => {
    await tx.$executeRaw`SELECT app.set_member_status(${input.data.memberUserId}::uuid, ${input.data.status})`;
    return undefined;
  });
}

export const roleInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  permissions: z.array(z.string()).transform((list, ctx) => {
    const unique = [...new Set(list)];
    if (unique.some((p) => !isPermission(p))) ctx.addIssue({ code: "custom", message: "unknown permission" });
    return unique.filter(isPermission);
  }),
});

export async function createCustomRole(
  user: VerifiedUser,
  companyIdHint: string,
  input: z.infer<typeof roleInputSchema>,
): Promise<ActionResult<string>> {
  return writeInCompany(user, companyIdHint, "roles.manage", async ({ tx }) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT app.create_custom_role(${input.name}, ${input.permissions}::text[])::text AS id`;
    return rows[0]!.id;
  });
}

export async function updateCustomRole(
  user: VerifiedUser,
  companyIdHint: string,
  roleId: string,
  input: z.infer<typeof roleInputSchema>,
): Promise<ActionResult> {
  const id = uuid.safeParse(roleId);
  if (!id.success) return { ok: false, token: "kg_not_found", error: "That item could not be found." };
  return writeInCompany(user, companyIdHint, "roles.manage", async ({ tx }) => {
    await tx.$executeRaw`SELECT app.update_custom_role(${id.data}::uuid, ${input.name}, ${input.permissions}::text[])`;
    return undefined;
  });
}

export { PERMISSIONS };
