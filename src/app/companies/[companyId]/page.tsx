import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import type { Permission } from "@/lib/permissions";
import { getDashboard } from "@/modules/dashboard";
import { CompanyNav } from "../_components/company-nav";
import { ContextStrip } from "./_dashboard/context-strip";
import { GettingStartedPanel } from "./_dashboard/getting-started";
import { MoneyPositionPanel } from "./_dashboard/money-position";
import { Note } from "./_dashboard/panel";
import { QuickActionsPanel, quickActionGroups } from "./_dashboard/quick-actions";
import { RecentActivityPanel } from "./_dashboard/recent-activity";
import { RecentVouchersPanel } from "./_dashboard/recent-vouchers";
import { VoucherChartPanel } from "./_dashboard/voucher-chart";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * The company dashboard. `companyId` comes from the URL: a SELECTION HINT only (D-006, tenant-input review TIR-001). The
 * membership is verified in the database before anything is read; a company that does not exist and one the user may
 * not open both end in the same `notFound()` (SD-12). Each section is shown only to a member who may see its data, and
 * the module reads only what that member's permissions allow.
 *
 * Layout: one column on a phone (quick actions first, then the setup steps if the books are new, then the figures and
 * the vouchers, then the activity); from 1280px up the figures take the wide left column and the actions, setup steps
 * and activity stack in a narrow right one.
 */
export default async function CompanyPage({ params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const view = await getDashboard(user, companyId);
  if (!view) notFound();

  const can = (p: Permission): boolean => view.permissions.includes(p);
  const actions = quickActionGroups(view.company.id, view.permissions);
  const canOpenReports = can("vouchers.view") && can("accounts.view");
  // Money needs BOTH permissions (it reads ledgers and voucher lines); say which one is missing instead of going quiet.
  const missing = [can("accounts.view") ? null : "accounts", can("vouchers.view") ? null : "vouchers"].filter(
    (m): m is string => m !== null,
  );

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <PageHeader title={view.company.name} description={view.company.legalName ?? undefined} />
        <CompanyNav companyId={view.company.id} permissions={view.permissions} current="" />
        <ContextStrip view={view} canOpenYears={can("fy.view")} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_auto_auto_1fr] xl:gap-x-6 xl:gap-y-0">
        {actions.length > 0 ? (
          <div className="xl:col-start-2 xl:row-start-1 xl:mb-6">
            <QuickActionsPanel groups={actions} />
          </div>
        ) : null}

        {view.setup ? (
          <div className="xl:col-start-2 xl:row-start-2 xl:mb-6">
            <GettingStartedPanel companyId={view.company.id} items={view.setup} />
          </div>
        ) : null}

        <div className="min-w-0 space-y-6 xl:col-start-1 xl:row-span-4 xl:row-start-1">
          {view.money ? (
            <MoneyPositionPanel companyId={view.company.id} money={view.money} canManage={can("accounts.manage")} />
          ) : null}
          {view.vouchers ? (
            <RecentVouchersPanel
              companyId={view.company.id}
              panel={view.vouchers}
              canCreate={can("vouchers.create")}
              canOpenReports={canOpenReports}
            />
          ) : null}
          {view.chart ? <VoucherChartPanel chart={view.chart} /> : null}
          {missing.length > 0 ? (
            <Note>
              Balances and vouchers are shown to members who can view accounts and vouchers. Your role cannot view{" "}
              {missing.join(" or ")}, so {view.vouchers ? "the balances are" : "those sections are"} left out.
            </Note>
          ) : null}
        </div>

        {view.activity ? (
          <div className="xl:col-start-2 xl:row-start-3">
            <RecentActivityPanel companyId={view.company.id} rows={view.activity} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
