/**
 * The permission catalogue and the system role templates (D-040). Plain data, usable on the server, in tests and
 * (read-only) by UI code. It MIRRORS `app.permission_catalogue()` and the six system roles inserted by the
 * migration `20261129000000_audit_and_permissions`: `tests/db/permissions-catalogue.test.ts` fails when they differ.
 *
 * PROVISIONAL (owner to review): these are authorisation choices, not accounting rules. Phase 1B/1C add
 * permissions (ledgers, vouchers, posting) by extending BOTH this file and a migration.
 *
 * The database re-checks every permission inside the write functions; this file is for presentation and for
 * early, friendly refusals in the service layer. It is never the only guard.
 */
export const PERMISSIONS = [
  "accounts.manage",
  "accounts.view",
  "audit.view",
  "company.update",
  "company.view",
  "fy.manage",
  "fy.unlock",
  "fy.view",
  "members.invite",
  "members.manage",
  "members.view",
  "roles.manage",
  "roles.view",
  "vouchers.create",
  "vouchers.post",
  "vouchers.reverse",
  "vouchers.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Readonly<Record<Permission, string>> = {
  "accounts.manage": "Create and edit account groups and ledgers",
  "accounts.view": "View the chart of accounts",
  "audit.view": "View the audit log",
  "company.update": "Edit the company profile",
  "company.view": "View the company profile",
  "fy.manage": "Create and lock financial years",
  "fy.unlock": "Re-open a locked financial year",
  "fy.view": "View financial years",
  "members.invite": "Invite people and revoke invitations",
  "members.manage": "Change members' roles; suspend and reactivate members",
  "members.view": "View the member list",
  "roles.manage": "Create and edit custom roles",
  "roles.view": "View roles and their permissions",
  "vouchers.create": "Create, edit and discard draft vouchers",
  "vouchers.post": "Post vouchers to the books",
  "vouchers.reverse": "Reverse posted vouchers",
  "vouchers.view": "View vouchers",
};

export const SYSTEM_ROLE_NAMES = ["Owner", "Admin", "Accountant", "Data Entry", "Viewer", "Auditor"] as const;
export type SystemRoleName = (typeof SYSTEM_ROLE_NAMES)[number];

export const SYSTEM_ROLES: Readonly<Record<SystemRoleName, readonly Permission[]>> = {
  Owner: PERMISSIONS,
  Admin: PERMISSIONS.filter((p) => p !== "fy.unlock"),
  Accountant: [
    "accounts.manage",
    "accounts.view",
    "company.view",
    "fy.view",
    "members.view",
    "roles.view",
    "vouchers.create",
    "vouchers.post",
    "vouchers.reverse",
    "vouchers.view",
  ],
  // Maker/checker (provisional, CA-09): Data Entry prepares drafts, somebody else posts them.
  "Data Entry": ["accounts.view", "company.view", "fy.view", "vouchers.create", "vouchers.view"],
  Viewer: ["accounts.view", "company.view", "fy.view", "members.view", "vouchers.view"],
  Auditor: ["accounts.view", "audit.view", "company.view", "fy.view", "members.view", "roles.view", "vouchers.view"],
};

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

/** True when `held` contains every permission in `wanted` (the non-escalation rule, mirrored from the database). */
export function covers(held: readonly string[], wanted: readonly string[]): boolean {
  return wanted.every((p) => held.includes(p));
}
