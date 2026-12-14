import "server-only";
import type { z } from "zod";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { refused, type ActionResult } from "@/lib/kg-errors";
import type { Permission } from "@/lib/permissions";
import { readInCompany, writeInCompany, type CompanyContext } from "@/lib/tenant.server";
import {
  createGroupSchema,
  createLedgerSchema,
  setActiveSchema,
  tokenForInvalid,
  updateGroupSchema,
  updateLedgerSchema,
} from "./schemas";
import { isNature, type ChartGroup, type ChartLedger } from "./tree";

export {
  NATURES,
  NATURE_LABELS,
  buildTree,
  flattenTree,
  groupPaths,
  type ChartGroup,
  type ChartLedger,
  type GroupNode,
  type Nature,
} from "./tree";

/**
 * Chart of accounts (Phase 1B, D-051): account groups (a tree of one company) and the ledgers in them. STRUCTURE only:
 * no amount, balance or opening balance exists here (Q-017, CA-06); the starter list is PROVISIONAL (CA-05).
 *
 * Every write goes through a database function that re-checks membership and `accounts.manage` and takes the company
 * from the verified context. The `companyIdHint` is only a selection hint (TIR-002 / TIR-003); the ids of the group or
 * ledger a person picked are TARGETS that the database resolves inside the verified company.
 */
export interface ChartView {
  groups: ChartGroup[];
  ledgers: ChartLedger[];
  permissions: readonly Permission[];
}

/** The whole chart of a company (needs `accounts.view`); `null` = not found / not allowed (SD-12). */
export async function getChartView(user: VerifiedUser, companyIdHint: string): Promise<ChartView | null> {
  return readInCompany(user, companyIdHint, "accounts.view", async ({ tx, permissions }) => {
    const groups = await tx.$queryRaw<
      { id: string; parent_id: string | null; name: string; nature: string; is_active: boolean }[]
    >`
      SELECT id::text AS id, parent_id::text AS parent_id, name, nature, is_active
        FROM app.account_groups WHERE company_id = app.current_company_id()
       ORDER BY lower(name), id`;
    const ledgers = await tx.$queryRaw<
      {
        id: string;
        group_id: string;
        name: string;
        code: string | null;
        description: string | null;
        is_active: boolean;
      }[]
    >`
      SELECT id::text AS id, group_id::text AS group_id, name, code, description, is_active
        FROM app.ledgers WHERE company_id = app.current_company_id()
       ORDER BY lower(name), id`;
    return {
      groups: groups.flatMap((g) =>
        // The database CHECK guarantees a valid class; a row that somehow is not one is left out rather than guessed.
        isNature(g.nature)
          ? [{ id: g.id, parentId: g.parent_id, name: g.name, nature: g.nature, isActive: g.is_active }]
          : [],
      ),
      ledgers: ledgers.map((l) => ({
        id: l.id,
        groupId: l.group_id,
        name: l.name,
        code: l.code,
        description: l.description,
        isActive: l.is_active,
      })),
      permissions: [...permissions].sort(),
    };
  });
}

/**
 * Validates `raw` (a form's fields: unknown on purpose) and runs `fn` in the company as someone who may manage the
 * chart. A validation failure is a fixed message, never the validator's text.
 */
async function manage<S extends z.ZodType, T>(
  user: VerifiedUser,
  companyIdHint: string,
  schema: S,
  raw: unknown,
  fn: (tx: CompanyContext["tx"], input: z.output<S>) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return refused(tokenForInvalid(parsed.error));
  return writeInCompany(user, companyIdHint, "accounts.manage", ({ tx }) => fn(tx, parsed.data));
}

/** New group. With `parentId` the group takes the parent's class (any `nature` is ignored by the database unless it
 *  contradicts the parent); a top-level group needs a `nature`. Returns the new group's id. */
export async function createGroup(
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<string>> {
  return manage(user, companyIdHint, createGroupSchema, raw, async (tx, input) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT app.create_account_group(${input.name}::text, ${input.parentId}::uuid, ${input.nature}::text)::text AS id`;
    return rows[0]!.id;
  });
}

/** Rename and/or move a group (`parentId` null = top level). Cycles, a move across classes and protected groups are
 *  refused by the database. */
export async function updateGroup(user: VerifiedUser, companyIdHint: string, raw: unknown): Promise<ActionResult> {
  return manage(user, companyIdHint, updateGroupSchema, raw, async (tx, input) => {
    await tx.$executeRaw`SELECT app.update_account_group(${input.id}::uuid, ${input.name}::text, ${input.parentId}::uuid)`;
    return undefined;
  });
}

export async function setGroupActive(user: VerifiedUser, companyIdHint: string, raw: unknown): Promise<ActionResult> {
  return manage(user, companyIdHint, setActiveSchema, raw, async (tx, input) => {
    await tx.$executeRaw`SELECT app.set_account_group_active(${input.id}::uuid, ${input.active}::boolean)`;
    return undefined;
  });
}

/** New ledger in a group. Returns the new ledger's id. */
export async function createLedger(
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<string>> {
  return manage(user, companyIdHint, createLedgerSchema, raw, async (tx, input) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT app.create_ledger(${input.groupId}::uuid, ${input.name}::text, ${input.code}::text, ${input.description}::text)::text AS id`;
    return rows[0]!.id;
  });
}

/** Edit a ledger: name, code, description, and the group it is in (a move to another class is refused). */
export async function updateLedger(user: VerifiedUser, companyIdHint: string, raw: unknown): Promise<ActionResult> {
  return manage(user, companyIdHint, updateLedgerSchema, raw, async (tx, input) => {
    await tx.$executeRaw`
      SELECT app.update_ledger(${input.id}::uuid, ${input.groupId}::uuid, ${input.name}::text, ${input.code}::text, ${input.description}::text)`;
    return undefined;
  });
}

export async function setLedgerActive(user: VerifiedUser, companyIdHint: string, raw: unknown): Promise<ActionResult> {
  return manage(user, companyIdHint, setActiveSchema, raw, async (tx, input) => {
    await tx.$executeRaw`SELECT app.set_ledger_active(${input.id}::uuid, ${input.active}::boolean)`;
    return undefined;
  });
}

/** Loads the PROVISIONAL starter groups into an empty chart (CA-05: not reviewed by a Chartered Accountant). Returns
 *  how many groups were created; refused when the company already has any group or ledger. */
export async function applyStarterChart(user: VerifiedUser, companyIdHint: string): Promise<ActionResult<number>> {
  return writeInCompany(user, companyIdHint, "accounts.manage", async ({ tx }) => {
    const rows = await tx.$queryRaw<{ n: number }[]>`SELECT app.apply_starter_chart()::int AS n`;
    return rows[0]!.n;
  });
}
