import { defineConfig } from "prisma/config";

/**
 * Prisma CLI configuration (Prisma 7: the connection URL lives here, not in schema.prisma).
 *
 * Only the CLI (migrate / diff / generate) uses this file, and it connects as the MIGRATION role `app_owner`
 * (D-015: the application never runs migrations; the runtime role `app_runtime` cannot change the schema).
 * The URL is read from MIGRATION_DATABASE_URL; for the LOCAL stack `pnpm db:*` scripts set it from the
 * git-ignored infra/local/.env, so no secret is ever written into a tracked file.
 *
 * `?schema=app_meta` puts Prisma's bookkeeping table (`_prisma_migrations`) in the non-exposed `app_meta`
 * schema, owned by app_owner, instead of `public` (SD-06).
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.MIGRATION_DATABASE_URL ?? "" },
});
