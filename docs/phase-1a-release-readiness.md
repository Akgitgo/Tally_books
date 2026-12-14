# Phase 1A — release-readiness review (2026-11-29)

> Written under the owner's instruction of 2026-11-29 and the standard (docs/DEVELOPMENT_STANDARD.md §5 and §6). Every number below was produced by a command run in this session; anything not run is listed as **not verified**. Nothing has been pushed or deployed and no hosted resource was touched.

## 1. Verdict
**Phase 1A is PARTIALLY complete.** The database, application and test foundation for company creation, membership, roles and permissions, financial years, audit infrastructure and invitations (delivery disabled) is implemented, tested and reviewed. It is **not production-ready**, and two items of the original 1A scope are **not built** (MFA for Owner/Admin; creation of Auth accounts for invitees). The open security decisions SD-02 and SD-13 are **not accepted and not resolved**.

## 1a. Update 2026-11-30 (owner's second instruction) — what changed since the verdict above
- **MFA for Owner and Admin is now built and tested** (D-048): TOTP enrolment/verification through the Auth service, an application gate, and database enforcement in the strong identity mode. Evidence: 11 tests against the **real** Auth service (including the full chain: a real `aal1` token gets no permission from the database, a real `aal2` token gets it), 38 identity tests, and the browser suite with MFA enforced (demo Owners enrolled through the real Auth service; new Owners enrol through the UI). **Limits:** no recovery codes; the Auth service accepts the same code twice in one 30-second window; hosted Auth MFA settings unverified. It is **not** a production-ready claim: backups, CI, CA and the other release items are still open.
- **SD-02 stronger mechanism implemented** (D-047): the database verifies the user's own HS256 token itself; enabled on the local/CI stack; **not** enabled or tested on the hosted project, and only applicable if that project still uses the legacy HS256 secret. SD-02 is **still open, not accepted** (`docs/sd-02-database-side-verification.md`).
- **Registration policy: invite-only** (D-046; public sign-up off; no e-mail delivery). **Vercel configuration prepared, nothing deployed** (D-049). **Hosted read-only inspection plan written, not run** (`docs/runbooks/hosted-readonly-inspection.md`).
- **Local quality gate after these changes (`pnpm verify`, exit 0):** hygiene, format, lint, typecheck, **815 unit tests (+4 expected-fail)**, **498 database/Auth tests**, production build, bundle scan, **26 browser E2E tests**.
- **Still blocked on you:** the GitHub push (the permission check blocked `git push`; the repository is private and the remote is configured), so CI has still never run.

## 2. What is implemented (and where the evidence is)
| Roadmap item | Implemented | Evidence |
|---|---|---|
| Company creation + membership | `app.create_company()` (company + Owner membership, one transaction, cap 10), profile edit, `/companies/new`, overview | `tests/db/identity-functions.test.ts`, `phase1a-modules.test.ts`, E2E "a new user creates a company" |
| Roles and permissions | 11-permission catalogue (provisional), 6 system roles, custom roles (create/edit), no-escalation / no-self-change / last-owner rules, permissions re-checked inside the database | `permission-matrix.test.ts` (every role × every write × every protected read), `identity-functions.test.ts` incl. a concurrent last-owner race, E2E permission journeys |
| Financial years | `open`/`locked` only (neutral to Q-005); overlap impossible (GiST), dates immutable, lock/unlock with reason and `fy.unlock`; April–March suggestion | `financial-years.test.ts` (incl. concurrent overlap), `suggest.test.ts`, E2E |
| Audit infrastructure | append-only `audit_log` (all roles), capture triggers on 6 tables with redaction, application events, viewer stub | `audit.test.ts`, E2E (viewer, no e-mail on page), module tests |
| Invitations, delivery disabled | hashed single-use expiring tokens bound to company + role + e-mail; fragment link; provider abstraction (`disabled`/`capture`); production refuses anything else | `tests/db/invitations.test.ts` (22), `src/modules/invitations/invitations.test.ts` (unit), E2E full journey (wrong account, signed-out accept, reuse) |
| Interim retention (Q-007) | D-038, runbook, `LOG_RETENTION_DAYS` | `docs/runbooks/retention-and-backup.md` |
| SD-02 review | threat model, 12 adversarial tests, auto-generated isolation matrix (27) | `docs/sd-02-compromised-application.md` |
| SD-13 | investigated, mitigated **locally**, hosted check documented | `tests/db/extensions-sd13.test.ts`, `docs/runbooks/sd-13-extension-posture.md` |
| Delegated-decision review | Part F of `docs/decisions.md` (D-043) | no decision reopened; two amended; three items need the owner |
| CI / CODEOWNERS | CI workflow unchanged (still valid for the new migrations); CODEOWNERS **template** only — no handle invented | `docs/templates/CODEOWNERS.template` |

## 3. Test evidence (actual runs, 2026-11-29)
- **`pnpm verify` (local, Windows, real Docker Postgres + real Auth): PASSED, exit 0, twice** (the first run stopped at lint on two unused-variable warnings, fixed; the final run after the review fixes passed): hygiene (212 tracked files, none secret-shaped) -> format -> lint `--max-warnings 0` -> typecheck -> **802 unit tests passed (+4 expected-fail), 30 files** -> **448 database/Auth tests passed, 17 files** (from a database rebuilt from empty, including the from-empty migration rebuild with an identical catalog and the drift check) -> production build -> bundle secret scan OK -> **26 browser E2E tests passed** (20 existing + 6 new; real Microsoft Edge on Windows).
- Growth in this phase: unit 697 -> 802, database 194 -> 448, E2E 20 -> 26.
- **Linux container (`node:24-bookworm`, fresh `git clone` of HEAD, no `.env.local`, no Windows files): PASSED** frozen install, hygiene, format:check, lint, typecheck, unit tests (30 files passed), production build, bundle scan, `pnpm audit --prod` and `--audit-level=high` ("No known vulnerabilities found").
- Independent static security review (a separate agent, read-only): no critical/high findings; 1 medium and 1 low found, **fixed and tested**; 1 wording correction made.
- **Not run:** the database/Auth tests and E2E on Linux; the GitHub workflow (never executed: no remote); any hosted Supabase check; load/performance tests; screen-reader and cross-browser tests; a restore drill; `gitleaks` (not installed on this machine: the pre-commit hook warned and skipped it for these commits).

## 4. Definition of Done (standard §5), ticked with evidence
- [x] **Business requirements and acceptance criteria are documented** — spec `docs/features/1a-identity-company-fy-audit.md` (AC-1…AC-10), decisions D-038…D-045.
- [~] **Architecture and data model are approved** — documented and recorded as `Accepted (delegated)`; **not owner-approved** (the owner may override; Part F). Interim retention D-038 is owner-defined.
- [x] **Server-side validation and business rules are implemented** — in the database first (constraints, triggers, definer functions with typed arguments and `kg_*` tokens), Zod at the Server Actions; `permission-matrix` / `identity-functions` tests.
- [x] **Authentication, authorization and tenant isolation are enforced** — `withTenant` + per-function permission checks + isolation matrix over every tenant table; real Auth in E2E. (MFA not built — see §6.)
- [x] **Database constraints and migrations are in place** — 4 forward-only migrations rebuilt from empty in `migrations.test.ts` with an identical catalog; `db:drift` clean.
- [x] **Loading, empty, success and error states are handled** — empty states ("No financial years yet", "No events", "No pending invitations"), `role="status"`/`role="alert"` messages, fixed error messages, route error boundaries. **No dedicated `loading.tsx` skeletons** (pages render dynamically and fast locally): *not done*, low risk.
- [x] **Unit and integration tests are written and executed** — see §3.
- [x] **Critical end-to-end journeys are tested** — 26 E2E tests incl. the invitation journey and cross-tenant refusal for every new route.
- [x] **Security and privacy implications are reviewed** — SD-02 doc, SD-13 runbook, the spec §9, and an **independent static security review** (no critical/high findings; 2 findings fixed with tests; recorded in D-039/D-040).
- [~] **Responsive behaviour and accessibility are checked** — checked: 360 px layout with no horizontal page scroll on all new routes (E2E), labelled forms, `aria-current`, `role=alert/status`, keyboard-operable controls. **Not checked:** screen readers, colour contrast audit, tablet widths, browsers other than Edge.
- [x] **Logging and monitoring are appropriate** — structured, redacted logging (invitation links and tokens redacted by key and by value, tested); audit events; **no monitoring or alerting stack** (Phase 6).
- [x] **Documentation is updated** — README, db.md, architecture.md, roadmap.md, CLAUDE.md, decisions.md, runbooks (migrations, invitation e-mail, retention/backup, SD-13), tenant-input registry (TIR-002…004), CA register, spec.
- [x] **Linting, type checking and relevant test suites pass** — §3 (`pnpm verify`).
- [x] **Known gaps and limitations are recorded** — §6 and §7.

## 5. Production release checklist (standard §6) — status
| Check | Status |
|---|---|
| A new user can complete the primary business task | **No** — there is no accounting task yet (Phases 1B/1C); a new *user* cannot even register (sign-up and verification e-mail need the e-mail provider) |
| Users cannot access data or actions outside their permissions | Demonstrated locally (matrices, adversarial set, E2E); **hosted behaviour unverified** |
| Critical business calculations and workflows are tested | N/A for 1A (no calculations); authorisation workflows tested |
| Failure and recovery paths have been tested | Partly (refusal paths, rollback of failed migrations by construction); **no recovery drill** |
| Database migrations and rollback strategy are documented | Yes (`docs/runbooks/migrations.md`: forward-fix) |
| Backups exist and restoration has been tested | **No** (no hosted project; no backup created) |
| Production secrets and environment variables are secured | Rules and validation exist; **no production environment exists** |
| Application errors and performance are monitored | **No** |
| Deployment and recovery instructions are documented | **No** (Phase 6) |
| Outstanding risks are explicitly accepted by the owner | **No** — Part D of the decision log is empty |

## 6. Not built / partial (honest list)
1. ~~TOTP MFA for Owner/Admin~~ — **built 2026-11-30** (see 1a); recovery codes and hosted verification remain open.
2. **Auth accounts for invitees / public sign-up / verification e-mail** — not built; needs the e-mail provider (cost, D-018) and a sign-up policy decision. Invitees must already have a verified account.
3. **Account groups, ledgers, opening balances, voucher numbering** — not built by design (Phases 1B/1C; CA input: `docs/ca-review-items.md`).
4. No role-deletion / custom-role retirement, no financial-year edit/delete (a wrongly created year cannot be changed; documented in D-042), no member removal other than suspension, no "leave company", no company deactivation.
5. No app-level rate limiting beyond the Auth server's; no CAPTCHA (SD-11); the provisional abuse caps are constants.
6. No `loading.tsx` skeletons; no screen-reader testing.

## 7. Security risks that remain
- **SD-02** (guardrail, not a boundary against a compromised app): open; needs the owner's written acceptance with a review date, or the stronger mechanism (DB-side verification of the user's own JWT). `docs/sd-02-compromised-application.md`.
- **SD-13** (platform extension creation): mitigated for local/CI only; **hosted project unverified — blocks production** until the read-only check in the runbook is run with the owner's approval.
- **Local e-mail auto-confirm** makes the invitation e-mail binding meaningless locally; the hosted Auth project must have "confirm e-mail" and "secure e-mail change" enabled (D-039 amendment) — **unverified**.
- A database superuser (the platform administrator) can disable the audit trigger: the audit log is not tamper-proof against the platform (D-038).
- An ordinary role can alter its own timeouts (DoS lever, documented).
- Invitation token in `sessionStorage` for the sign-in round trip (single-use, expiring, e-mail-bound; cleared on use).
- CI has **never run** (no remote): the workflow, gitleaks and the Linux/Chromium E2E are untested on GitHub; `gitleaks` is not installed locally, so the pre-commit secret scan did **not** run for these commits (the files contain no credentials by construction; scan before the first push).
- Owner-equivalent custom roles (a role holding all 11 permissions) are possible by design.

## 8. What needs the owner (nothing here was decided for you)
1. Accept SD-02 in writing, or commission the stronger mechanism.
2. Approve running the **read-only SD-13 check** on the hosted project (and confirm Auth "confirm e-mail" / "secure e-mail change" settings), or choose another route.
3. Decide the **e-mail provider** and sign-up policy (cost → D-018) — or confirm invitations stay link-only.
4. **Create the private GitHub repository** and give the URL and handle (CODEOWNERS template is ready; the first real CI run is the test of the workflow). Do not give secrets.
5. Review the provisional role matrix and constants (CA-09) and sign off the tenant-input registry (TIR-001…004).
6. Get **CA/legal input** for `docs/ca-review-items.md` (retention, audit-trail scope, FY shape, lock/unlock policy, default groups, opening balances, numbering, DPDP).
7. Decide the backup plan and approve any paid element (D-018); then a restore drill.
8. Schedule MFA for Owner/Admin before any production use.
