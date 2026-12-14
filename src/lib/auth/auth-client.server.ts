import "server-only";
import { createAuthClient as createNeonAuthClient, SupabaseAuthAdapter } from "@neondatabase/auth";
import { getServerEnv } from "@/lib/env.server";
import type { AuthPort } from "./session.server";

/**
 * A stateless Neon Auth client for server use using SupabaseAuthAdapter so it satisfies `AuthPort`.
 */
export function createAuthClient(): AuthPort {
  const env = getServerEnv();
  const client = createNeonAuthClient(env.AUTH_API_URL, {
    adapter: SupabaseAuthAdapter(),
  });
  return client as unknown as AuthPort;
}
