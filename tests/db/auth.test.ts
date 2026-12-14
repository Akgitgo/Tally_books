/**
 * Authentication against the REAL local Auth service (GoTrue) - no fake auth (project hard rule 14) - and the
 * full chain real Auth -> VerifiedUser -> real PostgreSQL (D-034, SD-01, SD-10).
 *
 * The test harness (NOT the application) creates accounts through GoTrue's admin API with a service-role JWT it
 * mints from the local-only secret; the application code under test never has or needs that key (D-011).
 */
import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthClient } from "../../src/lib/auth/auth-client.server";
import { cookieNames, type SessionCookieOptions } from "../../src/lib/auth/cookies";
import {
  refreshTokens,
  resolveVerifiedUser,
  signInWithPassword,
  signOut,
  verifyAccessToken,
  type CookieJar,
  type SessionDeps,
} from "../../src/lib/auth/session.server";
import { isVerifiedUser } from "../../src/lib/auth/verified-user.server";
import { disconnectPrismaForTests } from "../../src/lib/db/client.server";
import { provisionUser, withUser } from "../../src/lib/db/context.server";
import { resetServerEnvForTests } from "../../src/lib/env.server";
import { AUTH_URL, loadLocalEnv, localUrl } from "../../scripts/db/lib.mjs";
import { withClient } from "./support/db";

const PASSWORD = "Correct-horse-battery-1";
const names = cookieNames(false);

/** Service-role JWT for the HARNESS only (HS256 with the local GoTrue secret). */
function serviceRoleJwt(): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ role: "service_role", iss: "supabase-local-test", iat: now, exp: now + 300 });
  const secret = loadLocalEnv().GOTRUE_JWT_SECRET;
  if (!secret) throw new Error("GOTRUE_JWT_SECRET missing from infra/local/.env");
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

async function adminCall(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${AUTH_URL}${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${serviceRoleJwt()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createAccount(email: string, confirmed = true): Promise<string> {
  const res = await adminCall("POST", "/admin/users", { email, password: PASSWORD, email_confirm: confirmed });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
  return ((await res.json()) as { id: string }).id;
}

function fakeJar() {
  const values = new Map<string, string>();
  const sets: { name: string; value: string; options: SessionCookieOptions }[] = [];
  const jar: CookieJar = {
    get: (n) => values.get(n),
    set: (n, v, o) => {
      if (o.maxAge === 0 && v === "")
        values.delete(n); // like a browser: empty value + Max-Age=0 expires it
      else values.set(n, v);
      sets.push({ name: n, value: v, options: o });
    },
  };
  return { jar, values, sets };
}

let deps: (jar: CookieJar, log?: (e: string) => void) => SessionDeps;
const createdAuthUsers: string[] = [];
const createdAppUsers: string[] = [];

beforeAll(() => {
  vi.stubEnv("DATABASE_URL", localUrl("app_runtime"));
  vi.stubEnv("AUTH_API_URL", AUTH_URL);
  resetServerEnvForTests();
  const auth = createAuthClient();
  deps = (jar, log) => ({ auth, jar, isProduction: false, log });
});
afterAll(async () => {
  for (const id of createdAuthUsers) await adminCall("DELETE", `/admin/users/${id}`).catch(() => undefined);
  await withClient("admin", async (c) => {
    if (createdAppUsers.length) await c.query("DELETE FROM app.users WHERE id = ANY($1::uuid[])", [createdAppUsers]);
  });
  await disconnectPrismaForTests();
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

async function newUser(prefix = "u") {
  const email = `${prefix}-${randomUUID().slice(0, 8)}@example.test`;
  const id = await createAccount(email);
  createdAuthUsers.push(id);
  return { id, email };
}

describe("real sign-in and identity verification (SD-01: getUser)", () => {
  it("valid credentials set httpOnly session cookies, and the access token verifies to the SAME user id", async () => {
    const u = await newUser();
    const { jar, sets, values } = fakeJar();
    expect(await signInWithPassword(deps(jar), u.email.toUpperCase(), PASSWORD)).toBe(true); // e-mail is case-insensitive
    expect(sets.map((s) => s.name)).toEqual([names.access, names.refresh]);
    for (const s of sets) expect(s.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    expect(sets[0]!.options.maxAge).toBeGreaterThan(3000);

    const verified = await resolveVerifiedUser(deps(jar));
    expect(verified).toMatchObject({ id: u.id, email: u.email, emailConfirmed: true, aal: "aal1" }); // password only: assurance level 1
    expect(isVerifiedUser(verified)).toBe(true);
    expect(values.get(names.access)).toBeTruthy();
  });

  it("a wrong password and an unknown account are indistinguishable, and set nothing", async () => {
    const u = await newUser();
    const a = fakeJar();
    const b = fakeJar();
    expect(await signInWithPassword(deps(a.jar), u.email, "Wrong-password-123456")).toBe(false);
    expect(await signInWithPassword(deps(b.jar), `nobody-${randomUUID()}@example.test`, PASSWORD)).toBe(false);
    expect(a.sets).toEqual([]);
    expect(b.sets).toEqual([]);
  });

  it("a tampered, truncated or garbage access token is rejected by the Auth server", async () => {
    const u = await newUser();
    const { jar, values } = fakeJar();
    await signInWithPassword(deps(jar), u.email, PASSWORD);
    const good = values.get(names.access)!;
    const flipped = good.slice(0, -2) + (good.endsWith("AA") ? "BB" : "AA");
    const [h, p] = good.split(".") as [string, string, string];
    const forged = Buffer.from(
      JSON.stringify({ sub: randomUUID(), role: "authenticated", aud: "authenticated", exp: 9999999999 }),
    ).toString("base64url");
    for (const bad of [
      flipped,
      good.slice(0, -10),
      "garbage",
      "a.b.c",
      `${h}.${forged}.${good.split(".")[2]}`,
      `${h}.${p}.`,
    ]) {
      expect(await verifyAccessToken(deps(jar).auth, bad), bad.slice(0, 20)).toBeNull();
    }
  });

  it("an unconfirmed e-mail is reported as such (provisioning will refuse it)", async () => {
    const email = `unconfirmed-${randomUUID().slice(0, 8)}@example.test`;
    const id = await createAccount(email, false);
    createdAuthUsers.push(id);
    const { jar } = fakeJar();
    // GoTrue refuses password sign-in for an unconfirmed e-mail: also a fail-closed outcome.
    expect(await signInWithPassword(deps(jar), email, PASSWORD)).toBe(false);
  });
});

describe("revocation is seen at once (why SD-01 chose getUser over local claim checks)", () => {
  it("after signOut the OLD access token no longer verifies, and the cookies are gone", async () => {
    const u = await newUser();
    const { jar, values } = fakeJar();
    await signInWithPassword(deps(jar), u.email, PASSWORD);
    const oldAccess = values.get(names.access)!;
    expect((await verifyAccessToken(deps(jar).auth, oldAccess))?.id).toBe(u.id);

    await signOut(deps(jar));
    expect(values.size).toBe(0);
    // The JWT itself has not expired (about an hour left) - only the Auth server knows it was revoked.
    expect(await verifyAccessToken(deps(jar).auth, oldAccess)).toBeNull();
  });

  it("deleting the account invalidates its tokens immediately", async () => {
    const u = await newUser();
    const { jar, values } = fakeJar();
    await signInWithPassword(deps(jar), u.email, PASSWORD);
    const token = values.get(names.access)!;
    expect(await verifyAccessToken(deps(jar).auth, token)).not.toBeNull();
    expect((await adminCall("DELETE", `/admin/users/${u.id}`)).status).toBeLessThan(300);
    expect(await verifyAccessToken(deps(jar).auth, token)).toBeNull();
  });

  it("signOut with no session, or twice, is harmless", async () => {
    const { jar } = fakeJar();
    await expect(signOut(deps(jar))).resolves.toBeUndefined();
    await expect(signOut(deps(jar))).resolves.toBeUndefined();
  });
});

describe("refresh-token rotation", () => {
  it("a refresh token yields working new tokens; garbage and revoked refresh tokens yield none", async () => {
    const u = await newUser();
    const { jar, values } = fakeJar();
    await signInWithPassword(deps(jar), u.email, PASSWORD);
    const rt = values.get(names.refresh)!;

    const fresh = await refreshTokens(deps(jar).auth, rt);
    expect(fresh).not.toBeNull();
    expect(fresh!.refreshToken).not.toBe(rt); // rotated
    expect((await verifyAccessToken(deps(jar).auth, fresh!.accessToken))?.id).toBe(u.id);

    expect(await refreshTokens(deps(jar).auth, "garbage-refresh-token")).toBeNull();

    await signOut({ ...deps(jar), jar: { ...jar, get: (n) => (n === names.access ? fresh!.accessToken : undefined) } });
    expect(await refreshTokens(deps(jar).auth, fresh!.refreshToken)).toBeNull(); // session revoked
  });
});

describe("account-creation abuse is closed (SD-10, SD-11)", () => {
  it("public sign-up is disabled", async () => {
    const res = await fetch(`${AUTH_URL}/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: `open-${randomUUID().slice(0, 8)}@example.test`, password: PASSWORD }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await res.text()).toMatch(/signup_disabled|Signups not allowed/i);
  });

  it("anonymous sign-in is disabled", async () => {
    const res = await fetch(`${AUTH_URL}/signup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("the application's Auth client holds no service-role key: an admin call with it is refused", async () => {
    const auth = createAuthClient() as unknown as { admin: { listUsers(): Promise<{ error: unknown }> } };
    const { error } = await auth.admin.listUsers();
    expect(error).toBeTruthy();
  });
});

describe("fail closed when the Auth server is unreachable", () => {
  it("verification returns null and logs only an event name", async () => {
    vi.stubEnv("AUTH_API_URL", "http://127.0.0.1:1"); // nothing listens here
    resetServerEnvForTests();
    const dead = createAuthClient();
    const log = vi.fn();
    expect(await verifyAccessToken(dead, "any-token-value", log)).toBeNull();
    expect(log.mock.calls.map((c) => c[0])).toEqual(["auth.verify.unavailable"]);
    expect(await refreshTokens(dead, "any-refresh-token")).toBeNull();
    vi.stubEnv("AUTH_API_URL", AUTH_URL);
    resetServerEnvForTests();
  });
});

describe("full chain: real Auth -> VerifiedUser -> real PostgreSQL", () => {
  it("sign in, provision the app user from the verified identity, and read only your own row", async () => {
    const u = await newUser("chain");
    createdAppUsers.push(u.id);
    const { jar } = fakeJar();
    expect(await signInWithPassword(deps(jar), u.email, PASSWORD)).toBe(true);

    const verified = await resolveVerifiedUser(deps(jar));
    expect(verified).not.toBeNull();
    await provisionUser(verified!);
    const rows = await withUser(
      verified!,
      (tx) => tx.$queryRaw<{ id: string; email: string }[]>`SELECT id::text, email FROM app.users`,
    );
    expect(rows).toEqual([{ id: u.id, email: u.email }]);

    // a second real user cannot see the first one's row
    const other = await newUser("chain2");
    createdAppUsers.push(other.id);
    const otherJar = fakeJar();
    await signInWithPassword(deps(otherJar.jar), other.email, PASSWORD);
    const otherVerified = (await resolveVerifiedUser(deps(otherJar.jar)))!;
    await provisionUser(otherVerified);
    const seen = await withUser(otherVerified, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM app.users`);
    expect(seen).toEqual([{ id: other.id }]);
  });
});
