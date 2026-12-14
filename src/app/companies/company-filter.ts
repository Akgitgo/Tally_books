/** The fields of a company the chooser shows (what `listMyCompanies` returns for the signed-in user). */
export interface CompanyRow {
  id: string;
  name: string;
  legalName: string | null;
  role: string | null;
  requiresMfa: boolean;
}

/** From this many companies on, the chooser offers a search box (below that, a list is faster to scan than to search). */
export const SEARCH_FROM = 6;

/** Alphabetical by name (case-insensitive), then by id so the order never flickers between renders. */
export function sortCompanies<T extends CompanyRow>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** Case-insensitive match of every word of the query against the name, the legal name and the role. */
export function filterCompanies<T extends CompanyRow>(rows: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((c) => {
    const haystack = `${c.name} ${c.legalName ?? ""} ${c.role ?? ""}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/** First character of the name for the avatar tile. Uses code points, so an emoji or a non-Latin letter is not cut. */
export function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "?";
}
