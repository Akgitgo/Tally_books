import "server-only";
import { z } from "zod";

/**
 * Two-step verification (TOTP) against the Auth service's MFA endpoints (D-048). Framework-free and stateless: every
 * call carries the user's own access token; the server never uses a service-role key (D-011). Responses are validated
 * with Zod; any failure (network, HTTP error, unexpected shape, wrong code) is one generic `MfaError` that says nothing
 * about which, so it can never become an oracle. Secrets (the TOTP seed, tokens, codes) are never logged.
 *
 * Flow: enrol (a QR/seed the user adds to an authenticator app) -> verify the first code (the factor becomes
 * `verified` and the session is upgraded to `aal2`) -> later sign-ins: challenge + verify a fresh code. The upgraded
 * tokens come back from `verify`; the caller writes them to the session cookies.
 */
export class MfaError extends Error {
  constructor() {
    super("Two-step verification failed.");
    this.name = "MfaError";
  }
}

export interface MfaConfig {
  /** AUTH_API_URL: `http://127.0.0.1:54321` locally, `https://<ref>.supabase.co/auth/v1` hosted. */
  baseUrl: string;
  /** The publishable key (not a secret), required by hosted projects. */
  apikey?: string;
  fetchImpl?: typeof fetch;
}

export interface MfaFactor {
  id: string;
  status: "verified" | "unverified";
  type: string;
}
export interface MfaEnrollment {
  factorId: string;
  /** The Base32 seed to type into an authenticator app, shown ONCE to the signed-in user and never stored by us. */
  secret: string;
  /** `otpauth://totp/...` for apps that open it. Contains the seed: same handling as `secret`. */
  uri: string;
}
export interface MfaSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const factorSchema = z.object({
  id: z.string().uuid(),
  factor_type: z.string(),
  status: z.enum(["verified", "unverified"]),
});
const userSchema = z.object({ factors: z.array(factorSchema).nullish() });
const enrollSchema = z.object({
  id: z.string().uuid(),
  totp: z.object({ secret: z.string().regex(/^[A-Za-z2-7=]{16,128}$/), uri: z.string().max(2048) }),
});
const challengeSchema = z.object({ id: z.string().uuid() });
const sessionSchema = z.object({
  access_token: z.string().min(20).max(4096),
  refresh_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive(),
});

export const CODE_PATTERN = /^[0-9]{6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createMfaClient(config: MfaConfig) {
  const doFetch = config.fetchImpl ?? fetch;
  const base = config.baseUrl.replace(/\/$/, "");

  async function call(method: string, path: string, token: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(`${base}${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          ...(config.apikey ? { apikey: config.apikey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(8_000),
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new MfaError();
    }
    if (!response.ok) throw new MfaError();
    try {
      return await response.json();
    } catch {
      return {};
    }
  }
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw new MfaError();
    return result.data;
  };

  return {
    /** The user's factors (verified and not). */
    async listFactors(token: string): Promise<MfaFactor[]> {
      const user = parse(userSchema, await call("GET", "/user", token));
      return (user.factors ?? []).map((f) => ({ id: f.id, status: f.status, type: f.factor_type }));
    },

    /** Start enrolment of a TOTP factor. Abandoned (unverified) factors are removed first so they cannot pile up. */
    async enroll(token: string): Promise<MfaEnrollment> {
      for (const f of await this.listFactors(token)) {
        if (f.status === "unverified") await call("DELETE", `/factors/${f.id}`, token).catch(() => undefined);
      }
      const friendlyName = `Authenticator ${Math.random().toString(36).slice(2, 8)}`;
      const r = parse(
        enrollSchema,
        await call("POST", "/factors", token, {
          factor_type: "totp",
          friendly_name: friendlyName,
          issuer: "Khata Grid",
        }),
      );
      return { factorId: r.id, secret: r.totp.secret, uri: r.totp.uri };
    },

    /** Challenge the factor, check the 6-digit code, and return the UPGRADED (aal2) session tokens. */
    async verify(token: string, factorId: string, code: string): Promise<MfaSession> {
      if (!UUID.test(factorId) || !CODE_PATTERN.test(code)) throw new MfaError();
      const challenge = parse(challengeSchema, await call("POST", `/factors/${factorId}/challenge`, token, {}));
      const s = parse(
        sessionSchema,
        await call("POST", `/factors/${factorId}/verify`, token, { challenge_id: challenge.id, code }),
      );
      return { accessToken: s.access_token, refreshToken: s.refresh_token, expiresIn: s.expires_in };
    },
  };
}

export type MfaClient = ReturnType<typeof createMfaClient>;
