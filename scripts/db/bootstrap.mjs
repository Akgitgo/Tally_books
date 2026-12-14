#!/usr/bin/env node
/**
 * One-time (idempotent) bootstrap of the LOCAL database: the cluster-level objects that migrations must not
 * create themselves - roles, the `app` / `app_meta` schemas and their ownership. Runs as the stack's admin role
 * `postgres` (the highest role a hosted Supabase project also gives its customers; no superuser needed).
 *
 * Privilege model (docs/security-design-review.md §4-§8, decisions D-024/D-030):
 *   app_owner   owns schema `app` and `app_meta`; the ONLY role that runs migrations (DDL). NOT superuser,
 *               NOT BYPASSRLS, cannot create roles or databases, never used by the running application.
 *   app_runtime the application's connection role: NOT owner, NOT BYPASSRLS, NOT superuser, no DDL. Gets
 *               exactly the table privileges the migrations grant it. Statement / lock / idle-in-transaction
 *               timeouts are set on the role.
 *   app_definer NOLOGIN owner of the (few, reviewed) SECURITY DEFINER functions (SD-04, D-037): NOT superuser, NOT
 *               BYPASSRLS, no password, nobody can connect as it. app_owner may SET ROLE to it only to hand a
 *               function over to it during a migration.
 *   anon, authenticated, service_role (Supabase API roles) get NO privilege on `app` or `app_meta`.
 * Passwords come from the git-ignored infra/local/.env and are never printed.
 */
import pg from "pg";
import { localConnection } from "./lib.mjs";

const UNPRIVILEGED = "NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT";
const APP_ROLE_ATTRS = `LOGIN ${UNPRIVILEGED}`;
const DEFINER_ROLE_ATTRS = `NOLOGIN ${UNPRIVILEGED}`;

async function main() {
  const owner = localConnection("app_owner");
  const runtime = localConnection("app_runtime");
  const client = new pg.Client(localConnection("postgres"));
  await client.connect();
  try {
    for (const [name, conn] of [
      ["app_owner", owner],
      ["app_runtime", runtime],
    ]) {
      const { rows } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [name]);
      if (rows.length === 0) await client.query(`CREATE ROLE ${name} ${APP_ROLE_ATTRS}`);
      // Never silently "fix" an existing role: an unexpected attribute (superuser, bypassrls, ...) is a finding.
      const { rows: attrs } = await client.query(
        `SELECT rolcanlogin, NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS unprivileged
           FROM pg_roles WHERE rolname = $1`,
        [name],
      );
      if (!attrs[0]?.rolcanlogin || !attrs[0]?.unprivileged) {
        throw new Error(
          `role ${name} exists with unexpected attributes; run \`pnpm db:reset\` to rebuild the local stack`,
        );
      }
      const { rows: stmt } = await client.query(
        "SELECT format('ALTER ROLE %I PASSWORD %L', $1::text, $2::text) AS sql",
        [name, conn.password],
      );
      await client.query(stmt[0].sql);
    }

    // The NOLOGIN owner of SECURITY DEFINER functions. Never given a password; never able to connect.
    {
      const { rows } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'app_definer'");
      if (rows.length === 0) await client.query(`CREATE ROLE app_definer ${DEFINER_ROLE_ATTRS}`);
      const { rows: attrs } = await client.query(
        `SELECT NOT rolcanlogin AS nologin, NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS unprivileged
           FROM pg_roles WHERE rolname = 'app_definer'`,
      );
      if (!attrs[0]?.nologin || !attrs[0]?.unprivileged) {
        throw new Error(
          "role app_definer exists with unexpected attributes; run `pnpm db:reset` to rebuild the local stack",
        );
      }
      // app_owner may hand functions over to it (ALTER FUNCTION ... OWNER TO) but never inherits its rights.
      await client.query("GRANT app_definer TO app_owner WITH INHERIT FALSE, SET TRUE");
    }

    // btree_gist makes the financial-year overlap exclusion constraint possible (uuid equality inside a GiST index).
    // It is created HERE, by the platform admin, and not by a migration: installing an extension is a trust decision
    // (SD-13) and must not depend on the migration role being able to use a platform loophole. `btree_gist` is a
    // trusted, data-type-support extension (no functions that reach outside the database).
    // (The platform image already has schema `extensions`; a freshly created database, such as the migration
    // rebuild test's throwaway one, does not.)
    await client.query("CREATE SCHEMA IF NOT EXISTS extensions");
    await client.query("CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions");

    // The application passes the user's access token to the database as a bound parameter. PostgreSQL logs bound
    // parameters of logged statements unless told not to; the token must not reach the database log (D-047).
    await client.query("ALTER ROLE app_runtime SET log_parameter_max_length = 0");

    // Runtime guard rails: a runaway or stuck statement cannot hold the pool forever.
    await client.query("ALTER ROLE app_runtime SET statement_timeout = '15s'");
    await client.query("ALTER ROLE app_runtime SET lock_timeout = '5s'");
    await client.query("ALTER ROLE app_runtime SET idle_in_transaction_session_timeout = '30s'");

    // `postgres` is not the owner of these schemas, and GRANT/REVOKE by a non-owner silently does nothing
    // ("no privileges were granted" is only a warning). So do all of it AS app_owner: `postgres` is given
    // the right to SET ROLE app_owner for the duration of the bootstrap and loses it again at the end.
    await client.query("GRANT app_owner TO postgres WITH INHERIT FALSE, SET TRUE");
    try {
      // Creating a schema needs CREATE on the database, which only `postgres` has; AUTHORIZATION hands it over.
      await client.query("CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION app_owner");
      await client.query("CREATE SCHEMA IF NOT EXISTS app_meta AUTHORIZATION app_owner");
      await client.query("SET ROLE app_owner");
      await client.query("REVOKE ALL ON SCHEMA app, app_meta FROM PUBLIC");
      await client.query("GRANT USAGE ON SCHEMA app TO app_runtime");
    } finally {
      await client.query("RESET ROLE");
      await client.query("REVOKE app_owner FROM postgres");
    }
    console.log("Bootstrap complete: roles app_owner, app_runtime and app_definer, schemas app and app_meta.");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`bootstrap failed: ${error.message}`);
  process.exit(1);
});
