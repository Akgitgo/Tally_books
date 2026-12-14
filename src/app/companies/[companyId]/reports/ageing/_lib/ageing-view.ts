import { csvAmount, type CsvCell } from "@/lib/csv";
import { formatInr, Money } from "@/lib/money";
import {
  AGE_BUCKET_LABELS,
  AGE_BUCKETS,
  EARLIER_BALANCE_LABEL,
  type AgeBucket,
  type AgeingReport,
  type InvoiceKind,
} from "@/modules/invoices";

/**
 * The ageing report as the text a screen and a CSV file show (pure shaping of what `getAgeing` returned; no arithmetic
 * beyond the exact `Money` parse, and no amount is changed). Receivables = sales invoices (customers), payables = purchase
 * bills (suppliers). The buckets are presentation defaults, not an accounting rule.
 */

/** The `kind` search parameter: "receivables" (default) or "payables". */
export const AGEING_KIND_PARAMS = { receivables: "sales", payables: "purchase" } as const;
export type AgeingKindParam = keyof typeof AGEING_KIND_PARAMS;

export function readAgeingKind(raw: unknown): AgeingKindParam {
  const first = Array.isArray(raw) ? raw[0] : raw;
  return first === "payables" ? "payables" : "receivables";
}

export const AGEING_WORDS: Readonly<
  Record<InvoiceKind, { title: string; party: string; total: string; documents: string; param: AgeingKindParam }>
> = {
  sales: {
    title: "Receivables",
    party: "Customer",
    total: "Total receivable",
    documents: "sales invoices",
    param: "receivables",
  },
  purchase: {
    title: "Payables",
    party: "Supplier",
    total: "Total payable",
    documents: "purchase bills",
    param: "payables",
  },
};

/** "1,23,456.00" (a negative amount keeps its minus sign: the party holds a credit). */
const show = (amount: string): string => formatInr(Money.parse(amount));

export interface BucketCell {
  bucket: AgeBucket;
  label: string;
  /** Formatted, Indian grouping. */
  amount: string;
  zero: boolean;
}

const cells = (buckets: Record<AgeBucket, string>): BucketCell[] =>
  AGE_BUCKETS.map((bucket) => ({
    bucket,
    label: AGE_BUCKET_LABELS[bucket],
    amount: show(buckets[bucket]),
    zero: Money.parse(buckets[bucket]).isZero(),
  }));

export interface AgeingRowView {
  partyId: string;
  name: string;
  /** What the party's invoices still leave outstanding, formatted. */
  outstanding: string;
  buckets: BucketCell[];
  invoiceCount: number;
}

export interface EarlierRowView {
  partyId: string;
  name: string;
  amount: string;
  /** The party holds a credit (a negative amount in the document's own direction). */
  credit: boolean;
}

export interface AgeingView {
  rows: AgeingRowView[];
  /** The parties whose balance invoices do not explain (an opening balance, a journal), one line each. */
  earlierRows: EarlierRowView[];
  totals: {
    outstanding: string;
    buckets: BucketCell[];
    earlier: string;
    earlierLabel: string;
    balance: string;
    hasEarlier: boolean;
  };
  /** Nothing outstanding and nothing earlier: the report has no rows at all. */
  empty: boolean;
}

export function buildAgeingView(report: AgeingReport): AgeingView {
  const rows = report.parties
    .filter((p) => p.invoices.length > 0)
    .map((p): AgeingRowView => ({
      partyId: p.partyId,
      name: p.name,
      outstanding: show(p.outstanding),
      buckets: cells(p.buckets),
      invoiceCount: p.invoices.length,
    }));
  const earlierRows = report.parties
    .filter((p) => !Money.parse(p.earlier).isZero())
    .map((p): EarlierRowView => ({
      partyId: p.partyId,
      name: p.name,
      amount: show(p.earlier),
      credit: Money.parse(p.earlier).isNegative(),
    }));
  return {
    rows,
    earlierRows,
    totals: {
      outstanding: show(report.totals.outstanding),
      buckets: cells(report.totals.buckets),
      earlier: show(report.totals.earlier),
      earlierLabel: EARLIER_BALANCE_LABEL,
      balance: show(report.totals.balance),
      hasEarlier: earlierRows.length > 0,
    },
    empty: rows.length === 0 && earlierRows.length === 0,
  };
}

/**
 * The rows of the CSV export: one row per party (invoices outstanding, the five buckets, the earlier balance and the
 * balance), then the totals. Amounts are plain decimal strings (a spreadsheet can add them); party names are TEXT, so the
 * formula-injection guard of `@/lib/csv` applies.
 */
export function ageingCsv(report: AgeingReport): CsvCell[][] {
  const words = AGEING_WORDS[report.kind];
  const rows: CsvCell[][] = [
    [
      words.party,
      "Outstanding on invoices",
      ...AGE_BUCKETS.map((b) => AGE_BUCKET_LABELS[b]),
      EARLIER_BALANCE_LABEL,
      words.total,
    ],
  ];
  for (const p of report.parties) {
    rows.push([
      p.name,
      csvAmount(p.outstanding),
      ...AGE_BUCKETS.map((b) => csvAmount(p.buckets[b])),
      csvAmount(p.earlier),
      csvAmount(p.balance),
    ]);
  }
  rows.push([
    "Total",
    csvAmount(report.totals.outstanding),
    ...AGE_BUCKETS.map((b) => csvAmount(report.totals.buckets[b])),
    csvAmount(report.totals.earlier),
    csvAmount(report.totals.balance),
  ]);
  return rows;
}
