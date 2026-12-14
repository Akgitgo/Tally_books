import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import {
  getLedgerStatement,
  ledgerStatementCsv,
  PERIOD_MESSAGES,
  readLedgerParam,
  readPeriodParams,
} from "@/modules/reports";
import { badRequestResponse, csvResponse, notFoundResponse, tooLargeResponse } from "../../_lib/csv-response";
import { toSearchParams } from "../../_lib/links";

/**
 * Ledger statement as CSV. `companyId` is a SELECTION HINT (TIR-002); `ledgerId`, `from` and `to` are untrusted
 * TARGET / FILTER inputs (TIR-004): the ledger is looked up inside the verified company, so another company's ledger
 * id is the same 404 as a missing one.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const query = toSearchParams(request.nextUrl.searchParams);
  const requested = readPeriodParams(query);
  const ledger = readLedgerParam(query);
  if (requested.kind !== "ok") {
    return badRequestResponse(requested.kind === "invalid" ? requested.message : PERIOD_MESSAGES.both);
  }
  if (ledger.kind !== "ok") return badRequestResponse("Choose a ledger.");
  const { period } = requested;
  const statement = await getLedgerStatement(
    user,
    companyId,
    { ledgerId: ledger.ledgerId, from: period.from, to: period.to },
    { forExport: true },
  );
  if (!statement) return notFoundResponse();
  if (statement.truncated) return tooLargeResponse();
  return csvResponse(`ledger-statement_${period.from}_to_${period.to}.csv`, ledgerStatementCsv(statement));
}
