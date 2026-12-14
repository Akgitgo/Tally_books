# Khata Grid feature set: the best of Tally and Vyapar, and the reframed plan

> **What this is:** a product reference that combines [the Tally reference](tally-feature-reference.md) with new research on **Vyapar** (vyaparapp.in) to fix scope and order of work. **What it is not:** an accounting specification. Nothing here is validated by a Chartered Accountant; per project rule 1 no accounting, GST or valuation rule is implemented from this page. Research date: **2026-11-30**. Source quality is mixed and stated in §7 (most comparison articles are written by Tally partners or competitors).

**For:** the owner, the senior developer and the Chartered Accountant. **Requests.** *Owner:* approve the product principle (§2) and the reframed phase list (§4); decide the four items in §6. *Senior developer:* confirm §2 (one ledger core, two ways in) and the "Parties and money in/out" slice before invoices. *CA:* for every row marked **CA**, confirm or correct; and decide Q-006b (rounding) early, because every invoice, tax and discount calculation waits on it.

## 1. Who is better at what (from vendor pages and independent reviews)
| Area | Tally (strength) | Vyapar (strength) | What we take |
|---|---|---|---|
| Learning curve | Assumes accounting literacy; keyboard-driven | "Easy for beginners" is the top reviewer theme | Guided simple screens **and** an accountant view |
| Accounting core | Full double-entry, groups and ledgers, vouchers, drill-down, accepted by CAs | Billing app first; reviewers and comparison articles cite thin accounting (disputed: Vyapar lists journal entries, trial balance, balance sheet) | Tally's core is the foundation; every simple screen posts real vouchers |
| Speed of entry | Keyboard shortcuts, Go To (`Alt+G`) | Fast invoice creation; but reviewers miss keyboard shortcuts at the counter | Keyboard-first grid **and** quick forms |
| Mobile / offline | No mobile data entry; remote access needs paid services | Mobile-first, works offline, WhatsApp sharing, payment reminders | Responsive web now; offline is a later architecture decision (§6) |
| Control and audit | Edit Log (vendor: cannot be switched off), security levels | Edit history added in 2024; reviewers want custom roles and hidden cost/profit for staff | Append-only audit that cannot be disabled; granular permissions incl. cost/profit visibility |
| GST and e-invoicing | GSTR-1/3B/CMP-08, e-invoice, e-way bill, GSTR-2B reconciliation | GSTR-1/3B/9 as **Excel/JSON export** (no in-app filing documented); e-invoice and e-way bill via a GSP | Phase 4 after written CA specs; reports first, portal integration later |
| Inventory | Godowns, batches, many valuation methods, manufacturing | Items, batch/serial/expiry (premium), low-stock alert, godowns (top plan), item-wise profit | Phase 3; valuation per Q-002 |
| Data in/out | Excel/XML/JSON import, XML export, HTTP/ODBC | Excel import; Tally import and export (XML) | CSV/Excel in/out first, Tally XML bridge later (CA hand-off is a real workflow) |
| Price and licence | Licence plus yearly renewal; Silver single-user, Gold multi-user | Many plan tiers; published prices inconsistent across its own pages; renewal jumps are a common complaint | One clear company-based plan; **no price is decided** (Q-010, D-018) |

## 2. The product principle: Vyapar's front door, Tally's books
**One ledger core, two ways in.** Every money movement, however it is entered, becomes a typed, balanced voucher in one double-entry ledger (immutable once posted; corrections by reversal and replacement, D-008). On top of it:

- **Simple mode** (Vyapar-style, for shop owners and staff): parties instead of ledgers, "Receive money" / "Pay money", invoices and bills, statements, reminders. No accounting words unless asked.
- **Accountant mode** (Tally-style, for the CA and bookkeeper): groups and ledgers, the six voucher types, day book, trial balance, P&L and balance sheet, drill-down from any figure to the voucher, a Go-To command palette, keyboard-first entry grid.

Both modes read the same posted entries, so the owner's numbers and the CA's numbers can never disagree. This also answers the most-cited Vyapar criticism (accounting depth) without losing its ease of use.

## 3. The combined feature set
Key: **T** Tally · **V** Vyapar · ✔ documented in the vendor's help pages · ◇ marketing claim only · **CA** needs accountant validation first · **$** needs a paid service (owner approval, D-018). Phase numbers are the reframed ones in §4.

| # | Feature | Source | One-line description | Plan |
|---|---|---|---|---|
| 1 | Groups and ledgers (tree) | T | Account heads organised in a tree; the group decides Balance Sheet vs P&L. | **1B built** (starter list provisional, **CA**) |
| 2 | Vouchers: Payment, Receipt, Contra, Journal | T, V ✔ | Typed balanced entries; drafts editable, posted never edited. | **1C**, manual amounts only |
| 3 | Parties (customers and suppliers) | V ✔, T | One screen per party: details, balance, statement; behind it a ledger under debtors or creditors. | **2** (over ledgers, no new accounting) |
| 4 | Money in / money out | V ✔ | "Receive payment" and "Make payment" on one screen, with a mode (cash, UPI, bank). | **2**, posts Receipt/Payment vouchers |
| 5 | Party statement and balances | V ✔, T | Who owes me, whom I owe, running statement per party. | **2** |
| 6 | Day Book, Ledger, Trial Balance, P&L, Balance Sheet | T, V ✔ | The books reports, each figure drillable to its voucher. | **2** (labelled "without stock") |
| 7 | Go-To search and keyboard-first entry | T | Jump anywhere in two keystrokes; enter vouchers without the mouse. | **2** |
| 8 | Sales and purchase invoices, quotations, orders, challans, credit/debit notes | V ✔, T | Billing documents that post to the books; quote to order to invoice conversion. | **3**, blocked by **Q-006b** (line totals) |
| 9 | Items, units, stock, low-stock alert, stock adjustment | V ✔, T | What you sell, how much is in hand. | **3**, valuation **CA** (Q-002) |
| 10 | Batch, serial, expiry; godowns | V ✔ (premium), T | Lot tracking, several locations. | **3b / later** |
| 11 | Outstanding and ageing, due dates, credit limit (warning only) | V ✔, T | Overdue lists; limit warns, does not block. | **3**, bill-wise model **CA** |
| 12 | Payment reminders by WhatsApp / SMS | V ✔ | One-click or bulk reminders to overdue parties. | **Later, $** provider and consent (DPDP, **CA**) |
| 13 | Share invoice as PDF (WhatsApp, e-mail), payment QR / link | V ✔, T | Send the bill; UPI QR on it; online payment link needs a gateway. | PDF **3**; sending and links **later, $** |
| 14 | GST invoices, tax reports (GSTR-1, 3B, HSN summary) | T, V ✔ | Tax on documents; returns prepared as reports/exports. | **4**, written **CA** specs (Q-003, Q-006b) |
| 15 | E-invoice and e-way bill | T, V ✔ (via a GSP) | IRN/QR and e-way bill from the saved invoice. | **After 4**, provider terms, **$** |
| 16 | GSTR-2B reconciliation, TDS/TCS | T | Match supplier data; deduct and report tax at source. | **Later, CA** |
| 17 | Bank statement import and reconciliation | T (V: not documented) | Match books to the bank. | **Later**, import-based |
| 18 | Audit trail and security | T, V ✔ (2024) | Who changed what and when; roles. | **Done (1A)**; scope per **CA** (CA-02) |
| 19 | Hide cost and profit from staff | V (reviewer ask) | A permission so sales staff do not see purchase prices or profit. | **3** (new permission) |
| 20 | Import and export, Tally XML bridge | T, V ✔ | Excel/CSV in and out (formula-injection guard); Tally XML so a CA can take over. | CSV **2**; Tally XML **later** |
| 21 | Multi-company, group consolidation | T, V ✔ (firm limits by plan) | Many companies per user; consolidated view. | Per-company tenancy **done**; consolidation **later** |
| 22 | Backups and restore | V ✔ (Drive), T (local) | Automatic encrypted backups with a tested restore. | **6** (cost, D-018) |
| 23 | POS billing, barcode, thermal printing, weighing scale | V ✔ (desktop) | Counter billing hardware. | **Later** (hardware scope decision) |
| 24 | Offline mode | V ✔ | Bill without internet and sync later. | **Not planned** until the architecture decision (§6) |
| 25 | Recurring invoices | V ✔ | Auto-generate invoices on a schedule. | **After 3** |
| 26 | Interest, cost centres, budgets, manufacturing (BOM) | T | Management extras. | **Later**, owner scope decision |
| 27 | AI bill reading (OCR) | T (TallyIra), V ◇ | Read a purchase bill into a draft entry. | **Later, $**, drafts only |
| **Skip** | Multi-currency, payroll, loyalty points, online store, GPS tracking, a TDL clone | T, V | Out of MVP scope. | Not planned |

## 4. The reframed phases (what changes)
Seven phases remain, as before; **Phase 2 grows** (parties and money in/out) and **billing now comes before GST**. Estimates are working sessions, unverified.

| Phase | Delivers | You will see | Sessions | Blocked by |
|---|---|---|---|---|
| **1B** Chart of accounts *(database and rules built; screens in progress)* | groups tree, ledgers, provisional starter chart | Chart-of-accounts screen | 1–2 left | opening balances **CA** (Q-017); default list **CA-05** |
| **1C** Vouchers and posting | Payment, Receipt, Contra, Journal; draft, post, reverse, replace; numbering as configuration | Keyboard voucher grid, voucher list | 4–6 | numbering **CA** (Q-008), built configurable |
| **2** Books, parties and money in/out *(enlarged)* | Day Book, Ledger, Trial Balance, P&L, Balance Sheet (no stock), drill-down, **Parties**, **Receive/Pay money**, party statement, Go-To palette, CSV export | The first complete "books" demo a shop owner and a CA can both use | 5–7 | CA golden dataset |
| **3** Items and billing | items, units, stock, sales/purchase invoices, quotations, credit/debit notes, ageing, hide-cost permission | Invoice screen, stock screens | 5–7 | **Q-006b** rounding and **Q-002** valuation |
| **4** GST | rates/HSN, place of supply, GST on documents, return reports and exports | GST invoice and return screens | 4–6 | written **CA** specs (Q-003) |
| **5** Year-end | close, carry forward, re-open policy | Year-end wizard | 2–3 | **CA** (Q-005) |
| **6** Launch | backups with restore drill, monitoring, accessibility, staging/production, import/export polish | A deployed environment | 4–6 | your approvals (D-018, SD-02, SD-13) |

**Total remaining ≈ 25–37 sessions; a usable shop-owner-plus-CA product (through Phase 2) ≈ 10–15.** Why Parties and money in/out come **before** invoices: they use manual amounts only (no calculation), so they are not blocked by the rounding decision, and they give the Vyapar-style daily experience early on a correct ledger.

## 5. Where we deliberately beat both (already decided or built)
Posted entries are never edited in place (reversal + replacement); the audit trail is append-only and cannot be switched off (CA to confirm against the rule, §7); two-step verification for Owner/Admin; every company is isolated in the database (row-level security, tested); permissions are a fine-grained catalogue enforced in the database, not only in forms; the same data serves simple and accountant views.

## 6. Decisions needed (not guessed)
1. **Q-006b rounding (CA + owner):** how line totals, discounts and tax are rounded. It blocks Phase 3 and 4; asking now removes the largest schedule risk.
2. **Offline and mobile (owner):** responsive web is built (works at phone width). True offline billing means a local store with sync and conflict rules, which fights gapless numbering and database-enforced rules. Recommendation: not in the first release; installable web app later.
3. **Sending and payments (owner, cost):** WhatsApp/SMS reminders, payment links, e-invoice provider are paid or consent-bound (D-018, DPDP): choose a provider and budget before any design.
4. **Plan and pricing model (owner):** both tools are criticised for confusing tiers and renewal jumps (Q-010): decide a simple company-based model before launch.

## 7. Sources and how far to trust them (retrieved 2026-11-30)
**Vendor pages (✔ help guides, ◇ marketing):** vyaparapp.in guides (GST, e-invoicing, POS, recurring invoices, reports, godowns, batches, Tally import/export, multiple devices), blog "vyapar-app-features", release notes (stale after v10.13.0), feature pages. Vendor price pages disagree with each other (per month vs per year, three different plan naming schemes), so **no Vyapar price is used**. **Independent evidence is thin:** Trustpilot (33 reviews), Slashdot and SourceForge (small samples), Techjockey, App Store text; G2, Capterra and GetApp pages could not be opened (summaries only). **Comparison articles are not neutral:** tallyatcloud.com (Tally partner), aiaccountant.com (Tally companion), accountune.com and profitbooks.net (competitors); treat their claims as single-source unless they match a vendor page. **Rule text (not interpreted here):** the Companies (Accounts) Rules audit-trail wording is quoted in secondary sources (ca2013.com; TaxGuru; ICAI journal summary) and its effective date is stated inconsistently (1 April 2022 vs 2023): **CA-02 stays open.** One law-firm note (Lakshmikumaran and Sridharan, 29 Oct 2026) reports an e-invoice scope extension from 1 Jan 2027 with the 5 crore threshold unchanged: **CA to verify before Phase 4.**
Tally pages are listed in [the Tally reference](tally-feature-reference.md#sources-retrieved-2026-11-30).
