import Link from "next/link";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { RecentVoucher, VouchersPanel } from "@/modules/dashboard";
import { numberLabel, readableDate, VOUCHER_TYPE_LABELS } from "@/modules/vouchers";
import { companyHref, plain } from "./format";
import { Panel, PanelLink } from "./panel";

const FOCUS = "focus-visible:ring-ring outline-none focus-visible:ring-2";

/** Status in words (colour only reinforces it); a reversed voucher or a reversal says so as well. */
function StatusBadges({ v, wrap = true }: { v: RecentVoucher; wrap?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 ${wrap ? "flex-wrap" : "flex-nowrap"}`}>
      <Badge variant={v.status === "draft" ? "warning" : "success"}>{v.status === "draft" ? "Draft" : "Posted"}</Badge>
      {v.reversed ? <Badge variant="neutral">Reversed</Badge> : null}
      {v.isReversal ? <Badge variant="info">Reversal</Badge> : null}
    </span>
  );
}

function Narration({ text }: { text: string | null }) {
  return text ? (
    <span className="block truncate">{text}</span>
  ) : (
    <span className="text-muted-foreground">
      <span aria-hidden="true">-</span>
      <span className="sr-only">No narration</span>
    </span>
  );
}

/** The two counters above the list: drafts waiting (a link to them) and vouchers posted this calendar month. */
function Counters({
  companyId,
  panel,
  canOpenReports,
}: {
  companyId: string;
  panel: VouchersPanel;
  canOpenReports: boolean;
}) {
  const { month } = panel;
  const drafts = panel.draftCount;
  const posted = panel.postedThisMonth;
  const postedText = (
    <>
      <span className="text-foreground text-base font-semibold tabular-nums">{posted}</span> posted in{" "}
      {panel.monthLabel}
    </>
  );
  return (
    <div className="grid grid-cols-1 divide-y border-b text-[13px] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
      {drafts > 0 ? (
        <Link
          href={`${companyHref(companyId, "/vouchers")}?status=draft`}
          className={`${FOCUS} hover:bg-muted flex min-h-11 items-center justify-between gap-3 px-4 py-2 sm:px-5`}
        >
          <span>
            <span className="text-foreground text-base font-semibold tabular-nums">{drafts}</span>{" "}
            {drafts === 1 ? "draft" : "drafts"} waiting to be posted
          </span>
          <Icon name="arrow-right" className="text-muted-foreground size-3.5 shrink-0" />
        </Link>
      ) : (
        <p className="text-muted-foreground flex min-h-11 items-center px-4 py-2 sm:px-5">
          No drafts waiting to be posted
        </p>
      )}
      {canOpenReports ? (
        <Link
          href={`${companyHref(companyId, "/reports/day-book")}?from=${month.from}&to=${month.to}`}
          className={`${FOCUS} hover:bg-muted text-muted-foreground flex min-h-11 items-center justify-between gap-3 px-4 py-2 sm:px-5`}
        >
          <span>{postedText}</span>
          <Icon name="arrow-right" className="size-3.5 shrink-0" />
        </Link>
      ) : (
        <p className="text-muted-foreground flex min-h-11 items-center px-4 py-2 sm:px-5">{postedText}</p>
      )}
    </div>
  );
}

function VoucherTable({ companyId, rows }: { companyId: string; rows: RecentVoucher[] }) {
  return (
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full text-left text-[13px]">
        <caption className="sr-only">The latest vouchers, newest first</caption>
        <thead className="text-muted-foreground text-xs font-medium">
          <tr className="border-b">
            <th scope="col" className="h-9 px-5 font-medium whitespace-nowrap">
              Date
            </th>
            <th scope="col" className="h-9 px-3 font-medium whitespace-nowrap">
              Type
            </th>
            <th scope="col" className="h-9 px-3 font-medium whitespace-nowrap">
              No.
            </th>
            <th scope="col" className="h-9 w-full px-3 font-medium">
              Narration
            </th>
            <th scope="col" className="h-9 px-3 text-right font-medium whitespace-nowrap">
              Amount (₹)
            </th>
            <th scope="col" className="h-9 px-5 font-medium whitespace-nowrap">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((v) => (
            <tr key={v.id} className="hover:bg-muted/50 relative h-10">
              <td className="px-5 whitespace-nowrap">
                <time dateTime={v.date}>{readableDate(v.date)}</time>
              </td>
              <td className="px-3 whitespace-nowrap">{VOUCHER_TYPE_LABELS[v.type]}</td>
              <td className="px-3 whitespace-nowrap">
                <Link
                  href={companyHref(companyId, `/vouchers/${v.id}`)}
                  className={`${FOCUS} text-primary rounded-sm font-medium underline-offset-4 before:absolute before:inset-0 hover:underline ${v.number === null ? "text-muted-foreground" : ""}`}
                >
                  {numberLabel(v.number)}
                  <span className="sr-only">
                    {" "}
                    ({VOUCHER_TYPE_LABELS[v.type]}, {readableDate(v.date)})
                  </span>
                </Link>
              </td>
              <td className="max-w-0 px-3">
                <Narration text={v.narration} />
              </td>
              <td className="px-3 text-right tabular-nums whitespace-nowrap">{plain(v.total)}</td>
              <td className="px-5 whitespace-nowrap">
                <StatusBadges v={v} wrap={false} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Phones: two lines per voucher instead of a table that would scroll sideways. */
function VoucherList({ companyId, rows }: { companyId: string; rows: RecentVoucher[] }) {
  return (
    <ul aria-label="The latest vouchers, newest first" className="divide-y sm:hidden">
      {rows.map((v) => (
        <li key={v.id} className="hover:bg-muted/50 relative px-4 py-2.5 text-[13px]">
          <div className="flex items-baseline justify-between gap-3">
            <Link
              href={companyHref(companyId, `/vouchers/${v.id}`)}
              className={`${FOCUS} text-primary min-w-0 rounded-sm font-medium underline-offset-4 before:absolute before:inset-0 hover:underline`}
            >
              {VOUCHER_TYPE_LABELS[v.type]} {numberLabel(v.number)}
            </Link>
            <span className="font-medium tabular-nums">{plain(v.total)}</span>
          </div>
          <div className="text-muted-foreground mt-0.5 truncate">
            {v.narration ?? <span className="sr-only">No narration</span>}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <time dateTime={v.date} className="text-muted-foreground text-xs">
              {readableDate(v.date)}
            </time>
            <StatusBadges v={v} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * The latest vouchers (drafts included, discarded ones not), with the two counters that matter day to day: drafts that
 * still need posting, and what was posted this calendar month (by voucher date). Rows link to the voucher.
 */
export function RecentVouchersPanel({
  companyId,
  panel,
  canCreate,
  canOpenReports,
}: {
  companyId: string;
  panel: VouchersPanel;
  canCreate: boolean;
  canOpenReports: boolean;
}) {
  const base = companyHref(companyId, "/vouchers");
  return (
    <Panel
      id="vouchers-heading"
      title="Recent vouchers"
      action={panel.recent.length > 0 ? <PanelLink href={base}>View all</PanelLink> : null}
    >
      <Counters companyId={companyId} panel={panel} canOpenReports={canOpenReports} />
      {panel.recent.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            title="No vouchers yet."
            action={
              canCreate ? (
                <Link href={`${base}/new`} className={buttonVariants({ variant: "outline" })}>
                  Enter the first voucher
                </Link>
              ) : null
            }
          >
            {canCreate
              ? "Payments, receipts, contra entries and journals appear here as you enter them."
              : "Someone with permission to create vouchers needs to enter the first one."}
          </EmptyState>
        </div>
      ) : (
        <>
          <VoucherTable companyId={companyId} rows={panel.recent} />
          <VoucherList companyId={companyId} rows={panel.recent} />
        </>
      )}
    </Panel>
  );
}
