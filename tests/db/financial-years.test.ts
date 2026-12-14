/**
 * Financial years (AC-5; D-042; INV-08 structure). Real PostgreSQL. States open/locked only (Q-005 owns `closed`).
 */
import { describe, expect, it } from "vitest";
import { connect, createFixture, scenario, setContext, uuid, withClient } from "./support/db";

const FY = "SELECT app.create_financial_year($1,$2,$3)";

describe("app.create_financial_year (AC-5)", () => {
  it("creates a year for the current company; created_by and the audit row come from the context", async () => {
    await scenario(async (s) => {
      const owner = await s.user();
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.as(owner.id, co);
      const { id } = await s.one<{ id: string }>("SELECT app.create_financial_year($1,$2,$3) AS id", [
        "  2026-27 ",
        "2026-04-01",
        "2027-03-31",
      ]);
      const [fy] = await s.q<Record<string, unknown>>(
        "SELECT label, start_date::text AS s, end_date::text AS e, status, created_by FROM app.financial_years WHERE id = $1",
        [id],
      );
      expect(fy).toEqual({ label: "2026-27", s: "2026-04-01", e: "2027-03-31", status: "open", created_by: owner.id });
      await s.admin();
      const [a] = await s.q<{ action: string; company_id: string }>(
        "SELECT action, company_id FROM app.audit_log WHERE entity_type = 'financial_years' AND entity_id = $1",
        [id],
      );
      expect(a).toEqual({ action: "insert", company_id: co });
    });
  });

  it("the first year may be any length within the sanity limit (not a statutory rule): a short and an 18-month year are fine", async () => {
    await scenario(async (s) => {
      const owner = await s.user();
      const [a, b] = [await s.company(), await s.company()];
      await s.member(a, owner.id, "Owner");
      await s.member(b, owner.id, "Owner");
      await s.as(owner.id, a);
      expect(await s.kg(FY, ["short", "2026-10-01", "2027-03-31"])).toBe("OK");
      await s.as(owner.id, b);
      expect(await s.kg(FY, ["18 months", "2026-01-01", "2027-06-30"])).toBe("OK");
    });
  });

  it("years of one company never overlap (even by one day); adjacent years and other companies are fine", async () => {
    await scenario(async (s) => {
      const owner = await s.user();
      const [a, b] = [await s.company("a"), await s.company("b")];
      await s.member(a, owner.id, "Owner");
      await s.member(b, owner.id, "Owner");
      await s.as(owner.id, a);
      expect(await s.kg(FY, ["2026-27", "2026-04-01", "2027-03-31"])).toBe("OK");
      expect(await s.kg(FY, ["overlap by a day", "2027-03-31", "2028-03-30"])).toBe("kg_fy_overlap");
      expect(await s.kg(FY, ["inside", "2026-06-01", "2026-06-30"])).toBe("kg_fy_overlap");
      expect(await s.kg(FY, ["enclosing", "2026-01-01", "2027-12-31"])).toBe("kg_fy_overlap");
      expect(await s.kg(FY, ["2027-28", "2027-04-01", "2028-03-31"])).toBe("OK"); // adjacent
      expect(await s.kg(FY, ["2026-27", "2020-04-01", "2021-03-31"])).toBe("kg_conflict"); // duplicate label
      await s.as(owner.id, b);
      expect(await s.kg(FY, ["2026-27", "2026-04-01", "2027-03-31"])).toBe("OK"); // another company, same dates
    });
  });

  it.each([
    ["end before start", "x", "2027-03-31", "2026-04-01", "kg_invalid_dates"],
    ["end equals start", "x", "2026-04-01", "2026-04-01", "kg_invalid_dates"],
    ["longer than 732 days (typo guard)", "x", "2026-01-01", "2028-01-04", "kg_invalid_dates"],
    ["before 2000", "x", "1999-04-01", "2000-03-31", "kg_invalid_dates"],
    ["after 2100", "x", "2100-04-01", "2101-03-31", "kg_invalid_dates"],
    ["missing dates", "x", null, null, "kg_invalid_dates"],
    ["blank label", "   ", "2026-04-01", "2027-03-31", "kg_invalid_label"],
    ["31-character label", "l".repeat(31), "2026-04-01", "2027-03-31", "kg_invalid_label"],
    [
      "control character in the label",
      "a\u0000b".replace("\u0000", "\u0007"),
      "2026-04-01",
      "2027-03-31",
      "kg_invalid_label",
    ],
  ])("validates: %s", async (_label, label, start, end, token) => {
    await scenario(async (s) => {
      const owner = await s.user();
      const co = await s.company();
      await s.member(co, owner.id, "Owner");
      await s.as(owner.id, co);
      expect(await s.kg(FY, [label, start, end])).toBe(token);
    });
  });

  it("needs fy.manage: Accountant, Viewer, Data Entry, Auditor and a forged company context are refused", async () => {
    await scenario(async (s) => {
      const co = await s.company();
      const outsider = await s.user();
      for (const role of ["Accountant", "Viewer", "Data Entry", "Auditor"]) {
        const u = await s.user();
        await s.member(co, u.id, role);
        await s.as(u.id, co);
        expect(await s.kg(FY, [role, "2026-04-01", "2027-03-31"]), role).toBe("kg_forbidden");
      }
      await s.as(outsider.id, co);
      expect(await s.kg(FY, ["x", "2026-04-01", "2027-03-31"])).toBe("kg_forbidden");
    });
  });

  it("two CONCURRENT overlapping creations cannot both succeed (real committed transactions)", async () => {
    const f = await createFixture();
    try {
      // make userA hold fy.manage in company X through the fixture's all-permission role (already the case)
      const attempt = async (label: string, start: string, end: string) => {
        const c = await connect("runtime");
        try {
          await c.query("BEGIN");
          await setContext(c, { userId: f.userA, companyId: f.companyX });
          await c.query(FY, [label, start, end]);
          await new Promise((r) => setTimeout(r, 300));
          await c.query("COMMIT");
          return "OK";
        } catch (error) {
          await c.query("ROLLBACK").catch(() => undefined);
          return /kg_fy_overlap/.test((error as Error).message) ? "kg_fy_overlap" : (error as Error).message;
        } finally {
          await c.end();
        }
      };
      const results = await Promise.all([
        attempt("one", "2026-04-01", "2027-03-31"),
        attempt("two", "2026-10-01", "2027-09-30"),
      ]);
      expect([...results].sort()).toEqual(["OK", "kg_fy_overlap"]);
    } finally {
      await f.cleanup();
    }
  });
});

describe("app.set_financial_year_status (AC-5)", () => {
  async function setup(s: Parameters<Parameters<typeof scenario>[0]>[0]) {
    const [owner, admin] = [await s.user(), await s.user()];
    const co = await s.company();
    await s.member(co, owner.id, "Owner");
    await s.member(co, admin.id, "Admin");
    await s.as(owner.id, co);
    const { id } = await s.one<{ id: string }>(
      "SELECT app.create_financial_year('2026-27','2026-04-01','2027-03-31') AS id",
    );
    return { owner, admin, co, id };
  }

  it("lock needs fy.manage; re-opening needs fy.unlock AND a written reason; both are audited with who/when/why", async () => {
    await scenario(async (s) => {
      const { owner, admin, co, id } = await setup(s);
      await s.as(admin.id, co);
      expect(await s.kg("SELECT app.set_financial_year_status($1,'locked',NULL)", [id])).toBe("OK"); // Admin may lock
      expect(
        await s.kg("SELECT app.set_financial_year_status($1,'open','because I want to reopen this year now')", [id]),
      ).toBe("kg_forbidden"); // not unlock
      await s.as(owner.id, co);
      expect(await s.kg("SELECT app.set_financial_year_status($1,'open',NULL)", [id])).toBe("kg_reason_required");
      expect(await s.kg("SELECT app.set_financial_year_status($1,'open','abc')", [id])).toBe("kg_reason_required"); // too short
      // CA-04 (owner-confirmed register, 2026-12-01): at least 30 characters; 29 is refused, exactly 30 is accepted
      expect(await s.kg("SELECT app.set_financial_year_status($1,'open',$2)", [id, "x".repeat(29)])).toBe(
        "kg_reason_required",
      );
      expect(await s.kg("SELECT app.set_financial_year_status($1,'open',$2)", [id, "y".repeat(30)])).toBe("OK");
      expect(await s.kg("SELECT app.set_financial_year_status($1,'locked',NULL)", [id])).toBe("OK"); // lock again for the cases below
      expect(await s.kg("SELECT app.set_financial_year_status($1,'open',$2)", [id, "r".repeat(501)])).toBe(
        "kg_invalid_reason",
      );
      expect(
        await s.kg("SELECT app.set_financial_year_status($1,'open','Correcting an omitted entry in the books')", [id]),
      ).toBe("OK");
      const [fy] = await s.q<{ status: string; status_reason: string; status_changed_by: string; has_at: boolean }>(
        "SELECT status, status_reason, status_changed_by, status_changed_at IS NOT NULL AS has_at FROM app.financial_years WHERE id = $1",
        [id],
      );
      expect(fy).toEqual({
        status: "open",
        status_reason: "Correcting an omitted entry in the books",
        status_changed_by: owner.id,
        has_at: true,
      });
      await s.admin();
      const acts = await s.q<{ action: string; after: { status: string } }>(
        "SELECT action, after FROM app.audit_log WHERE entity_type='financial_years' AND entity_id = $1 ORDER BY id",
        [id],
      );
      // insert, lock, re-open (the exactly-30-character reason), lock again, re-open (the final reason)
      expect(acts.map((a) => `${a.action}:${a.after.status}`)).toEqual([
        "insert:open",
        "update:locked",
        "update:open",
        "update:locked",
        "update:open",
      ]);
    });
  });

  it("setting the current state again is a no-op (nothing audited); invalid status, unknown id and another company's year are refused", async () => {
    await scenario(async (s) => {
      const { owner, co, id } = await setup(s);
      const other = await s.company();
      await s.member(other, owner.id, "Owner");
      await s.as(owner.id, other);
      const { id: foreign } = await s.one<{ id: string }>(
        "SELECT app.create_financial_year('2026-27','2026-04-01','2027-03-31') AS id",
      );
      await s.as(owner.id, co);
      expect(
        await s.kg("SELECT app.set_financial_year_status($1,'open','still open now, nothing to re-open here')", [id]),
      ).toBe("OK");
      expect(await s.kg("SELECT app.set_financial_year_status($1,'closed',NULL)", [id])).toBe("kg_invalid_status"); // Q-005 owns `closed`
      expect(await s.kg("SELECT app.set_financial_year_status($1,'locked',NULL)", [uuid()])).toBe("kg_not_found");
      expect(await s.kg("SELECT app.set_financial_year_status($1,'locked',NULL)", [foreign])).toBe("kg_not_found");
      await s.admin();
      const { n } = await s.one<{ n: number }>(
        "SELECT count(*)::int AS n FROM app.audit_log WHERE entity_type='financial_years' AND entity_id = $1",
        [id],
      );
      expect(n).toBe(1); // only the insert
    });
  });

  it("dates, label and company of a year cannot be changed by any application path (immutable)", async () => {
    await scenario(async (s) => {
      const { owner, co, id } = await setup(s);
      await s.as(owner.id, co);
      expect(await s.kg("UPDATE app.financial_years SET end_date = '2030-01-01' WHERE id = $1", [id])).toBe("42501");
      await s.admin();
      await s.c.query("SET LOCAL ROLE app_definer");
      expect(await s.kg("UPDATE app.financial_years SET end_date = '2030-01-01' WHERE id = $1", [id])).toBe("42501");
      expect(await s.kg("UPDATE app.financial_years SET label = 'changed' WHERE id = $1", [id])).toBe("42501");
      expect(await s.kg("DELETE FROM app.financial_years WHERE id = $1", [id])).toBe("42501");
    });
  });
});

describe("who can see financial years", () => {
  it("fy.view in the CURRENT company only: Viewer/Accountant/Data Entry/Auditor yes; a role without it, another company and no context no", async () => {
    await scenario(async (s) => {
      const owner = await s.user();
      const [co, other] = [await s.company("a"), await s.company("b")];
      await s.member(co, owner.id, "Owner");
      await s.member(other, owner.id, "Owner");
      await s.as(owner.id, co);
      await s.q("SELECT app.create_financial_year('mine','2026-04-01','2027-03-31')");
      await s.as(owner.id, other);
      await s.q("SELECT app.create_financial_year('theirs','2026-04-01','2027-03-31')");
      const blind = await s.user();
      await s.member(co, blind.id, await s.customRole(co, "NoFy", ["company.view"]));
      const labels = async (user: string | undefined, company?: string) => {
        await s.as(user, company);
        return (await s.q<{ label: string }>("SELECT label FROM app.financial_years")).map((r) => r.label);
      };
      for (const role of ["Viewer", "Accountant", "Data Entry", "Auditor"]) {
        const u = await s.user();
        await s.member(co, u.id, role);
        expect(await labels(u.id, co), role).toEqual(["mine"]);
      }
      expect(await labels(blind.id, co)).toEqual([]);
      expect(await labels(owner.id)).toEqual([]);
      expect(await labels(undefined, co)).toEqual([]);
      expect(await labels(blind.id, other)).toEqual([]); // forged context for a company they are not in
    });
  });
});

describe("withClient sanity", () => {
  it("the exclusion constraint exists and uses btree_gist (installed by the bootstrap, not by the migration)", async () => {
    await withClient("admin", async (c) => {
      const { rows } = await c.query(
        "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'financial_years_no_overlap'",
      );
      expect(rows[0].def).toMatch(
        /EXCLUDE USING gist \(company_id WITH =, daterange\(start_date, end_date, '\[\]'::text\) WITH &&\)/,
      );
      const ext = await c.query(
        "SELECT extname, extnamespace::regnamespace::text AS ns FROM pg_extension WHERE extname='btree_gist'",
      );
      expect(ext.rows).toEqual([{ extname: "btree_gist", ns: "extensions" }]);
    });
  });
});
