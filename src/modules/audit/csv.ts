/**
 * The audit log as CSV rows (D-063). One header row, then one row per event, newest first. Pure: the file writer
 * (`@/lib/csv`) adds the byte-order mark, quoting and the spreadsheet formula guard to every TEXT cell; the amount is the
 * only cell written as a number, and it is a decimal STRING made by the system (never typed by a person, never a float).
 */
import { csvAmount, type CsvCell } from "@/lib/csv";
import { describeEvent, formatIst, type AuditRecord } from "./describe";

export const AUDIT_CSV_HEADER = [
  "When (IST)",
  "When (UTC)",
  "Who",
  "What",
  "Entity",
  "Amount",
  "Voucher number",
] as const;

export function auditCsvRows(records: readonly AuditRecord[]): CsvCell[][] {
  const rows: CsvCell[][] = [[...AUDIT_CSV_HEADER]];
  for (const record of records) {
    const event = describeEvent(record);
    const when = formatIst(record.atUtc);
    rows.push([
      when?.csvIst ?? record.atUtc,
      when?.utc ?? record.atUtc,
      event.who.note ? `${event.who.name} ${event.who.note}` : event.who.name,
      event.sentence,
      record.entityType,
      event.amount === null ? null : csvAmount(event.amount),
      event.voucherNumber,
    ]);
  }
  return rows;
}
