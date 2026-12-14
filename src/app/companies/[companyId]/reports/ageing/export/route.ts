import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { getAgeing } from "@/modules/invoices";
import { AS_ON_MESSAGE, readAsOnParam } from "@/modules/reports";
import { badRequestResponse, csvResponse, notFoundResponse } from "../../_lib/csv-response";
import { toSearchParams } from "../../_lib/links";
import { AGEING_KIND_PARAMS, ageingCsv, readAgeingKind } from "../_lib/ageing-view";

/**
 * Receivables or payables ageing as CSV: one row per party (outstanding on invoices, the five age buckets, the earlier
 * balance that invoices do not explain, the balance) and the totals. `companyId` is a SELECTION HINT (TIR-002) verified in
 * the database; `kind` and `asOn` are untrusted FILTER inputs (TIR-004), validated here and again in the module. Every
 * refusal (no company, no membership, no permission) is the same 404; the file name is built from fixed words and a
 * validated date.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const user = await getVerifiedUser();
  if (!user) redirect("/login");
  const { companyId } = await params;
  const search = toSearchParams(request.nextUrl.searchParams);
  const requested = readAsOnParam(search);
  if (requested.kind !== "ok") {
    return badRequestResponse(requested.kind === "invalid" ? requested.message : AS_ON_MESSAGE);
  }
  const { asOn } = requested;
  const kindParam = readAgeingKind(search.kind);
  const report = await getAgeing(user, companyId, { kind: AGEING_KIND_PARAMS[kindParam], asOf: asOn });
  if (!report) return notFoundResponse();
  return csvResponse(`${kindParam}-ageing_as-at_${asOn}.csv`, ageingCsv(report));
}
