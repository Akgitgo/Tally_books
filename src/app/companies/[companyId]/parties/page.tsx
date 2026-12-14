import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { Money, formatInr } from "@/lib/money";
import { balanceLabel, getPartiesView, PARTY_KIND_LABELS, parseFilter } from "@/modules/parties";
import { CompanyNav } from "../../_components/company-nav";
import { PartyRegister, type RegisterRow } from "./party-register";

export const metadata: Metadata = { title: "Parties" };

/** An amount from the database (a decimal string) as "₹12,34,567.89". Never goes through a JavaScript number. */
function rupees(text: string): string {
  const parsed = Money.tryParse(text);
  return parsed.ok ? formatInr(parsed.value, { symbol: true }) : text;
}

/** Whether an amount from the database is exactly zero (a zero total is shown quietly, not in red or green). */
function isZero(text: string): boolean {
  const parsed = Money.tryParse(text);
  return parsed.ok && parsed.value.isZero();
}

/**
 * Parties: your customers and suppliers, who owes you and whom you owe (D-054). `companyId` is a SELECTION HINT
 * (tenant-input review TIR-002); membership and `accounts.view` are verified in the database. A party is an ordinary
 * ledger with a label, so nothing here changes the books; balances come from POSTED vouchers only and are shown only to
 * people who may view vouchers.
 */
export default async function PartiesPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ kind?: string | string[]; notice?: string | string[] }>;
}) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const sp = await searchParams;
  const filter = parseFilter(sp.kind);
  const view = await getPartiesView(user, companyId, { kind: filter === "all" ? null : filter });
  if (!view) notFound();
  const canManage = view.permissions.includes("accounts.manage");
  const canCreate = view.permissions.includes("vouchers.create");
  const showBalances = view.totals !== null;
  const unmarked = (Array.isArray(sp.notice) ? sp.notice[0] : sp.notice) === "unmarked";

  // The list as plain text for the client: the balance in words and the amount already formatted (never a number).
  const rows: RegisterRow[] = view.parties.map((p) => ({
    id: p.id,
    name: p.name,
    code: p.code,
    kind: p.kind,
    kindLabel: PARTY_KIND_LABELS[p.kind],
    isActive: p.isActive,
    words: p.side === null ? null : balanceLabel(p.kind, p.side),
    side: p.side,
    amount: p.balance === null || p.side === null || p.side === "zero" ? null : rupees(p.balance),
  }));

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <PageHeader
          title="Parties"
          back={{ href: `/companies/${companyId}`, label: "Back to the company" }}
          description="Your customers and suppliers: who owes you and whom you owe. A party is an ordinary ledger with a label, so nothing here changes your books."
          actions={
            view.permissions.includes("vouchers.view") ? (
              <Link href={`/companies/${companyId}/invoices`} className={buttonVariants({ variant: "outline" })}>
                Invoices and bills
              </Link>
            ) : null
          }
        />
        <CompanyNav companyId={companyId} permissions={view.permissions} current="/parties" />
      </div>

      {unmarked ? (
        <Alert variant="success" role="status" className="px-3 py-2 text-[13px]">
          The ledger is no longer listed as a party. Its balance and postings are unchanged.
        </Alert>
      ) : null}

      {view.totals ? (
        <section
          aria-label="Totals"
          className="bg-card grid divide-y rounded-lg border sm:grid-cols-2 sm:divide-x sm:divide-y-0"
        >
          <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <span
              aria-hidden="true"
              className="bg-success-soft text-success grid size-9 shrink-0 place-items-center rounded-full"
            >
              <Icon name="arrow-down" />
            </span>
            <dl className="min-w-0">
              <dt className="text-muted-foreground text-[13px]">You will receive</dt>
              <dd
                className={`text-xl font-semibold tabular-nums ${isZero(view.totals.toReceive) ? "text-muted-foreground" : "text-success"}`}
              >
                {rupees(view.totals.toReceive)}
              </dd>
            </dl>
          </div>
          <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <span
              aria-hidden="true"
              className="bg-danger-soft text-destructive grid size-9 shrink-0 place-items-center rounded-full"
            >
              <Icon name="arrow-up" />
            </span>
            <dl className="min-w-0">
              <dt className="text-muted-foreground text-[13px]">You will pay</dt>
              <dd
                className={`text-xl font-semibold tabular-nums ${isZero(view.totals.toPay) ? "text-muted-foreground" : "text-destructive"}`}
              >
                {rupees(view.totals.toPay)}
              </dd>
            </dl>
          </div>
        </section>
      ) : null}

      <PartyRegister
        companyId={companyId}
        filter={filter}
        counts={{ all: view.counts.all, customer: view.counts.customer, supplier: view.counts.supplier }}
        rows={rows}
        isEmpty={view.counts.all === 0 && view.parties.length === 0}
        showBalances={showBalances}
        canManage={canManage}
        canCreate={canCreate}
        groups={canManage ? view.groups.map((g) => ({ id: g.id, label: g.path })) : []}
        defaultGroups={view.defaultGroups}
        ledgers={canManage ? view.unmarkedLedgers.map((l) => ({ id: l.id, label: l.name, hint: l.groupPath })) : []}
      />
    </div>
  );
}
