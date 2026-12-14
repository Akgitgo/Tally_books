/**
 * Two-step verification (TOTP) against the REAL local Auth service, and the full chain real Auth -> real token ->
 * real PostgreSQL verifying that token itself (D-047, D-048). No fake auth, no mocked database.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMfaClient, MfaError } from "../../src/lib/auth/mfa.server";
import { AUTH_URL, demoPassword } from "../../scripts/db/lib.mjs";
import { ensureAuthUser } from "../../scripts/db/seed.mjs";
import { totp } from "../support/totp";
import { inRolledBackTx, uuid } from "./support/db";

const mfa = createMfaClient({ baseUrl: AUTH_URL });

async function newAuthUser(label: string): Promise<{ id: string; email: string }> {
  const email = `${label}-${randomUUID().slice(0, 8)}@mfa.example.test`;
  const id = await ensureAuthUser({ key: label, email, fullName: `MFA ${label}` }, demoPassword());
  return { id, email };
}
async function passwordToken(email: string): Promise<string> {
  const res = await fetch(`${AUTH_URL}/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: demoPassword() }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { access_token: string }).access_token;
}
const claims = (jwt: string) =>
  JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as Record<string, unknown>;

describe("TOTP enrolment and verification with the real Auth service (AC-9)", () => {
  it("password sign-in is aal1; enrol + a correct code upgrades the session to aal2 and the factor becomes verified", async () => {
    const u = await newAuthUser("enrol");
    const t1 = await passwordToken(u.email);
    expect(claims(t1).aal).toBe("aal1");
    expect(await mfa.listFactors(t1)).toEqual([]);
    const e = await mfa.enroll(t1);
    expect(e.secret).toMatch(/^[A-Z2-7]{16,}/);
    expect(e.uri).toMatch(/^otpauth:\/\/totp\//);
    expect((await mfa.listFactors(t1)).map((f) => f.status)).toEqual(["unverified"]);
    const session = await mfa.verify(t1, e.factorId, totp(e.secret));
    expect(claims(session.accessToken).aal).toBe("aal2");
    expect(claims(session.accessToken).sub).toBe(u.id);
    expect((await mfa.listFactors(session.accessToken)).map((f) => f.status)).toEqual(["verified"]);
  }, 60_000);

  it("a wrong code, a malformed code, and another user's factor are all the same generic failure", async () => {
    const [a, b] = [await newAuthUser("a"), await newAuthUser("b")];
    const ta = await passwordToken(a.email);
    const e = await mfa.enroll(ta);
    const tb = await passwordToken(b.email);
    const wrong = totp(e.secret, Date.now() + 5 * 60_000); // a code from five minutes in the future
    await expect(mfa.verify(ta, e.factorId, wrong)).rejects.toBeInstanceOf(MfaError);
    for (const bad of ["", "12345", "1234567", "abcdef", "12 3456", "１２３４５６"]) {
      await expect(mfa.verify(ta, e.factorId, bad)).rejects.toBeInstanceOf(MfaError);
    }
    await expect(mfa.verify(tb, e.factorId, totp(e.secret))).rejects.toBeInstanceOf(MfaError); // B cannot verify A's factor
    await expect(mfa.verify(ta, "not-a-uuid", totp(e.secret))).rejects.toBeInstanceOf(MfaError);
    expect((await mfa.listFactors(ta)).map((f) => f.status)).toEqual(["unverified"]); // nothing was verified by any of that
  }, 60_000);

  it("re-enrolling removes abandoned, unverified factors so they cannot pile up", async () => {
    const u = await newAuthUser("again");
    const t = await passwordToken(u.email);
    await mfa.enroll(t);
    await mfa.enroll(t);
    const e3 = await mfa.enroll(t);
    const factors = await mfa.listFactors(t);
    expect(factors).toHaveLength(1);
    expect(factors[0]!.id).toBe(e3.factorId);
  }, 60_000);

  it("a later sign-in challenges the existing factor and gets aal2 again; KNOWN LIMIT (observed): the Auth service accepts the same code twice in one 30-second window", async () => {
    const u = await newAuthUser("later");
    const t1 = await passwordToken(u.email);
    const e = await mfa.enroll(t1);
    const code = totp(e.secret);
    await mfa.verify(t1, e.factorId, code);
    const t2 = await passwordToken(u.email); // a new password sign-in: aal1 again
    expect(claims(t2).aal).toBe("aal1");
    const verified = (await mfa.listFactors(t2)).find((f) => f.status === "verified")!;
    const s2 = await mfa.verify(t2, verified.id, code); // the SAME code, same window: RFC 6238 advises single use; GoTrue does not enforce it
    expect(claims(s2.accessToken).aal).toBe("aal2");
  }, 60_000);
});

describe("the database enforces MFA from the REAL token it verifies itself (AC-9)", () => {
  it("an Owner holds no permission with the password-only token and every permission with the two-step token", async () => {
    const u = await newAuthUser("owner");
    const t1 = await passwordToken(u.email);
    const e = await mfa.enroll(t1);
    const t2 = (await mfa.verify(t1, e.factorId, totp(e.secret))).accessToken;
    await inRolledBackTx("admin", {}, async (c) => {
      const co = uuid();
      await c.query("SET LOCAL session_replication_role = replica");
      await c.query("INSERT INTO app.users (id, email) VALUES ($1,$2)", [u.id, u.email]);
      await c.query("INSERT INTO app.companies (id, name) VALUES ($1,'MFA Co')", [co]);
      await c.query(
        "INSERT INTO app.memberships (company_id, user_id, role_id, status) SELECT $1,$2,id,'active' FROM app.roles WHERE company_id IS NULL AND name='Owner'",
        [co, u.id],
      );
      await c.query("SET LOCAL session_replication_role = origin");
      const has = async (token: string) => {
        await c.query("RESET ROLE");
        await c.query(
          "SELECT set_config('app.user_id', '', true), set_config('app.company_id', $1, true), set_config('app.jwt', $2, true)",
          [co, token],
        );
        await c.query("SET LOCAL ROLE app_runtime");
        return (await c.query("SELECT app.current_user_id()::text AS u, app.has_permission('company.view') AS p"))
          .rows[0] as { u: string; p: boolean };
      };
      expect(await has(t1)).toEqual({ u: u.id, p: false }); // real identity, no MFA: nothing
      expect(await has(t2)).toEqual({ u: u.id, p: true }); // real identity, aal2: allowed
    });
  }, 60_000);
});

describe("the MFA client is strict about what it accepts and never leaks (AC-9)", () => {
  const client = (response: Response | Error) =>
    createMfaClient({
      baseUrl: "http://auth.invalid",
      fetchImpl: (async () => {
        if (response instanceof Error) throw response;
        return response;
      }) as unknown as typeof fetch,
    });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it.each([
    ["a network failure", new Error("connect ECONNREFUSED secret-host")],
    ["HTTP 500", json({ msg: "boom" }, 500)],
    ["HTTP 401", json({ msg: "bad jwt" }, 401)],
    ["an unexpected shape", json({ id: "nope" })],
    ["a seed that is not base32", json({ id: randomUUID(), totp: { secret: "not base32 !!", uri: "otpauth://x" } })],
  ])("%s -> one generic MfaError whose message holds no detail", async (_label, response) => {
    await expect(client(response).enroll("tok")).rejects.toThrow("Two-step verification failed.");
    // a response with an unexpected shape lists no factors (nothing to trust); transport and HTTP failures are errors
    if (!(response instanceof Response) || response.status >= 400) {
      await expect(client(response).listFactors("tok")).rejects.toBeInstanceOf(MfaError);
    }
  });

  it("a verify response without usable tokens is a failure", async () => {
    const c = createMfaClient({
      baseUrl: "http://auth.invalid",
      fetchImpl: (async (url: string) =>
        String(url).endsWith("/challenge")
          ? json({ id: randomUUID() })
          : json({ access_token: "x" })) as unknown as typeof fetch,
    });
    await expect(c.verify("tok", randomUUID(), "123456")).rejects.toBeInstanceOf(MfaError);
  });
});
