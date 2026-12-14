# Feature Spec — Identity completion, company setup, financial years, audit, invitations (Phase 1A)

**Status:** Draft, written 2026-11-29 under the owner's instruction of the same date and delegated authority D-026. Decisions: D-038 (interim retention), D-039 (invitations), D-040 (authorisation), D-041 (audit), D-042 (financial years). The Definition of Done in §15 is ticked **with evidence** at the end of the phase.
**Related:** invariants INV-05, INV-06, INV-08 (structure only), INV-10 · decisions D-006, D-011, D-016, D-017, D-018, D-024 · questions Q-005 (neutral), Q-007 (interim), Q-008/Q-013/Q-017 (not in this phase) · security SD-02, SD-03, SD-05, SD-10, SD-11, SD-13.

## 1. Objective, users, problem
A signed-in person can **create a company**, **manage who may do what in it**, **invite colleagues**, **define its financial years**, and an authorised person can **see an append-only history of who changed what**. This is the identity and governance base on which Phase 1B (chart of accounts) and 1C (vouchers) depend. Users: owner/admin (sets up and governs), accountant and viewer (consume), auditor (reads history).

## 2. Scope / out of scope
**In:** company creation and profile edit; membership management (change role, suspend, reactivate); permission catalogue, system roles, custom roles; financial years (create, lock, unlock); audit log (triggers + application events) and viewer; invitations with delivery disabled; adversarial isolation tests; SD-02/SD-13 review; documentation and release-readiness review.
**Out (and why):** account groups, ledgers, opening balances, voucher numbering (Phases 1B/1C; need CA input Q-013/Q-017/Q-008); TOTP MFA for Owner/Admin (needs the Auth MFA enrolment flow — **not built, listed as a gap**); creation of Auth accounts for invitees and public sign-up (needs e-mail verification delivery — owner/cost decision, D-018); any real e-mail provider; `closed` financial-year state and year-end (Phase 5); GST/tax; deletion of anything.

## 3. Acceptance criteria
- **AC-1** Any signed-in, provisioned user can create a company and becomes its only Owner in the same transaction; a missing identity creates nothing; more than 10 owned companies is refused.
- **AC-2** Every write goes through a reviewed definer function; `app_runtime` holds no DML on any authorisation, FY, invitation or audit table (catalog test).
- **AC-3** A permission is required for each action **in the database** (not only in the service layer); a user without it is refused with the same token whatever the reason.
- **AC-4** No privilege escalation: roles/invitations/edits above the caller's own permission set are refused; self-modification refused; the last active Owner cannot be removed even by concurrent requests.
- **AC-5** Financial years of one company never overlap (database constraint); dates validated; lock/unlock audited with reason; unlock needs `fy.unlock`.
- **AC-6** `audit_log` is append-only for **every** role including the owner and a superuser session; every audited table's insert/update/delete produces exactly one row with actor, company and (redacted) images; invitation token hashes and user e-mails never appear.
- **AC-7** Invitation tokens are random, stored hashed, single-use, expiring (cap 30 days), bound to company + role + e-mail; wrong user, expired, revoked and reused tokens are refused identically; delivery is disabled by default and production refuses any other value; tokens never reach logs.
- **AC-8** An auto-generated isolation matrix proves, for **every** tenant table, that a member of company X sees only X, a non-member and a no-context session see nothing, and writes are refused.
- **AC-9** SD-02 threat model and SD-13 findings documented with tests that pin the current behaviour; neither is declared resolved.
- **AC-10** E2E: create company; invite and accept; change role; permission-denied views; FY create/lock/unlock; audit viewer; cross-tenant 404 for every new route.

## 4. User journeys
Primary: sign in -> *Create company* -> overview -> *Financial years* (suggested April-March, confirm) -> *Members* -> invite by e-mail -> copy the one-time link -> invitee signs in -> opens link -> accepts -> appears as an active member. Alternate: revoke/re-issue an invitation; change a member's role; suspend/reactivate; custom role. Error/recovery: expired/used/wrong-account link (one generic message); permission denied (generic "you do not have access"); overlapping financial year (named conflict); last-owner refusal.

## 5. UI states
Every page has loading (route-level `loading.tsx` where data-bound), empty ("No financial years yet" + action), validation errors next to fields (`aria-describedby`, `role="alert"`), a generic permission-denied view, a generic failure view (no error text), keyboard-operable forms with labels, 360 px layout, no colour-only meaning.

## 6. Data model (new; all in schema `app`, FORCE RLS, no DML for `app_runtime`)
`permissions(code PK, description, sensitive)` · `roles.permissions text[]` (trigger-validated) · `audit_log(id identity, occurred_at, company_id, actor_user_id, db_role, source, action, entity_type, entity_id, before, after, details)` · `financial_years(id, company_id, label, start_date, end_date, status, status_reason, status_changed_at/by, created_at/by; UNIQUE(company_id,id), UNIQUE(company_id,label), EXCLUDE gist overlap, CHECKs)` · `invitations(id, company_id, email, role_id, token_hash bytea unique, status, expires_at, invited_by, created_at, accepted_at/by, revoked_at/by; one pending per (company,email))`. Composite FKs `(company_id, role_id)` are **not** possible for system roles (company NULL) — role scope is enforced by the existing trigger style. Money columns: none yet (domain `app.money_amount` reserved for 1B).

## 7. Function contracts (all `SECURITY DEFINER`, owner `app_definer`, `search_path=''`, EXECUTE only `app_runtime`)
`app.has_permission(text) -> bool` (read-only, used by policies) · `app.create_company(name, legal_name, fy_start_month, books_begin_date) -> uuid` · `app.update_company_profile(name, legal_name)` · `app.change_member_role(user_id, role_id)` · `app.set_member_status(user_id, 'active'|'suspended')` · `app.create_custom_role(name, permissions[]) -> uuid` · `app.update_custom_role(role_id, name, permissions[])` · `app.create_financial_year(label, start, end) -> uuid` · `app.set_financial_year_status(id, status, reason)` · `app.create_invitation(email, role_id, token_hash, expires_at) -> uuid` · `app.revoke_invitation(id)` · `app.accept_invitation(token_hash) -> uuid` (company id) · `app.record_audit_event(action, entity_type, entity_id, details)` · trigger functions `app.audit_capture()`. Errors are `kg_*` tokens (`kg_not_authenticated`, `kg_forbidden`, `kg_invalid_argument`, `kg_limit_reached`, `kg_conflict`, `kg_not_found`, `kg_last_owner`, `kg_self_change`, `kg_fy_overlap`, `kg_invitation_invalid`, ...) mapped to user messages by the application; database text is never shown to users.

## 8. Business rules (authorisation only — no accounting rules)
Permission catalogue (**provisional**, extended per phase): `company.view`, `company.update`, `members.view`, `members.invite`, `members.manage`, `roles.view`, `roles.manage`, `fy.view`, `fy.manage`, `fy.unlock`, `audit.view`.

| Role (system, provisional) | permissions |
|---|---|
| Owner | all |
| Admin | all except `fy.unlock` |
| Accountant | `company.view`, `members.view`, `roles.view`, `fy.view` |
| Data Entry | `company.view`, `fy.view` |
| Viewer | `company.view`, `members.view`, `fy.view` |
| Auditor | `company.view`, `members.view`, `roles.view`, `fy.view`, `audit.view` |

Accountant/Data Entry gain posting permissions in Phase 1C. Owner-only `fy.unlock` also means **only a holder of every permission can grant the Owner role** (the non-escalation rule): by default that is an Owner, but a **custom role that holds all 11 permissions is power-equivalent to Owner** (it can assign Owner and demote any Owner but the last) — a design property noted by the independent review, not a bug; the last-owner rule counts only the system Owner role. These defaults are product choices for the owner to review.

## 9. Security & privacy review
Threats: cross-tenant read/write (RLS + permission checks + matrix test); privilege escalation (subset rule, self-change refusal, last-owner trigger); token theft (hash only, bound to e-mail, fragment link, single-use, expiry); enumeration (generic refusal tokens, same 404); injection (parameterised tagged SQL only; function arguments typed); audit tampering (append-only trigger, no DML grants); compromised app (SD-02: it can act as any user for permitted actions but cannot touch audit rows, cannot write tables directly, cannot read `auth`); extension abuse (SD-13). Data classification: e-mail and full name are personal data — excluded from audit images, shown only to `members.view`; no IP/user-agent stored. Logging: invitation links, tokens and e-mails are redacted. Caching: pages are rendered per request (no tenant data cached).

## 10. Performance
Tenant volumes are small in this phase. Indexes lead with `company_id`; the audit viewer is capped (latest 200, keyset by id). No load test (Q-011 open).

## 11. Test plan
Unit: permission catalogue vs code, FY suggestion, invitation token/hashing, delivery abstraction, error mapping, env. DB (real Postgres): per-function permission matrix, escalation/self/last-owner (incl. concurrency), FY overlap/lock, audit capture + append-only (all roles) + redaction, invitation lifecycle and every refusal path, isolation matrix over all tenant tables, SD-02 adversarial set, SD-13 attack-path set, catalog pins (grants, policies, definer allowlist, catalog identical after rebuild). E2E (real browser, real Auth): journeys in AC-10.

## 12. Observability
Structured, redacted logs for failures; audit events for sensitive actions; no monitoring stack (Phase 6).

## 13. Rollout & rollback
Four forward-only migrations (audit+permissions, company/membership functions, financial years, invitations); `btree_gist` created by the bootstrap. Rollback = forward-fix (D-015). Docs updated: db.md, architecture.md, README, runbooks (migrations, invitation e-mail, retention/backup), decisions, prompts.md log.

## 14. Known gaps and limitations
Recorded in the completion record in `prompts.md` and in `docs/phase-1a-release-readiness.md`.

## 15. Definition of Done (verbatim from docs/DEVELOPMENT_STANDARD.md §5)
Ticked with evidence in `docs/phase-1a-release-readiness.md` at the end of the phase.

- [ ] Business requirements and acceptance criteria are documented.
- [ ] Architecture and data model are approved.
- [ ] Server-side validation and business rules are implemented.
- [ ] Authentication, authorization and tenant isolation are enforced.
- [ ] Database constraints and migrations are in place.
- [ ] Loading, empty, success and error states are handled.
- [ ] Unit and integration tests are written and executed.
- [ ] Critical end-to-end journeys are tested.
- [ ] Security and privacy implications are reviewed.
- [ ] Responsive behaviour and accessibility are checked.
- [ ] Logging and monitoring are appropriate.
- [ ] Documentation is updated.
- [ ] Linting, type checking and relevant test suites pass.
- [ ] Known gaps and limitations are recorded.
