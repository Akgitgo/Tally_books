/**
 * The rows of the whole-company export as the database read hands them over (company export, D-063). Plain data, no
 * behaviour. EVERY amount and quantity is the DECIMAL TEXT PostgreSQL produced (`numeric::text`), never a JavaScript number;
 * dates are `YYYY-MM-DD`; instants are India time with the offset (`2026-12-09T14:32:07+05:30`). A person is only ever a
 * NAME (or `null` when no person is recorded): no user id and no e-mail address is read at all.
 */
import type { CsvCell } from "@/lib/csv";
import type { CompanyPolicies } from "@/modules/policies";
import type { TrialBalance } from "@/modules/reports";

export interface CompanyProfileRow {
  name: string;
  legalName: string | null;
  baseCurrency: string;
  fyStartMonth: number;
  booksBeginDate: string | null;
  isActive: boolean;
  createdAtIst: string;
}

export interface YearRow {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  status: string;
  statusReason: string | null;
  statusChangedAtIst: string | null;
  statusChangedBy: string | null;
  auditReportIssuedOn: string | null;
  keepUntil: string | null;
}

export interface GroupRow {
  id: string;
  parentId: string | null;
  name: string;
  path: string | null;
  nature: string;
  isSystem: boolean;
  isActive: boolean;
  createdAtIst: string;
  createdBy: string | null;
}

export interface LedgerRow {
  id: string;
  groupId: string;
  groupPath: string | null;
  name: string;
  code: string | null;
  description: string | null;
  partyKind: string | null;
  isActive: boolean;
  createdAtIst: string;
  createdBy: string | null;
}

export interface OpeningRow {
  yearLabel: string;
  voucherId: string;
  voucherNumber: string | null;
  voucherStatus: string;
  voucherDate: string;
  reversed: boolean;
  ledgerId: string;
  ledgerName: string;
  debit: string;
  credit: string;
}

export interface VoucherRow {
  id: string;
  type: string;
  number: string | null;
  date: string;
  yearLabel: string | null;
  status: string;
  narration: string | null;
  replacesId: string | null;
  reversesId: string | null;
  reversedById: string | null;
  reversalReason: string | null;
  reversedAtIst: string | null;
  reversedBy: string | null;
  isYearEndClosing: boolean;
  createdAtIst: string;
  createdBy: string | null;
  postedAtIst: string | null;
  postedBy: string | null;
  discardedAtIst: string | null;
  discardedBy: string | null;
}

export interface VoucherLineRow {
  voucherId: string;
  voucherNumber: string | null;
  voucherType: string;
  voucherDate: string;
  voucherStatus: string;
  lineNo: number;
  ledgerId: string;
  ledgerName: string;
  debit: string;
  credit: string;
  lineKind: string;
  narration: string | null;
}

export interface InvoiceRow {
  voucherId: string;
  kind: string;
  number: string | null;
  date: string;
  status: string;
  partyId: string;
  partyName: string;
  dueDate: string | null;
  partyReference: string | null;
  notes: string | null;
  subtotal: string;
  roundOff: string;
  total: string;
}

export interface InvoiceLineRow {
  voucherId: string;
  invoiceNumber: string | null;
  kind: string;
  lineNo: number;
  description: string;
  itemId: string | null;
  itemName: string | null;
  quantity: string;
  rate: string;
  amount: string;
  ledgerId: string;
  ledgerName: string;
}

export interface ItemRow {
  id: string;
  name: string;
  code: string | null;
  unit: string;
  isActive: boolean;
  saleRate: string | null;
  purchaseRate: string | null;
  onHand: string;
  stockValue: string;
  createdAtIst: string;
  createdBy: string | null;
}

export interface MovementRow {
  postingSeq: string;
  id: string;
  date: string;
  itemId: string;
  itemName: string;
  voucherId: string;
  voucherNumber: string | null;
  voucherType: string;
  lineNo: number;
  type: string;
  qtyIn: string;
  qtyOut: string;
  valueIn: string;
  valueOut: string;
  reversesId: string | null;
  recordedAtIst: string;
}

export interface AdjustmentLineRow {
  voucherId: string;
  voucherNumber: string | null;
  voucherStatus: string;
  voucherDate: string;
  lineNo: number;
  itemId: string;
  itemName: string;
  direction: string;
  quantity: string;
  value: string | null;
  reason: string | null;
}

export interface MemberRow {
  name: string | null;
  role: string | null;
  status: string;
  addedAtIst: string;
}

/** One trial balance: a financial year and its report (posted vouchers only). */
export interface YearTrialBalance {
  yearLabel: string;
  startDate: string;
  endDate: string;
  report: TrialBalance;
}

/** What one read of the company gave. Row counts of the tables are checked against the database before and after. */
export interface ExportData {
  company: CompanyProfileRow;
  policies: CompanyPolicies;
  years: YearRow[];
  groups: GroupRow[];
  ledgers: LedgerRow[];
  openingBalances: OpeningRow[];
  vouchers: VoucherRow[];
  voucherLines: VoucherLineRow[];
  invoices: InvoiceRow[];
  invoiceLines: InvoiceLineRow[];
  items: ItemRow[];
  movements: MovementRow[];
  adjustmentLines: AdjustmentLineRow[];
  members: MemberRow[];
  trialBalances: YearTrialBalance[];
  /** The audit trail in the existing audit CSV layout, header row first. Built chunk by chunk while reading. */
  auditCsv: CsvCell[][];
}

/** The moment of the export, in both clocks. */
export interface ExportMoment {
  /** `2026-12-09T09:02:07Z` */
  utc: string;
  /** `2026-12-09T14:32:07+05:30` */
  ist: string;
}
