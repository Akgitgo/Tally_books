import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { getOpeningBalancesView, isOpeningNotice } from "@/modules/opening-balances";
import { readableDate } from "@/modules/vouchers";
import { saveOpeningBalancesAction } from "./actions";
import { OpeningForm } from "./opening-form";
import { Explainer, ExistingCard, ReversedNote, SavedNotice, YearPanel } from "./opening-parts";

export const metadata: Metadata = { title: "Opening balances" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The first value of a search parameter (it may be repeated, or missing). */
const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

const linkClass = "text-primary font-medium underline underline-offset-4";

/**
 * Opening balances of a financial year: ONE journal voucher dated on the year's first day, entered here ledger by
 * ledger. PROVISIONAL (D-055, CA-06): the owner's interim policy, not a Chartered Accountant ruling; the engine rejects
 * a difference between debits and credits and there is no suspense ledger.
 *
 * Inputs read from the address: `companyId` (a SELECTION HINT, tenant-input review TIR-002; membership, `vouchers.view`
 * and `accounts.view` are verified in the database, anything else is the same generic 404), `year` (a UUID that only
 * SELECTS among this company's own financial years) and `done` (a closed list of notices). Nothing here is trusted.
 */
export default async function OpeningBalancesPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ year?: string | string[]; done?: string | string[] }>;
}) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const query = await searchParams;
  const yearParam = one(query.year);
  const view = await getOpeningBalancesView(user, companyId, yearParam && UUID.test(yearParam) ? yearParam : null);
  if (!view) notFound();

  const company = `/companies/${companyId}`;
  const base = `${company}/vouchers`;
  const { year, existing, reversed } = view;
  const canSeeYears = view.permissions.includes("fy.view");
  const notice = one(query.done);
  const yearsLink = canSeeYears ? (
    <Link className={linkClass} href={`${company}/financial-years`}>
      Financial years
    </Link>
  ) : (
    "Financial years"
  );
  const first = existing[0];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Opening balances"
        back={{ href: base, label: "Back to vouchers" }}
        description="Set the starting balance of each ledger on the first day of a financial year."
      />
      <div className="max-w-4xl space-y-4">
        {isOpeningNotice(notice) && first ? <SavedNotice notice={notice} voucher={first} /> : null}
        <Explainer voucherHref={first ? `${base}/${first.id}` : undefined} />

        {!year ? (
          <Alert variant="warning" role="status">
            <p className="font-medium">There is no financial year yet.</p>
            <p className="text-[13px]">
              Opening balances are dated on the first day of a financial year, so create one first in {yearsLink}.
            </p>
          </Alert>
        ) : (
          <>
            <YearPanel years={view.years} year={year} />

            {existing.length > 0 ? (
              <ExistingCard
                base={base}
                year={year}
                vouchers={existing}
                canEdit={view.permissions.includes("vouchers.create")}
              />
            ) : null}

            {existing.length === 0 && reversed.length > 0 ? <ReversedNote base={base} vouchers={reversed} /> : null}

            {existing.length === 0 && year.status === "locked" ? (
              <Alert variant="warning" role="status">
                <p className="font-medium">Financial year {year.label} is locked.</p>
                <p className="text-[13px]">
                  Opening balances cannot be entered for a locked year. A locked year can be re-opened by someone with
                  permission in {yearsLink}; you can also choose another year above.
                </p>
              </Alert>
            ) : null}

            {existing.length === 0 && year.status === "open" && !view.permissions.includes("vouchers.create") ? (
              <Alert variant="info" role="status">
                <p className="font-medium">No opening balances have been entered for {year.label}.</p>
                <p className="text-[13px]">
                  You can see opening balances here but not enter them. Ask someone who may create vouchers.
                </p>
              </Alert>
            ) : null}

            {view.canEnter && view.groups && view.groups.length === 0 ? (
              <Alert variant="warning" role="status">
                <p className="font-medium">There are no active ledgers yet.</p>
                <p className="text-[13px]">
                  Opening balances are entered ledger by ledger.{" "}
                  <Link className={linkClass} href={`${company}/accounts`}>
                    Add ledgers in Accounts first
                  </Link>
                  .
                </p>
              </Alert>
            ) : null}
          </>
        )}
      </div>

      {year && view.canEnter && view.groups && view.groups.length > 0 ? (
        <div className="max-w-4xl">
          <OpeningForm
            key={year.id}
            year={{ id: year.id, label: year.label }}
            dateLabel={readableDate(year.startDate)}
            groups={view.groups}
            canPost={view.canPost}
            yearsHref={canSeeYears ? `${company}/financial-years` : null}
            save={saveOpeningBalancesAction.bind(null, companyId)}
          />
        </div>
      ) : null}
    </div>
  );
}
