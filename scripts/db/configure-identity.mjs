#!/usr/bin/env node
/**
 * OPERATIONS step (D-047): switch the database to verify the user's own Auth token itself (mode `verified_hs256`)
 * and load the HS256 key material, or switch back (`--mode trusted_context`). LOCAL stack only: the secret comes
 * from the git-ignored infra/local/.env and is passed to the database as a parameter; it is never printed, never
 * in git, never in the audit log. Runs as `app_owner`, the only role allowed to call app.configure_identity().
 * Hosted: the owner runs the equivalent once, with the project's legacy JWT secret, and ONLY if the project still
 * uses it (docs/sd-02-database-side-verification.md); that is a hosted change that needs the owner's approval.
 */
import pg from "pg";
import { loadLocalEnv, localConnection } from "./lib.mjs";

const mode = process.argv.includes("--mode") ? process.argv[process.argv.indexOf("--mode") + 1] : "verified_hs256";
if (!["verified_hs256", "trusted_context"].includes(mode)) {
  console.error("usage: node scripts/db/configure-identity.mjs [--mode verified_hs256|trusted_context]");
  process.exit(2);
}
const secret = mode === "verified_hs256" ? Buffer.from(loadLocalEnv().GOTRUE_JWT_SECRET ?? "", "utf8") : null;
const client = new pg.Client(localConnection("app_owner"));
try {
  await client.connect();
  await client.query("SELECT app.configure_identity($1, $2::bytea)", [mode, secret]);
  console.log(`Identity mode: ${mode}.`);
} catch (error) {
  console.error(`configure-identity failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
