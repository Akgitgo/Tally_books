# Architecture — Khata Grid

> Status: **PROPOSED (revised in Phase 0B planning)**. Governing standard: [docs/DEVELOPMENT_STANDARD.md](docs/DEVELOPMENT_STANDARD.md). Rationale and alternatives: [docs/decisions.md](docs/decisions.md). Invariants (`INV-xx`): [context.md](context.md). Schema: [db.md](db.md).

## 1. Principles
1. The database is the source of truth **and** the last line of defence (D-002).
2. Modular monolith; fewest moving parts (D-001).
3. Identity and tenant are derived on the server, never supplied by the client (D-006).
4. Money is exact decimal everywhere (D-007).
5. Immutability + reversal over mutation (D-008).
6. Every phase is tested against a real database (D-014) and documented before it is "done".

## 2. System context
```
 Browser (React, Tailwind, shadcn/ui, RHF+Zod)
   │  HTTPS  — session cookie only; holds NO DB credentials, NO secret keys
   ▼
 Vercel (Next.js, region bom1)
   ├─ Server Components / Server Actions / Route Handlers
   │     1. verify session (Supabase Auth)           → user_id
   │     2. resolve company selector + membership    → company_id (or 403)  [withUser() for "my companies"]
   │     3. check permission (role → permission)
   │     4. withTenant(): BEGIN; set_config(app.user_id, app.company_id, local); …queries…; COMMIT
   ▼
 Supabase PostgreSQL (ap-south-1)  — schema `app` (not exposed by Data API)
   • roles: app_owner (migrations) · app_runtime (DML only, no BYPASSRLS)
   • RLS FORCE'd · composite FKs · CHECKs · triggers · post_voucher()
 Supabase Auth (identity only)
 GitHub Actions: CI, migrations, scheduled encrypted backups
```
Not present by design: microservices, queues, Redis, GraphQL layer, Supabase Data API access, Realtime, browser-side DB access.

## 3. Request flow & layering
`route/page/action (thin)` → `module service (use-case, permission check, transaction)` → `repository (Prisma / SQL)` → PostgreSQL.
- **Presentation** (`src/app`, `src/components`): parsing, Zod validation of input shape, rendering. No business rules.
- **Service** (`src/modules/*/service.ts`): authorisation, orchestration, one DB transaction per use case via `withTenant()` (or `withUser()` for user-scoped reads, D-024).
- **Domain** (`src/modules/*/domain/*`): pure TypeScript, no I/O, `Decimal` only (posting rules, GST computation, valuation). 100% unit-tested.
- **Repository** (`src/modules/*/repo.ts`): the only code that talks to the DB; always receives a tenant-bound transaction client.
- **DB**: invariants (D-002).

Next.js specifics (Server Actions vs Route Handlers, `proxy`/middleware naming, caching defaults) **must be taken from the version-matched docs bundled in `node_modules/next/dist/docs/`** once Next is installed — Next 16 differs from older conventions.

## 4. Modules and boundaries
`company`, `financial-year`, `accounts` (groups + ledgers), `vouchers`, `posting`, `reports`, `inventory`, `gst`, `identity` (users, memberships, roles), `audit`, `admin` (backup/export).
Rules: modules interact through their public `index.ts` only; `reports` may read other modules' tables via SQL views but never write; `posting` is the only code allowed to call `app.post_voucher()`; dependency direction is enforced by ESLint (`import/no-restricted-paths` or `eslint-plugin-boundaries`).

## 5. Multi-company tenancy (D-005, D-006)
- Shared schema; `company_id UUID NOT NULL` on every tenant table; composite FKs `(company_id, id)`; unique constraints are per company.
- **Two database contexts (D-024).** `withUser()` sets only `app.user_id`; it may read the caller's own `memberships` and the `companies` they belong to (narrow policies) — this powers "show my companies" before any company is selected. `withTenant()` verifies membership inside the transaction, then also sets `app.company_id`.
- RLS policy template (all other tenant tables, company-scoped):
  `USING (company_id = app.current_company_id() AND app.is_member(company_id))` and the same `WITH CHECK`. `app.current_company_id()` reads `current_setting('app.company_id', true)`; `app.is_member()` checks `memberships` for `app.user_id`. No setting ⇒ no rows. `app.is_member()` is the **single** access-resolution point (keeps a future firm layer a local change — D-017).
- **Threat model (security review 2026-11-26):** session variables are a **guardrail against application mistakes** (missing filters, wrong ids, missing context → fail closed), **not** an isolation boundary against SQL injection or a compromised application: code able to run SQL as `app_runtime` can set another user's context. Protection against that rests on privilege minimisation, no unsafe raw SQL, credential protection and monitoring (S19; SD-02). Details, roles, `SECURITY DEFINER` rules and the privilege matrix: [docs/security-design-review.md](docs/security-design-review.md).
- Company creation is not a direct INSERT: only `app.create_company()` (`SECURITY DEFINER`, empty `search_path`) creates a company and its first Owner membership atomically (implemented in Phase 1A, D-040). The same pattern covers every other write to authorisation, financial-year, invitation and audit tables: 15 reviewed definer functions, each re-checking the permission inside the database; `app_runtime` has no DML on them.
- `FORCE ROW LEVEL SECURITY` so even the table owner is subject to policies; the runtime role is neither owner nor `BYPASSRLS` (never connect the app as Supabase's `postgres`).
- Context is set with transaction-local `set_config(..., true)` → safe with Supavisor transaction-mode pooling (session `SET` is not).
- Indexes lead with `company_id` (RLS predicate + query performance).
- Cross-company features (e.g. CA dashboard) are explicit, separate use-cases that iterate memberships, never by relaxing RLS.
- Tests: a two-company fixture asserts a user of company A can neither read, insert into, update, nor reference rows of company B, directly or via crafted IDs (every table, auto-generated from the catalog so new tables cannot be forgotten).

## 6. Authentication & authorisation (D-011)
**AuthN (implemented in Q5, D-034):** Supabase Auth (GoTrue), email + password now (OTP/magic link later). TOTP MFA required for Owner/Admin is **not implemented** (still open after Phase 1A; a production blocker). The browser never talks to Supabase: sign-in/sign-out are Server Actions that call `@supabase/auth-js` directly (not supabase-js/ssr), so there is no `NEXT_PUBLIC_*` Supabase value and the CSP stays `connect-src 'self'`. Two httpOnly, `SameSite=Lax` cookies hold the tokens (`__Host-` prefix + `Secure` in production). **Every authenticated operation calls `getUser(accessToken)`** (`getVerifiedUser()` in `src/lib/auth`) — never `getSession()` or cookie contents — so a revoked session is rejected at once; the result is a runtime-branded `VerifiedUser` that is the only identity the database layer accepts. `proxy.ts` refreshes an expired access token before render (unverified `exp` is only a trigger) and clears dead cookies. Every failure is "not authenticated" (fail closed). Rate limits: GoTrue's own (SD-11); an app-level limiter for sensitive actions is still open.
**Walking skeleton (implemented in Q7, D-037):** `/login` → `/companies` → `/companies/[companyId]`, data through the `companies` module (`repo`/`service`/`index`) and `withUser`/`withTenant`. The URL company id is only a hint (TIR-001); a missing, forbidden and malformed company are the same generic 404. Member lists use company-scoped policies backed by ONE reviewed `SECURITY DEFINER` function, `app.is_member()` (owner `app_definer`). Covered end to end by Playwright (`tests/e2e`).
**Database boundary (implemented in Q5, D-035):** `src/lib/db` exposes only `withUser(user, fn)` and `withTenant(user, companyIdHint, fn)`; the Prisma client (role `app_runtime`) is private to that folder (lint + structural test). Each call is one transaction with transaction-local `set_config`; `withTenant` verifies an ACTIVE membership in the database before setting the company context and raises one generic `TenantAccessError` for every refusal (SD-12). Context is a guardrail against application mistakes, not a boundary against SQL injection (SD-02).
**AuthZ model:**
- `memberships(company_id, user_id, role_id, status)`; roles are per company (system templates: Owner, Admin, Accountant, Data Entry, Viewer, Auditor).
- Permissions are a fixed catalogue in code (`voucher.create`, `voucher.post`, `voucher.reverse`, `report.view`, `user.manage`, `fy.close`, `backup.export`, …), mapped by `role_permissions`. Custom roles later.
- Layers: (1) route guard, (2) service-level `requirePermission()`, (3) RLS for tenant isolation, (4) DB triggers for state rules. Permission to *post* is separate from permission to *create drafts* (optional maker-checker).
- Every denial and every privileged action is audited.
- Invitations: Owner/Admin invites by email; invitee gets a membership only after verified sign-in. Last Owner cannot be removed/demoted (DB constraint/trigger).
- **No company/role/permission claims in the JWT**; memberships and permissions are read from the database on every request, so suspension or role change is effective immediately. Switching company = navigating to another company URL segment; the context of the previous company is never reused (D-017, D-024).
- **Extensibility for a future firm layer (D-017):** access is resolved only through `resolveCompanyAccess(user, company)` (server) and `app.is_member(company_id)` (SQL). Nothing else may infer access. No organisation table/column/route is created now.

## 7. Posting engine (D-008, D-009)
1. **Draft**: voucher header + lines, freely editable, no number, invisible to reports.
2. **Compute** (TS domain): given a business document, produce ledger lines (including GST splits, round-off, inventory/COGS lines in later phases). Pure, deterministic, unit-tested with `Decimal`.
3. **Post** (`app.post_voucher(voucher_id)` in the caller's transaction):
   `SELECT … FOR UPDATE` voucher → status must be `draft` → date inside an `open` FY → ≥2 lines, each exactly one of Dr/Cr > 0 → ΣDr = ΣCr → allocate number from `voucher_sequences` (row-locked counter per company/FY/type) → set `status='posted'`, `posted_at`, `posted_by` → audit.
4. **Backstop**: DEFERRED constraint trigger re-checks balance at COMMIT for any posted voucher touched; immutability triggers reject later UPDATE/DELETE of posted headers/lines.
5. **Correct = reverse + replace (D-008, owner-approved):** posted vouchers are never edited. *Reverse* creates a new voucher with swapped sides, posts it, and records `voucher_reversals(original_id UNIQUE, reversal_id)`; a voucher can be reversed once; a reversal cannot itself be reversed. *Replace* creates a new voucher (a draft pre-filled from the original, freely editable) that stores `replaces_voucher_id` at creation and is then posted normally. The original, the reversal and the replacement all remain, linked, with their audit history. **Drafts** (before posting) are editable in place.
6. **Idempotency**: client sends an idempotency key per create/post so double-submits cannot post twice (unique `(company_id, idempotency_key)`).
Concurrency: posting and numbering use row locks; no `SERIALIZABLE` required for MVP, revisit if inventory valuation needs it (Phase 3).

## 8. Security risks and mitigations
| # | Risk | Mitigation |
|---|------|-----------|
| S1 | Cross-tenant data access (IDOR, forged `company_id`) | D-006 server-derived tenant; FORCE'd RLS; composite FKs; auto-generated isolation tests; a browser-supplied company id is only a selection hint and is re-verified against membership on every request; tenant ids are kept out of ordinary business-mutation schemas unless explicitly reviewed (lint, no blanket ban — D-006 as approved) |
| S2 | Service-role/secret key or DB password leaks to browser/repo | Only `NEXT_PUBLIC_*` reach the client; `server-only` import guards; env validated at boot; gitleaks (pre-commit hook + CI) and GitHub push protection where the plan provides it (public repos, or paid private); CI bundle scan; separate secrets per env; rotation |
| S3 | Supabase Data API exposes tables | Tables in unexposed `app` schema; no grants to `anon`/`authenticated`; CI test on grants (D-004) |
| S4 | RLS bypass via owner/`postgres` role or `SECURITY DEFINER` mistakes | Runtime role non-owner, `NOBYPASSRLS`; `FORCE RLS`; `SECURITY DEFINER` functions minimal, `SET search_path = ''`, reviewed |
| S5 | Floating-point/rounding errors | D-007; property tests on decimal math |
| S6 | Tampering with posted records / audit log | Immutability triggers; revoked privileges; append-only audit; optional hash-chain (open) |
| S7 | Broken access control within a company | Permission catalogue + service-level checks + tests per role/permission matrix |
| S8 | Injection (SQL, XSS, CSV/formula injection on export) | Prisma parameterisation, `$queryRaw` only with tagged templates; React escaping; CSP; export cells prefixed against formula injection |
| S9 | CSRF / session theft | SameSite cookies, Server Action origin checks (Next default — verify in bundled docs), strict CSP, HSTS, secure/HttpOnly cookies, MFA for admins |
| S10 | Brute force / account takeover | Auth rate limits, email verification, MFA, login audit, alerting |
| S11 | Supply-chain compromise | Lockfile, pinned versions, `pnpm audit`/Dependabot, dependency review, minimal deps, no postinstall scripts unless reviewed |
| S12 | Data loss / ransomware / bad migration | PITR + off-platform encrypted dumps, restore drills, forward-only reviewed migrations, staging rehearsal |
| S13 | Privacy/regulatory (DPDP Act, audit trail, retention) | Data stays in Mumbai region; PII minimisation; retention policy (Q-007); export/erase procedures designed with legal input |
| S14 | Excess privilege of CI/ops | Separate roles: `app_owner` only in CI migration job; read-only role for backups; GitHub environments with approvals |
| S15 | Report/DoS abuse (heavy queries) | Statement timeout on runtime role, pagination, date-bounded reports, rate limits |
| S16 | PII/financial data in logs | Structured logging with redaction; never log amounts/PII at info level; request IDs |
| S17 | Cross-tenant leakage through caching (CDN, Next.js data/route cache, in-memory caches) | See §8a caching policy; default is **no caching** of authenticated/tenant data until a feature spec justifies it |
| S18 | Duplicate or partial operations (double-click, retries, races) | Idempotency keys, unique constraints, single-transaction use cases, row locks (§7) |
| S19 | SQL injection or a compromised app/leaked `DATABASE_URL` defeats session-variable RLS (any SQL as `app_runtime` can set another user's context) | **Not preventable by RLS.** Least-privilege grants, no unsafe raw SQL, secret hygiene, timeouts, audit/detection; residual risk SD-02 for owner acceptance; stronger options evaluated before Phase 6 ([security-design-review.md](docs/security-design-review.md) §2) |

## 8a. Caching and integrations (build standard §2–§3)
**Caching policy:** authenticated and tenant-scoped responses are **not** cached by CDN/shared caches (`Cache-Control: private, no-store` by default). Any cache added later (React/Next caches, memoised report fragments) must (a) include `company_id` **and** user/permission scope in its key, (b) have explicit invalidation tied to the posting/reversal use cases, (c) be covered by a cross-tenant test, and (d) be recorded in the feature spec. Next.js caching defaults differ by version — confirm in the bundled docs before relying on them. Reports are computed from posted entries; any cached/derived figure is never a source of truth.
**Integrations (none in MVP):** when one is added (e.g. e-invoice/GST portal, email, bank statement import) its feature spec must cover: credentials in server-only secrets, validated (Zod) external responses, timeouts + bounded retries with backoff, rate-limit handling, idempotency keys, partial-failure handling (outbox/status rows rather than silent loss), and failure logging without secrets or payload PII.
**Data lifecycle:** interim retention and audit policy adopted 2026-11-29 (D-038; [runbooks/retention-and-backup.md](docs/runbooks/retention-and-backup.md)): nothing is deleted automatically, the audit log is append-only, backups are documented separately; final periods need CA/legal review (Q-007, [docs/ca-review-items.md](docs/ca-review-items.md)).

## 9. Environment variables & secrets
| Variable | Scope | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public | Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public | Supabase "publishable"/legacy "anon" key (naming to confirm in current dashboard). Safe only because `anon`/`authenticated` have no data privileges |
| `DATABASE_URL` | server only | `app_runtime` via pooled (transaction-mode) endpoint |
| `MIGRATION_DATABASE_URL` | CI/ops only | `app_owner`, direct/session connection; **never** in Vercel runtime |
| `SUPABASE_SECRET_KEY` | server only, optional | Only for admin Auth operations (invites); omit until needed |
| `APP_URL` | server | Canonical origin |
| `SENTRY_DSN` / `LOG_LEVEL` | server | Monitoring |
| `BACKUP_DATABASE_URL`, `BACKUP_AGE_PUBLIC_KEY`, storage credentials | GitHub Actions only | Read-only role; encryption public key only |

Rules: one validated, typed `env.server.ts` (Zod, fails fast at boot, `import 'server-only'`); `env.client.ts` exposes only `NEXT_PUBLIC_*`; `.env*` git-ignored, only `.env.example` committed (placeholders); secrets only in Vercel/GitHub encrypted stores, distinct per environment (local/staging/production); rotation runbook; no secret ever echoed in logs or CI output.

## 10. Testing strategy (D-014)
| Layer | Tooling | What |
|---|---|---|
| Unit | Vitest | Money/Decimal module, posting rules, GST math, valuation, permission matrix |
| Property | fast-check | Random vouchers always balance; rounding never loses paise; reverse∘post = zero net effect |
| DB integration | Vitest + real Postgres (CI service container / local) | Constraints, triggers, RLS isolation matrix, `post_voucher`, immutability, numbering under concurrency, report SQL, migrations apply from scratch **and** on top of previous schema |
| Reconciliation | Vitest | TB Dr=Cr; BS: Assets = Liabilities + Equity; ledger statement closing = TB; day-book total = Σ posted; drafts excluded |
| Golden datasets | Vitest | CA-verified sample books and expected reports (inputs: Q-xxx answers) |
| E2E | Playwright | Sign-in, company switch, create-ledger → draft → post → reverse, report totals, role restrictions, responsive layouts |
| Negative & regression | Vitest/Playwright | Invalid input, forged `company_id`, forbidden roles, failure injection (DB error mid-use-case rolls back everything); **every fixed defect gets a regression test** |
| Manual QA | Checklist per feature | Usability and responsive behaviour (desktop/tablet/mobile), keyboard-only operation; notes stored in the feature spec's Evidence section |
| Security | CI | gitleaks, dependency audit, CodeQL, grants test, bundle-secret scan, header checks |
| Non-functional | k6 or scripts (Phase 2 baseline, Phase 6 launch) | Report latency on realistic volumes (Q-011) |
Coverage gate is a floor, not a goal; **every invariant INV-xx has at least one named test**.

## 11. GitHub & CI/CD
- Branching (owner-approved, D-021): `main` (release) + `develop` (integration, default branch); short-lived `feature/*`/`fix/*` branches → PR (squash) → `develop`; `develop` → `main` by PR when a phase passes its exit evidence; releases tagged on `main`; branch protection (required checks, review, no force-push, linear history) — **only enforceable on public repositories or a paid GitHub plan; on a free private repository the checks run and report but cannot block a merge (verified 2026-11-26; D-021/Q-016)**, so a local `pnpm verify` pre-push gate and the "no merge on red" rule apply; Conventional Commits; CODEOWNERS for `db/`, `prisma/migrations/`, `src/modules/posting/`.
- **CI (every PR):** install (frozen lockfile) → lint → typecheck → unit → start Postgres service → apply migrations → DB-integration tests → build → Playwright against preview/local → gitleaks (open-source CLI run directly; `gitleaks-action` v2 needs a licence key for organisation repos) → dependency audit (`pnpm audit`, plus GitHub dependency review where the plan allows) → CodeQL (**free for public repos only; private repos need a paid Code Security licence** — authored but enabled only when D-021 allows).
- **CD:** Vercel Git integration → preview per PR (pointing at staging Supabase) → `main` deploys to staging; production promotion is manual with approval via GitHub Environment. DB migration job runs **before** app promotion, as `app_owner`, with approval for production; expand/contract keeps old and new app versions compatible (D-015).
- Release hygiene: tagged releases, changelog, rollback plan = Vercel instant rollback + forward-fix migration (no down-migrations on posted data).

## 12. Deployment & backup (D-012)
- **Environments:** local (Docker Postgres or Supabase CLI) · staging (own Supabase project + Vercel preview/staging) · production (own Supabase project, Pro, PITR on). Region: Supabase `ap-south-1`, Vercel `bom1`.
- **Backups (three layers):** (1) Supabase PITR (prod); (2) scheduled encrypted logical dump (`pg_dump` custom format, read-only role, `age`-encrypted) by GitHub Actions to storage outside Supabase, with retention policy; (3) user-facing per-company export (JSON/CSV + PDF reports) from the Admin module (Phase 6).
- **Restore drills:** quarterly restore of both PITR and dump into a scratch project; record RTO/RPO achieved. Targets to be set (Q-011) and funded only with owner approval (D-018).
- **Observability:** Vercel logs + Sentry (errors), structured logs with request IDs, DB slow-query monitoring, uptime check, alerts on auth failures spikes and failed backups.
- **Cost gate (D-018):** commercial use needs Vercel Pro and PITR is a paid add-on — **neither is approved**. Until approved, development/staging use free tiers or local tooling only, staging holds no irreplaceable data, and the production release checklist (build standard §6) cannot pass. Every paid step is proposed with a vendor-verified price first.
- **Deployment, rollback and recovery runbooks** (`docs/runbooks/`: deploy, rollback, restore, rotate-secrets, incident) are drafted in Phase 0B (migration/rollback) and completed in Phase 6, and exercised before production; a restore is only counted as "tested" when a drill has actually been run and recorded.

## 13. Folder structure (created in Phase 0B, step by step, not before)
```
Khata_Grid/
├─ src/
│  ├─ app/                    # routes: (auth)/, (app)/c/[company]/…, api/ (health, webhooks only)
│  ├─ modules/<module>/       # domain/, service.ts, repo.ts, schema.ts (Zod), permissions.ts, index.ts, __tests__/
│  ├─ lib/                    # money/ (exists: Money type, D-027), db/ (withUser, withTenant, client), auth/, env.server.ts, env.client.ts, errors/, logger/
│  └─ components/             # ui/ (shadcn), forms/, layout/, reports/
├─ prisma/                    # schema.prisma, migrations/ (SQL incl. hand-written), seed/
├─ db/                        # sql/ reference copies of functions/policies (generated into migrations), grants checks
├─ tests/                     # lint/ (guardrail tests, exist), support/, integration/ (real Postgres), e2e/ (Playwright), fixtures/
├─ tools/                     # eslint-plugin-khata/ (local lint rules: money, tenant-id input, server-only)
├─ docs/                      # decisions.md, runbooks/ (restore, rotate-secrets, incident)
├─ .github/                   # workflows/, CODEOWNERS, dependabot.yml, PR template
└─ README.md context.md architecture.md tech.md db.md roadmap.md CLAUDE.md
```
