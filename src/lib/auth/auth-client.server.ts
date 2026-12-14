import "server-only";
import { createAuthClient as createNeonAuthClient } from "@neondatabase/auth";
import { getServerEnv } from "@/lib/env.server";
import type { AuthPort, AuthSessionData, AuthUser } from "./session.server";

function mapUser(raw: Record<string, unknown> | null | undefined): AuthUser | null {
  if (!raw || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    email: typeof raw.email === "string" ? raw.email : undefined,
    email_confirmed_at: raw.emailVerified ? new Date().toISOString() : undefined,
    user_metadata: typeof raw.name === "string" ? { full_name: raw.name } : null,
  };
}

function mapSession(
  token: string | undefined,
  refreshToken?: string,
  expiresAt?: string | Date | null,
): AuthSessionData | null {
  if (!token) return null;
  const expiresIn =
    expiresAt != null ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)) : 3600;
  return {
    access_token: token,
    refresh_token: refreshToken ?? token,
    expires_in: expiresIn,
  };
}

/**
 * A stateless Neon Auth client for server use that satisfies `AuthPort`.
 */
export function createAuthClient(): AuthPort {
  const env = getServerEnv();
  const client = createNeonAuthClient(env.AUTH_API_URL);

  return {
    async getUser(jwt: string) {
      try {
        const res = await client.getSession({
          fetchOptions: { headers: { Authorization: `Bearer ${jwt}` } },
        });
        if (res.error) return { data: { user: null }, error: res.error };
        const user = mapUser(res.data?.user as Record<string, unknown> | undefined);
        return { data: { user }, error: null };
      } catch (error) {
        return { data: { user: null }, error };
      }
    },

    async signInWithPassword({ email, password }) {
      try {
        const res = await client.signIn.email({ email, password });
        if (res.error) return { data: { session: null }, error: res.error };
        const data = res.data as { token?: string; session?: { token?: string; expiresAt?: string } } | null;
        const token = data?.token ?? data?.session?.token;
        return { data: { session: mapSession(token, token, data?.session?.expiresAt) }, error: null };
      } catch (error) {
        return { data: { session: null }, error };
      }
    },

    async refreshSession({ refresh_token }) {
      try {
        const res = await client.getSession({
          fetchOptions: { headers: { Authorization: `Bearer ${refresh_token}` } },
        });
        if (res.error) return { data: { session: null }, error: res.error };
        const s = res.data?.session as { token?: string; expiresAt?: string } | undefined;
        return { data: { session: mapSession(s?.token ?? refresh_token, refresh_token, s?.expiresAt) }, error: null };
      } catch (error) {
        return { data: { session: null }, error };
      }
    },

    admin: {
      async signOut(jwt: string) {
        try {
          const res = await client.signOut({
            fetchOptions: { headers: { Authorization: `Bearer ${jwt}` } },
          });
          return { error: res.error ?? null };
        } catch (error) {
          return { error };
        }
      },
    },
  };
}
