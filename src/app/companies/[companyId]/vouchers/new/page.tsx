import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import {
  getVoucherFormData,
  GUIDANCE_NOTE,
  isVoucherType,
  todayInIndia,
  TYPE_GUIDANCE,
  VOUCHER_TYPE_LABELS,
  VOUCHER_TYPES,
} from "@/modules/vouchers";
import { CompanyNav } from "../../../_components/company-nav";
import { one } from "../format";
import { VoucherForm } from "../voucher-form";

export const metadata: Metadata = { title: "New voucher" };

/**
 * A new voucher of the chosen type (`?type=payment`). `companyId` is a SELECTION HINT (tenant-input review TIR-002);
 * membership and `vouchers.create` are verified in the database. Nothing is saved until "Save draft".
 */
export default async function NewVoucherPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ type?: string | string[] }>;
}) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const typeParam = one((await searchParams).type);
  const data = await getVoucherFormData(user, companyId);
  if (!data) notFound();
  const base = `/companies/${companyId}/vouchers`;
  const canPost = data.permissions.includes("vouchers.post");

  if (!isVoucherType(typeParam)) {
    return (
      <div className="space-y-6">
        <div className="space-y-5">
          <PageHeader
            title="New voucher"
            back={{ href: base, label: "Back to vouchers" }}
            description="Choose the kind of voucher to enter."
          />
          <CompanyNav companyId={companyId} permissions={data.permissions} current="/vouchers" />
        </div>
        <ul aria-label="Voucher types" className="grid gap-3 sm:grid-cols-2">
          {VOUCHER_TYPES.map((t) => (
            <li key={t}>
              <Link
                href={`${base}/new?type=${t}`}
                className="bg-card hover:border-primary/50 hover:bg-accent/40 focus-visible:ring-ring group flex h-full items-start justify-between gap-3 rounded-lg border p-4 outline-none transition-colors focus-visible:ring-2"
              >
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold">{VOUCHER_TYPE_LABELS[t]}</span>
                  <span className="text-muted-foreground mt-0.5 block text-sm">{TYPE_GUIDANCE[t].summary}</span>
                </span>
                <Icon
                  name="arrow-right"
                  className="text-muted-foreground group-hover:text-primary mt-1 size-4 shrink-0 transition-colors"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const typeLabel = VOUCHER_TYPE_LABELS[typeParam];
  return (
    <div className="space-y-6">
      <div className="space-y-5">
        <PageHeader
          title={`New ${typeLabel.toLowerCase()} voucher`}
          back={{ href: base, label: "Back to vouchers" }}
          description="A draft is not part of your books until it is posted."
        />
        <CompanyNav companyId={companyId} permissions={data.permissions} current="/vouchers" />
      </div>
      {data.ledgers.length === 0 ? (
        <Alert variant="warning" role="status">
          There are no active ledgers to choose from.{" "}
          <Link className="font-medium underline underline-offset-4" href={`/companies/${companyId}/accounts`}>
            Add ledgers in Accounts first
          </Link>
          .
        </Alert>
      ) : null}
      <VoucherForm
        companyId={companyId}
        voucherId={null}
        type={typeParam}
        typeLabel={typeLabel}
        guidance={{ ...TYPE_GUIDANCE[typeParam], note: GUIDANCE_NOTE }}
        initial={{ date: todayInIndia(), narration: "", lines: [] }}
        ledgers={data.ledgers}
        years={data.years}
        canPost={canPost}
      />
    </div>
  );
}
