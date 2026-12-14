import { Money } from "@/lib/money";

/**
 * Plain, client-safe helpers for the opening-balances entry table (no server code, no database).
 *
 * MONEY: every amount is a decimal STRING. Totals and the difference are computed with the `Money` type (BigInt minor
 * units), never with a JavaScript number, and nothing is ever computed from a rate or a percentage (Q-006b is open):
 * only sums of what the person typed. There is no balancing figure and no suspense amount: when the two sides differ the
 * screen says so and the voucher is not posted (D-055, provisional; CA-06).
 */

/** A voucher holds at most this many lines (the database limit); one line per ledger that has an amount. */
export const MAX_LINES = 200;

export interface LedgerView {
  id: string;
  name: string;
  code: string | null;
}

export interface GroupView {
  path: string;
  nature: string;
  ledgers: LedgerView[];
}

export interface YearView {
  id: string;
  label: string;
}

/** What the person typed for one ledger: text until it is checked; at most one side may hold an amount. */
export interface Entry {
  debit: string;
  credit: string;
}
export type Side = "debit" | "credit";
/** Entries by ledger id; a ledger without an entry has nothing typed. */
export type Entries = Readonly<Record<string, Entry>>;

// ---------------------------------------------------------------------------------------------------------------
// Typing an amount
// ---------------------------------------------------------------------------------------------------------------

export type AmountProblem = "format" | "decimals" | "zero" | "range";
export type AmountParse =
  { kind: "empty" } | { kind: "ok"; money: Money; text: string } | { kind: "invalid"; reason: AmountProblem };

const INDIAN_GROUPING = /^\d{1,3}(,\d{2})*,\d{3}(\.\d*)?$/;
const WESTERN_GROUPING = /^\d{1,3}(,\d{3})+(\.\d*)?$/;

/**
 * Reads what a person typed into an amount cell. Lenient where it is safe ("1,50,000.5", "1500." and ".5" are
 * understood) and strict where it is not: more than two decimals is refused (money is never rounded), and so are
 * negative numbers, zero, exponents and anything that is not plain digits. On success `text` is the canonical decimal
 * string ("1500.50"), which is also what is sent to the server.
 */
export function parseAmount(raw: string): AmountParse {
  const typed = raw.trim();
  if (typed === "") return { kind: "empty" };
  let plain = typed;
  if (plain.includes(",")) {
    if (!INDIAN_GROUPING.test(plain) && !WESTERN_GROUPING.test(plain)) return { kind: "invalid", reason: "format" };
    plain = plain.replaceAll(",", "");
  }
  const match = /^(\d*)(?:\.(\d*))?$/.exec(plain);
  const whole = match?.[1] ?? "";
  const fraction = match?.[2] ?? "";
  if (!match || (whole === "" && fraction === "")) return { kind: "invalid", reason: "format" };
  if (fraction.length > 2) return { kind: "invalid", reason: "decimals" };
  const integerPart = whole.replace(/^0+(?=\d)/, "") || "0";
  const parsed = Money.tryParse(fraction === "" ? integerPart : `${integerPart}.${fraction}`);
  if (!parsed.ok) return { kind: "invalid", reason: parsed.error.code === "OUT_OF_RANGE" ? "range" : "format" };
  if (!parsed.value.isPositive()) return { kind: "invalid", reason: "zero" };
  return { kind: "ok", money: parsed.value, text: parsed.value.toString() };
}

export function amountProblem(reason: AmountProblem): string {
  switch (reason) {
    case "decimals":
      return "Use at most two decimals (paise). Amounts are never rounded.";
    case "zero":
      return "Enter an amount greater than zero, or clear the cell.";
    case "range":
      return "That amount is too large.";
    default:
      return "Enter an amount such as 1500 or 1500.50.";
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------------------------------------------

const NOTHING: Entry = { debit: "", credit: "" };

export function entryOf(entries: Entries, ledgerId: string): Entry {
  return entries[ledgerId] ?? NOTHING;
}

/**
 * Types `value` into one side of a ledger. A ledger has a debit OR a credit balance, so a value typed on one side clears
 * the other (the same convention as the voucher entry grid); clearing a cell leaves the other side alone. An entry that
 * ends up empty is removed, so the map only holds ledgers with something typed.
 */
export function withSide(entries: Entries, ledgerId: string, side: Side, value: string): Entries {
  const current = entryOf(entries, ledgerId);
  const other: Side = side === "debit" ? "credit" : "debit";
  const next: Entry = { ...current, [side]: value, [other]: value.trim() === "" ? current[other] : "" };
  const rest: Record<string, Entry> = { ...entries };
  delete rest[ledgerId];
  return next.debit.trim() === "" && next.credit.trim() === "" ? rest : { ...rest, [ledgerId]: next };
}

/** What is wrong with one ledger's entry in the words the table shows under its name; `null` when it is fine or empty. */
export function problemOf(entry: Entry): string | null {
  const debit = parseAmount(entry.debit);
  const credit = parseAmount(entry.credit);
  if (debit.kind === "ok" && credit.kind === "ok") return "Enter either a debit or a credit, not both.";
  if (debit.kind === "invalid") return amountProblem(debit.reason);
  if (credit.kind === "invalid") return amountProblem(credit.reason);
  return null;
}

/** Which cells of an entry to mark: the side that cannot be read, or both when both hold an amount. */
export function badSides(entry: Entry): Side[] {
  const debit = parseAmount(entry.debit);
  const credit = parseAmount(entry.credit);
  if (debit.kind === "ok" && credit.kind === "ok") return ["debit", "credit"];
  const bad: Side[] = [];
  if (debit.kind === "invalid") bad.push("debit");
  if (credit.kind === "invalid") bad.push("credit");
  return bad;
}

// ---------------------------------------------------------------------------------------------------------------
// Totals and balance
// ---------------------------------------------------------------------------------------------------------------

export interface Totals {
  debit: Money;
  credit: Money;
  /** Always zero or positive: how far apart the two sides are. */
  difference: Money;
  /** Which side is higher; "none" when they are equal. */
  higher: Side | "none";
  /** Ledgers that carry exactly one valid amount (these become the lines of the voucher). */
  filled: number;
  /** Ledgers whose amount cannot be read, or that carry both a debit and a credit. */
  invalid: string[];
}

/** Sums what was typed, exactly. A ledger whose entry cannot be read is skipped and reported in `invalid`. */
export function computeTotals(entries: Entries): Totals {
  const debits: Money[] = [];
  const credits: Money[] = [];
  const invalid: string[] = [];
  let filled = 0;
  for (const [ledgerId, entry] of Object.entries(entries)) {
    const debit = parseAmount(entry.debit);
    const credit = parseAmount(entry.credit);
    if (debit.kind === "invalid" || credit.kind === "invalid" || (debit.kind === "ok" && credit.kind === "ok")) {
      invalid.push(ledgerId);
      continue;
    }
    if (debit.kind === "ok") debits.push(debit.money);
    if (credit.kind === "ok") credits.push(credit.money);
    if (debit.kind === "ok" || credit.kind === "ok") filled += 1;
  }
  const debit = Money.sum(debits);
  const credit = Money.sum(credits);
  const gap = debit.sub(credit);
  return {
    debit,
    credit,
    difference: gap.abs(),
    higher: gap.isZero() ? "none" : gap.isPositive() ? "debit" : "credit",
    filled,
    invalid,
  };
}

export type BalanceStatus = "empty" | "balanced" | "unbalanced";

/**
 * "Nothing entered yet" until a ledger has an amount (or an unreadable one); "Balanced" only when every entry is
 * readable and total debits equal total credits exactly, with something entered; otherwise "Not balanced". The engine
 * applies the same rule when posting (a difference is rejected, there is no suspense ledger).
 */
export function balanceStatus(totals: Totals): BalanceStatus {
  if (totals.filled === 0 && totals.invalid.length === 0) return "empty";
  return totals.invalid.length === 0 && totals.higher === "none" && totals.debit.isPositive()
    ? "balanced"
    : "unbalanced";
}

/** Whether "Save and post" can be offered: balanced, and no more lines than a voucher holds. */
export function canPostNow(totals: Totals): boolean {
  return balanceStatus(totals) === "balanced" && totals.filled <= MAX_LINES;
}

/** The sentence that says why the totals are not yet ready to post (empty when they are, or when nothing was entered). */
export function balanceExplanation(totals: Totals): string {
  if (totals.invalid.length > 0) {
    const n = totals.invalid.length;
    return `Fix the amount${n === 1 ? "" : "s"} marked on ${n} ledger${n === 1 ? "" : "s"}.`;
  }
  if (totals.filled > MAX_LINES) return `A voucher holds at most ${MAX_LINES} lines: clear some ledgers.`;
  if (totals.higher === "debit") return "Debits are higher than credits.";
  if (totals.higher === "credit") return "Credits are higher than debits.";
  return "";
}

// ---------------------------------------------------------------------------------------------------------------
// What is sent to the server
// ---------------------------------------------------------------------------------------------------------------

/** A line as the server action reads it: one ledger, one side, one canonical amount string. */
export interface WireLine {
  ledgerId: string;
  side: Side;
  amount: string;
}

export interface LineProblem {
  ledgerId: string;
  message: string;
}

/**
 * Turns the entries into the lines of the voucher, in the order the table lists the ledgers (`order`): only ledgers
 * with an amount become lines, and every entry that cannot be read is reported with its ledger so the person can be taken
 * there. `overflow` is set when there are more lines than a voucher holds (nothing is cut off silently).
 */
export function buildLines(
  order: readonly string[],
  entries: Entries,
): { lines: WireLine[]; problems: LineProblem[]; overflow: boolean } {
  const lines: WireLine[] = [];
  const problems: LineProblem[] = [];
  for (const ledgerId of order) {
    const entry = entries[ledgerId];
    if (!entry) continue;
    const problem = problemOf(entry);
    if (problem) {
      problems.push({ ledgerId, message: problem });
      continue;
    }
    const debit = parseAmount(entry.debit);
    const credit = parseAmount(entry.credit);
    if (debit.kind === "ok") lines.push({ ledgerId, side: "debit", amount: debit.text });
    else if (credit.kind === "ok") lines.push({ ledgerId, side: "credit", amount: credit.text });
  }
  return { lines, problems, overflow: lines.length > MAX_LINES };
}

// ---------------------------------------------------------------------------------------------------------------
// Searching and filtering the table
// ---------------------------------------------------------------------------------------------------------------

/** Every ledger id of the groups, in table order. */
export function ledgerOrder(groups: readonly GroupView[]): string[] {
  return groups.flatMap((g) => g.ledgers.map((l) => l.id));
}

/**
 * The groups reduced to the ledgers that match what was typed (every word must appear in the name, code or group path,
 * in any case) and, with `onlyFilled`, that have something typed. A group left without ledgers disappears. The entries
 * themselves are never touched, so filtering never loses a typed value.
 */
export function filterGroups(
  groups: readonly GroupView[],
  query: string,
  entries: Entries,
  onlyFilled: boolean,
): GroupView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 && !onlyFilled) return [...groups];
  return groups.flatMap((group) => {
    const ledgers = group.ledgers.filter((ledger) => {
      if (onlyFilled) {
        const entry = entries[ledger.id];
        if (!entry || (entry.debit.trim() === "" && entry.credit.trim() === "")) return false;
      }
      const haystack = `${ledger.name} ${ledger.code ?? ""} ${group.path}`.toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
    return ledgers.length > 0 ? [{ ...group, ledgers }] : [];
  });
}

export function countLedgers(groups: readonly GroupView[]): number {
  return groups.reduce((n, g) => n + g.ledgers.length, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Form state returned by the save action
// ---------------------------------------------------------------------------------------------------------------

/** What the action returns when it did not redirect: a fixed message and the token that explains it. */
export interface OpeningActionState {
  error: string | null;
  token?: string | null;
}
export const INITIAL_ACTION_STATE: OpeningActionState = { error: null };
