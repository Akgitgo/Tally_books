import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { Money } from "@/lib/money";
import {
  formatAmount,
  getReportFormData,
  getTrialBalance,
  PROFIT_LOSS_BROUGHT_FORWARD_LABEL,
  readableDate,
  readPeriodParams,
  type Period,
} from "@/modules/reports";
import { ReportFrame } from "../_components/report-frame";
import { AgreeChip, SummaryStrip } from "../_components/summary-strip";
import { TrialBalanceTable, type TbRowView } from "../_components/trial-balance-table";
import { getCompanyName } from "../_lib/company-name";
import { reportHref, textParam, type SearchParams } from "../_lib/links";
import { balanceView } from "../_lib/view";

export const metadata: Metadata = { title: "Trial Balance" };

const NATURE_NAMES: Readonly<Record<string, string>> = {
  asset: "Assets",
  liability: "Liabilities",
  income: "Income",
  expense: "Expenses",
};

/**
 * `companyId` is a SELECTION HINT (TIR-002); `from` / `to` are untrusted FILTER inputs (TIR-004). Membership,
 * `vouchers.view` and `accounts.view` are verified in the database; every refusal is the same 404.
 */
export default async function TrialBalancePage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const [form, companyName] = await Promise.all([getReportFormData(user, companyId), getCompanyName(user, companyId)]);
  if (!form) notFound();

  const sp = await searchParams;
  const requested = readPeriodParams(sp);
  const period: Period | null =
    requested.kind === "ok" ? requested.period : requested.kind === "none" ? form.defaultPeriod : null;
  const tb = period ? await getTrialBalance(user, companyId, period) : null;
  if (period && !tb) notFound();

  // Plain, already formatted data for the client table: names, drill-down links and Indian-grouped amounts.
  const rows: TbRowView[] =
    tb && period
      ? tb.rows.map((row) => ({
          kind: row.kind,
          id: row.id,
          depth: row.depth,
          name: row.name,
          code: row.code,
          nature: row.nature ? (NATURE_NAMES[row.nature] ?? row.nature) : null,
          isActive: row.isActive,
          href:
            row.kind === "ledger"
              ? reportHref(companyId, "/ledger", { ledgerId: row.id, from: period.from, to: period.to })
              : null,
          opening: balanceView(row.opening),
          debit: formatAmount(row.debit),
          credit: formatAmount(row.credit),
          closing: balanceView(row.closing),
        }))
      : [];

  // The profit or loss of earlier financial years is one line of its own (balance forward); absent when there is none.
  const broughtForward =
    tb && !Money.parse(tb.broughtForward).isZero()
      ? {
          label: PROFIT_LOSS_BROUGHT_FORWARD_LABEL,
          opening: balanceView(tb.broughtForward),
          closing: balanceView(tb.broughtForward),
        }
      : null;

  return (
    <ReportFrame
      companyId={companyId}
      companyName={companyName}
      form={form}
      title="Trial Balance"
      description="Every ledger with activity in the period, grouped, with debit and credit totals and the closing balance."
      path="/trial-balance"
      from={period?.from ?? textParam(sp, "from")}
      to={period?.to ?? textParam(sp, "to")}
      periodError={requested.kind === "invalid" ? requested.message : null}
      exportHref={period ? reportHref(companyId, "/trial-balance/export", { from: period.from, to: period.to }) : null}
      provisional="Without stock. Balances carry forward from year to year and no closing entry is posted. Groups are provisional until your Chartered Accountant confirms them."
    >
      {!tb || !period ? (
        <EmptyState title={requested.kind === "invalid" ? "Choose a valid period." : "No financial year yet."}>
          {requested.kind === "invalid"
            ? "Fix the dates above and press Show report."
            : "Pick a first and a last date above, or create a financial year first."}
        </EmptyState>
      ) : (
        <section aria-labelledby="tb-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="tb-heading" className="text-[15px] font-semibold">
              {readableDate(period.from)} to {readableDate(period.to)}
            </h2>
            <p className="text-muted-foreground max-w-4xl text-[13px] leading-5">
              Ledgers with activity or a balance from earlier postings. Opening is the net of posted vouchers before{" "}
              {readableDate(period.from)} (opening balances are ordinary posted journals). Asset and liability ledgers
              carry their balance forward; income and expense ledgers start each financial year at zero, and what
              earlier years earned is the one line {PROFIT_LOSS_BROUGHT_FORWARD_LABEL}. Dr is a debit balance and Cr is
              a credit balance.
            </p>
          </div>

          <SummaryStrip
            label="Trial Balance summary"
            items={[
              { label: "Debit total", value: formatAmount(tb.totals.debit) },
              { label: "Credit total", value: formatAmount(tb.totals.credit) },
              {
                label: "Ledgers",
                value: tb.ledgerCount,
                hint: "with activity or an earlier balance",
              },
              {
                label: "Check",
                value: <AgreeChip agree={tb.agree} />,
                hint: tb.agree ? "Debit and credit sides match" : "Debit and credit sides differ",
              },
            ]}
          />

          {tb.agree ? null : (
            <Alert variant="error" role="alert" className="space-y-1">
              <p>
                <strong>Totals do NOT agree.</strong> Every posted voucher must balance, so something is wrong with the
                books: do not rely on this report and contact support.
              </p>
              <p>
                Debit total {formatAmount(tb.totals.debit)}, credit total {formatAmount(tb.totals.credit)}. Closing
                debit balances {formatAmount(tb.totals.closingDebit)}, closing credit balances{" "}
                {formatAmount(tb.totals.closingCredit)}. Opening debit balances {formatAmount(tb.totals.openingDebit)},
                opening credit balances {formatAmount(tb.totals.openingCredit)}.
              </p>
            </Alert>
          )}

          {tb.rows.length === 0 && !broughtForward ? (
            <EmptyState title="No posted vouchers in this period.">
              Drafts do not appear in reports until they are posted.
            </EmptyState>
          ) : (
            <TrialBalanceTable
              rows={rows}
              caption={`Trial Balance from ${readableDate(period.from)} to ${readableDate(period.to)}`}
              totals={{ debit: formatAmount(tb.totals.debit), credit: formatAmount(tb.totals.credit) }}
              ledgerCount={tb.ledgerCount}
              broughtForward={broughtForward}
            />
          )}

          {tb.agree ? (
            <p className="text-muted-foreground text-[13px]">
              Debit total {formatAmount(tb.totals.debit)} equals credit total {formatAmount(tb.totals.credit)}. Closing
              debit balances {formatAmount(tb.totals.closingDebit)} equal closing credit balances{" "}
              {formatAmount(tb.totals.closingCredit)}.
            </p>
          ) : null}
        </section>
      )}
    </ReportFrame>
  );
}
