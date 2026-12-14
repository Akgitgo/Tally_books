import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { buildTree, flattenTree, getChartView, groupPaths, NATURE_LABELS, NATURES } from "@/modules/accounts";
import { CompanyNav } from "../../_components/company-nav";
import { ChartProvider } from "./chart-context";
import { toTreeGroups, type GroupOption } from "./chart-model";
import { ChartExplorer } from "./chart-tree";
import { EmptyChartChoices } from "./empty-chart";

export const metadata: Metadata = { title: "Chart of accounts" };

/** `companyId` is a SELECTION HINT (tenant-input review TIR-002); membership and `accounts.view` are verified in the database. */
export default async function AccountsPage({ params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const view = await getChartView(user, companyId);
  if (!view) notFound();
  const canManage = view.permissions.includes("accounts.manage");

  const roots = buildTree(view.groups, view.ledgers);
  const paths = groupPaths(view.groups);
  // Every group in tree order, with its path as the label, for the forms' group pickers (passed once, not per row).
  const options: GroupOption[] = flattenTree(roots).map((g) => ({
    id: g.id,
    parentId: g.parentId,
    name: g.name,
    nature: g.nature,
    isActive: g.isActive,
    label: paths.get(g.id) ?? g.name,
  }));
  const natures = NATURES.map((value) => ({ value, label: NATURE_LABELS[value] }));
  const isEmpty = view.groups.length === 0;
  const inactive = view.groups.filter((g) => !g.isActive).length + view.ledgers.filter((l) => !l.isActive).length;

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <PageHeader
          title="Chart of accounts"
          back={{ href: `/companies/${companyId}`, label: "Back to the company" }}
          description="The groups and ledgers your books are organised into. A group can hold ledgers and other groups."
        />
        <CompanyNav companyId={companyId} permissions={view.permissions} current="/accounts" />
      </div>

      <Alert variant="warning" className="flex items-start gap-2 px-3 py-2 text-[13px]">
        <Icon name="info" className="text-warning mt-0.5 size-4 shrink-0" />
        <Badge variant="warning">Provisional</Badge>
        <span className="min-w-0 flex-1">
          Account groups and ledgers are provisional until your Chartered Accountant confirms them. Opening balances are
          not available yet.
        </span>
      </Alert>

      <ChartProvider groups={options} natures={natures}>
        {isEmpty ? (
          <section aria-labelledby="chart-heading" className="space-y-3">
            <h2 id="chart-heading" className="sr-only">
              Groups and ledgers
            </h2>
            {canManage ? (
              <EmptyChartChoices companyId={companyId} />
            ) : (
              <div className="bg-card space-y-1 rounded-lg border border-dashed px-6 py-10 text-center">
                <p className="text-sm font-semibold">The chart of accounts is empty.</p>
                <p className="text-muted-foreground text-sm">
                  Someone with permission to manage accounts needs to set it up.
                </p>
              </div>
            )}
          </section>
        ) : (
          <ChartExplorer
            roots={toTreeGroups(roots, NATURE_LABELS)}
            companyId={companyId}
            canManage={canManage}
            groupCount={view.groups.length}
            ledgerCount={view.ledgers.length}
            inactiveCount={inactive}
          />
        )}
      </ChartProvider>
    </div>
  );
}
