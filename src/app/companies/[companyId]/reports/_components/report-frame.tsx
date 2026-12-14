import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { isReportDate, readableDate, todayInIndia, type ReportFormData } from "@/modules/reports";
import { CompanyNav } from "../../../_components/company-nav";
import { buildAsOnPresets, buildPresets } from "../_lib/presets";
import { reportHref } from "../_lib/links";
import { PeriodForm } from "./period-form";
import { PrintButton } from "./print-button";

/**
 * The frame every report shares: header (title, back link), the report toolbar (period picker, quick periods, Print,
 * Export CSV), the compact scope notes and the report itself. It receives what the server already loaded and verified.
 * Everything that is app chrome carries `print:hidden`; a print-only header names the company, the report and the period.
 */
export function ReportFrame({
  companyId,
  companyName,
  form,
  title,
  description,
  path,
  from = "",
  to = "",
  asOn,
  extraParams,
  periodError,
  exportHref,
  ledger,
  provisional,
  children,
}: {
  companyId: string;
  /** For the printed header only; `null` leaves the company line out. */
  companyName: string | null;
  form: ReportFormData;
  title: string;
  description: string;
  /** This report's path under `/reports` (for example `/day-book`): the quick-period links point back at it. */
  path: string;
  /** What the period inputs show (a valid period, or what the person typed when it was invalid). */
  from?: string;
  to?: string;
  /**
   * A report as at ONE date (the Balance Sheet) passes this instead of `from` / `to`: the toolbar then has a single
   * "As at" date and quick dates, and the printed header names the date.
   */
  asOn?: string;
  /** Only with `asOn`: further query parameters the report keeps when its dates change (the ageing report's `kind`); they are fixed words chosen by the page, never typed text. */
  extraParams?: Readonly<Record<string, string>>;
  /** What is wrong with the dates the person typed (shown as an alert), else `null`. */
  periodError: string | null;
  /** Where "Export CSV" goes; `null` hides the link (no valid report to export yet). */
  exportHref: string | null;
  /** Present on the Ledger statement only: the ledger picker and its current value. */
  ledger?: { id: string };
  /** An extra scope note (for example the Trial Balance's "without opening balances" label). */
  provisional?: ReactNode;
  children: ReactNode;
}) {
  const years = form.years.map((y) => ({
    id: y.id,
    startDate: y.startDate,
    endDate: y.endDate,
    text: `${y.label} (${readableDate(y.startDate)} to ${readableDate(y.endDate)})${y.status === "locked" ? ", locked" : ""}`,
  }));
  const ledgers = ledger
    ? form.ledgers.map((l) => ({
        id: l.id,
        text: `${l.name}${l.code ? ` (${l.code})` : ""} - ${l.groupName}${l.isActive ? "" : " - inactive"}`,
      }))
    : undefined;

  const asOnMode = asOn !== undefined;
  const validPeriod = !asOnMode && !periodError && isReportDate(from) && isReportDate(to) ? { from, to } : null;
  const validAsOn = asOnMode && !periodError && isReportDate(asOn) ? asOn : null;
  const today = todayInIndia(new Date());
  const yearRanges = form.years.map((y) => ({ id: y.id, from: y.startDate, to: y.endDate }));
  const quickPeriods: { id: string; label: string; href: string; active: boolean }[] = asOnMode
    ? buildAsOnPresets({ today, years: yearRanges, current: validAsOn, fallbackYear: form.defaultPeriod }).map((p) => ({
        id: p.id,
        label: p.label,
        href: reportHref(companyId, path, { ...extraParams, asOn: p.date }),
        active: validAsOn === p.date,
      }))
    : buildPresets({ today, years: yearRanges, current: validPeriod, fallbackYear: form.defaultPeriod }).map((p) => ({
        id: p.id,
        label: p.label,
        href: reportHref(companyId, path, { ledgerId: ledger?.id, from: p.from, to: p.to }),
        active: validPeriod?.from === p.from && validPeriod.to === p.to,
      }));

  return (
    <div className="space-y-4 print:space-y-3">
      <div className="space-y-5 print:hidden">
        <PageHeader title={title} description={description} />
        <CompanyNav companyId={companyId} permissions={form.permissions} current="/reports" />
      </div>

      {/* Print only: what a printed page needs in place of the app around it. */}
      <div className="hidden space-y-0.5 border-b pb-2 print:block">
        {companyName ? <p className="text-lg font-semibold">{companyName}</p> : null}
        <p className="text-base font-semibold">{title}</p>
        {validPeriod ? (
          <p className="text-sm">
            {readableDate(validPeriod.from)} to {readableDate(validPeriod.to)}
          </p>
        ) : null}
        {validAsOn ? <p className="text-sm">As at {readableDate(validAsOn)}</p> : null}
      </div>

      <section aria-label="Report options" className="bg-card overflow-hidden rounded-lg border print:hidden">
        <div className="space-y-3 p-3 sm:p-4">
          <PeriodForm
            key={`${from}|${to}|${asOn ?? ""}|${ledger?.id ?? ""}|${JSON.stringify(extraParams ?? {})}`}
            years={years}
            from={asOnMode ? undefined : from}
            to={asOnMode ? undefined : to}
            asOn={asOn}
            hidden={asOnMode ? extraParams : undefined}
            ledgers={ledgers}
            ledgerId={ledger?.id}
          />
          {periodError ? (
            <Alert variant="error" role="alert">
              {periodError}
            </Alert>
          ) : null}
        </div>
        <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-3 py-2 sm:px-4">
          <div
            role="group"
            aria-label={asOnMode ? "Quick dates" : "Quick periods"}
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="text-muted-foreground mr-1 text-xs font-medium">
              {asOnMode ? "Quick date" : "Quick period"}
            </span>
            {quickPeriods.map((p) => (
              <Link
                key={p.id}
                href={p.href}
                aria-current={p.active ? "true" : undefined}
                className={cn(
                  "focus-visible:ring-ring inline-flex h-10 items-center rounded-full border px-3 text-[13px] outline-none focus-visible:ring-2 sm:h-7",
                  p.active
                    ? "border-primary/30 bg-accent text-accent-foreground font-medium"
                    : "bg-card text-foreground hover:bg-muted",
                )}
              >
                {p.label}
              </Link>
            ))}
          </div>
          <div className="flex items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
            {exportHref ? <PrintButton /> : null}
            {exportHref ? (
              <a href={exportHref} className={cn(buttonVariants({ variant: "outline" }), "h-11 sm:h-9")}>
                <Icon name="download" />
                Export CSV
              </a>
            ) : null}
          </div>
        </div>
      </section>

      <div className="text-muted-foreground space-y-1.5 text-[13px] leading-5">
        <p className="flex items-start gap-2">
          <Icon name="info" className="text-info mt-0.5 size-4 shrink-0" />
          <span>
            <Badge variant="info" className="mr-1.5">
              Posted vouchers only
            </Badge>
            Drafts and discarded vouchers never appear. A reversed voucher and its reversal both appear and cancel out.
          </span>
        </p>
        {provisional ? (
          <p className="flex items-start gap-2">
            <Icon name="alert" className="text-warning mt-0.5 size-4 shrink-0" />
            <span>
              <Badge variant="warning" className="mr-1.5">
                Provisional
              </Badge>
              {provisional}
            </span>
          </p>
        ) : null}
      </div>

      {children}
    </div>
  );
}
