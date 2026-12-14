import "server-only";
import type { Tx } from "@/lib/db";

/**
 * Companies repository (D-001: modules own their data access). Every function takes the transaction that
 * `withUser()` / `withTenant()` opened, so row-level security and the tenant context are already in force; none
 * of them takes or trusts a user id. All SQL is parameterised tagged-template SQL (no `$queryRawUnsafe`).
 */
export interface CompanySummary {
  id: string;
  name: string;
  legalName: string | null;
  /** The user's role name where visible to a user-scoped context (system roles); null otherwise. */
  role: string | null;
  /** The user's role here needs two-step verification (D-048). */
  requiresMfa: boolean;
}

export interface CompanyProfile {
  id: string;
  name: string;
  legalName: string | null;
  baseCurrency: string;
  fyStartMonth: number;
  booksBeginDate: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface CompanyMember {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string | null;
  role: string | null;
  status: "invited" | "active" | "suspended";
}

/** Companies where the CURRENT user (transaction context) has an ACTIVE membership. */
export async function listCompaniesForCurrentUser(tx: Tx): Promise<CompanySummary[]> {
  const rows = await tx.$queryRaw<
    { id: string; name: string; legal_name: string | null; role_name: string | null; requires_mfa: boolean | null }[]
  >`
    SELECT c.id::text AS id, c.name, c.legal_name, r.name AS role_name, r.requires_mfa
      FROM app.companies c
      JOIN app.memberships m ON m.company_id = c.id AND m.user_id = app.current_user_id() AND m.status = 'active'
      LEFT JOIN app.roles r ON r.id = m.role_id
     ORDER BY c.name, c.id`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    legalName: r.legal_name,
    role: r.role_name,
    requiresMfa: r.requires_mfa === true,
  }));
}

export async function getCompanyProfile(tx: Tx, companyId: string): Promise<CompanyProfile | null> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      name: string;
      legal_name: string | null;
      base_currency: string;
      fy_start_month: number;
      books_begin_date: string | null;
      is_active: boolean;
      created_at: string;
    }[]
  >`
    SELECT id::text AS id, name, legal_name, base_currency, fy_start_month::int AS fy_start_month,
           books_begin_date::text AS books_begin_date, is_active,
           to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
      FROM app.companies WHERE id = ${companyId}::uuid`;
  const r = rows[0];
  return r
    ? {
        id: r.id,
        name: r.name,
        legalName: r.legal_name,
        baseCurrency: r.base_currency,
        fyStartMonth: r.fy_start_month,
        booksBeginDate: r.books_begin_date,
        isActive: r.is_active,
        createdAt: r.created_at,
      }
    : null;
}

/** Members of the selected company (all statuses), visible only to an active member (policy + context). */
export async function listCompanyMembers(tx: Tx, companyId: string): Promise<CompanyMember[]> {
  const rows = await tx.$queryRaw<
    {
      membership_id: string;
      user_id: string;
      email: string;
      full_name: string | null;
      role_name: string | null;
      status: CompanyMember["status"];
    }[]
  >`
    SELECT m.id::text AS membership_id, u.id::text AS user_id, u.email, u.full_name, r.name AS role_name, m.status
      FROM app.memberships m
      JOIN app.users u ON u.id = m.user_id
      LEFT JOIN app.roles r ON r.id = m.role_id
     WHERE m.company_id = ${companyId}::uuid
     ORDER BY CASE m.status WHEN 'active' THEN 0 WHEN 'invited' THEN 1 ELSE 2 END, u.email`;
  return rows.map((r) => ({
    membershipId: r.membership_id,
    userId: r.user_id,
    email: r.email,
    fullName: r.full_name,
    role: r.role_name,
    status: r.status,
  }));
}
