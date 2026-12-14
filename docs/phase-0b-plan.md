# Phase 0B — Documentation Review Log and Engineering Foundation Plan

> Status (updated 2026-11-27): **Steps A–F and the walking skeleton are implemented (queue items Q0–Q7; completion records in `prompts.md`).** The owner accepted this document as the plan on 2026-11-26; decisions taken while executing it are in `docs/decisions.md` (D-026…D-037, `Accepted (delegated)` where not owner-approved). Original text below is the plan as written.
> Governing standard: [DEVELOPMENT_STANDARD.md](DEVELOPMENT_STANDARD.md) (mandatory, D-019). This plan is the feature spec for Phase 0B (standard §1) and embeds its Definition of Done (§5, below).
> Related: [decisions.md](decisions.md) (D-xxx / Q-xxx) · [../roadmap.md](../roadmap.md) · [../architecture.md](../architecture.md) · [../db.md](../db.md) · [../tech.md](../tech.md)

---

# Execution update — 2026-11-26: Step A completed and audited

> This section is dated and additive. The review log (Part 1) and the plan (Part 2) below are kept as written, except where Part 2 wording was corrected for status (marked *corrected 2026-11-26*).

## U.1 Repository state at the end of Step A
| Item | State |
|---|---|
| Step A | **Completed** |
| Branch | `main` |
| Commit | `0d5171f8304e206cec03906b2865c21e62c9136e` (single commit, 15 files, 1,372 lines) |
| Working tree | **Clean** at that commit |
| GitHub remote | **None** (owner creates the private repository; see [runbooks/github-setup.md](runbooks/github-setup.md)) |
| Next.js scaffold | **None** |
| Dependencies installed | **None** (no `package.json`, no `node_modules`) |
| Database | **Not started, not modified** |
| Supabase / Vercel / GitHub resources | **Not touched / not changed / not created** |
| Files in the initial commit (15) | `.gitattributes`, `.gitignore`, `CLAUDE.md`, `README.md`, `SECURITY.md`, `architecture.md`, `context.md`, `db.md`, `roadmap.md`, `tech.md`, `docs/DEVELOPMENT_STANDARD.md`, `docs/decisions.md`, `docs/phase-0b-plan.md`, `docs/runbooks/github-setup.md`, `docs/templates/feature-spec.md` |
| Deviation from the plan's wording | The plan said the first commit would hold "the 11 documentation files"; it holds the documentation set plus `.gitignore`, `.gitattributes`, `SECURITY.md` (15 files) |
| **Known defect in that commit** | `docs/decisions.md` in commit `0d5171f` wrongly marks D-001…D-007, D-009…D-011, D-013…D-016, D-020, D-022…D-024 as *Accepted*. Corrected in the working tree (uncommitted, awaiting your instruction). **Do not push `0d5171f` as the record of approvals; commit the corrections first if you want the remote to be accurate.** *(Superseded 2026-11-26, Q0: corrections committed as `75d97c3`; see the Q0 update below.)* |

## U.2 Step A acceptance criteria
| AC | Result | Evidence |
|---|---|---|
| AC-A1 one clean commit with only intended files; clean tree | **Met** | `git log`: 1 commit; `git status`: clean; 15 files listed above |
| AC-A2 `.gitignore` excludes secrets/generated/local files; `.env.example` allowed | **Met** | U.4 |
| AC-A3 Gitleaks scan: 0 findings (or explained) | **Met** | U.3 — Gitleaks 8.30.1, history + working tree, 0 findings; positive control passed |
| AC-A4 `github-setup.md` exists and is honest about enforceability | **Met** | `docs/runbooks/github-setup.md` §7 |

## U.3 Gitleaks scan (replaces the earlier pattern-only scan as the AC-A3 evidence)
- **Tool/version:** Gitleaks **8.30.1** (release v8.30.1, published 2026-03-21 by the project's maintainer account; <https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1>). Windows x64 asset `gitleaks_8.30.1_windows_x64.zip`.
- **Integrity verification:** SHA-256 `d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e` matched in three places: computed locally, the release's `gitleaks_8.30.1_checksums.txt`, and GitHub's API digest for the asset. Zip listing inspected before extraction (3 entries, no unsafe paths). SHA-256 of the extracted `gitleaks.exe`: `17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c`. **Limit:** the release publishes no signature or provenance file, so this proves integrity against the release page, not an independent authenticity proof.
- **Handling:** downloaded and extracted into a fresh scratch directory **outside the repository**; not installed system-wide; nothing added to the project.
- **Commands (current CLI per `gitleaks --help`: `git` and `dir` sub-commands):**
  - History: `gitleaks git --no-banner --no-color --redact -v --report-format json --report-path <scratch>/history-report.json --exit-code 1 .`
  - Working tree: `gitleaks dir --no-banner --no-color --redact -v --report-format json --report-path <scratch>/dir-report.json --exit-code 1 .`
- **Scope:** history = 1 commit (`0d5171f`); working tree = 15 files, ~147 KB; built-in default ruleset (no custom config, no `.gitleaksignore`); `--redact` on so no secret value can appear in output.
- **Result:** history — "1 commits scanned … no leaks found", exit code 0, report 0 findings. Working tree — "no leaks found", exit code 0, report 0 findings.
- **Positive control:** a throwaway repository in the scratch directory (outside the project) holding a fake AWS access key and a fake GitHub token → Gitleaks reported 2 findings (`aws-access-token`, `github-pat`), exit code 1, and the fake values were absent from both the JSON report and the console (redaction verified).
- **Limits:** pattern- and entropy-based, so it cannot find secrets that match no rule; the history is a single commit, so history coverage is trivial today. To be re-run in Step F (pre-commit hook and CI) and before any push.
- Replaces the earlier hand-written pattern scan, whose path check had a regex-escaping false negative that was caught and corrected.

## U.4 `.gitignore` verification (commands and actual results)
1. `git check-ignore -q -- <path>` loop: 38 sensitive/generated paths **ignored**, 15 must-track paths **not ignored** → PASS.
2. Behavioural test in a scratch **clone** (so the real working tree stayed untouched): `git clone` → created 22 sensitive-pattern files (`.env`, `.env.local`, `.env.production`, `.ENV`, `secret.pem`, `server.key`, `dump.sql.gz`, `backup.dump`, `local.sqlite`, `imports/customers.csv`, `exports/ledger.xlsx`, `node_modules/…`, `.next/…`, `supabase/.env`, `supabase/.temp/…`, `coverage/…`, `test-results/…`, `next-env.d.ts`, `tsconfig.tsbuildinfo`, `service-account-prod.json`, `.claude/settings.local.json`, `backups/prod.sql`) and 7 legitimate files (`.env.example`, `supabase/.env.example`, `supabase/config.toml`, `prisma/migrations/0001/migration.sql`, `tests/fixtures/a/b.csv`, `.vscode/extensions.json`, `package.json`) → `git add -A --dry-run` listed **exactly the 7 legitimate files and none of the 22** → PASS.
3. `git check-ignore -v` attributed the matching rule for 10 representative paths (e.g. `.gitignore:11:*.env`, `.gitignore:17:*.pem`, `.gitignore:67:imports/`).
- **Observation (not a failure):** on Windows `core.ignorecase=true`, so `.ENV` was ignored; on a case-sensitive file system (Linux CI) it would not match `.env*`. Low risk; to be reviewed in Step F (case-insensitive patterns or the gitleaks net).

## U.5 Closeout corrections made 2026-11-26 (working tree, **not committed** at the time — *superseded: committed as `75d97c3`, see the Q0 update*)
1. Decision statuses corrected: only D-008, D-017, D-018, D-019, D-021, D-025 are Accepted; all others Proposed (`decisions.md`).
2. `decision-audit.md` created (exact statements, status, recommendations, step-blocking analysis).
3. `security-design-review.md` created; amendments proposed on D-002, D-005, D-006, D-011, D-015, D-016, D-024; open security decisions SD-01…SD-12 recorded (`decisions.md` Part E).
4. D-025 recorded (mandatory stop after every step); wording in this plan, `CLAUDE.md`, `roadmap.md`, `README.md` corrected.
5. Overclaims about tenant isolation withdrawn in `README.md`, `context.md`, `db.md`, `architecture.md`.
6. Starting-state/status wording corrected in this document (marked below).

## U.6 Proposed additions to the Phase 0B acceptance criteria (pending approval; existing ACs unchanged)
AC-C8 (SECURITY DEFINER catalog test) · AC-C9 (privilege-matrix test, `auth` isolation, `_prisma_migrations`) · AC-C10 (FORCE + owner behaviour documented) · AC-E8 (documented-limitation test: `app_runtime` can set another user's context) · AC-E9 (lint: unsafe raw SQL, session-level `set_config`) · AC-E10 (forged/expired/absent session rejected; no `getSession()` authorization) · AC-E11 (identical response for non-member vs nonexistent company). Definitions: [security-design-review.md](security-design-review.md) §10.

## U.7 Not verified
No database, Supabase stack, Next.js or CI has been run in this session; all PostgreSQL-behaviour statements in the security review are documented behaviour that Step C must demonstrate. GitHub-side settings and enforcement are unverified until you create the repository. The Gitleaks binary's authenticity beyond the release-page checksum is unverified. The existing Supabase Pro project (region, JWT signing-key type, roles) has not been inspected.

## U.8 Execution control (D-025)
Mandatory stop after every implementation step. After each step: changed files · migrations · actual tests and results · acceptance criteria met/unmet · security observations · unresolved decisions · what was not verified. Step B starts only on your explicit approval.

---

# Execution update — 2026-11-26 (Q0): Step A closeout committed; approvals reconciled

| Item | State |
|---|---|
| Queue item | **Q0 — Step A closeout corrections: DONE** (see `prompts.md` — saved under the name `prompts (2).md` at the time) |
| Closeout commit | `75d97c335f92a27817522b5f3758b8a7a787b7c1` — separate commit on top of the baseline; **baseline `0d5171f8304e206cec03906b2865c21e62c9136e` is intact** (not amended) |
| Content of the closeout commit | 10 documentation files (8 modified, 2 new): decision-status corrections, security amendments, D-025, Part E, decision audit, security review, execution-update wording |
| Verification before commit | Diff read line by line; `git diff --cached --check` clean; the only removed lines in `decisions.md` were the wrongly-Accepted headers and the old status paragraph; Part 1 of this file byte-identical to the baseline; Gitleaks 8.30.1 (binary SHA-256 unchanged) — staged changes (72 KB), full history (1 commit, 147 KB) and whole working tree (233 KB): **0 findings**, `--redact` on |
| Approved-list reconciliation | The queue file's list of currently approved decisions (D-008, D-017, D-018, D-019, D-021, D-025) matched the log exactly. The file additionally records **D-001, D-006 (owner's amendment), D-007 (principle only) and D-013** as newly approved; these were not yet in the log and were **recorded in the follow-up documentation commit** (the commit that contains this section) |
| Conflict found and fixed | `CLAUDE.md`, `architecture.md` and this plan's Step B said "never add `company_id` to input schemas"; the approved D-006 amendment forbids a blanket rule. Wording corrected (this plan's Step B text and AC-B4 are marked *corrected 2026-11-26*) |
| Remote / push | None created / none made |
| Not part of any commit | `prompts (2).md` — the owner's execution file; it is untracked and was deliberately left out *(superseded: renamed to `prompts.md` and committed afterwards — see its execution log)*. Its name differs from the `prompts.md` referenced in instructions; the owner decides whether to rename and track it |
| Next eligible item | Q1 (Step B) — **PENDING APPROVAL**; starts only after the owner reviews this report and says `APPROVE NEXT STEP` *(superseded: Q1 done — see the Q1 update)* |

---

# Execution update — 2026-11-26 (Q1): Step B Next.js scaffold and developer tooling DONE

| Item | State |
|---|---|
| Queue item | **Q1 — Step B: DONE** |
| Commit | `e14d538` — scaffold, tooling and guardrails (29 files); docs in the follow-up commit. No push, no remote. |
| Scope kept | Application shell and developer tooling only. **No** database, Prisma, Supabase, authentication, hosted resources, accounting features or deployment. |
| Next.js docs read (installed copy, `node_modules/next/dist/docs/`) | `01-app/01-getting-started/01-installation.md` (manual install, TypeScript, linting) · `03-api-reference/05-config/03-eslint.md` (full) · `03-api-reference/05-config/02-typescript.md` (full intro incl. "Using TypeScript 7"; headings and `next-env.d.ts`/typegen sections) · `03-api-reference/06-cli/next.md` (`typegen`, `dev`, `build`) · `01-getting-started/11-css.md` (Tailwind) · `01-getting-started/02-project-structure.md` and `03-api-reference/03-file-conventions/src-folder.md` · `01-getting-started/05-server-and-client-components.md` ("Preventing environment poisoning") · `02-guides/environment-variables.md` and `02-guides/data-security.md` (headings/key statements) · `01-getting-started/16-proxy.md` (limitations) · `01-getting-started/15-route-handlers.md` + `03-file-conventions/route.md` (caching, signatures) · `03-api-reference/05-config/01-next-config-js/` `agentRules.md`, `cacheComponents.md`, `turbopack.md` (root directory), `02-guides/ai-agents.md` (managed instructions), `02-guides/upgrading/version-16.md` (Node/TypeScript minimums, ESLint flat config, `middleware`→`proxy`) · plus `node_modules/next/dist/server/lib/generate-agent-files.js` (confirmed it writes only `AGENTS.md`). Some pages were read in part (headings/targeted sections), as noted. |
| Version findings | See `docs/decisions.md` D-013 "Verification results" and `tech.md` §8. TypeScript 5.9.3 (TS 7 unsupported by typescript-eslint); ESLint 10.15.0 (9.x deprecated) with a narrow peer allowance; Vitest 5.1.1 + vite 7.3.8; 7-day release-age policy. |
| Evidence | `pnpm verify` passes (format:check, `lint --max-warnings 0`, typecheck, **58 tests**, build); the same in a **fresh clone** installed with `pnpm install --frozen-lockfile`; `pnpm audit` and `pnpm audit --prod`: no known vulnerabilities; HTTP smoke of the production server (200/405/404, headers) and `next dev`; real screenshots at 360/768/1280 px; Gitleaks 8.30.1 staged scan 0 findings. |
| AC-B1 install/pins/lockfile | **Met** — all 20 direct dependencies are exact versions (checked by script); lockfile committed and reproducible (deleted and re-resolved: byte-identical); `pnpm install --frozen-lockfile` succeeds in a fresh clone |
| AC-B2 strict TS; typecheck/lint/format/build pass | **Met** — `strict` + `noUncheckedIndexedAccess`; all four pass |
| AC-B3 app starts; `/api/health` 200 without secrets; responsive | **Met** — verified with the production and dev servers; layout checked visually at 360 (true 360 px viewport via iframe), 768 and 1280 px. Not a screen-reader or cross-browser test (Edge only) |
| AC-B4 lint guardrail fixtures fail lint | **Met, with the D-006 correction** — 54 guardrail tests run the real ESLint config; additionally four deliberately bad files made `pnpm lint` exit 1 with 8 errors, then clean after removal. The tenant-id rule is **not** a blanket ban (reviewed schemas allowed) |
| AC-B5 docs cited | **Met** — list above |
| Defect found and fixed during Q1 | **Intermittent test timeout.** One `vitest` run (during evidence gathering, after the scaffold commit) failed: the first guardrail test timed out at 30 s because it paid ESLint's one-time cold start (Next config + typescript-eslint + plugins loaded from a slow filesystem). Fixed in a follow-up commit by warming ESLint up once in `beforeAll` with its own 180 s timeout. Afterwards: 5 consecutive normal runs and 2 runs under saturated CPU all passed (58/58). The fix is supported by this evidence, not proven against every possible environment. `.vitest/` (Vitest 5's output folder) was also added to `.gitignore`. |
| Known limits | The money rule is a **naming heuristic** (e.g. `gross.toFixed(2)` was *not* flagged because `gross` is not a money-like name); the real guard is the Money module (Q2). No CI exists yet (Q6): `pnpm verify` is a local gate and GitHub cannot block merges on the Free plan (D-021). |
| Next eligible item | Q2 (Step D Money module) — its first action is a **decision proposal** for scale/precision/range/serialization/rejection rules (D-022, Q-006a); implementation only after you approve. Q3's stated prerequisite (Q1) is now met, but the queue order puts Q2 first. Neither starts without `APPROVE NEXT STEP`. |

---

# Part 1 — Documentation review log

All eight original documents were re-read in full against the checks you listed. **Approved decisions were not changed**; the two you approved were recorded in the detail you gave (D-017, D-008). Every other change is listed below with its reason.

## 1.1 Material changes
| # | Finding | Category | Change made | Where |
|---|---|---|---|---|
| R1 | The standard was stored as `build-standard.md` and `CLAUDE.md` carried **condensed copies** of its rules and checklist — the "shorter replacement" you prohibited. | Standard compliance | Renamed to `docs/DEVELOPMENT_STANDARD.md` (verbatim). `CLAUDE.md` now makes it binding *in full*, defines §5 as the project's Definition of Done by reference, and contains no paraphrased copy. §5 is embedded verbatim in the feature-spec template. | CLAUDE.md, docs/templates/feature-spec.md, D-019 |
| R2 | **RLS design could not support "show my companies".** The template required `app.company_id`, which does not exist before a company is selected; and creating a company was impossible for a non-member. | Contradiction / missing tenancy requirement | Added two contexts, `withUser()` and `withTenant()`, narrow user-scoped policies on `memberships`/`companies`, and company creation only through a reviewed `SECURITY DEFINER` function. | **D-024**, architecture §5, db.md §4/§6 |
| R3 | **Opening balances as ledger columns sit outside double-entry** (INV-01) — a hidden accounting-rule assumption. | Unclear accounting rule | Removed the columns from the ledger sketch; raised **Q-017** (columns vs a posted opening-balance voucher; treatment of any difference needs a CA). Recommendation (not assumed): system opening voucher. | db.md, decisions Q-017, roadmap 1B |
| R4 | **Phase order/numbering did not match your plan** (your Phase 0B and "Phase 1: Core Accounting"), and financial years sat in the same phase as the chart of accounts although voucher numbering and opening balances depend on them; company creation/audit infra were not placed before the first accounting write. | Dependencies in wrong order | Renumbered: **0B** foundation + skeleton → **1A** identity completion, company setup, financial years, audit infra → **1B** chart of accounts → **1C** vouchers & posting → 2 reports → 3 inventory → 4 GST → 5 year-end → 6 launch. A mapping table is in the roadmap; all cross-references updated. | roadmap.md and every phase reference |
| R5 | `Q-006` (rounding) was listed as blocking Phase 4 vouchers, but manual vouchers need only an *entry-precision* rule, while computed amounts need real rounding policy — an ordering inconsistency. | Dependency / unclear rule | Split into **Q-006a** (entry precision, needed in 1C) and **Q-006b** (computed values, needed before Phases 3–4). Both remain **open**; no rule invented. Money module ships without rounding/multiplication/division (D-022). | Q-006, D-022, roadmap |
| R6 | **Unsupported vendor assumptions.** (a) Branch protection/CodeQL/push protection were stated as available — they are not for free *private* repos; (b) `gitleaks-action` was implied free — v2 needs a licence key for org repos; (c) `BYPASSRLS` on a hosted Supabase custom role was assumed. | Unsupported assumptions | (a)(b) verified from vendor docs 2026-11-26 and documented; **new Q-016 / D-021** asks you to choose A public / B private-unenforced / C paid. (c) marked *unverified*, deferred to Phase 6 with a fallback. | D-018(d), D-021, Q-016, architecture §11, tech §2/§7, db.md §2 |
| R7 | **Walking skeleton needs real auth but docs only said "Supabase"**; no local Auth story, and two migration systems (Prisma vs Supabase CLI) were possible. | Missing requirement / conflict risk | **D-020**: Supabase CLI local stack for Postgres + Auth (dev, tests, CI); Prisma Migrate is the sole schema-migration tool; `users` has no FK into `auth`. | D-020, tech, db.md |
| R8 | Voucher correction detail was thin: no "replacement" step, no link, drafts-editable not explicit. | Incomplete acceptance criteria | D-008 now states the four approved rules; `vouchers.replaces_voucher_id` added; architecture §7 describes reverse + replace. | D-008, db.md, architecture §7 |
| R9 | Missing requirements: JWT-claim policy, switching semantics, and **extensibility for a future firm layer** (single access-resolution point). | Missing tenancy/security | Added to D-017/D-011, architecture §6. No organisation table or UI is created. | D-017, D-011, architecture §5–6 |
| R10 | `_prisma_migrations` (Prisma's table) could be exposed by the Supabase Data API; migration/rollback procedure undefined. | Missing security requirement | Revoke grants + test; `docs/runbooks/migrations.md` planned in Step C (forward-fix policy). | db.md §10 |
| R11 | Stale facts: Docker "not running", Phase 1 blockers (Q-011 sizing, Q-014 spend) that do not actually block local foundation work. | Wrong dependencies | Updated; Q-011 → Phase 2, Q-014 → Phase 6; Phase 0B blocked only by your plan approval (Q-015/Q-016 only when the GitHub remote is created). | decisions, roadmap, context |

## 1.2 Checked and left unchanged
INV-01…INV-11 · D-001…D-007, D-009, D-010, D-012…D-016 · money scales (still provisional) · reporting approach · security risk register S1–S18 (extended, not reduced) · env-var policy. No contradictions found between architecture, database and roadmap beyond those fixed above.

## 1.3 Still open (not changed, by your instruction)
Q-002 inventory valuation · Q-003 GST scope · Q-005 year-end · Q-006a/b rounding · plus Q-007 (retention), Q-008 (numbering), Q-009 (import), Q-010 (billing), Q-011 (scale), Q-012 (currency), Q-013 (Tally parity), Q-015/Q-016 (GitHub), Q-017 (opening balances). Each is tied to the phase that needs it (decisions.md Part B).

---

# Part 2 — Phase 0B execution plan

## 2.1 Objective, scope, non-scope
**Objective:** a production-oriented engineering foundation — source control, Next.js scaffold, PostgreSQL/Prisma, exact-decimal Money module, security foundation, CI, and a **walking skeleton** with real sign-in and verified tenant isolation.
**Out of scope (explicit):** any accounting module (groups, ledgers, vouchers, reports, inventory, GST, financial years), sign-up/invitations/MFA/roles UI (Phase 1A), staging/production deployment, paid services, hosted Supabase/Vercel projects, creating the GitHub remote (unless you approve Step A.3).

## 2.2 Starting state at plan time (*corrected 2026-11-26: historical — current state is in the Execution update, U.1*)
Empty git-less folder (at plan time; the documentation set has since been written) · Node 24.12 · pnpm 10.33 · git with identity configured · gh installed, **not logged in** · **Docker 29.9.2 running** · `psql` and Supabase CLI not installed · Next.js docs not available until installed (rule: read `node_modules/next/dist/docs/` first).

## 2.3 Execution order and dependencies
Steps keep your A–F labels; **execution order differs where dependencies require it**:
```
A Source control ─► B Scaffold ─► D Money (needs B) ─► E1 Env validation/server-only (needs B)
                                   │
                    C Database foundation (needs B, Docker) ─► E2 Tenancy/DB access (needs C)
                                   │
                    F CI & quality (needs B,C,D,E) ─► W Walking skeleton (needs C,E2 + real Auth)
```
*(Corrected 2026-11-26 per D-025.)* **There is a mandatory stop after every implementation step.** Each step ends with a report (changed files · migrations · actual tests and results · acceptance criteria met/unmet · security observations · unresolved decisions · what was not verified) and the next step starts only on your explicit approval. Commits are made only when you ask.

## 2.4 Decisions needing your approval with this plan
> **Corrected 2026-11-26:** accepting this plan did **not** approve the decisions below. Their current status, exact wording, recommendations and which step each one blocks are in [decision-audit.md](decision-audit.md); security amendments are in [security-design-review.md](security-design-review.md). Approved: D-001, D-006 (with the owner's amendment), D-007 (principle only), D-008, D-013, D-017, D-018, D-019, D-021, D-025 (see [decisions.md](decisions.md) status block).
| ID | Decision | Recommendation |
|---|---|---|
| D-001…D-016 | Remaining first-draft architecture decisions (still `Proposed`) | Approve (or amend) — required by the standard before building |
| D-020 | Supabase CLI local stack (Docker) for Postgres + Auth; Prisma Migrate sole migration tool | Approve |
| D-021 / Q-016 | GitHub visibility & enforcement: A public · **B private, unenforced + local gate** · C paid | **B** for now, re-decide before Phase 1C |
| D-022 | Money module = exact ops only (no rounding/× / ÷/ %) until Q-006b | Approve |
| D-023 | Skeleton scope: email+password sign-in; protected record = company profile + member list; seeded demo users | Approve |
| D-024 | `withUser()` / `withTenant()` contexts; company creation via `SECURITY DEFINER` function | Approve |
| Q-015 | GitHub account/org + repo name; you run `gh auth login` | Only needed for A.3 |

---

## Step A — Source control
**What changes:** `git init -b main`; `.gitignore`; first commit = the documentation set plus `.gitignore`, `.gitattributes`, `SECURITY.md` (15 files, docs-only baseline); GitHub setup plan; security policy stub; commit-message/branching conventions.
**Risks / dependencies:** a wrong `.gitignore` could let `.env*` or build output in → write `.gitignore` *first*, run `git status --ignored` and a gitleaks scan before the first commit; git identity is already configured (I will not change it; commit emails are local metadata). The folder sits inside a shared parent workspace — verified that no parent folder is a git repository.
**A.3 GitHub (needs your approval + Q-015/Q-016):** `docs/runbooks/github-setup.md` lists exact steps — create repo (private/public per D-021), default branch `main`, Actions enabled, Dependabot, CODEOWNERS (`db/`, `prisma/migrations/`, posting module), PR template, required checks list. **I will not create the remote, push, or change plans without your explicit go-ahead.** `gh` is not logged in.
**Acceptance criteria:**
- AC-A1 `git log` shows one clean commit containing only intended files; working tree clean.
- AC-A2 `.gitignore` excludes `.env*` (except `.env.example`), `node_modules`, `.next`, build/coverage output, Supabase local volumes, Playwright artifacts, IDE files; verified with `git check-ignore -v` on sample paths.
- AC-A3 gitleaks scan of the repository: 0 findings (or findings explained).
- AC-A4 `docs/runbooks/github-setup.md` exists and states honestly which protections are enforceable under the chosen option.

## Step B — Application scaffold *(done 2026-11-26 — see the Q1 update above; the text below is the original plan, with D-006-related wording corrected)*
**What changes:** Next.js (App Router, TypeScript strict) via `create-next-app` using the version Next supports; exact-pinned dependencies; Tailwind CSS; shadcn/ui initialised (copied components only as needed — start with Button, Input, Card, Form primitives); ESLint (+ rules: no float money, module boundaries, `server-only` guards, tenant-id guardrail per the approved D-006 amendment — *corrected 2026-11-26*: no blanket ban on a legitimate company-selection input; lint flags tenant ids in ordinary business-mutation schemas unless that schema is explicitly reviewed on an allow-list), Prettier; scripts (`dev`, `build`, `lint`, `typecheck`, `format:check`, `test`, `test:db`, `e2e`, `verify`); `pnpm onlyBuiltDependencies` allow-list reviewed; `.nvmrc`/`engines`; minimal layout + health route + responsive shell.
**Rule applied first:** *before writing any Next.js application code I read the relevant guides under `node_modules/next/dist/docs/`* (routing/App Router, server actions vs route handlers, caching, request APIs, environment variables, middleware/proxy naming, headers) and note the version-specific findings in the step report. If `create-next-app` generates `AGENTS.md`, `CLAUDE.md` references it via `@AGENTS.md`.
**Risks:** TypeScript 7 `latest` vs tooling compatibility → use the TS version the scaffold supports and verify typescript-eslint/Vitest/Next; Next 16 behavioural changes; Tailwind 4 + shadcn compatibility; unreviewed postinstall scripts.
**Acceptance criteria:**
- AC-B1 `pnpm install --frozen-lockfile` succeeds; `pnpm-lock.yaml` committed; critical packages exact-pinned (no `^`/`latest`).
- AC-B2 `tsconfig` has `strict: true` (+ `noUncheckedIndexedAccess`); `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build` all pass — output recorded.
- AC-B3 App starts; `/api/health` returns 200 without touching secrets; shell renders at 360 px, 768 px and 1280 px (manual check noted).
- AC-B4 Lint rule tests: a fixture file using `parseFloat` on a money identifier, importing a server module into a client component, or declaring a tenant id in an ordinary business-mutation schema that is not on the reviewed allow-list **fails lint**, while a legitimate company-selection input passes (*corrected 2026-11-26 per the approved D-006 amendment — no blanket `company_id` ban*).
- AC-B5 Step report cites the Next.js docs pages read.

## Step C — Database foundation
**What changes:** `supabase/config.toml` (hardened: strong password minimum, rate limits, sign-ups disabled, JWT expiry) and local stack (Postgres + Auth) in Docker; schema `app`; roles `app_owner` (migrations) and `app_runtime` (DML on allowed tables only, `NOBYPASSRLS`, `statement_timeout`); `anon`/`authenticated` **no privileges on `app`**; Prisma (pinned **7.10.1** set — not the 8.0 RC CLI) with driver adapter, multi-schema `app`, `prisma.config.ts` (name verified against 7.10 docs); baseline migration with hand-written SQL for roles, extensions (`citext`, `btree_gist`), schema, grants; tables `users`, `companies`, `roles` (minimal), `memberships`, with RLS **ENABLE + FORCE** and the D-024 policies; `app.current_user_id()`, `app.current_company_id()`, `app.is_member()`; `docs/runbooks/migrations.md` (apply, verify, rollback = forward-fix, scratch-rebuild).
**Risks / dependencies:** Docker RAM and image pulls (first start can take minutes); `_prisma_migrations` exposure → revoke + test; Prisma multi-schema behaviour with `auth` present; shadow-database permissions; policy recursion (`is_member` ↔ `memberships`) → separate user-scoped policy (D-024); supabase CLI keys naming. **No hosted project is created.**
**Acceptance criteria (all executed against the real local Postgres):**
- AC-C1 `supabase start` brings up Postgres + Auth; `supabase status` healthy.
- AC-C2 Migrations apply from an **empty** database and again on a rebuilt one; `prisma migrate diff` shows no drift.
- AC-C3 Grants test: `anon` and `authenticated` have **no** privileges on any object in `app` or on `_prisma_migrations`; `app_runtime` cannot DDL; `app_runtime` is neither owner nor `BYPASSRLS`.
- AC-C4 Catalog test: every table in `app` has RLS enabled **and forced** (fails when a new table lacks it).
- AC-C5 Policy tests: user A sees only their own memberships/companies; with no context set, every tenant table returns **zero rows**; inserts with a foreign `company_id` are rejected.
- AC-C6 Numeric round-trip test: `numeric` values written/read via Prisma preserve every digit (no float coercion) — uses a transaction-scoped temp table; no accounting table is created.
- AC-C7 `docs/runbooks/migrations.md` written and its "rebuild from scratch" procedure executed once.

## Step D — Financial foundation (Money module)
**What changes:** `src/lib/money/` — a single `Money` module on `decimal.js` (configured precision large enough, no implicit rounding). **Scope (D-022):** parse a validated decimal string (rejects empty, whitespace, `NaN`, `Infinity`, exponent notation, leading `+`, locale separators, more fraction digits than the declared scale — never rounds), canonical `toString`, `add`, `sub`, `neg`, `abs`, `cmp`/`eq`/`lt`/`gt`, `isZero`, `sum`, `isPositive`; Zod decimal-string schema for API boundaries; Prisma `Decimal` ↔ string adapter (the only place `Prisma.Decimal` is touched). **Not included until Q-006b is decided:** rounding, percentage, division, multiplication, tax. Types make accidentally passing a JS `number` a compile error; lint bans arithmetic on money-typed values.
**Risks:** hidden coercion via `Number()`/`JSON.parse`; decimal.js global config leaking → use an isolated constructor; temptation to add rounding "just in case" → prohibited.
**Acceptance criteria:**
- AC-D1 Unit tests cover valid/invalid parsing (table-driven incl. `"0.1"+"0.2" = "0.3"` exactly, huge values, negative zero, 15+ digit values that floats cannot hold).
- AC-D2 **fast-check** properties (≥ 1,000 runs each, seeds logged): add commutative & associative; `a + (−a) = 0`; `sum(parts) = total`; parse→toString round-trip is canonical and lossless; parsing rejects every string with more than the allowed scale; no operation ever returns a value whose string contains `e`/`E`.
- AC-D3 Compile-time test (`tsd`/`expectTypeOf`) shows `Money.add(1.5, …)` with a number does not type-check.
- AC-D4 Grep/lint gate: no floating-point arithmetic on monetary identifiers in `src/` (rule test from AC-B4 reused).
- AC-D5 Coverage report for the module recorded (target: every branch of the parser exercised).

## Step E — Security foundation
**E1 (needs only B):** `src/lib/env.server.ts` (Zod-validated, fails fast at boot, `import 'server-only'`) and `env.client.ts` (only `NEXT_PUBLIC_*`); `.env.example` with placeholders only; structured logger with redaction (no tokens/passwords/amounts at info level); security headers baseline (nosniff, frame-ancestors, referrer, permissions-policy, HSTS in production only; full nonce-based CSP is scoped to Phase 1A/6 after reading the Next docs); error boundary that never leaks internals.
**E2 (needs C):** `src/lib/db/` — Prisma client created once with the `app_runtime` connection; `withUser(userId, fn)` and `withTenant(userId, companyId, fn)` implemented as single interactive transactions using transaction-local `set_config`; `withTenant` verifies membership **in the database inside the transaction**, fails closed, never takes a company id from an untrusted body; lint rule forbids using the Prisma client outside `lib/db` and module repositories.
**Authentication & authorisation implementation plan (documented in `architecture.md` §6 update):** `@supabase/ssr` cookie sessions; the server verifies the session on every request (the exact verification call — `getUser()` vs local JWT-claims verification — is chosen from the installed library's docs and recorded); the `service_role`/secret key is **never** read by request handlers and is not even present in the app's env schema for Phase 0B; memberships/permissions read from the DB per request (no claims in JWT).
**Risks:** secret leakage into client bundle; context leakage across pooled connections/concurrent requests; accidentally using the owner/`postgres` role at runtime.
**Acceptance criteria:**
- AC-E1 Booting with a missing/invalid server env var fails with a clear, secret-free error (test).
- AC-E2 Importing `env.server` or `lib/db` from a client component fails the build/lint (test).
- AC-E3 Production build output scanned: none of the server-only variable **names or values** (checked with dummy sentinel secrets) appear in `.next/static` or client chunks.
- AC-E4 Concurrency test: ≥ 50 interleaved `withTenant` calls for two different users/companies never observe each other's context (real Postgres, real pool).
- AC-E5 `withTenant` for a company where the user is not a member throws before any tenant query runs; for a suspended membership likewise.
- AC-E6 Logger redaction test: tokens, `Authorization`, cookies and password fields never appear in captured log output.
- AC-E7 The runtime connection role (`SELECT current_user`) is `app_runtime`; `SELECT rolbypassrls FROM pg_roles` is false for it — asserted by a test.

## Step F — CI and quality checks
**What changes:** `.github/workflows/ci.yml` (frozen install → format check → lint → typecheck → unit tests → start Supabase local stack (Postgres + Auth) → migrate → DB-integration tests → build → bundle-secret scan → Playwright E2E → gitleaks CLI → `pnpm audit`); `codeql.yml` (authored, **enabled only if D-021 = A or C**); `dependabot.yml`; PR template (with the standard's DoD link); `CODEOWNERS`; local `pnpm verify` = the same pipeline minus GitHub-only parts, wired as a **pre-push** hook (and a pre-commit gitleaks hook); workflows validated locally with `actionlint`.
**Honest limits (verified 2026-11-26):** on a free *private* repo, GitHub **cannot enforce** required status checks or run CodeQL/push protection; "failed checks block merges" is therefore *authored* (required-check names documented, branch ruleset script ready) but **only enforceable under option A (public) or C (paid, needs your approval)**. Under option B the local `pnpm verify` gate plus the written rule "no merge on red CI" is the control, and I will not claim otherwise. GitHub-hosted CI cannot run until a remote exists (Q-015), so **no claim that CI passes on GitHub is made until it has actually run there**.
**Risks:** Actions minutes on private repos; Supabase local stack in CI needs enough runner RAM; flaky E2E.
**Acceptance criteria:**
- AC-F1 `pnpm verify` runs the full local pipeline green — output recorded.
- AC-F2 Deliberate-failure checks: a failing unit test, a type error, a lint violation, a float-money fixture, and a planted dummy secret each make `pnpm verify` (and the workflow, when run on GitHub) **fail** — each demonstrated once, then reverted.
- AC-F3 `actionlint` reports no errors on all workflow files.
- AC-F4 If/when a remote exists: first workflow run URL and result recorded; the required-check list and enforcement status (enforced / not enforceable) written in `github-setup.md`.
- AC-F5 Dependabot and PR template present; CODEOWNERS covers `db/`, `prisma/migrations/`, `src/modules/posting/`, `.github/`.

---

## Walking skeleton (after A–F are green)
**Flow (exactly as specified, nothing more):** 1 user signs in → 2 sees companies they belong to → 3 selects a company → 4 server verifies membership → 5 reads a protected company-scoped record (**company profile + member list**) → 6 a test proves another company's data cannot be accessed.
**What changes:** sign-in page (email+password, accessible form, loading/error states, no account-existence leakage in error text); sign-out; "my companies" page via `withUser()`; `/c/[company]` route resolved by `withTenant()`; company profile + member list page; 403/404 handling that does not reveal whether another company exists; dev/test-only idempotent seed creating **two companies, three users** (A only in company 1, B only in company 2, C in both — with different roles) through Auth's admin API and SQL — refuses to run when the DB URL is not local.
**Authentication is real** (local Supabase Auth); **no mocked database access** and no fake sessions in the skeleton and E2E tests. (DB-layer integration tests may set `app.user_id` directly because they test the database, not authentication — stated explicitly so this is not mistaken for faking.)
**Risks:** session cookie handling in the App Router (read installed docs first); company slug vs id enumeration; E2E using real GoTrue is slower.
**Acceptance criteria:**
- AC-W1 **E2E (Playwright, real sign-in):** user A signs in → sees only company 1 → opens it → sees its profile and members; user C sees both and can switch; switching does not leak data from the previous company.
- AC-W2 **Cross-tenant tests:** user A requests company 2's URL, API/server-action calls with company 2's id/slug, and a forged `company_id` in a request body → every one returns the same not-found/forbidden response as a nonexistent company; no company-2 data in responses (assert on body).
- AC-W3 **DB-level tests (real Postgres):** under user A's context, `SELECT` on `companies`/`memberships` shows no company-2 row; direct `UPDATE`/`INSERT`/`DELETE` against company-2 rows affect 0 rows or error; omitting context returns 0 rows; the auto-generated matrix covers **every** `app` table with a `company_id` column (INV-06).
- AC-W4 Unauthenticated access to any `/c/**` or company API returns a redirect/401 — never data.
- AC-W5 Suspended membership (set in the DB) loses access on the next request without re-login.
- AC-W6 Sign-in error states, loading state, empty "no companies" state, and keyboard-only operation manually checked at 360/768/1280 px (notes recorded); automated axe check has no serious violations.
- AC-W7 Seed refuses to run against a non-local database (test).
- AC-W8 Nothing in the client bundle or network responses contains the DB URL, service key, or another user's identifiers.

---

## 2.5 Definition of Done — verbatim from DEVELOPMENT_STANDARD.md §5 (to be ticked with evidence at the end of Phase 0B)
- [ ] Business requirements and acceptance criteria are documented. *(this plan; ACs above)*
- [ ] Architecture and data model are approved. *(requires your explicit approval of each decision a step depends on — see [decision-audit.md](decision-audit.md))*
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

## 2.6 Standard §7 working-rule compliance for this phase
Inspect first ✔ (done) · read the docs before changes ✔ · plan before implementation ✔ (this document) · ask on material assumptions ✔ (§2.4; I stop and ask on anything unclear) · small tested increments ✔ (steps + commits) · no unnecessary dependencies/infrastructure ✔ · never delete/overwrite important work ✔ (only my own files renamed/updated; nothing of yours) · run tests and report actual results ✔ (every step report) · never claim unperformed checks ✔ (CI-on-GitHub, enforcement, hosted-vendor behaviours are stated as *not verified* until done) · summarise files/migrations/tests/risks/remaining ✔ · update docs and decision log ✔.

## 2.7 Per-step report format (promised after every step)
Changed files · migrations · tests actually executed with results (command + pass/fail counts) · unresolved issues · docs updated · risks found · what was **not** verified.

## 2.8 Known limitations of this phase (recorded up front)
No staging/production, no backups beyond local volumes, no GitHub enforcement under option B, no MFA/invitations, no CSP (headers baseline only), no accounting features, hosted-vendor behaviours (Supabase pooler role names, `BYPASSRLS`, Vercel) unverified until Phase 6.
