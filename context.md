# Project Context — Khata Grid

> Status: **Phase 0 (assessment & documentation). No application code exists yet.**
> Decisions referenced as `D-xxx` / open questions as `Q-xxx` live in [docs/decisions.md](docs/decisions.md).

## 1. What we are building
A modern, responsive, multi-company, multi-user **accounting and inventory SaaS** inspired by Tally's workflows, India-first (INR, GST, April–March financial year), with a beginner-friendly guided interface on top of true double-entry accounting and perpetual inventory. PostgreSQL is the single source of truth.

## 2. Users (provisional — confirm Q-013; tenant model settled by D-017: one company = one tenant, users may belong to many companies, no CA-firm layer in MVP)
| Persona | Needs |
|---|---|
| Business owner (non-accountant) | Guided entry ("who paid you, into which account?"), simple reports, confidence the books are correct |
| Accountant / bookkeeper | Fast, keyboard-friendly voucher entry; full ledger/group control; Tally-like reports |
| Chartered Accountant / auditor | Read access across client companies, audit log, immutable history, exports |
| Company admin | Users, roles, financial years, backups/exports |

## 3. Scope
**In (modules):** Company · Financial Year · Account Groups · Ledgers · Vouchers · Double-entry posting engine · Daybook · Ledger statements · Trial Balance · Profit & Loss · Balance Sheet · Inventory (perpetual) · GST · Users · Roles/Permissions · Audit logs · Backups/Administration.
**Out until explicitly approved:** payroll, banking feeds, e-commerce integrations, mobile native apps, multi-currency (Q-012), billing/subscriptions (Q-010), e-invoice/e-way bill (Q-003).

## 4. Non-negotiable invariants
Referenced by ID from tests, DB constraints and reviews.

| ID | Invariant | Enforced by |
|----|-----------|-------------|
| INV-01 | Every posted voucher balances: ΣDr = ΣCr, exactly, in decimal | App validation + `post_voucher()` + deferred constraint trigger |
| INV-02 | Draft vouchers never affect any report | Reports read posted lines only (D-010) |
| INV-03 | Posted vouchers/lines cannot be updated or deleted | DB triggers + revoked privileges |
| INV-04 | Corrections are reversals that preserve the original and link to it | `voucher_reversals`, no mutation of originals |
| INV-05 | Audit log is append-only | Revoked UPDATE/DELETE + trigger |
| INV-06 | A user can only touch companies where they hold an active membership; company is never taken from client input | `withUser()`/`withTenant()` + FORCE'd RLS + composite FKs (D-005/006/024) — **guardrail against application mistakes, not a boundary against SQL injection or a compromised app** ([security-design-review.md](docs/security-design-review.md) §2) |
| INV-07 | No floating-point arithmetic on money or quantity | `numeric` + `Decimal` + lint (D-007) |
| INV-08 | A posted voucher's date lies inside an open financial year of its company; FYs of a company never overlap | Trigger + exclusion constraint |
| INV-09 | Financial reports derive only from posted accounting entries | D-010, reconciliation tests |
| INV-10 | No privileged DB credential reaches the browser | Env policy (`architecture.md` §9), bundle scan in CI |
| INV-11 | Stock quantity/value movements and their accounting postings are created atomically with the voucher | Single transaction (Phase 3) |

## 5. Glossary (Tally ↔ plain language)
- **Group** — category of ledgers (e.g. Current Assets, Sundry Debtors); has a *nature* (asset, liability, income, expense).
- **Ledger** — an account (Cash, HDFC Bank, a customer, Sales). Balances are never edited directly; they result from posted vouchers (and an opening balance whose representation is pending Q-017).
- **Voucher** — one business transaction recorded as ≥2 ledger lines (Dr/Cr). Types: Payment, Receipt, Contra, Journal, Sales, Purchase, Credit Note, Debit Note (later).
- **Daybook** — chronological list of vouchers.
- **Dr / Cr** — debit / credit.
- **FY** — financial year, 1 April → 31 March by default (configurable per company).
- **Perpetual inventory** — stock quantity and value updated at every transaction, not by periodic count.
- **Posting** — turning a draft into an immutable accounting record.
- **Reversal / replacement** — a posted voucher is never edited: a reversal voucher cancels its effect and a replacement voucher records the corrected transaction; all three stay linked and auditable (D-008).
- **Draft** — an unposted voucher; editable; never appears in any report.

## 6. Constraints & working agreements
- Inspect before editing; never delete/overwrite existing files without approval.
- Do not implement accounting/GST rules from assumptions; unresolved rules are tracked as `Q-xxx` and validated by a Chartered Accountant before coding.
- Small, tested, production-oriented phases ([roadmap.md](roadmap.md)); no phase starts without approval of the previous.
- Spreadsheets are import/export only, never the database.

## 7. Phase 0 inspection findings (2026-11-26)
- The project folder (`Khata_Grid`) was **empty** and **not a git repository** (greenfield).
- The parent folder (`..`) is a shared workspace containing many unrelated projects, a stray Next.js app (`vedaai`) at its root, and a `CLAUDE.md`/`AGENTS.md` that belong to that app. Khata Grid must not depend on or import anything from the parent.
- Local tooling (re-checked 2026-11-26 for Phase 0B): Node 24.12, npm 11.6, pnpm 10.33, git (identity configured), GitHub CLI installed but **not logged in**, **Docker 29.9.2 running** (it was not running during the first inspection). Not installed: `psql`, Supabase CLI. Khata_Grid is still not a git repository and no parent folder is one.
- The "VIBE CODING → PRODUCTION-READY SAAS BUILD STANDARD" was supplied by the owner after the first assessment and is adopted verbatim in [docs/DEVELOPMENT_STANDARD.md](docs/DEVELOPMENT_STANDARD.md) (D-019, resolves Q-000).

## 8. Owner approvals to date (2026-11-26)
- **D-008** (Q-004) posted vouchers cannot be edited in place; corrections = reversal voucher + replacement voucher; original and audit history preserved; drafts editable before posting.
- **D-017** (Q-001) one company = one accounting tenant; users can belong to multiple companies and switch between them; no CA-firm/parent-organisation layer in the MVP; architecture kept extensible for one later without building it.
- **D-018** no paid subscription/add-on without explicit owner approval.
- **D-019** build standard adopted.
- **D-001** (modular monolith), **D-006** (server-verified identity/tenant, owner's amendment), **D-007** (exact decimals — principle only; scales/rounding open), **D-013** (Node 24, pnpm, exact pins) — approved 2026-11-26 in the owner's execution file.
- Guidance recorded but **not yet decisions**: inventory valuation — evaluate moving weighted average (Q-002); GST — design the foundation, validate rules with a CA before implementation (Q-003); year-end — design workflow first, approve treatment before building (Q-005); rounding — documented policy + test cases before GST (Q-006).
