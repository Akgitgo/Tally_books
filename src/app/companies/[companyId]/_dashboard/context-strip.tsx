import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { DashboardView } from "@/modules/dashboard";
import { readableDate } from "@/modules/vouchers";
import { companyHref } from "./format";

const YEAR_NOTE = {
  past: "Today is after the end of this year, which is the latest one.",
  future: "Today is before the start of this year, which is the latest one.",
} as const;

/**
 * Who and when: the member's role, the financial year the figures below belong to, and today's date. Not a row of boxes:
 * one quiet line that wraps on a phone.
 */
export function ContextStrip({ view, canOpenYears }: { view: DashboardView; canOpenYears: boolean }) {
  const { company, year, today } = view;
  const yearText = year ? (
    <>
      {canOpenYears ? (
        <Link
          href={companyHref(company.id, "/financial-years")}
          className="text-foreground focus-visible:ring-ring rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
        >
          {year.label}
        </Link>
      ) : (
        <span className="text-foreground font-medium">{year.label}</span>
      )}
      <span className="text-muted-foreground">
        {readableDate(year.startDate)} to {readableDate(year.endDate)}
      </span>
      <Badge variant={year.status === "open" ? "success" : "warning"}>
        {year.status === "open" ? "Open" : "Locked"}
      </Badge>
    </>
  ) : null;

  return (
    <div>
      <dl className="text-muted-foreground flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
        {company.role ? (
          <div className="flex items-center gap-2">
            <dt>Your role</dt>
            <dd>
              <Badge variant="neutral">{company.role}</Badge>
            </dd>
          </div>
        ) : null}
        {yearText ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <dt>Financial year</dt>
            <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">{yearText}</dd>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <dt>Today</dt>
          <dd className="text-foreground font-medium">
            <time dateTime={today}>{readableDate(today)}</time>
          </dd>
        </div>
      </dl>
      {year && year.relation !== "current" ? (
        <p className="text-muted-foreground mt-1.5 text-xs">{YEAR_NOTE[year.relation]}</p>
      ) : null}
    </div>
  );
}
