/**
 * Opening balances (D-055, Q-017 option b, CA-06): shapes and small pure helpers (no database, no server-only API, so
 * unit-testable and usable by the page).
 *
 * PROVISIONAL representation, accepted by the owner as an interim working policy and NOT a Chartered Accountant ruling:
 * the opening balances of a financial year are ONE ordinary journal voucher dated on the first day of that year and
 * posted through the normal engine, which rejects it unless total debits equal total credits. There is no suspense
 * ledger, no balancing amount and no rule of its own here: nothing in this file computes, rounds or balances a figure.
 */

/** The exact narration that makes the voucher recognisable as the opening balances of its year. */
export const OPENING_NARRATION = "Opening balances";

/** A voucher holds at most this many lines (the database limit). */
export const MAX_OPENING_LINES = 200;

/** The order the groups are listed in: the balance sheet first, then the profit and loss accounts. */
const NATURE_ORDER: readonly string[] = ["asset", "liability", "income", "expense"];
const natureRank = (nature: string): number => {
  const at = NATURE_ORDER.indexOf(nature);
  return at === -1 ? NATURE_ORDER.length : at;
};

/** One active ledger with the path of its group, as the database returns it. */
export interface OpeningLedgerRow {
  id: string;
  name: string;
  code: string | null;
  /** The group path, for example "Assets / Current Assets / Bank Accounts". */
  path: string;
  nature: string;
}

export interface OpeningLedger {
  id: string;
  name: string;
  code: string | null;
}

/** The ledgers of one account group, in the order the entry table lists them. */
export interface OpeningGroup {
  path: string;
  nature: string;
  ledgers: OpeningLedger[];
}

/**
 * Groups the active ledgers by their group path: groups by class (assets, liabilities, income, expenses) and then by
 * path, so a parent comes before its sub-groups; ledgers by name inside a group. Nothing is added or dropped.
 */
export function groupLedgers(rows: readonly OpeningLedgerRow[]): OpeningGroup[] {
  const byPath = new Map<string, OpeningGroup>();
  for (const row of rows) {
    let group = byPath.get(row.path);
    if (!group) {
      group = { path: row.path, nature: row.nature, ledgers: [] };
      byPath.set(row.path, group);
    }
    group.ledgers.push({ id: row.id, name: row.name, code: row.code });
  }
  const groups = [...byPath.values()];
  for (const group of groups) {
    group.ledgers.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id));
  }
  return groups.sort(
    (a, b) => natureRank(a.nature) - natureRank(b.nature) || a.path.toLowerCase().localeCompare(b.path.toLowerCase()),
  );
}

export interface YearOption {
  id: string;
  label: string;
  /** "YYYY-MM-DD": the voucher date of the opening balances. */
  startDate: string;
  endDate: string;
  status: "open" | "locked";
}

/**
 * The financial year the screen starts on: the one asked for if the company has it; otherwise the open year that
 * contains `today`, then the latest open year, then the latest year of any kind. `null` when there is no year at all.
 * `hintId` comes from the address bar, so it only SELECTS among the company's own years and never proves anything.
 */
export function pickYear(years: readonly YearOption[], hintId: string | null, today: string): YearOption | null {
  const asked = hintId ? years.find((y) => y.id === hintId) : undefined;
  if (asked) return asked;
  const newestFirst = [...years].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const open = newestFirst.filter((y) => y.status === "open");
  return open.find((y) => y.startDate <= today && today <= y.endDate) ?? open[0] ?? newestFirst[0] ?? null;
}

/** One journal voucher that looks like the opening balances of a year. */
export interface OpeningVoucher {
  id: string;
  status: "draft" | "posted";
  /** `null` while it is a draft. */
  number: string | null;
  date: string;
  lineCount: number;
  /** The debit side, as a decimal string. */
  totalDebit: string;
  /** It has been reversed: it no longer counts, and a replacement is expected. */
  reversed: boolean;
}

/** Splits what was found into the vouchers that count now and the ones already reversed. */
export function splitOpening(vouchers: readonly OpeningVoucher[]): {
  live: OpeningVoucher[];
  reversed: OpeningVoucher[];
} {
  return { live: vouchers.filter((v) => !v.reversed), reversed: vouchers.filter((v) => v.reversed) };
}

/** What the page shows after the save action sent the person back here (fixed words, never text from the address). */
export const OPENING_NOTICES = ["saved", "posted"] as const;
export type OpeningNotice = (typeof OPENING_NOTICES)[number];

export function isOpeningNotice(value: unknown): value is OpeningNotice {
  return typeof value === "string" && (OPENING_NOTICES as readonly string[]).includes(value);
}
