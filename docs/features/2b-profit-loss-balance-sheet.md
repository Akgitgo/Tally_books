# Feature Spec - Profit and Loss and Balance Sheet (management view; Phase 2 remainder)

**Status:** Built 2026-12-01 under delegated execution (D-026, D-058). A **management view by account-group class**, built on the provisional classes of D-051 that the owner accepted as written; it is **not a statutory format** and says so on screen. Stock is not included (inventory is not built, Q-002 open). Year-end is "balance forward" since 2026-12-08 (the owner's answer to Q-005; see `5-year-end-balance-forward.md`): the Balance Sheet shows the earlier years' profit and the current year's as two lines and no closing entry is posted.
**Related:** invariants INV-02, INV-09 (reports read posted vouchers only) · decisions D-027, D-051, D-053, D-058 · open and not built: statutory presentation (CA-05 gross-profit grouping), closing stock, any transfer of profit to capital (the owner's rule posts no closing entry)

## 1. Objective
Show, per company, what was earned and spent in a period (Profit and Loss) and what the business owns and owes at a date (Balance Sheet), from the same posted entries as the Trial Balance, with every figure drilling down to its Ledger statement.

## 2. Scope / out of scope
**In:** both statements, nested by account group exactly like the Trial Balance, Indian digit grouping, "Totals agree" proof, CSV export, print view, quick date chips, drill-down links. **Out:** statutory (Schedule III or other) format, gross-profit grouping, closing stock, comparative columns, a posted year-end closing entry, ratios or any invented metric.

## 3. Acceptance criteria
- **AC-1** Only posted vouchers count (drafts and discarded vouchers never appear); the same `vouchers.view` plus `accounts.view` check, `withTenant` and RLS as the Trial Balance; every refusal is the same 404 as a missing company.
- **AC-2 (Profit and Loss, period)** Income groups (class income) show credits minus debits, expense groups (class expense) show debits minus credits; a contra balance is shown with Dr or Cr, never as a minus sign. A summary strip shows total income, total expenses and **Net profit** or **Net loss** (income minus expenses; the word follows the sign and an icon is added, never colour alone). Only ledgers with postings in the period appear. Default period: the current financial year, as the Trial Balance.
- **AC-3 (Balance Sheet, as at a date)** Assets (class asset: debits minus credits) and Liabilities and capital (class liability: credits minus debits), every posted financial year up to the date counts (opening balances are ordinary posted journals). Year-end is balance forward and posts no closing entry (Q-005, owner rule 2026-12-08), so TWO lines sit under Liabilities and capital: **"Profit and loss account brought forward (previous years)"** (income minus expenses posted before the financial year the date falls in) and **"Profit and loss account (current year)"** (from that year's first day to the date); together they equal cumulative income minus expenses from the first posting to the date, and each links to the Profit and Loss for its span. Assets equal Liabilities and capital always (double entry): a "Totals agree" chip, and an alert with the difference if they ever differ. Default date: today.
- **AC-4 (exactness)** All sums use the Money module (decimal strings, BigInt inside); no JavaScript number arithmetic on amounts; no rounding anywhere.
- **AC-5 (consistency)** The group tree, order and subtotals come from the same builder as the Trial Balance (`buildTrialBalance`), so they match it by construction; the Balance Sheet reconciles to an independent SQL query and to the Trial Balance.
- **AC-6 (export and print)** CSV with the injection guard, UTF-8 BOM, attachment, "Amount" plus a real "Dr/Cr" column like the Trial Balance export; bad or missing dates are 400; a print layout with the company, report and date header.
- **AC-7 (honest labelling)** Both pages state that they are management views by account-group class and not a statutory format and that stock is not included; the Balance Sheet also states that no closing entry is posted at year-end and that the earlier years' and the current year's results are two explicit lines.

## 4. Data and API
No new tables or migrations. `src/modules/reports/profit-loss.ts` and `balance-sheet.ts` (pure builders over the Trial Balance rows and data access), `getProfitAndLoss(user, hint, period)` and `getBalanceSheet(user, hint, asOn)` in `src/modules/reports/index.ts`; pages under `reports/profit-loss` and `reports/balance-sheet` with `export/route.ts`; the report frame gained an optional single-date ("As at") mode, reused by the ageing report.

## 5. Tests
Unit: builders (nil result, loss, contra balances, 0.1 + 0.2 exactness, a 200-round random check that Assets = Liabilities + P&L for balanced books), CSV rows, period presets, palette entries. Database: `tests/db/reports-pl-bs.test.ts` (12 tests: two financial years, a loan, a sales return, a posted-then-reversed voucher and a 999,999.00 draft that must be excluded; hand-worked figures; reconciliation to independent SQL and the Trial Balance; non-member, member without `accounts.view` and bad input all null). Browser: `tests/e2e/reports-pl-bs.spec.ts`. The two-line split and the year boundary are covered by `tests/db/year-end.test.ts`, `src/modules/reports/balance-sheet.test.ts` and `tests/e2e/year-end.spec.ts`.

## 6. Known gaps & limitations
Management view only; no statutory format (needs the CA's presentation rules); no stock; no transfer of profit to capital (the owner's year-end rule is balance forward: no closing entry, Q-005; built in `5-year-end-balance-forward.md`); the Balance Sheet has no zero-balance filter (any ledger with a posting up to the date shows, even at 0.00); loss and contra balances are covered by unit and database tests but not by a browser screenshot because the demo books have none.

## 7. Definition of Done
Ticked with evidence in `docs/mvp-release-readiness.md` and the `prompts.md` log.
