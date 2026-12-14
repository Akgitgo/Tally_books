import "server-only";
import type { z } from "zod";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { refused, type ActionResult, type KgToken } from "@/lib/kg-errors";
import type { Permission } from "@/lib/permissions";
import { readInCompany, writeInCompany, type CompanyContext } from "@/lib/tenant.server";
import { buildTree, flattenTree, groupPaths, NATURES, type ChartGroup } from "@/modules/accounts";
import {
  cashOrBankChoices,
  defaultPartyGroupId,
  filterParties,
  isPartyKind,
  matchesMovement,
  partyTotals,
  sideOfSign,
  unmarkedLedgerChoices,
  VOUCHER_TYPE_NAMES,
  VOUCHER_TYPE_OF,
  type AccountChoice,
  type BalanceSide,
  type GroupChoice,
  type LedgerRef,
  type MoneyDirection,
  type PartyFilter,
  type PartyKind,
  type PartyRow,
} from "./model";
import { createPartySchema, markPartySchema, moneyMovementSchema, partyTargetSchema, tokenForInvalid } from "./schemas";

export {
  balanceLabel,
  cashOrBankChoices,
  defaultNarration,
  defaultPartyGroupId,
  filterParties,
  isDirection,
  isPartyKind,
  PARTY_KIND_LABELS,
  PARTY_KINDS,
  parseFilter,
  partyTotals,
  readableDate,
  todayInIndia,
  VOUCHER_TYPE_NAMES,
  VOUCHER_TYPE_OF,
  type AccountChoice,
  type BalanceSide,
  type GroupChoice,
  type MoneyDirection,
  type PartyFilter,
  type PartyKind,
  type PartyRow,
} from "./model";

/**
 * Parties (D-054): a party is an ordinary LEDGER marked as a customer or a supplier (`ledgers.party_kind`). Marking
 * changes no accounting: a balance is `sum(debit) - sum(credit)` over the ledger's POSTED lines (INV-02, INV-09: drafts
 * never count), and receiving or paying money creates an ordinary Receipt or Payment voucher through the posting
 * engine's own functions in the SAME transaction (`save_voucher_draft`, then `post_voucher` for someone who may post).
 *
 * `companyIdHint` is only a selection hint (TIR-002 / TIR-003); the ids of the ledgers a person picked are TARGETS that
 * the database resolves inside the verified company (TIR-004). Balances and postings are voucher data: they are read
 * only for holders of `vouchers.view`. Amounts are decimal STRINGS from the database to the screen and back.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How many recent postings the party page shows. */
export const RECENT_POSTINGS = 20;

type Tx = CompanyContext["tx"];

interface Chart {
  groups: GroupChoice[];
  ledgers: LedgerRef[];
}

/** The groups (in tree order, with their paths) and every ledger of the company. */
async function loadChart(tx: Tx): Promise<Chart> {
  const groupRows = await tx.$queryRaw<
    { id: string; parent_id: string | null; name: string; nature: string; is_active: boolean }[]
  >`
    SELECT id::text AS id, parent_id::text AS parent_id, name, nature, is_active
      FROM app.account_groups WHERE company_id = app.current_company_id()
     ORDER BY lower(name), id`;
  const chartGroups: ChartGroup[] = groupRows.flatMap((g) =>
    // The database CHECK guarantees a valid class; a row that somehow is not one is left out rather than guessed.
    (NATURES as readonly string[]).includes(g.nature)
      ? [
          {
            id: g.id,
            parentId: g.parent_id,
            name: g.name,
            nature: g.nature as ChartGroup["nature"],
            isActive: g.is_active,
          },
        ]
      : [],
  );
  const paths = groupPaths(chartGroups);
  const groups = flattenTree(buildTree(chartGroups, [])).map((g) => ({
    id: g.id,
    name: g.name,
    nature: g.nature,
    isActive: g.isActive,
    path: paths.get(g.id) ?? g.name,
  }));
  const ledgerRows = await tx.$queryRaw<
    { id: string; group_id: string; name: string; code: string | null; is_active: boolean; party_kind: string | null }[]
  >`
    SELECT id::text AS id, group_id::text AS group_id, name, code, is_active, party_kind
      FROM app.ledgers WHERE company_id = app.current_company_id()
     ORDER BY lower(name), id`;
  const ledgers = ledgerRows.map((l) => ({
    id: l.id,
    groupId: l.group_id,
    name: l.name,
    code: l.code,
    isActive: l.is_active,
    partyKind: isPartyKind(l.party_kind) ? l.party_kind : null,
  }));
  return { groups, ledgers };
}

/**
 * The balances of the party ledgers (or of one ledger): `abs(sum(debit) - sum(credit))` over POSTED lines only, as a
 * two-decimal string, with the sign of the difference (1 debit, -1 credit, 0 settled). Computed in SQL; never a JS
 * number. A ledger without posted lines has no row (it is settled).
 */
async function loadBalances(
  tx: Tx,
  onlyLedgerId: string | null,
): Promise<Map<string, { amount: string; side: BalanceSide }>> {
  const rows = await tx.$queryRaw<{ ledger_id: string; amount: string; sign: number }[]>`
    SELECT t.ledger_id::text AS ledger_id, abs(t.net)::numeric(18,2)::text AS amount, sign(t.net)::int AS sign
      FROM (SELECT vl.ledger_id, sum(vl.debit) - sum(vl.credit) AS net
              FROM app.voucher_lines vl
              JOIN app.vouchers v ON v.company_id = vl.company_id AND v.id = vl.voucher_id
             WHERE vl.company_id = app.current_company_id() AND v.status = 'posted'
               AND vl.ledger_id IN (SELECT l.id FROM app.ledgers l
                                     WHERE l.company_id = app.current_company_id() AND l.party_kind IS NOT NULL
                                       AND (${onlyLedgerId}::uuid IS NULL OR l.id = ${onlyLedgerId}::uuid))
             GROUP BY vl.ledger_id) t`;
  return new Map(rows.map((r) => [r.ledger_id, { amount: r.amount, side: sideOfSign(r.sign) }]));
}

// ---------------------------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------------------------

export interface PartiesView {
  filter: PartyFilter;
  /** The parties of the chosen filter. */
  parties: PartyRow[];
  counts: { all: number; customer: number; supplier: number };
  /** Over ALL parties, whatever the filter; `null` without `vouchers.view` (balances are hidden). */
  totals: { toReceive: string; toPay: string } | null;
  permissions: readonly Permission[];
  /** Only for `accounts.manage`: the active groups of the chart and the ledgers that could become parties. */
  groups: GroupChoice[];
  defaultGroups: { customer: string | null; supplier: string | null };
  unmarkedLedgers: AccountChoice[];
}

/** The customers and suppliers of a company (needs `accounts.view`); `null` = not found / not allowed (SD-12). */
export async function getPartiesView(
  user: VerifiedUser,
  companyIdHint: string,
  options: { kind?: PartyKind | null } = {},
): Promise<PartiesView | null> {
  const filter: PartyFilter = options.kind ?? "all";
  return readInCompany(user, companyIdHint, "accounts.view", async ({ tx, permissions }) => {
    const canSeeBalances = permissions.has("vouchers.view");
    const canManage = permissions.has("accounts.manage");
    const chart = await loadChart(tx);
    const balances = canSeeBalances
      ? await loadBalances(tx, null)
      : new Map<string, { amount: string; side: BalanceSide }>();
    const all: PartyRow[] = chart.ledgers.flatMap((l) =>
      l.partyKind
        ? [
            {
              id: l.id,
              name: l.name,
              code: l.code,
              kind: l.partyKind,
              isActive: l.isActive,
              balance: canSeeBalances ? (balances.get(l.id)?.amount ?? "0.00") : null,
              side: canSeeBalances ? (balances.get(l.id)?.side ?? "zero") : null,
            },
          ]
        : [],
    );
    const activeGroups = chart.groups.filter((g) => g.isActive);
    return {
      filter,
      parties: filterParties(all, filter),
      counts: {
        all: all.length,
        customer: all.filter((p) => p.kind === "customer" && p.isActive).length,
        supplier: all.filter((p) => p.kind === "supplier" && p.isActive).length,
      },
      totals: canSeeBalances ? partyTotals(all) : null,
      permissions: [...permissions].sort(),
      groups: canManage ? activeGroups : [],
      defaultGroups: {
        customer: defaultPartyGroupId(activeGroups, "customer"),
        supplier: defaultPartyGroupId(activeGroups, "supplier"),
      },
      unmarkedLedgers: canManage ? unmarkedLedgerChoices(chart.ledgers, chart.groups) : [],
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// One party
// ---------------------------------------------------------------------------------------------------------------------

export interface PartyPosting {
  voucherId: string;
  /** "2026-04-15" */
  date: string;
  /** receipt | payment | contra | journal */
  type: string;
  typeLabel: string;
  number: string;
  narration: string | null;
  debit: string;
  credit: string;
}

export interface PartyView {
  party: {
    id: string;
    name: string;
    code: string | null;
    description: string | null;
    kind: PartyKind;
    isActive: boolean;
    groupPath: string;
  };
  /** `null` without `vouchers.view`. */
  balance: { amount: string; side: BalanceSide } | null;
  /** The last posted lines of the ledger, newest first; `null` without `vouchers.view`. */
  postings: PartyPosting[] | null;
  /** Active asset ledgers for the Receive / Pay forms; empty unless the caller holds `vouchers.create`. */
  cashOrBank: AccountChoice[];
  permissions: readonly Permission[];
}

/** One party (needs `accounts.view`); `null` = malformed id, not found, not a party, or not allowed (SD-12). */
export async function getPartyView(
  user: VerifiedUser,
  companyIdHint: string,
  ledgerId: string,
): Promise<PartyView | null> {
  if (!UUID.test(ledgerId)) return null;
  return readInCompany(user, companyIdHint, "accounts.view", async ({ tx, permissions }) => {
    const rows = await tx.$queryRaw<
      {
        id: string;
        name: string;
        code: string | null;
        description: string | null;
        party_kind: string | null;
        is_active: boolean;
        group_id: string;
      }[]
    >`
      SELECT l.id::text AS id, l.name, l.code, l.description, l.party_kind, l.is_active, l.group_id::text AS group_id
        FROM app.ledgers l WHERE l.id = ${ledgerId}::uuid AND l.company_id = app.current_company_id()`;
    const row = rows[0];
    if (!row || !isPartyKind(row.party_kind)) return null;
    const kind = row.party_kind;
    const canSeeVouchers = permissions.has("vouchers.view");
    const chart = await loadChart(tx);

    let balance: PartyView["balance"] = null;
    let postings: PartyPosting[] | null = null;
    if (canSeeVouchers) {
      balance = (await loadBalances(tx, row.id)).get(row.id) ?? { amount: "0.00", side: "zero" };
      const lines = await tx.$queryRaw<
        {
          voucher_id: string;
          voucher_date: string;
          voucher_type: string;
          number: string;
          narration: string | null;
          debit: string;
          credit: string;
        }[]
      >`
        SELECT v.id::text AS voucher_id, to_char(v.voucher_date, 'YYYY-MM-DD') AS voucher_date, v.voucher_type,
               v.number, coalesce(vl.narration, v.narration) AS narration,
               vl.debit::numeric(18,2)::text AS debit, vl.credit::numeric(18,2)::text AS credit
          FROM app.voucher_lines vl
          JOIN app.vouchers v ON v.company_id = vl.company_id AND v.id = vl.voucher_id
         WHERE vl.company_id = app.current_company_id() AND vl.ledger_id = ${row.id}::uuid AND v.status = 'posted'
         ORDER BY v.voucher_date DESC, v.posted_at DESC, v.id DESC, vl.line_no DESC
         LIMIT ${RECENT_POSTINGS}`;
      postings = lines.map((l) => ({
        voucherId: l.voucher_id,
        date: l.voucher_date,
        type: l.voucher_type,
        typeLabel: VOUCHER_TYPE_NAMES[l.voucher_type] ?? l.voucher_type,
        number: l.number,
        narration: l.narration,
        debit: l.debit,
        credit: l.credit,
      }));
    }
    return {
      party: {
        id: row.id,
        name: row.name,
        code: row.code,
        description: row.description,
        kind,
        isActive: row.is_active,
        groupPath: chart.groups.find((g) => g.id === row.group_id)?.path ?? "",
      },
      balance,
      postings,
      cashOrBank: permissions.has("vouchers.create") ? cashOrBankChoices(chart.ledgers, chart.groups) : [],
      permissions: [...permissions].sort(),
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Validates `raw` (a form's fields: unknown on purpose) and runs `fn` in the company as someone who may manage the
 * chart. A validation failure is a fixed message, never the validator's text.
 */
async function manage<S extends z.ZodType, T>(
  user: VerifiedUser,
  companyIdHint: string,
  schema: S,
  raw: unknown,
  fn: (tx: Tx, input: z.output<S>) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return refused(tokenForInvalid(parsed.error));
  return writeInCompany(user, companyIdHint, "accounts.manage", ({ tx }) => fn(tx, parsed.data));
}

/**
 * A new party: the ledger and its marker are created in ONE transaction, so a refusal (inactive group, a name or code
 * already taken, ...) leaves nothing half-made. Returns the new ledger's id.
 */
export async function createParty(
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<string>> {
  return manage(user, companyIdHint, createPartySchema, raw, async (tx, input) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT app.create_ledger(${input.groupId}::uuid, ${input.name}::text, ${input.code}::text, ${input.description}::text)::text AS id`;
    const ledgerId = rows[0]!.id;
    await tx.$executeRaw`SELECT app.set_ledger_party_kind(${ledgerId}::uuid, ${input.kind}::text)`;
    return ledgerId;
  });
}

/** Marks an existing ledger as a customer or a supplier, or (`kind` null) removes the marker. Changes no accounting. */
export async function markAsParty(user: VerifiedUser, companyIdHint: string, raw: unknown): Promise<ActionResult> {
  return manage(user, companyIdHint, markPartySchema, raw, async (tx, input) => {
    await tx.$executeRaw`SELECT app.set_ledger_party_kind(${input.ledgerId}::uuid, ${input.kind}::text)`;
    return undefined;
  });
}

/** Removes the party marker (the ledger, its balance and its postings stay exactly as they are). */
export async function unmarkParty(user: VerifiedUser, companyIdHint: string, raw: unknown): Promise<ActionResult> {
  const parsed = partyTargetSchema.safeParse(raw);
  if (!parsed.success) return refused(tokenForInvalid(parsed.error));
  return markAsParty(user, companyIdHint, { ledgerId: parsed.data.ledgerId, kind: null });
}

export interface MoneyMovementResult {
  voucherId: string;
  /** The voucher number, or `null` when the voucher was saved as a DRAFT (the caller may not post). */
  number: string | null;
  voucherType: "receipt" | "payment";
}

type Movement = { ok: true; value: MoneyMovementResult } | { ok: false; token: KgToken };

async function moveMoney(
  direction: MoneyDirection,
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<MoneyMovementResult>> {
  const parsed = moneyMovementSchema.safeParse(raw);
  if (!parsed.success) return refused(tokenForInvalid(parsed.error));
  const input = parsed.data;
  const voucherType = VOUCHER_TYPE_OF[direction];

  const result = await writeInCompany(
    user,
    companyIdHint,
    "vouchers.create",
    async ({ tx, permissions }): Promise<Movement> => {
      // The party must be a party of THIS company (RLS plus the company filter): a refusal here writes nothing.
      const party = await tx.$queryRaw<{ kind: string | null }[]>`
      SELECT party_kind AS kind FROM app.ledgers
       WHERE id = ${input.partyLedgerId}::uuid AND company_id = app.current_company_id()`;
      if (!isPartyKind(party[0]?.kind)) return { ok: false, token: "kg_not_found" };

      // A receipt is Dr cash/bank, Cr party; a payment is Dr party, Cr cash/bank (D-053). Amounts stay strings.
      const lines =
        direction === "receive"
          ? [
              { ledger_id: input.cashOrBankLedgerId, debit: input.amount },
              { ledger_id: input.partyLedgerId, credit: input.amount },
            ]
          : [
              { ledger_id: input.partyLedgerId, debit: input.amount },
              { ledger_id: input.cashOrBankLedgerId, credit: input.amount },
            ];
      const saved = await tx.$queryRaw<{ id: string }[]>`
      SELECT app.save_voucher_draft(NULL::uuid, ${voucherType}::text, ${input.date}::date, ${input.narration}::text,
                                    ${JSON.stringify(lines)}::jsonb, ${input.idempotencyKey}::text)::text AS id`;
      const voucherId = saved[0]!.id;

      // The engine returns the FIRST voucher for a repeated key without comparing the request: accept that only when
      // it is exactly what was asked (a double click), and refuse a different request under the same key.
      const stored = await tx.$queryRaw<
        { voucher_type: string; voucher_date: string; status: string; number: string | null }[]
      >`
      SELECT v.voucher_type, to_char(v.voucher_date, 'YYYY-MM-DD') AS voucher_date, v.status, v.number
        FROM app.vouchers v WHERE v.id = ${voucherId}::uuid AND v.company_id = app.current_company_id()`;
      const voucher = stored[0];
      if (!voucher) return { ok: false, token: "kg_not_found" };
      const storedLines = await tx.$queryRaw<{ ledger_id: string; debit: string; credit: string }[]>`
      SELECT l.ledger_id::text AS ledger_id, l.debit::numeric(18,2)::text AS debit, l.credit::numeric(18,2)::text AS credit
        FROM app.voucher_lines l WHERE l.voucher_id = ${voucherId}::uuid AND l.company_id = app.current_company_id()
       ORDER BY l.line_no`;
      const same = matchesMovement(
        {
          type: voucher.voucher_type,
          date: voucher.voucher_date,
          lines: storedLines.map((l) => ({ ledgerId: l.ledger_id, debit: l.debit, credit: l.credit })),
        },
        {
          direction,
          partyLedgerId: input.partyLedgerId,
          cashOrBankLedgerId: input.cashOrBankLedgerId,
          amount: input.amount,
          date: input.date,
        },
      );
      if (!same) return { ok: false, token: "kg_conflict" };
      if (voucher.status === "discarded") return { ok: false, token: "kg_voucher_immutable" };

      // Someone who may post posts it now, in the same transaction: a refusal (no open financial year, a locked year,
      // an inactive ledger) rolls the draft back too, so nothing is left behind. Others leave it as a draft.
      let number: string | null = voucher.status === "posted" ? voucher.number : null;
      if (voucher.status === "draft" && permissions.has("vouchers.post")) {
        const posted = await tx.$queryRaw<{ number: string }[]>`SELECT app.post_voucher(${voucherId}::uuid) AS number`;
        number = posted[0]!.number;
      }
      return { ok: true, value: { voucherId, number, voucherType } };
    },
  );

  if (!result.ok) return result;
  return result.value.ok ? { ok: true, value: result.value.value } : refused(result.value.token);
}

/** Receive money from a party: a Receipt voucher (Dr cash or bank, Cr the party). Posted at once when the caller may
 *  post, else saved as a draft. Needs `vouchers.create`. */
export function receiveMoney(
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<MoneyMovementResult>> {
  return moveMoney("receive", user, companyIdHint, raw);
}

/** Pay money to a party: a Payment voucher (Dr the party, Cr cash or bank). Same rules as `receiveMoney`. */
export function payMoney(
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<MoneyMovementResult>> {
  return moveMoney("pay", user, companyIdHint, raw);
}
