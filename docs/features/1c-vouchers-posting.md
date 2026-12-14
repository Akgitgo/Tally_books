# Feature Spec - Vouchers and the double-entry posting engine (Phase 1C)

**Status:** Implemented locally 2026-11-30 under delegated execution (D-026, D-053). Numbering, role defaults and voucher-type rules are PROVISIONAL (CA-07, CA-09, CA-14); no computed amounts (Q-006b); no opening balances (Q-017).
**Related:** invariants INV-01, INV-02, INV-03, INV-04, INV-06, INV-08 · decisions D-008, D-027, D-051, D-052, D-053 · questions Q-006b, Q-008, Q-017

## 1. Objective, users, problem
Every money movement is recorded as a typed, balanced **voucher**. Data Entry prepares drafts; Accountant, Admin and Owner post them; posted vouchers are never edited, only reversed and (optionally) replaced. Auditors and viewers read.

## 2. Scope / out of scope
**In:** four voucher types (payment, receipt, contra, journal) with manual amounts; draft create/edit/discard; posting with a gapless number per company, year and type; reversal and replacement; numbering format per type; list and detail screens; keyboard-friendly entry grid; audit.
**Out:** sales/purchase documents and anything computed (rounding Q-006b, tax Phase 4); rules tying a voucher type to ledger kinds (CA-14); opening balances (Q-017); approval workflows beyond maker/checker by permission; attachments; bulk import.

## 3. Acceptance criteria
- **AC-1 (INV-01)** A voucher posts only with at least two lines and total debits exactly equal total credits (greater than zero); exact decimal arithmetic. Tests: "refuses an unbalanced voucher", deferred-commit backstop.
- **AC-2 (INV-03)** A posted or discarded voucher and its lines can never be updated or deleted, nothing is truncated, and the application role has no direct write on any voucher table. Tests: immutability section.
- **AC-3 (INV-08)** Posting needs a date inside an open financial year; a locked or missing year is refused and no number is burned. Tests: posting section.
- **AC-4 (numbering, provisional)** Numbers are assigned at posting, gapless per company, year and type, concurrency-safe; the format (prefix, digits) is configurable and affects future numbers only; number 10 is "10" not "1". Tests: numbering, concurrent postings.
- **AC-5 (INV-04)** Reversal posts a mirror-image voucher linked to the original, original untouched, not reversible twice, a reversal is not reversible, a retired ledger does not block it; a replacement draft exists only after the reversal, one per original. Tests: reversal and replacement section.
- **AC-6 (money)** Amounts are decimal strings with at most two decimals, validated in the database; stored with two decimals; no float anywhere. Tests: amount matrix.
- **AC-7 (INV-06 and permissions)** Isolation between companies; Data Entry drafts but cannot post or reverse; Viewer/Auditor read only; outsiders and suspended members see nothing. Tests: permission matrix, isolation matrix, voucher permission test.
- **AC-8** Every voucher, line, reversal and number-format change is audited. Test: audit section.
- **AC-9** Screens: list with filters, entry grid with live exact totals and a balanced indicator that is not colour alone, detail with reverse/replace, numbering panel; accessible and usable at 360 px. Evidence: E2E `phase1c.spec.ts`, screenshot tours.

## 4. User journeys
Create a draft (type, date, narration, lines) -> save -> post (number appears) -> later reverse with a reason -> create the replacement draft pre-filled -> correct -> post. Discard an unwanted draft.

## 5. UI states
Empty list, drafts only, populated; entry form validation and kg errors as alerts; unbalanced indicator; posting confirmation with the number; read-only detail for posted vouchers; 404 for non-members.

## 6. Data model
`vouchers`, `voucher_lines` (money domain), `voucher_reversals` (append-only), `voucher_sequences`, `voucher_number_formats`; composite company keys; partial unique indexes for number, idempotency key and one live replacement; CHECKs for the posted shape. Migration `20261130020000_vouchers_and_posting`; Prisma mirror in `schema.prisma` (money columns modelled as `Decimal` only to match the catalogue; never read or written through Prisma models).

## 7. API / actions contract
SECURITY DEFINER `save_voucher_draft`, `discard_voucher_draft`, `post_voucher`, `reverse_voucher`, `create_replacement_draft`, `set_voucher_number_format`; internal `post_voucher_core`; read-only deferred trigger function. Module `src/modules/vouchers`, Server Actions bound to the route company id (TIR-002/003/004), idempotency key per form instance.

## 8. Business rules and calculations
Sum of what the user typed only. **Provisional:** numbering scheme (CA-07), role defaults incl. maker/checker (CA-09), no type/ledger-kind rule (CA-14), 200-line cap. Reversal posts on the date chosen by the user inside an open year.

## 9. Security and privacy review
Definer functions with empty search_path, permission re-checked, company from the verified context, `FOR UPDATE` row locks, share lock on the financial year; deferred balance trigger is SECURITY DEFINER read-only because a deferred trigger can fire when the session role cannot see the lines. No personal data in vouchers (narration is user text: guarded in CSV exports). SD-02 limits unchanged.

## 10. Performance and scalability
Indexes on `(company_id, status, voucher_date, id)`, `(company_id, ledger_id, voucher_id)`. Posting takes two short row locks. Not load-tested.

## 11. Test plan
Database: `tests/db/vouchers.test.ts` (37 tests incl. a real two-connection concurrency test), gate tests extended (RLS catalogue, isolation matrix, permission matrix with seven new write functions, definer allowlist/grants). Unit: `src/modules/vouchers`. Browser: `tests/e2e/phase1c.spec.ts`.

## 12. Observability
Audit rows; no new operational logging.

## 13. Rollout and rollback
Forward-only migration (second one also serialises financial-year creation). No data migration.

## 14. Known gaps and limitations
Provisional numbering and role defaults; types not tied to ledger kinds; no computed documents; no opening balances; drafts of other users are visible to all with `vouchers.view`; no pagination beyond a 200-row list; no attachment or approval flow.

## 15. Definition of Done (docs/DEVELOPMENT_STANDARD.md section 5)
Ticked with evidence in `docs/phase-1b-1c-status.md` after the final `pnpm verify`.

## 16. Evidence
See `docs/phase-1b-1c-status.md`.
