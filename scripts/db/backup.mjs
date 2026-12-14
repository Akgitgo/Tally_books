#!/usr/bin/env node
/**
 * Logical backup of the LOCAL database.   pnpm db:backup
 *
 * Writes, under the git-ignored `backups/` directory:
 *   khata-grid-app-<UTC timestamp>.dump           pg_dump custom format of schemas `app` and `app_meta`
 *   khata-grid-app-<UTC timestamp>.manifest.json  timestamp, tool versions, sha256 of the dump, rows and a content
 *                                                 digest per table, sequence positions, migration history, a catalog
 *                                                 fingerprint (what `pnpm db:restore-drill` verifies against)
 *
 * How: `pg_dump` runs INSIDE the local database container (`docker exec`), connecting as the local superuser over the
 * container's unix socket (so row-level security, FORCEd on every application table, cannot hide rows from the dump).
 * Row counts and digests are taken inside the SAME exported snapshot that pg_dump imports (`--snapshot`), so the
 * manifest describes exactly the data in the dump even while the application is writing.
 *
 * Safety: never overwrites an existing backup; refuses anything but the local container; the manifest holds no
 * secrets and no row data (counts and hashes only). THE DUMP ITSELF CONTAINS BUSINESS DATA: treat it as sensitive.
 */
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  BACKUP_DIR,
  DUMP_PREFIX,
  DUMP_SUFFIX,
  MANIFEST_SUFFIX,
  SCHEMAS,
  adminClient,
  assertLocalDbContainer,
  collectInventory,
  containerCopyOut,
  containerRemove,
  liveDatabase,
  normaliseSession,
  pgTool,
  pgToolVersion,
  seconds,
  sha256File,
  utcStamp,
} from "./backup-lib.mjs";

async function main() {
  const started = Date.now();
  const image = assertLocalDbContainer();
  const database = liveDatabase();
  mkdirSync(BACKUP_DIR, { recursive: true });

  const created = new Date();
  const stamp = utcStamp(created);
  const dumpName = `${DUMP_PREFIX}${stamp}${DUMP_SUFFIX}`;
  const manifestName = `${DUMP_PREFIX}${stamp}${MANIFEST_SUFFIX}`;
  const dumpPath = path.join(BACKUP_DIR, dumpName);
  const manifestPath = path.join(BACKUP_DIR, manifestName);
  const partialName = `${dumpName}.partial`;
  const partialPath = path.join(BACKUP_DIR, partialName);
  if (existsSync(dumpPath) || existsSync(manifestPath)) {
    throw new Error(`${dumpName} already exists; a backup is never overwritten. Wait one second and run again.`);
  }
  const inContainer = `/tmp/khata-${stamp}-${process.pid}.dump`;

  let inventory;
  let serverVersion;
  let pgDumpVersion;
  let tocEntries;
  const client = await adminClient(database);
  try {
    await normaliseSession(client);
    serverVersion = (await client.query("SELECT version() AS v")).rows[0].v;
    pgDumpVersion = pgToolVersion("pg_dump");

    // One consistent point in time for counts, digests, catalog AND the dump.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = (await client.query("SELECT pg_export_snapshot() AS s")).rows[0].s;
    if (!/^[0-9A-Fa-f-]+$/.test(snapshot)) throw new Error("unexpected snapshot identifier");
    inventory = await collectInventory(client);

    pgTool("pg_dump", [
      "-d",
      database,
      "--format=custom",
      ...SCHEMAS.flatMap((s) => ["--schema", s]),
      `--snapshot=${snapshot}`,
      "--file",
      inContainer,
    ]);
    await client.query("ROLLBACK"); // the snapshot only has to outlive pg_dump's start

    // The archive must be readable: list its table of contents (reads no data).
    const toc = pgTool("pg_restore", ["--list", inContainer]);
    tocEntries = toc.split(/\r?\n/).filter((l) => l.trim() !== "" && !l.startsWith(";")).length;
    containerCopyOut(inContainer, BACKUP_DIR, partialName);
  } finally {
    containerRemove(inContainer);
    await client.end().catch(() => undefined);
  }

  const size = statSync(partialPath).size;
  if (size === 0 || tocEntries === 0) {
    unlinkSync(partialPath);
    throw new Error("pg_dump produced an empty archive; nothing was kept.");
  }
  const sha256 = await sha256File(partialPath);
  copyFileSync(partialPath, dumpPath, constants.COPYFILE_EXCL); // fails rather than overwrite
  unlinkSync(partialPath);

  const manifest = {
    manifestVersion: 2,
    createdAtUtc: created.toISOString(),
    file: dumpName,
    sizeBytes: size,
    sha256,
    format: "pg_dump custom archive (--format=custom)",
    tocEntries,
    schemas: SCHEMAS,
    database,
    consistency:
      "counts, digests and catalog were read inside the exported snapshot that pg_dump imported (--snapshot)",
    tools: {
      pgDump: pgDumpVersion,
      server: serverVersion.split(" on ")[0],
      serverImage: image.split("@")[0],
      node: process.version,
    },
    notIncluded: [
      "auth schema (GoTrue users, password hashes, MFA secrets)",
      "roles and passwords (cluster level)",
      "extensions (created by the bootstrap)",
    ],
    sensitive: "The dump file contains business data. Store it like the database itself.",
    tables: inventory.tables,
    sequences: inventory.sequences,
    migrations: inventory.migrations,
    catalog: inventory.catalog,
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  for (const f of [dumpPath, manifestPath]) chmodSync(f, 0o444);

  const tableCount = Object.keys(inventory.tables).length;
  const rowCount = Object.values(inventory.tables).reduce((n, t) => n + t.rows, 0);
  console.log(`Backup written in ${seconds(Date.now() - started)}s`);
  console.log(`  dump      backups/${dumpName}  (${size} bytes, ${tocEntries} archive entries)`);
  console.log(`  manifest  backups/${manifestName}`);
  console.log(`  sha256    ${sha256}`);
  console.log(`  contents  ${tableCount} tables, ${rowCount} rows, ${inventory.migrations.length} migrations recorded`);
  console.log("  The dump contains business data: it is git-ignored, but store and share it like the database itself.");
  console.log("  Next: pnpm db:restore-drill   (proves this backup restores)");
}

main().catch((error) => {
  console.error(`backup failed: ${error.message}`);
  process.exit(1);
});
