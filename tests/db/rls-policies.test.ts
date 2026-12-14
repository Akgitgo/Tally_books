/**
 * Tenant-isolation policy behaviour (AC-C5, D-024). Real PostgreSQL. Every scenario runs as app_runtime inside
 * a transaction that sets the same transaction-local context withUser()/withTenant() will set in Q5.
 *
 * Fixture: user A is an active member of company X; user B is only INVITED to X and an active member of Y;
 * user C has a SUSPENDED membership in S; company Z has no members.
 */
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localConnection } from "../../scripts/db/lib.mjs";
import {
  createFixture,
  inRolledBackTx,
  mintToken,
  scenario,
  setContext,
  tryStatement,
  uuid,
  type Fixture,
} from "./support/db";

let f: Fixture;
beforeAll(async () => {
  f = await createFixture();
});
afterAll(async () => {
  await f.cleanup();
});

const ids = async (c: pg.Client, sql: string): Promise<string[]> =>
  (await c.query(sql)).rows.map((r) => r.id as string);

describe("no context => nothing is visible", () => {
  it("every application table returns zero rows when no user/company is set", async () => {
    await inRolledBackTx("runtime", {}, async (c) => {
      for (const t of ["users", "companies", "roles", "memberships"]) {
        expect((await c.query(`SELECT count(*)::int AS n FROM app.${t}`)).rows[0].n, t).toBe(0);
      }
    });
  });

  it("an empty-string context behaves like no context", async () => {
    await inRolledBackTx("runtime", { userId: "", companyId: "" }, async (c) => {
      expect((await c.query("SELECT count(*)::int AS n FROM app.memberships")).rows[0].n).toBe(0);
      expect((await c.query("SELECT app.current_user_id() AS u, app.current_company_id() AS c")).rows[0]).toEqual({
        u: null,
        c: null,
      });
    });
  });

  it("a malformed context FAILS CLOSED with an error (22P02), never as 'matches everything'", async () => {
    // an identity that is not a UUID: in the strong mode the database verifies the token and a subject that is not a
    // UUID simply yields NO identity (nothing visible, no error); a malformed COMPANY id still fails with 22P02
    await inRolledBackTx("runtime", { userId: "not-a-uuid" }, async (c) => {
      expect((await c.query("SELECT count(*)::int AS n FROM app.memberships")).rows[0].n).toBe(0);
    });
    await inRolledBackTx("runtime", { userId: f.userA, companyId: "x' OR '1'='1" }, async (c) => {
      expect(await tryStatement(c, "SELECT * FROM app.roles")).toBe("22P02");
    });
  });

  it("a user context that matches no user sees nothing", async () => {
    await inRolledBackTx("runtime", { userId: uuid() }, async (c) => {
      for (const t of ["users", "companies", "roles", "memberships"]) {
        const n = (await c.query(`SELECT count(*)::int AS n FROM app.${t}`)).rows[0].n;
        // roles: system templates are visible to ANY user context (they are shared definitions, not tenant data)
        expect(n, t).toBe(t === "roles" ? n : 0);
      }
      const names = await c.query("SELECT company_id FROM app.roles");
      expect(names.rows.every((r) => r.company_id === null)).toBe(true);
    });
  });
});

describe("withUser() context: a user sees only their own memberships and companies", () => {
  it("user A: own user row, own membership, company X only", async () => {
    await inRolledBackTx("runtime", { userId: f.userA }, async (c) => {
      expect(await ids(c, "SELECT id FROM app.users")).toEqual([f.userA]);
      expect(await ids(c, "SELECT company_id AS id FROM app.memberships")).toEqual([f.companyX]);
      expect(await ids(c, "SELECT id FROM app.companies")).toEqual([f.companyX]);
    });
  });

  it("user B: sees both memberships (invited X, active Y) but ONLY the company where they are active", async () => {
    await inRolledBackTx("runtime", { userId: f.userB }, async (c) => {
      expect((await ids(c, "SELECT company_id AS id FROM app.memberships")).sort()).toEqual(
        [f.companyX, f.companyY].sort(),
      );
      expect(await ids(c, "SELECT id FROM app.companies")).toEqual([f.companyY]);
    });
  });

  it("user C: a suspended membership grants no company visibility", async () => {
    await inRolledBackTx("runtime", { userId: f.userC }, async (c) => {
      expect(await ids(c, "SELECT company_id AS id FROM app.memberships")).toEqual([f.companyS]);
      expect(await ids(c, "SELECT id FROM app.companies")).toEqual([]);
    });
  });

  it("user A cannot read user B's user row, memberships, or company Y even when asking for them by id", async () => {
    await inRolledBackTx("runtime", { userId: f.userA }, async (c) => {
      expect(await ids(c, `SELECT id FROM app.users WHERE id = '${f.userB}'`)).toEqual([]);
      expect(await ids(c, `SELECT id FROM app.memberships WHERE user_id = '${f.userB}'`)).toEqual([]);
      expect(await ids(c, `SELECT id FROM app.companies WHERE id = '${f.companyY}'`)).toEqual([]);
      expect(await ids(c, `SELECT id FROM app.companies WHERE id = '${f.companyZ}'`)).toEqual([]);
    });
  });

  it("a user does not gain access to a company by choosing its id as the company context (hint, not proof)", async () => {
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyY }, async (c) => {
      expect(await ids(c, "SELECT id FROM app.companies")).toEqual([f.companyX]); // not Y
      const roles = await c.query("SELECT id, company_id FROM app.roles");
      expect(roles.rows.some((r) => r.company_id === f.companyY)).toBe(false); // A is not a member of Y
      expect(await ids(c, `SELECT id FROM app.roles WHERE id = '${f.roleY}'`)).toEqual([]);
    });
  });
});

describe("withTenant() context: roles are scoped to the selected company and a verified membership", () => {
  it("member A with company X selected sees the system role and company X's roles", async () => {
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyX }, async (c) => {
      // (the shared database may also hold the demo seed's system roles: look only at this fixture's roles)
      const mine = (await ids(c, "SELECT id FROM app.roles")).filter((id) =>
        [f.systemRole, f.roleX, f.roleY].includes(id),
      );
      expect(mine.sort()).toEqual([f.systemRole, f.roleX].sort());
    });
  });

  it("an INVITED user (not active) selecting company X sees system roles only", async () => {
    await inRolledBackTx("runtime", { userId: f.userB, companyId: f.companyX }, async (c) => {
      const mine = (await ids(c, "SELECT id FROM app.roles")).filter((id) =>
        [f.systemRole, f.roleX, f.roleY].includes(id),
      );
      expect(mine).toEqual([f.systemRole]);
    });
  });

  it("app.is_member is true only for an active membership of the current user", async () => {
    const isMember = async (user: string, company: string) =>
      inRolledBackTx(
        "runtime",
        { userId: user },
        async (c) => (await c.query("SELECT app.is_member($1) AS m", [company])).rows[0].m as boolean,
      );
    expect(await isMember(f.userA, f.companyX)).toBe(true);
    expect(await isMember(f.userB, f.companyX)).toBe(false); // invited
    expect(await isMember(f.userB, f.companyY)).toBe(true);
    expect(await isMember(f.userC, f.companyS)).toBe(false); // suspended
    expect(await isMember(f.userA, f.companyY)).toBe(false);
    expect(await isMember(f.userA, f.companyZ)).toBe(false);
    expect(await isMember(f.userA, uuid())).toBe(false);
  });
});

describe("member list (D-023): an ACTIVE member sees the company's memberships and the users behind them, and nobody else's", () => {
  const memberUserIds = async (c: pg.Client) => (await ids(c, "SELECT id FROM app.users")).sort();
  const membershipRows = async (c: pg.Client) =>
    (await c.query("SELECT user_id::text AS u, company_id::text AS c, status FROM app.memberships ORDER BY status, u"))
      .rows as {
      u: string;
      c: string;
      status: string;
    }[];

  it("active member A in company X: both membership rows of X (active and invited) and both users, nothing else", async () => {
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyX }, async (c) => {
      const rows = await membershipRows(c);
      expect(rows.every((r) => r.c === f.companyX)).toBe(true);
      expect(rows.map((r) => `${r.u}:${r.status}`).sort()).toEqual([`${f.userA}:active`, `${f.userB}:invited`].sort());
      expect(await memberUserIds(c)).toEqual([f.userA, f.userB].sort());
    });
  });

  it("an INVITED user (not active) with company X selected sees only their own membership and only themselves", async () => {
    await inRolledBackTx("runtime", { userId: f.userB, companyId: f.companyX }, async (c) => {
      const rows = await membershipRows(c);
      expect(rows.map((r) => r.u)).not.toContain(f.userA);
      expect(rows.filter((r) => r.c === f.companyX).map((r) => r.u)).toEqual([f.userB]);
      expect(await memberUserIds(c)).toEqual([f.userB]);
    });
  });

  it("a SUSPENDED user sees only their own row, never the company's member list", async () => {
    await inRolledBackTx("runtime", { userId: f.userC, companyId: f.companyS }, async (c) => {
      expect((await membershipRows(c)).map((r) => r.u)).toEqual([f.userC]);
      expect(await memberUserIds(c)).toEqual([f.userC]);
    });
  });

  it("selecting a company you are NOT a member of reveals nothing about it (hint, not proof)", async () => {
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyY }, async (c) => {
      expect((await membershipRows(c)).map((r) => r.c)).toEqual([f.companyX]); // only A's own row
      expect(await memberUserIds(c)).toEqual([f.userA]);
    });
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyZ }, async (c) => {
      expect(await memberUserIds(c)).toEqual([f.userA]);
    });
  });

  it("a company context WITHOUT a user context shows nothing", async () => {
    await inRolledBackTx("runtime", { companyId: f.companyX }, async (c) => {
      expect(await membershipRows(c)).toEqual([]);
      expect(await memberUserIds(c)).toEqual([]);
    });
  });

  it("another company's members stay invisible even by explicit id, in either direction", async () => {
    await inRolledBackTx("runtime", { userId: f.userB, companyId: f.companyY }, async (c) => {
      expect(await ids(c, `SELECT id FROM app.users WHERE id = '${f.userA}'`)).toEqual([]);
      expect(await ids(c, `SELECT id FROM app.users WHERE id = '${f.userC}'`)).toEqual([]);
      expect((await membershipRows(c)).filter((r) => r.c === f.companyS)).toEqual([]);
    });
  });

  it("user rows expose no more than the member list needs, and no write is possible through the new policies", async () => {
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyX }, async (c) => {
      expect(await tryStatement(c, "UPDATE app.users SET full_name = 'x' WHERE id = $1", [f.userB])).toBe("OK"); // privilege yes, row invisible to UPDATE policy
      const changed = await c.query("SELECT full_name FROM app.users WHERE id = $1", [f.userB]);
      expect(changed.rows[0].full_name).toBe("User B"); // the UPDATE matched 0 rows: the new SELECT policy gives no write access
      expect(await tryStatement(c, "DELETE FROM app.users")).toBe("42501");
      expect(await tryStatement(c, "UPDATE app.memberships SET status = 'active'")).toBe("42501");
    });
  });
});

describe("app.is_member is a hardened SECURITY DEFINER function (SD-04)", () => {
  it("it is not fooled by a hostile search_path: shadowing tables and schemas changes nothing", async () => {
    await inRolledBackTx("runtime", { userId: f.userB }, async (c) => {
      const real = (await c.query("SELECT app.is_member($1) AS m", [f.companyY])).rows[0].m;
      expect(real).toBe(true);
      await c.query("CREATE TEMP TABLE memberships (company_id uuid, user_id uuid, status text)");
      await c.query("SET LOCAL search_path = pg_temp, public");
      const shadowed = (await c.query("SELECT app.is_member($1) AS m", [f.companyX])).rows[0].m;
      expect(shadowed).toBe(false); // B is only INVITED to X; an empty temp table cannot change that
      const stillTrue = (await c.query("SELECT app.is_member($1) AS m", [f.companyY])).rows[0].m;
      expect(stillTrue).toBe(true); // and the real membership is still found despite the shadow table
    });
  });

  it("it reveals one boolean: it cannot be used to read memberships directly", async () => {
    await inRolledBackTx("runtime", { userId: f.userA }, async (c) => {
      expect(await tryStatement(c, "SELECT * FROM app.is_member($1)", [f.companyX])).toBe("OK");
      const rows = await c.query("SELECT * FROM app.is_member($1)", [f.companyX]);
      expect(rows.fields.map((fld) => fld.name)).toEqual(["is_member"]);
      expect(rows.rows).toEqual([{ is_member: true }]);
    });
  });

  it("with no user context it is false for every company (never raises, never matches NULL)", async () => {
    await inRolledBackTx("runtime", {}, async (c) => {
      for (const company of [f.companyX, f.companyY, f.companyZ, uuid()]) {
        expect((await c.query("SELECT app.is_member($1) AS m", [company])).rows[0].m).toBe(false);
      }
      expect((await c.query("SELECT app.is_member(NULL) AS m")).rows[0].m).toBe(false);
    });
  });

  it("an application role other than app_runtime cannot call it (EXECUTE is not public)", async () => {
    await inRolledBackTx("admin", {}, async (c) => {
      await c.query("SET LOCAL ROLE anon");
      expect(await tryStatement(c, "SELECT app.is_member($1)", [f.companyX])).toBe("42501");
    });
  });
});

describe("writes are denied or confined (privileges + policies together)", () => {
  it("app_runtime cannot INSERT, UPDATE or DELETE companies, memberships or roles (SD-05: no self-escalation)", async () => {
    await inRolledBackTx("runtime", { userId: f.userA, companyId: f.companyX }, async (c) => {
      const newId = uuid();
      expect(await tryStatement(c, "INSERT INTO app.companies (id, name) VALUES ($1, 'Evil')", [newId])).toBe("42501");
      expect(
        await tryStatement(
          c,
          "INSERT INTO app.memberships (company_id, user_id, role_id, status) VALUES ($1,$2,$3,'active')",
          [f.companyY, f.userA, f.roleY],
        ),
      ).toBe("42501");
      expect(await tryStatement(c, "INSERT INTO app.roles (company_id, name) VALUES ($1, 'Admin')", [f.companyX])).toBe(
        "42501",
      );
      expect(await tryStatement(c, "UPDATE app.memberships SET status = 'active', role_id = $1", [f.systemRole])).toBe(
        "42501",
      );
      expect(await tryStatement(c, "UPDATE app.companies SET name = 'x'")).toBe("42501");
      expect(await tryStatement(c, "DELETE FROM app.memberships")).toBe("42501");
      expect(await tryStatement(c, "DELETE FROM app.companies")).toBe("42501");
    });
  });

  it("users: may create only their OWN row; another user's id violates the policy", async () => {
    await inRolledBackTx("runtime", { userId: f.userA }, async (c) => {
      const me = uuid();
      // A different id than the context user => RLS WITH CHECK failure (42501 "new row violates row-level security policy")
      expect(
        await tryStatement(c, "INSERT INTO app.users (id, email) VALUES ($1, $2)", [me, `x-${me}@example.test`]),
      ).toBe("42501");
    });
    const newUser = uuid();
    await inRolledBackTx("runtime", { userId: newUser }, async (c) => {
      expect(
        await tryStatement(c, "INSERT INTO app.users (id, email) VALUES ($1, $2)", [
          newUser,
          `new-${newUser}@example.test`,
        ]),
      ).toBe("OK");
      expect((await c.query("SELECT count(*)::int AS n FROM app.users")).rows[0].n).toBe(1);
    });
  });

  it("users: e-mail normalisation is enforced by the database (CHECK), not only by the application", async () => {
    const u = uuid();
    await inRolledBackTx("runtime", { userId: u }, async (c) => {
      expect(await tryStatement(c, "INSERT INTO app.users (id, email) VALUES ($1, 'Mixed@Example.test')", [u])).toBe(
        "23514",
      );
      expect(await tryStatement(c, "INSERT INTO app.users (id, email) VALUES ($1, ' pad@example.test ')", [u])).toBe(
        "23514",
      );
      expect(await tryStatement(c, "INSERT INTO app.users (id, email) VALUES ($1, 'ok@example.test')", [u])).toBe("OK");
    });
  });

  it("users: may update their own display name only; not e-mail, is_active, id or created_at; not other users", async () => {
    await inRolledBackTx("runtime", { userId: f.userA }, async (c) => {
      expect(await tryStatement(c, "UPDATE app.users SET full_name = 'Renamed' WHERE id = $1", [f.userA])).toBe("OK");
      expect((await c.query("SELECT full_name FROM app.users")).rows[0].full_name).toBe("Renamed");
      expect(await tryStatement(c, "UPDATE app.users SET email = 'hijack@example.test'")).toBe("42501");
      expect(await tryStatement(c, "UPDATE app.users SET is_active = false")).toBe("42501");
      expect(await tryStatement(c, "UPDATE app.users SET id = gen_random_uuid()")).toBe("42501");
      // Another user's row is invisible, so the UPDATE matches 0 rows (it does not error, it changes nothing).
      const res = await c.query("UPDATE app.users SET full_name = 'Pwned' WHERE id = $1", [f.userB]);
      expect(res.rowCount).toBe(0);
      expect(await tryStatement(c, "DELETE FROM app.users")).toBe("42501");
    });
    // Nothing persisted (every scenario rolls back); confirm with the superuser.
    const a = new pg.Client(localConnection("supabase_admin"));
    await a.connect();
    const { rows } = await a.query("SELECT full_name FROM app.users WHERE id = $1", [f.userB]);
    await a.end();
    expect(rows[0].full_name).toBe("User B");
  });

  it("FORCE'd RLS: even the migration/owner role cannot write tenant tables without a policy", async () => {
    await inRolledBackTx("owner", { userId: f.userA }, async (c) => {
      expect(await tryStatement(c, "INSERT INTO app.companies (id, name) VALUES ($1, 'Owner insert')", [uuid()])).toBe(
        "42501",
      );
    });
  });
});

describe("database-level integrity that backs tenant isolation", () => {
  it("a membership cannot use another company's role (trigger memberships_role_scope)", async () => {
    await inRolledBackTx("admin", {}, async (c) => {
      // roleY belongs to company Y; using it for company Z must fail.
      expect(
        await tryStatement(
          c,
          "INSERT INTO app.memberships (company_id, user_id, role_id, status) VALUES ($1,$2,$3,'active')",
          [f.companyZ, f.userA, f.roleY],
        ),
      ).toBe("23514");
      // a system role is fine for any company
      expect(
        await tryStatement(
          c,
          "INSERT INTO app.memberships (company_id, user_id, role_id, status) VALUES ($1,$2,$3,'active')",
          [f.companyZ, f.userA, f.systemRole],
        ),
      ).toBe("OK");
      // and moving an existing membership to a role of another company is rejected too
      expect(
        await tryStatement(c, "UPDATE app.memberships SET role_id = $1 WHERE company_id = $2 AND user_id = $3", [
          f.roleY,
          f.companyX,
          f.userA,
        ]),
      ).toBe("23514");
    });
  });

  it("status, currency, name and role-name constraints reject bad data", async () => {
    await inRolledBackTx("admin", {}, async (c) => {
      expect(await tryStatement(c, "UPDATE app.memberships SET status = 'owner' WHERE user_id = $1", [f.userA])).toBe(
        "23514",
      );
      expect(await tryStatement(c, "INSERT INTO app.companies (name, base_currency) VALUES ('Co', 'USD')")).toBe(
        "23514",
      );
      expect(await tryStatement(c, "INSERT INTO app.companies (name) VALUES ('   ')")).toBe("23514");
      expect(await tryStatement(c, "INSERT INTO app.companies (name, fy_start_month) VALUES ('Co', 13)")).toBe("23514");
      expect(await tryStatement(c, "INSERT INTO app.roles (company_id, name) VALUES (NULL, ' ')")).toBe("23514");
    });
  });

  it("uniqueness: one membership per (company, user); system role names are unique; per-company role names are unique", async () => {
    await inRolledBackTx("admin", {}, async (c) => {
      expect(
        await tryStatement(
          c,
          "INSERT INTO app.memberships (company_id, user_id, role_id, status) VALUES ($1,$2,$3,'active')",
          [f.companyX, f.userA, f.systemRole],
        ),
      ).toBe("23505");
      const sysName = (await c.query("SELECT name FROM app.roles WHERE id = $1", [f.systemRole])).rows[0].name;
      expect(
        await tryStatement(c, "INSERT INTO app.roles (company_id, name, is_system) VALUES (NULL, $1, true)", [sysName]),
      ).toBe("23505");
      const coName = (await c.query("SELECT name FROM app.roles WHERE id = $1", [f.roleX])).rows[0].name;
      expect(
        await tryStatement(c, "INSERT INTO app.roles (company_id, name) VALUES ($1, $2)", [f.companyX, coName]),
      ).toBe("23505");
    });
  });

  it("foreign keys restrict deletion of a company, user or role that is still referenced", async () => {
    await inRolledBackTx("admin", {}, async (c) => {
      expect(await tryStatement(c, "DELETE FROM app.companies WHERE id = $1", [f.companyX])).toBe("23503");
      expect(await tryStatement(c, "DELETE FROM app.users WHERE id = $1", [f.userA])).toBe("23503");
      expect(await tryStatement(c, "DELETE FROM app.roles WHERE id = $1", [f.systemRole])).toBe("23503");
    });
  });
});

describe("transaction-local context does not leak between transactions or pooled connections", () => {
  it("set_config(..., is_local=true) is gone after COMMIT and after ROLLBACK on the same connection", async () => {
    const c = new pg.Client(localConnection("app_runtime"));
    await c.connect();
    try {
      await c.query("BEGIN");
      await setContext(c, { userId: f.userA });
      expect((await c.query("SELECT count(*)::int AS n FROM app.memberships")).rows[0].n).toBe(1);
      await c.query("COMMIT");
      expect((await c.query("SELECT count(*)::int AS n FROM app.memberships")).rows[0].n).toBe(0);

      await c.query("BEGIN");
      await setContext(c, { userId: f.userB });
      await c.query("ROLLBACK");
      expect((await c.query("SELECT count(*)::int AS n FROM app.memberships")).rows[0].n).toBe(0);
    } finally {
      await c.end();
    }
  });

  it("interleaved transactions on a small pool never observe each other's context (200 transactions, 4 connections)", async () => {
    const pool = new pg.Pool({ ...localConnection("app_runtime"), max: 4 });
    try {
      const jobs = Array.from({ length: 200 }, (_, i) => {
        const user = i % 2 === 0 ? f.userA : f.userB;
        const expected = user === f.userA ? [f.companyX] : [f.companyY];
        return (async () => {
          const c = await pool.connect();
          try {
            await c.query("BEGIN");
            await setContext(c, { userId: user });
            await new Promise((r) => setTimeout(r, Math.random() * 5)); // force interleaving
            const seen = (await c.query("SELECT id FROM app.companies")).rows.map((r) => r.id as string);
            await c.query("COMMIT");
            return { user, ok: JSON.stringify(seen) === JSON.stringify(expected) };
          } finally {
            c.release();
          }
        })();
      });
      const results = await Promise.all(jobs);
      expect(results.filter((r) => !r.ok)).toEqual([]);
    } finally {
      await pool.end();
    }
  });
});

describe("SD-02: what a forged context can and cannot do, by identity mode (D-047)", () => {
  it("TRUSTED-CONTEXT mode (the guardrail): anything that can run SQL as app_runtime can claim ANOTHER user and read their rows", async () => {
    // This is exactly why SQL injection / a compromised app / a leaked DATABASE_URL defeat RLS-by-GUC in this mode, and why
    // the privilege matrix (no writes to the authorisation tables) limits what that attacker can then do.
    await scenario(
      async (s) => {
        const [a, b] = [await s.user("a"), await s.user("b")];
        const co = await s.company();
        await s.member(co, b.id, "Owner");
        await s.as(a.id); // the attacker is A...
        await s.q("SELECT set_config('app.user_id', $1, true)", [b.id]); // ...and chooses to be B
        expect((await s.q("SELECT company_id FROM app.memberships")).length).toBe(1);
        expect(await s.kg("UPDATE app.memberships SET status = 'active'")).toBe("42501"); // but still cannot escalate
      },
      { identity: "trusted_context" },
    );
  });

  it("STRONG mode: the same forgery gets the attacker NOTHING (the database ignores app.user_id and verifies the token)", async () => {
    await scenario(async (s) => {
      const [a, b] = [await s.user("a"), await s.user("b")];
      const co = await s.company();
      await s.member(co, b.id, "Owner");
      await s.as(a.id); // holds A's genuine token
      await s.q("SELECT set_config('app.user_id', $1, true)", [b.id]); // forges B's id
      expect((await s.q("SELECT company_id FROM app.memberships")).length).toBe(0); // still A: B's rows are invisible
      expect((await s.q("SELECT app.current_user_id() AS u"))[0]).toEqual({ u: a.id });
    });
  });

  it("a SESSION-level setting (is_local=false) persists on the connection: the code must only ever use transaction-local settings", async () => {
    const c = new pg.Client(localConnection("app_runtime"));
    await c.connect();
    try {
      await c.query("SELECT set_config('app.jwt', $1, false)", [mintToken({ sub: f.userA })]); // WRONG usage (session scope)
      await c.query("BEGIN");
      await c.query("COMMIT");
      // The context survives the transaction boundary => it would leak to the next request on a pooled connection.
      expect((await c.query("SELECT count(*)::int AS n FROM app.memberships")).rows[0].n).toBe(1);
    } finally {
      await c.end();
    }
    // withUser()/withTenant() use set_config(..., true) only, and a structural test guards that.
  });
});
