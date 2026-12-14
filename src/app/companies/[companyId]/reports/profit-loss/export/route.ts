import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { getProfitAndLoss, PERIOD_MESSAGES, profitLossCsv, readPeriodParams } from "@/modules/reports";
import { badRequestResponse, csvResponse, notFoundResponse } from "../../_lib/csv-response";
import { toSearchParams } from "../../_lib/links";

/**
 * Profit and Loss as CSV: income and expense ledger rows with their group path, then the totals and the net profit or
 * loss. `companyId` is a SELECTION HINT (TIR-002) verified in the database; `from` / `to` are untrusted FILTER inputs
 * (TIR-004).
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
  const pl = await getProfitAndLoss(user, companyId, period);
  if (!pl) return notFoundResponse();
  return csvResponse(`profit-and-loss_${period.from}_to_${period.to}.csv`, profitLossCsv(pl));
}
