import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { getTrialBalance, PERIOD_MESSAGES, readPeriodParams, trialBalanceCsv } from "@/modules/reports";
import { badRequestResponse, csvResponse, notFoundResponse } from "../../_lib/csv-response";
import { toSearchParams } from "../../_lib/links";

/**
 * Trial Balance as CSV: ledger rows with their group path, then the totals. `companyId` is a SELECTION HINT (TIR-002)
 * verified in the database; `from` / `to` are untrusted FILTER inputs (TIR-004).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const requested = readPeriodParams(toSearchParams(request.nextUrl.searchParams));
  if (requested.kind !== "ok") {
    return badRequestResponse(requested.kind === "invalid" ? requested.message : PERIOD_MESSAGES.both);
  }
  const { period } = requested;
  const tb = await getTrialBalance(user, companyId, period);
  if (!tb) return notFoundResponse();
  return csvResponse(`trial-balance_${period.from}_to_${period.to}.csv`, trialBalanceCsv(tb));
}
