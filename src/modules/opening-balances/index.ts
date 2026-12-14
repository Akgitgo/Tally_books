import "server-only";
import type { VerifiedUser } from "@/lib/auth/verified-user.server";
import { refused, type ActionResult } from "@/lib/kg-errors";
import type { Permission } from "@/lib/permissions";
import { readInCompany, type CompanyContext } from "@/lib/tenant.server";
import { saveAndPost, saveDraft, todayInIndia } from "@/modules/vouchers";
import {
  groupLedgers,
  OPENING_NARRATION,
  pickYear,
  splitOpening,
  type OpeningGroup,
  type OpeningLedgerRow,
  type OpeningVoucher,
  type YearOption,
} from "./model";
import { saveOpeningSchema, tokenForInvalidOpening } from "./schemas";

export {
  isOpeningNotice,
  MAX_OPENING_LINES,
  OPENING_NARRATION,
  OPENING_NOTICES,
  type OpeningGroup,
  type OpeningNotice,
  type OpeningVoucher,
  type YearOption,
} from "./model";

/**
 * Opening balances of a financial year (D-055; PROVISIONAL, owner-accepted interim policy, NOT a Chartered Accountant
 * ruling: CA-06, Q-017 option b). They are ONE journal voucher dated on the first day of the year, narrated exactly
 * "Opening balances", and saved and posted by the ordinary voucher functions: a difference between total debits and
 * total credits is therefore REJECTED by the engine, there is no suspense ledger and no rule of its own in this module.
 *
 * `companyIdHint` is only a selection hint (TIR-002 / TIR-003); the financial year the person picked is a TARGET that is
 * resolved among the verified company's own years (TIR-004 family), and the voucher DATE comes from that year on the
 * server, never from the browser. Reads go through `readInCompany` (membership, permission and row-level security).
 */

export interface OpeningBalancesView {
  permissions: readonly Permission[];
  years: YearOption[];
  /** The selected year; `null` when the company has no financial year yet. */
  year: YearOption | null;
  /** The journal(s) that count as this year's opening balances (normally one). */
  existing: OpeningVoucher[];
  /** Earlier opening-balances journals of this year that were reversed. */
  reversed: OpeningVoucher[];
  /** The ledgers to enter balances for, grouped; `null` when no entry form applies (see `canEnter`). */
  groups: OpeningGroup[] | null;
  /** How many active ledgers the company has (only counted when the form applies). */
  ledgerCount: number;
  /** This person may enter opening balances: create vouchers, and the year is open, and none exist yet. */
  canEnter: boolean;
  canPost: boolean;
}

type Tx = CompanyContext["tx"];

/** The non-discarded opening-balances journals dated on the first day of the year (RLS limits them to the company). */
async function findOpeningVouchers(tx: Tx, startDate: string): Promise<OpeningVoucher[]> {
  const rows = await tx.$queryRaw<
    {
      id: string;
      status: string;
      number: string | null;
      date: string;
      line_count: number;
      total_debit: string;
      reversed: boolean;
    }[]
  >`
    SELECT v.id::text AS id, v.status, v.number, v.voucher_date::text AS date,
           (SELECT count(*)::int FROM app.voucher_lines l
             WHERE l.company_id = v.company_id AND l.voucher_id = v.id) AS line_count,
           coalesce((SELECT sum(l.debit) FROM app.voucher_lines l
             WHERE l.company_id = v.company_id AND l.voucher_id = v.id), 0.00)::numeric(18,2)::text AS total_debit,
           EXISTS (SELECT 1 FROM app.voucher_reversals r WHERE r.original_id = v.id) AS reversed
      FROM app.vouchers v
     WHERE v.company_id = app.current_company_id()
       AND v.voucher_type = 'journal'
       AND v.status <> 'discarded'
       AND v.voucher_date = ${startDate}::date
       AND v.narration = ${OPENING_NARRATION}::text
     ORDER BY v.created_at, v.id`;
  return rows.flatMap((r): OpeningVoucher[] =>
    // The database CHECK allows only draft, posted and discarded; a row that is anything else is left out, not guessed.
    r.status === "draft" || r.status === "posted"
      ? [
          {
            id: r.id,
            status: r.status,
            number: r.number,
            date: r.date,
            lineCount: r.line_count,
            totalDebit: r.total_debit,
            reversed: r.reversed,
          },
        ]
      : [],
  );
}

async function loadYears(tx: Tx): Promise<YearOption[]> {
  const rows = await tx.$queryRaw<
    { id: string; label: string; start_date: string; end_date: string; status: string }[]
  >`
    SELECT id::text AS id, label, start_date::text AS start_date, end_date::text AS end_date, status
      FROM app.financial_years WHERE company_id = app.current_company_id() ORDER BY start_date DESC`;
  return rows.flatMap((y): YearOption[] =>
    y.status === "open" || y.status === "locked"
      ? [{ id: y.id, label: y.label, startDate: y.start_date, endDate: y.end_date, status: y.status }]
      : [],
  );
}

/** Active ledgers with their group path (the same tree walk the voucher entry form uses). */
async function loadLedgers(tx: Tx): Promise<OpeningLedgerRow[]> {
  return tx.$queryRaw<OpeningLedgerRow[]>`
    WITH RECURSIVE tree AS (
      SELECT g.id, g.name::text AS path, 1 AS depth
        FROM app.account_groups g WHERE g.company_id = app.current_company_id() AND g.parent_id IS NULL
      UNION ALL
      SELECT c.id, t.path || ' / ' || c.name, t.depth + 1
        FROM app.account_groups c JOIN tree t ON c.parent_id = t.id
       WHERE c.company_id = app.current_company_id() AND t.depth < 12
    )
    SELECT l.id::text AS id, l.name, l.code, t.path, g.nature
      FROM app.ledgers l
      JOIN app.account_groups g ON g.company_id = l.company_id AND g.id = l.group_id
      JOIN tree t ON t.id = g.id
     WHERE l.company_id = app.current_company_id() AND l.is_active
     ORDER BY lower(l.name), l.id`;
}

/**
 * Everything the opening-balances screen needs (needs `vouchers.view` AND `accounts.view`: without both it is `null`,
 * which the page turns into the same 404 as any other missing page). `yearHint` is the year the address bar asked for
 * (a UUID or `null`); it only selects among the company's own years. The ledgers are loaded only when a form will be
 * shown, so a read-only viewer never receives the chart through this screen.
 */
export async function getOpeningBalancesView(
  user: VerifiedUser,
  companyIdHint: string,
  yearHint: string | null,
): Promise<OpeningBalancesView | null> {
  return readInCompany(user, companyIdHint, "vouchers.view", async ({ tx, permissions }) => {
    if (!permissions.has("accounts.view")) return null;
    const years = await loadYears(tx);
    const year = pickYear(years, yearHint, todayInIndia());
    const found = year ? await findOpeningVouchers(tx, year.startDate) : [];
    const { live, reversed } = splitOpening(found);
    const canEnter = permissions.has("vouchers.create") && year?.status === "open" && live.length === 0;
    let groups: OpeningGroup[] | null = null;
    let ledgerCount = 0;
    if (canEnter) {
      const ledgers = await loadLedgers(tx);
      ledgerCount = ledgers.length;
      groups = groupLedgers(ledgers);
    }
    return {
      permissions: [...permissions].sort(),
      years,
      year,
      existing: live,
      reversed,
      groups,
      ledgerCount,
      canEnter,
      canPost: permissions.has("vouchers.post"),
    };
  });
}

export interface SavedOpening {
  id: string;
  /** The number the database gave when it was posted; `null` for a draft. */
  number: string | null;
  status: "draft" | "posted";
  /** The year the voucher belongs to, for the redirect back to the screen. */
  yearId: string;
}

/**
 * Saves the filled ledgers as the year's opening-balances journal: a draft ("save"; needs `vouchers.create`) or saved
 * and posted in ONE transaction ("post"; needs `vouchers.post`). A year that is locked, or that already has live
 * opening balances, is refused here (a draft is not a good way to enter them twice); the database still decides
 * everything else: an unbalanced voucher is not posted, nothing is saved when posting is refused, a ledger of another
 * company is not found. Two people saving at the very same moment could still create two vouchers (no migration is
 * allowed for this feature): the screen then shows both, and the second can be reversed.
 */
export async function saveOpeningBalances(
  user: VerifiedUser,
  companyIdHint: string,
  raw: unknown,
): Promise<ActionResult<SavedOpening>> {
  const parsed = saveOpeningSchema.safeParse(raw);
  if (!parsed.success) return refused(tokenForInvalidOpening(parsed.error));
  const input = parsed.data;
  if (input.lines.length === 0) return refused("kg_invalid_lines");

  const checked = await readInCompany(user, companyIdHint, "vouchers.view", async ({ tx }) => {
    const year = (await loadYears(tx)).find((y) => y.id === input.yearId);
    if (!year) return { year: null, taken: false };
    const { live } = splitOpening(await findOpeningVouchers(tx, year.startDate));
    return { year, taken: live.length > 0 };
  });
  if (!checked?.year) return refused("kg_not_found");
  if (checked.year.status === "locked") return refused("kg_fy_locked");
  if (checked.taken) return refused("kg_conflict");

  const voucher = {
    id: null,
    type: "journal",
    date: checked.year.startDate,
    narration: OPENING_NARRATION,
    lines: input.lines.map((l) => ({ ledgerId: l.ledgerId, side: l.side, amount: l.amount, narration: null })),
    idempotencyKey: input.idempotencyKey,
  };
  const yearId = checked.year.id;
  if (input.intent === "post") {
    const posted = await saveAndPost(user, companyIdHint, voucher);
    return posted.ok
      ? { ok: true, value: { id: posted.value.id, number: posted.value.number, status: "posted", yearId } }
      : posted;
  }
  const saved = await saveDraft(user, companyIdHint, voucher);
  return saved.ok ? { ok: true, value: { id: saved.value, number: null, status: "draft", yearId } } : saved;
}
