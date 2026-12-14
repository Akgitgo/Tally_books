import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { getRoundOffSetting, INVOICE_KIND_LABELS, INVOICE_KINDS } from "@/modules/invoices";
import { getNumberFormats } from "@/modules/vouchers";
import { CompanyNav } from "../../../_components/company-nav";
import { NumberingHeader, NumberingRow } from "../../vouchers/numbering-form";
import { ChooseRoundOffForm, CreateRoundOffForm } from "./settings-forms";

export const metadata: Metadata = { title: "Invoice settings" };

/**
 * Invoice settings: the company's Round Off ledger and the numbering of sales invoices and purchase bills. `companyId` is
 * a SELECTION HINT (tenant-input review TIR-002); membership and `vouchers.view` are verified in the database; changing
 * anything needs `company.update` (and `accounts.manage` to create the ledger), re-checked by the database functions.
 */
export default async function InvoiceSettingsPage({ params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const setting = await getRoundOffSetting(user, companyId);
  if (!setting) notFound();
  const canUpdate = setting.permissions.includes("company.update");
  const numbering = await getNumberFormats(user, companyId);
  const formats = (numbering?.formats ?? []).filter((f) => f.type === "sales" || f.type === "purchase");
  const base = `/companies/${companyId}`;

  return (
    <div className="space-y-6">
      <div className="space-y-5">
        <PageHeader
          title="Invoice settings"
          back={{ href: `${base}/invoices`, label: "Back to invoices" }}
          description="The ledger that holds the rounding of invoice totals, and the numbering of invoices and bills."
        />
        <CompanyNav companyId={companyId} permissions={setting.permissions} current="/invoices" />
      </div>

      <section aria-labelledby="round-off-heading" className="bg-card rounded-lg border">
        <div className="space-y-1 border-b px-4 py-3">
          <h2 id="round-off-heading" className="text-[15px] font-semibold">
            Round Off ledger
          </h2>
          <p className="text-muted-foreground max-w-3xl text-[13px]">
            An invoice total is rounded to the whole rupee: below 50 paise goes down, 50 paise or more goes up, and
            nothing else is ever rounded. The difference is posted to your Round Off ledger so the books still balance.
            An invoice that needs no rounding does not use it. Khata Grid does not decide which group the ledger belongs
            to: that is your company&apos;s choice.
          </p>
        </div>
        <div className="space-y-5 px-4 py-4">
          <p className="text-sm" data-testid="round-off-current">
            {setting.ledger ? (
              <>
                Current Round Off ledger: <span className="font-semibold">{setting.ledger.name}</span>{" "}
                {setting.ledger.active ? (
                  <Badge variant="success">Active</Badge>
                ) : (
                  <Badge variant="warning">Inactive</Badge>
                )}
                {setting.ledger.active
                  ? null
                  : " Choose another ledger below before saving invoices that need rounding."}
              </>
            ) : (
              <>
                <Badge variant="warning">Not chosen</Badge> Invoices whose total needs rounding cannot be saved until a
                Round Off ledger is chosen.
              </>
            )}
          </p>

          {canUpdate ? (
            <div className="grid gap-6 lg:grid-cols-2">
              {setting.ledgers.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Use a ledger you already have</h3>
                  <ChooseRoundOffForm
                    companyId={companyId}
                    ledgers={setting.ledgers.map((l) => ({ id: l.id, label: `${l.name} (${l.path})` }))}
                    currentId={setting.ledger?.id ?? ""}
                  />
                </div>
              ) : null}
              {setting.groups.length > 0 && (!setting.ledger || !setting.ledger.active) ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Create a Round Off ledger</h3>
                  <CreateRoundOffForm
                    companyId={companyId}
                    groups={setting.groups.map((g) => ({ id: g.id, label: g.path }))}
                    suggestedName={setting.suggestedName}
                  />
                </div>
              ) : null}
              {setting.ledgers.length === 0 && setting.groups.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  There are no ledgers or groups to choose from yet.{" "}
                  <Link className="text-primary font-medium underline underline-offset-4" href={`${base}/accounts`}>
                    Open Accounts
                  </Link>{" "}
                  to load the starter chart or add a group.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              Only a member who may edit the company can choose or create the Round Off ledger.
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="invoice-numbering-heading" className="bg-card rounded-lg border">
        <div className="space-y-1 border-b px-4 py-3">
          <h2 id="invoice-numbering-heading" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
            Numbering <Badge variant="warning">Provisional</Badge>
          </h2>
          <p className="text-muted-foreground max-w-3xl text-[13px]">
            A number is given when an invoice or bill is posted: one unbroken series for each kind in each financial
            year, and a number is never given twice. A change applies to numbers given from now on. Numbering is
            provisional until your Chartered Accountant confirms it. The numbering of every voucher type is also on the{" "}
            <Link className="text-primary font-medium underline underline-offset-4" href={`${base}/vouchers`}>
              Vouchers page
            </Link>
            .
          </p>
        </div>
        {canUpdate ? (
          <div className="divide-y px-4">
            <NumberingHeader />
            {formats.map((f) => (
              <NumberingRow
                key={f.type}
                companyId={companyId}
                type={f.type}
                label={INVOICE_KIND_LABELS[f.type as (typeof INVOICE_KINDS)[number]]}
                prefix={f.prefix}
                minDigits={f.minDigits}
              />
            ))}
          </div>
        ) : (
          <dl className="grid gap-x-8 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2">
            {formats.map((f) => (
              <div key={f.type}>
                <dt className="text-muted-foreground text-xs font-medium">
                  {INVOICE_KIND_LABELS[f.type as (typeof INVOICE_KINDS)[number]]}
                </dt>
                <dd className="font-medium">
                  Prefix {f.prefix === "" ? "none" : f.prefix}, at least {f.minDigits} digit
                  {f.minDigits === 1 ? "" : "s"}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  );
}
