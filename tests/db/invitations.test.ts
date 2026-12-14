/**
 * Invitations (AC-7; D-039; SD-10, SD-12). Real PostgreSQL. The token never reaches the database: the application
 * stores and presents only its SHA-256 (`newToken()` does what the application does).
 */
import { describe, expect, it } from "vitest";
import { connect, createFixture, newToken, scenario, setContext, uuid, type Scenario } from "./support/db";

const CREATE = "SELECT app.create_invitation($1,$2,$3,$4) AS id";
// What the application does: pass the signed-in user's Auth e-mail (here: their own app.users row, which the user-scoped
// policy lets them read) together with the token hash.
const ACCEPT =
  "SELECT app.accept_invitation($1, (SELECT email FROM app.users WHERE id = app.current_user_id())) AS company";

async function world(s: Scenario) {
  const [owner, admin, acct] = [await s.user("owner"), await s.user("admin"), await s.user("acct")];
  const co = await s.company();
  await s.member(co, owner.id, "Owner");
  await s.member(co, admin.id, "Admin");
  await s.member(co, acct.id, "Accountant");
  return { owner, admin, acct, co };
}

async function invite(s: Scenario, by: { id: string }, co: string, email: string, role = "Viewer", ttl = 24) {
  const t = newToken();
  const roleId = await s.roleId(role);
  await s.as(by.id, co);
  const { id } = await s.one<{ id: string }>(CREATE, [email, roleId, t.hash, ttl]);
  return { ...t, id };
}

describe("app.create_invitation (AC-7)", () => {
  it("stores the HASH, the normalised e-mail, the role, the inviter and a database-computed expiry", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const t = await invite(s, admin, co, "  New.Person@Example.TEST ", "Accountant", 48);
      await s.admin();
      const [row] = await s.q<{
        email: string;
        status: string;
        invited_by: string;
        role: string;
        hash_len: number;
        secs: number;
        plain: boolean;
      }>(
        `SELECT i.email, i.status, i.invited_by, r.name AS role, octet_length(i.token_hash) AS hash_len,
                round(extract(epoch FROM (i.expires_at - i.created_at)))::int AS secs,
                position(convert_to($2, 'UTF8') in i.token_hash) > 0 AS plain
           FROM app.invitations i JOIN app.roles r ON r.id = i.role_id WHERE i.id = $1`,
        [t.id, t.token],
      );
      expect(row).toEqual({
        email: "new.person@example.test",
        status: "pending",
        invited_by: admin.id,
        role: "Accountant",
        hash_len: 32,
        secs: 48 * 3600,
        plain: false,
      });
    });
  });

  it("needs members.invite; refuses roles above the inviter; refuses a role from another company", async () => {
    await scenario(async (s) => {
      const { admin, acct, co } = await world(s);
      const other = await s.company("other");
      const foreign = await s.customRole(other, "Foreign", ["company.view"]);
      const t = newToken();
      await s.as(acct.id, co);
      expect(await s.kg(CREATE, ["x@example.test", await s.roleId("Viewer"), t.hash, 24])).toBe("kg_forbidden");
      await s.as(admin.id, co);
      expect(await s.kg(CREATE, ["x@example.test", await s.roleId("Owner"), t.hash, 24])).toBe("kg_forbidden"); // Admin cannot mint Owners
      expect(await s.kg(CREATE, ["x@example.test", foreign, t.hash, 24])).toBe("kg_not_found");
      expect(await s.kg(CREATE, ["x@example.test", uuid(), t.hash, 24])).toBe("kg_not_found");
      expect(await s.kg(CREATE, ["x@example.test", await s.roleId("Viewer"), t.hash, 24])).toBe("OK");
    });
  });

  it.each([
    ["no @", "nobody", 24, 32, "kg_invalid_email"],
    ["two @", "a@b@c", 24, 32, "kg_invalid_email"],
    ["a space", "a b@c.test", 24, 32, "kg_invalid_email"],
    ["empty", "   ", 24, 32, "kg_invalid_email"],
    ["ttl 0", "ok@example.test", 0, 32, "kg_invalid_argument"],
    ["ttl above the 30-day cap", "ok@example.test", 721, 32, "kg_invalid_argument"],
    ["a hash of the wrong length", "ok@example.test", 24, 31, "kg_invalid_argument"],
  ])("validates the arguments: %s", async (_label, email, ttl, hashLen, token) => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      await s.as(admin.id, co);
      expect(await s.kg(CREATE, [email, await s.roleId("Viewer"), Buffer.alloc(hashLen as number, 7), ttl])).toBe(
        token,
      );
    });
  });

  it("refuses to invite someone who is already an active or suspended member; an invited-only membership may be invited", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const [active, suspended, legacy] = [await s.user("act"), await s.user("sus"), await s.user("inv")];
      await s.member(co, active.id, "Viewer");
      await s.member(co, suspended.id, "Viewer", "suspended");
      await s.member(co, legacy.id, "Viewer", "invited");
      await s.as(admin.id, co);
      const role = await s.roleId("Viewer");
      expect(await s.kg(CREATE, [active.email, role, newToken().hash, 24])).toBe("kg_conflict");
      expect(await s.kg(CREATE, [suspended.email, role, newToken().hash, 24])).toBe("kg_conflict");
      expect(await s.kg(CREATE, [legacy.email, role, newToken().hash, 24])).toBe("OK");
    });
  });

  it("re-inviting the same e-mail revokes the earlier pending invitation: the old token stops working, the new one works", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const invitee = await s.user("invitee");
      const first = await invite(s, admin, co, invitee.email);
      const second = await invite(s, admin, co, invitee.email, "Accountant");
      await s.admin();
      const rows = await s.q<{ id: string; status: string }>(
        "SELECT id, status FROM app.invitations WHERE company_id = $1 ORDER BY created_at",
        [co],
      );
      expect(rows).toEqual([
        { id: first.id, status: "revoked" },
        { id: second.id, status: "pending" },
      ]);
      await s.as(invitee.id);
      expect(await s.kg(ACCEPT, [first.hash])).toBe("kg_invitation_invalid");
      expect(await s.kg(ACCEPT, [second.hash])).toBe("OK");
    });
  });

  it("is limited to 100 pending invitations per company (provisional abuse cap, SD-11)", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const role = await s.roleId("Viewer");
      await s.admin();
      await s.c.query(
        `INSERT INTO app.invitations (company_id, email, role_id, token_hash, expires_at, invited_by)
         SELECT $1, 'p' || g || '@example.test', $2, sha256(convert_to(g::text, 'UTF8')), now() + interval '1 day', $3 FROM generate_series(1, 100) g`,
        [co, role, admin.id],
      );
      await s.as(admin.id, co);
      expect(await s.kg(CREATE, ["one.more@example.test", role, newToken().hash, 24])).toBe("kg_limit_reached");
    });
  });
});

describe("app.accept_invitation (AC-7): one generic refusal for every failure", () => {
  it("the matching signed-in user becomes an ACTIVE member with the invited role; the token is then spent", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const invitee = await s.user("invitee");
      const t = await invite(s, admin, co, invitee.email, "Auditor");
      await s.as(invitee.id);
      const { company } = await s.one<{ company: string }>(ACCEPT, [t.hash]);
      expect(company).toBe(co);
      expect(await s.kg(ACCEPT, [t.hash])).toBe("kg_invitation_invalid"); // single use
      await s.as(invitee.id, co);
      const [m] = await s.q<{ role: string; status: string; invited_by: string }>(
        "SELECT r.name AS role, m.status, m.invited_by FROM app.memberships m JOIN app.roles r ON r.id = m.role_id WHERE m.company_id = $1 AND m.user_id = $2",
        [co, invitee.id],
      );
      expect(m).toEqual({ role: "Auditor", status: "active", invited_by: admin.id });
      expect(await s.q("SELECT app.has_permission('audit.view') AS p")).toEqual([{ p: true }]);
      await s.admin();
      const [inv] = await s.q<{ status: string; accepted_by: string }>(
        "SELECT status, accepted_by FROM app.invitations WHERE id = $1",
        [t.id],
      );
      expect(inv).toEqual({ status: "accepted", accepted_by: invitee.id });
    });
  });

  it("EVERY failure is the same token and a wrong account does NOT consume the token", async () => {
    await scenario(async (s) => {
      const { owner, admin, co } = await world(s);
      const [invitee, stranger, noRow] = [await s.user("invitee"), await s.user("stranger"), uuid()];
      const good = await invite(s, admin, co, invitee.email);
      const revoked = await invite(s, admin, co, (await s.user("r")).email);
      await s.as(admin.id, co);
      await s.q("SELECT app.revoke_invitation($1)", [revoked.id]);
      // expired: arranged directly (created 10 days ago, expired yesterday)
      const expiredUser = await s.user("exp");
      const expired = newToken();
      await s.admin();
      await s.c.query(
        `INSERT INTO app.invitations (company_id, email, role_id, token_hash, expires_at, created_at, invited_by)
         VALUES ($1,$2,$3,$4, now() - interval '1 day', now() - interval '10 days', $5)`,
        [co, expiredUser.email, await s.roleId("Viewer"), expired.hash, owner.id],
      );
      const failures: string[] = [];
      const attempt = async (user: string | undefined, hash: Buffer) => {
        await s.as(user);
        failures.push(await s.kg(ACCEPT, [hash]));
      };
      await attempt(invitee.id, newToken().hash); // unknown token
      await attempt(stranger.id, good.hash); // a valid token presented by the WRONG account
      await attempt(noRow, good.hash); // a user id with no app.users row
      await attempt(invitee.id, revoked.hash); // revoked (and for another e-mail)
      await attempt(expiredUser.id, expired.hash); // expired
      await attempt(invitee.id, Buffer.alloc(31)); // malformed hash
      expect(failures).toEqual(Array(6).fill("kg_invitation_invalid"));
      await s.as(undefined);
      expect(await s.kg(ACCEPT, [good.hash])).toBe("kg_not_authenticated"); // not signed in at all
      // the wrong account did not burn the token: the rightful invitee can still use it
      await s.as(invitee.id);
      expect(await s.kg(ACCEPT, [good.hash])).toBe("OK");
    });
  });

  it("an inviter who lost access (suspended, or demoted below members.invite) takes their outstanding invitations with them", async () => {
    await scenario(async (s) => {
      const { owner, admin, co } = await world(s);
      const [u1, u2] = [await s.user("one"), await s.user("two")];
      const t1 = await invite(s, admin, co, u1.email);
      const t2 = await invite(s, admin, co, u2.email);
      await s.as(owner.id, co);
      await s.q("SELECT app.set_member_status($1,'suspended')", [admin.id]);
      await s.as(u1.id);
      expect(await s.kg(ACCEPT, [t1.hash])).toBe("kg_invitation_invalid");
      await s.as(owner.id, co);
      await s.q("SELECT app.set_member_status($1,'active')", [admin.id]);
      await s.q("SELECT app.change_member_role($1,$2)", [admin.id, await s.roleId("Viewer")]); // demoted: no members.invite
      await s.as(u2.id);
      expect(await s.kg(ACCEPT, [t2.hash])).toBe("kg_invitation_invalid");
    });
  });

  it("never lifts a suspension; activates an invited-only membership; leaves an active member's role alone", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const [sus, legacy, active] = [await s.user("sus"), await s.user("leg"), await s.user("act")];
      await s.member(co, sus.id, "Viewer", "suspended");
      await s.member(co, legacy.id, "Viewer", "invited");
      await s.member(co, active.id, "Accountant");
      const role = (name: string) => s.roleId(name);
      // the unique-conflict guard stops inviting a suspended/active member, so arrange those invitations directly
      await s.admin();
      const mk = async (email: string, roleName: string) => {
        const t = newToken();
        await s.c.query(
          "INSERT INTO app.invitations (company_id, email, role_id, token_hash, expires_at, invited_by) VALUES ($1,$2,$3,$4, now() + interval '1 day', $5)",
          [co, email, await role(roleName), t.hash, admin.id],
        );
        return t;
      };
      const [tSus, tLegacy, tActive] = [
        await mk(sus.email, "Accountant"),
        await mk(legacy.email, "Accountant"),
        await mk(active.email, "Viewer"),
      ];
      await s.as(sus.id);
      expect(await s.kg(ACCEPT, [tSus.hash])).toBe("kg_invitation_invalid");
      await s.as(legacy.id);
      expect(await s.kg(ACCEPT, [tLegacy.hash])).toBe("OK");
      await s.as(active.id);
      expect(await s.kg(ACCEPT, [tActive.hash])).toBe("OK");
      await s.admin();
      const rows = await s.q<{ email: string; role: string; status: string }>(
        `SELECT u.email, r.name AS role, m.status FROM app.memberships m JOIN app.users u ON u.id = m.user_id
           JOIN app.roles r ON r.id = m.role_id WHERE m.company_id = $1 AND u.id = ANY($2::uuid[]) ORDER BY u.email`,
        [co, [sus.id, legacy.id, active.id]],
      );
      const byEmail = Object.fromEntries(rows.map((r) => [r.email, `${r.role}/${r.status}`]));
      expect(byEmail[sus.email]).toBe("Viewer/suspended");
      expect(byEmail[legacy.email]).toBe("Accountant/active");
      expect(byEmail[active.email]).toBe("Accountant/active"); // role unchanged
    });
  });

  it("two simultaneous acceptances of one token: exactly one succeeds (row lock, committed transactions)", async () => {
    const f = await createFixture();
    const t = newToken();
    try {
      // userB is in the fixture with an `invited` membership of X; invite their e-mail to company Y via userB (an active Y member
      // would need members.invite: use the fixture's all-permission role through userA in X instead)
      const admin = await connect("admin");
      const [{ email }] = (await admin.query("SELECT email FROM app.users WHERE id = $1", [f.userC])).rows;
      await admin.query("SET session_replication_role = replica");
      await admin.query(
        "INSERT INTO app.invitations (company_id, email, role_id, token_hash, expires_at, invited_by) VALUES ($1,$2,$3,$4, now() + interval '1 day', $5)",
        [f.companyX, email, f.roleX, t.hash, f.userA],
      );
      await admin.end();
      const attempt = async () => {
        const c = await connect("runtime");
        try {
          await c.query("BEGIN");
          await setContext(c, { userId: f.userC });
          await c.query(ACCEPT, [t.hash]);
          await new Promise((r) => setTimeout(r, 300));
          await c.query("COMMIT");
          return "OK";
        } catch (error) {
          await c.query("ROLLBACK").catch(() => undefined);
          return /kg_invitation_invalid/.test((error as Error).message)
            ? "kg_invitation_invalid"
            : (error as Error).message;
        } finally {
          await c.end();
        }
      };
      const results = await Promise.all([attempt(), attempt()]);
      expect([...results].sort()).toEqual(["OK", "kg_invitation_invalid"]);
    } finally {
      await f.cleanup();
    }
  });
});

describe("app.revoke_invitation and visibility", () => {
  it("revokes a pending invitation of the CURRENT company; the token stops working; repeats and foreign ids are 'not found'", async () => {
    await scenario(async (s) => {
      const { admin, acct, co } = await world(s);
      const other = await s.company("other");
      const otherOwner = await s.user("oo");
      await s.member(other, otherOwner.id, "Owner");
      const invitee = await s.user("invitee");
      const t = await invite(s, admin, co, invitee.email);
      const foreign = await invite(s, otherOwner, other, "someone@example.test");
      await s.as(acct.id, co);
      expect(await s.kg("SELECT app.revoke_invitation($1)", [t.id])).toBe("kg_forbidden");
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.revoke_invitation($1)", [foreign.id])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.revoke_invitation($1)", [t.id])).toBe("OK");
      expect(await s.kg("SELECT app.revoke_invitation($1)", [t.id])).toBe("kg_not_found");
      await s.as(invitee.id);
      expect(await s.kg(ACCEPT, [t.hash])).toBe("kg_invitation_invalid");
    });
  });

  it("only members.invite holders see invitations, only of the current company, and NO ONE can read token_hash", async () => {
    await scenario(async (s) => {
      const { admin, acct, co } = await world(s);
      const other = await s.company("other");
      const otherOwner = await s.user("oo");
      await s.member(other, otherOwner.id, "Owner");
      await invite(s, admin, co, "mine@example.test");
      await invite(s, otherOwner, other, "theirs@example.test");
      await s.as(admin.id, co);
      expect((await s.q<{ email: string }>("SELECT email FROM app.invitations")).map((r) => r.email)).toEqual([
        "mine@example.test",
      ]);
      expect(await s.kg("SELECT token_hash FROM app.invitations")).toBe("42501");
      expect(await s.kg("SELECT * FROM app.invitations")).toBe("42501"); // the star includes the protected column
      await s.as(acct.id, co);
      expect(await s.q("SELECT email FROM app.invitations")).toEqual([]);
      await s.as(admin.id, other); // forged company context
      expect(await s.q("SELECT email FROM app.invitations")).toEqual([]);
    });
  });
});

describe("the freshly verified Auth e-mail must match too (independent review, finding 1)", () => {
  it("a mismatching, missing or stale e-mail refuses without consuming the token; only a full match redeems it", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const invitee = await s.user("invitee");
      const t = await invite(s, admin, co, invitee.email);
      await s.as(invitee.id);
      const withAuth = "SELECT app.accept_invitation($1, $2) AS company";
      expect(await s.kg(withAuth, [t.hash, "someone.else@example.test"])).toBe("kg_invitation_invalid"); // Auth says another address
      expect(await s.kg(withAuth, [t.hash, null])).toBe("kg_invitation_invalid"); // Auth e-mail unknown or unconfirmed
      expect(await s.kg(withAuth, [t.hash, `  ${invitee.email.toUpperCase()} `])).toBe("OK"); // case/space-insensitive full match
    });
  });

  it("a stored e-mail that no longer equals the invited address (changed after first sign-in) cannot redeem, even if Auth still says the old one", async () => {
    await scenario(async (s) => {
      const { admin, co } = await world(s);
      const invitee = await s.user("invitee");
      const t = await invite(s, admin, co, invitee.email);
      await s.admin();
      await s.c.query("UPDATE app.users SET email = 'moved.on@example.test' WHERE id = $1", [invitee.id]);
      await s.as(invitee.id);
      expect(await s.kg("SELECT app.accept_invitation($1, $2) AS company", [t.hash, invitee.email])).toBe(
        "kg_invitation_invalid",
      );
      expect(await s.kg("SELECT app.accept_invitation($1, $2) AS company", [t.hash, "moved.on@example.test"])).toBe(
        "kg_invitation_invalid",
      );
    });
  });
});

describe("cancelling or replacing an invitation obeys the no-escalation rule (independent review, finding 2)", () => {
  it("an Admin can neither revoke nor silently replace an Owner invitation; the Owner can; an Admin can handle a Viewer invitation", async () => {
    await scenario(async (s) => {
      const { owner, admin, co } = await world(s);
      const ownerInv = await invite(s, owner, co, "future.owner@example.test", "Owner");
      const viewerInv = await invite(s, owner, co, "future.viewer@example.test", "Viewer");
      const role = await s.roleId("Viewer");
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.revoke_invitation($1)", [ownerInv.id])).toBe("kg_forbidden");
      expect(await s.kg(CREATE, ["future.owner@example.test", role, newToken().hash, 24])).toBe("kg_forbidden"); // would replace it
      expect(await s.kg("SELECT app.revoke_invitation($1)", [viewerInv.id])).toBe("OK"); // within the Admin's own reach
      await s.admin();
      const rows = await s.q<{ email: string; status: string }>(
        "SELECT email, status FROM app.invitations WHERE company_id = $1 ORDER BY email",
        [co],
      );
      expect(rows).toEqual([
        { email: "future.owner@example.test", status: "pending" }, // untouched
        { email: "future.viewer@example.test", status: "revoked" },
      ]);
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.revoke_invitation($1)", [ownerInv.id])).toBe("OK");
    });
  });
});
