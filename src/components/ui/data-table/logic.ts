import { Money } from "@/lib/money";

/**
 * The pure logic behind the data-table primitives: sorting, searching, paging and URL building. No React and no
 * database, so every rule is unit-tested (logic.test.ts).
 *
 * Money and quantities are DECIMAL STRINGS. They are ordered with the `Money` type (BigInt minor units); there is no
 * `parseFloat`, no `Number()` and no arithmetic on an amount anywhere in this file. Page numbers and counts are plain
 * integers (they are not money).
 */

export type SortDir = "asc" | "desc";
export type SortType = "text" | "decimal" | "date";
export interface SortState {
  key: string;
  dir: SortDir;
}

/** A value a column can be sorted or searched by. `null`/`undefined`/"" are "empty" and always sort last. */
export type CellValue = string | null | undefined;

const isEmpty = (value: CellValue): value is null | undefined | "" => value === null || value === undefined || value === "";

const TEXT_COLLATOR = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** Text order: case-insensitive, digits compared as numbers ("item 2" before "item 10"). */
export function compareText(a: string, b: string): number {
  return TEXT_COLLATOR.compare(a, b);
}

/**
 * Exact order of two decimal strings ("1500.00", "-3.50"). Both are parsed with the `Money` type; a text that is not a
 * valid amount sorts after every valid one (then by text) instead of being guessed at.
 */
export function compareDecimalStrings(a: string, b: string): number {
  const x = Money.tryParse(a);
  const y = Money.tryParse(b);
  if (x.ok && y.ok) return Money.compare(x.value, y.value);
  if (x.ok) return -1;
  if (y.ok) return 1;
  return compareText(a, b);
}

/** ISO dates ("2026-04-01") and ISO timestamps order correctly as plain strings: no Date object, no time zone. */
export function compareIsoDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareValues(a: string, b: string, type: SortType): number {
  switch (type) {
    case "decimal":
      return compareDecimalStrings(a, b);
    case "date":
      return compareIsoDates(a, b);
    default:
      return compareText(a, b);
  }
}

export interface SortSpec<Row> {
  value: (row: Row) => CellValue;
  type: SortType;
  dir: SortDir;
}

/**
 * A NEW array in the requested order. Stable: rows that compare equal keep their original order in both directions
 * (the index is the final tie-break, it is not reversed). Empty values sort last whichever way the column is sorted.
 */
export function sortRows<Row>(rows: readonly Row[], spec: SortSpec<Row> | null): Row[] {
  if (!spec) return [...rows];
  const sign = spec.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: spec.value(row) }))
    .sort((a, b) => {
      const aEmpty = isEmpty(a.value);
      const bEmpty = isEmpty(b.value);
      if (aEmpty || bEmpty) return aEmpty === bEmpty ? a.index - b.index : aEmpty ? 1 : -1;
      const order = compareValues(a.value as string, b.value as string, spec.type);
      return order !== 0 ? sign * order : a.index - b.index;
    })
    .map((entry) => entry.row);
}

/** The next sort when a column header is activated: ascending, then descending, then back to the default order. */
export function nextSort(current: SortState | null, key: string): SortState | null {
  if (!current || current.key !== key) return { key, dir: "asc" };
  return current.dir === "asc" ? { key, dir: "desc" } : null;
}

/** `aria-sort` for a header cell. */
export function ariaSortFor(current: SortState | null, key: string): "ascending" | "descending" | "none" {
  if (!current || current.key !== key) return "none";
  return current.dir === "asc" ? "ascending" : "descending";
}

/** Lower-cased, trimmed, single-spaced: what both the search words and the searched text are reduced to. */
export function normalizeSearch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Every word typed must appear somewhere in the row (any order, any case). An empty query keeps every row. */
export function filterRows<Row>(rows: readonly Row[], query: string, text: (row: Row) => string): Row[] {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const haystack = normalizeSearch(text(row));
    return words.every((word) => haystack.includes(word));
  });
}

export interface PageRange {
  /** The page shown (1-based, clamped into range). */
  page: number;
  pageCount: number;
  /** Zero-based index of the first row of this page. */
  offset: number;
  /** One-based number of the first row shown (0 when there are no rows). */
  from: number;
  /** One-based number of the last row shown (0 when there are no rows). */
  to: number;
  /** How many rows there are in all (every page). */
  rowCount: number;
}

/** A positive whole number from untrusted input (`?page=`), otherwise `fallback`. */
export function wholeNumber(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : fallback;
}

/** Where a page sits among `rows` rows. A page past the end is clamped to the last one; zero rows is one empty page. */
export function pageRange(rows: number, page: number, pageSize: number): PageRange {
  const size = Math.max(1, Math.floor(pageSize));
  const count = Math.max(0, Math.floor(rows));
  const pageCount = Math.max(1, Math.ceil(count / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const offset = (current - 1) * size;
  const shown = Math.max(0, Math.min(size, count - offset));
  return {
    page: current,
    pageCount,
    offset,
    from: shown === 0 ? 0 : offset + 1,
    to: shown === 0 ? 0 : offset + shown,
    rowCount: count,
  };
}

/** "Showing 26-50 of 312" (or "Showing 3 of 3" when everything fits on one page; "No rows" for none). */
export function describeRange(range: PageRange, noun = "rows"): string {
  if (range.rowCount === 0) return `No ${noun}`;
  if (range.from === 1 && range.to === range.rowCount) return `Showing ${range.rowCount} of ${range.rowCount}`;
  return `Showing ${range.from}-${range.to} of ${range.rowCount}`;
}

export type PageItem = number | "gap";

/**
 * The page numbers to show: the first, the last, the current one and its neighbours, with "gap" where pages are left
 * out. Never more than `2 * siblings + 5` items, and always a gap rather than a single hidden page.
 */
export function pageWindow(page: number, pageCount: number, siblings = 1): PageItem[] {
  const last = Math.max(1, Math.floor(pageCount));
  const current = Math.min(Math.max(1, Math.floor(page)), last);
  const slots = 2 * siblings + 5;
  if (last <= slots) return Array.from({ length: last }, (_, i) => i + 1);
  const left = Math.max(current - siblings, 1);
  const right = Math.min(current + siblings, last);
  const showLeftGap = left > 3;
  const showRightGap = right < last - 2;
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (!showLeftGap && showRightGap) return [...range(1, 3 + 2 * siblings), "gap", last];
  if (showLeftGap && !showRightGap) return [1, "gap", ...range(last - (2 + 2 * siblings), last)];
  return [1, "gap", ...range(left, right), "gap", last];
}

/** A URL with the given search parameters: `null`, `undefined` and "" are left out, so a default never clutters it. */
export function buildHref(base: string, params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `${base}?${text}` : base;
}
