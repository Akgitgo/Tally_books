# GitHub setup runbook — private repository on the GitHub Free plan

> Status: written in Phase 0B Step A. **Owner performs these steps**; nothing here has been executed by Claude (no remote exists, `gh` was not logged in).
> Decision: D-021 option **B** (private repo, Free plan). Spend rule: D-018 — do not accept any upgrade/purchase prompt GitHub shows.
> Statements marked **[verified]** were checked against GitHub's documentation on 2026-11-26; **[verify]** means not confirmed — check your own Settings/Billing pages.

## 0. Before you start
1. Turn on **two-factor authentication** for your GitHub account (Settings → Password and authentication). Use an authenticator app or passkey, and save recovery codes offline. This is your main protection on a plan with no enforced branch rules.
2. Decide the repository **owner** (your personal account or an organisation) and name. Suggested name: `khata-grid`. Do not put the company/customer names in the repo name or description.
3. Have the initial commit ready locally (Step A creates it). Confirm: `git log --oneline` shows one commit and `git status` is clean.

## 1. Authenticate the GitHub CLI
Run in PowerShell (you do this; Claude never handles your credentials):
```powershell
gh auth login
```
Choose: **GitHub.com** → **HTTPS** → authenticate Git with your GitHub credentials: **Yes** → **Login with a web browser**. Confirm the one-time code in the browser.
Check: `gh auth status` shows your account. Default scopes (`repo`, `read:org`, `gist`) are enough for now. Later, when CI workflows are pushed (Step F), you will need the extra scope: `gh auth refresh -h github.com -s workflow`.

## 2. Create the private repository (empty — no README/licence/gitignore)
**Option 1 — web:** github.com → New repository → name `khata-grid` → **Private** → leave *"Add a README"*, *".gitignore"* and *"license"* **unchecked** → Create.
**Option 2 — CLI** (from inside the repository folder):
```powershell
gh repo create <OWNER>/khata-grid --private --source . --remote origin --description "Khata Grid - accounting and inventory SaaS"
```
(No `--push`: we push explicitly in step 4.) Replace `<OWNER>`.
**Verify it is private:** `gh repo view <OWNER>/khata-grid --json visibility,isPrivate` → must show `PRIVATE` / `true`.

## 3. Connect the local repository (skip if you used Option 2)
```powershell
cd "<path	o\Khata_Grid>"
git remote add origin https://github.com/<OWNER>/khata-grid.git
git remote -v
```

## 4. Push the initial commit and set up `main` + `develop`
```powershell
git branch --show-current          # expect: main
git push -u origin main
git switch -c develop
git push -u origin develop
```
**Branch model (D-021 / architecture §11):** `main` = release-ready history · `develop` = integration branch · work happens on short-lived `feature/<short-name>` or `fix/<short-name>` branches created from `develop` and merged back by pull request. `develop` → `main` happens by a pull request when a phase passes its exit evidence. Tag releases `vX.Y.Z` on `main`.

## 5. Repository settings to apply (github.com → repo → Settings)
**General**
- **Default branch → `develop`** (so Dependabot and new pull requests target the integration branch; `main` stays the release branch).
- Features: turn **off** Wikis, Projects, Discussions (less surface). Leave Issues on if you want a tracker.
- Pull requests: allow **Squash merging** only (untick merge commits and rebase merging); tick **Automatically delete head branches**; tick **Always suggest updating pull request branches**.
**Actions → General** (Settings → Actions → General)
- Actions permissions: **Allow enterprise/owner and select non-owner actions** → allow GitHub-authored actions only for now (we pin any third-party action by commit SHA when added).
- Workflow permissions: **Read repository contents and packages permissions** (least privilege); leave *"Allow GitHub Actions to create and approve pull requests"* **off**.
- Fork pull-request workflows: not applicable (private, no forks) — keep defaults.
**Code security** (Settings → Code security / Advanced Security) — enable only what is shown as available at no cost **[verify]**:
- Dependency graph, **Dependabot alerts**, **Dependabot security updates** (these are expected to be free on private repositories **[verify]**).
- Do **not** click upgrade/enable on *Code Security*, *Secret Protection*, *CodeQL*, or *push protection*; they are paid for private repositories (see §7).
**Collaborators:** none for now. When someone is added, give the minimum role (Write for developers, Read for reviewers) and revisit D-021.

## 6. What Claude will provide later (Step F)
**Provided in Q6 (2026-11-27):** CI workflow (`.github/workflows/ci.yml`), `dependabot.yml`, a PR template, a local `pnpm verify` **pre-push gate** and a pre-commit hygiene + secret scan (`.githooks/`, install with `pnpm hooks:install`) — the compensating controls for §7. Details and the manual process: [ci.md](ci.md). **Not provided:** `CODEOWNERS` (it needs your real GitHub handle, Q-015 — add it after the repository exists). The workflows only start running once pushed to GitHub, and Claude will not state that CI passes until you have confirmed a real run.

## 7. What is NOT available on GitHub Free for a private repository
| Protection | Status on Free + private | Source |
|---|---|---|
| Branch protection rules / rulesets **enforced** (block direct pushes, force-push, deletions) | **Unavailable** — rules can be created but are not enforced on private repos; needs a paid plan (Pro/Team/Enterprise; whether personal Pro suffices is disputed in community reports) | **[verified]** GitHub docs "Managing a branch protection rule", "About rulesets" |
| **Required status checks** (merge blocked until CI is green) | **Unavailable** (depends on the above) | [verified] same |
| **Required pull-request reviews** / CODEOWNERS enforcement | **Unavailable** (depends on the above); the CODEOWNERS file still documents ownership | [verified by implication] |
| **CodeQL / code scanning** | **Unavailable** on private repos without a paid *GitHub Code Security* licence (free only for public repos) | **[verified]** GitHub docs "Cannot enable CodeQL in a private repository" |
| **Secret scanning push protection** / secret scanning alerts | **Unavailable** for private repos without a paid *GitHub Secret Protection* licence (default-on only for public repos) | **[verified]** GitHub docs "Enabling push protection for your repository" |
| Dependency review action / dependency-review enforcement | Probably requires GitHub Advanced Security on private repos | [verify] |
| Environment protection rules with required reviewers (production approval gates) | Probably unavailable for private repos on Free | [verify] |
| Private vulnerability reporting | Not confirmed for private repos | [verify] |

**Consequences and compensating controls (honest summary):** GitHub **cannot technically stop** a push to `main`/`develop`, a force-push, or a merge with failing CI. Therefore: (1) the rule *"no direct pushes to `main` or `develop`; no merge on red CI"* is enforced by **discipline and the local pre-push gate**, not by GitHub; (2) secrets are guarded by `.gitignore`, a local pre-commit gitleaks scan (Step F) and a CI gitleaks scan that *reports* but cannot block; (3) your 2FA and a minimal collaborator list are the real perimeter; (4) if a collaborator joins, if the repo ever becomes public, or before Phase 1C (first accounting logic), re-decide D-021 (public repo = all protections free but source visible; or an approved paid plan). **If you ever make the repository public, first scan the full history for secrets — everything ever committed becomes visible.**

## 8. Commit and pull-request conventions
- **Conventional Commits:** `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `ci:`, `build:`, `perf:`, `security:` with an optional scope, e.g. `feat(db): add memberships RLS policies`. Subject ≤ 72 chars, imperative mood; body explains *why*, lists migrations and tests run.
- One logical change per commit; migrations are committed together with the code that needs them; never commit generated files or `.env*`.
- Every PR description includes: what changed, migrations, tests actually run (with results), risks, and a link to the relevant feature spec. PRs follow the Definition of Done in `docs/DEVELOPMENT_STANDARD.md` §5.
- AI-assisted commits end with a `Co-Authored-By` trailer for transparency.

## 9. Verification checklist after setup (you tick, Claude verifies on request)
- [ ] `gh repo view <OWNER>/khata-grid --json isPrivate` → `true`
- [ ] GitHub shows exactly one commit on `main` and `develop` (same hash as `git rev-parse main`)
- [ ] The file list on GitHub contains **no** `.env*`, keys, dumps or spreadsheets (only the 15 documentation/config files from the initial commit)
- [ ] 2FA is enabled; the collaborator list is empty
- [ ] Default branch is `develop`; squash-only merging; auto-delete head branches on
- [ ] Actions permissions restricted; workflow token read-only
