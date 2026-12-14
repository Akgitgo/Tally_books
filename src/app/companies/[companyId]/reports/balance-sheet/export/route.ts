import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { AS_ON_MESSAGE, balanceSheetCsv, getBalanceSheet, readAsOnParam } from "@/modules/reports";
import { badRequestResponse, csvResponse, notFoundResponse } from "../../_lib/csv-response";
import { toSearchParams } from "../../_lib/links";

/**
 * Balance Sheet as CSV: asset and liability ledger rows with their group path, the explicit profit and loss line, the
 * totals and their difference. `companyId` is a SELECTION HINT (TIR-002) verified in the database; `asOn` is an
 * untrusted FILTER input (TIR-004).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const requested = readAsOnParam(toSearchParams(request.nextUrl.searchParams));
  if (requested.kind !== "ok") {
    return badRequestResponse(requested.kind === "invalid" ? requested.message : AS_ON_MESSAGE);
  }
  const { asOn } = requested;
  const bs = await getBalanceSheet(user, companyId, { asOn });
  if (!bs) return notFoundResponse();
  return csvResponse(`balance-sheet_as-at_${asOn}.csv`, balanceSheetCsv(bs));
}
