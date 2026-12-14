import { toCsv, type CsvCell } from "@/lib/csv";

/**
 * Responses of the CSV export handlers. Nothing a person typed ever reaches a header: the file name is built from a
 * fixed word and two validated ISO dates, and is checked once more here.
 */
const SAFE_FILE_NAME = /^[a-z0-9][a-z0-9_-]{0,80}\.csv$/;

const BASE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
} as const;

export function csvResponse(fileName: string, rows: readonly (readonly CsvCell[])[]): Response {
  const safe = SAFE_FILE_NAME.test(fileName) ? fileName : "report.csv";
  return new Response(toCsv(rows), {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safe}"`,
    },
  });
}

/** The same body for a missing company, a missing permission and a missing ledger (SD-12). */
export function notFoundResponse(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** A fixed message: the validator's text and the submitted value are never echoed. */
export function badRequestResponse(message: string): Response {
  return new Response(message, {
    status: 400,
    headers: { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function tooLargeResponse(): Response {
  return new Response("That period has too many rows to export in one file. Choose a shorter period.", {
    status: 413,
    headers: { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}
