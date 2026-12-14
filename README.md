# Khata Grid

A modern, multi-company **accounting and inventory SaaS** inspired by Tally's workflows — India-first (INR, GST, April–March financial year), double-entry at the core, with a beginner-friendly guided interface and Tally-style depth.

> **Status (2026-11-29): Phase 0B complete; Phase 1A (identity completion, company setup, financial years, audit infrastructure, invitations with delivery disabled) implemented locally and tested — see [docs/phase-1a-release-readiness.md](docs/phase-1a-release-readiness.md) for what is done, what is partial and what needs the owner.** Execution is delegated to the assistant (D-026). Not production-ready: SD-02 and SD-13 are open, MFA is not built, CI has never run (no remote), backups are untested. Nothing has been pushed or deployed. Evidence log: `prompts.md`; decisions: [docs/decisions.md](docs/decisions.md); items needing an accountant: [docs/ca-review-items.md](docs/ca-review-items.md).

## Key properties
- Full double-entry accounting; every posted voucher balances; exact decimal arithmetic (no floats).
- Draft vs posted vouchers; posted vouchers are immutable; corrections are reversals that preserve audit history.
- Multiple companies and users; role-based permissions; tenant isolation guarded by PostgreSQL row-level security as defence in depth (not a boundary against a compromised application — see [docs/security-design-review.md](docs/security-design-review.md)).
- Reports (Daybook, Ledger, Trial Balance, P&L, Balance Sheet) derive only from posted entries.
- Perpetual inventory and GST (phased; rules validated by a Chartered Accountant before implementation).

## Proposed stack
Next.js · React · TypeScript · Tailwind CSS · shadcn/ui · PostgreSQL · Prisma · Supabase (Postgres + Auth only) · React Hook Form + Zod · Vitest · Playwright · GitHub Actions · Vercel (Mumbai region; the Pro plan needed for commercial use is proposed, not approved — D-018). Review and required changes: [tech.md](tech.md).

## Documentation map
| Document | Purpose |
|---|---|
| [context.md](context.md) | Product scope, personas, invariants (`INV-xx`), glossary, Phase 0 findings |
| [architecture.md](architecture.md) | System design, tenancy, auth, posting engine, security risks, env/secrets, testing, CI/CD, deployment & backup, folder structure |
| [tech.md](tech.md) | Stack verdicts, additions, rejected options, risks, version snapshot |
| [db.md](db.md) | PostgreSQL design: tables, DB-enforced rules, RLS, reporting queries |
| [roadmap.md](roadmap.md) | Phased plan with dependencies and exit criteria |
| [docs/decisions.md](docs/decisions.md) | Decision log (`D-xxx`) and open questions (`Q-xxx`) |
| [docs/DEVELOPMENT_STANDARD.md](docs/DEVELOPMENT_STANDARD.md) | **Mandatory** Vibe Coding → Production-Ready SaaS Build Standard (verbatim, owner-supplied) |
| [docs/phase-0b-plan.md](docs/phase-0b-plan.md) | Execution update (Step A results), documentation review log, Phase 0B plan (steps A–F, walking skeleton, acceptance criteria) |
| [docs/decision-audit.md](docs/decision-audit.md) | Every decision: exact statement, status, recommendation, which step it blocks |
| [docs/money.md](docs/money.md) | Money module guide: rules, API, exclusions (rounding policy open), database hazards, tests |
| [docs/tenant-input-reviews.md](docs/tenant-input-reviews.md) | Registry of reviewed browser-supplied tenant ids (lint-enforced, D-028) |
| [docs/security-design-review.md](docs/security-design-review.md) | Threat model for session variables/RLS, session verification, roles, `SECURITY DEFINER`, migration table |
| [docs/templates/feature-spec.md](docs/templates/feature-spec.md) | Per-feature plan/design template (embeds the standard's Definition of Done) |
| [CLAUDE.md](CLAUDE.md) | Binding references to the standard plus project-specific rules for AI-assisted development |

The documents are cross-referenced by ID; if one changes, the others must be updated in the same change.

## Getting started (local development)

**Prerequisites:** Node.js 24 (see `.nvmrc`), pnpm 10.33.x (the version pinned in `packageManager`), git. **Docker Desktop is needed for the database tests and `pnpm verify` (local Postgres + Auth; no cloud account, nothing hosted).** `engine-strict` is on, so the wrong Node/pnpm version fails fast.

```bash
pnpm install --frozen-lockfile   # installs exactly what pnpm-lock.yaml pins
pnpm dev                         # http://localhost:3000 (Next.js dev server, Turbopack)
```

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Development server / production build / production server |
| `pnpm lint` · `pnpm lint:fix` | ESLint (`--max-warnings 0`) including the project guardrails |
| `pnpm typecheck` | `prisma generate && next typegen && tsc --noEmit` (strict TypeScript) |
| `pnpm format` · `pnpm format:check` | Prettier (docs, generated shadcn components and the vendored stylesheet are excluded) |
| `pnpm test` · `pnpm test:watch` | Vitest unit tests and the lint-guardrail tests |
| `pnpm db:up` · `pnpm db:setup` | Start the local Postgres + Auth stack (Docker) and bring it to the current schema (roles, migrations, Prisma client). Idempotent. |
| `pnpm db:migrate` · `pnpm db:drift` · `pnpm db:down` · `pnpm db:reset` | Apply pending migrations · fail on drift from `schema.prisma` · stop the stack · delete the local database volume. See [docs/runbooks/migrations.md](docs/runbooks/migrations.md). |
| `pnpm db:dev-env` | Create `.env.local` (git-ignored) with the local `DATABASE_URL` and `AUTH_API_URL` so `pnpm dev` / `pnpm start` work. Run by `db:setup`. |
| `pnpm hygiene` · `pnpm audit:deps` · `pnpm hooks:install` | Name-based repository checks (secret-shaped files, case collisions, CRLF) · dependency audit (needs the network) · enable the git hooks. See [docs/runbooks/ci.md](docs/runbooks/ci.md). |
| `pnpm db:seed` | **Dev/test only.** Create the demo users (through the real Auth service) and two demo companies in the LOCAL stack: alice, bob, carol (`@demo.example.test`); the password is `DEMO_USER_PASSWORD` in the git-ignored `infra/local/.env`. |
| `pnpm e2e` · `pnpm e2e:full` | Playwright end-to-end tests against the production build, real Auth and real PostgreSQL (installed Edge locally; `e2e:full` builds first). `pnpm verify` runs `e2e`. |
| `pnpm test:db` | Database tests (roles, grants, RLS, numeric round-trip, migrations) against the real local database. |
| `pnpm verify` | **Local quality gate** — hygiene, format:check, lint, typecheck, test, test:db, build, scan:bundle, e2e. Run before every commit; never merge on red. Needs `pnpm db:up && pnpm db:setup` first. |

**Environment variables:** none are required yet. `.env.example` is the template (placeholders only); real values go in untracked `.env.local`. Validated variables arrive with queue item Q3.

**Project layout (src/ is the application)**
```
src/app/                 Next.js App Router: layout, pages, route handlers (api/health)
src/components/ui/       shadcn/ui components (generated; formatted exactly as upstream)
src/lib/                 shared foundation code (utils.ts, money/); must not import modules/components/app
src/modules/             (future) domain modules; import each other only via their public index
tests/lint/              tests that run the real ESLint config against bad/good code
tools/eslint-plugin-khata/  local lint rules (money, tenant-id input, server-only)
docs/                    decisions, standard, plans, security review, runbooks
```

**Guardrails enforced by `pnpm lint`** (verified by `tests/lint/*.test.ts`, including a permanent suite of realistic bypass attempts; they are guardrails, **not proofs**: a determined or careless author can still get around a name-based check, and the known gaps are listed in the tests as expected failures):
- no floating-point money — name-based (D-007; the `Money` type is the real protection);
- no unreviewed tenant id in browser-supplied input: Zod schemas and request reads such as `formData.get("companyId")` need a `tenant-input-reviewed: TIR-nnn <reason>` tag registered in `docs/tenant-input-reviews.md` — a legitimate company selector is allowed (D-006 as amended, D-028);
- `server-only` required for repositories/services/DB files **and** for any file that reads `process.env` or imports database/server packages; `"use client"` files may not import them;
- module boundaries (D-001), including relative-path and dynamic-import escapes, and no `$queryRawUnsafe` / `$executeRawUnsafe`;
- the guardrails also cover JS files and a stray root `app/`/`pages/` folder, and `tests/structure/layout.test.ts` fails if such a folder exists.

**Dependency policy:** every dependency is an exact version; `pnpm-lock.yaml` is committed; pnpm refuses package versions published less than 7 days ago (`minimumReleaseAge`); dependency install scripts do not run (allow-list is empty and reviewed in `pnpm-workspace.yaml`). Add a dependency with `pnpm add <name>@<exact version>`, check its publish date and licence, and run `pnpm audit` and `pnpm verify`.

**Adding a shadcn/ui component:** `pnpm dlx shadcn@4.23.0 add <component>` (pinned, not installed as a dependency). Review the generated files and any dependency it adds before committing. The CLI package is deliberately not a dependency; its stylesheet is vendored in `src/app/shadcn-tailwind.css` (see its header).

## Security
Do not commit secrets. Report vulnerabilities privately to the maintainers (contact process to be defined in Phase 0B Step A).
