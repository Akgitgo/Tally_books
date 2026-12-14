#!/usr/bin/env node
/**
 * Restore drill for the LOCAL database.   pnpm db:restore-drill [--backup <file name in backups/>]
 *
 * Restores the newest backup (see `pnpm db:backup`) into a SCRATCH database named `restore_drill`, created in the same
 * container, verifies the result, and drops the scratch database again (also on failure). Prints PASS / WARN / FAIL per
 * check; exits non-zero on any FAIL.
 *
 * Safety:
 *   - the only database this script ever creates, restores into or drops is `restore_drill` (hard-coded, asserted before
 *     every DDL statement); the live database is only READ, inside a read-only transaction;
 *   - everything runs on the local stack (127.0.0.1, `docker exec` into the local database container).
 *
 * Roles: the application roles (app_owner, app_runtime, app_definer) are CLUSTER objects and already exist in the
 * container, so the archive is restored WITH owners and privileges (no --no-owner, no --no-acl). That is what lets the
 * drill prove the security posture came back, not just the rows: SECURITY DEFINER functions owned by app_definer,
 * grants to app_runtime, FORCEd row-level security. The two DATABASE-level prerequisites the bootstrap normally
 * provides (schema `extensions` with btree_gist, needed by the financial-year overlap constraint) are created first.
 *
 * What this proves: the dump is readable; the data and structure of schemas `app` and `app_meta` restore completely
 * and identically (counts, content digests, catalog); the accounting and audit invariants hold on the copy.
 * What it does NOT prove: hosted backups or point-in-time recovery (nothing hosted is touched, D-018); that the `auth`
 * schema can be restored (it is not in the backup); recovery time on production-sized data; that the roles can be
 * re-created on a different cluster (they are created by `pnpm db:setup`'s bootstrap).
 */
import { readdirSync, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  BACKUP_DIR,
  DUMP_PREFIX,
  DUMP_SUFFIX,
  MANIFEST_SUFFIX,
  ROOT,
  SCHEMAS,
  SCRATCH_DB,
  adminClient,
  assertLocalDbContainer,
  collectInventory,
  compareCatalog,
  compareTables,
  containerCopyIn,
  containerRemove,
  liveDatabase,
  normaliseSession,
  pgRun,
  sample,
  seconds,
  sha256File,
} from "./backup-lib.mjs";

/** The single guard in front of every statement that creates, restores into or drops a database. */
function assertScratch(name) {
  if (name !== "restore_drill")
    throw new Error(`refusing to touch database "${name}": the drill only ever uses restore_drill`);
  return name;
}

const results = [];
function record(status, name, detail = "") {
  results.push({ status, name, detail });
  console.log(`${status.padEnd(4)}  ${name}${detail ? ` - ${detail}` : ""}`);
}
const pass = (name, detail) => record("PASS", name, detail);
const fail = (name, detail) => record("FAIL", name, detail);
const warn = (name, detail) => record("WARN", name, detail);

function chooseBackup() {
  const i = process.argv.indexOf("--backup");
  let dumpName;
  if (i !== -1) {
    dumpName = process.argv[i + 1];
    if (
      !dumpName ||
      path.basename(dumpName) !== dumpName ||
      !dumpName.startsWith(DUMP_PREFIX) ||
      !dumpName.endsWith(DUMP_SUFFIX)
    ) {
      throw new Error(`--backup takes the name of a ${DUMP_PREFIX}*${DUMP_SUFFIX} file inside backups/`);
    }
  } else {
    if (!existsSync(BACKUP_DIR)) throw new Error("no backups/ directory: run `pnpm db:backup` first");
    const names = readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith(DUMP_PREFIX) && f.endsWith(DUMP_SUFFIX))
      .sort(); // the UTC timestamp in the name sorts chronologically
    dumpName = names.at(-1);
    if (!dumpName) throw new Error("no backup found in backups/: run `pnpm db:backup` first");
  }
  const dumpPath = path.join(BACKUP_DIR, dumpName);
  const manifestPath = path.join(BACKUP_DIR, dumpName.slice(0, -DUMP_SUFFIX.length) + MANIFEST_SUFFIX);
  if (!existsSync(dumpPath)) throw new Error(`${dumpName} does not exist`);
  if (!existsSync(manifestPath)) throw new Error(`${dumpName} has no manifest next to it`);
  return { dumpName, dumpPath, manifest: JSON.parse(readFileSync(manifestPath, "utf8")) };
}

const RLS_SQL = `SELECT n.nspname || '.' || c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
                   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = ANY($1::text[]) AND c.relkind IN ('r', 'p')
                  ORDER BY (n.nspname || '.' || c.relname) COLLATE "C"`;

async function createScratch(maintenance, liveDb) {
  const name = assertScratch(SCRATCH_DB);
  const id = maintenance.escapeIdentifier(name);
  await maintenance.query(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`); // a leftover of an earlier crashed drill
  // template0 inherits encoding and locale; verify below that they equal the live database's.
  await maintenance.query(`CREATE DATABASE ${id} TEMPLATE template0`);
  const q = `SELECT datname, pg_encoding_to_char(encoding) AS enc, datcollate, datctype, datlocprovider::text AS prov,
                    to_jsonb(d)->>'datlocale' AS loc
               FROM pg_database d WHERE datname = ANY($1::text[])`;
  const { rows } = await maintenance.query(q, [[name, liveDb]]);
  const a = rows.find((r) => r.datname === name);
  const b = rows.find((r) => r.datname === liveDb);
  const same = a && b && ["enc", "datcollate", "datctype", "prov", "loc"].every((k) => a[k] === b[k]);
  return same
    ? { ok: true, detail: `${a.enc}, ${a.datcollate}` }
    : { ok: false, detail: "scratch database encoding / collation differs from the live database" };
}

async function dropScratch(maintenance) {
  const name = assertScratch(SCRATCH_DB);
  await maintenance.query(`DROP DATABASE IF EXISTS ${maintenance.escapeIdentifier(name)} WITH (FORCE)`);
  const { rows } = await maintenance.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  return rows.length === 0;
}

async function main() {
  assertScratch(SCRATCH_DB);
  const liveDb = liveDatabase();
  if (liveDb === SCRATCH_DB) throw new Error("the live database must not be named restore_drill");
  assertLocalDbContainer();
  const { dumpName, dumpPath, manifest } = chooseBackup();
  if (manifest.manifestVersion !== 2) {
    throw new Error(
      `${dumpName} has manifest version ${manifest.manifestVersion}; this drill reads version 2. Take a new backup.`,
    );
  }

  console.log(`Restore drill: ${dumpName}`);
  console.log(
    `  backup taken ${manifest.createdAtUtc}, ${manifest.sizeBytes} bytes, ${manifest.tools?.pgDump ?? "pg_dump ?"}`,
  );
  console.log(`  scratch database: ${SCRATCH_DB} (the live database "${liveDb}" is only read)`);
  console.log("");

  // 0. The file is the file the manifest describes.
  const actualSha = await sha256File(dumpPath);
  const sizeOk = statSync(dumpPath).size === manifest.sizeBytes;
  if (actualSha === manifest.sha256 && sizeOk) pass("backup file integrity", "sha256 and size equal the manifest");
  else fail("backup file integrity", "the dump does not match its manifest (corrupted or replaced); not restoring it");
  if (actualSha !== manifest.sha256 || !sizeOk) return;

  const maintenance = await adminClient("template1"); // maintenance connection: never the live database
  let scratch;
  let live;
  try {
    // 1. Scratch database.
    const created = await createScratch(maintenance, liveDb);
    (created.ok ? pass : fail)(
      "scratch database created",
      created.ok ? `${SCRATCH_DB}, ${created.detail}` : created.detail,
    );
    if (!created.ok) return;

    scratch = await adminClient(assertScratch(SCRATCH_DB));
    // Database-level prerequisites. pg_dump of two schemas carries neither extensions nor the database-wide default
    // privileges, and the roles are cluster objects that already exist. So, exactly as for a fresh database:
    //  - schema `extensions` + btree_gist (scripts/db/bootstrap.mjs), needed by the financial-year overlap constraint;
    //  - the safe defaults of the baseline migration (REVOKE EXECUTE ON FUNCTIONS / USAGE ON TYPES FROM PUBLIC for
    //    everything app_owner creates later). Without them a function created later would be callable by PUBLIC.
    // If a future migration adds another database-wide default, the structure check below fails until it is added here.
    await scratch.query("CREATE SCHEMA IF NOT EXISTS extensions");
    await scratch.query("CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions");
    await scratch.query("ALTER DEFAULT PRIVILEGES FOR ROLE app_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC");
    await scratch.query("ALTER DEFAULT PRIVILEGES FOR ROLE app_owner REVOKE USAGE ON TYPES FROM PUBLIC");

    // 2. Restore, with owners and privileges, in ONE transaction: all or nothing.
    const inContainer = `/tmp/khata-restore-drill-${process.pid}.dump`;
    const restoreStart = Date.now();
    let stderr = "";
    try {
      containerCopyIn(BACKUP_DIR, dumpName, inContainer);
      stderr = pgRun("pg_restore", [
        "--dbname",
        assertScratch(SCRATCH_DB),
        "--exit-on-error",
        "--single-transaction",
        inContainer,
      ]).stderr;
    } catch (e) {
      fail("pg_restore into the scratch database", e.message);
      return;
    } finally {
      containerRemove(inContainer);
    }
    const notes = stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
    pass(
      "pg_restore into the scratch database",
      `single transaction, owners and privileges kept, ${seconds(Date.now() - restoreStart)}s`,
    );
    if (notes.length > 0)
      warn(
        "pg_restore printed messages",
        sample(
          notes.map((l) => l.slice(0, 160)),
          3,
        ),
      );

    await normaliseSession(scratch);
    live = await adminClient(liveDb);
    await normaliseSession(live);
    await live.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

    const got = await collectInventory(scratch);

    // 3. Row counts equal the manifest (and the table list is the same).
    const t = compareTables(manifest.tables, got.tables);
    const countTotal = Object.values(manifest.tables).reduce((n, x) => n + x.rows, 0);
    if (t.missing.length + t.extra.length + t.countDiff.length === 0) {
      pass("row counts equal the manifest", `${Object.keys(manifest.tables).length} tables, ${countTotal} rows`);
    } else {
      const parts = [];
      if (t.missing.length) parts.push(`missing tables: ${sample(t.missing)}`);
      if (t.extra.length) parts.push(`unexpected tables: ${sample(t.extra)}`);
      if (t.countDiff.length) parts.push(`counts differ: ${sample(t.countDiff)}`);
      fail("row counts equal the manifest", parts.join("; "));
    }
    // 3b. Not only how many rows: the same rows.
    if (t.digestDiff.length === 0 && t.countDiff.length === 0 && t.missing.length === 0) {
      pass("row contents equal the manifest", "per-table sha256 digest of every row matches");
    } else {
      fail(
        "row contents equal the manifest",
        t.digestDiff.length ? `content differs: ${sample(t.digestDiff)}` : "see the row-count failure above",
      );
    }

    // 4. Posted voucher lines balance.
    try {
      const bal = (
        await scratch.query(`
          SELECT count(*)::text AS lines, count(DISTINCT v.id)::text AS vouchers,
                 coalesce(sum(l.debit), 0)::text AS debit, coalesce(sum(l.credit), 0)::text AS credit,
                 coalesce(sum(l.debit), 0) = coalesce(sum(l.credit), 0) AS equal
            FROM app.voucher_lines l JOIN app.vouchers v ON v.company_id = l.company_id AND v.id = l.voucher_id
           WHERE v.status = 'posted'`)
      ).rows[0];
      const unbalanced = (
        await scratch.query(`
          SELECT count(*)::text AS n FROM (
            SELECT v.id FROM app.vouchers v LEFT JOIN app.voucher_lines l ON l.company_id = v.company_id AND l.voucher_id = v.id
             WHERE v.status = 'posted' GROUP BY v.id
            HAVING coalesce(sum(l.debit), 0) <> coalesce(sum(l.credit), 0) OR count(l.id) = 0) x`)
      ).rows[0].n;
      const detail = `${bal.vouchers} posted vouchers, ${bal.lines} lines, total debit ${bal.debit} = total credit ${bal.credit}`;
      if (bal.equal && unbalanced === "0") pass("posted vouchers balance (sum of debits = sum of credits)", detail);
      else
        fail(
          "posted vouchers balance (sum of debits = sum of credits)",
          `${detail}; ${unbalanced} unbalanced or line-less posted voucher(s)`,
        );
      if (bal.vouchers === "0")
        warn(
          "posted vouchers balance (sum of debits = sum of credits)",
          "the backup holds no posted vouchers, so this check was trivially true",
        );
    } catch (e) {
      fail("posted vouchers balance (sum of debits = sum of credits)", e.message);
    }

    // 5. Every posted voucher has a number and a financial year.
    try {
      const r = (
        await scratch.query(`
          SELECT count(*)::text AS posted,
                 count(*) FILTER (WHERE v.number IS NULL OR v.number = '' OR v.fy_id IS NULL
                                     OR NOT EXISTS (SELECT 1 FROM app.financial_years f WHERE f.company_id = v.company_id AND f.id = v.fy_id))::text AS bad
            FROM app.vouchers v WHERE v.status = 'posted'`)
      ).rows[0];
      if (r.bad === "0")
        pass("every posted voucher has a number and an existing financial year", `${r.posted} posted vouchers`);
      else
        fail(
          "every posted voucher has a number and an existing financial year",
          `${r.bad} of ${r.posted} posted vouchers lack one`,
        );
    } catch (e) {
      fail("every posted voucher has a number and an existing financial year", e.message);
    }

    // 6. Audit log intact: rows (checked in 3/3b), append-only triggers present, and they still reject changes.
    try {
      const auditRows = got.tables["app.audit_log"]?.rows ?? 0;
      const trg = (
        await scratch.query(`
          SELECT coalesce(bit_or(t.tgtype) FILTER (WHERE t.tgenabled = 'O' AND (t.tgtype & 2) = 2), 0) AS bits, count(*)::text AS n
            FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
           WHERE t.tgrelid = 'app.audit_log'::regclass AND NOT t.tgisinternal
             AND p.proname = 'audit_log_reject_change' AND p.pronamespace = 'app'::regnamespace`)
      ).rows[0];
      const bits = Number(trg.bits);
      const hasRow = (bits & 1) === 1 && (bits & 8) === 8 && (bits & 16) === 16; // BEFORE ROW, DELETE, UPDATE
      const hasTruncate = (bits & 32) === 32;
      const attempt = async (sql) => {
        await scratch.query("BEGIN");
        try {
          await scratch.query(sql);
          return "allowed";
        } catch (e) {
          return String(e.message).includes("kg_audit_append_only")
            ? "rejected"
            : `error: ${String(e.message).slice(0, 80)}`;
        } finally {
          await scratch.query("ROLLBACK");
        }
      };
      const outcomes = {
        update:
          auditRows > 0
            ? await attempt("UPDATE app.audit_log SET source = source WHERE id = (SELECT min(id) FROM app.audit_log)")
            : "no rows",
        delete:
          auditRows > 0
            ? await attempt("DELETE FROM app.audit_log WHERE id = (SELECT min(id) FROM app.audit_log)")
            : "no rows",
        truncate: await attempt("TRUNCATE app.audit_log"),
      };
      const after = (await scratch.query("SELECT count(*)::text AS n FROM app.audit_log")).rows[0].n;
      const detail = `UPDATE ${outcomes.update}, DELETE ${outcomes.delete}, TRUNCATE ${outcomes.truncate}; rows unchanged: ${after === String(auditRows)}`;
      if (
        hasRow &&
        hasTruncate &&
        outcomes.update !== "allowed" &&
        outcomes.delete !== "allowed" &&
        outcomes.truncate === "rejected" &&
        after === String(auditRows) &&
        (auditRows === 0 || (outcomes.update === "rejected" && outcomes.delete === "rejected"))
      ) {
        pass(
          "audit log intact and append-only triggers present",
          `${auditRows} rows, update/delete and truncate triggers enabled; ${detail}`,
        );
      } else {
        fail(
          "audit log intact and append-only triggers present",
          `row trigger: ${hasRow}, truncate trigger: ${hasTruncate}; ${detail}`,
        );
      }
      if (auditRows === 0)
        warn(
          "audit log intact and append-only triggers present",
          "the audit log is empty, so UPDATE/DELETE could not be exercised",
        );
    } catch (e) {
      fail("audit log intact and append-only triggers present", e.message);
    }

    // 7. Row-level security enabled and forced on every table that has it in the LIVE database.
    try {
      const liveRls = (await live.query(RLS_SQL, [SCHEMAS])).rows.filter((r) => r.enabled || r.forced);
      const gotRls = new Map((await scratch.query(RLS_SQL, [SCHEMAS])).rows.map((r) => [r.name, r]));
      const bad = [];
      const newer = [];
      for (const r of liveRls) {
        const g = gotRls.get(r.name);
        if (!g) (r.name in manifest.tables ? bad : newer).push(r.name);
        else if (!(g.enabled && g.forced)) bad.push(`${r.name} (enabled ${g.enabled}, forced ${g.forced})`);
        else if (!(r.enabled && r.forced)) bad.push(`${r.name} (live is enabled ${r.enabled}, forced ${r.forced})`);
      }
      if (bad.length === 0)
        pass(
          "row-level security enabled and forced on every table that has it in the live database",
          `${liveRls.length - newer.length} tables`,
        );
      else fail("row-level security enabled and forced on every table that has it in the live database", sample(bad));
      if (newer.length)
        warn("backup is older than the live schema", `tables created after this backup: ${sample(newer)}`);
    } catch (e) {
      fail("row-level security enabled and forced on every table that has it in the live database", e.message);
    }

    // 8. Migration history equals the manifest, and agrees with the live database.
    try {
      const key = (m) => `${m.name}|${m.checksum}|${m.finished}|${m.rolled_back}`;
      const a = manifest.migrations.map(key);
      const b = got.migrations.map(key);
      const liveRows = (
        await live.query(
          `SELECT migration_name AS name, checksum FROM app_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name COLLATE "C"`,
        )
      ).rows;
      const liveChecksum = new Map(liveRows.map((r) => [r.name, r.checksum]));
      const conflicting = got.migrations
        .filter((m) => liveChecksum.has(m.name) && liveChecksum.get(m.name) !== m.checksum)
        .map((m) => m.name);
      const notInLive = got.migrations.filter((m) => !liveChecksum.has(m.name)).map((m) => m.name);
      const newerInLive = liveRows.filter((r) => !got.migrations.some((m) => m.name === r.name)).map((r) => r.name);
      const unfinished = got.migrations.filter((m) => !m.finished || m.rolled_back).map((m) => m.name);
      const same = a.length === b.length && a.every((x, i) => x === b[i]);
      if (
        same &&
        got.migrations.length > 0 &&
        conflicting.length === 0 &&
        notInLive.length === 0 &&
        unfinished.length === 0
      ) {
        pass(
          "migration history matches",
          `${got.migrations.length} migrations, all finished, checksums equal the manifest and the live database`,
        );
      } else {
        const parts = [];
        if (!same) parts.push("restored history differs from the manifest");
        if (got.migrations.length === 0) parts.push("history is empty");
        if (conflicting.length) parts.push(`checksum differs from live: ${sample(conflicting)}`);
        if (notInLive.length) parts.push(`not in the live database: ${sample(notInLive)}`);
        if (unfinished.length) parts.push(`unfinished or rolled back: ${sample(unfinished)}`);
        fail("migration history matches", parts.join("; "));
      }
      if (newerInLive.length)
        warn("backup is older than the live schema", `migrations applied after this backup: ${sample(newerInLive)}`);
      const onDisk = readdirSync(path.join(ROOT, "prisma", "migrations"), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
      const unapplied = onDisk.filter((n) => !got.migrations.some((m) => m.name === n));
      if (unapplied.length && !newerInLive.length) warn("migration folders not in this backup", sample(unapplied));
    } catch (e) {
      fail("migration history matches", e.message);
    }

    // 9. Whole structure identical to the live database at backup time (the manifest's catalog fingerprint).
    const { problems: cat, equivalent } = compareCatalog(manifest.catalog, got.catalog);
    const items = Object.values(got.catalog).reduce((n, c) => n + c.count, 0);
    if (cat.length === 0) {
      const c = got.catalog;
      pass(
        "structure restored identically",
        `${items} catalog items: ${c.relation?.count ?? 0} relations, ${c.function?.count ?? 0} functions, ${c.trigger?.count ?? 0} triggers, ${c.policy?.count ?? 0} policies, ${c.constraint?.count ?? 0} constraints, ${c.index?.count ?? 0} indexes, owners and grants`,
      );
    } else {
      fail("structure restored identically", cat.join(" | "));
    }
    if (equivalent.length > 0) {
      warn(
        "expressions re-grouped by PostgreSQL on restore",
        `${equivalent.length} item(s) differ only in redundant parentheses (same boolean expression, re-parsed from the dump): ${sample(equivalent, 6)}`,
      );
    }

    // 10. The security-definer convention survived: owner app_definer, empty search_path.
    try {
      const sd = (
        await scratch.query(`
          SELECT count(*)::text AS n,
                 count(*) FILTER (WHERE pg_get_userbyid(p.proowner) <> 'app_definer'
                                     OR NOT coalesce(p.proconfig @> ARRAY['search_path=""'], false))::text AS bad
            FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.prosecdef`)
      ).rows[0];
      if (sd.bad === "0" && sd.n !== "0")
        pass("SECURITY DEFINER functions keep owner app_definer and an empty search_path", `${sd.n} functions`);
      else
        fail(
          "SECURITY DEFINER functions keep owner app_definer and an empty search_path",
          `${sd.bad} of ${sd.n} deviate`,
        );
    } catch (e) {
      fail("SECURITY DEFINER functions keep owner app_definer and an empty search_path", e.message);
    }

    // 11. Sequences did not move backwards, and the audit id sequence is past the highest audit id.
    try {
      const behind = Object.entries(manifest.sequences).filter(([name, v]) => {
        const g = got.sequences[name];
        if (g === undefined) return true;
        return v !== null && (g === null || BigInt(g) < BigInt(v));
      });
      const au = (
        await scratch.query(`
          SELECT s.last_value::text AS seq, (SELECT coalesce(max(id), 0)::text FROM app.audit_log) AS max_id
            FROM pg_sequences s WHERE (s.schemaname || '.' || s.sequencename) = pg_get_serial_sequence('app.audit_log', 'id')`)
      ).rows[0];
      const auditOk = au ? au.seq !== null && BigInt(au.seq) >= BigInt(au.max_id) : false;
      if (behind.length === 0 && auditOk)
        pass(
          "sequences restored at or beyond the backed-up positions",
          `audit id sequence ${au.seq} >= highest audit id ${au.max_id}`,
        );
      else
        fail(
          "sequences restored at or beyond the backed-up positions",
          behind.length
            ? `behind or missing: ${sample(behind.map(([n]) => n))}`
            : "the audit id sequence is behind the highest audit id (the next insert would collide)",
        );
    } catch (e) {
      fail("sequences restored at or beyond the backed-up positions", e.message);
    }
  } catch (e) {
    fail("drill aborted", e.message);
  } finally {
    for (const c of [live, scratch]) await c?.end().catch(() => undefined);
    try {
      const dropped = await dropScratch(maintenance);
      (dropped ? pass : fail)(
        "scratch database dropped",
        dropped ? `${SCRATCH_DB} no longer exists` : `${SCRATCH_DB} still exists`,
      );
    } catch (e) {
      fail("scratch database dropped", e.message);
    }
    await maintenance.end().catch(() => undefined);
  }
}

const started = Date.now();
try {
  await main();
} catch (e) {
  fail("restore drill could not run", e.message);
}
const counts = { PASS: 0, WARN: 0, FAIL: 0 };
for (const r of results) counts[r.status] += 1;
console.log("");
console.log(
  `Result: ${counts.PASS} PASS, ${counts.WARN} WARN, ${counts.FAIL} FAIL in ${seconds(Date.now() - started)}s`,
);
console.log(counts.FAIL === 0 ? "RESTORE DRILL PASSED" : "RESTORE DRILL FAILED");
process.exit(counts.FAIL === 0 ? 0 : 1);
