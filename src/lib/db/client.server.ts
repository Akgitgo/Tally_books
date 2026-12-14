import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv } from "@/lib/env.server";

/**
 * The ONE Prisma client, connected as the restricted `app_runtime` role (the environment schema rejects any
 * other user name; D-031). It is deliberately NOT exported from this folder's public API: application code
 * reaches the database only through `withUser()` / `withTenant()` (D-035), which establish the transaction-local
 * identity and tenant context that row-level security needs. Lint forbids importing Prisma anywhere else.
 */
const globalForPrisma = globalThis as unknown as { __khataPrisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  // Reused across hot reloads in development so a reload does not leak a connection pool.
  globalForPrisma.__khataPrisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: getServerEnv().DATABASE_URL, max: 10, idleTimeoutMillis: 30_000 }),
  });
  return globalForPrisma.__khataPrisma;
}

/** For tests: close the pool and forget the client. */
export async function disconnectPrismaForTests(): Promise<void> {
  const client = globalForPrisma.__khataPrisma;
  globalForPrisma.__khataPrisma = undefined;
  await client?.$disconnect();
}
