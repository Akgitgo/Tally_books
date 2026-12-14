# Runbook — local database and migrations

Scope: the **local** Postgres + Auth stack and Prisma migrations (queue item Q4; decisions D-015, D-020, D-030, D-031). Nothing here touches the hosted Supabase project, and `scripts/db/*` only ever connect to `127.0.0.1`. Production migration procedure is written in Phase 6 after the hosted project is reviewed (SD-08).

## 1. Roles and who does what

| Role | Used by | Can |
|---|---|---|
| `postgres` (platform admin) | `scripts/db/bootstrap.mjs` only | create roles, schemas `app`/`app_meta` |
| `app_owner` | `prisma migrate` only (CI / this runbook) | DDL in `app` and `app_meta`; owns `_prisma_migrations` |
| `app_runtime` | the running application and DB tests | exactly the grants in the baseline migration; no DDL |
| `supabase_admin` (local superuser) | database **tests** only, to arrange fixtures and read the catalog | everything — never used by application code |

The application never runs migrations (D-015). Passwords are random, local-only, and live in the git-ignored `infra/local/.env`.

## 2. Everyday commands

| Command | What it does |
|---|---|
| `pnpm db:up` | generate `infra/local/.env` if missing, start Postgres + Auth, wait until healthy (first run pulls ~400 MB of images) |
| `pnpm db:setup` | bootstrap roles/schemas → `prisma migrate deploy` → `prisma generate`. Idempotent. |
| `pnpm db:migrate` | apply pending migrations only |
| `pnpm db:drift` | fail (exit 2) if the live database differs from `prisma/schema.prisma` |
| `pnpm test:db` | database tests (run against the real local database) |
| `pnpm db:down` | stop the containers, keep the data |
| `pnpm db:reset` | stop **and delete** the local database volume |
| `pnpm db:ps` | container status |

`pnpm verify` runs `test:db`, so it needs the stack up (`pnpm db:up && pnpm db:setup`). The tests never truncate or wipe tables: fixtures use unique ids and delete exactly their own rows.

## 3. Writing a migration

1. Edit `prisma/schema.prisma` for what Prisma can model (tables, columns, indexes, relations).
2. Generate the DDL **without a shadow database**:
   `node scripts/db/prisma.mjs migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
   (or `--from-empty` for a first migration) and copy it into a new folder `prisma/migrations/<UTC timestamp>_<name>/migration.sql`.
3. Hand-write everything Prisma cannot express in the same file: CHECK constraints, triggers, **RLS (`ENABLE` and `FORCE`) with policies `TO app_runtime`**, grants, functions, domains. Never `GRANT` to `PUBLIC`, `anon`, `authenticated` or `service_role`. Money columns use `app.money_amount` (D-032).
4. Apply with `pnpm db:migrate`, then `pnpm db:drift`, then `pnpm test:db`. The catalog tests fail until a new table has RLS enabled + forced and a policy, and the policy/privilege tests fail until the new objects are reviewed and listed in them.
5. Review the SQL line by line against `docs/security-design-review.md` §4–§8 before committing.
6. **Never edit an applied migration** (its checksum is stored). Fix forward with a new migration. A migration that was never applied anywhere except a throwaway local database may be edited, followed by a rebuild (§5) — only before the first shared use.

## 4. Rollback policy

Forward-fix only (D-015). There are no down-migrations: they are unsafe for data that may include posted accounting records. If a migration is wrong, write a new migration that corrects it. For a local database, rebuild from scratch (§5).

## 5. Rebuild from scratch (acceptance criterion AC-C7)

```
pnpm db:reset      # deletes the local database volume
pnpm db:up         # fresh Postgres + Auth
pnpm db:setup      # roles, schemas, all migrations, Prisma client
pnpm test:db       # 113 database tests
```

This exact sequence was executed on 2026-11-27 (several times while building Q4; see the `prompts.md` log). `tests/db/migrations.test.ts` also automates it on every run: it creates a throwaway database, runs the same bootstrap and `migrate deploy`, and asserts the resulting catalog (columns, constraints, indexes, policies, functions, grants, triggers, domain, default privileges) is **identical** to the live database, then drops it.

## 6. Troubleshooting

- *"Local database is not ready"* from `pnpm test:db` — run `pnpm db:up && pnpm db:setup`.
- *`auth` container exits with "password authentication failed"* — the volume was created before `infra/local/db/roles.sql` was mounted; `pnpm db:reset`.
- *Bootstrap says a role "exists with unexpected attributes"* — an earlier manual change; `pnpm db:reset` (never loosen the check).
- *"permission denied" for the application role after adding a table* — expected: grants are explicit; add them in the migration and extend the privilege-matrix test.
- Docker not running — start Docker Desktop, then `pnpm db:up`.

## 7. Known limits

- **SD-03 resolved for Phase 1A (D-040):** data written by a migration (the system role templates) is inserted by `app_owner` between `ALTER TABLE … NO FORCE ROW LEVEL SECURITY` and `… FORCE ROW LEVEL SECURITY` **inside that migration file's own implicit transaction** (a failure rolls everything back, including the `NO FORCE`); no `BYPASSRLS` is used; `tests/db/rls-catalog.test.ts` asserts every table is `FORCE`d afterwards. Do the same, narrowly, for any future data migration, and review it as security-sensitive.
- **Extensions are created by the bootstrap, not by migrations.** `scripts/db/bootstrap.mjs` (platform admin) creates `btree_gist` (needed by the financial-year overlap constraint); the migration only checks it exists. The local/CI stack empties `supautils.privileged_extensions` (`infra/local/db/hardening.conf`, SD-13/D-045), so the migration role could not create it anyway.
- **Handing a function to `app_definer`:** do every `GRANT`/`REVOKE`/`COMMENT` first, then `ALTER FUNCTION … OWNER TO app_definer` (the owner loses those rights afterwards); a trigger function that later migrations must attach needs `SET ROLE app_definer; GRANT EXECUTE … TO app_owner; RESET ROLE;` after the hand-over (a grant made before it is absorbed into the old owner's implicit rights). See migration `20261129000000_audit_and_permissions`.
- The local stack allows e-mail auto-confirm and has no SMTP; production settings are a Phase 6 task.
- SD-13: the platform's `supautils` lets any login role create privileged extensions; see decisions D-033.
