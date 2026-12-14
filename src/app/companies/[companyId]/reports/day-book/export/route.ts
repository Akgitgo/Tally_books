import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getVerifiedUser } from "@/lib/auth/session.next.server";
import { dayBookCsv, getDayBook, PERIOD_MESSAGES, readPeriodParams } from "@/modules/reports";
import { badRequestResponse, csvResponse, notFoundResponse, tooLargeResponse } from "../../_lib/csv-response";
import { toSearchParams } from "../../_lib/links";

/**
 * Day Book as CSV. Same checks as the page, through the same module function: `companyId` is a SELECTION HINT
 * (TIR-002) verified in the database, `from` / `to` are untrusted FILTER inputs (TIR-004), and a missing company or
 * permission is the same 404 as on the page.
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
  const book = await getDayBook(user, companyId, period, { forExport: true });
  if (!book) return notFoundResponse();
  if (book.truncated) return tooLargeResponse();
  return csvResponse(`day-book_${period.from}_to_${period.to}.csv`, dayBookCsv(book));
}
