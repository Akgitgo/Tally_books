# Security Design Review — authentication, tenant context, roles, SECURITY DEFINER

> Status: **PROPOSED review (2026-11-26, Step A closeout). Nothing here is approved or implemented.** Open items are registered as SD-01…SD-12 in [decisions.md](decisions.md) Part E.
> Evidence labels: **[verified]** = checked against vendor documentation in this session · **[PG]** = documented PostgreSQL behaviour, to be **demonstrated by a test in Step C**, not yet run here (no database has been started) · **[unverified]** = not checked.
> Governing standard: [DEVELOPMENT_STANDARD.md](DEVELOPMENT_STANDARD.md) §2 (Authentication and authorization; Database) and §3.

## 1. Summary of findings
| # | Topic | Finding | Severity if ignored | Where recorded |
|---|---|---|---|---|
| F1 | Custom session variables (`app.user_id`, `app.company_id`) | **Not a security boundary.** Any code that can run SQL as `app_runtime` can set them to any value, i.e. **impersonate any user and any tenant.** They protect against *mistakes*, not against a compromised app or SQL injection. Earlier wording ("tenant isolation enforced by PostgreSQL itself", "RLS guarantees isolation") overstated this and is withdrawn. | High (if overclaimed) | §2, SD-02, D-002/D-005/D-024 amendments |
| F2 | Server-side session verification | `getSession()` must never be used for authorization on the server. `getClaims()` verifies the JWT but cannot see revoked sessions; `getUser()` asks the Auth server. Choice not yet made. | High | §3, SD-01 |
| F3 | RLS vs migration role | A `FORCE`d table applies RLS to its owner too, so a data migration run as the owner sees **zero rows** unless the role has `BYPASSRLS` (hosted availability unverified). | Medium (operational) | §5, SD-03 |
| F4 | `SECURITY DEFINER` | Needs a dedicated minimal-privilege owner role, `TO <role>` policies, fixed empty `search_path`, EXECUTE revoked from `PUBLIC`, catalog test. The first-draft design ("function owned by the table owner") would run with far too much power. | High | §6, SD-04 |
| F5 | `app_runtime` write grants | If `app_runtime` can INSERT/UPDATE `memberships` or `roles`, a user can self-escalate (application bug) — no direct writes to identity tables; reviewed functions only. | High | §7, SD-05 |
| F6 | `_prisma_migrations` | Prisma's bookkeeping table could be reachable through Supabase's Data API or by `app_runtime` if created in an exposed schema or with default grants. | Medium | §8, SD-06 |
| F7 | `auth` schema | `app_runtime` must be provably unable to read `auth.users` (password hashes). | High | SD-09 |
| F8 | Referential integrity bypasses RLS **[PG]** | FK and unique-constraint checks ignore row security, so error messages can reveal that a row/value exists in another tenant. Composite FKs + per-company uniques + generic error mapping needed. | Medium | §9, SD-12 |
| F9 | Not-a-member vs nonexistent company | Different responses or timings let a user enumerate companies. | Medium | D-006 amendment, SD-12 |

## 2. Threat model for custom PostgreSQL session variables

### 2.1 The question: can `app_runtime` impersonate a different user?
**Yes.** **[PG]** Custom settings with a dotted prefix (`app.user_id`) are *placeholder* parameters that **any** role may set in its own session or transaction; there is no privilege to withhold. A connection authenticated as `app_runtime` can execute:
```sql
SELECT set_config('app.user_id',    '<any user uuid>',    true);
SELECT set_config('app.company_id', '<any company uuid>', true);
```
and every RLS policy and helper function (`app.current_user_id()`, `app.is_member()`) will then trust it. Note that `app.is_member()` is **circular**: it validates the *claimed* user against `memberships`, not the *actual* caller. `withTenant()` verifying membership inside the transaction protects against a **wrong company id**, not against a **forged user id**. This is inherent to every session-variable RLS design (including connecting directly with Supabase's own `request.jwt.claims` setting); it is not a defect in our implementation. Step C includes a **documented-limitation test** that proves it (AC-E8, §10) so nobody later claims otherwise.

### 2.2 What the mechanism protects against and what it does not
| Threat | Protected by session-variable RLS? | Reasoning / what actually defends |
|---|---|---|
| Developer forgets a `WHERE company_id = …` filter | **Yes** | Policy filters rows anyway (accident-proofing — the main purpose) |
| Request reaches the DB with no tenant context (bug, wrong client object) | **Yes, fails closed** | No setting ⇒ `NULL` ⇒ zero rows; queries run outside the transaction client see nothing |
| Wrong/guessed record id inside the correct company context (IDOR across tenants) | **Yes** | Rows of other companies are invisible; composite FKs stop cross-company references |
| Client supplies a forged `company_id` | Not by RLS alone | Application layer (D-006): company is a *selector* verified against membership on every request |
| Ordinary user of tenant A trying to read tenant B **through the app** | **Yes** | The design target |
| **SQL injection** in application code (raw SQL) | **No** | Injected SQL can call `set_config(...)` (or select from a CTE/subquery after changing it) and read other tenants. Defence: no unsafe raw SQL (SD-07), parameterisation, review |
| **Compromised application / RCE / malicious dependency / leaked `DATABASE_URL`** | **No** | The attacker holds `app_runtime` and can read or write **everything `app_runtime` can reach, across all tenants.** Defence is limiting what `app_runtime` can reach, secret hygiene, monitoring (§2.5) |
| Malicious insider with DB credentials | **No** | Same as above |
| Stolen end-user session | Not RLS's job | Authentication layer: MFA, short JWT lifetime, `getUser()` revocation checks (§3) |

### 2.3 Plain-language statement for the docs
> Row-level security driven by session variables is **defence in depth against application mistakes** (missing filters, wrong context, wrong ids). It is **not** an isolation boundary against code that can execute arbitrary SQL as the application's database role. Tenant isolation against a compromised application relies on application security, credential protection and privilege minimisation.

### 2.4 Stronger options (not adopted; to be re-assessed under SD-02)
| Option | What it adds | Cost / limits |
|---|---|---|
| **A. Signed context** — a function `app.begin_session(user, company, expiry, mac)` that verifies an HMAC made with a secret shared by app and DB, and *only* it sets the context | Stops a SQL-injection attacker who does not know the key | App holds the key, so a compromised app still wins; key management |
| **B. DB-side JWT verification** — pass the user's Auth JWT into the transaction; the DB verifies the signature against the project's **public** key and derives `sub` itself | The application can no longer *forge* a user (it never holds the private key); strongest practical step | Needs asymmetric JWT signing keys **[unverified for the existing Pro project]**, an extension or function that verifies ES256/RS256 in SQL, replay/expiry handling, performance |
| **C. Per-tenant (or per-user) database roles** | Real PostgreSQL-enforced boundary | Credentials per tenant, pooling and operations become heavy; poor fit for many small companies |
| **D. Database/schema per tenant** | Hard separation | Rejected earlier (D-005): migration and cost complexity |
| **E. Keep the guardrail + mitigations (§2.5)** | No added complexity | Residual risk accepted explicitly |
**Recommendation:** E for the MVP with the mitigations below; evaluate B before Phase 6 hardening/pen-test; the owner records the residual risk in decisions.md Part D (SD-02).

### 2.5 Mitigations that shrink the blast radius (recommended)
1. **Least privilege for `app_runtime`**: per-table, per-operation grants (§7); no DDL, no `TRUNCATE`/`REFERENCES`/`TRIGGER`; no access to `auth`, `storage`, `_prisma_migrations`; `NOBYPASSRLS`; not owner.
2. **No unsafe raw SQL**: lint-ban `$queryRawUnsafe`/`$executeRawUnsafe`; tagged-template raw SQL only inside `lib/db` and repositories; user ids validated as UUID before being passed to `set_config`; `set_config(..., true)` only (never session-level).
3. **Secret hygiene**: `DATABASE_URL` server-only, per-environment, rotated; never logged; dependency vetting (SD pinning, audit); the migration credential never present at runtime.
4. **Timeouts**: `statement_timeout`, `idle_in_transaction_session_timeout`, `lock_timeout` on `app_runtime`.
5. **Detection**: audit log of privileged actions; database connection/auth logging; alert on `app_runtime` use from unexpected addresses (hosted: network restrictions — SD-08 **[unverified]**).
6. **Defence at the edges**: input validation, output encoding, CSP, rate limits — they reduce the chance of reaching the compromised-app state.

### 2.6 Implementation rules for `withUser()` / `withTenant()` (apply regardless of the above)
- One interactive transaction per call; context set at the very start with `set_config(name, value, true)`; the callback receives **only** the transaction client — queries on any other client run on another connection with no context and see nothing (fail closed; tested).
- Transaction-local only, so pooled connections (Supavisor transaction mode) never carry context between requests (concurrency test, AC-E4).
- `withTenant`: inside the same transaction first verify an *active* membership for (verified user id, company id) under the user-scoped policy, then set `app.company_id`; throw the **same** error for non-member and nonexistent company.
- Policies should evaluate the setting once per statement, e.g. `company_id = (SELECT app.current_company_id())`, to avoid per-row function calls **[PG, performance]**; indexes lead with `company_id`.

## 3. Supabase Auth and server-side session verification **[verified: Supabase docs, 2026-11-26]**
- **`getSession()`** reads from cookie storage; on the server its user object **must not be trusted**. Never use it for authorization.
- **`getClaims()`** is the currently recommended check for protecting pages/data: it verifies the JWT; with **asymmetric** signing keys verification is local against a cached JWKS; on projects still on a symmetric secret it calls the Auth server. **It cannot detect a revoked session** — an unexpired token stays valid.
- **`getUser()`** makes a server round-trip every time; the result is authentic and reflects revocation (sign-out elsewhere, ban).
- Supabase's own newer pages use `getClaims()` in the Next.js `proxy`; older pages say `getUser()` everywhere — treat the newer guidance as current but the revocation gap as real.
- **Our rules (D-006/D-011 amendments, decision SD-01 open):**
  1. Authorization decisions use a **verified** identity only; the user id is the token's `sub`, never a client-supplied value.
  2. The Next.js `proxy`/middleware may refresh tokens and redirect, but it is **not** the authorization boundary; checks happen in the data-access layer on every request **[confirm in the installed Next docs, Step B/E]**.
  3. Recommended default: `getUser()` at the `withUser()/withTenant()` entry for mutations and company selection (revocation-aware); `getClaims()` only for read-only gating if latency is measured to matter. JWT lifetime: keep the Supabase default or shorter; record the value.
  4. Validate `aud`, `role = authenticated`, and that `is_anonymous` is false (anonymous sign-ins disabled in `config.toml`); MFA (`aal2`) for Owner/Admin in Phase 1A.
  5. Link users by `sub` only; never by e-mail (SD-10). Require a verified e-mail before any membership is granted.
  6. Local vs hosted: the existing Pro project's signing-key type is **[unverified]**; Phase 0B uses only the local stack and touches no hosted resource.

## 4. Roles (proposed; SD-04/SD-05/SD-08)
| Role | Login | Purpose | Key restrictions |
|---|---|---|---|
| `app_owner` | yes (CI/ops only) | Owns schema `app`; runs migrations | Not superuser; credential **never** in the Vercel/runtime environment; strong, rotated secret; sees only what policies/`BYPASSRLS` allow (SD-03) |
| `app_definer` | **no** (NOLOGIN) | Owns `SECURITY DEFINER` functions | Minimal grants (only the tables a given function writes); policies target it explicitly (`TO app_definer`) |
| `app_runtime` | yes | Application connections | `NOBYPASSRLS`, non-owner, DML per matrix (§7), `statement_timeout` etc.; no `auth`/`storage` |
| `anon`, `authenticated`, `service_role` (Supabase) | — | Data API | **No privileges on schema `app`**; `service_role` never used by request handlers |
| `app_backup` (Phase 6) | yes | Dumps | SELECT only; RLS-exemption approach **[unverified on hosted]** |
Hosted-Supabase specifics (permission to `CREATE ROLE`, pooler usernames `role.project_ref`, `BYPASSRLS` grantability) are **[unverified]** and not needed for Phase 0B (local stack).

## 5. Migration vs runtime roles, RLS and data migrations (SD-03)
- `ENABLE` + `FORCE ROW LEVEL SECURITY` makes policies apply to the table owner. Superusers and `BYPASSRLS` roles always bypass **[PG]**. Setting `row_security = off` as an owner of a `FORCE`d table does not bypass; it errors **[PG]**.
- Consequence: schema-only migrations (Step C) are fine; **data backfills as `app_owner` would silently touch zero rows**. Options: (a) migration role with `BYPASSRLS` (best if hosted Supabase allows it — unverified); (b) `ALTER TABLE … NO FORCE ROW LEVEL SECURITY` for the duration of a reviewed migration transaction; (c) explicit migration-only policies. Decide before the first data migration (Phase 1A).
- Rules: migrations run only from CI/ops with `app_owner`; runtime role cannot alter schema (D-015); forward-fix only.

## 6. `SECURITY DEFINER` functions (SD-04)
Used only where a user legitimately needs an action their own privileges forbid (Phase 1A: `app.create_company()`, role changes, invitations). Rules:
1. **Owner = `app_definer`** (NOLOGIN, minimal grants), **not** `app_owner`. Because RLS is `FORCE`d, policies that allow the function's writes are written `TO app_definer`; no `BYPASSRLS`.
2. `SET search_path = ''` on every definer function; reference everything schema-qualified (including operators/functions in `app`/`pg_catalog`) so objects cannot be shadowed **[PG documented hazard]**.
3. `REVOKE EXECUTE … FROM PUBLIC` for each function **and** `ALTER DEFAULT PRIVILEGES … REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` in `app`; `GRANT EXECUTE` to `app_runtime` only; none to `anon`/`authenticated`.
4. No dynamic SQL; validate every argument (types, lengths, enums); identity comes from the context (`app.current_user_id()`), never a parameter — **but remember the context is forgeable (§2)**, so each definer function also writes an audit row and is rate-limited.
5. Keep the list tiny and reviewed; helpers that only read under the caller's own policies (`app.is_member`, `current_*`) stay `SECURITY INVOKER`.
6. **Catalog test (AC-C8):** every function in `app` with `prosecdef = true` has `proconfig` containing an empty `search_path`, owner `app_definer`, and an ACL granting EXECUTE only to the allowed roles.

## 7. Proposed privilege matrix for `app_runtime` in Phase 0B (SD-05)
| Object | SELECT | INSERT | UPDATE | DELETE | Notes |
|---|---|---|---|---|---|
| `app.users` | own row (policy) | own row, first sign-in only (policy `id = app.current_user_id()`) | own non-privileged columns | — | Phase 1A may move creation into a definer function |
| `app.companies` | companies of which the user is an active member | — | — | — | Created only via `app.create_company()` (1A); Phase 0B seed runs as the owner role |
| `app.memberships` | own rows (user-scoped); members of the current company (company-scoped) | — | — | — | No self-service writes ⇒ no self-escalation |
| `app.roles` | system roles + current company's | — | — | — | |
| `auth.*`, `storage.*`, `_prisma_migrations`, anything else | — | — | — | — | Verified by AC-C9 |
All sequences/functions default-denied; `TRUNCATE`, `REFERENCES`, `TRIGGER`, `CREATE` never granted.

## 8. Prisma migration table (SD-06)
- Prisma records applied migrations in `_prisma_migrations`; its schema depends on the connection's default schema and multi-schema configuration **[unverified for Prisma 7.10 — verify in Step C]**.
- Requirements: (1) lives in a schema that Supabase's Data API does not expose; (2) owned by `app_owner`; (3) `REVOKE ALL` from `PUBLIC`, `anon`, `authenticated`, `service_role`?, and `app_runtime`; (4) a catalog test asserts it (AC-C3 extended). Shadow-database use (`migrate dev`) only on the local stack; hosted environments use `migrate deploy` from CI.

## 9. Company creation and membership verification
- **Creation:** only `app.create_company()` (definer, §6) inserts the company and the creator's Owner membership **atomically**; unique per-user constraints and a per-user cap curb abuse (SD-11). No client-supplied owner/role/company id is accepted.
- **Verification on every company-scoped request:** (1) verified user id (§3) → (2) `withUser()`: active membership row for (user, company) → (3) `withTenant()` sets the company → (4) service-level permission check (role → permission). Membership status is read **from the database each time**; suspension is effective on the next request (no claims in the JWT).
- **Existence leaks (F8/F9, SD-12):** referential-integrity and unique checks bypass RLS **[PG]**, so: composite FKs `(company_id, id)`; unique constraints scoped per company; map database errors to one generic response; return the same response for non-member and nonexistent company; use non-guessable company identifiers in URLs (slug uniqueness is global by nature — accepted leak: "this slug exists", mitigated by random suffixes).
- **TOCTOU:** membership is checked inside the same short transaction that uses it; revocation mid-transaction is negligible.

## 10. Acceptance-criteria additions proposed for the Phase 0B plan (pending your approval)
These are **additions**; the existing ACs are unchanged.
| New AC | Step | Test |
|---|---|---|
| AC-C8 | C | Catalog test of all `SECURITY DEFINER` functions (owner, `search_path`, ACL) |
| AC-C9 | C | Privilege-matrix test: `app_runtime` has exactly the §7 privileges; cannot read `auth.users`, `storage.*`, `_prisma_migrations`; `anon`/`authenticated` have none |
| AC-C10 | C | Documented behaviour of `FORCE` + owner (zero rows) captured in `docs/runbooks/migrations.md`, with the SD-03 decision recorded or deferred explicitly |
| AC-E8 | E2 | **Documented-limitation test:** as `app_runtime`, setting `app.user_id` to another user's id *succeeds* and exposes that user's rows — the test asserts this so the limitation stays visible and the docs cannot overclaim |
| AC-E9 | B/E | Lint rule + fixture: `$queryRawUnsafe`/`$executeRawUnsafe` and session-level `set_config(..., false)` fail lint |
| AC-E10 | E/W | Forged, expired, tampered and absent session cookies are rejected; authorization never reads `getSession()` (lint/grep + test) |
| AC-E11 | W | Non-member and nonexistent company produce byte-identical responses (status and body) |

## 11. What has not been verified
No database or Supabase stack has been started in this session, so every **[PG]** statement above is documented PostgreSQL behaviour that Step C must demonstrate with tests. Hosted Supabase behaviour (role creation, `BYPASSRLS`, signing-key type, pooler usernames, network restrictions) is unverified and out of scope until you approve a specific hosted step.
