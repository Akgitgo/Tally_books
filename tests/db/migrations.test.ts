/**
 * Migration reproducibility and drift (AC-C2, AC-C7, D-015). Real PostgreSQL + the real Prisma CLI.
 *
 *  - the live local database is up to date and has no drift from prisma/schema.prisma;
 *  - an EMPTY throwaway database, bootstrapped and migrated by the same scripts, ends up with a catalog
 *    IDENTICAL to the live one (tables, constraints, indexes, policies, functions, grants, triggers);
 *  - the drift check really fails when the schema is changed behind Prisma's back (self-test).
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localConnection } from "../../scripts/db/lib.mjs";
import { withClient } from "./support/db";

const ROOT = path.resolve(__dirname, "../..");
const MIGRATIONS_DIR = path.join(ROOT, "prisma", "migrations");
const migrationNames = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

function script(file: string, args: string[], database?: string) {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "db", file), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...(database ? { KHATA_DB_NAME: database } : {}) },
  });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}

async function fingerprint(database?: string): Promise<Record<string, unknown>> {
  const client = new pg.Client({ ...localConnection("supabase_admin"), ...(database ? { database } : {}) });
  await client.connect();
  try {
    const one = async (sql: string) => (await client.query(sql)).rows;
    return {
      columns: await one(`
        SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) AS dflt
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
          LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
         WHERE n.nspname = 'app' AND c.relkind = 'r' ORDER BY 1, a.attnum`),
      constraints: await one(
        `SELECT conrelid::regclass::text AS tbl, conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace = 'app'::regnamespace ORDER BY 1, 2`,
      ),
      indexes: await one(
        `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'app' ORDER BY 1, 2`,
      ),
      policies: await one(
        `SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check FROM pg_policies WHERE schemaname = 'app' ORDER BY 1, 2`,
      ),
      functions: await one(
        `SELECT p.proname, pg_get_functiondef(p.oid) AS def, p.proacl::text AS acl, p.prosecdef FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace ORDER BY 1`,
      ),
      relations: await one(
        `SELECT c.relname, c.relkind, c.relowner::regrole::text AS owner, c.relacl::text AS acl, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c WHERE c.relnamespace IN ('app'::regnamespace, 'app_meta'::regnamespace) AND c.relkind IN ('r','S','v') ORDER BY 1`,
      ),
      triggers: await one(
        `SELECT tgrelid::regclass::text AS tbl, tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'app'::regnamespace) ORDER BY 1, 2`,
      ),
      domains: await one(
        `SELECT t.typname, format_type(t.typbasetype, t.typtypmod) AS base, t.typacl::text AS acl, (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.contypid = t.oid) AS def FROM pg_type t WHERE t.typnamespace = 'app'::regnamespace AND t.typtype = 'd' ORDER BY 1`,
      ),
      schemas: await one(
        `SELECT nspname, nspowner::regrole::text AS owner, nspacl::text AS acl FROM pg_namespace WHERE nspname IN ('app','app_meta') ORDER BY 1`,
      ),
      defaultAcls: await one(
        `SELECT defaclrole::regrole::text AS role, defaclobjtype, defaclacl::text AS acl FROM pg_default_acl WHERE defaclrole = 'app_owner'::regrole ORDER BY 1, 2`,
      ),
    };
  } finally {
    await client.end();
  }
}

describe("the live local database", () => {
  it("has every migration applied, none failed, none rolled back", async () => {
    const rows = await withClient("admin", async (c) => {
      const { rows } = await c.query(
        "SELECT migration_name, finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS rolled_back, applied_steps_count FROM app_meta._prisma_migrations ORDER BY migration_name",
      );
      return rows;
    });
    expect(rows.map((r) => r.migration_name)).toEqual(migrationNames);
    expect(rows.every((r) => r.finished && !r.rolled_back)).toBe(true);
  });

  it("`prisma migrate status` reports the database schema is up to date", () => {
    const r = script("prisma.mjs", ["migrate", "status"]);
    expect(r.status).toBe(0);
    expect(r.out).toContain("Database schema is up to date");
  });

  it("`prisma migrate diff` finds NO drift between the live database and prisma/schema.prisma", () => {
    const r = script("prisma.mjs", [
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      "prisma/schema.prisma",
      "--exit-code",
    ]);
    expect(r.status).toBe(0);
    expect(r.out).toContain("No difference detected");
  });
});

describe("rebuild from an EMPTY database (the AC-C7 procedure, automated)", () => {
  const dbName = `khata_rebuild_${Date.now().toString(36)}`;
  let live: Record<string, unknown>;

  beforeAll(async () => {
    live = await fingerprint();
    await withClient("admin", (c) => c.query(`CREATE DATABASE ${dbName} OWNER postgres`));
  });
  afterAll(async () => {
    await withClient("admin", async (c) => {
      await c.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [dbName]);
      await c.query(`DROP DATABASE IF EXISTS ${dbName}`);
    });
  });

  it("starts empty, bootstraps, and applies every migration", () => {
    const boot = script("bootstrap.mjs", [], dbName);
    expect(boot.status, boot.out).toBe(0);
    const migrate = script("prisma.mjs", ["migrate", "deploy"], dbName);
    expect(migrate.status, migrate.out).toBe(0);
    for (const name of migrationNames) expect(migrate.out).toContain(name);
  });

  it("is idempotent: bootstrap and deploy can be repeated with nothing pending", () => {
    expect(script("bootstrap.mjs", [], dbName).status).toBe(0);
    const again = script("prisma.mjs", ["migrate", "deploy"], dbName);
    expect(again.status).toBe(0);
    expect(again.out).toContain("No pending migrations");
  });

  it("produces a catalog IDENTICAL to the live database (columns, constraints, indexes, policies, functions, grants, triggers, domain)", async () => {
    const rebuilt = await fingerprint(dbName);
    for (const key of Object.keys(live)) expect(rebuilt[key], key).toEqual(live[key]);
  });

  it("has no drift from prisma/schema.prisma either", () => {
    const r = script(
      "prisma.mjs",
      ["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"],
      dbName,
    );
    expect(r.status).toBe(0);
  });

  it("SELF-TEST: the drift check FAILS when the schema is changed behind Prisma's back", async () => {
    const owner = new pg.Client({ ...localConnection("app_owner"), database: dbName });
    await owner.connect();
    try {
      await owner.query("ALTER TABLE app.companies ADD COLUMN sneaky text");
      const r = script(
        "prisma.mjs",
        ["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"],
        dbName,
      );
      expect(r.status).toBe(2); // 2 = differences found
      expect(r.out).toContain("sneaky");
    } finally {
      await owner.end();
    }
  });
});
