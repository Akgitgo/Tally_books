import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  ApplyButton,
  buildHref,
  DataTableView,
  DateField,
  FilterChips,
  FilterForm,
  PaginationBar,
  pageRange,
  RowLink,
  SearchField,
  TableEmpty,
  Toolbar,
  type Column,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import {
  DEFAULT_INVOICE_PAGE_SIZE,
  INVOICE_KIND_LABELS,
  INVOICE_KINDS,
  INVOICE_LIST_STATUSES,
  invoiceNumberLabel,
  listInvoices,
  parseInvoiceListQuery,
  type InvoiceSort,
  type InvoiceSortDirection,
  type InvoiceSummary,
} from "@/modules/invoices";
import { readableDate, VOUCHER_STATUS_LABELS } from "@/modules/vouchers";
import { CompanyNav } from "../../_components/company-nav";
import { one, showAmount } from "../vouchers/format";
import { InvoiceStateBadges, PaymentBadge } from "./invoice-badges";

export const metadata: Metadata = { title: "Invoices" };

const DEFAULT_SORT: InvoiceSort = "date";
const DEFAULT_DIRECTION: InvoiceSortDirection = "desc";

/** The direction a column starts in the first time it is chosen: newest and largest first, numbers from the lowest. */
const FIRST_DIRECTION: Record<InvoiceSort, InvoiceSortDirection> = { date: "desc", total: "desc", number: "asc" };

/** What the table is called, in words, so a screen reader knows the order (the default stays "newest first"). */
const ORDER_WORDS: Record<string, string> = {
  "date:desc": "newest first",
  "date:asc": "oldest first",
  "number:asc": "by number, lowest first",
  "number:desc": "by number, highest first",
  "total:desc": "by total, highest first",
  "total:asc": "by total, lowest first",
};

const KIND_CHIPS: Record<(typeof INVOICE_KINDS)[number], string> = {
  sales: "Sales invoices",
  purchase: "Purchase bills",
};
const STATUS_CHIPS: Record<(typeof INVOICE_LIST_STATUSES)[number], string> = {
  draft: "Drafts",
  posted: "Posted",
  discarded: "Discarded",
};

/**
 * The invoice list: sales invoices and purchase bills. `companyId` is a SELECTION HINT (tenant-input review TIR-002);
 * membership and `vouchers.view` are verified in the database. Everything the list can be asked for (kind, status, party,
 * search, date range, sort, page) is in the address bar as search parameters; each one is validated and a bad value is
 * ignored (`parseInvoiceListQuery`); `party` only selects a customer or supplier inside the verified company (TIR-004).
 */
export default async function InvoicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const rawQuery = await searchParams;
  const notice = one(rawQuery.notice);
  const query = parseInvoiceListQuery(rawQuery);

  const view = await listInvoices(user, companyId, query);
  if (!view) notFound();
  const canCreate = view.permissions.includes("vouchers.create");

  const base = `/companies/${companyId}/invoices`;
  const current = { ...query, page: view.page };
  /** The list's own address with some parts changed. A default is left out; a filter change goes back to page 1. */
  const href = (change: Partial<typeof current> = {}) => {
    const next = { ...current, ...change };
    const defaultOrder = next.sort === DEFAULT_SORT && next.dir === DEFAULT_DIRECTION;
    return buildHref(base, {
      kind: next.kind,
      status: next.status,
      party: next.party,
      q: next.q,
      from: next.from,
      to: next.to,
      sort: defaultOrder ? null : next.sort,
      dir: defaultOrder ? null : next.dir,
      page: next.page > 1 ? next.page : null,
      size: next.size === DEFAULT_INVOICE_PAGE_SIZE ? null : next.size,
    });
  };
  const filtered = Boolean(query.kind || query.status || query.party || query.q || query.from || query.to);
  const clearFilters = href({ kind: null, status: null, party: null, q: null, from: null, to: null, page: 1 });
  const neverAny = view.matchCount === 0 && !filtered;
  const partyName = query.party ? (view.invoices[0]?.partyName ?? null) : null;

  const columns: Column<InvoiceSummary>[] = [
    {
      id: "number",
      header: "Number",
      sortable: true,
      className: "whitespace-nowrap",
      cell: (v) => (
        <>
          <RowLink href={`${base}/${v.id}`}>
            {invoiceNumberLabel(v.number)}
            <span className="sr-only">
              {" "}
              ({INVOICE_KIND_LABELS[v.kind]}, {readableDate(v.date)}, {v.partyName})
            </span>
          </RowLink>
          <span aria-hidden="true" className="text-muted-foreground block text-xs">
            {INVOICE_KIND_LABELS[v.kind]}
          </span>
          {/* Below `sm` the date, and below `md` the payment and state, show under the number instead of in their own
              columns, which keeps the table inside a phone's width with the total in view. */}
          <time dateTime={v.date} aria-hidden="true" className="text-muted-foreground block text-xs sm:hidden">
            {readableDate(v.date)}
          </time>
          <span className="mt-1 flex flex-wrap items-center gap-1 md:hidden">
            <PaymentBadge payment={v.payment} />
            <InvoiceStateBadges status={v.status} reversedBy={v.reversedBy} replaces={v.replaces} />
          </span>
        </>
      ),
    },
    {
      id: "date",
      header: "Date",
      sortable: true,
      hideBelow: "sm",
      className: "whitespace-nowrap",
      cell: (v) => <time dateTime={v.date}>{readableDate(v.date)}</time>,
    },
    {
      id: "party",
      header: "Party",
      cell: (v) => (
        <div className="max-w-[12rem] truncate sm:max-w-[16rem] xl:max-w-[24rem]" title={v.partyName}>
          {v.partyName}
        </div>
      ),
    },
    {
      id: "due",
      header: "Due date",
      hideBelow: "md",
      className: "whitespace-nowrap",
      cell: (v) =>
        v.dueDate ? (
          <time dateTime={v.dueDate}>{readableDate(v.dueDate)}</time>
        ) : (
          <span className="text-muted-foreground">
            <span aria-hidden="true">—</span>
            <span className="sr-only">No due date</span>
          </span>
        ),
    },
    {
      id: "total",
      header: "Total (₹)",
      numeric: true,
      sortable: true,
      className: "whitespace-nowrap",
      cell: (v) => showAmount(v.total),
    },
    {
      id: "payment",
      header: "Payment",
      hideBelow: "md",
      className: "whitespace-nowrap",
      cell: (v) => <PaymentBadge payment={v.payment} />,
    },
    {
      id: "status",
      header: "Status",
      hideBelow: "md",
      cell: (v) => (
        <InvoiceStateBadges status={v.status} reversedBy={v.reversedBy} replaces={v.replaces} className="flex-nowrap" />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-5">
        <PageHeader
          title="Invoices"
          back={{ href: `/companies/${companyId}`, label: "Back to the company" }}
          description="Sales invoices to your customers and purchase bills from your suppliers. A draft can be edited; a posted invoice never changes: a mistake is corrected by reversing it and posting a replacement."
          actions={
            <>
              {canCreate ? (
                <nav aria-label="Create an invoice or bill" className="flex flex-wrap items-center gap-2">
                  <Link href={`${base}/new?kind=sales`} className={buttonVariants({ variant: "default" })}>
                    New sales invoice
                  </Link>
                  <Link href={`${base}/new?kind=purchase`} className={buttonVariants({ variant: "outline" })}>
                    New purchase bill
                  </Link>
                </nav>
              ) : null}
              <Link href={`${base}/settings`} className={buttonVariants({ variant: "ghost" })}>
                Invoice settings
              </Link>
            </>
          }
        />
        <CompanyNav companyId={companyId} permissions={view.permissions} current="/invoices" />
      </div>

      {notice === "discarded" ? (
        <Alert variant="success" role="status">
          Draft discarded. It never reached your books; it stays in the audit history.
        </Alert>
      ) : null}

      {query.party ? (
        <Alert variant="info" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
          <span>Showing the invoices and bills of {partyName ? partyName : "one party"}.</span>
          <Link className="text-primary font-medium underline underline-offset-4" href={href({ party: null, page: 1 })}>
            Show all invoices
          </Link>
        </Alert>
      ) : null}

      <section aria-labelledby="invoices-heading" className="space-y-3">
        <h2 id="invoices-heading" className="sr-only">
          All invoices and bills
        </h2>

        {neverAny ? null : (
          <div className="space-y-3">
            <FilterForm
              action={base}
              label="Filter invoices"
              hidden={{
                kind: query.kind,
                status: query.status,
                party: query.party,
                sort: query.sort === DEFAULT_SORT && query.dir === DEFAULT_DIRECTION ? null : query.sort,
                dir: query.sort === DEFAULT_SORT && query.dir === DEFAULT_DIRECTION ? null : query.dir,
                size: query.size === DEFAULT_INVOICE_PAGE_SIZE ? null : String(query.size),
              }}
            >
              <SearchField
                label="Search invoices"
                defaultValue={query.q}
                placeholder="Search number, party or bill number"
              />
              <div className="flex w-full gap-3 sm:w-auto">
                <DateField name="from" label="From date" defaultValue={query.from} />
                <DateField name="to" label="To date" defaultValue={query.to} />
              </div>
              <ApplyButton />
              {filtered ? (
                <Link
                  href={clearFilters}
                  className="text-primary focus-visible:ring-ring -mx-1 inline-flex h-11 items-center rounded-md px-1 text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 sm:h-9"
                >
                  Clear filters
                </Link>
              ) : null}
            </FilterForm>
            <Toolbar
              filters={
                <>
                  <FilterChips
                    label="Filter by kind"
                    heading="Kind"
                    current={query.kind}
                    options={[
                      { label: "All", value: null, href: href({ kind: null, page: 1 }) },
                      ...INVOICE_KINDS.map((k) => ({
                        label: KIND_CHIPS[k],
                        value: k as string | null,
                        href: href({ kind: k, page: 1 }),
                      })),
                    ]}
                  />
                  <FilterChips
                    label="Filter by status"
                    heading="Status"
                    current={query.status}
                    options={[
                      { label: "All statuses", value: null, href: href({ status: null, page: 1 }) },
                      ...INVOICE_LIST_STATUSES.map((s) => ({
                        label: STATUS_CHIPS[s] ?? VOUCHER_STATUS_LABELS[s],
                        value: s as string | null,
                        href: href({ status: s, page: 1 }),
                      })),
                    ]}
                  />
                </>
              }
            />
          </div>
        )}

        {view.invoices.length === 0 ? (
          filtered ? (
            <EmptyState
              title="No invoices match these filters."
              action={
                <Link className={buttonVariants({ variant: "outline" })} href={clearFilters}>
                  Show all invoices
                </Link>
              }
            />
          ) : (
            <EmptyState title="No invoices or bills yet.">
              {canCreate ? (
                <>
                  Choose New sales invoice to bill a customer, or New purchase bill to record what a supplier billed
                  you. Each one needs a customer or supplier: add them under{" "}
                  <Link
                    className="text-primary font-medium underline underline-offset-4"
                    href={`/companies/${companyId}/parties`}
                  >
                    Parties
                  </Link>{" "}
                  first if you have not yet.
                </>
              ) : (
                "Someone with permission to create vouchers needs to enter the first one."
              )}
            </EmptyState>
          )
        ) : (
          <>
            <DataTableView
              columns={columns}
              rows={view.invoices}
              rowKey={(v) => v.id}
              caption={`Invoices and bills, ${ORDER_WORDS[`${query.sort}:${query.dir}`] ?? "newest first"}`}
              sort={{ key: query.sort, dir: query.dir }}
              sortHref={(id) =>
                href({
                  sort: id as InvoiceSort,
                  dir: query.sort === id ? (query.dir === "asc" ? "desc" : "asc") : FIRST_DIRECTION[id as InvoiceSort],
                  page: 1,
                })
              }
              interactiveRows
              empty={<TableEmpty title="No invoices." />}
            />
            {query.kind ? (
              <p className="text-muted-foreground text-[13px]" data-testid="matched-total">
                {view.matchCount} {query.kind === "sales" ? "sales invoices" : "purchase bills"} match, together{" "}
                <span className="text-foreground font-medium tabular-nums">{showAmount(view.matchedTotal, true)}</span>{" "}
                (discarded drafts are not counted).
              </p>
            ) : null}
            <PaginationBar
              range={pageRange(view.matchCount, view.page, view.limit)}
              noun="invoices"
              hrefFor={(page) => href({ page })}
            />
          </>
        )}
      </section>
    </div>
  );
}
