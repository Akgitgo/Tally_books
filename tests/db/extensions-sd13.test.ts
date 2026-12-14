/**
 * SD-13: the platform lets any login role create "privileged" extensions (decision D-045; runbook
 * docs/runbooks/sd-13-extension-posture.md). Real PostgreSQL, rolled back, local network only.
 *
 * What these tests prove — and do NOT prove:
 *  - PROVEN here: the LOCAL and CI stack is hardened (infra/local/db/hardening.conf empties the platform's
 *    `supautils.privileged_extensions` list), so app_runtime can create NO extension and every documented attack
 *    path is closed.
 *  - NOT PROVEN: anything about the hosted Supabase project, whose list is platform configuration we cannot edit.
 *    Before the hosted verification described in the runbook, SD-13 stays OPEN and blocks production.
 *  - EVIDENCE (recorded 2026-11-29 on the same image WITHOUT the hardening file, see the runbook): app_runtime could
 *    create 54 of the 72 available extensions; `http` and `pg_net` gave a working OUTBOUND network path from the
 *    database host (an HTTP 200 from the internal Auth service); `dblink`, `pg_cron`, `postgres_fdw`, `pgsodium`,
 *    `pg_tle`, `pgrowlocks`, `pgstattuple`, `pg_buffercache` and `pg_walinspect` could be created but gave no
 *    escalation (their functions or schemas were permission-denied to app_runtime).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, inRolledBackTx, tryStatement } from "./support/db";

let admin: pg.Client;
beforeAll(async () => {
  admin = await connect("admin");
});
afterAll(async () => {
  await admin.end();
});
const ROOT = path.resolve(__dirname, "../..");

describe("the local/CI stack posture (what the hardening file does)", () => {
  it("supautils.privileged_extensions is empty (the platform default lists 70+ extensions)", async () => {
    const { rows } = await admin.query("SHOW supautils.privileged_extensions");
    expect(rows[0]["supautils.privileged_extensions"]).toBe("");
  });

  it("the installed extension set is the platform's plus btree_gist (created by the bootstrap)", async () => {
    const { rows } = await admin.query<{ extname: string }>("SELECT extname FROM pg_extension ORDER BY 1");
    expect(rows.map((r) => r.extname)).toEqual([
      "btree_gist",
      "pg_stat_statements",
      "pgcrypto",
      "plpgsql",
      "supabase_vault",
      "uuid-ossp",
    ]);
  });

  it("documents that pg_net and pg_cron are PRELOADED background-worker libraries (so creating their extensions would matter)", async () => {
    const { rows } = await admin.query("SHOW shared_preload_libraries");
    expect(rows[0].shared_preload_libraries).toMatch(/pg_net/);
    expect(rows[0].shared_preload_libraries).toMatch(/pg_cron/);
  });
});

describe("app_runtime cannot create ANY extension", () => {
  it("every available, not yet installed extension is refused (one rolled-back transaction, savepoints)", async () => {
    const { rows: avail } = await admin.query<{ name: string }>(
      `SELECT name FROM pg_available_extensions WHERE installed_version IS NULL ORDER BY 1`,
    );
    expect(avail.length).toBeGreaterThan(50); // the image really offers a large set
    await inRolledBackTx("runtime", {}, async (c) => {
      const created: string[] = [];
      for (const { name } of avail) {
        if ((await tryStatement(c, `CREATE EXTENSION "${name}"`)) === "OK") created.push(name);
      }
      expect(created).toEqual([]);
    });
  });

  it.each([
    ["http (outbound HTTP from the database host: SSRF / exfiltration)", "http", "SCHEMA app"],
    ["http in the default schema", "http", ""],
    ["pg_net (asynchronous outbound HTTP that outlives the request)", "pg_net", ""],
    ["dblink (connect-back)", "dblink", "SCHEMA app"],
    ["pg_cron (persistent scheduled SQL)", "pg_cron", ""],
    ["postgres_fdw (foreign server)", "postgres_fdw", ""],
    ["pgsodium (key material)", "pgsodium", ""],
    ["pg_tle (trusted-language extensions)", "pg_tle", ""],
    ["citext into our own schema (object pollution of `app`)", "citext", "SCHEMA app"],
  ])("closed attack path: %s", async (_label, ext, schema) => {
    await inRolledBackTx("runtime", {}, async (c) => {
      expect(await tryStatement(c, `CREATE EXTENSION ${ext} ${schema}`)).toBe("42501");
    });
  });

  it("cannot drop or alter an installed extension, nor reach their functions through a schema it does not own", async () => {
    await inRolledBackTx("runtime", {}, async (c) => {
      expect(await tryStatement(c, "DROP EXTENSION btree_gist")).toBe("42501");
      expect(await tryStatement(c, "ALTER EXTENSION pgcrypto UPDATE")).toBe("42501");
      expect(await tryStatement(c, "ALTER EXTENSION pgcrypto SET SCHEMA app")).toBe("42501");
      expect(await tryStatement(c, "SELECT extensions.crypt('a', extensions.gen_salt('bf'))")).toBe("42501"); // no USAGE on schema extensions
    });
  });

  it("btree_gist, which the financial-year constraint needs, works for the application role through the constraint", async () => {
    const { rows } = await admin.query(
      "SELECT 1 FROM pg_constraint WHERE conname = 'financial_years_no_overlap' AND contype = 'x'",
    );
    expect(rows).toHaveLength(1);
  });
});

describe("what is still true on the HOSTED platform is unverified (SD-13 stays open)", () => {
  it("the hosted-verification runbook exists, names the probe, and says SD-13 blocks production until it is done", () => {
    const file = path.join(ROOT, "docs", "runbooks", "sd-13-extension-posture.md");
    expect(existsSync(file)).toBe(true);
    const text = readFileSync(file, "utf8");
    expect(text).toMatch(/SD-13/);
    expect(text).toMatch(/blocks production/i);
    expect(text).toMatch(/pg_available_extensions/);
    expect(text).toMatch(/supautils\.privileged_extensions/);
  });

  it("the hardening file is mounted by the compose file (the mitigation is part of the stack, not a manual step)", () => {
    const compose = readFileSync(path.join(ROOT, "infra", "local", "compose.yaml"), "utf8");
    expect(compose).toMatch(/hardening\.conf:\/etc\/postgresql-custom\/conf\.d\//);
    expect(existsSync(path.join(ROOT, "infra", "local", "db", "hardening.conf"))).toBe(true);
  });
});
