/**
 * Small pure helpers shared by the report pages and export handlers (no server API here). Query-string values are
 * untrusted input; every report validates them again on the server (`@/modules/reports`).
 */

export type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/** A single text value from a query string; a missing or repeated parameter is the empty string. */
export function textParam(searchParams: SearchParams, key: string): string {
  const value = searchParams[key];
  return typeof value === "string" ? value : "";
}

/** `/companies/<id>/reports/<path>?<params>`: empty values are left out. The `companyId` is only a URL segment. */
export function reportHref(
  companyId: string,
  path: string,
  params: Readonly<Record<string, string | undefined>> = {},
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return `/companies/${companyId}/reports${path}${text ? `?${text}` : ""}`;
}

export function voucherHref(companyId: string, voucherId: string): string {
  return `/companies/${companyId}/vouchers/${voucherId}`;
}

/** The link style for names and numbers inside report tables. */
export const LINK_CLASS =
  "text-primary focus-visible:ring-ring rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2";

/** Left indent per nesting level (full class names so Tailwind finds them; the database limits depth to 10). */
export const INDENT: readonly string[] = [
  "",
  "ml-4",
  "ml-8",
  "ml-12",
  "ml-16",
  "ml-20",
  "ml-24",
  "ml-28",
  "ml-32",
  "ml-36",
  "ml-40",
];

export function indentClass(depth: number): string {
  return INDENT[Math.min(Math.max(depth, 0), INDENT.length - 1)] ?? "";
}

/** The query string as the same shape Next.js gives a page (`string`, or `string[]` when a key is repeated). */
export function toSearchParams(query: URLSearchParams): SearchParams {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(query.keys())) {
    const values = query.getAll(key);
    out[key] = values.length === 1 ? (values[0] ?? "") : values;
  }
  return out;
}
