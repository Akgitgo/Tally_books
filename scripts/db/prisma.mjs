#!/usr/bin/env node
/**
 * Run the Prisma CLI against the LOCAL stack as the migration role.   node scripts/db/prisma.mjs <prisma args...>
 * Sets MIGRATION_DATABASE_URL from the git-ignored infra/local/.env (app_owner, bookkeeping table in `app_meta`).
 * Examples: `migrate deploy`, `migrate status`, `generate`.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { ROOT, localUrl } from "./lib.mjs";

const require = createRequire(import.meta.url);
const cli = require.resolve("prisma/build/index.js");
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: ROOT,
  stdio: "inherit",
  env: {
    ...process.env,
    MIGRATION_DATABASE_URL: localUrl("app_owner", "?schema=app_meta"),
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
    CHECKPOINT_DISABLE: "1",
  },
});
process.exit(result.status ?? 1);
