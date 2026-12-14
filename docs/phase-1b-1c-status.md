# Phase 1B, 1C, the start of Phase 2 and the UI/UX transformation: status, evidence and gaps

> Date: 2026-11-30 / 2026-12-01. Built locally under delegated execution (D-026). Not pushed. **Not production-ready**: CI has never run, hosted behaviour is unverified, SD-02 and SD-13 are open, backups are untested, and every accounting default below is PROVISIONAL (nothing is CA-approved).

## 1. What exists now
| Area | What it does | Decision | Provisional / not decided |
|---|---|---|---|
| Chart of accounts (1B) | Group tree and ledgers per company, activate/deactivate (never delete), a loadable **starter chart** | D-051 | Starter list and classes are our inference from Tally's help page (CA-05); role defaults (CA-09); no opening balances (Q-017, CA-06) |
| Vouchers and posting (1C) | Payment, receipt, contra, journal; drafts; posting with a gapless number; reversal and replacement; keyboard entry grid; numbering settings | D-053, D-008 | Numbering scheme (CA-07); no voucher-type vs ledger-kind rule (CA-14); maker/checker role defaults (CA-09); no computed amounts (Q-006b) |
| Parties (Phase 2) | A ledger marked customer or supplier; "to receive / to pay" balances; **Receive money / Pay money** post ordinary vouchers | D-054 | No GST, address, phone or credit limit (CA-08, DPDP); "advance" wording; any asset ledger may be the cash/bank side (CA-14) |
| Reports (Phase 2) | Day Book, Ledger statement, Trial Balance with drill-down and CSV export (BOM, CRLF, formula-injection guard) | D-052 | No opening balances, no stock; P&L and Balance Sheet **not built** (presentation needs the CA) |
| Go To palette | Ctrl+K / Alt+G, permission-aware destinations | D-052 | none |
| Interface and local aids | Design system, one-click demo sign-in (development only), `pnpm db:demo-login`, `pnpm db:seed-books` | D-050 | dev-only relaxation of `style-src`; dev Turbopack cache switched off after a corruption crash |

## 2. Evidence (commands actually run)
**Final full gate (`pnpm verify`, 2026-12-01, exit 0):** hygiene, format, lint, typecheck green; **unit 1136 passed (+4 expected fail)**; **database/Auth 689 passed**; production build and bundle scan green; **browser 33 passed, 0 failed** (including the new chart-of-accounts, vouchers, books/parties/reports and Go-To palette journeys against the production build and its strict CSP). An earlier gate run had three failing browser tests; all three were ambiguous locators in the new tests (the product was right) and were fixed, then the final gate above was run in full.
**Database tests added or extended:** `chart-of-accounts` (21), `vouchers` (37, including a deferred-commit backstop test and a two-connection concurrency test), and the gate tests (RLS catalogue, isolation matrix, permission matrix with 14 new write functions, definer allowlist and grants, catalogue identity after a rebuild from empty).
**Real bugs found by running things:** voucher number 10 became "1" (`lpad` truncates) and would have collided; CRLF in migration files changed function text and broke the rebuild-identity test; the demo helper trusted a stale two-step seed after a database reset; two simultaneous financial-year creations could report a deadlock instead of the overlap message (now serialised by an advisory lock); the Turbopack on-disk cache was corrupted by concurrent tool use (disabled for development).
**By hand:** Trial Balance on the demo books, checked against `scripts/db/seed-books.mjs`: debit total equals credit total, the unposted draft never appears, the reversed wrong entry nets to zero.

## 3. Definition of Done (docs/DEVELOPMENT_STANDARD.md section 5), applied to 1B, 1C and the Phase 2 slice
- [x] Business requirements and acceptance criteria are documented: `docs/features/1b-chart-of-accounts.md`, `1c-vouchers-posting.md`, `docs/feature-set-tally-vyapar.md`, D-051 to D-054.
- [x] Architecture and data model are approved: delegated acceptance (owner may override); the owner approved the feature set on 2026-11-30.
- [x] Server-side validation and business rules are implemented: SQL functions and triggers; Zod in modules.
- [x] Authentication, authorization and tenant isolation are enforced: permission matrix and isolation matrix extended; row-level security on all new tables.
- [x] Database constraints and migrations are in place: four forward-only migrations applied from empty (rebuild-identity test).
- [x] Loading, empty, success and error states are handled: screens verified in a browser incl. empty states and refusals.
- [x] Unit and integration tests are written and executed: see section 2.
- [x] Critical end-to-end journeys are tested: `phase1b.spec.ts`, `phase1c.spec.ts`, `phase2.spec.ts`, `palette.spec.ts` (33 browser tests green in the final gate).
- [x] Security and privacy implications are reviewed: tenant-input registry TIR-002..005; CSV formula-injection guard unit-tested; no personal data stored for parties (D-054).
- [~] Responsive behaviour and accessibility are checked: 360 px and 1280 px screenshots, keyboard-only flows, labelled controls; **not** screen-reader tested, Edge only.
- [x] Logging and monitoring are appropriate: audit capture on every new table (the voucher counter is exempt: derived).
- [x] Documentation is updated: roadmap, decisions, CA register (CA-05, CA-07, CA-12 to CA-14), runbook, specs.
- [x] Linting, type checking and relevant test suites pass: final `pnpm verify` exit 0 (section 2).
- [x] Known gaps and limitations are recorded: section 4.

## 4. Known gaps and what is NOT verified
Opening balances, GST, invoices and stock do not exist; P&L and Balance Sheet are not built; every default marked provisional awaits the CA (CA-05, CA-07, CA-09, CA-12, CA-14); rounding of computed amounts (Q-006b) blocks invoices and tax. Not verified: screen readers and browsers other than Edge; the Data Entry voucher UI in a browser (covered by the database permission tests); large volumes (reports cap rows and refuse very large exports, untested at scale); hosted Supabase behaviour; CI on GitHub; the Linux container run. The push is still pending with the owner.

## 5. Interruption note
During the first re-run of the browser tests after the last test fixes the computer went to sleep for many hours (Docker Desktop and the dev server stopped), so that re-run ended with "Test ended" rather than a product failure. Docker Desktop was started again, the stack came back healthy with its data, and the full gate was run again from the start (section 2).

## 6. Update 2026-12-01: UI/UX transformation, opening balances, GitHub check
**What was added:** application shell and dashboard, data-table kit, redesigned screens (D-056), opening balances as an owner-accepted interim journal (D-055/D-056), Go To entry for opening balances, wider post-sign-in return targets, design system and UI audit documents with 60 before and 60 after screenshots, GitHub/CI status (`docs/github-ci-status.md`).
**Final gate (`pnpm verify`, 2026-12-01, exit 0):** hygiene, format, lint, typecheck green; **unit 1280 passed (+4 expected fail)**; **database/Auth 689 passed**; production build and bundle scan green; **browser 37 passed, 0 failed** (new: shell and dashboard, opening balances, filters; helpers hardened against a Go To redirect race and a refused repeated two-step code).
**Found by running things and fixed:** an extra demo company left by a test run broke two tests (demo data reset); a sign-in helper trusted a momentary URL before the two-step redirect (now waits for the real redirect, retries a refused code once); footer text became a second match for a provisional-notice assertion.
**Open items for the owner:** the first CI run on GitHub has not been seen (the two local commits are not pushed); the dependency audit reports one critical dev-time advisory (cross-spawn via ESLint) whose patched version is blocked by the 7-day release-age rule until 2026-12-06 (decision A or B in `docs/github-ci-status.md`); screen-reader and non-Edge testing; every CA item remains owner-accepted interim, not CA-approved.
