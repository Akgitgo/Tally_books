# Feature Spec - Chart of accounts: account groups and ledgers (Phase 1B)

**Status:** Implemented locally 2026-11-30 under delegated execution (D-026, D-051). Provisional where marked; opening balances not built.
**Related:** invariants INV-06 · decisions D-005, D-040, D-042, D-051, D-052 · questions Q-013 (default groups), Q-017 (opening balances) · CA items CA-05, CA-06, CA-09

## 1. Objective, users, problem
People who keep books need an organised list of accounts: **groups** (a tree: Current Assets, Bank Accounts, Sales, ...) and **ledgers** (the individual accounts inside them: "HDFC Current A/c", "Mehta & Sons"). Owner, Admin and Accountant manage it; Data Entry, Viewer and Auditor read it. Everything later (vouchers, reports) hangs off this structure.

## 2. Scope / out of scope
**In:** group tree per company (name, class asset | liability | income | expense), ledgers (name, optional code and description, one group), activate/deactivate, a **provisional starter chart** loadable into an empty company, audit capture, UI to view and manage.
**Out (listed, not forgotten):** opening balances (Q-017, CA-06); party details such as GSTIN, phone, address, credit limit (Phase 2/4, CA-08); bank details; gross-profit grouping and any presentation rule (reports, CA); deletion (never: deactivate); import from Tally (Q-009).

## 3. Acceptance criteria
- **AC-1** An Owner/Admin/Accountant can create, rename, move and deactivate groups and ledgers; other roles cannot (database refuses). Tests: `chart-of-accounts.test.ts`, `permission-matrix.test.ts`.
- **AC-2** A child group has its parent's class; a ledger moves only within its class; no cycles; depth at most 10; a group is deactivated only when empty; re-activation needs an active parent. Test: `chart-of-accounts.test.ts` (groups, ledgers).
- **AC-3** Nothing is ever deleted or truncated, by any role. Test: "nothing is ever deleted".
- **AC-4** Names are unique per company ignoring case; ledger codes too; another company may reuse them. Tests: groups and ledgers sections.
- **AC-5** Another company's groups and ledgers are invisible and untouchable (`kg_not_found`). Tests: tenant isolation, `isolation-matrix.test.ts`.
- **AC-6** The starter chart loads 26 provisional groups only into a company with no groups and no ledgers, is labelled provisional, and every group stays editable. Tests: starter chart; E2E.
- **AC-7** Every change is audited with actor and company. Test: audit capture.
- **AC-8** The screens work for keyboard and screen-reader users at phone width; errors are fixed messages. Evidence: E2E `phase1b.spec.ts`, screenshot tours (no horizontal overflow).

## 4. User journeys
Empty company: choose "Load the starter chart" (provisional) or "Start empty"; add ledgers under groups; rename; deactivate what is no longer used (ledgers first, then the group).

## 5. UI states
Loading (server rendered), empty (two clear choices), populated tree, inline forms with `role="alert"` errors and `role="status"` confirmations, read-only view for people without `accounts.manage`, 404 for non-members.

## 6. Data model
`app.account_groups(id, company_id, parent_id, name, nature, is_system, is_active, created_*)`, `app.ledgers(id, company_id, group_id, name, code, description, is_active, created_*)`; composite keys `(company_id, id)`; case-insensitive unique indexes; CHECKs for shape; triggers `account_groups_guard`, `ledgers_guard`, `masters_reject_delete`; no amount column on ledgers (a test pins the column list). Migration `20261130000000_chart_of_accounts`.

## 7. API / actions contract
SECURITY DEFINER functions (empty search_path, permission re-checked, company from the verified context): `create_account_group`, `update_account_group`, `set_account_group_active`, `create_ledger`, `update_ledger`, `set_ledger_active`, `apply_starter_chart`. Application module `src/modules/accounts`, Server Actions bound to the route's company id (tenant-input review TIR-002/003/004).

## 8. Business rules and calculations
No calculation. Structural rules only (AC-2). **Provisional:** the starter list (names, parents, classes follow Tally's help page structure; the classes are our inference; Branch/Divisions and Suspense A/c omitted), role defaults (CA-09), caps (500 groups, 10 000 ledgers, depth 10, code format). All listed in `docs/ca-review-items.md`.

## 9. Security and privacy review
Row-level security with `accounts.view`; writes only through definer functions; no tenant id from the client except the reviewed route hint; no personal data stored (business names only); audit images contain names (business data). Residual: SD-02 guardrail limits as elsewhere.

## 10. Performance and scalability
Tree read is one query per table per company (at most 500 + 10 000 rows by the caps); indexes `(company_id, parent_id)` and `(company_id, group_id)`. Not load-tested.

## 11. Test plan
Database: `tests/db/chart-of-accounts.test.ts` (20 tests), gate tests extended (RLS catalogue, isolation matrix, permission matrix, definer allowlist and grants). Unit: `src/modules/accounts/*`, `chart-model`. Browser: `tests/e2e/phase1b.spec.ts`.

## 12. Observability
Audit log rows (`account_groups`, `ledgers`, application event `accounts.starter_chart_applied`); no new operational logging.

## 13. Rollout and rollback
Forward-only migration; no data migration. Rollback = a later migration (none planned).

## 14. Known gaps and limitations
Provisional starter chart and role defaults (CA); no opening balances; no party/GST/bank details; no import; no group reordering; the deactivation of a ledger with posted activity is allowed (history stays readable).

## 15. Definition of Done (docs/DEVELOPMENT_STANDARD.md section 5)
See the evidence block in section 16. Ticked only with evidence; the gate command is `pnpm verify`.

## 16. Evidence
Filled when Phase 1B/1C are committed: see `docs/phase-1b-1c-status.md`.
