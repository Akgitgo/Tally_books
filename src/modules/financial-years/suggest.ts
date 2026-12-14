/**
 * Suggest the financial year that contains `today` for a company whose year starts in `fyStartMonth` (1-12; 4 = April,
 * the Indian default). PROVISIONAL and presentation-only (D-042): the user confirms or edits the dates; the first
 * year of a company may be any length, and nothing here is a statutory rule. Pure string/integer date arithmetic in
 * UTC, so the result never depends on the machine's time zone.
 */
export interface FinancialYearSuggestion {
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD, inclusive
}

const pad = (n: number): string => String(n).padStart(2, "0");

export function suggestFinancialYear(fyStartMonth: number, today: Date): FinancialYearSuggestion {
  if (!Number.isInteger(fyStartMonth) || fyStartMonth < 1 || fyStartMonth > 12) {
    throw new RangeError("fyStartMonth must be an integer from 1 to 12");
  }
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth() + 1;
  const startYear = month >= fyStartMonth ? year : year - 1;
  const endMonth = fyStartMonth === 1 ? 12 : fyStartMonth - 1;
  const endYear = fyStartMonth === 1 ? startYear : startYear + 1;
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  const label = fyStartMonth === 1 ? `${startYear}` : `${startYear}-${pad((startYear + 1) % 100)}`;
  return {
    label,
    startDate: `${startYear}-${pad(fyStartMonth)}-01`,
    endDate: `${endYear}-${pad(endMonth)}-${pad(lastDay)}`,
  };
}
