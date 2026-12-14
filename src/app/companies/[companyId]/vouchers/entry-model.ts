import { Money } from "@/lib/money";
import type { FormState } from "../../_components/form-ui";

/**
 * Plain, client-safe shapes and helpers for the voucher entry grid. The pages (Server Components) pass data down as
 * props; nothing here touches the server or a database.
 *
 * MONEY: every amount is a decimal STRING. Totals and the difference are computed with the `Money` type (BigInt minor
 * units), never with a JavaScript number. No amount is ever computed from a rate or a percentage (Q-006b is open):
 * only sums of what the person typed.
 */

export interface LedgerChoice {
  id: string;
  name: string;
  code: string | null;
  /** The group path, for example "Current Assets / Bank Accounts". */
  path: string;
}

export interface YearChoice {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  status: "open" | "locked";
}

/** One row of the grid as the person is editing it (everything is text until it is checked). */
export interface LineState {
  /** A stable identity for React and for moving focus; never sent to the server. */
  key: string;
  ledgerId: string;
  /** Shown when `ledgerId` is not among the active ledgers (a ledger deactivated after the draft was saved). */
  ledgerLabel: string;
  debit: string;
  credit: string;
  narration: string;
}

export const MIN_ROWS = 2;
export const MAX_ROWS = 200;

export function emptyLine(key: string): LineState {
  return { key, ledgerId: "", ledgerLabel: "", debit: "", credit: "", narration: "" };
}

/** At least `MIN_ROWS` rows: a saved draft with fewer lines gets empty rows to fill in. Keys continue the sequence. */
export function padRows(lines: readonly LineState[]): LineState[] {
  const rows = [...lines];
  while (rows.length < MIN_ROWS) rows.push(emptyLine(`line-${rows.length}`));
  return rows;
}

export function isBlankLine(line: LineState): boolean {
  return line.ledgerId === "" && line.debit.trim() === "" && line.credit.trim() === "" && line.narration.trim() === "";
}

// ---------------------------------------------------------------------------------------------------------------
// Typing an amount
// ---------------------------------------------------------------------------------------------------------------

export type AmountParse =
  | { kind: "empty" }
  | { kind: "ok"; money: Money; text: string }
  | { kind: "invalid"; reason: "format" | "decimals" | "zero" | "range" };

const INDIAN_GROUPING = /^\d{1,3}(,\d{2})*,\d{3}(\.\d*)?$/;
const WESTERN_GROUPING = /^\d{1,3}(,\d{3})+(\.\d*)?$/;

/**
 * Reads what a person typed into an amount cell. Lenient where it is safe ("1,50,000.5" and "1500." and ".5" are
 * understood) and strict where it is not: more than two decimals is refused (money is never rounded), and so are
 * negative numbers, zero, exponents and anything that is not plain digits. On success `text` is the canonical
 * decimal string ("1500.50").
 */
export function parseAmountInput(raw: string): AmountParse {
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

export function amountProblem(reason: "format" | "decimals" | "zero" | "range"): string {
  switch (reason) {
    case "decimals":
      return "Use at most two decimals (paise). Amounts are never rounded.";
    case "zero":
      return "Enter an amount greater than zero.";
    case "range":
      return "That amount is too large.";
    default:
      return "Enter an amount such as 1500 or 1500.50.";
  }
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
  higher: "debit" | "credit" | "none";
  /** Lines that carry a valid amount. */
  filledLines: number;
  /** Row positions (1-based) whose amount cannot be read or that carry both a debit and a credit. */
  invalidRows: number[];
  /** At least two lines, no unreadable amount, and the two sides are equal and not zero. */
  balanced: boolean;
}

/** Sums what was typed, exactly. Rows whose amount cannot be read are skipped and reported in `invalidRows`. */
export function computeTotals(lines: readonly Pick<LineState, "debit" | "credit">[]): Totals {
  const debits: Money[] = [];
  const credits: Money[] = [];
  const invalidRows: number[] = [];
  let filledLines = 0;
  lines.forEach((line, index) => {
    const debit = parseAmountInput(line.debit);
    const credit = parseAmountInput(line.credit);
    if (debit.kind === "invalid" || credit.kind === "invalid" || (debit.kind === "ok" && credit.kind === "ok")) {
      invalidRows.push(index + 1);
      return;
    }
    if (debit.kind === "ok") debits.push(debit.money);
    if (credit.kind === "ok") credits.push(credit.money);
    if (debit.kind === "ok" || credit.kind === "ok") filledLines += 1;
  });
  const debit = Money.sum(debits);
  const credit = Money.sum(credits);
  const gap = debit.sub(credit);
  return {
    debit,
    credit,
    difference: gap.abs(),
    higher: gap.isZero() ? "none" : gap.isPositive() ? "debit" : "credit",
    filledLines,
    invalidRows,
    balanced: filledLines >= 2 && invalidRows.length === 0 && gap.isZero() && debit.isPositive(),
  };
}

/** The amount that would balance the voucher if it were typed on one line, and the side it belongs on. */
export interface BalanceFill {
  side: "debit" | "credit";
  /** Canonical decimal string ("100.00"). */
  amount: string;
}

/**
 * The "Balance" helper: what the OTHER lines say, taken exactly. If their debits exceed their credits by D, this line
 * would need a credit of D (and the other way round). Pure arithmetic of what was typed (the `Money` type, never a
 * JavaScript number); it only ever fills a cell, it never saves or posts anything. `null` when there is nothing sensible
 * to fill: another line has an amount that cannot be read, the other lines already balance (or are empty), or this
 * line already holds exactly that amount.
 */
export function balanceFill(lines: readonly LineState[], key: string): BalanceFill | null {
  const others = computeTotals(lines.filter((l) => l.key !== key));
  if (others.invalidRows.length > 0 || others.higher === "none") return null;
  const side = others.higher === "debit" ? "credit" : "debit";
  const amount = others.difference.toString();
  const own = lines.find((l) => l.key === key);
  if (own) {
    const mine = parseAmountInput(side === "debit" ? own.debit : own.credit);
    const opposite = parseAmountInput(side === "debit" ? own.credit : own.debit);
    if (mine.kind === "ok" && mine.text === amount && opposite.kind === "empty") return null;
  }
  return { side, amount };
}

/** What is wrong with one row, in the words the grid shows next to it. */
export interface RowIssue {
  field: "ledger" | "debit" | "credit" | "amount";
  message: string;
}

/**
 * Problems of one row. An unreadable amount is always reported (it can never be saved); with `strict` (after a failed
 * save) what is merely missing is reported too: a ledger that was not chosen, or no amount.
 */
export function rowIssues(line: LineState, strict: boolean): RowIssue[] {
  if (isBlankLine(line)) return [];
  const issues: RowIssue[] = [];
  const debit = parseAmountInput(line.debit);
  const credit = parseAmountInput(line.credit);
  if (strict && line.ledgerId === "") issues.push({ field: "ledger", message: "Choose a ledger from the list." });
  if (debit.kind === "invalid") issues.push({ field: "debit", message: amountProblem(debit.reason) });
  else if (credit.kind === "invalid") issues.push({ field: "credit", message: amountProblem(credit.reason) });
  else if (debit.kind === "ok" && credit.kind === "ok") {
    issues.push({ field: "amount", message: "Enter either a debit or a credit, not both." });
  } else if (strict && debit.kind === "empty" && credit.kind === "empty") {
    issues.push({ field: "amount", message: "Enter a debit or a credit amount." });
  }
  return issues;
}

// ---------------------------------------------------------------------------------------------------------------
// What is sent to the server
// ---------------------------------------------------------------------------------------------------------------

/** A line as the server action reads it: one side, one canonical amount string. */
export interface WireLine {
  ledgerId: string;
  side: "debit" | "credit";
  amount: string;
  narration: string;
}

export interface LineProblem {
  /** The row position the person sees (1-based). */
  row: number;
  message: string;
}

/**
 * Turns the grid into what is saved: empty rows are dropped, every other row must name a ledger and carry exactly one
 * amount. Problems are listed per row so the person can fix them before anything is sent.
 */
export function prepareLines(lines: readonly LineState[]): { lines: WireLine[]; problems: LineProblem[] } {
  const wire: WireLine[] = [];
  const problems: LineProblem[] = [];
  lines.forEach((line, index) => {
    if (isBlankLine(line)) return;
    const row = index + 1;
    const debit = parseAmountInput(line.debit);
    const credit = parseAmountInput(line.credit);
    if (line.ledgerId === "") problems.push({ row, message: `Line ${row}: choose a ledger from the list.` });
    if (debit.kind === "ok" && credit.kind === "ok") {
      problems.push({ row, message: `Line ${row}: enter either a debit or a credit, not both.` });
    } else if (debit.kind === "invalid") {
      problems.push({ row, message: `Line ${row} debit: ${amountProblem(debit.reason)}` });
    } else if (credit.kind === "invalid") {
      problems.push({ row, message: `Line ${row} credit: ${amountProblem(credit.reason)}` });
    } else if (debit.kind === "empty" && credit.kind === "empty") {
      problems.push({ row, message: `Line ${row}: enter a debit or a credit amount.` });
    } else if (line.ledgerId !== "") {
      wire.push({
        ledgerId: line.ledgerId,
        side: debit.kind === "ok" ? "debit" : "credit",
        amount: debit.kind === "ok" ? debit.text : credit.kind === "ok" ? credit.text : "",
        narration: line.narration.trim(),
      });
    }
  });
  return { lines: wire, problems };
}

// ---------------------------------------------------------------------------------------------------------------
// Ledger search (the typeahead)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Ledgers matching what was typed: every word must appear in the name, code or group path (any case). Best matches
 * first: names that start with the first word, then names with a word that starts with it ("rent" finds "Shop Rent"
 * before "Current Account"), then names that contain it anywhere, then matches only in the code or path; ties keep
 * their order.
 */
export function searchLedgers(options: readonly LedgerChoice[], query: string, max = 50): LedgerChoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return options.slice(0, max);
  const first = words[0] ?? "";
  const ranked: { option: LedgerChoice; rank: number; order: number }[] = [];
  options.forEach((option, order) => {
    const name = option.name.toLowerCase();
    const haystack = `${name} ${(option.code ?? "").toLowerCase()} ${option.path.toLowerCase()}`;
    if (!words.every((w) => haystack.includes(w))) return;
    const rank = name.startsWith(first)
      ? 0
      : name.split(/[^a-z0-9]+/).some((part) => part.startsWith(first))
        ? 1
        : name.includes(first)
          ? 2
          : 3;
    ranked.push({ option, rank, order });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return ranked.slice(0, max).map((r) => r.option);
}

// ---------------------------------------------------------------------------------------------------------------
// Financial-year hint under the date
// ---------------------------------------------------------------------------------------------------------------

export type YearHint =
  { kind: "none" } | { kind: "open"; label: string } | { kind: "locked"; label: string } | { kind: "missing" };

/** Which financial year a date falls in (ISO dates compare correctly as text). Only a hint: posting re-checks. */
export function yearHint(date: string, years: readonly YearChoice[]): YearHint {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { kind: "none" };
  const year = years.find((y) => y.startDate <= date && date <= y.endDate);
  if (!year) return { kind: "missing" };
  return { kind: year.status === "open" ? "open" : "locked", label: year.label };
}

// ---------------------------------------------------------------------------------------------------------------
// Form state returned by the server actions
// ---------------------------------------------------------------------------------------------------------------

/** What an action returns to a form. `token` lets the form add a helpful link (for example to Financial years). */
export interface VoucherActionState extends FormState {
  token?: string | null;
}
export const INITIAL_VOUCHER_STATE: VoucherActionState = { error: null };

/** A line as the server returns a saved draft for editing. */
export function lineFromSaved(
  key: string,
  saved: {
    ledgerId: string;
    ledgerName: string;
    side: "debit" | "credit";
    debit: string;
    credit: string;
    narration: string | null;
  },
): LineState {
  return {
    key,
    ledgerId: saved.ledgerId,
    ledgerLabel: saved.ledgerName,
    debit: saved.side === "debit" ? saved.debit : "",
    credit: saved.side === "credit" ? saved.credit : "",
    narration: saved.narration ?? "",
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Numbering preview
// ---------------------------------------------------------------------------------------------------------------

export const PREFIX_PATTERN = /^[A-Za-z0-9/_-]{0,10}$/;

/**
 * What the first number of a series looks like with this numbering: the prefix, then the counter zero-padded to at
 * least `minDigits` (never cut short: the database pads, it does not truncate). `null` when the settings are not valid.
 * A preview only: the database assigns the real numbers, gaplessly, when a voucher is posted.
 */
export function exampleNumber(prefix: string, minDigits: string): string | null {
  const digits = /^\d{1,2}$/.test(minDigits.trim()) ? Number.parseInt(minDigits.trim(), 10) : Number.NaN;
  if (!PREFIX_PATTERN.test(prefix.trim()) || !Number.isInteger(digits) || digits < 1 || digits > 10) return null;
  return `${prefix.trim()}${"0".repeat(digits - 1)}1`;
}
