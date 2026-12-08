# Database Design — PostgreSQL

> Status: **PROPOSED design sketch (revised in Phase 0B planning); §4a records what Phase 1A actually implemented** — not final DDL. Decisions: [docs/decisions.md](docs/decisions.md) (D-002…D-010, D-015, D-016, D-017, D-020, D-024). Invariants: [context.md](context.md). Scales, rounding and valuation are **provisional** pending Q-002, Q-006; opening-balance representation pending **Q-017**. Phase 0B creates only `users`, `companies`, `roles`, `memberships` (D-023); every other table below arrives in its own phase. **Implemented in Q4 (2026-11-27):** the baseline migration in `prisma/migrations/` (roles, privileges, RLS, `app.money_amount`); deviations from this sketch are recorded in D-031/D-032 (e.g. `users.email` is `text` + lower-case CHECK, not `citext`).

## 1. Conventions
- Schema `app` for all tables/functions (not exposed by Supabase Data API — D-004). Auth identities live in Supabase's `auth` schema; we mirror the minimum into `app.users`.
- PKs: `uuid` (`gen_random_uuid()`); human-facing numbers (voucher no.) are separate columns.
- Tenant tables: `company_id uuid NOT NULL` + composite uniqueness `(company_id, id)` so children can use composite FKs (D-005).
- Money `numeric(18,2)`, quantity `numeric(18,3)`, rate `numeric(18,4)`, tax rate `numeric(7,4)` (provisional). Never `float`/`money`. **Update 2026-11-27 (D-027):** the amount scale of 2 and the range of `numeric(18,2)` are now approved for `Money`; quantity, rate and tax-rate scales remain provisional. PostgreSQL silently rounds excess decimals on insert and accepts `NaN`, so the database task must add a defence in depth (see `docs/money.md`).
- Business dates are `date` (no time zone); instants are `timestamptz` (UTC; shown as Asia/Kolkata). `created_at`, `created_by`, `updated_at`, `updated_by` on mutable tables.
- Enums as `text` + `CHECK` (easier to migrate than PG enums) or lookup tables.
- Soft-delete only for master data (`is_active`); accounting rows are never deleted once posted (INV-03).
- All migrations are forward-only SQL (D-015); Prisma schema mirrors tables for typing.

## 2. Roles & privileges
| Role | Purpose | Rights |
|---|---|---|
| `app_owner` | Owns objects; used only by CI migrations | DDL |
| `app_runtime` | Application connection | `SELECT/INSERT/UPDATE/DELETE` on allowed tables only; `NOBYPASSRLS`; `statement_timeout`; **no** UPDATE/DELETE on `audit_log`, **no** DDL |
| `app_backup` | Scheduled dumps (Phase 6; not created yet) | `SELECT` only; needs an RLS-exemption strategy. **Unverified vendor capability:** whether `BYPASSRLS` can be granted to a custom role on hosted Supabase was not confirmed (custom `LOGIN` roles are supported, pooled as `role.project_ref`). Fallback: dump as the owner role from a protected CI environment. Decide in Phase 6 after testing on a real project. |
| `anon`, `authenticated` (Supabase) | Data API roles | **No privileges** on schema `app` (CI-tested) |

## 3. Entity overview
```
users ─┐                      companies ──< financial_years
       └< memberships >── roles ──< role_permissions        │
                │                                          │
companies ──< account_groups (tree) ──< ledgers            │
companies ──< voucher_types                                 │
companies ──< vouchers ──< voucher_lines >── ledgers   (FY via voucher date)
              │  └ voucher_reversals (original_id UNIQUE → reversal_id)
              └ voucher_sequences (company, FY, type) → next number
vouchers (type sales | purchase) ──1:1── invoices ──< invoice_lines >── ledgers    (Phase 3a, §7a)
companies ──1:1── invoice_settings (the Round Off ledger)
companies ──< audit_log (append-only)
Phase 3: units, stock_items, godowns, stock_movements (+ valuation layers)
Phase 4: gst_registrations, tax_rates/hsn, gst lines on vouchers
```

## 4. Core tables (`users`/`companies`/`roles`/`memberships`: Phase 0B · rest: Phases 1A–2)
**users** `(id uuid PK = Supabase Auth user id (JWT sub), email citext unique, full_name, is_active, created_at)` — **no foreign key to `auth.users`** (Prisma never manages the `auth` schema; keeps the app schema portable and testable). Row created on first verified sign-in (or by the dev/test seed).

**companies** `(id, name, legal_name, gstin?, pan?, state_code, address…, base_currency 'INR', fy_start_month int default 4, books_begin_date date, is_active, created_at)`

**roles** `(id, company_id NULL for system templates, name, is_system)` · **role_permissions** `(role_id, permission text)` — permission strings come from the code catalogue.

**memberships** `(id, company_id, user_id, role_id, status 'invited|active|suspended', invited_by, UNIQUE(company_id,user_id))` — trigger: a company must always keep ≥1 active Owner (Phase 1A). Policies: a user may read **their own** rows (`user_id = app.current_user_id()`, used by `withUser()`); company-scoped reads use the standard template (D-024). Rows are created only by `app.create_company()` and the invitation flow (Phase 1A); in Phase 0B only the dev/test seed creates them. `app.is_member(company_id)` is the single access-resolution function (D-017).

**financial_years** `(id, company_id, label '2026-27', start_date, end_date, status 'open|locked|closed', CHECK(end_date>start_date), EXCLUDE USING gist (company_id WITH =, daterange(start_date,end_date,'[]') WITH &&))` — requires `btree_gist`. `locked` blocks posting. Phase 1A implements only `open|locked` (neutral to Q-005); the `closed` value and its year-end procedure are added in Phase 5 by migration.

**account_groups** `(id, company_id, parent_id, name, nature 'asset|liability|income|expense', affects_gross_profit bool, is_system, UNIQUE(company_id,name), FK (company_id,parent_id) → (company_id,id))` — seeded per company from a Tally-compatible default list **validated by a CA (Q-013)**; system groups cannot be deleted; no cycles (trigger).

**ledgers** `(id, company_id, group_id, name, code?, is_active, party details (GSTIN, state), bank details?, UNIQUE(company_id,name), FK (company_id,group_id))` — no stored running balance. **Opening balances are deliberately not specified here (Q-017):** the first draft had `opening_balance`/`opening_side` columns, which sit outside INV-01 (balanced postings). Recommended option for owner/CA approval: a system *Opening Balance* journal voucher per company/FY posted through the normal posting engine (Σ Dr = Σ Cr enforced; treatment of any difference to be confirmed by a CA — not assumed). Carry-forward to later FYs: Q-005.

**voucher_types** `(id, company_id, name, base_type 'payment|receipt|contra|journal|sales|purchase|credit_note|debit_note', numbering rules, is_system)`

**vouchers** `(id, company_id, voucher_type_id, fy_id, voucher_date date, number text NULL until posted, narration, status 'draft|posted', replaces_voucher_id NULL (set at creation of a replacement draft; FK (company_id, id); must reference a posted voucher that has a reversal — checked at post time; D-008), idempotency_key, posted_at, posted_by, created_*, UNIQUE(company_id, fy_id, voucher_type_id, number), UNIQUE(company_id, idempotency_key), CHECK((status='posted') = (number IS NOT NULL AND posted_at IS NOT NULL)))`

**voucher_lines** `(id, company_id, voucher_id, line_no, ledger_id, debit numeric(18,2) default 0, credit numeric(18,2) default 0, narration, CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0)), FK (company_id,voucher_id), FK (company_id,ledger_id), UNIQUE(voucher_id,line_no))`

**voucher_reversals** `(company_id, original_id UNIQUE, reversal_id UNIQUE, reason NOT NULL, reversed_by, reversed_at)` — the original voucher row is never modified; "reversed" status is derived.

**voucher_sequences** `(company_id, fy_id, voucher_type_id, last_number bigint, PRIMARY KEY(company_id,fy_id,voucher_type_id))` — incremented under row lock inside `post_voucher` (gapless unless Q-008 says otherwise; a rolled-back post rolls back the increment).

**audit_log** `(id bigint identity, company_id NULL, at timestamptz, actor_user_id, action, entity_type, entity_id, before jsonb, after jsonb, request_id, ip inet, user_agent)` — append-only (D-016).

### 4a. Phase 1A as implemented (2026-11-29) — deviations from the sketch above are deliberate and recorded
- **Permissions:** no `role_permissions` table. `roles.permissions text[]` (CHECK `roles_permissions_valid` against `app.permission_catalogue()`; the code catalogue `src/lib/permissions.ts` is test-pinned to it) so a role change is one audited UPDATE and nothing needs DELETE (D-040). System role templates (`company_id IS NULL`, `is_system`) are written by the migration (SD-03 resolved: in-migration `NO FORCE`/`FORCE` bracket).
- **`audit_log`** `(id bigint identity, occurred_at, company_id NULL — no FK on purpose, actor_user_id, db_role = session_user, source 'trigger'|'app', action, entity_type, entity_id, before, after, details)`; no `ip`/`user_agent` (privacy, D-038); append-only for every role (trigger incl. TRUNCATE); capture triggers on companies, memberships, roles, financial_years, invitations (excluding `token_hash`) and users (excluding e-mail and name); application events via `app.record_audit_event()` (D-041).
- **`financial_years`** exactly as sketched for `open|locked` plus `status_reason/changed_at/changed_by`, `created_by`, `UNIQUE(company_id,label)`, a 732-day / 1900–2100 sanity CHECK (not statutory, CA-03), and the GiST overlap exclusion (needs `btree_gist`, created by the bootstrap). Dates and label are immutable (column-level UPDATE grant covers only the status columns).
- **`invitations`** `(id, company_id, email, role_id, token_hash bytea UNIQUE = SHA-256, status 'pending'|'accepted'|'revoked', expires_at (database clock, cap 30 days), invited_by, created_at, accepted_*/revoked_*)`; one pending per (company, e-mail); the application role cannot SELECT `token_hash` (column-level grant) (D-039).
- **Write functions (all `SECURITY DEFINER`, owner `app_definer`, empty `search_path`; `app_runtime` has no DML on these tables):** `create_company`, `update_company_profile`, `change_member_role`, `set_member_status`, `create_custom_role`, `update_custom_role`, `create_financial_year`, `set_financial_year_status`, `create_invitation`, `revoke_invitation`, `accept_invitation(hash, auth_email)`, `record_audit_event`; read helper `has_permission`; trigger function `audit_capture`; plus `is_member` (Phase 0B). Internal helpers (`assert_actor`, `caller_covers`, `is_owner_role`) are `SECURITY INVOKER` and callable only by `app_definer`. Rules in the database: permission re-check, no escalation (a caller can only grant what they hold), no self-change, last-owner trigger under a per-company advisory lock, per-user company cap 10, 50 custom roles per company, 100 pending invitations per company (provisional constants, CA register).

## 5. Database-enforced rules (the part Prisma can't model)
| Rule | Mechanism |
|---|---|
| INV-01 Balanced posted voucher | `app.post_voucher()` check + `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` on `voucher_lines`/`vouchers` verifying `SUM(debit)=SUM(credit)` for posted vouchers touched in the txn |
| INV-03 Immutability | `BEFORE UPDATE OR DELETE` triggers on `vouchers` and `voucher_lines` raising when `OLD.status='posted'` (and rejecting inserts of lines into posted vouchers); `TRUNCATE` revoked |
| INV-04 Reversal integrity | Reversal must reference a posted, unreversed original; reversal lines are exact mirror (checked in `app.reverse_voucher()`); reversal-of-reversal rejected |
| INV-05 Audit append-only | `REVOKE UPDATE, DELETE, TRUNCATE`; `BEFORE UPDATE OR DELETE` trigger raises |
| INV-06 Tenancy | `ENABLE` + `FORCE` RLS, policies per §6, composite FKs, runtime role `NOBYPASSRLS` |
| INV-08 FY rules | Exclusion constraint on overlap; post trigger/function: voucher_date within `[start,end]` of an `open` FY and `fy_id` matches the date |
| Master-data safety | Cannot delete/deactivate a ledger or group with posted activity (deactivate only); system groups protected; group cycles blocked |
| Last-owner rule | Trigger on `memberships` |
| Audit capture | Row-change triggers on accounting + security tables write `audit_log` (D-016) |

## 6. RLS policy template
```sql
-- helper functions (SECURITY INVOKER; read transaction-local settings set by withUser()/withTenant())
CREATE FUNCTION app.current_company_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.company_id', true), '')::uuid $$;
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
-- is_member(): EXISTS active membership for app.current_user_id(); reads `memberships`, which has its OWN
-- user-scoped policy (user_id = app.current_user_id()) so this check cannot recurse into the company policy.
-- User-scoped (withUser) policies, D-024:
--   memberships: USING (user_id = app.current_user_id())
--   companies:   USING (EXISTS (SELECT 1 FROM app.memberships m WHERE m.company_id = companies.id
--                               AND m.user_id = app.current_user_id() AND m.status = 'active'))

ALTER TABLE app.ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.ledgers FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.ledgers
  USING      (company_id = app.current_company_id() AND app.is_member(company_id))
  WITH CHECK (company_id = app.current_company_id() AND app.is_member(company_id));
```
*Illustrative only; final SQL for `users`/`companies`/`memberships` is written and reviewed in Phase 0B (tests first), the rest in Phase 1A.* Fine-grained permissions (who may post) are enforced in the service layer; RLS provides tenant-isolation *guardrails* against application mistakes — **not** a boundary against SQL injection or a compromised application, because any SQL run as `app_runtime` can set `app.user_id`/`app.company_id` ([security-design-review.md](docs/security-design-review.md) §2). Privilege matrix, `SECURITY DEFINER` rules and migration-table handling: same document §4–§8 (proposed). Optional later: read-only policy variants for Viewer/Auditor.

## 7. Reporting queries (D-010)
- View `app.posted_lines` = `voucher_lines ⨝ vouchers WHERE status='posted'` (security-invoker, so RLS applies).
- **Ledger statement:** opening (ledger opening balance + posted movement before `from`) + chronological lines + closing.
- **Trial Balance:** per ledger Σdebit, Σcredit, closing Dr/Cr over `[fy_start, as_of]`, grouped by group tree; totals must match (reconciliation test).
- **Daybook:** posted vouchers by date/type with totals; reversal pairs shown linked.
- **P&L / Balance Sheet:** aggregate by group `nature`; **closing stock** and year-to-date profit transfer require inventory valuation and the year-end policy → finalised only after Q-002/Q-005. Until then Phase 2 ships P&L/BS *without* stock and clearly labelled.
- Indexes (company-first): `voucher_lines(company_id, ledger_id, voucher_id)`, `vouchers(company_id, fy_id, voucher_date, id) WHERE status='posted'`, `vouchers(company_id, voucher_type_id, fy_id)`.

## 7a. Sales invoices and purchase bills (Phase 3a, D-058; implemented in migration `20261201020000_invoices`)
An invoice is a **voucher of type `sales` or `purchase`**: numbering (the per-company, per-year, per-type counters, never reassigned: INV/CA-07), posting, reversal, replacement, audit and immutability are the voucher engine, unchanged. The voucher type checks on `vouchers`, `voucher_sequences` and `voucher_number_formats` and `set_voucher_number_format` now list six types; `save_voucher_draft` is **not** touched and keeps refusing the two new types (`kg_invalid_voucher_type`), so the generic grid can never create or alter an invoice.
- **`invoices`** `(voucher_id PK, company_id, kind sales|purchase, party_ledger_id, due_date?, party_reference? ≤60, notes? ≤500, subtotal, round_off, total)`; money in `app.money_amount`; FKs `(company_id, voucher_id)`→vouchers and `(company_id, party_ledger_id)`→ledgers; UNIQUE `(company_id, voucher_id)`; indexes `(company_id, kind, voucher_id)` and `(company_id, party_ledger_id)`. CHECK `invoices_amounts_valid` proves CA-12 at table level: `subtotal > 0`, `total > 0`, `total = floor(subtotal + 0.5)`, `round_off = total - subtotal`, `round_off` in −0.49..+0.50.
- **`invoice_lines`** `(voucher_id, line_no 1..100, company_id, description 1..200, quantity numeric(15,3) > 0, rate >= 0, amount > 0, ledger_id)`, PK `(voucher_id, line_no)`; CHECK `amount = quantity * rate` **exactly** (a product with more than two decimals cannot be stored: it is refused, never rounded, D-027).
- **`invoice_settings`** `(company_id PK, round_off_ledger_id)`: the company's Round Off ledger, chosen with `set_round_off_ledger` (permission `company.update`).
- **Guards (triggers, bind direct SQL and a superuser with triggers on):** `invoices_guard` (header writable only while its voucher is a draft; `kind` equals the voucher type; due date not before the voucher date; voucher, company and kind never change), `invoice_lines_guard` (lines added or removed only while the voucher is a draft; never updated), no DELETE and no TRUNCATE on any of the three tables, `audit_capture` on all three (for rows with a `voucher_id` and no `id`, the audit `entity_id` is the voucher id).
- **RLS and grants:** ENABLE + FORCE; `app_runtime` has SELECT only (policy: current company and `vouchers.view`); `app_definer` has the INSERT/UPDATE(columns)/DELETE (lines only) its two functions need.
- **Functions (SECURITY DEFINER, owner `app_definer`, empty `search_path`):** `save_invoice_draft(p_id, p_kind, p_party, p_date, p_due, p_reference, p_notes, p_lines jsonb, p_key) -> uuid` (needs `vouchers.create`; validates every field; computes every amount in exact `numeric`; refuses `kg_line_amount_inexact`, `kg_line_amount_zero`, `kg_invoice_total_zero`, `kg_round_off_ledger_required`; writes the invoice rows and the balanced voucher lines of AC-4: sales Dr party / Cr each line ledger / ±Round Off, purchase the mirror) and `set_round_off_ledger(p_ledger)`. `create_replacement_draft` was re-created with one addition: it also copies the header and lines when the original is an invoice. `audit_capture` was re-created with one change (the `voucher_id` fallback for `entity_id`).
- **Not built (no rule in the owner-confirmed register):** GST or any tax, discounts or percentages, stock, credit/debit notes, payment allocation per invoice (the ageing report matches payments to the oldest invoices first and says so), statutory identifiers. A reversal of an invoice is an ordinary posted voucher of the same type without an invoice header.

## 7b. Company policies and the year-end closing journal (Phase 6c, D-061; migration `20261202000000_company_policies`)
Where a question to the Chartered Accountant is a choice between two workable answers, the product holds both and a company Owner or Admin picks one (`company.update`). The second option is not CA-verified. Feature spec: `docs/features/6c-company-policies.md`; the list for the CA: `docs/ca-second-options.md`.
- **`company_policies`** `(company_id PK, year_end_treatment, tax_rounding, stock_valuation, negative_stock, gst_scope, retention_years, updated_at, updated_by)`, one row per company: a row is created by `create_company` and every earlier company was back-filled by the migration. Defaults: `balance_forward`, `invoice_total_only`, `weighted_average`, `not_allowed`, `tax_invoice_only`, `7`. One CHECK per column lists the allowed values (`company_policies_*_valid`); `retention_years` is CHECKed 7..100 (7 is the CA's minimum, 100 only a typo guard). Only `year_end_treatment` is read by anything today; the other four are recorded and audited; the retention number is a recorded value and **nothing is ever deleted automatically**.
- **Guards, RLS, grants:** BEFORE DELETE and BEFORE TRUNCATE triggers reject; `audit_capture` AFTER INSERT/UPDATE/DELETE (the table has no `id` or `voucher_id`, so its audit `entity_id` is NULL and the company is on the row). ENABLE + FORCE RLS; `app_runtime` has SELECT only (policy `company_policies_select_company`: current company and `is_member`); `app_definer` has SELECT, INSERT and UPDATE on the policy and setting columns only (`company_policies_definer_*`). Four policies in all, so the `pg_policies` count in the schema is 73.
- **`set_company_policy(p_company, p_key, p_value) -> void`** (SECURITY DEFINER, owner `app_definer`, empty `search_path`, `assert_actor('company.update')`): validates the key and the value for that key (`kg_invalid_policy`; `kg_invalid_retention` for anything but 7..100 digits), takes `FOR UPDATE` on the policy row, writes nothing when the value is unchanged (so no audit row). **Guard:** changing `year_end_treatment` is refused with `kg_policy_locked` once any financial year of the company is `locked` or any year-end closing voucher exists (even a reversed one), so two treatments are never mixed in one company's books.
- **`vouchers.is_year_end_closing boolean NOT NULL DEFAULT false`:** an immutable marker. CHECK `vouchers_closing_is_journal` (only a journal can carry it); `vouchers_guard` (re-created) refuses any change of it and any direct write of it by the app role; it is set only by `close_year_to_reserves` and by the re-open reversal of a closing voucher (so a reversal of a closing voucher carries the flag as well). No UPDATE grant covers the column.
- **`close_year_to_reserves(p_company, p_fy, p_reserves_ledger, p_key) -> uuid`** (needs `fy.manage` and `vouchers.post`; the idempotency `p_key` is the voucher engine's `[A-Za-z0-9_-]{8,64}`; the same key returns the first voucher): refuses unless the treatment is `close_to_reserves` (`kg_closing_not_enabled`), the year is open (`kg_fy_locked`), no draft is dated in the year (`kg_drafts_in_year`), the next year exists (`kg_next_year_missing`), the ledger is an active ledger of a liability-class group (`kg_ledger_inactive`, `kg_invalid_reserves_ledger`, another company's id is `kg_not_found`), there is something to close (`kg_nothing_to_close`) and at most 199 income and expense ledgers hold a net (`kg_too_many_closing_lines`). It sums in exact `numeric`, per ledger, the net POSTED amount inside the year (never a draft, a discarded voucher or a closing voucher), posts ONE journal dated the last day of the year with one line per ledger that brings it to zero and one balancing line to the reserves ledger, consumes a journal number like any journal (numbering stays gapless) and locks the year in the same transaction. Takes the year row lock and `FOR SHARE` on the policy row, so a double click, two sessions and a change of treatment take turns.
- **Changed functions (re-created, ACL and comments kept):** `set_financial_year_status` (the plain lock is refused `kg_closing_required` in the `close_to_reserves` treatment; **re-opening** a locked year in that treatment also reverses its live closing voucher in the same transaction, needs only `fy.unlock`, the same 30-character reason); `reverse_voucher` (a thin wrapper over the new internal `reverse_voucher_core(..., p_allow_closing)`, which nobody but other definer functions can call; a closing voucher is reversed only on the re-open path: `kg_closing_voucher_protected`); `create_replacement_draft` (refuses a closing voucher); `create_company` (also creates the policy row). **Invariant (tested):** a locked year has a live (un-reversed) closing voucher if and only if the company's treatment is `close_to_reserves`.
- **Reports:** the closing journal is an ordinary balanced journal, so the Trial Balance and the Balance Sheet read it unchanged; the Profit and Loss adds `AND NOT v.is_year_end_closing` (the original and its reversal both carry the flag), so the profit of the closed year is the same in both treatments; the Day Book, voucher views and ledger statements show a "Year-end closing" badge. `balance_forward` results are identical to before.

## 8. Inventory (Phase 3 — outline only, blocked by Q-002)
`units`, `stock_groups`, `stock_items`, `godowns`, `stock_movements(company_id, voucher_id, line_id, item_id, godown_id, qty_in, qty_out, rate, value, movement_date)` created **in the same transaction** as the posted voucher (INV-11). Valuation method (weighted average vs FIFO layers) and negative-stock policy to be decided; COGS and closing-stock accounting entries derived from movements by the posting engine. Stock movements are immutable once posted, same as vouchers.

## 9. GST (Phase 4 — outline only, blocked by Q-003)
Company GST registration(s), party GSTIN/state, HSN/SAC and tax-rate masters (effective-dated), place-of-supply determination, CGST/SGST/IGST/cess ledgers and per-line tax breakdown stored on posted vouchers. **No GST rule is implemented without CA-supplied, test-backed specifications.**

## 10. Migrations, seeding, data lifecycle
- Prisma Migrate is the **only** schema-migration tool for schema `app` (D-020). Its bookkeeping table `_prisma_migrations` must not be reachable through the Supabase Data API: revoke privileges from `anon`/`authenticated` on it (tested). Migration, rollback and forward-fix procedures are written in `docs/runbooks/migrations.md` in Phase 0B Step C; rollback policy is *forward-fix* (no down-migrations on data that may include posted records).
- Prisma Migrate generates the baseline; hand-written SQL (triggers, RLS, grants, functions) is appended inside the same migration files; CI applies all migrations to an empty DB and asserts no drift.
- Seeds: system roles/permissions, default groups, voucher types — idempotent, versioned; per-company seeding runs inside the company-creation transaction.
- Backups & restore: see [architecture.md §12](architecture.md). Retention/erasure rules pending Q-007; posted accounting data is never hard-deleted by routine operations.
