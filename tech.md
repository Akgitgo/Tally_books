# Technology Stack Review

> Status: **PROPOSED (revised in Phase 0B planning)**. Versions below were observed on the npm registry on **2026-11-26** and are **not yet chosen** — exact versions are pinned in Phase 0B Step B after reading changelogs and the version-matched docs. Governing standard: [DEVELOPMENT_STANDARD.md](docs/DEVELOPMENT_STANDARD.md). Decisions: [docs/decisions.md](docs/decisions.md).

## 1. Verdict on the proposed stack
| Proposed | Verdict | Change / condition |
|---|---|---|
| Next.js + TypeScript | **Keep** | Latest observed 16.4.6. Next 16 conventions differ from older releases → read `node_modules/next/dist/docs/` before writing code. TypeScript 7.0.2 is `latest` (new major): don't adopt until the toolchain is verified (D-013). |
| React | **Keep** | 19.x (observed 19.3.1); use the version Next pins. |
| Tailwind CSS | **Keep** | v4 (observed 4.3.5). |
| shadcn/ui | **Keep** | Components are copied into the repo (we own and audit them). Add a dense data-grid approach for voucher entry (see §3). |
| PostgreSQL | **Keep (source of truth)** | Invariants live in the DB (D-002). Needs extensions `btree_gist` (FY overlap), `citext`. |
| Prisma ORM | **Keep, with constraints** | Pin the same stable 7.10.x for `prisma`/`@prisma/client`/`@prisma/adapter-pg`; npm `latest` for the CLI is **8.0.0-rc.35 (release candidate)**. Prisma can't express CHECKs, triggers, RLS, grants → SQL-first migrations; `$queryRaw` for reports. Escape hatch: Kysely for reporting (D-003). |
| Supabase (infra + auth) | **Keep, narrowed** | Use as managed Postgres + Auth **only**; app tables in unexposed `app` schema; no Data API / `supabase-js` data access; Mumbai region (D-004, D-012). |
| React Hook Form + Zod | **Keep** | Zod 4.x. Money fields are **strings** validated by a decimal Zod type; server re-validates everything (never trust client validation). |
| Vitest + Playwright | **Keep** | Add: real-Postgres integration tests, `fast-check` property tests (D-014). |
| GitHub + CI/CD | **Keep** | Add gitleaks, CodeQL, dependency review, protected environments. |
| Vercel | **Keep, with condition** | Hobby is non-commercial only → **Pro required** for a commercial SaaS — *not approved; requires explicit owner approval (D-018)*. Pin function region `bom1` (default is `iad1`). Serverless + pooled DB connections need care (below). |

## 2. Additions (small, justified)
| Addition | Why |
|---|---|
| `decimal.js` (via `Prisma.Decimal`) behind a `Money` module | Exact decimal arithmetic (D-007). `big.js` is an alternative; one library only. |
| `fast-check` | Property tests for balance/rounding invariants. |
| `@prisma/adapter-pg` / `pg` | Required driver adapter in Prisma 7. |
| `server-only` | Compile-time guard against importing server code/secrets into client bundles. |
| `pino` (or Vercel logger) + Sentry | Structured, redacted logs and error monitoring. |
| `eslint-plugin-boundaries` (or equivalent) | Enforce module boundaries (D-001). |
| gitleaks **CLI** (not `gitleaks-action`), `pnpm audit`, Dependabot | Secret/vuln scanning with no licence/spend. `gitleaks-action` v2 needs a licence key for organisation repos. Dependabot availability on private free repos to be confirmed. |
| CodeQL | **Only when D-021 allows:** free for public repositories; private repositories need a paid GitHub Code Security licence (verified 2026-11-26). The workflow is authored but not enabled under option B. |
| Supabase CLI (pinned devDependency) | Local Postgres + Auth stack in Docker for dev, integration and E2E tests (D-020); needs Docker (docs recommend ≥ 7 GB RAM). |
| `age` (CLI) in backup workflow | Encrypt off-platform dumps. |
| Playwright + axe | E2E and accessibility checks. |

## 3. Deliberately **not** adopted (YAGNI / risk)
Microservices, Kafka/queues, Redis, GraphQL, tRPC (Server Actions + typed services suffice), Supabase Realtime/Storage/Edge Functions, ORM-level "multi-tenant" magic as the only isolation, any spreadsheet-as-database, stored/denormalised balance tables (until measured). Background jobs: none in MVP (Vercel Cron or `pg_cron` later, Phase 6, if needed).

## 4. Known technical risks & mitigations
| Risk | Mitigation |
|---|---|
| Serverless connection exhaustion | Pooled `DATABASE_URL` (transaction mode) for runtime; direct/session connection only for migrations; small per-instance pool; statement timeout. |
| Transaction-mode pooling vs session state | Only transaction-local `set_config(..., true)`; never `SET` at session level; no advisory session locks. |
| Prisma interactive transactions + RLS context | The `withUser()`/`withTenant()` helpers (D-024) wrap every use case in one interactive transaction; tested for context leakage between requests (concurrent-request test). Prisma's own RLS extension is described by community as not production-ready — we use our own minimal, tested helper. |
| Prisma 7/8 churn | Exact pins; upgrade only via a dedicated PR with full DB test suite. |
| Prisma schema vs hand-written SQL drift | CI applies migrations to empty DB, runs `prisma migrate diff`, and runs invariant tests. |
| Next.js 16 behavioural changes (caching, request APIs, middleware naming) | Follow bundled docs; never code from memory of earlier majors. |
| Heavy reports in serverless time limits | SQL aggregation, date-bounded + paginated, indexes company-first; revisit with worker only if measured. |
| Dense accounting UX in a web app | Keyboard-first entry grid designed in the Phase 1C prototype; accessibility checks; mobile-friendly read views first. |
| Supabase direct DB host may be IPv6-only on some plans | Verify when setting up CI; use session pooler for CI migrations if needed. |

## 5. Local development environment
Observed 2026-11-26: Node 24.12.0, npm 11.6.2, pnpm 10.33.0, git (global identity configured), GitHub CLI installed but **not logged in**, **Docker 29.9.2 running**. Not installed: `psql`, Supabase CLI. Plan (D-020): Supabase CLI as a pinned devDependency runs the local Postgres + Auth stack in Docker; `psql` is used inside the container. pnpm 10 does not run dependency build scripts unless allow-listed (`onlyBuiltDependencies`) — each allow-listed package is reviewed.

## 6. Version snapshot taken BEFORE pinning (informational, 2026-11-26; superseded by §8)
next 16.4.6 · react 19.3.1 · typescript 7.0.2 (latest tag) · prisma CLI `latest` 8.0.0-rc.35 / `prev` 7.10.1 · @prisma/client 7.10.1 · @prisma/adapter-pg 7.10.1 · @supabase/supabase-js 2.119.2 · @supabase/ssr 0.12.7 · tailwindcss 4.3.5 · zod 4.6.7 · react-hook-form 7.92.0 · vitest 5.1.2 · @playwright/test 1.65.1 · decimal.js 10.6.0 · pg 8.23.1 · shadcn 4.23.1 · @tanstack/react-query 5.108.4 (not adopted initially).

## 7. Unverified items to confirm during Phase 0B (each verified at the step named in docs/phase-0b-plan.md)
Whether custom roles can hold `BYPASSRLS` on hosted Supabase (Phase 6 only); whether personal GitHub Pro suffices to enforce rulesets on a private repo (vendor docs vs community reports disagree); Dependabot on free private repos; Prisma multi-schema + location of `_prisma_migrations`; keys printed by `supabase status`; Supabase CLI local-stack RAM needs on this machine;
Prisma 7.10 config-file name and multi-schema support; Supabase key naming (publishable vs anon) and recommended server-side session verification call; Supabase direct-connection IPv6 constraint; current Vercel/Supabase prices and plan limits; Next 16 Server Action CSRF/origin behaviour.

## 8. Pinned toolchain (queue item Q1, verified 2026-11-26)
All exact versions in `package.json`; lockfile committed. "Published" is the registry publish date; the pnpm policy refuses anything younger than 7 days.

| Package | Version | Published | Role / note |
|---|---|---|---|
| next | 16.4.6 | 2026-11-09 | App Router, Turbopack default bundler |
| react, react-dom | 19.3.1 | 2026-10-14 | |
| typescript | 5.9.3 | 2025-09-30 | **Not 7.0.2** (no JS compiler API for typescript-eslint); TS ≥ 5.1 required by Next |
| @types/node | 24.19.2 | 2026-10-09 | matches Node 24 (newer patches were < 7 days old) |
| @types/react, @types/react-dom | 19.3.0 | 2026-09-09 | |
| eslint | 10.15.0 | 2026-11-13 | 9.x is registry-deprecated; narrow peer allowance for 3 plugins |
| eslint-config-next | 16.4.6 | 2026-11 | flat config; `next lint` no longer exists |
| eslint-config-prettier | 10.1.8 | 2025-07-18 | |
| prettier | 3.10.1 | 2026-11-12 | |
| tailwindcss, @tailwindcss/postcss | 4.3.5 | 2026-11-06 | Tailwind v4 via PostCSS |
| tw-animate-css | 1.4.0 | 2025-09-24 | imported by the shadcn preset |
| class-variance-authority | 0.7.1 | 2024-11-26 | used by the shadcn Button |
| cn | 0.5.2 | 2026-11-02 | official shadcn-ui class-name helper (repo `shadcn-ui/cn`, no install scripts) |
| radix-ui | 1.8.1 | 2026-10-12 | Radix primitives (Button uses `Slot`) |
| server-only | 0.0.1 | 2022-09-03 | build-time guard for server-only modules |
| vitest | 5.1.1 | 2026-11-18 | needs `vite` as an explicit peer |
| vite | 7.3.8 | 2026-11-09 | vitest peer |
| fast-check | 4.10.3 | 2026-11-18 | property-based tests (dev). 4.11.0 was < 7 days old when pinned |
| prisma (CLI, dev) | 7.10.1 | 2026-10-15 | migrations / diff / generate. `latest` is the 8.0 RC — not used (D-003) |
| @prisma/client | 7.10.1 | 2026-10-15 | query client, driver-adapter based (runtime) |
| @prisma/adapter-pg | 7.10.1 | 2026-10-15 | Prisma 7 driver adapter (runtime) |
| pg | 8.23.1 | 2026-09-30 | PostgreSQL driver (runtime); also used by DB scripts/tests |
| @supabase/auth-js | 2.119.2 | 2026-11-19 | Auth client used DIRECTLY (not supabase-js/ssr), server-side only (D-034) |
| @playwright/test | 1.65.1 | 2026-11-13 | end-to-end tests (dev); browsers are NOT installed by pnpm: installed Edge locally, `playwright install chromium` in CI |
| @types/pg | 8.23.1 | 2026-08-17 | types (dev) |
| effect (override) | 3.22.1 | 2026-07-30 | forced over `@prisma/config`'s 3.20.0 to clear GHSA-7589-6fvf-x4pw (D-033) |
| supabase/postgres (image) | 17.12.0.000 | 2026-11-13 | local Postgres, pinned by digest in `infra/local/compose.yaml` (D-030) |
| supabase/gotrue (image) | v2.198.0 | 2026-11-16 | local Auth, pinned by digest (D-030) |
| big.js | 7.0.1 | 2025-04-21 | **test-only oracle** for the Money property tests (strict mode); not used by application code |
| @types/big.js | 7.0.0 | 2026-05-21 | types for the oracle (dev) |
| shadcn (CLI) | 4.23.0 | 2026-10-27 | **not installed**; run via `pnpm dlx shadcn@4.23.0` |
Runtime: Node 24.12.0, pnpm 10.33.0 (`engines` + `packageManager`). `pnpm audit` / `--prod`: no known vulnerabilities (2026-11-26).

**Resolved/verified in Q1 (from §7 "unverified"):** Next 16 behaviour was read from the installed docs (see the Q1 update in `docs/phase-0b-plan.md`): Route Handlers are not cached by default; `next lint` removed; `middleware` renamed `proxy` and documented as *not* a session/authorization solution; Cache Components are opt-in (left off); `agentRules` managed `AGENTS.md` block is on by default (kept). **Still unverified** (belong to later steps): Prisma 7.10 config/multi-schema behaviour, Supabase key naming and session-verification behaviour (Q5), hosted-vendor behaviour, Dependabot on free private repos, Next 16 Server Action origin checks.
