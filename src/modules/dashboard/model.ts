/**
 * Dashboard: shapes and pure helpers (no database, no server-only API: unit-testable). Nothing here computes or rounds
 * a monetary amount: every amount is a decimal STRING that PostgreSQL produced (`numeric(18,2)::text`) and the page
 * only formats it through `Money` / `formatInr`. The only arithmetic in this file is on COUNTS (whole numbers: bar
 * heights of the voucher-count chart, the number of setup steps done) and on calendar months.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Financial year
// ---------------------------------------------------------------------------------------------------------------------

export interface YearDates {
  startDate: string;
  endDate: string;
}

/** Where today falls against the year that is shown. */
export type YearRelation = "current" | "past" | "future";

export interface PickedYear<T extends YearDates> {
  year: T;
  relation: YearRelation;
}

/**
 * The financial year the dashboard is about: the one that contains `today` (open or locked), else the latest by start
 * date. `relation` says honestly which of the two it was. `null` when the company has no financial year yet.
 */
export function pickCurrentYear<T extends YearDates>(years: readonly T[], today: string): PickedYear<T> | null {
  const containing = years.find((y) => y.startDate <= today && today <= y.endDate);
  if (containing) return { year: containing, relation: "current" };
  const latest = [...years].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  if (!latest) return null;
  return { year: latest, relation: today > latest.endDate ? "past" : "future" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Calendar months (plain "YYYY-MM-DD" / "YYYY-MM" strings: no Date, so no time-zone surprises)
// ---------------------------------------------------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const KEY = /^(\d{4})-(\d{2})/;

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysIn = (year: number, month: number): number =>
  month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

/** "2026-04-15" -> "2026-04". Anything that does not start with a year and a month is returned as it is. */
export function monthKey(date: string): string {
  const m = KEY.exec(date);
  return m ? `${m[1]}-${m[2]}` : date;
}

function parseKey(key: string): { year: number; month: number } | null {
  const m = KEY.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

/** "2026-04" -> "Apr"; with `withYear` -> "Apr 2026". Anything else is returned as it is. */
export function monthLabel(key: string, withYear = false): string {
  const parsed = parseKey(key);
  if (!parsed) return key;
  const name = MONTHS[parsed.month - 1] ?? key;
  return withYear ? `${name} ${parsed.year}` : name;
}

/** The first and last day of the month that contains `date`, both inclusive: `{ from: "2026-12-01", to: "2026-12-31" }`. */
export function monthBounds(date: string): { from: string; to: string } | null {
  const parsed = parseKey(date);
  if (!parsed) return null;
  const mm = String(parsed.month).padStart(2, "0");
  return {
    from: `${parsed.year}-${mm}-01`,
    to: `${parsed.year}-${mm}-${String(daysIn(parsed.year, parsed.month)).padStart(2, "0")}`,
  };
}

/** The month after `key`: "2026-12" -> "2027-01". */
function nextMonth(key: string): string {
  const parsed = parseKey(key);
  if (!parsed) return key;
  const month = parsed.month === 12 ? 1 : parsed.month + 1;
  const year = parsed.month === 12 ? parsed.year + 1 : parsed.year;
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Every month from `fromKey` to `toKey`, both inclusive, oldest first; at most the LAST `cap` months. */
export function monthsInRange(fromKey: string, toKey: string, cap = 24): string[] {
  if (!parseKey(fromKey) || !parseKey(toKey) || fromKey > toKey) return [];
  const keys: string[] = [];
  for (let key = fromKey; key <= toKey && keys.length < 1_200; key = nextMonth(key)) keys.push(key);
  return keys.slice(-cap);
}

// ---------------------------------------------------------------------------------------------------------------------
// The "vouchers posted per month" chart: COUNTS, never amounts
// ---------------------------------------------------------------------------------------------------------------------

export interface MonthBar {
  /** "2026-04" */
  key: string;
  /** "Apr" */
  label: string;
  /** "Apr 2026" */
  longLabel: string;
  count: number;
  /** 0 to 100: the bar's share of the tallest bar (a non-zero count is never drawn thinner than a sliver). */
  height: number;
}

/**
 * The months to draw: from the start of the financial year to the current month (or to the last month that has a
 * posted voucher, if that is later), never past the end of the year. Future months are left out instead of being
 * drawn as empty bars.
 */
export function chartMonthKeys(year: YearDates, today: string, dataKeys: readonly string[]): string[] {
  const startKey = monthKey(year.startDate);
  const endKey = monthKey(year.endDate);
  const latest = [monthKey(today), ...dataKeys].reduce((a, b) => (b > a ? b : a));
  const upper = latest > endKey ? endKey : latest < startKey ? startKey : latest;
  return monthsInRange(startKey, upper);
}

/** One bar per month; a month without a row has a count of zero. Heights are whole-number shares of the tallest bar. */
export function buildMonthBars(keys: readonly string[], rows: readonly { month: string; count: number }[]): MonthBar[] {
  const counts = new Map(rows.map((r) => [r.month, r.count]));
  const max = keys.reduce((m, k) => Math.max(m, counts.get(k) ?? 0), 0);
  return keys.map((key) => {
    const count = counts.get(key) ?? 0;
    return {
      key,
      label: monthLabel(key),
      longLabel: monthLabel(key, true),
      count,
      height: count <= 0 || max <= 0 ? 0 : Math.max(6, Math.round((count * 100) / max)),
    };
  });
}

/** The chart in words, for screen readers: "Apr 2026: 11 vouchers. May 2026: none. ..." */
export function describeBars(bars: readonly MonthBar[]): string {
  return bars
    .map((b) => `${b.longLabel}: ${b.count === 0 ? "none" : `${b.count} ${b.count === 1 ? "voucher" : "vouchers"}`}.`)
    .join(" ");
}

// ---------------------------------------------------------------------------------------------------------------------
// Getting started
// ---------------------------------------------------------------------------------------------------------------------

export type ChecklistKey = "year" | "chart" | "ledger" | "party" | "voucher";

/** What the database counted for the checklist. A count is only meaningful for someone who may see that table. */
export interface SetupCounts {
  years: number;
  groups: number;
  ledgers: number;
  parties: number;
  posted: number;
}

export interface ChecklistItem {
  key: ChecklistKey;
  label: string;
  done: boolean;
  /** Appended to `/companies/<id>`. */
  path: string;
  /** Whether this member may do the step (otherwise the page tells them to ask someone who can). */
  canDo: boolean;
}

interface StepDefinition {
  key: ChecklistKey;
  label: string;
  /** Needed to SEE whether the step is done (the same permission the database's row-level security applies). */
  sees: string;
  /** Needed to DO the step. */
  does: string;
  doneWhen: (counts: SetupCounts) => boolean;
  path: (canDo: boolean) => string;
}

const STEPS: readonly StepDefinition[] = [
  {
    key: "year",
    label: "Create a financial year",
    sees: "fy.view",
    does: "fy.manage",
    doneWhen: (c) => c.years > 0,
    path: () => "/financial-years",
  },
  {
    key: "chart",
    label: "Load the chart of accounts",
    sees: "accounts.view",
    does: "accounts.manage",
    doneWhen: (c) => c.groups > 0,
    path: () => "/accounts",
  },
  {
    key: "ledger",
    label: "Add your first ledger",
    sees: "accounts.view",
    does: "accounts.manage",
    doneWhen: (c) => c.ledgers > 0,
    path: () => "/accounts",
  },
  {
    key: "party",
    label: "Add your first customer or supplier",
    sees: "accounts.view",
    does: "accounts.manage",
    doneWhen: (c) => c.parties > 0,
    path: () => "/parties",
  },
  {
    key: "voucher",
    label: "Post your first voucher",
    sees: "vouchers.view",
    does: "vouchers.create",
    doneWhen: (c) => c.posted > 0,
    path: (canDo) => (canDo ? "/vouchers/new" : "/vouchers"),
  },
];

/**
 * The setup steps this member can see the state of, in order. A step is DONE when the data it creates exists (a
 * financial year, a group, a ledger, a ledger marked as a party, a posted voucher): nothing is guessed.
 */
export function buildChecklist(held: Iterable<string>, counts: SetupCounts): ChecklistItem[] {
  const permissions = new Set(held);
  return STEPS.filter((s) => permissions.has(s.sees)).map((s) => {
    const canDo = permissions.has(s.does);
    return { key: s.key, label: s.label, done: s.doneWhen(counts), path: s.path(canDo), canDo };
  });
}

/** True when there is something to show: at least one visible step is still open. */
export function hasOpenSteps(items: readonly ChecklistItem[]): boolean {
  return items.some((i) => !i.done);
}

// ---------------------------------------------------------------------------------------------------------------------
// Recent activity (audit events): words for people, never raw values
// ---------------------------------------------------------------------------------------------------------------------

const ENTITY_LABELS: Readonly<Record<string, string>> = {
  account_groups: "Account group",
  companies: "Company",
  financial_years: "Financial year",
  invitations: "Invitation",
  ledgers: "Ledger",
  memberships: "Member",
  roles: "Role",
  voucher_number_formats: "Voucher numbering",
  voucher_reversals: "Reversal",
  vouchers: "Voucher",
};

function sentence(text: string): string {
  const words = text.replace(/[._]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : text;
}

/** "financial_years" -> "Financial year"; an unknown table name is made readable, never hidden. */
export function entityLabel(entityType: string): string {
  return (Object.hasOwn(ENTITY_LABELS, entityType) ? ENTITY_LABELS[entityType] : undefined) ?? sentence(entityType);
}

/**
 * "insert" -> "Added", "update" -> "Changed", "delete" -> "Removed"; an application event such as
 * "accounts.starter_chart_applied" -> "Starter chart applied" (its last part).
 */
export function actionLabel(source: string, action: string): string {
  if (source === "trigger") {
    if (action === "insert") return "Added";
    if (action === "update") return "Changed";
    if (action === "delete") return "Removed";
  }
  const last = action.split(".").pop() ?? action;
  return sentence(last);
}

/** "2026-11-30 14:35" (India time, as the query formats it) -> "30 Nov, 14:35"; with `withYear` the year is added. */
export function activityTime(text: string, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/.exec(text);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month}${withYear ? ` ${m[1]}` : ""}, ${m[4]}` : text;
}

// ---------------------------------------------------------------------------------------------------------------------
// Money position: how much of the bar belongs to "to receive"
// ---------------------------------------------------------------------------------------------------------------------

/**
 * `percent` is the share of "to receive" in (to receive + to pay), a whole number computed by PostgreSQL on `numeric`
 * (never in JavaScript, which must not divide money). This only keeps a share away from drawing nothing at all: a
 * non-zero side is never drawn thinner than 1%, so the other side never takes 100%.
 */
export function clampShare(percent: number | null, receiveIsZero: boolean, payIsZero: boolean): number | null {
  if (percent === null || (receiveIsZero && payIsZero)) return null;
  if (receiveIsZero) return 0;
  if (payIsZero) return 100;
  return Math.min(99, Math.max(1, Math.round(percent)));
}

/** "1 party" / "3 parties". */
export function partiesText(count: number): string {
  return `${count} ${count === 1 ? "party" : "parties"}`;
}
