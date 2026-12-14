#!/usr/bin/env node
/**
 * LOCAL stack only: demo BOOKS for the demo company "Sharma Traders", so the voucher and report screens have something
 * to show. Everything goes through the REAL database functions as the demo Owner (Alice, two-step verified), exactly
 * like the application does (same role, same context, same checks): nothing is inserted behind the engine's back.
 *
 *   pnpm db:seed-books      (safe to repeat: does nothing when the company already has vouchers)
 *
 * Contents: financial year 2026-27, the PROVISIONAL starter chart (CA-05), nine ledgers, a few posted vouchers with
 * manual amounts only (no GST, no stock: those phases do not exist yet), one wrong entry that is reversed and
 * replaced (the correction chain of D-008), and one draft left unposted. Demo data, not accounting advice.
 *
 * Invoices (Phase 3a, D-058), added by a second step that is safe to repeat on its own: a Round Off ledger chosen as the
 * company's (the group "Indirect Expenses" is a DEMO choice, not advice: the company decides), three posted sales invoices
 * to Mehta & Sons (the total rounded up, rounded down, and a whole-rupee total), one posted purchase bill from Rathi
 * Wholesale and one sales invoice draft. Skipped once the company has any invoice, so nothing is ever duplicated.
 */
import { createHmac } from "node:crypto";
import pg from "pg";
import { loadLocalEnv, localConnection } from "./lib.mjs";
import { DEMO_COMPANIES, DEMO_USERS } from "./seed.mjs";

const company = DEMO_COMPANIES.find((c) => c.key === "sharma").id;
const aliceEmail = DEMO_USERS.find((u) => u.key === "alice").email;

function token(sub) {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ aud: "authenticated", role: "authenticated", sub, aal: "aal2", iat: now, exp: now + 3600 });
  const sig = createHmac("sha256", loadLocalEnv().GOTRUE_JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

const admin = new pg.Client(localConnection("supabase_admin"));
const runtime = new pg.Client(localConnection("app_runtime"));
await admin.connect();
await runtime.connect();

try {
  const alice = (await admin.query("SELECT id FROM app.users WHERE email = $1", [aliceEmail])).rows[0]?.id;
  if (!alice) throw new Error("demo users not found: run pnpm db:seed first");
  // One transaction per business action, like the application: context is transaction-local.
  const act = async (sql, params = []) => {
    await runtime.query("BEGIN");
    try {
      await runtime.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.company_id', $2, true), set_config('app.jwt', $3, true)",
        [alice, company, token(alice)],
      );
      const result = await runtime.query(sql, params);
      await runtime.query("COMMIT");
      return result.rows[0]?.v;
    } catch (error) {
      await runtime.query("ROLLBACK");
      throw new Error(`${sql.slice(0, 70)} -> ${error.message}`);
    }
  };
  const existing = (await admin.query("SELECT count(*)::int AS n FROM app.vouchers WHERE company_id = $1", [company]))
    .rows[0].n;
  if (existing > 0) {
    console.log(`Sharma Traders already has ${existing} vouchers: no vouchers added.`);
  } else {
    const haveYear = (
      await admin.query(
        "SELECT count(*)::int AS n FROM app.financial_years WHERE company_id = $1 AND label = '2026-27'",
        [company],
      )
    ).rows[0].n;
    if (!haveYear) await act("SELECT app.create_financial_year('2026-27','2026-04-01','2027-03-31') AS v");
    const haveGroups = (
      await admin.query("SELECT count(*)::int AS n FROM app.account_groups WHERE company_id = $1", [company])
    ).rows[0].n;
    if (!haveGroups) await act("SELECT app.apply_starter_chart() AS v");

    const group = async (name) =>
      (await admin.query("SELECT id FROM app.account_groups WHERE company_id = $1 AND name = $2", [company, name]))
        .rows[0].id;
    const ledger = async (name, groupName, code) => {
      const found = (
        await admin.query("SELECT id FROM app.ledgers WHERE company_id = $1 AND name = $2", [company, name])
      ).rows[0]?.id;
      return (
        found ??
        (await act("SELECT app.create_ledger($1,$2,$3,NULL) AS v", [await group(groupName), name, code ?? null]))
      );
    };
    const L = {
      cash: await ledger("Cash", "Cash-in-hand", "CASH"),
      bank: await ledger("HDFC Current A/c", "Bank Accounts", "BANK-01"),
      mehta: await ledger("Mehta & Sons", "Sundry Debtors"),
      rathi: await ledger("Rathi Wholesale", "Sundry Creditors"),
      sales: await ledger("Sales", "Sales Accounts"),
      purchases: await ledger("Purchases", "Purchase Accounts"),
      rent: await ledger("Shop Rent", "Indirect Expenses"),
      power: await ledger("Electricity", "Indirect Expenses"),
      capital: await ledger("Owner's Capital", "Capital Account"),
    };

    const dr = (ledgerId, amount) => ({ ledger_id: ledgerId, debit: amount });
    const cr = (ledgerId, amount) => ({ ledger_id: ledgerId, credit: amount });
    const voucher = async (type, date, narration, lines, post = true) => {
      const id = await act("SELECT app.save_voucher_draft(NULL,$1,$2,$3,$4::jsonb,NULL) AS v", [
        type,
        date,
        narration,
        JSON.stringify(lines),
      ]);
      if (post) await act("SELECT app.post_voucher($1) AS v", [id]);
      return id;
    };

    await voucher("journal", "2026-04-01", "Capital brought in by the owner", [
      dr(L.bank, "500000.00"),
      cr(L.capital, "500000.00"),
    ]);
    await voucher("contra", "2026-04-02", "Cash withdrawn from the bank for the shop", [
      dr(L.cash, "100000.00"),
      cr(L.bank, "100000.00"),
    ]);
    await voucher("receipt", "2026-04-05", "Cash sales for the week", [
      dr(L.cash, "18500.00"),
      cr(L.sales, "18500.00"),
    ]);
    await voucher("receipt", "2026-04-08", "Sale to Mehta & Sons, paid by bank transfer", [
      dr(L.bank, "62000.00"),
      cr(L.sales, "62000.00"),
    ]);
    await voucher("payment", "2026-04-10", "Shop rent for April", [dr(L.rent, "25000.00"), cr(L.bank, "25000.00")]);
    await voucher("payment", "2026-04-11", "Goods bought from Rathi Wholesale, paid in cash", [
      dr(L.purchases, "38400.50"),
      cr(L.cash, "38400.50"),
    ]);
    const wrong = await voucher("payment", "2026-04-12", "Electricity bill for April", [
      dr(L.power, "31200.00"),
      cr(L.cash, "31200.00"),
    ]);
    await voucher("contra", "2026-04-13", "Cash deposited in the bank", [
      dr(L.bank, "15000.00"),
      cr(L.cash, "15000.00"),
    ]);
    await voucher("journal", "2026-04-15", "Credit sale to Mehta & Sons (invoice to follow)", [
      dr(L.mehta, "20000.00"),
      cr(L.sales, "20000.00"),
    ]);

    // The correction chain (D-008): reverse the wrongly keyed amount, then post the replacement.
    await act("SELECT app.reverse_voucher($1,$2,$3) AS v", [
      wrong,
      "Amount keyed as 31,200 instead of 3,120",
      "2026-04-16",
    ]);
    const replacement = await act("SELECT app.create_replacement_draft($1) AS v", [wrong]);
    await act(
      "SELECT app.save_voucher_draft($1,'payment','2026-04-12','Electricity bill for April (corrected)',$2::jsonb,NULL) AS v",
      [replacement, JSON.stringify([dr(L.power, "3120.00"), cr(L.cash, "3120.00")])],
    );
    await act("SELECT app.post_voucher($1) AS v", [replacement]);

    // A draft that is not posted yet: drafts never reach a report (INV-02).
    await voucher(
      "payment",
      "2026-05-10",
      "Shop rent for May (draft)",
      [dr(L.rent, "25000.00"), cr(L.bank, "25000.00")],
      false,
    );

    const n = (
      await admin.query(
        "SELECT count(*) FILTER (WHERE status='posted')::int AS posted, count(*) FILTER (WHERE status='draft')::int AS drafts FROM app.vouchers WHERE company_id = $1",
        [company],
      )
    ).rows[0];
    console.log(
      `Demo books created for Sharma Traders: ${n.posted} posted vouchers (one corrected by reversal and replacement) and ${n.drafts} draft.`,
    );
  }
  // Parties (D-054): the two ledgers that stand for a customer and a supplier are marked as such (idempotent).
  for (const [name, kind] of [
    ["Mehta & Sons", "customer"],
    ["Rathi Wholesale", "supplier"],
  ]) {
    const row = (
      await admin.query("SELECT id, party_kind FROM app.ledgers WHERE company_id = $1 AND name = $2", [company, name])
    ).rows[0];
    if (row && row.party_kind !== kind) await act("SELECT app.set_ledger_party_kind($1,$2) AS v", [row.id, kind]);
  }

  // Invoices (Phase 3a, D-058): through the real functions as the demo Owner; nothing is added if invoices already exist.
  const haveInvoices = (
    await admin.query("SELECT count(*)::int AS n FROM app.invoices WHERE company_id = $1", [company])
  ).rows[0].n;
  const idOf = async (table, name) =>
    (await admin.query(`SELECT id FROM app.${table} WHERE company_id = $1 AND name = $2`, [company, name])).rows[0]?.id;
  if (haveInvoices > 0) {
    console.log(`Sharma Traders already has ${haveInvoices} invoices or bills: none added.`);
  } else {
    const mehta = await idOf("ledgers", "Mehta & Sons");
    const rathi = await idOf("ledgers", "Rathi Wholesale");
    const sales = await idOf("ledgers", "Sales");
    const purchases = await idOf("ledgers", "Purchases");
    const indirect = await idOf("account_groups", "Indirect Expenses");
    if (!mehta || !rathi || !sales || !purchases || !indirect) {
      console.log("The demo ledgers are missing (run the demo books first): no invoices added.");
    } else {
      let roundOff = await idOf("ledgers", "Round Off");
      roundOff ??= await act("SELECT app.create_ledger($1,'Round Off',NULL,NULL) AS v", [indirect]);
      await act("SELECT app.set_round_off_ledger($1) AS v", [roundOff]);

      const line = (description, quantity, rate, ledgerId) => ({ description, quantity, rate, ledger_id: ledgerId });
      const invoice = async (kind, party, date, due, reference, notes, lines, post = true) => {
        const id = await act("SELECT app.save_invoice_draft(NULL,$1,$2,$3,$4,$5,$6,$7::jsonb,NULL) AS v", [
          kind,
          party,
          date,
          due,
          reference,
          notes,
          JSON.stringify(lines),
        ]);
        if (post) await act("SELECT app.post_voucher($1) AS v", [id]);
        return id;
      };

      // 16,080.50 -> total 16,081.00 (round off +0.50: 50 paise rounds up)
      await invoice("sales", mehta, "2026-09-15", "2026-10-15", null, "Delivery to the Pune site", [
        line("Cement bags, 50 kg", "40", "395.75", sales),
        line("Transport charges", "1", "250.50", sales),
      ]);
      // 5,046.30 -> total 5,046.00 (round off -0.30: below 50 paise rounds down)
      await invoice("sales", mehta, "2026-10-12", "2026-11-11", null, null, [
        line("Paint, 20 litre tin", "3", "1500.10", sales),
        line("Brushes, set", "12", "45.50", sales),
      ]);
      // 18,500.00 (a whole-rupee total: no round off)
      await invoice("sales", mehta, "2026-11-10", "2026-12-10", null, null, [
        line("Hardware kit", "10", "1850.00", sales),
      ]);
      // A bill from the supplier: 4,500.00 (no round off)
      await invoice("purchase", rathi, "2026-10-10", "2026-11-09", "RW/2026/1187", null, [
        line("Steel rods, 12 mm", "100", "42.35", purchases),
        line("Loading and unloading", "1", "265.00", purchases),
      ]);
      // A draft that is not posted yet: drafts never reach a report (INV-02).
      await invoice(
        "sales",
        mehta,
        "2026-11-28",
        "2026-12-28",
        null,
        "Quoted rate, to be confirmed",
        [line("Hardware kit", "5", "1850.00", sales)],
        false,
      );
      const n = (
        await admin.query(
          "SELECT count(*) FILTER (WHERE v.status='posted')::int AS posted, count(*) FILTER (WHERE v.status='draft')::int AS drafts FROM app.invoices i JOIN app.vouchers v ON v.company_id = i.company_id AND v.id = i.voucher_id WHERE i.company_id = $1",
          [company],
        )
      ).rows[0];
      console.log(
        `Demo invoices created for Sharma Traders: ${n.posted} posted (three sales invoices with round-offs of +0.50, -0.30 and none, and one purchase bill), ${n.drafts} draft, and a Round Off ledger.`,
      );
    }
  }
} catch (error) {
  console.error(`seed-books failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await admin.end();
  await runtime.end();
}
