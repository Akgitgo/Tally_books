import pg from "pg";
import { localConnection } from "../../../scripts/db/lib.mjs";

/** Fail fast with an actionable message when the local database is not running / not set up. */
export default async function globalSetup(): Promise<void> {
  const hint = "Start and prepare the local database first:  pnpm db:up && pnpm db:setup";
  let client: pg.Client | undefined;
  try {
    client = new pg.Client({ ...localConnection("app_runtime"), connectionTimeoutMillis: 5000 });
    await client.connect();
    const { rows } = await client.query("select to_regclass('app.users') as t");
    if (!rows[0]?.t) throw new Error("schema `app` has no tables (migrations not applied)");
  } catch (error) {
    throw new Error(`Local database is not ready: ${(error as Error).message}. ${hint}`);
  } finally {
    await client?.end().catch(() => undefined);
  }
}
