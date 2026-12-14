/**
 * Chart of accounts structure (Phase 1B, D-051): account groups and ledgers. Real PostgreSQL.
 * NOT tested here because it is not decided (CA-05, CA-06, Q-017): the default group list is a PROVISIONAL starter set,
 * and no amount or opening balance exists on a ledger.
 */
import { describe, expect, it } from "vitest";
import { scenario, type Scenario } from "./support/db";

const GROUP = "SELECT app.create_account_group($1,$2,$3) AS id";
const LEDGER = "SELECT app.create_ledger($1,$2,$3,$4) AS id";

/** An Owner of a brand-new company, acting as app_runtime. */
async function ownerOfNewCompany(s: Scenario, role = "Owner") {
  const user = await s.user();
  const company = await s.company();
  await s.member(company, user.id, role);
  await s.as(user.id, company);
  return { user, company };
}

async function group(s: Scenario, name: string, parent: string | null, nature: string | null = "asset") {
  return (await s.one<{ id: string }>(GROUP, [name, parent, nature])).id;
}

describe("starter chart (PROVISIONAL, CA-05)", () => {
  it("loads 26 groups (13 primary, 13 sub-groups) into an empty chart, records an app event, and refuses a second load", async () => {
    await scenario(async (s) => {
      const { company } = await ownerOfNewCompany(s);
      expect((await s.one<{ n: number }>("SELECT app.apply_starter_chart() AS n")).n).toBe(26);
      const rows = await s.q<{ name: string; parent: string | null; nature: string; is_system: boolean }>(
        `SELECT g.name, p.name AS parent, g.nature, g.is_system
           FROM app.account_groups g LEFT JOIN app.account_groups p ON p.id = g.parent_id ORDER BY g.name`,
      );
      expect(rows).toHaveLength(26);
      expect(rows.filter((r) => r.parent === null)).toHaveLength(13);
      // Fully editable while provisional: nothing is system-locked.
      expect(rows.every((r) => !r.is_system)).toBe(true);
      // A tree never mixes classes.
      for (const r of rows.filter((x) => x.parent)) {
        expect(r.nature).toBe(rows.find((p) => p.name === r.parent)!.nature);
      }
      expect(rows.find((r) => r.name === "Sundry Debtors")).toMatchObject({
        parent: "Current Assets",
        nature: "asset",
      });
      expect(rows.find((r) => r.name === "Bank OD A/c")).toMatchObject({
        parent: "Loans (Liability)",
        nature: "liability",
      });
      // The two Tally groups whose class its page does not state are deliberately not invented.
      expect(rows.some((r) => ["Suspense A/c", "Branch/Divisions"].includes(r.name))).toBe(false);

      expect(await s.kg("SELECT app.apply_starter_chart()")).toBe("kg_chart_not_empty");

      await s.admin();
      const [event] = await s.q<{ details: { groups: number; provisional: boolean }; company_id: string }>(
        "SELECT details, company_id FROM app.audit_log WHERE action = 'accounts.starter_chart_applied' AND company_id = $1",
        [company],
      );
      expect(event).toMatchObject({ company_id: company, details: { groups: 26, provisional: true } });
    });
  });

  it("is refused once any ledger or group exists, and for people who only read the chart", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const g = await group(s, "My own group", null, "income");
      await s.one(LEDGER, [g, "Consulting", null, null]);
      expect(await s.kg("SELECT app.apply_starter_chart()")).toBe("kg_chart_not_empty");

      const viewer = await s.user("v");
      const co = await s.company("v");
      await s.member(co, viewer.id, "Viewer");
      await s.as(viewer.id, co);
      expect(await s.kg("SELECT app.apply_starter_chart()")).toBe("kg_forbidden");
    });
  });
});

describe("account groups", () => {
  it("a child takes its parent's class; a top-level group needs a valid class; names are trimmed and unique ignoring case", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const top = await group(s, "  Fixed Things  ", null, "asset");
      const child = await group(s, "Machines", top, null);
      expect(
        (await s.one<{ nature: string }>("SELECT nature FROM app.account_groups WHERE id = $1", [child])).nature,
      ).toBe("asset");
      expect((await s.one<{ name: string }>("SELECT name FROM app.account_groups WHERE id = $1", [top])).name).toBe(
        "Fixed Things",
      );
      expect(await s.kg(GROUP, ["Bad", top, "liability"])).toBe("kg_nature_mismatch");
      expect(await s.kg(GROUP, ["No class", null, null])).toBe("kg_invalid_nature");
      expect(await s.kg(GROUP, ["Odd class", null, "equity"])).toBe("kg_invalid_nature");
      expect(await s.kg(GROUP, ["fixed things", null, "asset"])).toBe("kg_conflict");
      expect(await s.kg(GROUP, ["   ", null, "asset"])).toBe("kg_invalid_name");
      expect(await s.kg(GROUP, ["x".repeat(101), null, "asset"])).toBe("kg_invalid_name");
      expect(await s.kg(GROUP, ["tab\there", null, "asset"])).toBe("kg_invalid_name");
      expect(await s.kg(GROUP, ["Orphan", "00000000-0000-4000-8000-000000000000", null])).toBe("kg_not_found");
    });
  });

  it("the same name may exist in another company", async () => {
    await scenario(async (s) => {
      const a = await ownerOfNewCompany(s);
      await group(s, "Sales", null, "income");
      const other = await s.company("b");
      await s.member(other, a.user.id, "Owner");
      await s.as(a.user.id, other);
      expect(await s.kg(GROUP, ["Sales", null, "income"])).toBe("OK");
    });
  });

  it("rename and move work; cycles, class changes and over-deep nesting are refused", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const a = await group(s, "A", null, "asset");
      const b = await group(s, "B", a, null);
      const c = await group(s, "C", b, null);
      const other = await group(s, "Other", null, "asset");
      const liab = await group(s, "Liab", null, "liability");
      const update = "SELECT app.update_account_group($1,$2,$3)";

      expect(await s.kg(update, [c, "C renamed", b])).toBe("OK");
      expect(await s.kg(update, [c, "C renamed", other])).toBe("OK"); // moved to another branch
      expect(await s.kg(update, [a, "A", a])).toBe("kg_group_cycle"); // its own parent (the CHECK is the second layer)
      expect(await s.kg(update, [a, "A", b])).toBe("kg_group_cycle"); // under its own child
      expect(await s.kg(update, [a, "A", c])).toBe("OK"); // c is no longer a child of a
      expect(await s.kg(update, [other, "Other", a])).toBe("kg_group_cycle"); // a is now under c under other
      expect(await s.kg(update, [b, "B", liab])).toBe("kg_nature_mismatch");
      expect(await s.kg(update, [b, "Other", a])).toBe("kg_conflict"); // name taken (case-insensitive)
      expect(await s.kg(update, [b, "B", null])).toBe("OK"); // may become top-level
      expect(await s.kg(update, ["00000000-0000-4000-8000-000000000000", "x", null])).toBe("kg_not_found");

      // depth cap: a chain of 10 is fine, the 11th level is refused
      let parent = await group(s, "L1", null, "expense");
      for (let i = 2; i <= 10; i++) parent = await group(s, `L${i}`, parent, null);
      expect(await s.kg(GROUP, ["L11", parent, null])).toBe("kg_group_too_deep");
    });
  });

  it("deactivation needs an empty group; re-activation and creation need an active parent", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const top = await group(s, "Top", null, "asset");
      const sub = await group(s, "Sub", top, null);
      const ledger = (await s.one<{ id: string }>(LEDGER, [sub, "Cash box", null, null])).id;
      const setGroup = "SELECT app.set_account_group_active($1,$2)";
      const setLedger = "SELECT app.set_ledger_active($1,$2)";

      expect(await s.kg(setGroup, [sub, false])).toBe("kg_group_not_empty"); // active ledger inside
      expect(await s.kg(setGroup, [top, false])).toBe("kg_group_not_empty"); // active sub-group inside
      expect(await s.kg(setLedger, [ledger, false])).toBe("OK");
      expect(await s.kg(setGroup, [sub, false])).toBe("OK");
      expect(await s.kg(setGroup, [top, false])).toBe("OK");
      expect(await s.kg(GROUP, ["Late child", top, null])).toBe("kg_parent_inactive");
      expect(await s.kg(setGroup, [sub, true])).toBe("kg_parent_inactive");
      expect(await s.kg(setGroup, [top, true])).toBe("OK");
      expect(await s.kg(setGroup, [sub, true])).toBe("OK");
      expect(await s.kg(setGroup, [sub, null])).toBe("kg_invalid_status");
    });
  });
});

describe("ledgers", () => {
  it("create, edit and deactivate; code is optional, unique per company ignoring case, and shaped; no amount column exists", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const g = await group(s, "Cash-in-hand", null, "asset");
      const id = (await s.one<{ id: string }>(LEDGER, [g, "  Cash  ", " C-01 ", " main till "])).id;
      expect(await s.one("SELECT name, code, description, is_active FROM app.ledgers WHERE id = $1", [id])).toEqual({
        name: "Cash",
        code: "C-01",
        description: "main till",
        is_active: true,
      });
      expect(await s.kg(LEDGER, [g, "cash", null, null])).toBe("kg_conflict"); // name, ignoring case
      expect(await s.kg(LEDGER, [g, "Other", "c-01", null])).toBe("kg_conflict"); // code, ignoring case
      expect(await s.kg(LEDGER, [g, "No code", "", null])).toBe("OK"); // blank code = no code; several allowed
      expect(await s.kg(LEDGER, [g, "No code 2", null, null])).toBe("OK");
      expect(await s.kg(LEDGER, [g, "Bad code", "-x", null])).toBe("kg_invalid_code");
      expect(await s.kg(LEDGER, [g, "Bad code 2", "a b", null])).toBe("kg_invalid_code");
      expect(await s.kg(LEDGER, [g, "Bad code 3", "c".repeat(21), null])).toBe("kg_invalid_code");
      expect(await s.kg(LEDGER, [g, "Long", null, "d".repeat(201)])).toBe("kg_invalid_description");
      expect(await s.kg(LEDGER, [g, "", null, null])).toBe("kg_invalid_name");
      expect(await s.kg(LEDGER, ["00000000-0000-4000-8000-000000000000", "Nowhere", null, null])).toBe("kg_not_found");

      const update = "SELECT app.update_ledger($1,$2,$3,$4,$5)";
      expect(await s.kg(update, [id, g, "Petty cash", null, null])).toBe("OK");
      expect(await s.one("SELECT name, code, description FROM app.ledgers WHERE id = $1", [id])).toEqual({
        name: "Petty cash",
        code: null,
        description: null,
      });
      expect(await s.kg("SELECT app.set_ledger_active($1,false)", [id])).toBe("OK");

      // PROVISIONAL scope guard: nothing on a ledger can hold an amount (opening balances are Q-017).
      const columns = await s.q<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'ledgers'",
      );
      expect(columns.map((c) => c.column_name).sort()).toEqual(
        [
          "code",
          "company_id",
          "created_at",
          "created_by",
          "description",
          "group_id",
          "id",
          "is_active",
          "name",
          "party_kind",
        ].sort(),
      );
    });
  });

  it("a ledger needs an active group; may move only within the same class; re-activation needs an active group", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const assets = await group(s, "Assets", null, "asset");
      const more = await group(s, "More assets", null, "asset");
      const income = await group(s, "Income", null, "income");
      const inactive = await group(s, "Dormant", null, "asset");
      await s.one("SELECT app.set_account_group_active($1,false)", [inactive]);
      expect(await s.kg(LEDGER, [inactive, "Into dormant", null, null])).toBe("kg_group_inactive");

      const id = (await s.one<{ id: string }>(LEDGER, [assets, "Bank", null, null])).id;
      const update = "SELECT app.update_ledger($1,$2,$3,$4,$5)";
      expect(await s.kg(update, [id, more, "Bank", null, null])).toBe("OK");
      expect(await s.kg(update, [id, income, "Bank", null, null])).toBe("kg_nature_mismatch");
      expect(await s.kg(update, [id, inactive, "Bank", null, null])).toBe("kg_group_inactive");
      expect(await s.kg("SELECT app.set_ledger_active($1,false)", [id])).toBe("OK");
      await s.one("SELECT app.set_account_group_active($1,false)", [more]);
      expect(await s.kg("SELECT app.set_ledger_active($1,true)", [id])).toBe("kg_group_inactive");
    });
  });
});

describe("parties: a ledger can be marked as a customer or a supplier (D-054)", () => {
  it("the marker is set, changed and cleared; unknown kinds, other companies and non-managers are refused; it changes nothing else", async () => {
    await scenario(async (s) => {
      const a = await ownerOfNewCompany(s);
      const g = await group(s, "Sundry Debtors", null, "asset");
      const id = (await s.one<{ id: string }>(LEDGER, [g, "Mehta & Sons", null, null])).id;
      const kind = "SELECT app.set_ledger_party_kind($1,$2)";
      expect(await s.kg(kind, [id, "customer"])).toBe("OK");
      expect(
        (await s.one<{ party_kind: string }>("SELECT party_kind FROM app.ledgers WHERE id = $1", [id])).party_kind,
      ).toBe("customer");
      expect(await s.kg(kind, [id, "supplier"])).toBe("OK");
      expect(await s.kg(kind, [id, null])).toBe("OK");
      expect(
        (await s.one<{ party_kind: string | null }>("SELECT party_kind FROM app.ledgers WHERE id = $1", [id]))
          .party_kind,
      ).toBeNull();
      expect(await s.kg(kind, [id, "vendor"])).toBe("kg_invalid_party_kind");
      expect(await s.kg(kind, ["00000000-0000-4000-8000-000000000000", "customer"])).toBe("kg_not_found");

      const viewer = await s.user("v");
      await s.member(a.company, viewer.id, "Viewer");
      await s.as(viewer.id, a.company);
      expect(await s.kg(kind, [id, "customer"])).toBe("kg_forbidden");
      const b = await ownerOfNewCompany(s);
      expect(await s.kg(kind, [id, "customer"])).toBe("kg_not_found");
      expect(b.company).not.toBe(a.company);
    });
  });
});

describe("tenant isolation and permissions", () => {
  it("one company never sees or touches another company's groups and ledgers", async () => {
    await scenario(async (s) => {
      const a = await ownerOfNewCompany(s);
      const ga = await group(s, "A-only group", null, "asset");
      const la = (await s.one<{ id: string }>(LEDGER, [ga, "A-only ledger", null, null])).id;

      await ownerOfNewCompany(s); // company B's Owner is now the acting user
      const gb = await group(s, "B group", null, "asset");
      expect(await s.q("SELECT 1 FROM app.account_groups WHERE id = $1", [ga])).toHaveLength(0);
      expect(await s.q("SELECT 1 FROM app.ledgers WHERE id = $1", [la])).toHaveLength(0);
      expect(await s.kg(LEDGER, [ga, "Cross", null, null])).toBe("kg_not_found");
      expect(await s.kg(GROUP, ["Cross child", ga, null])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.update_account_group($1,'x',NULL)", [ga])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.update_ledger($1,$2,'x',NULL,NULL)", [la, gb])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.set_ledger_active($1,false)", [la])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.set_account_group_active($1,false)", [ga])).toBe("kg_not_found");

      // company A still has exactly what it made
      await s.as(a.user.id, a.company);
      expect(await s.q("SELECT 1 FROM app.account_groups")).toHaveLength(1);
      expect(await s.q("SELECT 1 FROM app.ledgers WHERE is_active")).toHaveLength(1);
    });
  });

  it("a ledger cannot be pointed at a group of another company even by direct SQL (composite foreign key)", async () => {
    await scenario(async (s) => {
      const a = await ownerOfNewCompany(s);
      const ga = await group(s, "Group A", null, "asset");
      const b = await s.company("b");
      await s.admin({ triggers: true });
      // the guard trigger refuses first; the composite foreign key (company_id, group_id) is the second layer
      expect(await s.kg("INSERT INTO app.ledgers (company_id, group_id, name) VALUES ($1,$2,'sneaky')", [b, ga])).toBe(
        "kg_not_found",
      );
      expect(a.company).not.toBe(b);
    });
  });

  it("read needs accounts.view, write needs accounts.manage; roles behave as the provisional matrix says", async () => {
    await scenario(async (s) => {
      const owner = await ownerOfNewCompany(s);
      const g = await group(s, "Readable", null, "asset");
      await s.one(LEDGER, [g, "Readable ledger", null, null]);

      const expected: Record<string, { read: boolean; manage: boolean }> = {
        Owner: { read: true, manage: true },
        Admin: { read: true, manage: true },
        Accountant: { read: true, manage: true },
        "Data Entry": { read: true, manage: false },
        Viewer: { read: true, manage: false },
        Auditor: { read: true, manage: false },
      };
      for (const [role, want] of Object.entries(expected)) {
        const person = await s.user(role.replace(/\W/g, ""));
        await s.member(owner.company, person.id, role);
        await s.as(person.id, owner.company);
        expect((await s.q("SELECT 1 FROM app.account_groups")).length > 0, `${role} reads groups`).toBe(want.read);
        expect((await s.q("SELECT 1 FROM app.ledgers")).length > 0, `${role} reads ledgers`).toBe(want.read);
        expect(await s.kg(GROUP, [`by ${role}`, null, "asset"]), `${role} creates a group`).toBe(
          want.manage ? "OK" : "kg_forbidden",
        );
        expect(await s.kg(LEDGER, [g, `by ${role}`, null, null]), `${role} creates a ledger`).toBe(
          want.manage ? "OK" : "kg_forbidden",
        );
      }
    });
  });

  it("an outsider, a suspended member and a custom role without accounts.view see nothing and write nothing", async () => {
    await scenario(async (s) => {
      const owner = await ownerOfNewCompany(s);
      const g = await group(s, "Private", null, "asset");

      const outsider = await s.user("o");
      await s.as(outsider.id, owner.company);
      expect(await s.q("SELECT 1 FROM app.account_groups")).toHaveLength(0);
      expect(await s.kg(GROUP, ["x", null, "asset"])).toBe("kg_forbidden");

      const suspended = await s.user("s");
      await s.member(owner.company, suspended.id, "Owner", "suspended");
      await s.as(suspended.id, owner.company);
      expect(await s.q("SELECT 1 FROM app.account_groups")).toHaveLength(0);
      expect(await s.kg(LEDGER, [g, "x", null, null])).toBe("kg_forbidden");

      const role = await s.customRole(owner.company, "Staff", ["company.view"]);
      const staff = await s.user("t");
      await s.member(owner.company, staff.id, role);
      await s.as(staff.id, owner.company);
      expect(await s.q("SELECT 1 FROM app.account_groups")).toHaveLength(0);
      expect(await s.kg(GROUP, ["x", null, "asset"])).toBe("kg_forbidden");

      await s.as(undefined, owner.company);
      expect(await s.kg(GROUP, ["x", null, "asset"])).toBe("kg_not_authenticated");
    });
  });
});

describe("database-level protections (no deletion, no direct writes, immutable columns, audit)", () => {
  it("app_runtime cannot write the tables directly: only the functions can", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const g = await group(s, "G", null, "asset");
      expect(
        await s.kg(
          "INSERT INTO app.account_groups (company_id, name, nature) VALUES (app.current_company_id(), 'x', 'asset')",
        ),
      ).toBe("42501");
      expect(await s.kg("UPDATE app.account_groups SET name = 'hacked' WHERE id = $1", [g])).toBe("42501");
      expect(await s.kg("DELETE FROM app.account_groups WHERE id = $1", [g])).toBe("42501");
      expect(
        await s.kg("INSERT INTO app.ledgers (company_id, group_id, name) VALUES (app.current_company_id(), $1, 'x')", [
          g,
        ]),
      ).toBe("42501");
    });
  });

  it("nothing is ever deleted or truncated, not even by the owner or a superuser with triggers on", async () => {
    await scenario(async (s) => {
      await ownerOfNewCompany(s);
      const g = await group(s, "Keep", null, "asset");
      const l = (await s.one<{ id: string }>(LEDGER, [g, "Keep too", null, null])).id;
      await s.admin({ triggers: true });
      expect(await s.kg("DELETE FROM app.ledgers WHERE id = $1", [l])).toBe("kg_no_delete");
      expect(await s.kg("DELETE FROM app.account_groups WHERE id = $1", [g])).toBe("kg_no_delete");
      expect(await s.kg("TRUNCATE app.ledgers CASCADE")).toBe("kg_no_delete");
      expect(await s.kg("TRUNCATE app.account_groups CASCADE")).toBe("kg_no_delete");
      expect(await s.q("SELECT 1 FROM app.ledgers WHERE id = $1", [l])).toHaveLength(1);
    });
  });

  it("class, system flag, company and id never change; a system group cannot be renamed, moved or deactivated", async () => {
    await scenario(async (s) => {
      const { user, company } = await ownerOfNewCompany(s);
      const a = await group(s, "Alpha", null, "asset");
      const b = await group(s, "Beta", null, "asset");
      await s.admin({ triggers: true });
      expect(await s.kg("UPDATE app.account_groups SET nature = 'income' WHERE id = $1", [a])).toBe("kg_immutable");
      expect(await s.kg("UPDATE app.account_groups SET is_system = true WHERE id = $1", [a])).toBe("kg_immutable");
      expect(await s.kg("UPDATE app.account_groups SET company_id = gen_random_uuid() WHERE id = $1", [a])).toBe(
        "kg_immutable",
      );
      // flag one as system (setup bypasses triggers), then the guard protects it
      await s.admin();
      await s.q("UPDATE app.account_groups SET is_system = true WHERE id = $1", [a]);
      await s.admin({ triggers: true });
      expect(await s.kg("UPDATE app.account_groups SET name = 'Renamed' WHERE id = $1", [a])).toBe(
        "kg_system_protected",
      );
      expect(await s.kg("UPDATE app.account_groups SET parent_id = $2 WHERE id = $1", [a, b])).toBe(
        "kg_system_protected",
      );
      expect(await s.kg("UPDATE app.account_groups SET is_active = false WHERE id = $1", [a])).toBe(
        "kg_system_protected",
      );
      // but a user can still add sub-groups and ledgers under a system group
      await s.as(user.id, company);
      expect(await s.kg(GROUP, ["Under system", a, null])).toBe("OK");
      expect(await s.kg(LEDGER, [a, "In system group", null, null])).toBe("OK");
    });
  });

  it("every change is captured in the audit log with the acting user and company", async () => {
    await scenario(async (s) => {
      const { user, company } = await ownerOfNewCompany(s);
      const g = await group(s, "Audited group", null, "asset");
      const l = (await s.one<{ id: string }>(LEDGER, [g, "Audited ledger", null, null])).id;
      await s.one("SELECT app.update_ledger($1,$2,'Audited ledger 2',NULL,NULL)", [l, g]);
      await s.one("SELECT app.set_ledger_active($1,false)", [l]);
      await s.admin();
      const rows = await s.q<{ entity_type: string; action: string; actor_user_id: string; company_id: string }>(
        `SELECT entity_type, action, actor_user_id, company_id FROM app.audit_log
          WHERE entity_type IN ('account_groups','ledgers') AND company_id = $1 ORDER BY id`,
        [company],
      );
      expect(rows.map((r) => `${r.entity_type}:${r.action}`)).toEqual([
        "account_groups:insert",
        "ledgers:insert",
        "ledgers:update",
        "ledgers:update",
      ]);
      expect(rows.every((r) => r.actor_user_id === user.id)).toBe(true);
    });
  });
});
