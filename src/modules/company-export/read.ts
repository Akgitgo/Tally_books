import "server-only";
import type { Tx } from "@/lib/db";
import { auditCsvRows, loadAuditChunk, readRetention } from "@/modules/audit";
import { OPENING_NARRATION } from "@/modules/opening-balances";
import { loadCompanyPolicies } from "@/modules/policies";
import { trialBalanceInTransaction } from "@/modules/reports";
import { AUDIT_CHUNK_ROWS, EXPORT_SCOPE, withinRowCap } from "./limits";
import type {
  AdjustmentLineRow,
  CompanyProfileRow,
  ExportData,
  ExportMoment,
  GroupRow,
  InvoiceLineRow,
  InvoiceRow,
  ItemRow,
  LedgerRow,
  MemberRow,
  MovementRow,
  OpeningRow,
  VoucherLineRow,
  VoucherRow,
  YearRow,
  YearTrialBalance,
} from "./types";

/**
 * Reads the whole company for the export (D-063), inside the company transaction the caller opened with `readInCompany`:
 * every query is the verified person's own (row-level security applies on top of the explicit company predicate), nothing
 * is written here, and no database function was added for it. Amounts and quantities are read as decimal TEXT; people are
 * read as NAMES only (no user id and no e-mail address leaves the database); instants are India time with the offset.
 *
 * ONE TRANSACTION, ONE MOMENT. The database default isolation gives each statement its own snapshot, so a second person
 * posting a voucher while the bundle is being read could split a voucher from its lines. To make that visible instead of
 * silent, the row counts and the newest audit row are read before and after: if anything changed (every change to the
 * books writes an audit row) the read is reported as `changed` and the caller reads again.
 */

/** The counts that must not move while the bundle is read, plus the newest audit row (every change writes one). */
export interface Fingerprint {
  groups: number;
  ledgers: number;
  years: number;
  vouchers: number;
  voucherLines: number;
  invoices: number;
  invoiceLines: number;
  items: number;
  movements: number;
  adjustmentLines: number;
  members: number;
  audit: number;
  auditNewest: string;
}

async function fingerprint(tx: Tx): Promise<Fingerprint> {
  const [row] = await tx.$queryRaw<Fingerprint[]>`
    SELECT (SELECT count(*) FROM app.account_groups WHERE company_id = app.current_company_id())::int AS groups,
           (SELECT count(*) FROM app.ledgers WHERE company_id = app.current_company_id())::int AS ledgers,
           (SELECT count(*) FROM app.financial_years WHERE company_id = app.current_company_id())::int AS years,
           (SELECT count(*) FROM app.vouchers WHERE company_id = app.current_company_id())::int AS vouchers,
           (SELECT count(*) FROM app.voucher_lines WHERE company_id = app.current_company_id())::int AS "voucherLines",
           (SELECT count(*) FROM app.invoices WHERE company_id = app.current_company_id())::int AS invoices,
           (SELECT count(*) FROM app.invoice_lines WHERE company_id = app.current_company_id())::int AS "invoiceLines",
           (SELECT count(*) FROM app.items WHERE company_id = app.current_company_id())::int AS items,
           (SELECT count(*) FROM app.stock_movements WHERE company_id = app.current_company_id())::int AS movements,
           (SELECT count(*) FROM app.stock_adjustment_lines WHERE company_id = app.current_company_id())::int AS "adjustmentLines",
           (SELECT count(*) FROM app.memberships WHERE company_id = app.current_company_id())::int AS members,
           (SELECT count(*) FROM app.audit_log WHERE company_id = app.current_company_id())::int AS audit,
           (SELECT coalesce(max(id), 0) FROM app.audit_log WHERE company_id = app.current_company_id())::text AS "auditNewest"`;
  if (!row) throw new Error("company_export_fingerprint_missing");
  return row;
}

/** True when any file would exceed the row cap (checked from the counts, before the heavy reads). */
export function exceedsRowCap(f: Fingerprint): boolean {
  return [
    f.groups,
    f.ledgers,
    f.years,
    f.vouchers,
    f.voucherLines,
    f.invoices,
    f.invoiceLines,
    f.items,
    f.movements,
    f.adjustmentLines,
    f.members,
    f.audit,
  ].some((n) => !withinRowCap(n));
}

const sameFingerprint = (a: Fingerprint, b: Fingerprint): boolean =>
  (Object.keys(a) as (keyof Fingerprint)[]).every((key) => a[key] === b[key]);

export type ReadOutcome =
  { kind: "data"; data: ExportData; moment: ExportMoment } | { kind: "too_large" } | { kind: "changed" };

async function readMoment(tx: Tx): Promise<ExportMoment> {
  const [row] = await tx.$queryRaw<ExportMoment[]>`
    WITH t AS (SELECT clock_timestamp() AS at)
    SELECT to_char(t.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS utc,
           to_char(t.at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS ist
      FROM t`;
  if (!row) throw new Error("company_export_clock_missing");
  return row;
}

async function readCompany(tx: Tx): Promise<CompanyProfileRow> {
  const [row] = await tx.$queryRaw<CompanyProfileRow[]>`
    SELECT c.name, c.legal_name AS "legalName", c.base_currency AS "baseCurrency", c.fy_start_month::int AS "fyStartMonth",
           c.books_begin_date::text AS "booksBeginDate", c.is_active AS "isActive",
           to_char(c.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "createdAtIst"
      FROM app.companies c WHERE c.id = app.current_company_id()`;
  if (!row) throw new Error("company_export_company_missing");
  return row;
}

async function readYears(tx: Tx, retentionYears: number): Promise<YearRow[]> {
  // The same keep-until expression as `loadYearRetentions` in the audit module (a database test compares the two).
  return tx.$queryRaw<YearRow[]>`
    SELECT f.id::text AS id, f.label, f.start_date::text AS "startDate", f.end_date::text AS "endDate", f.status,
           f.status_reason AS "statusReason",
           to_char(f.status_changed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "statusChangedAtIst",
           CASE WHEN f.status_changed_by IS NULL THEN NULL ELSE coalesce(u.full_name, '') END AS "statusChangedBy",
           f.audit_report_issued_on::text AS "auditReportIssuedOn",
           (f.audit_report_issued_on + make_interval(years => ${retentionYears}::int))::date::text AS "keepUntil"
      FROM app.financial_years f
      LEFT JOIN app.users u ON u.id = f.status_changed_by
     WHERE f.company_id = app.current_company_id()
     ORDER BY f.start_date, f.id`;
}

async function readGroups(tx: Tx): Promise<GroupRow[]> {
  return tx.$queryRaw<GroupRow[]>`
    WITH RECURSIVE tree AS (
      SELECT g.id, g.name::text AS path, 1 AS depth
        FROM app.account_groups g WHERE g.company_id = app.current_company_id() AND g.parent_id IS NULL
      UNION ALL
      SELECT c.id, t.path || ' / ' || c.name, t.depth + 1
        FROM app.account_groups c JOIN tree t ON c.parent_id = t.id
       WHERE c.company_id = app.current_company_id() AND t.depth < 12
    )
    SELECT g.id::text AS id, g.parent_id::text AS "parentId", g.name, t.path, g.nature,
           g.is_system AS "isSystem", g.is_active AS "isActive",
           to_char(g.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "createdAtIst",
           CASE WHEN g.created_by IS NULL THEN NULL ELSE coalesce(u.full_name, '') END AS "createdBy"
      FROM app.account_groups g
      LEFT JOIN tree t ON t.id = g.id
      LEFT JOIN app.users u ON u.id = g.created_by
     WHERE g.company_id = app.current_company_id()
     ORDER BY lower(coalesce(t.path, g.name)), g.id`;
}

async function readLedgers(tx: Tx): Promise<LedgerRow[]> {
  return tx.$queryRaw<LedgerRow[]>`
    WITH RECURSIVE tree AS (
      SELECT g.id, g.name::text AS path, 1 AS depth
        FROM app.account_groups g WHERE g.company_id = app.current_company_id() AND g.parent_id IS NULL
      UNION ALL
      SELECT c.id, t.path || ' / ' || c.name, t.depth + 1
        FROM app.account_groups c JOIN tree t ON c.parent_id = t.id
       WHERE c.company_id = app.current_company_id() AND t.depth < 12
    )
    SELECT l.id::text AS id, l.group_id::text AS "groupId", t.path AS "groupPath", l.name, l.code, l.description,
           l.party_kind AS "partyKind", l.is_active AS "isActive",
           to_char(l.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "createdAtIst",
           CASE WHEN l.created_by IS NULL THEN NULL ELSE coalesce(u.full_name, '') END AS "createdBy"
      FROM app.ledgers l
      LEFT JOIN tree t ON t.id = l.group_id
      LEFT JOIN app.users u ON u.id = l.created_by
     WHERE l.company_id = app.current_company_id()
     ORDER BY lower(l.name), l.id`;
}

/** The lines of the opening-balances journals: the same test the opening-balances screen uses (a non-discarded journal narrated exactly so, dated on the first day of a year). */
async function readOpeningBalances(tx: Tx): Promise<OpeningRow[]> {
  return tx.$queryRaw<OpeningRow[]>`
    SELECT fy.label AS "yearLabel", v.id::text AS "voucherId", v.number AS "voucherNumber", v.status AS "voucherStatus",
           v.voucher_date::text AS "voucherDate",
           EXISTS (SELECT 1 FROM app.voucher_reversals r WHERE r.company_id = v.company_id AND r.original_id = v.id) AS reversed,
           l.ledger_id::text AS "ledgerId", lg.name AS "ledgerName", l.debit::text AS debit, l.credit::text AS credit
      FROM app.vouchers v
      JOIN app.financial_years fy ON fy.company_id = v.company_id AND fy.start_date = v.voucher_date
      JOIN app.voucher_lines l ON l.company_id = v.company_id AND l.voucher_id = v.id
      JOIN app.ledgers lg ON lg.company_id = l.company_id AND lg.id = l.ledger_id
     WHERE v.company_id = app.current_company_id()
       AND v.voucher_type = 'journal' AND v.status <> 'discarded' AND v.narration = ${OPENING_NARRATION}::text
     ORDER BY fy.start_date, v.created_at, v.id, l.line_no`;
}

async function readVouchers(tx: Tx): Promise<VoucherRow[]> {
  return tx.$queryRaw<VoucherRow[]>`
    SELECT v.id::text AS id, v.voucher_type AS type, v.number, v.voucher_date::text AS date, fy.label AS "yearLabel",
           v.status, v.narration, v.replaces_voucher_id::text AS "replacesId",
           rv_of.original_id::text AS "reversesId", rv_by.reversal_id::text AS "reversedById", rv_by.reason AS "reversalReason",
           to_char(rv_by.reversed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "reversedAtIst",
           CASE WHEN rv_by.reversed_by IS NULL THEN NULL ELSE coalesce(ur.full_name, '') END AS "reversedBy",
           v.is_year_end_closing AS "isYearEndClosing",
           to_char(v.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "createdAtIst",
           CASE WHEN v.created_by IS NULL THEN NULL ELSE coalesce(uc.full_name, '') END AS "createdBy",
           to_char(v.posted_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "postedAtIst",
           CASE WHEN v.posted_by IS NULL THEN NULL ELSE coalesce(up.full_name, '') END AS "postedBy",
           to_char(v.discarded_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "discardedAtIst",
           CASE WHEN v.discarded_by IS NULL THEN NULL ELSE coalesce(ud.full_name, '') END AS "discardedBy"
      FROM app.vouchers v
      LEFT JOIN app.financial_years fy ON fy.company_id = v.company_id AND fy.id = v.fy_id
      LEFT JOIN app.voucher_reversals rv_of ON rv_of.company_id = v.company_id AND rv_of.reversal_id = v.id
      LEFT JOIN app.voucher_reversals rv_by ON rv_by.company_id = v.company_id AND rv_by.original_id = v.id
      LEFT JOIN app.users uc ON uc.id = v.created_by
      LEFT JOIN app.users up ON up.id = v.posted_by
      LEFT JOIN app.users ud ON ud.id = v.discarded_by
      LEFT JOIN app.users ur ON ur.id = rv_by.reversed_by
     WHERE v.company_id = app.current_company_id()
     ORDER BY v.voucher_date, v.voucher_type, length(v.number), v.number, v.id`;
}

async function readVoucherLines(tx: Tx): Promise<VoucherLineRow[]> {
  return tx.$queryRaw<VoucherLineRow[]>`
    SELECT l.voucher_id::text AS "voucherId", v.number AS "voucherNumber", v.voucher_type AS "voucherType",
           v.voucher_date::text AS "voucherDate", v.status AS "voucherStatus", l.line_no::int AS "lineNo",
           l.ledger_id::text AS "ledgerId", lg.name AS "ledgerName", l.debit::text AS debit, l.credit::text AS credit,
           l.line_kind AS "lineKind", l.narration
      FROM app.voucher_lines l
      JOIN app.vouchers v ON v.company_id = l.company_id AND v.id = l.voucher_id
      JOIN app.ledgers lg ON lg.company_id = l.company_id AND lg.id = l.ledger_id
     WHERE l.company_id = app.current_company_id()
     ORDER BY v.voucher_date, v.voucher_type, length(v.number), v.number, v.id, l.line_no`;
}

async function readInvoices(tx: Tx): Promise<InvoiceRow[]> {
  return tx.$queryRaw<InvoiceRow[]>`
    SELECT i.voucher_id::text AS "voucherId", i.kind, v.number, v.voucher_date::text AS date, v.status,
           i.party_ledger_id::text AS "partyId", pl.name AS "partyName", i.due_date::text AS "dueDate",
           i.party_reference AS "partyReference", i.notes, i.subtotal::text AS subtotal, i.round_off::text AS "roundOff",
           i.total::text AS total
      FROM app.invoices i
      JOIN app.vouchers v ON v.company_id = i.company_id AND v.id = i.voucher_id
      JOIN app.ledgers pl ON pl.company_id = i.company_id AND pl.id = i.party_ledger_id
     WHERE i.company_id = app.current_company_id()
     ORDER BY v.voucher_date, i.kind, length(v.number), v.number, i.voucher_id`;
}

async function readInvoiceLines(tx: Tx): Promise<InvoiceLineRow[]> {
  return tx.$queryRaw<InvoiceLineRow[]>`
    SELECT il.voucher_id::text AS "voucherId", v.number AS "invoiceNumber", i.kind, il.line_no::int AS "lineNo",
           il.description, il.item_id::text AS "itemId", it.name AS "itemName", il.quantity::text AS quantity,
           il.rate::text AS rate, il.amount::text AS amount, il.ledger_id::text AS "ledgerId", lg.name AS "ledgerName"
      FROM app.invoice_lines il
      JOIN app.invoices i ON i.company_id = il.company_id AND i.voucher_id = il.voucher_id
      JOIN app.vouchers v ON v.company_id = il.company_id AND v.id = il.voucher_id
      JOIN app.ledgers lg ON lg.company_id = il.company_id AND lg.id = il.ledger_id
      LEFT JOIN app.items it ON it.company_id = il.company_id AND it.id = il.item_id
     WHERE il.company_id = app.current_company_id()
     ORDER BY v.voucher_date, i.kind, length(v.number), v.number, il.voucher_id, il.line_no`;
}

async function readItems(tx: Tx): Promise<ItemRow[]> {
  return tx.$queryRaw<ItemRow[]>`
    SELECT it.id::text AS id, it.name, it.code, it.unit, it.is_active AS "isActive",
           it.sale_rate::text AS "saleRate", it.purchase_rate::text AS "purchaseRate",
           coalesce(sp.qty::text, '0.000') AS "onHand", coalesce(sp.value::text, '0.00') AS "stockValue",
           to_char(it.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "createdAtIst",
           CASE WHEN it.created_by IS NULL THEN NULL ELSE coalesce(u.full_name, '') END AS "createdBy"
      FROM app.items it
      LEFT JOIN app.stock_positions sp ON sp.company_id = it.company_id AND sp.item_id = it.id
      LEFT JOIN app.users u ON u.id = it.created_by
     WHERE it.company_id = app.current_company_id()
     ORDER BY lower(it.name), it.id`;
}

async function readMovements(tx: Tx): Promise<MovementRow[]> {
  return tx.$queryRaw<MovementRow[]>`
    SELECT m.posting_seq::text AS "postingSeq", m.id::text AS id, m.movement_date::text AS date,
           m.item_id::text AS "itemId", it.name AS "itemName", m.voucher_id::text AS "voucherId",
           v.number AS "voucherNumber", v.voucher_type AS "voucherType", m.line_no::int AS "lineNo",
           m.movement_type AS type, m.qty_in::text AS "qtyIn", m.qty_out::text AS "qtyOut",
           m.value_in::text AS "valueIn", m.value_out::text AS "valueOut",
           m.reverses_movement_id::text AS "reversesId",
           to_char(m.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "recordedAtIst"
      FROM app.stock_movements m
      JOIN app.items it ON it.company_id = m.company_id AND it.id = m.item_id
      JOIN app.vouchers v ON v.company_id = m.company_id AND v.id = m.voucher_id
     WHERE m.company_id = app.current_company_id()
     ORDER BY m.posting_seq`;
}

async function readAdjustmentLines(tx: Tx): Promise<AdjustmentLineRow[]> {
  return tx.$queryRaw<AdjustmentLineRow[]>`
    SELECT a.voucher_id::text AS "voucherId", v.number AS "voucherNumber", v.status AS "voucherStatus",
           v.voucher_date::text AS "voucherDate", a.line_no::int AS "lineNo", a.item_id::text AS "itemId",
           it.name AS "itemName", a.direction, a.quantity::text AS quantity, a.value::text AS value, a.reason
      FROM app.stock_adjustment_lines a
      JOIN app.vouchers v ON v.company_id = a.company_id AND v.id = a.voucher_id
      JOIN app.items it ON it.company_id = a.company_id AND it.id = a.item_id
     WHERE a.company_id = app.current_company_id()
     ORDER BY v.voucher_date, length(v.number), v.number, a.voucher_id, a.line_no`;
}

/** Name, role, state and the day added: NOT the e-mail address and NOT the user id (neither is selected). */
async function readMembers(tx: Tx): Promise<MemberRow[]> {
  return tx.$queryRaw<MemberRow[]>`
    SELECT coalesce(u.full_name, '') AS name, r.name AS role, m.status,
           to_char(m.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"') AS "addedAtIst"
      FROM app.memberships m
      LEFT JOIN app.users u ON u.id = m.user_id
      LEFT JOIN app.roles r ON r.id = m.role_id
     WHERE m.company_id = app.current_company_id()
     ORDER BY CASE m.status WHEN 'active' THEN 0 WHEN 'invited' THEN 1 ELSE 2 END,
              lower(coalesce(u.full_name, '')), m.created_at, m.id`;
}

/** The whole audit trail in the audit page's CSV layout, newest first, read in chunks and turned into text at once. */
async function readAuditCsv(tx: Tx): Promise<ExportData["auditCsv"]> {
  const rows = [...auditCsvRows([])]; // the header row
  let cursor: string | null = null;
  for (;;) {
    const chunk = await loadAuditChunk(tx, cursor, AUDIT_CHUNK_ROWS);
    for (const row of auditCsvRows(chunk).slice(1)) rows.push(row);
    const last = chunk[chunk.length - 1];
    if (chunk.length < AUDIT_CHUNK_ROWS || !last) break;
    cursor = last.id;
  }
  return rows;
}

/**
 * Everything, in the order the files are listed. `ctx.tx` must be a company transaction opened by `readInCompany` whose
 * caller has checked the permissions the reads need (see `index.ts`).
 */
export async function readCompanyData(tx: Tx): Promise<ReadOutcome> {
  const before = await fingerprint(tx);
  if (exceedsRowCap(before)) return { kind: "too_large" };
  const moment = await readMoment(tx);
  const company = await readCompany(tx);
  const policies = await loadCompanyPolicies(tx);
  const retention = await readRetention(tx);
  const years = await readYears(tx, retention.years);
  const groups = await readGroups(tx);
  const ledgers = await readLedgers(tx);
  const openingBalances = await readOpeningBalances(tx);
  const vouchers = await readVouchers(tx);
  const voucherLines = await readVoucherLines(tx);
  const invoices = await readInvoices(tx);
  const invoiceLines = await readInvoiceLines(tx);
  const items = await readItems(tx);
  const movements = await readMovements(tx);
  const adjustmentLines = await readAdjustmentLines(tx);
  const members = await readMembers(tx);
  const trialBalances: YearTrialBalance[] = [];
  for (const year of years) {
    const report = await trialBalanceInTransaction(tx, { from: year.startDate, to: year.endDate });
    trialBalances.push({ yearLabel: year.label, startDate: year.startDate, endDate: year.endDate, report });
  }
  const auditCsv = await readAuditCsv(tx);

  const after = await fingerprint(tx);
  if (!sameFingerprint(before, after)) return { kind: "changed" };
  // The rows read must be exactly the rows counted: a difference here is a defect of this reader, not a change of the books.
  const counted: [number, number][] = [
    [groups.length, after.groups],
    [ledgers.length, after.ledgers],
    [years.length, after.years],
    [vouchers.length, after.vouchers],
    [voucherLines.length, after.voucherLines],
    [invoices.length, after.invoices],
    [invoiceLines.length, after.invoiceLines],
    [items.length, after.items],
    [movements.length, after.movements],
    [adjustmentLines.length, after.adjustmentLines],
    [members.length, after.members],
    [auditCsv.length - 1, after.audit],
  ];
  if (counted.some(([read, expected]) => read !== expected)) throw new Error("company_export_row_count_mismatch");

  return {
    kind: "data",
    moment,
    data: {
      company,
      policies,
      years,
      groups,
      ledgers,
      openingBalances,
      vouchers,
      voucherLines,
      invoices,
      invoiceLines,
      items,
      movements,
      adjustmentLines,
      members,
      trialBalances,
      auditCsv,
    },
  };
}

/** What the export page shows: the company's name, its retention period and the last time the copy was downloaded. */
export interface ExportPageRead {
  companyName: string;
  retentionYears: number;
  /** The newest `company data export` event, or `null` when none was recorded. `actor` is a NAME (or `null`). */
  last: { atUtc: string; actor: string | null } | null;
}

export async function readExportPage(tx: Tx): Promise<ExportPageRead> {
  const company = await readCompany(tx);
  const retention = await readRetention(tx);
  const [last] = await tx.$queryRaw<{ atUtc: string; actor: string | null }[]>`
    SELECT to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "atUtc",
           CASE WHEN a.actor_user_id IS NULL THEN NULL ELSE coalesce(a.actor_name, u.full_name, '') END AS actor
      FROM app.audit_log a
      LEFT JOIN app.users u ON u.id = a.actor_user_id
     WHERE a.company_id = app.current_company_id() AND a.source = 'app' AND a.action = 'audit.exported'
       AND a.details ->> 'scope' = ${EXPORT_SCOPE}::text
     ORDER BY a.id DESC
     LIMIT 1`;
  return { companyName: company.name, retentionYears: retention.years, last: last ?? null };
}
