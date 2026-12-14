/**
 * Quick period presets for the report toolbar ("Whole financial year", "This month", "Last month"). Pure string work on
 * `YYYY-MM-DD` text with plain calendar logic (no `Date`, no time zone, no money): the server passes in today's date in
 * India, and the result is only ever a link to the same report with `from` / `to` set. The report page validates the
 * dates again, exactly as it does for a typed period.
 */

export interface DateRange {
  from: string;
  to: string;
}

export interface YearRange extends DateRange {
  id: string;
}

export interface PeriodPreset extends DateRange {
  id: "year" | "this-month" | "last-month";
  label: string;
}

const DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

const pad = (n: number): string => String(n).padStart(2, "0");
const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysIn = (year: number, month: number): number =>
  month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

/**
 * The whole calendar month that is `offset` months from the month of `today` (0 = this month, -1 = last month), or
 * `null` when `today` is not a date or the month falls outside the supported years (2000 to 2100).
 */
export function monthRange(today: string, offset: number): DateRange | null {
  const m = DATE_SHAPE.exec(today);
  if (!m) return null;
  const index = Number(m[1]) * 12 + (Number(m[2]) - 1) + offset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(daysIn(year, month))}` };
}

/** The financial year that contains `date` (inclusive ends), else `null`. */
export function yearContaining(years: readonly YearRange[], date: string): YearRange | null {
  return years.find((y) => y.from <= date && date <= y.to) ?? null;
}

/**
 * The presets for a report. "Whole financial year" is the year that contains the period now shown (so a person
 * looking at an earlier year can jump back to all of that year), else `fallbackYear` (the company's default period).
 */
export function buildPresets({
  today,
  years,
  current,
  fallbackYear,
}: {
  today: string;
  years: readonly YearRange[];
  /** The period the report shows now (valid dates), or `null`. */
  current: DateRange | null;
  fallbackYear: DateRange | null;
}): PeriodPreset[] {
  const presets: PeriodPreset[] = [];
  const year = (current ? yearContaining(years, current.from) : null) ?? fallbackYear;
  if (year) presets.push({ id: "year", label: "Whole financial year", from: year.from, to: year.to });
  const thisMonth = monthRange(today, 0);
  if (thisMonth) presets.push({ id: "this-month", label: "This month", ...thisMonth });
  const lastMonth = monthRange(today, -1);
  if (lastMonth) presets.push({ id: "last-month", label: "Last month", ...lastMonth });
  return presets;
}

export interface AsOnPreset {
  id: "today" | "last-month-end" | "year-end";
  label: string;
  date: string;
}

/**
 * Quick dates for a report "as at" one date (the Balance Sheet): today, the end of last month, and the end of the
 * financial year that contains the date now shown (else the one that contains today, else `fallbackYear`).
 */
export function buildAsOnPresets({
  today,
  years,
  current,
  fallbackYear,
}: {
  today: string;
  years: readonly YearRange[];
  /** The date the report shows now (a valid date), or `null`. */
  current: string | null;
  fallbackYear: DateRange | null;
}): AsOnPreset[] {
  const presets: AsOnPreset[] = [];
  if (DATE_SHAPE.test(today)) presets.push({ id: "today", label: "Today", date: today });
  const lastMonth = monthRange(today, -1);
  if (lastMonth) presets.push({ id: "last-month-end", label: "End of last month", date: lastMonth.to });
  const year = (current ? yearContaining(years, current) : null) ?? yearContaining(years, today) ?? fallbackYear;
  if (year) presets.push({ id: "year-end", label: "End of financial year", date: year.to });
  return presets;
}
