# UI/UX audit and what changed (2026-12-01)

Method: 20 screens captured at 1280, 768 and 360 px as the demo Owner before the redesign (`docs/ui/before/`, 60 images) and again after (`docs/ui/after/`, 60 images); each screen also reviewed for keyboard use, focus, labels and contrast. Reference points were the publicly visible workflows of TallyPrime and Vyapar (keyboard-first entry, Go To search, drill-down reports, a dashboard of money position, party balances in plain words); the interface itself is original.

## 1. Findings before the redesign
| # | Finding | Evidence | Priority |
|---|---|---|---|
| 1 | **Navigation did not scale:** nine horizontal tabs on every company page, no grouping, clipped on phones; the company name disappeared on sub-pages | `1280_06-vouchers`, `360_07-voucher-new` | P0 |
| 2 | **No dashboard:** the company home was a profile form and a member list; no money position, receivables, payables, recent work or shortcuts | `1280_02-company-home` | P0 |
| 3 | **Voucher entry was slow and loose:** a tall instruction box before the form, loosely spaced inputs (no grid feel), totals below the fold, long stacked cards on a phone, weak keyboard cues | `1280_07-voucher-new`, `360_07-voucher-new` | P0 |
| 4 | **Page chrome ate the screen:** title, description, tabs and filters consumed about 300 px before the first data row; three-row header on phones | `1280_06-vouchers`, `360_*` | P1 |
| 5 | **Tables were basic:** loose rows, no search, sort or pagination, filters as large pills, amounts not always aligned | vouchers, parties, audit, members | P1 |
| 6 | **Reports lacked report ergonomics:** no collapsible groups, no search, no totals strip, no print layout, period picker in a tall form | `1280_11-trial-balance`, `12-day-book` | P1 |
| 7 | **Typography and spacing varied** between pages (several heading sizes, mixed paddings, `rounded-xl` and heavy cards) | all | P1 |
| 8 | **First impressions:** a bare login, a plain list for company selection, an unexplained "New company" form | `00-login`, `01-companies` | P2 |
| 9 | Footer still said "accounting features are not available yet" | footer on every page | P2 |
| 10 | Good already (kept): labelled forms, visible focus, fixed error messages, 0 px horizontal overflow on all screens, provisional labelling | all | keep |

## 2. What was built (all behaviour, routes and permissions preserved)
- **Shell:** slim top bar; company sidebar (Dashboard, Vouchers, Parties, Accounts, Reports, Financial years, Members, Roles, Audit log, Settings) filtered by permission; mobile drawer; automatic breadcrumbs; quiet footer; print styles. Company profile and members moved to **Settings**.
- **Dashboard:** company and financial-year context, cash and bank position (groups named Cash-in-hand and Bank Accounts, stated as provisional), to receive / to pay with a proportion bar and top parties, recent vouchers, drafts waiting and posted this month, recent activity (audit), permission-gated quick actions, a getting-started checklist for new companies, and a counts-only chart of vouchers posted per month. Figures were reconciled against direct SQL; nothing is invented.
- **Voucher entry and detail:** a voucher sheet with a tight keyboard grid, ledger typeahead with group path and code, sticky totals bar with an exact balance indicator, a Balance helper (fills the arithmetic difference only), shortcuts (Enter, Ctrl+Enter, Ctrl+Shift+Enter, Alt+L, Alt+B, Alt+Backspace, arrows, `/`), posting banners, a related-vouchers timeline and a separate Corrections card (reverse, then replace). Accounting rules untouched.
- **Tables and lists:** a reusable data-table kit; vouchers list with search, date range, status and type filters, sorting and server-side paging; audit, members, roles and financial years restyled with search, chips and sorting.
- **Reports:** toolbar with presets, print and CSV; summary strips with a "Totals agree" chip; collapsible, searchable Trial Balance; Ledger statement with running balance and a searchable picker; Day Book grouped by date. Calculations were not changed: 378 on-screen numbers matched the unchanged CSV exports.
- **Accounts and Parties:** a tree explorer (expand/collapse, search, counts, icon actions with the same accessible names); a parties register with summary strip, table and inline forms; a party page with a balance header and recent postings.
- **Public pages:** split-layout login (with the development-only demo shortcut), company chooser with roles and two-step markers, an onboarding-style new-company page, refined two-step and invitation pages, 404 and error views.
- **Opening balances (new, provisional):** a guided screen that builds one balanced journal dated at the start of the financial year (details in `docs/features/` and D-055).

## 3. Results
- **Overflow:** 0 px horizontal page overflow on all 20 screens at 360, 768 and 1280 px, before and after (60 + 60 screenshots).
- **Accessibility:** axe-core reported 0 violations on the dashboard at 1280 and 360; all browser-test locators keep their accessible names except the intentional ones below; one skip link was added.
- **Tests:** see `docs/phase-1b-1c-status.md` (updated) for unit, database and browser counts from the final gate.
- **Intentional name changes:** first sidebar link "Overview" is now "Dashboard"; a "Settings" link was added; the company profile and member list moved to `/settings`; the old tab bar renders nothing (the sidebar replaces it); the voucher form's "How to fill in" heading became a toggle; the reports pages dropped their "Back to ..." links (breadcrumbs replace them).

## 4. Remaining UI gaps (honest list)
Screen-reader and non-Edge browser testing not done; dark mode only checked in passing; no real printed-paper test; voucher entry on a 360 px phone is usable but a tablet or larger screen is the intended place for heavy entry; audit paging happens in the browser over at most 200 events; the Go To palette does not yet search ledgers or vouchers by name.
