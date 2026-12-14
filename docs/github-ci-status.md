# GitHub and CI verification (re-inspected 2026-12-01, after the push)

> Read-only inspection plus local re-runs. Nothing was pushed, force-pushed, deleted or rewritten by this inspection. A push does **not** prove CI passed: what ran on GitHub, what ran in a Linux container here and what ran only on the Windows machine are listed separately. The full picture is in [mvp-release-readiness.md](mvp-release-readiness.md).

## 1. Repository state (checked with commands, not assumed)

| Item                      | Finding                                                                                                                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Remote                    | `origin` = `https://github.com/mcciaexplore-netizen/Tally_grid.git` (fetch and push)                                                                                                                      |
| Remote `main`             | `a283dbd18996bccf9a447e6d988cfdf8b903df81` (read with `git ls-remote origin refs/heads/main`) = the local HEAD checked at the time                                                                         |
| The three commits         | `0b843c5`, `e49cc44`, `a283dbd` are all in the remote history (`git merge-base --is-ancestor`); 0 commits were unpushed at that moment                                                                      |
| Working tree              | clean except four **untracked tool folders/files** (`.agents/`, `.claude/`, `.windsurf/`, `skills-lock.json`), deliberately never committed                                                                |
| Other remote branches     | four Dependabot update branches (`minor-and-patch`, `@types/node 26.6.6`, `typescript 6.0.3`, `vite 8.3.8`): unmerged, not reviewed                                                                        |
| Commits made after the push | the fixes of this verification are **local commits that are not pushed** (see the report); the owner pushes them                                                                                          |

## 2. What ran where

| Check                                                                                       | On GitHub                                                  | Linux container (fresh clone of `a283dbd`, no `.env.local`)   | Windows machine (final `pnpm verify`)                      |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------- |
| Frozen-lockfile install, hygiene, format, lint, typecheck                                   | **not observed** (private repository, `gh` not logged in)  | passed                                                        | passed                                                     |
| Unit tests                                                                                  | not observed                                               | passed: 61 files, 1280 passed + 4 expected-fail               | passed                                                     |
| Production build and bundle scan                                                            | not observed                                               | passed (build needs no database variables)                    | passed                                                     |
| Database + Auth tests, migration drift, browser E2E                                         | not observed                                               | **not run** (needs the Docker database stack)                 | passed (see the report for the counts)                     |
| Secret scan (gitleaks 8.30.1, full history)                                                 | not observed                                               | **3 findings, all test fixtures**; clean after allowlisting   | n/a (gitleaks is not installed on Windows)                 |
| Dependency audit                                                                            | not observed                                               | **fails: 1 critical** (production path and full-tree path)    | fails: 1 critical                                          |

Unauthenticated access to the repository returns HTTP 404 (it is private), and `gh auth status` reports no login, so the Actions tab could **not** be read from here. **To see CI results:** open `https://github.com/mcciaexplore-netizen/Tally_grid/actions`, or run `gh auth login` and then `gh run list -R mcciaexplore-netizen/Tally_grid` and `gh run view <id> --log-failed`. Until someone looks, the CI result must be treated as **unknown**.

**Expected, not observed:** the workflow that GitHub ran for the push had the secret scan and the audit as steps **before** lint, tests, build and E2E of the same job. With the secret-scan findings below and the audit advisory, that run most probably stopped at the secret-scan step and **skipped everything after it**. That is why the workflow now runs the secret scan and the audit as independent jobs (D-057).

## 3. Secret scan (first run with a real binary, 2026-12-01)

The pre-commit hook could never scan (gitleaks is not installed on this machine). The CI step's exact commands were run in a Linux container: pinned version 8.30.1, SHA-256 verified, full history of 35 commits, `--redact` (no value printed).

- **3 findings, rule `generic-api-key`, all in unit-test files:** `src/modules/opening-balances/model.test.ts:130` and `src/modules/vouchers/schemas.test.ts:23` (a dummy string and an example UUID passed to the idempotency-key validator) and `src/lib/totp.test.ts:6` (the public RFC 6238 Appendix B test-vector secret). A scan of the current tree finds the same three plus the already-reviewed jwt.io example token; nothing in source, configuration, scripts or documents.
- **Handling:** none is a credential, so no rotation is needed. History is not rewritten; each finding is allowlisted by one exact commit-scoped fingerprint with a written reason in `.gitleaksignore`. Re-scan after the change: 35 commits, **no leaks found** (exit 0).
- Until the allowlist reaches GitHub (a push), the CI secret-scan step fails on these three.

## 4. Dependency advisory (owner decision: Option A, D-057)

`pnpm audit` reports **1 critical**: `cross-spawn@7.0.6`, GHSA-ghv9-86vm-4v8m, command injection on **Windows** when spawning batch files; vulnerable `>=7.0.0 <7.1.0`.

- **Where it is:** two paths. `.>eslint>cross-spawn` (development tooling) **and** `.>@prisma/client>prisma>@prisma/dev>foreground-child>cross-spawn` (the production dependency graph; `pnpm audit --prod` fails on it). The earlier note called it a development-only dependency; that was incomplete.
- **Executable exposure:** none found. The production build output does not reference `cross-spawn` or `foreground-child`; application source never imports the Prisma CLI or `@prisma/dev`; the weakness needs Windows, a batch file and untrusted arguments, and production is intended to run on Linux. It is nevertheless installed with the production dependencies, and the audit gate treats it as critical.
- **Pin `7.1.2`, not `7.1.0`:** `7.1.1` fixes a second, related command-injection weakness (GHSA-w3gc-668g-rf8f, named high by the maintainers, not yet in the public advisory database) that `7.1.0` leaves open; `7.1.2` fixes a regression of `7.1.0`.
- **Earliest date under the seven-day rule:** npm publish times are 7.1.0 2026-11-28 18:48 UTC, 7.1.1 2026-11-28 23:09 UTC, 7.1.2 2026-11-29 03:57 UTC, so `7.1.2` becomes installable at **2026-12-06 03:57 UTC (09:27 IST)**. The policy is not weakened and no exception is used; production deployment stays blocked while the advisory is open.
- **Steps on or after that moment** (recorded as a comment in `pnpm-workspace.yaml`): re-check the advisory and the release times; add `cross-spawn: 7.1.2` under `overrides:`; `pnpm install --lockfile-only`; full `pnpm verify`; `pnpm run audit:deps`; commit; push only after the checks pass.

## 5. Exact next actions

1. Owner: review the local commits, then run `git push origin main` in your own terminal (the pre-push hook runs the full gate, about 15–20 minutes). Do not force-push.
2. Owner: open the Actions tab, read the run for the new commit (three jobs now) and paste the result into the `prompts.md` log; only then may anyone say "CI passes".
3. Claude, from 2026-12-06 03:57 UTC: the override in section 4.
