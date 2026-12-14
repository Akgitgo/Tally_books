/**
 * Report periods: shapes, validation and defaults. Pure string work (no `Date` parsing of user text, no time zone
 * surprises), so it is unit-tested without a database. Query-string values are UNTRUSTED INPUT: everything here
 * validates them before any query runs (TIR-004: report filters are inputs, never proof of anything).
 */
import { z } from "zod";

/** An inclusive date range, both ends `YYYY-MM-DD`. */
export interface Period {
  from: string;
  to: string;
}

export const MIN_REPORT_DATE = "2000-01-01";
export const MAX_REPORT_DATE = "2100-12-31";

const DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysIn = (year: number, month: number): number =>
  month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

/** A real calendar date in `YYYY-MM-DD` form between 2000 and 2100 (the same bounds the database enforces). */
export function isReportDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = DATE_SHAPE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

const reportDate = z.string().refine(isReportDate);

/** `from` and `to` are real dates in range and `from <= to` (ISO strings compare correctly as text). */
export const periodSchema = z
  .object({ from: reportDate, to: reportDate })
  .refine((p) => p.from <= p.to)
  .transform((p): Period => ({ from: p.from, to: p.to }));

/** The Period for `raw`, or `null` when it is not valid. */
export function parsePeriod(raw: unknown): Period | null {
  const parsed = periodSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** What the person asked for in the query string. */
export type PeriodParams = { kind: "none" } | { kind: "ok"; period: Period } | { kind: "invalid"; message: string };

export const PERIOD_MESSAGES = {
  both: "Enter both a first and a last date.",
  invalid: "Enter real dates between 2000 and 2100, with the first date not after the last.",
} as const;

/** Reads `from` and `to` from a Next.js `searchParams` object. A repeated or empty-but-present value is invalid. */
export function readPeriodParams(raw: Readonly<Record<string, string | string[] | undefined>>): PeriodParams {
  const { from, to } = raw;
  if (from === undefined && to === undefined) return { kind: "none" };
  if (from === undefined || to === undefined) return { kind: "invalid", message: PERIOD_MESSAGES.both };
  if (typeof from !== "string" || typeof to !== "string") return { kind: "invalid", message: PERIOD_MESSAGES.invalid };
  if (from === "" && to === "") return { kind: "none" };
  if (from === "" || to === "") return { kind: "invalid", message: PERIOD_MESSAGES.both };
  const period = parsePeriod({ from, to });
  return period ? { kind: "ok", period } : { kind: "invalid", message: PERIOD_MESSAGES.invalid };
}

/** What the person asked for as a ledger. */
export type LedgerParam = { kind: "none" } | { kind: "ok"; ledgerId: string } | { kind: "invalid" };

/** Any 8-4-4-4-12 hexadecimal id (the database column is `uuid`). It is a TARGET resolved inside the verified company. */
export const ledgerIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/);

export function readLedgerParam(raw: Readonly<Record<string, string | string[] | undefined>>): LedgerParam {
  const { ledgerId } = raw;
  if (ledgerId === undefined || ledgerId === "") return { kind: "none" };
  const parsed = ledgerIdSchema.safeParse(ledgerId);
  return parsed.success ? { kind: "ok", ledgerId: parsed.data.toLowerCase() } : { kind: "invalid" };
}

/** A financial year as the period picker needs it. */
export interface ReportYear {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  status: "open" | "locked";
}

/**
 * Today in India (UTC+05:30, no daylight saving) as `YYYY-MM-DD`. The books are in rupees for Indian companies, and a
 * server running in UTC must not call 1 a.m. on the 1st "yesterday". Only used to pick a default period.
 */
export function todayInIndia(now: Date): string {
  const shifted = new Date(now.getTime() + 330 * 60_000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

/** The financial year that contains `today`, else the latest one (by start date); `null` when there is none. */
export function defaultPeriod(years: readonly ReportYear[], today: string): Period | null {
  const containing = years.find((y) => y.startDate <= today && today <= y.endDate);
  const chosen = containing ?? [...years].sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  return chosen ? { from: chosen.startDate, to: chosen.endDate } : null;
}

/** The id of the financial year whose dates are exactly `period`, else `""` (custom dates). */
export function matchingYearId(years: readonly ReportYear[], period: Period | null): string {
  if (!period) return "";
  return years.find((y) => y.startDate === period.from && y.endDate === period.to)?.id ?? "";
}

/**
 * `iso` moved by `days` calendar days (negative = earlier), as `YYYY-MM-DD`. Integer arithmetic in UTC, so it never
 * depends on the machine's time zone; `null` when `iso` is not a real report date or the result leaves 2000..2100.
 */
export function addDays(iso: string, days: number): string | null {
  if (!isReportDate(iso) || !Number.isInteger(days)) return null;
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const moved = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number): string => String(n).padStart(2, "0");
  const out = `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
  return isReportDate(out) ? out : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-04-01" -> "1 Apr 2026". Pure string work; anything that is not a date is returned as it is. */
export function readableDate(iso: string): string {
  const m = DATE_SHAPE.exec(iso);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}
