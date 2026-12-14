/**
 * The reviewed write path for companies, memberships and custom roles (AC-1..AC-4; D-040). Real PostgreSQL.
 * Every test runs inside one rolled-back transaction (see `scenario`): arrange as the superuser, act as app_runtime
 * with a transaction-local context, so grants, RLS and function ACLs apply exactly as in production.
 */
import { describe, expect, it } from "vitest";
import { connect, newToken, scenario, uuid, withClient } from "./support/db";

describe("app.create_company (AC-1)", () => {
  it("creates the company and the caller's Owner membership atomically; the caller can then act as Owner", async () => {
    await scenario(async (s) => {
      const u = await s.user("founder");
      await s.as(u.id);
      const { id } = await s.one<{ id: string }>("SELECT app.create_company($1,$2,$3,$4) AS id", [
        "  Acme Traders  ",
        "Acme Traders Pvt Ltd",
        4,
        "2026-04-01",
      ]);
      await s.as(u.id, id);
      const [co] = await s.q<{ name: string; legal_name: string; fy_start_month: number }>(
        "SELECT name, legal_name, fy_start_month::int FROM app.companies WHERE id = $1",
        [id],
      );
      expect(co).toEqual({ name: "Acme Traders", legal_name: "Acme Traders Pvt Ltd", fy_start_month: 4 }); // trimmed
      const [m] = await s.q<{ role: string; status: string; n: number }>(
        `SELECT r.name AS role, m.status, (SELECT count(*)::int FROM app.memberships WHERE company_id = $1) AS n
           FROM app.memberships m JOIN app.roles r ON r.id = m.role_id WHERE m.company_id = $1 AND m.user_id = $2`,
        [id, u.id],
      );
      expect(m).toEqual({ role: "Owner", status: "active", n: 1 });
      const [chk] = await s.q<{ member: boolean; perm: boolean }>(
        "SELECT app.is_member($1) AS member, app.has_permission('fy.unlock') AS perm",
        [id],
      );
      expect(chk).toEqual({ member: true, perm: true });
    });
  });

  it("a blank legal name is stored as NULL", async () => {
    await scenario(async (s) => {
      const u = await s.user();
      await s.as(u.id);
      const { id } = await s.one<{ id: string }>("SELECT app.create_company('X', '   ', 4, NULL) AS id");
      await s.admin();
      const [r] = await s.q<{ legal_name: string | null }>("SELECT legal_name FROM app.companies WHERE id = $1", [id]);
      expect(r!.legal_name).toBeNull();
    });
  });

  it("refuses without an identity, and for a user with no active app.users row; nothing is created", async () => {
    await scenario(async (s) => {
      const u = await s.user();
      await s.as(undefined);
      expect(await s.kg("SELECT app.create_company('X','',4,NULL)")).toBe("kg_not_authenticated");
      await s.as(uuid()); // a verified-looking id that was never provisioned
      expect(await s.kg("SELECT app.create_company('X','',4,NULL)")).toBe("kg_not_authenticated");
      await s.admin();
      await s.q("UPDATE app.users SET is_active = false WHERE id = $1", [u.id]);
      await s.as(u.id);
      expect(await s.kg("SELECT app.create_company('X','',4,NULL)")).toBe("kg_not_authenticated");
      await s.admin();
      expect(await s.q("SELECT 1 FROM app.companies WHERE name = 'X'")).toEqual([]);
    });
  });

  it.each([
    ["empty name", "", 4, null, "kg_invalid_name"],
    ["blank name", "   ", 4, null, "kg_invalid_name"],
    ["201-character name", "n".repeat(201), 4, null, "kg_invalid_name"],
    ["control character in the name", "bad\u0007name", 4, null, "kg_invalid_name"],
    ["fy start month 0", "Ok", 0, null, "kg_invalid_fy_start_month"],
    ["fy start month 13", "Ok", 13, null, "kg_invalid_fy_start_month"],
    ["fy start month missing", "Ok", null, null, "kg_invalid_fy_start_month"],
    ["books begin date before 2000", "Ok", 4, "1999-12-31", "kg_invalid_books_begin_date"],
    ["books begin date after 2100", "Ok", 4, "2101-01-01", "kg_invalid_books_begin_date"],
  ])("validates the arguments: %s", async (_label, name, month, begin, token) => {
    await scenario(async (s) => {
      const u = await s.user();
      await s.as(u.id);
      expect(await s.kg("SELECT app.create_company($1,'',$2,$3)", [name, month, begin])).toBe(token);
    });
  });

  it("caps the number of companies a user owns at 10 (provisional abuse limit, SD-11); only ACTIVE Owner memberships count", async () => {
    await scenario(async (s) => {
      const u = await s.user();
      for (let i = 0; i < 9; i++) await s.member(await s.company(`own${i}`), u.id, "Owner");
      // a suspended Owner membership and a non-Owner membership do not count
      await s.member(await s.company("susp"), u.id, "Owner", "suspended");
      await s.member(await s.company("acct"), u.id, "Accountant");
      await s.as(u.id);
      expect(await s.kg("SELECT app.create_company('Tenth','',4,NULL)")).toBe("OK");
      expect(await s.kg("SELECT app.create_company('Eleventh','',4,NULL)")).toBe("kg_limit_reached");
    });
  });
});

describe("app.update_company_profile", () => {
  it("is allowed with company.update (Owner, Admin) and refused without it, whatever the reason", async () => {
    await scenario(async (s) => {
      const [owner, admin, acct, outsider] = [await s.user(), await s.user(), await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, admin.id, "Admin");
      await s.member(co, acct.id, "Accountant");
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.update_company_profile('New Name', 'New Legal')")).toBe("OK");
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.update_company_profile('Admin Name', NULL)")).toBe("OK");
      await s.as(acct.id, co);
      expect(await s.kg("SELECT app.update_company_profile('X', NULL)")).toBe("kg_forbidden");
      await s.as(outsider.id, co); // a forged company context without membership
      expect(await s.kg("SELECT app.update_company_profile('X', NULL)")).toBe("kg_forbidden");
      await s.as(owner.id); // no company context at all
      expect(await s.kg("SELECT app.update_company_profile('X', NULL)")).toBe("kg_forbidden");
      await s.as(undefined, co); // no user
      expect(await s.kg("SELECT app.update_company_profile('X', NULL)")).toBe("kg_not_authenticated");
      await s.admin();
      const [r] = await s.q<{ name: string; legal_name: string | null }>(
        "SELECT name, legal_name FROM app.companies WHERE id = $1",
        [co],
      );
      expect(r).toEqual({ name: "Admin Name", legal_name: null });
    });
  });

  it("validates its arguments", async () => {
    await scenario(async (s) => {
      const owner = await s.user();
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.update_company_profile('', NULL)")).toBe("kg_invalid_name");
      expect(await s.kg("SELECT app.update_company_profile('ok', $1)", ["l".repeat(201)])).toBe(
        "kg_invalid_legal_name",
      );
    });
  });
});

describe("app.change_member_role (AC-3, AC-4)", () => {
  it("an Owner can change a member's role; the new permissions apply at once", async () => {
    await scenario(async (s) => {
      const [owner, acct] = [await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, acct.id, "Accountant");
      await s.as(acct.id, co);
      expect(await s.q("SELECT app.has_permission('audit.view') AS p")).toEqual([{ p: false }]);
      await s.as(owner.id, co);
      const auditor = await s.roleId("Auditor");
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [acct.id, auditor])).toBe("OK");
      await s.as(acct.id, co);
      expect(await s.q("SELECT app.has_permission('audit.view') AS p")).toEqual([{ p: true }]);
    });
  });

  it("refuses privilege escalation: an Admin cannot grant Owner, nor touch an Owner, nor use a role above their own", async () => {
    await scenario(async (s) => {
      const [owner, admin, acct] = [await s.user(), await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, admin.id, "Admin");
      await s.member(co, acct.id, "Accountant");
      const ownerRole = await s.roleId("Owner");
      const viewer = await s.roleId("Viewer");
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [acct.id, ownerRole])).toBe("kg_forbidden");
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [owner.id, viewer])).toBe("kg_forbidden"); // demote an Owner
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [acct.id, viewer])).toBe("OK"); // within their own reach
      await s.admin();
      const [r] = await s.q<{ name: string }>(
        "SELECT r.name FROM app.memberships m JOIN app.roles r ON r.id = m.role_id WHERE m.user_id = $1 AND m.company_id = $2",
        [acct.id, co],
      );
      expect(r!.name).toBe("Viewer");
    });
  });

  it("refuses without members.manage, for oneself, for unknown people/roles and across companies, with no information leak", async () => {
    await scenario(async (s) => {
      const [owner, acct, viewerU, other] = [await s.user(), await s.user(), await s.user(), await s.user()];
      const [co, otherCo] = [await s.company("a"), await s.company("b")];
      await s.member(co, owner.id, "Owner");
      await s.member(co, acct.id, "Accountant");
      await s.member(co, viewerU.id, "Viewer");
      await s.member(otherCo, other.id, "Owner");
      const viewer = await s.roleId("Viewer");
      const foreignRole = await s.customRole(otherCo, "Foreign", ["company.view"]);
      await s.as(acct.id, co);
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [viewerU.id, viewer])).toBe("kg_forbidden");
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [owner.id, viewer])).toBe("kg_self_change");
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [uuid(), viewer])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [other.id, viewer])).toBe("kg_not_found"); // member of ANOTHER company
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [viewerU.id, uuid()])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [viewerU.id, foreignRole])).toBe("kg_not_found"); // another company's role
      expect(await s.kg("SELECT app.change_member_role(NULL,$1)", [viewer])).toBe("kg_not_found");
    });
  });
});

describe("app.set_member_status (AC-4)", () => {
  it("suspends and reactivates; a suspended member immediately loses access", async () => {
    await scenario(async (s) => {
      const [owner, acct] = [await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, acct.id, "Accountant");
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.set_member_status($1,'suspended')", [acct.id])).toBe("OK");
      await s.as(acct.id, co);
      expect(await s.q("SELECT app.is_member($1) AS m, app.has_permission('company.view') AS p", [co])).toEqual([
        { m: false, p: false },
      ]);
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.set_member_status($1,'suspended')", [acct.id])).toBe("OK"); // idempotent
      expect(await s.kg("SELECT app.set_member_status($1,'active')", [acct.id])).toBe("OK");
      await s.as(acct.id, co);
      expect(await s.q("SELECT app.is_member($1) AS m", [co])).toEqual([{ m: true }]);
    });
  });

  it("refuses: invalid status, self, an invited member (only acceptance activates), an Admin touching an Owner, no permission", async () => {
    await scenario(async (s) => {
      const [owner, admin, acct, invited] = [await s.user(), await s.user(), await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, admin.id, "Admin");
      await s.member(co, acct.id, "Accountant");
      await s.member(co, invited.id, "Viewer", "invited");
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.set_member_status($1,'removed')", [acct.id])).toBe("kg_invalid_status");
      expect(await s.kg("SELECT app.set_member_status($1,'invited')", [acct.id])).toBe("kg_invalid_status");
      expect(await s.kg("SELECT app.set_member_status($1,'suspended')", [owner.id])).toBe("kg_self_change");
      expect(await s.kg("SELECT app.set_member_status($1,'active')", [invited.id])).toBe("kg_conflict");
      expect(await s.kg("SELECT app.set_member_status($1,'suspended')", [uuid()])).toBe("kg_not_found");
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.set_member_status($1,'suspended')", [owner.id])).toBe("kg_forbidden");
      await s.as(acct.id, co);
      expect(await s.kg("SELECT app.set_member_status($1,'suspended')", [admin.id])).toBe("kg_forbidden");
    });
  });
});

describe("last-owner rule (AC-4)", () => {
  it("a company always keeps one ACTIVE Owner: the trigger refuses the demotion or suspension of the last one", async () => {
    await scenario(async (s) => {
      const [a, b] = [await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, a.id, "Owner");
      await s.member(co, b.id, "Admin");
      const viewer = await s.roleId("Viewer");
      const owner = await s.roleId("Owner");
      await s.admin({ triggers: true });
      expect(
        await s.kg("UPDATE app.memberships SET status = 'suspended' WHERE user_id = $1 AND company_id = $2", [
          a.id,
          co,
        ]),
      ).toBe("kg_last_owner");
      expect(
        await s.kg("UPDATE app.memberships SET role_id = $3 WHERE user_id = $1 AND company_id = $2", [
          a.id,
          co,
          viewer,
        ]),
      ).toBe("kg_last_owner");
      // with a second Owner the first can be demoted, then the second is the last
      expect(
        await s.kg("UPDATE app.memberships SET role_id = $3 WHERE user_id = $1 AND company_id = $2", [b.id, co, owner]),
      ).toBe("OK");
      expect(
        await s.kg("UPDATE app.memberships SET role_id = $3 WHERE user_id = $1 AND company_id = $2", [
          a.id,
          co,
          viewer,
        ]),
      ).toBe("OK");
      expect(
        await s.kg("UPDATE app.memberships SET status = 'suspended' WHERE user_id = $1 AND company_id = $2", [
          b.id,
          co,
        ]),
      ).toBe("kg_last_owner");
    });
  });

  it("a suspended Owner does not count as an Owner", async () => {
    await scenario(async (s) => {
      const [a, b] = [await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, a.id, "Owner");
      await s.member(co, b.id, "Owner", "suspended");
      await s.admin({ triggers: true });
      expect(
        await s.kg("UPDATE app.memberships SET status = 'suspended' WHERE user_id = $1 AND company_id = $2", [
          a.id,
          co,
        ]),
      ).toBe("kg_last_owner");
    });
  });

  it("two CONCURRENT demotions of the only two Owners cannot both succeed (advisory lock, real committed transactions)", async () => {
    const tag = uuid().slice(0, 8);
    const admin = await connect("admin");
    const [a, b, co] = [uuid(), uuid(), uuid()];
    try {
      await admin.query("SET session_replication_role = replica");
      await admin.query("INSERT INTO app.users (id, email) VALUES ($1,$2),($3,$4)", [
        a,
        `a-${tag}@x.test`,
        b,
        `b-${tag}@x.test`,
      ]);
      await admin.query("INSERT INTO app.companies (id, name) VALUES ($1,$2)", [co, `Race ${tag}`]);
      await admin.query(
        `INSERT INTO app.memberships (company_id, user_id, role_id, status)
         SELECT $1, u, r.id, 'active' FROM unnest($2::uuid[]) u, app.roles r WHERE r.company_id IS NULL AND r.name = 'Owner'`,
        [co, [a, b]],
      );
      await admin.query("SET session_replication_role = origin");
      const attempt = async (target: string) =>
        withClient("admin", async (c) => {
          await c.query("BEGIN");
          try {
            await c.query(
              "UPDATE app.memberships SET role_id = (SELECT id FROM app.roles WHERE company_id IS NULL AND name='Viewer') WHERE user_id = $1 AND company_id = $2",
              [target, co],
            );
            await new Promise((r) => setTimeout(r, 300)); // hold the lock so the other attempt must wait for it
            await c.query("COMMIT");
            return "OK";
          } catch (error) {
            await c.query("ROLLBACK").catch(() => undefined);
            return (error as { message?: string }).message ?? "error";
          }
        });
      const results = await Promise.all([attempt(a), attempt(b)]);
      expect(results.filter((r) => r === "OK")).toHaveLength(1);
      expect(results.filter((r) => /kg_last_owner/.test(r))).toHaveLength(1);
      const { rows } = await admin.query(
        `SELECT count(*)::int AS n FROM app.memberships m JOIN app.roles r ON r.id = m.role_id
          WHERE m.company_id = $1 AND m.status='active' AND r.name = 'Owner' AND r.company_id IS NULL`,
        [co],
      );
      expect(rows[0].n).toBe(1);
    } finally {
      await admin.query("SET session_replication_role = replica");
      await admin.query("DELETE FROM app.audit_log WHERE company_id = $1 OR entity_id = ANY($2::text[])", [
        co,
        [a, b, co],
      ]);
      await admin.query("DELETE FROM app.memberships WHERE company_id = $1", [co]);
      await admin.query("DELETE FROM app.companies WHERE id = $1", [co]);
      await admin.query("DELETE FROM app.users WHERE id = ANY($1::uuid[])", [[a, b]]);
      await admin.end();
    }
  });
});

describe("custom roles (AC-4)", () => {
  it("an Admin creates and edits a company role within their own permissions; members can then hold it", async () => {
    await scenario(async (s) => {
      const [admin, member] = [await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, admin.id, "Admin");
      await s.member(co, member.id, "Viewer");
      await s.as(admin.id, co);
      const { id } = await s.one<{ id: string }>("SELECT app.create_custom_role($1,$2) AS id", [
        "  Bookkeeper ",
        ["fy.view", "company.view", "fy.view"].slice(0, 2),
      ]);
      expect(await s.kg("SELECT app.change_member_role($1,$2)", [member.id, id])).toBe("OK");
      expect(
        await s.kg("SELECT app.update_custom_role($1,$2,$3)", [
          id,
          "Bookkeeper 2",
          ["company.view", "fy.view", "members.view"],
        ]),
      ).toBe("OK");
      await s.as(member.id, co);
      expect(await s.q("SELECT app.has_permission('members.view') AS p")).toEqual([{ p: true }]);
      await s.admin();
      const [r] = await s.q<{ name: string; permissions: string[]; is_system: boolean; company_id: string }>(
        "SELECT name, permissions, is_system, company_id FROM app.roles WHERE id = $1",
        [id],
      );
      expect(r).toEqual({
        name: "Bookkeeper 2",
        permissions: ["company.view", "fy.view", "members.view"],
        is_system: false,
        company_id: co,
      });
    });
  });

  it("refuses escalation: a role (new or edited) may never hold a permission its author lacks, and a stronger role cannot be edited", async () => {
    await scenario(async (s) => {
      const [admin, owner] = [await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, admin.id, "Admin");
      const strong = await s.customRole(co, "Strong", ["fy.unlock", "company.view"]); // arranged by an Owner earlier
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.create_custom_role('Esc', $1)", [["fy.unlock"]])).toBe("kg_forbidden");
      expect(await s.kg("SELECT app.update_custom_role($1,'Strong',$2)", [strong, ["company.view"]])).toBe(
        "kg_forbidden",
      ); // above the Admin
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.create_custom_role('Esc', $1)", [["fy.unlock"]])).toBe("OK");
    });
  });

  it("validates names and permissions; refuses system names, duplicates, system/foreign roles, and non-holders", async () => {
    await scenario(async (s) => {
      const [owner, acct, other] = [await s.user(), await s.user(), await s.user()];
      const [co, otherCo] = [await s.company("a"), await s.company("b")];
      await s.member(co, owner.id, "Owner");
      await s.member(co, acct.id, "Accountant");
      await s.member(otherCo, other.id, "Owner");
      const foreign = await s.customRole(otherCo, "Foreign", ["company.view"]);
      const system = await s.roleId("Viewer");
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.create_custom_role('', $1)", [["company.view"]])).toBe("kg_invalid_name");
      expect(await s.kg("SELECT app.create_custom_role('x', $1)", [["nope.view"]])).toBe("kg_invalid_permissions");
      expect(await s.kg("SELECT app.create_custom_role('x', $1)", [["company.view", "company.view"]])).toBe(
        "kg_invalid_permissions",
      );
      expect(await s.kg("SELECT app.create_custom_role('x', NULL)")).toBe("kg_invalid_permissions");
      expect(await s.kg("SELECT app.create_custom_role('x', $1)", [[null, "company.view"]])).toBe(
        "kg_invalid_permissions",
      );
      expect(await s.kg("SELECT app.create_custom_role('owner', $1)", [["company.view"]])).toBe("kg_conflict"); // reserved, any case
      expect(await s.kg("SELECT app.create_custom_role('Clerk', $1)", [["company.view"]])).toBe("OK");
      expect(await s.kg("SELECT app.create_custom_role('Clerk', $1)", [["company.view"]])).toBe("kg_conflict");
      expect(await s.kg("SELECT app.update_custom_role($1,'Hacked', $2)", [system, ["company.view"]])).toBe(
        "kg_not_found",
      ); // system template
      expect(await s.kg("SELECT app.update_custom_role($1,'Hacked', $2)", [foreign, ["company.view"]])).toBe(
        "kg_not_found",
      ); // another company
      await s.as(acct.id, co);
      expect(await s.kg("SELECT app.create_custom_role('Nope', $1)", [["company.view"]])).toBe("kg_forbidden");
    });
  });

  it("is limited to 50 custom roles per company (provisional abuse cap)", async () => {
    await scenario(async (s) => {
      const owner = await s.user();
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      for (let i = 0; i < 50; i++) await s.customRole(co, `Role ${i}`, ["company.view"]);
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.create_custom_role('One too many', $1)", [["company.view"]])).toBe(
        "kg_limit_reached",
      );
    });
  });

  it("the definer role can never create, edit or move a SYSTEM role: the guard trigger refuses, and with triggers OFF the policy still does", async () => {
    await scenario(async (s) => {
      const co = await s.company();
      const owner = await s.roleId("Owner");
      const evilSystem =
        "INSERT INTO app.roles (company_id, name, is_system, permissions) VALUES (NULL, 'Evil', true, '{}')";
      const evilCompanySystem =
        "INSERT INTO app.roles (company_id, name, is_system, permissions) VALUES ($1, 'Evil', true, '{}')";
      // 1. defence in depth, layer one: the guard trigger
      await s.admin({ triggers: true });
      await s.c.query("SET LOCAL ROLE app_definer");
      expect(await s.kg(evilSystem)).toBe("kg_forbidden");
      expect(await s.kg(evilCompanySystem, [co])).toBe("kg_forbidden");
      // 2. layer two with triggers disabled: the row-level-security policy alone
      await s.admin();
      await s.c.query("SET LOCAL ROLE app_definer");
      expect(await s.kg(evilSystem)).toBe("42501");
      expect(await s.kg(evilCompanySystem, [co])).toBe("42501");
      const r = await s.c.query("UPDATE app.roles SET permissions = '{}' WHERE id = $1", [owner]);
      expect(r.rowCount).toBe(0); // the policy hides system roles from the definer's UPDATE
    });
  });
});

describe("the member list needs members.view (tightens D-037)", () => {
  it("a custom role without members.view sees no member rows and no co-member user rows; with it, all", async () => {
    await scenario(async (s) => {
      const [owner, blind, sighted] = [await s.user(), await s.user(), await s.user()];
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.member(co, blind.id, await s.customRole(co, "Blind", ["company.view"]));
      await s.member(co, sighted.id, "Viewer");
      await s.as(blind.id, co);
      // the company-scoped policy is closed to them: the company's membership rows show only their OWN row
      expect(await s.q("SELECT user_id FROM app.memberships WHERE company_id = $1", [co])).toEqual([
        { user_id: blind.id },
      ]);
      expect(await s.q("SELECT id FROM app.users")).toEqual([{ id: blind.id }]);
      await s.as(sighted.id, co);
      expect((await s.q("SELECT user_id FROM app.memberships")).length).toBe(3);
      expect((await s.q("SELECT id FROM app.users")).length).toBe(3);
    });
  });
});

describe("token helper sanity", () => {
  it("newToken produces a 32-byte hash of a 43-character token", () => {
    const t = newToken();
    expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t.hash).toHaveLength(32);
  });
});
