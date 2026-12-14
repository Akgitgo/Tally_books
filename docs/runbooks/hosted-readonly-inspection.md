# Hosted Supabase — strictly read-only inspection (plan; NOT RUN)

> Status: **prepared 2026-11-29. Nothing has been run against the hosted project. The assistant has no access to it and will not request any write access.** Rule (D-018, D-026): no hosted setting, extension, role or database configuration is changed without the owner's explicit approval. This plan answers SD-13 (extension creation), SD-02 (which JWT key type the project uses), SD-08 (network and credentials posture) and the Auth items in the production checklist.

## 1. Two tiers
- **Tier 1 — read-only (this document).** Reads only. Needs no approval beyond you choosing to run it, because it changes nothing. You run it and paste the output (or screenshots of the dashboard pages). The assistant cannot do this for you.
- **Tier 2 — rolled-back creation probe (OPTIONAL, needs your explicit approval each time).** `CREATE EXTENSION` inside a transaction that is rolled back proves definitively whether the application role can create an extension. It is a *write attempt* (it is rolled back, but it is DDL), so it is **not** part of Tier 1 and will not be run without your approval. It must use a role with the same attributes as `app_runtime`, which first has to exist on the hosted project (creating it is itself a hosted change that needs approval).

## 2. Tier 1 — what to run and the exact permissions needed
| # | Check | Where | Permission needed | Writes? |
|---|---|---|---|---|
| 1 | The SQL pack `scripts/hosted/readonly-inspection.sql` (settings, extensions, roles, privileges, Data API exposure, our objects if present) | Supabase dashboard → SQL Editor, or `psql` | the `postgres` role (SQL-editor default); the pack runs in a `READ ONLY` transaction and ends with `ROLLBACK`; it selects no password, key, vault or row data | **No** |
| 2 | **JWT key type** (decides whether database-side token verification, D-047, can work) | Dashboard → Project Settings → **JWT Keys** (or JWT Settings) | project member with read access | No — only look; do **not** click "Migrate JWT secret" or "Rotate keys" |
| 3 | Auth sign-in settings: **public sign-up disabled**, **confirm e-mail required**, **secure e-mail change**, minimum password length, anonymous sign-ins off | Dashboard → Authentication → Sign In / Providers, and Settings | read access | No |
| 4 | Auth **MFA**: TOTP enrol and verify enabled | Dashboard → Authentication → Multi-Factor (or Settings) | read access | No |
| 5 | Auth rate limits and JWT expiry (target: access token ≤ 1 h) | Dashboard → Authentication → Rate Limits / Settings | read access | No |
| 6 | **Network restrictions** and **SSL enforcement** | Dashboard → Project Settings → Database | read access | No |
| 7 | **Backups**: whether daily backups exist, the retention window, whether PITR is enabled (D-018: PITR is not approved) | Dashboard → Database → Backups | read access | No |
| 8 | **Data API**: whether it is enabled, and the *exposed schemas* list (must not include `app`) | Dashboard → Project Settings → API / Data API | read access | No |
| 9 | Plan, region, installed extensions list | Dashboard → Settings → Infrastructure / Database → Extensions | read access | No |

Do not paste: connection strings, passwords, the JWT secret, API keys of any kind. The output of the SQL pack contains none.

## 3. How the results are used (decision rules)
| Result | Consequence |
|---|---|
| `supautils.privileged_extensions` lists `http`, `pg_net`, `dblink`, `postgres_fdw` or `pg_cron` **and** a login role without CREATE could use it (Tier 2 to prove) | SD-13 stays open and blocks production; options need your decision (ask Supabase to restrict; pre-create-and-lock the dangerous extensions; written risk acceptance in decisions.md Part D; other hosting) |
| The list is empty/restricted, or Tier 2 shows `permission denied` for the dangerous ones | SD-13 may be closed **for that project**, recorded with the date |
| JWT keys are **legacy HS256 shared secret** | database-side token verification (D-047) can be switched on for the project (a hosted change needing approval: the secret is stored in the database, never in Vercel) |
| JWT keys are **asymmetric (ES256/RS256)** | D-047's HS256 mode is **not applicable**; SD-02 stays at the guardrail unless an audited ES256 verifier is built (design and cost in docs/sd-02-database-side-verification.md) |
| Public sign-up **on** | change needed (hosted change; needs your approval): registration policy is invite-only (D-046) |
| "Confirm e-mail" or "secure e-mail change" **off** | the invitation e-mail binding is weak (D-039 amendment): change needed |
| MFA TOTP **off** | MFA for Owner/Admin (D-048) cannot work: change needed |
| `app` in the Data API exposed schemas, or `anon`/`authenticated` hold privileges on our tables | stop: a critical finding (D-004) |
| Backups absent / PITR off | no change without approval; production stays blocked until a backup plan and a **restore drill** exist |

## 4. Tier 2 — the probe (only on your explicit approval)
1. You approve, in writing, creating one role on the hosted project with exactly the `app_runtime` attributes (NOLOGIN is fine for the probe: `SET ROLE` from the owner session is enough).
2. In one transaction as that role: `BEGIN; CREATE EXTENSION http; ROLLBACK;` and the same for `pg_net`, `dblink`, `postgres_fdw`, `pg_cron`, `citext`; record success/failure and the error text.
3. Drop the probe role if you asked for that. Record the result in decisions.md (SD-13 verified on date X).

## 5. What this does not do
It does not verify backups by restoring them, does not test application behaviour on the hosted project, and does not close any risk by itself: results are interpreted per section 3 and recorded; closing SD-13 or SD-02 remains your decision.
