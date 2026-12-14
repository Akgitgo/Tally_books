/**
 * The account-group classes (D-051, the provisional chart of CA-05) split into two kinds for the year-end rule of the
 * owner (Q-005, 2026-12-08, "balance forward"): REAL accounts (assets and liabilities, which include capital) carry
 * their closing balance into the next financial year, NOMINAL accounts (income and expenses) start every financial year
 * at zero. This only decides what a report shows in its opening position; no ledger is reclassified and no entry is
 * posted.
 */
export function isNominalNature(nature: string): boolean {
  return nature === "income" || nature === "expense";
}
