# SD-13 — platform extension creation: findings, mitigation and the hosted check

> Status: **OPEN. Blocks production.** The local and CI stack is mitigated and tested; the **hosted** Supabase project has **not** been inspected (D-018: no hosted resource is touched without the owner's specific approval) and its platform configuration is not something we can edit. Decision: D-045. Tests: `tests/db/extensions-sd13.test.ts`.

## 1. The risk, precisely
The Supabase Postgres image ships **supautils**. Its setting `supautils.privileged_extensions` lists extensions that a **non-superuser may create even without the `CREATE` privilege on the database** (supautils performs the creation as the platform superuser). Event triggers do not fire for it and `REVOKE CREATE ON DATABASE` does not stop it (verified: `app_runtime` has no `CREATE` on the database, and still could).

Who can exploit it: anything able to run SQL as the application role `app_runtime` — **SQL injection** or a **compromised application**. (Our code uses only parameterised SQL and `app_runtime` can write nothing directly, but defence in depth assumes a mistake will eventually happen.)

## 2. Evidence (local image `supabase/postgres:17.12.0.000`, 2026-11-29, platform-default list, before our mitigation)
Method: for every available extension, as `app_runtime`, `CREATE EXTENSION` inside a rolled-back transaction; then, for the dangerous ones, try to *use* them. All local; nothing left the local Docker network; nothing was committed.

| Finding | Result |
|---|---|
| Extensions `app_runtime` could create | **54 of 72** (all except the few marked unsafe/deprecated or with missing dependencies) |
| **`http`** (`CREATE EXTENSION http` in the default schema **or** in schema `app`) | **Exploitable:** `http_get('http://auth:9999/health')` returned **HTTP 200** — an outbound request from the **database host** to an internal service. On a hosted project this is an exfiltration channel (`http_post`) and an SSRF path to anything the database host can reach |
| **`pg_net`** (`net.http_get`) | **Exploitable:** the call was accepted (request id returned). `pg_net` is in `shared_preload_libraries`, so its background worker is running: requests are **asynchronous and outlive the request/transaction that queued them** |
| `dblink` | Created; connecting to another role over loopback fails (`password ... required`) — no escalation found. Connecting back as itself is possible but useless |
| `pg_cron` (preloaded) | Created; `cron.schedule` denied (no usage on schema `cron`) — no persistence found |
| `postgres_fdw`, `pgsodium`, `pg_tle`, `pgrowlocks`, `pgstattuple`, `pg_buffercache`, `pg_walinspect` | Created (some), but every function/table that matters was **permission-denied** to `app_runtime` |
| `pg_repack`, `citext` into schema `app` | Created: extension objects (owned by the platform superuser) can be placed **inside our schema** — object pollution (our definer functions use an empty `search_path`, so they cannot be shadowed) |
| Session override | `supautils.privileged_extensions` **cannot** be changed per session (postmaster-level) — so it can only be fixed by configuration |

## 3. Mitigation (local/CI) — done
`infra/local/db/hardening.conf`, mounted by `infra/local/compose.yaml` into `conf.d` (loaded after the image's own `supautils.conf`), sets `supautils.privileged_extensions = ''`. Result, tested: `app_runtime` can create **0** extensions, every attack path above is refused with `42501`, and the installed set is exactly the platform's plus `btree_gist`. `btree_gist` (needed by the financial-year constraint) is a *trusted* extension (PostgreSQL ≥ 13), so the bootstrap creates it as the platform admin without needing the list.

Other defences already in place: `app_runtime` owns nothing and has no `CREATE` anywhere; it has no `USAGE` on the `extensions`, `auth`, `storage`, `vault`, `realtime` schemas; definer functions use an empty `search_path`; the catalogue test fails if an unreviewed object appears in `app`.

## 4. Residual risk and the hosted check (OWNER ACTION — needs your approval before anything is run on the hosted project)
The mitigation above **does not protect the hosted project**. Before any production use, verify what the hosted project allows, with a **read-only** query, using a database role that has the same attributes as `app_runtime` (non-superuser, non-owner, no `CREATE`) — or ask Supabase support what `supautils.privileged_extensions` is on your project and whether it can be restricted:

```sql
-- run as the application role (not as postgres), then ROLL BACK
SHOW supautils.privileged_extensions;                 -- the platform list
SELECT current_user, has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_db;
SELECT name FROM pg_available_extensions WHERE installed_version IS NULL ORDER BY 1;
BEGIN;
  CREATE EXTENSION http;          -- expected: permission denied. If it succeeds: ROLLBACK and report it
ROLLBACK;
```
**Decision rule:**
- Creation of `http`, `pg_net`, `dblink`, `postgres_fdw`, `pg_cron` or any extension **fails** for the application role -> record the result in `docs/decisions.md` (SD-13 verified on date X) and SD-13 may be closed for that project.
- Creation **succeeds** -> SD-13 **stays open and blocks production**. Options (each needs your decision): ask Supabase to restrict the list; pre-create-and-lock the dangerous extensions as the platform admin (squatting, to be tested); accept the residual risk **in writing** in `docs/decisions.md` Part D with a review date (it is then an accepted risk, not a resolved one); or move the application connection to a role/hosting where extension creation is not delegated.

## 5. What this does not claim
It does not claim the hosted project is safe, that the risk is harmless, or that documenting it is an acceptable production posture. It proves one environment (local/CI) and gives you the exact check for the other.
