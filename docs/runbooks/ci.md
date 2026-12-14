# Runbook — CI, local gate and the manual "no merge on red" process

Scope: queue item Q6; decisions D-019, D-021, D-036. Companion to [github-setup.md](github-setup.md) (creating the repository).

## 1. The honest summary

- **CI has been pushed but its result has never been read by anyone working on this project.** `.github/workflows/ci.yml` was written and checked against the vendor's action definitions (and with actionlint 1.7.7 on 2026-12-01), structurally tested (`tests/structure/ci.test.ts`), and its database-independent half was executed in a Linux container (§6; repeated on a fresh clone of the pushed commit on 2026-12-01, see `docs/mvp-release-readiness.md`). The repository was pushed on 2026-12-01 and is private, so the run's result is only visible in the Actions tab (or with `gh` after `gh auth login`); nothing here may say "CI passes" until someone reads a green run. The first real run is the real test; fix whatever it shows, and update this page.
- **GitHub cannot stop a bad merge.** On the Free plan a *private* repository gets no enforced branch protection, rulesets or required status checks, no CodeQL, and no secret-scanning push protection (vendor documentation, re-checked 2026-11-27 — table in §2). CI shows red or green; it does not block. "No merge on red" is a rule people follow.
- The compensating controls are local: git hooks (§4), `pnpm verify`, and the discipline below.

## 2. What GitHub Free does and does not give a private repository

| Capability | Free + private | Evidence |
|---|---|---|
| GitHub Actions | **Yes**, from an included monthly allowance (the current billing page expresses it as a dollar amount of compute; an older page said 2,000 Linux minutes). Beyond it, jobs are blocked unless a payment method is added — **do not add one (D-018)** | [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |
| Branch protection / rulesets **enforced** | **No** (public repositories only on Free) | [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) |
| Required status checks, required reviews | **No** (depend on the above) | same |
| CodeQL / code scanning | **No** (GitHub Code Security, paid) | [GitHub Advanced Security](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security) |
| Secret scanning + push protection | **No** (GitHub Secret Protection, paid) | [Push protection](https://docs.github.com/en/code-security/secret-scanning/enabling-secret-scanning-features/enabling-push-protection-for-your-repository) |
| Dependabot version updates | Yes (configured in `.github/dependabot.yml`) | GitHub Dependabot documentation (not re-fetched in full) |

Do **not** click an upgrade or enable prompt for Code Security, Secret Protection, CodeQL or push protection.

## 3. What the pipeline runs (`.github/workflows/ci.yml`)

Three **independent** jobs on `ubuntu-24.04` (a case-sensitive Linux filesystem — it catches the mistakes a Windows machine hides), on pull requests and pushes to `main`/`develop`. A failing step stops the rest of ITS job only, so the secret scan (job `secret-scan`, step 4) and the dependency audit (job `dependency-audit`, step 5) are separate jobs: a red one turns the workflow red but cannot hide the results of the quality gate (job `verify`, the other steps). Before 2026-12-01 they were steps of one job and would have made GitHub skip everything after them (`tests/structure/ci.test.ts` pins the layout):

1. checkout (`persist-credentials: false`; full history for the secret-scan job); Corepack → pnpm at the version in `package.json`; Node from `.nvmrc`; pnpm store cache
2. `pnpm install --frozen-lockfile`
3. `pnpm run hygiene` — names of tracked files: secret-shaped files (**case-insensitive**: `.ENV`, `KEY.PEM`, `Credentials.JSON`), dumps, spreadsheets outside fixtures, generated/installed files, case-colliding paths, CRLF in migrations/hooks/workflows
4. gitleaks over the **full history** (binary downloaded at a pinned version and verified against a pinned SHA-256 before it runs)
5. `pnpm run audit:deps` — production dependencies: any advisory; all dependencies: high and above
6. `format:check`, `lint` (zero warnings + project guardrails), `typecheck`, `test` (unit, structural, lint-guardrail tests)
7. `db:up` + `db:setup` (Postgres + Auth in Docker, roles, migrations from empty), `test:db` (real PostgreSQL and the real Auth service), `db:drift`
8. `build` and `scan:bundle`
9. `playwright install --with-deps chromium` (a browser download from the Playwright CDN) and `pnpm run e2e` — a real browser against the production build, the real Auth service and PostgreSQL (traces are kept only on the runner; no artifact-upload action is used, to keep third-party actions at zero)
10. on failure: the last 200 log lines of the database stack

Safety properties (each asserted by `tests/structure/ci.test.ts`): read-only token, no secrets used, no `pull_request_target`/`workflow_run`, only two first-party actions each pinned to a full commit SHA, no unpinned installers, every step of `pnpm verify` present in the workflow.

**Build is hermetic:** the build step runs before the database stack exists (no `DATABASE_URL`, no `.env.local`); a structural test pins that order, because a build that needs runtime secrets would fail on any host without them.

**Known risks of the first run:** Docker Hub anonymous pull limits on shared runner IPs (if the image pull fails, retry later; a mirror or cached images is a future fix); the allowance of Actions minutes (one run is estimated at 10–15 minutes — unmeasured); Prisma's schema-engine and the Compose stack on `ubuntu-24.04` are exercised only by the first real run.

## 4. Local gate and hooks (the compensating controls)

```
pnpm db:up && pnpm db:setup   # once per session: local database stack
pnpm verify                   # hygiene, format, lint, typecheck, unit, database tests, build, bundle scan
pnpm audit:deps               # needs the network; CI runs it too
pnpm hooks:install            # one time: points git at .githooks/
```

- `.githooks/pre-commit`: hygiene + gitleaks on the staged changes. If gitleaks is not installed it **warns that nothing was scanned** (set `GITLEAKS_BIN` for a binary that is not on `PATH`). Install gitleaks from the vendor's release page and verify its checksum, as the workflow does.
- `.githooks/pre-push`: `pnpm run verify`.
- Both can be bypassed with `--no-verify`; that is discipline, not enforcement. CI scans the full history again after the push.

## 5. The manual "no merge on red" process

1. Work on a branch; open a pull request into `develop` (`main` is the release branch). Never push directly to `main` or `develop`.
2. The PR description follows `.github/pull_request_template.md` and contains **real output** (test counts, migrations, what was not verified).
3. Wait for the **CI run on the PR to finish green**, and run `pnpm verify` locally. If either is red: do not merge. Fix forward on the branch.
4. Merge only by squash, and only yourself after steps 2–3 (a second person is a later improvement).
5. Dependabot PRs follow exactly the same steps; a green run is required even for a patch bump.
6. Never force-push `main` or `develop`; never delete them. GitHub will allow it — the rule is yours to keep.
7. Re-decide before Phase 1C or when a collaborator joins (D-021): moving to a paid plan or a public repository would make steps 1–6 enforceable.

## 6. What was actually run, and what was not

Run on 2026-11-27 (results in the `prompts.md` log, Q6): the structural tests, the hygiene tool against the real repository, a **Linux container** (`node:24-bookworm`, fresh copy of the working tree, no Windows files): frozen install, hygiene, format, lint, typecheck, unit tests, Prisma's schema engine, dependency audit, production build, bundle scan.

**Not run:** the workflow on GitHub; the E2E suite on Linux (it ran locally in Edge); the database tests on Linux (they need the Docker stack, which cannot run inside that container — the GitHub runner provides Docker); Dependabot; anything requiring a remote.

## 7. After the owner creates the repository (checklist)

- [ ] Push `develop` and open a PR; watch the first run; paste its result into the `prompts.md` log (only then may anyone say "CI passes").
- [ ] Settings → Actions → General: restrict to "Allow actions created by GitHub", default workflow token **read-only**.
- [ ] Settings → Code security: leave paid features **off**; Dependabot alerts on.
- [ ] Add a repository CODEOWNERS file with the owner's real GitHub handle (not created now: the handle is unknown, Q-015).
- [ ] Run `pnpm hooks:install` on every development machine and install gitleaks.
