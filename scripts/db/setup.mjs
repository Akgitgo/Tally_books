#!/usr/bin/env node
/**
 * Bring an EMPTY (or already set up) local database to the current state, reproducibly:
 * generate local secrets -> bootstrap roles/schemas -> apply every migration -> generate the Prisma client
 * -> create `.env.local` for `pnpm dev` (only if missing).
 * Requires `pnpm db:up` first. Safe to re-run.
 */
import { spawnSync } from "node:child_process";
import { ROOT, ensureLocalEnv } from "./lib.mjs";

ensureLocalEnv();
for (const args of [
  ["scripts/db/bootstrap.mjs"],
  ["scripts/db/prisma.mjs", "migrate", "deploy"],
  ["scripts/db/configure-identity.mjs"], // strong identity: the database verifies the user's own token (D-047)
  ["scripts/db/prisma.mjs", "generate"],
  ["scripts/db/dev-env.mjs"],
]) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log("Local database is ready.");
