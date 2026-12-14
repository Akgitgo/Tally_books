/**
 * The rows of each report's CSV export (pure; `@/lib/csv` turns them into a file). One rule for every file: amounts are
 * plain decimal strings (`csvAmount`, never text-guarded because the system generated them) and everything a person
 * typed (narrations, ledger names, voucher numbers) is TEXT, so the formula-injection guard applies to it.
 */
import { csvAmount, type CsvCell } from "@/lib/csv";
import { Money } from "@/lib/money";
import { PROFIT_LOSS_BROUGHT_FORWARD_LABEL, PROFIT_LOSS_CURRENT_LABEL, type BalanceSheet } from "./balance-sheet";
import type { DayBook } from "./day-book";
import { balanceParts, voucherTypeLabel } from "./format";
import type { LedgerStatement } from "./ledger-statement";
import { isDebitNatural, type ProfitLoss, type StatementClass, type StatementSection } from "./profit-loss";
import type { TrialBalance } from "./trial-balance";

/** A debit or credit amount, or an empty cell for the side a line does not use (exactly one side is positive). */
const side = (decimal: string): CsvCell => (decimal === "0.00" ? "" : csvAmount(decimal));

/** A signed balance as an absolute amount and a Dr/Cr marker, so a spreadsheet can still add the amounts. */
function balanceCells(signed: string): CsvCell[] {
  const { amount, side: marker } = balanceParts(signed);
  return [csvAmount(amount), marker];
}

export function dayBookCsv(book: DayBook): CsvCell[][] {
  const rows: CsvCell[][] = [
    ["Date", "Voucher type", "Voucher number", "Voucher narration", "Ledger", "Debit", "Credit", "Line narration"],
  ];
  for (const voucher of book.vouchers) {
    for (const line of voucher.lines) {
      rows.push([
        voucher.date,
        voucherTypeLabel(voucher.type),
        voucher.number,
        voucher.narration,
        line.ledgerName,
        side(line.debit),
        side(line.credit),
        line.narration,
      ]);
    }
  }
  rows.push(["Total", "", "", "", "", csvAmount(book.totalDebit), csvAmount(book.totalCredit), ""]);
  return rows;
}

export function ledgerStatementCsv(statement: LedgerStatement): CsvCell[][] {
  const rows: CsvCell[][] = [
    ["Date", "Voucher type", "Voucher number", "Narration", "Debit", "Credit", "Balance", "Dr/Cr"],
    [
      statement.period.from,
      "",
      "",
      "Opening (from earlier postings; opening balances are not available yet)",
      "",
      "",
      ...balanceCells(statement.opening),
    ],
  ];
  for (const line of statement.lines) {
    rows.push([
      line.date,
      voucherTypeLabel(line.voucherType),
      line.voucherNumber,
      [line.narration, line.lineNarration].filter((t): t is string => t !== null && t !== "").join(" | "),
      side(line.debit),
      side(line.credit),
      ...balanceCells(line.balance),
    ]);
  }
  rows.push(["", "", "", "Period total", csvAmount(statement.periodDebit), csvAmount(statement.periodCredit), "", ""]);
  rows.push([statement.period.to, "", "", "Closing balance", "", "", ...balanceCells(statement.closing)]);
  return rows;
}

/**
 * Ledger rows only, with the group path as a column: no group subtotals, so the amount columns add up correctly. When
 * earlier financial years left a profit or loss, it is ONE extra row (no group) between the ledgers and the totals, so
 * the opening and closing columns still add up to the totals below.
 */
export function trialBalanceCsv(tb: TrialBalance): CsvCell[][] {
  const rows: CsvCell[][] = [
    ["Group", "Ledger", "Opening", "Opening Dr/Cr", "Debit", "Credit", "Closing", "Closing Dr/Cr"],
  ];
  for (const row of tb.rows) {
    if (row.kind !== "ledger") continue;
    rows.push([
      row.groupPath,
      row.name,
      ...balanceCells(row.opening),
      csvAmount(row.debit),
      csvAmount(row.credit),
      ...balanceCells(row.closing),
    ]);
  }
  if (!Money.parse(tb.broughtForward).isZero()) {
    rows.push([
      "",
      PROFIT_LOSS_BROUGHT_FORWARD_LABEL,
      ...balanceCells(tb.broughtForward),
      csvAmount("0.00"),
      csvAmount("0.00"),
      ...balanceCells(tb.broughtForward),
    ]);
  }
  // The Debit and Credit columns total here. The balance columns are one-sided per ledger, so their totals are shown
  // separately for the debit side and for the credit side; each pair must agree.
  rows.push(["Total", "", "", "", csvAmount(tb.totals.debit), csvAmount(tb.totals.credit), "", ""]);
  rows.push([
    "Debit-side balances",
    "",
    csvAmount(tb.totals.openingDebit),
    "Dr",
    "",
    "",
    csvAmount(tb.totals.closingDebit),
    "Dr",
  ]);
  rows.push([
    "Credit-side balances",
    "",
    csvAmount(tb.totals.openingCredit),
    "Cr",
    "",
    "",
    csvAmount(tb.totals.closingCredit),
    "Cr",
  ]);
  return rows;
}

/**
 * A natural amount (see `profit-loss.ts`) as an absolute amount and the side it really falls on, so a spreadsheet can
 * still add the amounts and nothing needs a minus sign: income and liabilities are credit-natural, assets and
 * expenses debit-natural, and a contra balance simply shows the other side.
 */
function naturalCells(amount: string, nature: StatementClass): CsvCell[] {
  const money = Money.parse(amount);
  return balanceCells((isDebitNatural(nature) ? money : money.neg()).toString());
}

const STATEMENT_HEADER = ["Section", "Group", "Ledger", "Amount", "Dr/Cr"];

/** Ledger rows only (with their group path), no group subtotals, so the Amount column adds up to the section total. */
function sectionRows(title: string, section: StatementSection): CsvCell[][] {
  return section.rows
    .filter((row) => row.kind === "ledger")
    .map((row) => [title, row.groupPath, row.name, ...naturalCells(row.amount, section.nature)]);
}

/** A total line: the label in the first column, then the amount and the side it falls on. */
function totalRow(label: string, cells: CsvCell[]): CsvCell[] {
  return [label, "", "", ...cells];
}

/** A result in CREDIT terms (profit = Cr, loss = Dr): income minus expenses, or the profit and loss line. */
function resultCells(signedProfit: string): CsvCell[] {
  return balanceCells(Money.parse(signedProfit).neg().toString());
}

export function profitLossCsv(pl: ProfitLoss): CsvCell[][] {
  const rows: CsvCell[][] = [STATEMENT_HEADER];
  rows.push(...sectionRows("Income", pl.income));
  rows.push(...sectionRows("Expenses", pl.expenses));
  rows.push(totalRow("Total income", naturalCells(pl.income.total, "income")));
  rows.push(totalRow("Total expenses", naturalCells(pl.expenses.total, "expense")));
  const label = pl.result === "profit" ? "Net profit" : pl.result === "loss" ? "Net loss" : "Net profit or loss";
  rows.push(totalRow(label, resultCells(pl.net)));
  return rows;
}

export function balanceSheetCsv(bs: BalanceSheet): CsvCell[][] {
  const rows: CsvCell[][] = [STATEMENT_HEADER];
  rows.push(...sectionRows("Assets", bs.assets));
  rows.push(...sectionRows("Liabilities and capital", bs.liabilities));
  rows.push([
    "Liabilities and capital",
    "",
    PROFIT_LOSS_BROUGHT_FORWARD_LABEL,
    ...naturalCells(bs.profitAndLossBroughtForward, "liability"),
  ]);
  rows.push([
    "Liabilities and capital",
    "",
    PROFIT_LOSS_CURRENT_LABEL,
    ...naturalCells(bs.profitAndLossCurrent, "liability"),
  ]);
  rows.push(totalRow("Total assets", naturalCells(bs.assetsTotal, "asset")));
  rows.push(totalRow("Total liabilities and capital", naturalCells(bs.liabilitiesAndCapitalTotal, "liability")));
  rows.push(totalRow("Difference (assets less liabilities and capital; must be 0.00)", balanceCells(bs.difference)));
  return rows;
}
