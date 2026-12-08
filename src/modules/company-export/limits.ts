/**
 * The size limits of the whole-company export and the names of its files (pure; unit-tested).
 *
 * WHY THESE CAPS. The export is built in memory inside ONE database transaction (all files from the same moment) and the
 * database boundary gives a transaction 20 seconds (`src/lib/db/context.server.ts`). 200,000 rows in any one file and
 * 100 MB of CSV in total are far above a small company's books (a few thousand vouchers a year) and keep the work well
 * inside that time and a few hundred megabytes of memory. Beyond a cap the export is REFUSED with a fixed message (the
 * person is told to contact the administrator); it is never cut short and never times out silently. Streaming and
 * scheduled exports for large companies are a hosted-phase item.
 */

/** The `scope` of the `audit.exported` event this export records (filter summary, never any data); the page finds the last one by it. */
export const EXPORT_SCOPE = "company data export";

/** The most data rows (header not counted) in any one CSV file. */
export const MAX_ROWS_PER_FILE = 200_000;
/** The most bytes of CSV in the whole bundle, before the ZIP headers. */
export const MAX_BUNDLE_BYTES = 100 * 1024 * 1024;
/** The audit trail is read this many rows at a time and turned into text at once, so its heavy JSON images are never all in memory. */
export const AUDIT_CHUNK_ROWS = 5_000;
/** The bundle is read again up to this many times when the books change while it is being read. */
export const MAX_ATTEMPTS = 3;

/** True when a file of `rows` data rows is within the cap. */
export const withinRowCap = (rows: number): boolean => Number.isInteger(rows) && rows >= 0 && rows <= MAX_ROWS_PER_FILE;

/**
 * A lower-case ASCII word-and-hyphen form of a name: accents are removed, anything else that is not a letter or digit
 * becomes a single hyphen, and the result is at most `max` characters. A name with no Latin letters or digits at all (for
 * example one written only in Devanagari) gives `fallback`.
 */
export function slugify(name: string, max: number, fallback: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cut = ascii.slice(0, max).replace(/-+$/g, "");
  return cut === "" ? fallback : cut;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
export const SAFE_ZIP_NAME = /^khata-grid-[a-z0-9][a-z0-9-]{0,40}-(\d{4}-\d{2}-\d{2}|export)\.zip$/;

/**
 * `khata-grid-<company-slug>-<YYYY-MM-DD>.zip`. The company name is typed by a person, so it never reaches a header as it
 * is: only the slug does, and the result is checked against `SAFE_ZIP_NAME` (a name that fails the check becomes
 * `khata-grid-company-<date>.zip`). `istDay` is the India-time date of the export.
 */
export function exportFileName(companyName: string, istDay: string): string {
  const day = ISO_DAY.test(istDay) ? istDay : "export";
  const name = `khata-grid-${slugify(companyName, 40, "company")}-${day}.zip`;
  return SAFE_ZIP_NAME.test(name) ? name : `khata-grid-company-${day}.zip`;
}

/** `trial_balance_<year label>.csv` (`trial_balance_2026-27.csv`); a repeated label gets `_2`, `_3` ... so no two files share a name. */
export function trialBalanceFileName(yearLabel: string, taken: ReadonlySet<string>): string {
  const base = `trial_balance_${slugify(yearLabel, 40, "year")}`;
  let name = `${base}.csv`;
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}.csv`;
  return name;
}
