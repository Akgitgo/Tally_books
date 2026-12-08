/**
 * The whole-company export (src/modules/company-export, workstream G, D-063) against the REAL PostgreSQL through
 * withTenant and the real Prisma client: who may take the copy, that every file holds exactly the company's rows (counts
 * equal the database), that drafts are marked, that the trial balance in the file is the report's, that the download is
 * recorded as the application event `audit.exported` (counts only, no data), that no e-mail address or user id is in the
 * bundle, and that another company's data never appears. The copy is for safekeeping: these tests make no statement of
 * legal compliance and do not test a restore (the application cannot restore from it).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { issueVerifiedUser as issueRaw, type VerifiedUser } from "../../src/lib/auth/verified-user.server";
import { toCsv } from "../../src/lib/csv";
import { disconnectPrismaForTests } from "../../src/lib/db/client.server";
import { resetServerEnvForTests } from "../../src/lib/env.server";
import { Money } from "../../src/lib/money";
import { createGroup, createLedger } from "../../src/modules/accounts";
import { loadYearRetentions, setAuditReportDate } from "../../src/modules/audit";
import {
  exportCompany,
  getExportPage,
  NOT_INCLUDED,
  SAFEKEEPING_SENTENCE,
  type ExportOutcome,
} from "../../src/modules/company-export";
import { exceedsRowCap, type Fingerprint } from "../../src/modules/company-export/read";
import { crc32 } from "../../src/modules/company-export/zip";
import { createCompany } from "../../src/modules/companies";
import { createFinancialYear, setFinancialYearStatus } from "../../src/modules/financial-years";
import { saveAndPostInvoice, saveInvoiceDraft } from "../../src/modules/invoices";
import { createCustomRole } from "../../src/modules/members";
import { saveOpeningBalances } from "../../src/modules/opening-balances";
import { createParty } from "../../src/modules/parties";
import { getTrialBalance, trialBalanceCsv } from "../../src/modules/reports";
import { createItem, createStockLedgers, saveAndPostAdjustment } from "../../src/modules/stock";
import { reverseVoucher, saveAndPost, saveDraft } from "../../src/modules/vouchers";
import { localUrl } from "../../scripts/db/lib.mjs";
import { mintToken, uuid, withClient } from "./support/db";

const issue = (f: { id: string; email: string | null; emailConfirmed: boolean }) =>
  issueRaw({ ...f, accessToken: mintToken({ sub: f.id }) });

const tag = uuid().slice(0, 8);
const ids = { users: [] as string[], companies: [] as string[] };
const people = new Map<string, { id: string; email: string; name: string }>();
const make = async (label: string, fullName: string): Promise<VerifiedUser> => {
  const id = uuid();
  const email = `${label}-${tag}@example.test`;
  await withClient("admin", async (c) => {
    await c.query("SET session_replication_role = replica");
    await c.query("INSERT INTO app.users (id, email, full_name) VALUES ($1,$2,$3)", [id, email, fullName]);
  });
  ids.users.push(id);
  people.set(label, { id, email, name: fullName });
  return issue({ id, email, emailConfirmed: true });
};

const unwrap = <T>(r: { ok: true; value: T } | { ok: false; token: string }): T => {
  if (!r.ok) throw new Error(`expected ok, got ${r.token}`);
  return r.value;
};

/* ---------------------------------------------------------------------------------------------------------- */
/* Tiny independent readers for the bundle (written from the formats, not from the writer)                      */
/* ---------------------------------------------------------------------------------------------------------- */

function readZip(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
  const total = view.getUint16(zip.length - 22 + 10, true);
  let at = view.getUint32(zip.length - 22 + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < total; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength;
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const data = zip.subarray(start, start + size);
    expect(crc32(data), name).toBe(crc);
    out.set(name, data);
  }
  return out;
}

/** RFC 4180 reader: quotes, doubled quotes, line breaks inside a quoted cell; CRLF row ends; the byte-order mark is dropped. */
function parseCsv(csv: string): string[][] {
  const s = csv.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\r") continue;
    else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  expect(quoted, "an unterminated quote").toBe(false);
  expect(field + row.join(""), "text after the last row end").toBe("");
  return rows;
}

// ignoreBOM: keep the byte-order mark in the text, so a file can be compared character for character
const text = (data: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(data);
const sha = async (data: Uint8Array): Promise<string> =>
  Buffer.from(await crypto.subtle.digest("SHA-256", data as BufferSource)).toString("hex");

interface Bundle {
  outcome: Extract<ExportOutcome, { kind: "ready" }>;
  files: Map<string, Uint8Array>;
  csv: (name: string) => string[][];
  everything: string;
}

function toBundle(outcome: ExportOutcome | null): Bundle {
  if (outcome?.kind !== "ready") throw new Error(`expected a ready export, got ${outcome?.kind ?? "null"}`);
  const zip = new Uint8Array(outcome.size);
  let at = 0;
  for (const part of outcome.parts) {
    zip.set(part, at);
    at += part.length;
  }
  expect(at).toBe(outcome.size);
  const files = readZip(zip);
  return {
    outcome,
    files,
    csv: (name) => {
      const data = files.get(name);
      if (!data) throw new Error(`no ${name} in the bundle`);
      return parseCsv(text(data));
    },
    everything: [...files.values()].map(text).join("\n"),
  };
}

const count = async (table: string, company: string): Promise<number> =>
  withClient("admin", async (c) =>
    Number((await c.query(`SELECT count(*) FROM app.${table} WHERE company_id = $1`, [company])).rows[0].count),
  );

/* ---------------------------------------------------------------------------------------------------------- */
/* Fixture                                                                                                      */
/* ---------------------------------------------------------------------------------------------------------- */

let owner: VerifiedUser,
  admin: VerifiedUser,
  auditor: VerifiedUser,
  viewer: VerifiedUser,
  dataEntry: VerifiedUser,
  auditOnly: VerifiedUser,
  outsider: VerifiedUser,
  otherOwner: VerifiedUser;
let co: string, otherCo: string;
let fyOld: string, fyNew: string;
let draftJournalId: string, draftInvoiceId: string, paymentId: string, reversalId: string, saleId: string;
const FORMULA = '=HYPERLINK("http://evil.example","click")';
const OTHER_SECRET = `OTHER-SECRET-${tag}`;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", localUrl("app_runtime"));
  vi.stubEnv("AUTH_API_URL", "http://127.0.0.1:54321");
  resetServerEnvForTests();
  [owner, admin, auditor, viewer, dataEntry, auditOnly, outsider, otherOwner] = [
    await make("owner", "Vera Owner"),
    await make("admin", "Arun Admin"),
    await make("auditor", "Asha Auditor"),
    await make("viewer", "Vik Viewer"),
    await make("clerk", "Dev Clerk"),
    await make("auditonly", "Ola Auditonly"),
    await make("outsider", "Olive Outsider"),
    await make("other", "Otto Other"),
  ];
  co = unwrap(await createCompany(owner, { name: `Export Co ${tag}`, fyStartMonth: 4 }));
  otherCo = unwrap(await createCompany(otherOwner, { name: `Other Co ${tag}`, fyStartMonth: 4 }));
  ids.companies.push(co, otherCo);

  const roles = await withClient(
    "admin",
    async (c) => (await c.query("SELECT id, name FROM app.roles WHERE company_id IS NULL")).rows,
  );
  const roleId = (name: string): string => roles.find((r) => r.name === name).id;
  const auditOnlyRole = unwrap(await createCustomRole(owner, co, { name: "Audit only", permissions: ["audit.view"] }));
  for (const [u, role] of [
    [admin, roleId("Admin")],
    [auditor, roleId("Auditor")],
    [viewer, roleId("Viewer")],
    [dataEntry, roleId("Data Entry")],
    [auditOnly, auditOnlyRole],
  ] as const) {
    await withClient("admin", async (c) => {
      await c.query("SET session_replication_role = replica");
      await c.query("INSERT INTO app.memberships (company_id, user_id, role_id, status) VALUES ($1,$2,$3,'active')", [
        co,
        u.id,
        role,
      ]);
    });
  }

  // two years: the older one is locked and has its audit report date recorded
  fyOld = unwrap(
    await createFinancialYear(owner, co, { label: "2025-26", startDate: "2025-04-01", endDate: "2026-03-31" }),
  );
  fyNew = unwrap(
    await createFinancialYear(owner, co, { label: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" }),
  );
  unwrap(await setFinancialYearStatus(owner, co, fyOld, "locked", "Closed for the test"));
  unwrap(await setAuditReportDate(owner, co, fyOld, "2026-06-30"));

  // the chart, a customer and a supplier, the stock ledgers and two items
  const assets = unwrap(await createGroup(owner, co, { name: "Assets", nature: "asset" }));
  const liabilities = unwrap(await createGroup(owner, co, { name: "Capital", nature: "liability" }));
  const income = unwrap(await createGroup(owner, co, { name: "Income", nature: "income" }));
  const expenses = unwrap(await createGroup(owner, co, { name: "Expenses", nature: "expense" }));
  const cash = unwrap(await createLedger(owner, co, { groupId: assets, name: "Cash" }));
  const capital = unwrap(await createLedger(owner, co, { groupId: liabilities, name: "Owner capital" }));
  const rent = unwrap(await createLedger(owner, co, { groupId: expenses, name: "Rent" }));
  const sales = unwrap(await createLedger(owner, co, { groupId: income, name: "Sales" }));
  const customer = unwrap(await createParty(owner, co, { kind: "customer", name: "Alpha Traders", groupId: assets }));
  const supplier = unwrap(await createParty(owner, co, { kind: "supplier", name: "Vendor Supplies", groupId: assets }));
  unwrap(
    await createStockLedgers(owner, co, {
      inventoryGroupId: assets,
      cogsGroupId: expenses,
      adjustmentGroupId: expenses,
    }),
  );
  const rod = unwrap(await createItem(owner, co, { name: "Steel rod", code: "SR-10", unit: "kg", saleRate: "130" }));
  unwrap(await createItem(owner, co, { name: "Bolt", unit: "pcs" }));

  // opening balances (an ordinary posted journal), stock in, a purchase bill, a sale, a payment and its reversal
  unwrap(
    await saveOpeningBalances(owner, co, {
      intent: "post",
      yearId: fyNew,
      lines: [
        { ledgerId: cash, side: "debit", amount: "50000.00" },
        { ledgerId: capital, side: "credit", amount: "50000.00" },
      ],
      idempotencyKey: `open-${tag}-0001`,
    }),
  );
  unwrap(
    await saveAndPostAdjustment(owner, co, {
      date: "2026-04-10",
      narration: "",
      lines: [{ itemId: rod, direction: "in", quantity: "10", value: "1000.00", reason: "Opening stock" }],
    }),
  );
  unwrap(
    await saveAndPostInvoice(owner, co, {
      kind: "purchase",
      partyId: supplier,
      date: "2026-04-15",
      lines: [{ description: "Steel rod", quantity: "10", rate: "120", ledgerId: "", itemId: rod }],
    }),
  );
  saleId = unwrap(
    await saveAndPostInvoice(owner, co, {
      kind: "sales",
      partyId: customer,
      date: "2026-04-20",
      lines: [{ description: "Steel rod", quantity: "15", rate: "130", ledgerId: sales, itemId: rod }],
    }),
  ).id;
  draftInvoiceId = unwrap(
    await saveInvoiceDraft(owner, co, {
      kind: "sales",
      partyId: customer,
      date: "2026-05-02",
      lines: [{ description: "Draft widget", quantity: "2", rate: "50", ledgerId: sales }],
    }),
  );
  paymentId = unwrap(
    await saveAndPost(owner, co, {
      id: null,
      type: "payment",
      date: "2026-06-15",
      narration: "June rent, Shop 3",
      lines: [
        { ledgerId: rent, side: "debit", amount: "12345.50", narration: null },
        { ledgerId: cash, side: "credit", amount: "12345.50", narration: null },
      ],
      idempotencyKey: `export-${tag}-0001`,
    }),
  ).id;
  reversalId = unwrap(await reverseVoucher(owner, co, { id: paymentId, reason: "entered twice", date: "2026-06-16" }));
  draftJournalId = unwrap(
    await saveDraft(dataEntry, co, {
      id: null,
      type: "journal",
      date: "2026-07-01",
      narration: FORMULA,
      lines: [
        { ledgerId: rent, side: "debit", amount: "10.00", narration: "-5 float" },
        { ledgerId: cash, side: "credit", amount: "10.00", narration: null },
      ],
      idempotencyKey: `export-${tag}-0002`,
    }),
  );

  // another company with its own recognisable data: it must never appear in the first company's copy
  unwrap(
    await createFinancialYear(otherOwner, otherCo, {
      label: "2026-27",
      startDate: "2026-04-01",
      endDate: "2027-03-31",
    }),
  );
  const otherAssets = unwrap(await createGroup(otherOwner, otherCo, { name: "Assets", nature: "asset" }));
  const otherExpenses = unwrap(await createGroup(otherOwner, otherCo, { name: "Expenses", nature: "expense" }));
  const otherCash = unwrap(
    await createLedger(otherOwner, otherCo, { groupId: otherAssets, name: `OtherLedger-${tag}` }),
  );
  const otherCost = unwrap(await createLedger(otherOwner, otherCo, { groupId: otherExpenses, name: "Other costs" }));
  unwrap(await createItem(otherOwner, otherCo, { name: `OtherItem-${tag}`, unit: "pcs" }));
  unwrap(
    await saveAndPost(otherOwner, otherCo, {
      id: null,
      type: "payment",
      date: "2026-06-15",
      narration: OTHER_SECRET,
      lines: [
        { ledgerId: otherCost, side: "debit", amount: "999.00", narration: null },
        { ledgerId: otherCash, side: "credit", amount: "999.00", narration: null },
      ],
      idempotencyKey: `export-${tag}-0003`,
    }),
  );
});

afterAll(async () => {
  await disconnectPrismaForTests();
  await withClient("admin", async (c) => {
    await c.query("SET session_replication_role = replica"); // test cleanup only: the audit log is append-only otherwise
    const entity = [...ids.users, ...ids.companies];
    await c.query(
      "DELETE FROM app.audit_log WHERE company_id = ANY($1::uuid[]) OR actor_user_id = ANY($2::uuid[]) OR entity_id = ANY($3::text[])",
      [ids.companies, ids.users, entity],
    );
    for (const table of [
      "stock_layers",
      "stock_movements",
      "stock_positions",
      "stock_sequences",
      "stock_adjustment_lines",
      "stock_settings",
      "invoice_lines",
      "invoices",
      "invoice_settings",
      "items",
      "company_policies",
      "voucher_lines",
      "voucher_reversals",
      "voucher_sequences",
      "voucher_number_formats",
      "vouchers",
      "ledgers",
      "account_groups",
      "financial_years",
      "memberships",
    ]) {
      await c.query(`DELETE FROM app.${table} WHERE company_id = ANY($1::uuid[])`, [ids.companies]);
    }
    await c.query("DELETE FROM app.roles WHERE company_id = ANY($1::uuid[])", [ids.companies]);
    await c.query("DELETE FROM app.companies WHERE id = ANY($1::uuid[])", [ids.companies]);
    await c.query("DELETE FROM app.users WHERE id = ANY($1::uuid[])", [ids.users]);
  });
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

/* ---------------------------------------------------------------------------------------------------------- */

describe("who may take the copy", () => {
  it("an Owner, an Admin and an Auditor can; everyone else gets the same nothing", async () => {
    for (const person of [owner, admin, auditor]) {
      const outcome = await exportCompany(person, co);
      expect(outcome?.kind).toBe("ready");
      expect(await getExportPage(person, co)).not.toBeNull();
    }
    // a member without audit.view (Viewer, Data Entry), a member with audit.view but without the read permissions that
    // unlock every table (a copy with empty files would be misleading), a non-member, another company's id, a made-up id
    // and a malformed id: all the same `null` (the route turns it into the same 404)
    for (const [who, company] of [
      [viewer, co],
      [dataEntry, co],
      [auditOnly, co],
      [outsider, co],
      [otherOwner, co],
      [owner, otherCo],
      [owner, uuid()],
      [owner, "not-a-uuid"],
    ] as const) {
      expect(await exportCompany(who, company)).toBeNull();
      expect(await getExportPage(who, company)).toBeNull();
    }
  });

  it("a refused person leaves no event behind (nothing is recorded for a refusal)", async () => {
    const before = await count("audit_log", co);
    expect(await exportCompany(viewer, co)).toBeNull();
    expect(await exportCompany(outsider, co)).toBeNull();
    expect(await count("audit_log", co)).toBe(before);
  });
});

describe("the bundle", () => {
  let bundle: Bundle;
  let before: Record<string, number>;
  let auditBefore: number;

  it("is a valid ZIP with the README, the manifest and every CSV, named as the brief says", async () => {
    before = {
      vouchers: await count("vouchers", co),
      voucher_lines: await count("voucher_lines", co),
      invoices: await count("invoices", co),
      invoice_lines: await count("invoice_lines", co),
      items: await count("items", co),
      stock_movements: await count("stock_movements", co),
      stock_adjustment_lines: await count("stock_adjustment_lines", co),
      account_groups: await count("account_groups", co),
      ledgers: await count("ledgers", co),
      financial_years: await count("financial_years", co),
      memberships: await count("memberships", co),
    };
    auditBefore = await count("audit_log", co);
    bundle = toBundle(await exportCompany(owner, co));
    expect([...bundle.files.keys()]).toEqual([
      "README.txt",
      "manifest.json",
      "company.csv",
      "financial_years.csv",
      "ledger_groups.csv",
      "ledgers.csv",
      "parties.csv",
      "opening_balances.csv",
      "vouchers.csv",
      "voucher_lines.csv",
      "invoices.csv",
      "invoice_lines.csv",
      "items.csv",
      "stock_movements.csv",
      "stock_adjustment_lines.csv",
      "trial_balance_2025-26.csv",
      "trial_balance_2026-27.csv",
      "audit_log.csv",
      "members.csv",
    ]);
    expect(bundle.outcome.fileName).toMatch(/^khata-grid-export-co-[0-9a-f]{8}-\d{4}-\d{2}-\d{2}\.zip$/);
    const manifestDay = JSON.parse(text(bundle.files.get("manifest.json")!)).exported_at_ist.slice(0, 10);
    expect(bundle.outcome.fileName).toBe(`khata-grid-export-co-${tag}-${manifestDay}.zip`); // the India-time date of the export
    expect(bundle.outcome.files).toBe(bundle.files.size);
  });

  it("every file holds exactly the company's rows: the counts equal the database", () => {
    const rows = (name: string): number => bundle.csv(name).length - 1;
    expect(rows("vouchers.csv")).toBe(before.vouchers);
    expect(rows("voucher_lines.csv")).toBe(before.voucher_lines);
    expect(rows("invoices.csv")).toBe(before.invoices);
    expect(rows("invoice_lines.csv")).toBe(before.invoice_lines);
    expect(rows("items.csv")).toBe(before.items);
    expect(rows("stock_movements.csv")).toBe(before.stock_movements);
    expect(rows("stock_adjustment_lines.csv")).toBe(before.stock_adjustment_lines);
    expect(rows("ledger_groups.csv")).toBe(before.account_groups);
    expect(rows("ledgers.csv")).toBe(before.ledgers);
    expect(rows("financial_years.csv")).toBe(before.financial_years);
    expect(rows("members.csv")).toBe(before.memberships);
    expect(rows("parties.csv")).toBe(2); // the customer and the supplier
    // the audit trail: the whole history as it was BEFORE this export (the file does not contain its own event)
    expect(rows("audit_log.csv")).toBe(auditBefore);
    // sanity: the books are not empty, so the equalities above mean something
    expect(before.vouchers).toBeGreaterThanOrEqual(8);
    expect(before.stock_movements).toBeGreaterThanOrEqual(3);
    expect(auditBefore).toBeGreaterThan(30);
  });

  it("the manifest lists every file with the true row count, size and SHA-256, and says what the copy is and is not", async () => {
    const manifest = JSON.parse(text(bundle.files.get("manifest.json")!));
    expect(manifest.statement).toBe(SAFEKEEPING_SENTENCE);
    expect(manifest.company_name).toBe(`Export Co ${tag}`);
    expect(manifest.exported_at_ist).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/);
    expect(manifest.exported_at_utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(manifest.not_included).toEqual([...NOT_INCLUDED]);
    expect(manifest.not_included.join(" ")).toContain("GST data not included yet");
    expect(manifest.files.map((f: { name: string }) => f.name)).toEqual(
      [...bundle.files.keys()].filter((n) => n !== "manifest.json"),
    );
    for (const f of manifest.files as { name: string; rows: number | null; bytes: number; sha256: string }[]) {
      const data = bundle.files.get(f.name)!;
      expect(f.bytes, f.name).toBe(data.length);
      expect(f.sha256, f.name).toBe(await sha(data));
      if (f.name.endsWith(".csv")) expect(f.rows, f.name).toBe(parseCsv(text(data)).length - 1);
      else expect(f.rows).toBeNull();
    }
    expect(text(bundle.files.get("README.txt")!)).toContain(SAFEKEEPING_SENTENCE);
  });

  it("amounts and quantities are the stored decimal text, never rounded or reformatted", () => {
    const lines = bundle.csv("voucher_lines.csv");
    const head = lines[0]!;
    const debit = head.indexOf("Debit");
    const credit = head.indexOf("Credit");
    expect(lines.slice(1).some((r) => r[debit] === "12345.50" || r[credit] === "12345.50")).toBe(true);
    for (const r of lines.slice(1)) {
      expect(r[debit]).toMatch(/^\d+\.\d{2}$/);
      expect(r[credit]).toMatch(/^\d+\.\d{2}$/);
    }
    const moves = bundle.csv("stock_movements.csv");
    const qtyIn = moves[0]!.indexOf("Quantity in");
    for (const r of moves.slice(1)) expect(r[qtyIn]).toMatch(/^\d+\.\d{3}$/);
    const invoiceLines = bundle.csv("invoice_lines.csv");
    expect(invoiceLines[0]).toEqual(expect.arrayContaining(["Quantity", "Rate", "Amount"]));
    expect(invoiceLines.some((r) => r.includes("15.000") && r.includes("1950.00"))).toBe(true);
  });

  it("drafts are exported and marked as drafts; a typed formula is guarded; reversals and replacements are linked", () => {
    const vouchers = bundle.csv("vouchers.csv");
    const head = vouchers[0]!;
    const col = (name: string) => head.indexOf(name);
    const byId = new Map(vouchers.slice(1).map((r) => [r[col("Id")]!, r]));
    const draftJournal = byId.get(draftJournalId)!;
    expect(draftJournal[col("Status")]).toBe("draft");
    expect(draftJournal[col("Number")]).toBe(""); // a draft has no number yet
    expect(draftJournal[col("Narration")]).toBe(`'${FORMULA}`); // apostrophe-guarded, nothing else changed
    expect(draftJournal[col("Created by")]).toBe("Dev Clerk"); // a NAME, not an id or an e-mail address
    expect(byId.get(draftInvoiceId)![col("Status")]).toBe("draft");
    // the draft's lines are exported too, marked by the voucher status
    const lines = bundle.csv("voucher_lines.csv");
    const lh = lines[0]!;
    expect(lines.slice(1).filter((r) => r[lh.indexOf("Voucher id")] === draftJournalId)).toHaveLength(2);
    expect(
      lines.slice(1).find((r) => r[lh.indexOf("Voucher id")] === draftJournalId && r[lh.indexOf("Line")] === "1")![
        lh.indexOf("Line narration")
      ],
    ).toBe("'-5 float");
    // the invoice of the draft is in invoices.csv with its status
    const invoices = bundle.csv("invoices.csv");
    const ih = invoices[0]!;
    const draftInvoice = invoices.slice(1).find((r) => r[ih.indexOf("Voucher id")] === draftInvoiceId)!;
    expect(draftInvoice[ih.indexOf("Status")]).toBe("draft");
    // a reversal: the original says by which voucher it was reversed, the reversal says which one it reverses
    expect(byId.get(paymentId)![col("Reversed by voucher id")]).toBe(reversalId);
    expect(byId.get(paymentId)![col("Reversal reason")]).toBe("entered twice");
    expect(byId.get(paymentId)![col("Reversed by")]).toBe("Vera Owner");
    expect(byId.get(reversalId)![col("Reverses voucher id")]).toBe(paymentId);
    expect(byId.get(saleId)![col("Status")]).toBe("posted");
    expect(byId.get(saleId)![col("Posted by")]).toBe("Vera Owner");
  });

  it("includes the opening balances, the stock ledger and the company policies", () => {
    const opening = bundle.csv("opening_balances.csv");
    expect(opening.length - 1).toBe(2);
    expect(
      opening
        .slice(1)
        .map((r) => [
          r[opening[0]!.indexOf("Ledger")],
          r[opening[0]!.indexOf("Debit")],
          r[opening[0]!.indexOf("Credit")],
        ]),
    ).toEqual(
      expect.arrayContaining([
        ["Cash", "50000.00", "0.00"],
        ["Owner capital", "0.00", "50000.00"],
      ]),
    );
    const moves = bundle.csv("stock_movements.csv");
    expect(moves.slice(1).map((r) => r[moves[0]!.indexOf("Type")])).toEqual(
      expect.arrayContaining(["adjustment", "purchase", "sale"]),
    );
    const company = bundle.csv("company.csv").map((r) => r.slice(0, 3).join("|"));
    expect(company).toEqual(
      expect.arrayContaining([
        `Company|Name|Export Co ${tag}`,
        "Policy|Year-end treatment|balance_forward",
        "Policy|Stock valuation|weighted_average",
        "Policy|Retention period (years)|7",
      ]),
    );
  });

  it("gives each year its audit report date and keep-until date as the audit module shows them", async () => {
    const years = bundle.csv("financial_years.csv");
    const h = years[0]!;
    const shown = (await loadYearRetentions(owner, co))!;
    expect(shown.years.find((y) => y.label === "2025-26")).toMatchObject({
      auditReportIssuedOn: "2026-06-30",
      keepUntil: "2033-06-30",
    });
    for (const y of shown.years) {
      const row = years.slice(1).find((r) => r[h.indexOf("Label")] === y.label)!;
      expect(row[h.indexOf("Audit report issued on")], y.label).toBe(y.auditReportIssuedOn ?? "");
      expect(row[h.indexOf("Keep records until")], y.label).toBe(y.keepUntil ?? "");
    }
    const locked = years.slice(1).find((r) => r[h.indexOf("Label")] === "2025-26")!;
    expect(locked[h.indexOf("State")]).toBe("locked");
    expect(locked[h.indexOf("State changed by")]).toBe("Vera Owner");
  });

  it("the trial balance of each year in the file is exactly the report module's, and posted vouchers only", async () => {
    for (const [label, from, to] of [
      ["2025-26", "2025-04-01", "2026-03-31"],
      ["2026-27", "2026-04-01", "2027-03-31"],
    ] as const) {
      const report = (await getTrialBalance(owner, co, { from, to }))!;
      expect(text(bundle.files.get(`trial_balance_${label}.csv`)!)).toBe(toCsv(trialBalanceCsv(report)));
    }
    // independent check with exact arithmetic: the debit total of the 2026-27 trial balance equals the sum of the debit
    // side of every POSTED voucher dated in that year, taken from voucher_lines.csv and vouchers.csv (drafts excluded)
    const vouchers = bundle.csv("vouchers.csv");
    const status = new Map(vouchers.slice(1).map((r) => [r[0]!, r[vouchers[0]!.indexOf("Status")]!]));
    const lines = bundle.csv("voucher_lines.csv");
    const lh = lines[0]!;
    let debits = Money.parse("0.00");
    for (const r of lines.slice(1)) {
      const date = r[lh.indexOf("Voucher date")]!;
      if (status.get(r[lh.indexOf("Voucher id")]!) !== "posted" || date < "2026-04-01" || date > "2027-03-31") continue;
      debits = debits.add(Money.parse(r[lh.indexOf("Debit")]!));
    }
    const tb = bundle.csv("trial_balance_2026-27.csv");
    const totalRow = tb.find((r) => r[0] === "Total")!;
    expect(totalRow[4]).toBe(debits.toString());
    expect(totalRow[5]).toBe(debits.toString()); // debit total = credit total
  });

  it("the audit trail in the file is the audit page's layout, and has the names of the people", () => {
    const audit = bundle.csv("audit_log.csv");
    expect(audit[0]).toEqual(["When (IST)", "When (UTC)", "Who", "What", "Entity", "Amount", "Voucher number"]);
    const who = new Set(audit.slice(1).map((r) => r[2]));
    expect([...who]).toEqual(expect.arrayContaining(["Vera Owner", "Dev Clerk"]));
  });

  it("members.csv has names, roles and states only: no e-mail address and no user id anywhere in the bundle", () => {
    const members = bundle.csv("members.csv");
    expect(members[0]).toEqual(["Name", "Role", "Status", "Added on (IST)"]);
    expect(
      members
        .slice(1)
        .map((r) => [r[0], r[1]])
        .sort(),
    ).toEqual(
      [
        ["Arun Admin", "Admin"],
        ["Asha Auditor", "Auditor"],
        ["Dev Clerk", "Data Entry"],
        ["Ola Auditonly", "Audit only"],
        ["Vera Owner", "Owner"],
        ["Vik Viewer", "Viewer"],
      ].sort(),
    );
    expect(bundle.csv("members.csv").flat().join(" ")).not.toContain("@");
    expect(bundle.everything).not.toMatch(/@example\.test/);
    for (const person of people.values()) {
      expect(bundle.everything, person.name).not.toContain(person.id);
      expect(bundle.everything, person.name).not.toContain(person.email);
    }
  });

  it("another company's data never appears, by name, by narration or by id", () => {
    expect(bundle.everything).not.toContain(OTHER_SECRET);
    expect(bundle.everything).not.toContain(`OtherLedger-${tag}`);
    expect(bundle.everything).not.toContain(`OtherItem-${tag}`);
    expect(bundle.everything).not.toContain(`Other Co ${tag}`);
    expect(bundle.everything).not.toContain(otherCo);
    expect(bundle.everything).not.toContain("Otto Other");
    expect(bundle.everything).not.toContain("999.00");
  });

  it("recorded the download as the application event audit.exported: the scope and counts only, never any data", async () => {
    const events = await withClient(
      "admin",
      async (c) =>
        (
          await c.query(
            `SELECT source, action, entity_type, entity_id, details, actor_user_id::text AS actor, actor_name
             FROM app.audit_log
            WHERE company_id = $1 AND action = 'audit.exported' AND details ->> 'scope' = 'company data export'
            ORDER BY id`,
            [co],
          )
        ).rows,
    );
    const mine = events.filter((e) => e.actor === people.get("owner")!.id);
    expect(mine.length).toBeGreaterThanOrEqual(1);
    const event = mine[mine.length - 1];
    expect(event).toMatchObject({
      source: "app",
      action: "audit.exported",
      entity_type: "audit_log",
      actor_name: "Vera Owner",
    });
    expect(Object.keys(event.details).sort()).toEqual(["files", "rows", "scope"]);
    expect(event.details.scope).toBe("company data export");
    // the numbers are the counts of THIS kind of export: files in the ZIP and data rows in the CSV files
    expect(event.details.files).toBe(bundle.files.size);
    const manifest = JSON.parse(text(bundle.files.get("manifest.json")!));
    expect(event.details.rows).toBe(
      manifest.files.reduce((sum: number, f: { rows: number | null }) => sum + (f.rows ?? 0), 0),
    );
    expect(JSON.stringify(event.details)).not.toMatch(/Cash|Rent|Alpha|Steel|12345/);
    // and it is one event per download
    expect(await count("audit_log", co)).toBeGreaterThan(auditBefore);
  });
});

describe("the page and the one-at-a-time guard", () => {
  it("shows the company, the retention period and the last download (a name, India time)", async () => {
    const page = (await getExportPage(owner, co))!;
    expect(page.companyName).toBe(`Export Co ${tag}`);
    expect(page.retentionYears).toBe(7);
    expect(page.last).not.toBeNull();
    expect(page.last!.display).toMatch(/^\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} IST$/);
    expect(page.last!.by).toBe("Vera Owner");
  });

  it("a person who starts a second export while the first runs is told it is busy; the first still completes", async () => {
    const [first, second] = await Promise.all([exportCompany(owner, co), exportCompany(owner, co)]);
    expect(first?.kind).toBe("ready");
    expect(second).toEqual({ kind: "busy" });
    // and it is released afterwards
    expect((await exportCompany(owner, co))?.kind).toBe("ready");
    // somebody else is not blocked by it
    const [a, b] = await Promise.all([exportCompany(owner, co), exportCompany(admin, co)]);
    expect(a?.kind).toBe("ready");
    expect(b?.kind).toBe("ready");
  });
});

describe("the row cap", () => {
  const ok: Fingerprint = {
    groups: 1,
    ledgers: 1,
    years: 1,
    vouchers: 200_000,
    voucherLines: 200_000,
    invoices: 1,
    invoiceLines: 1,
    items: 1,
    movements: 1,
    adjustmentLines: 1,
    members: 1,
    audit: 200_000,
    auditNewest: "1",
  };
  it("is checked from the counts before anything heavy is read: exactly the cap passes, one more is refused", () => {
    expect(exceedsRowCap(ok)).toBe(false);
    for (const key of ["vouchers", "voucherLines", "audit", "items", "movements", "members"] as const) {
      expect(exceedsRowCap({ ...ok, [key]: 200_001 }), key).toBe(true);
    }
  });
});
