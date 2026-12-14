/**
 * SD-02 stronger mechanism (D-047) and MFA in the database (D-048). Real PostgreSQL, rolled back.
 * The database itself verifies the user's own HS256 Auth token (signature, expiry, audience, role) and derives the
 * user id and the assurance level from the VERIFIED claims. These tests forge every kind of bad token and prove each
 * yields NO identity (fail closed), that the key material is out of reach of the application role, and that MFA is
 * enforced by the database for roles that need it.
 */
import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { mintToken, scenario, uuid, withClient, type Scenario } from "./support/db";

/** Act as app_runtime with EXACTLY this token and this (forged) app.user_id. */
async function actWith(s: Scenario, token: string, forgedUserId = ""): Promise<string | null> {
  await s.c.query("RESET ROLE");
  await s.c.query("SET LOCAL session_replication_role = origin");
  await s.c.query(
    "SELECT set_config('app.user_id', $1, true), set_config('app.jwt', $2, true), set_config('app.company_id', '', true)",
    [forgedUserId, token],
  );
  await s.c.query("SET LOCAL ROLE app_runtime");
  return (await s.q<{ u: string | null }>("SELECT app.current_user_id()::text AS u"))[0]!.u;
}

const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
const sign = (head: string, body: string, secret: string) =>
  createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
const NOW = () => Math.floor(Date.now() / 1000);
const GOOD = { aud: "authenticated", role: "authenticated", aal: "aal2" };

describe("the database verifies the user's own token itself (AC-9)", () => {
  it("a genuine token yields exactly its subject; a forged app.user_id is ignored", async () => {
    await scenario(async (s) => {
      const [a, b] = [await s.user("a"), await s.user("b")];
      expect(await actWith(s, mintToken({ sub: a.id }))).toBe(a.id);
      expect(await actWith(s, mintToken({ sub: a.id }), b.id)).toBe(a.id); // forged user id: ignored
      expect(await actWith(s, "", b.id)).toBeNull(); // no token: no identity, whatever app.user_id says
      expect(await actWith(s, "not-a-token", b.id)).toBeNull();
    });
  });

  it.each<[string, (sub: string) => string]>([
    [
      "signed with another secret",
      (sub) => mintToken({ sub, secret: "another-secret-another-secret-another-secret-1234" }),
    ],
    // Tamper the FIRST character of the signature: it carries 6 real bits, so the decoded bytes always change. (The LAST
    // character of a 43-character base64url HMAC carries only 4 real bits, so swapping it for a neighbour decodes to the
    // same bytes: a flaky test, found when it failed once in about sixteen runs.)
    [
      "a tampered signature",
      (sub) => {
        const [h, p, s] = mintToken({ sub }).split(".") as [string, string, string];
        return `${h}.${p}.${s[0] === "A" ? "B" : "A"}${s.slice(1)}`;
      },
    ],
    [
      "a signature with only its last character changed to a different one that changes the bytes (bit 3 flipped)",
      (sub) => {
        const [h, p, s] = mintToken({ sub }).split(".") as [string, string, string];
        const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        const flipped = alphabet[alphabet.indexOf(s.at(-1)!) ^ 0b001000]!; // flips a real (non-padding) bit of the last character
        return `${h}.${p}.${s.slice(0, -1)}${flipped}`;
      },
    ],
    ["algorithm HS512 (even with a valid-looking structure)", (sub) => mintToken({ sub, alg: "HS512" })],
    ["algorithm none", (sub) => `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...GOOD, sub, exp: NOW() + 600 })}.x`],
    [
      "algorithm none with an empty signature",
      (sub) => `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...GOOD, sub, exp: NOW() + 600 })}.`,
    ],
    ["lower-case algorithm name", (sub) => mintToken({ sub, alg: "hs256" })],
    ["an expired token", (sub) => mintToken({ sub, expiresInSeconds: -10 })],
    ["audience anon", (sub) => mintToken({ sub, claims: { aud: "anon" } })],
    ["audience as an array", (sub) => mintToken({ sub, claims: { aud: ["authenticated"] } })],
    ["role service_role", (sub) => mintToken({ sub, claims: { role: "service_role" } })],
    ["role anon", (sub) => mintToken({ sub, claims: { role: "anon" } })],
    ["an anonymous sign-in", (sub) => mintToken({ sub, claims: { is_anonymous: true } })],
    ["a subject that is not a UUID", () => mintToken({ sub: "1234567890" })],
    ["an upper-case UUID subject", (sub) => mintToken({ sub: sub.toUpperCase() })],
    ["no subject", () => mintToken({ sub: "", claims: { sub: undefined } })],
    ["no exp claim", (sub) => mintToken({ sub, claims: { exp: undefined } })],
    ["a non-numeric exp", (sub) => mintToken({ sub, claims: { exp: "tomorrow" } })],
    ["four segments", (sub) => `${mintToken({ sub })}.extra`],
    ["two segments", (sub) => mintToken({ sub }).split(".").slice(0, 2).join(".")],
    [
      "a payload that is not JSON",
      () =>
        `${b64({ alg: "HS256" })}.${b64("not json")}.${sign(b64({ alg: "HS256" }), b64("not json"), "x".repeat(40))}`,
    ],
    ["a payload that is a JSON array", () => `${b64({ alg: "HS256" })}.${b64([1, 2])}.sig`],
    ["a token longer than 4096 characters", (sub) => mintToken({ sub, claims: { pad: "x".repeat(5000) } })],
    ["a header that is not an object", () => `${b64("[]")}.${b64({})}.sig`],
  ])("%s -> NO identity", async (_label, make) => {
    await scenario(async (s) => {
      const a = await s.user("a");
      expect(await actWith(s, make(a.id), a.id)).toBeNull(); // even with the matching forged app.user_id
    });
  });

  it("a payload swapped under someone else's valid signature does not verify (cannot become another user)", async () => {
    await scenario(async (s) => {
      const [a, b] = [await s.user("a"), await s.user("b")];
      const [ha, , sa] = mintToken({ sub: a.id }).split(".");
      const [, pb] = mintToken({ sub: b.id }).split(".");
      expect(await actWith(s, `${ha}.${pb}.${sa}`)).toBeNull();
    });
  });

  it("a token that expires while held stops working (database clock)", async () => {
    await scenario(async (s) => {
      const a = await s.user("a");
      const token = mintToken({ sub: a.id, expiresInSeconds: 4 });
      expect(await actWith(s, token)).toBe(a.id);
      await new Promise((r) => setTimeout(r, 4800));
      expect(await actWith(s, token)).toBeNull();
    });
  });

  it("a token for user A cannot be used to act in user B's company, even with B's company id forged", async () => {
    await scenario(async (s) => {
      const [a, b] = [await s.user("a"), await s.user("b")];
      const co = await s.company();
      await s.member(co, b.id, "Owner");
      await actWith(s, mintToken({ sub: a.id }), b.id);
      await s.c.query("SELECT set_config('app.company_id', $1, true)", [co]);
      expect((await s.q("SELECT 1 FROM app.companies")).length).toBe(0);
      expect(await s.kg("SELECT app.update_company_profile('Hijack', NULL)")).toBe("kg_forbidden");
    });
  });
});

describe("key material and the operations entry point (AC-9)", () => {
  it("the application role cannot read the key pads, the settings, the internal functions, or change the mode", async () => {
    await scenario(async (s) => {
      const a = await s.user("a");
      await s.as(a.id);
      for (const sql of [
        "SELECT * FROM app.auth_settings",
        "SELECT jwt_ipad FROM app.auth_settings",
        "UPDATE app.auth_settings SET identity_mode = 'trusted_context'",
        "SELECT app.verified_claims()",
        "SELECT app.mfa_satisfied()",
        "SELECT app.configure_identity('trusted_context', NULL)",
        "SELECT app.configure_identity('verified_hs256', decode(repeat('ab', 40), 'hex'))",
        "DELETE FROM app.auth_settings",
        "INSERT INTO app.auth_settings (id) VALUES (2)",
      ]) {
        expect(await s.kg(sql), sql).toBe("42501");
      }
    });
  });

  it("only app_owner (operations) may configure: a short key is refused, a rotated key replaces the old one at once", async () => {
    await scenario(async (s) => {
      const a = await s.user("a");
      const oldToken = mintToken({ sub: a.id });
      expect(await actWith(s, oldToken)).toBe(a.id);
      await s.admin();
      await s.c.query("SET LOCAL ROLE app_owner");
      expect(await s.kg("SELECT app.configure_identity('verified_hs256', decode(repeat('ab', 16), 'hex'))")).toBe(
        "kg_invalid_argument",
      ); // < 32 bytes
      expect(await s.kg("SELECT app.configure_identity('bogus', NULL)")).toBe("kg_invalid_argument");
      const rotated = "rotated-secret-rotated-secret-rotated-secret-0123456789";
      expect(await s.kg("SELECT app.configure_identity('verified_hs256', convert_to($1, 'UTF8'))", [rotated])).toBe(
        "OK",
      );
      expect(await actWith(s, oldToken)).toBeNull(); // the old key no longer verifies anything
      expect(await actWith(s, mintToken({ sub: a.id, secret: rotated }))).toBe(a.id);
    });
  });

  it("a key longer than the HMAC block (64 bytes) works (hashed first, per the HMAC specification)", async () => {
    await scenario(async (s) => {
      const a = await s.user("a");
      const long = "L".repeat(100);
      await s.admin();
      await s.c.query("SELECT app.configure_identity('verified_hs256', convert_to($1, 'UTF8'))", [long]);
      expect(await actWith(s, mintToken({ sub: a.id, secret: long }))).toBe(a.id);
      expect(await actWith(s, mintToken({ sub: a.id }))).toBeNull(); // the local secret is no longer the key
    });
  });

  it("the key pads never appear in the audit log, and a mode change IS audited", async () => {
    await scenario(async (s) => {
      await s.admin({ triggers: true });
      await s.c.query("SELECT app.configure_identity('verified_hs256', convert_to($1, 'UTF8'))", [
        "audit-me-".repeat(6),
      ]);
      const rows = await s.q<{ before: unknown; after: unknown; action: string }>(
        "SELECT before, after, action FROM app.audit_log WHERE entity_type = 'auth_settings' ORDER BY id DESC LIMIT 1",
      );
      expect(rows[0]!.action).toBe("update");
      const text = JSON.stringify(rows[0]);
      expect(text).toContain("identity_mode");
      expect(text).not.toMatch(/jwt_ipad|jwt_opad/);
    });
  });

  it("the application role's log setting keeps bound parameters (the token) out of the database log", async () => {
    await withClient("admin", async (c) => {
      const { rows } = await c.query<{ cfg: string[] }>(
        "SELECT setconfig AS cfg FROM pg_db_role_setting WHERE setrole = 'app_runtime'::regrole AND setdatabase = 0",
      );
      expect(rows[0]!.cfg).toContain("log_parameter_max_length=0");
    });
  });
});

describe("MFA enforced by the database (D-048)", () => {
  async function setup(s: Scenario) {
    const [owner, acct] = [await s.user("owner"), await s.user("acct")];
    const co = await s.company();
    await s.member(co, owner.id, "Owner");
    await s.member(co, acct.id, "Accountant");
    return { owner, acct, co };
  }
  const can = async (s: Scenario, user: string, co: string, aal: "aal1" | "aal2", perm: string) => {
    s.aal = aal;
    await s.as(user, co);
    return (await s.q<{ p: boolean }>("SELECT app.has_permission($1) AS p", [perm]))[0]!.p;
  };

  it("an Owner with a password-only session (aal1) has NO permission at all; with two-step verification (aal2) all of them", async () => {
    await scenario(async (s) => {
      const { owner, co } = await setup(s);
      for (const perm of ["company.view", "members.manage", "fy.unlock", "audit.view"]) {
        expect(await can(s, owner.id, co, "aal1", perm), `aal1 ${perm}`).toBe(false);
        expect(await can(s, owner.id, co, "aal2", perm), `aal2 ${perm}`).toBe(true);
      }
    });
  });

  it("every write function is refused to an Owner at aal1 (kg_forbidden), and allowed at aal2", async () => {
    await scenario(async (s) => {
      const { owner, co } = await setup(s);
      s.aal = "aal1";
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.update_company_profile('x', NULL)")).toBe("kg_forbidden");
      expect(await s.kg("SELECT app.create_financial_year('2026-27','2026-04-01','2027-03-31')")).toBe("kg_forbidden");
      expect((await s.q("SELECT 1 FROM app.audit_log")).length).toBe(0);
      s.aal = "aal2";
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.update_company_profile('x', NULL)")).toBe("OK");
    });
  });

  it("a role that needs no administrative permission (Accountant) is unaffected by the assurance level", async () => {
    await scenario(async (s) => {
      const { acct, co } = await setup(s);
      expect(await can(s, acct.id, co, "aal1", "company.view")).toBe(true);
      expect(await can(s, acct.id, co, "aal2", "company.view")).toBe(true);
    });
  });

  it("requires_mfa is derived by the database: Owner and Admin yes; Viewer no; a custom role with members.manage, roles.manage or fy.unlock yes", async () => {
    await scenario(async (s) => {
      const co = await s.company();
      await s.admin({ triggers: true });
      const mk = async (name: string, perms: string[]) => {
        const id = uuid();
        await s.c.query(
          "INSERT INTO app.roles (id, company_id, name, permissions, requires_mfa) VALUES ($1,$2,$3,$4,false)",
          [id, co, name, perms],
        );
        return (await s.q<{ requires_mfa: boolean }>("SELECT requires_mfa FROM app.roles WHERE id = $1", [id]))[0]!
          .requires_mfa;
      };
      expect(await mk("viewish", ["company.view", "fy.view"])).toBe(false);
      expect(await mk("manager", ["company.view", "members.manage"])).toBe(true);
      expect(await mk("rolemaker", ["roles.manage"])).toBe(true);
      expect(await mk("unlocker", ["fy.unlock"])).toBe(true);
      expect(await mk("inviter", ["members.invite", "company.update", "fy.manage"])).toBe(false); // not in the provisional administrative set
      const sys = await s.q<{ name: string; requires_mfa: boolean }>(
        "SELECT name, requires_mfa FROM app.roles WHERE company_id IS NULL ORDER BY name",
      );
      expect(Object.fromEntries(sys.map((r) => [r.name, r.requires_mfa]))).toMatchObject({
        Owner: true,
        Admin: true,
        Accountant: false,
        "Data Entry": false,
        Viewer: false,
        Auditor: false,
      });
    });
  });

  it("the application role cannot set requires_mfa on a role (no column grant), and editing permissions recomputes it", async () => {
    await scenario(async (s) => {
      const [owner] = [await s.user("owner")];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      const role = await s.customRole(co, "Plain", ["company.view"]);
      await s.as(owner.id, co);
      expect(await s.kg("UPDATE app.roles SET requires_mfa = false WHERE id = $1", [role])).toBe("42501");
      expect(
        await s.kg("SELECT app.update_custom_role($1, 'Plain', $2)", [role, ["company.view", "members.manage"]]),
      ).toBe("OK");
      await s.admin();
      expect(
        (await s.q<{ requires_mfa: boolean }>("SELECT requires_mfa FROM app.roles WHERE id = $1", [role]))[0]!
          .requires_mfa,
      ).toBe(true);
    });
  });

  it("TRUSTED-CONTEXT mode cannot see the assurance level, so the database does not enforce MFA there (the application does): documented limitation", async () => {
    await scenario(
      async (s) => {
        const { owner, co } = await setup(s);
        expect(await can(s, owner.id, co, "aal1", "members.manage")).toBe(true);
      },
      { identity: "trusted_context" },
    );
  });
});
