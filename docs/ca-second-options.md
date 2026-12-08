# Second options for the Chartered Accountant (D-061)

**What this page is.** On 2026-12-08 the owner directed (D-061) that, wherever a question to the Chartered Accountant (CA) has two workable answers, Khata Grid holds **both**, and a company Owner or Admin picks one in **Settings > Accounting policies**. The first option of each pair is the **default**: it is either the answer the owner and CA already gave or the safer one. The **second option has not been checked by a CA**; the Settings screen says "Not verified by a Chartered Accountant" next to it. This page is the list to hand to the CA: for each second option, what it does, what to verify, and the one question that settles it.

**What is built.** Rows 1, 3 and 4 are active: the year-end treatment (D-061) and, since the items and stock phase (D-064), the stock valuation method and the negative-stock choice. Rows 2 and 5 are stored and audited per company, and nothing reads them yet, because the GST step is not built; the screen marks them "Not active yet". When a module is built it must implement both options and tests for each (D-061), and a choice already made is kept.

| # | Setting | Default (first option) | Second option | Status today |
|---|---|---|---|---|
| 1 | Year-end treatment | Balance forward | Close to reserves | **Active** |
| 2 | Tax rounding | Invoice total only | Each tax line | Recorded only |
| 3 | Stock valuation | Weighted average | First in, first out (FIFO) | **Active** |
| 4 | Negative stock | Not allowed | Allowed | **Active** |
| 5 | GST scope | Tax invoices only | Tax invoices plus returns | Recorded only |

## 1. Year-end treatment: "Close to reserves" (active)

| | |
|---|---|
| **What it does** | When a financial year is closed, one **closing journal** is posted, dated the **last day of the year**, in the same step that locks the year. For every income and expense ledger with a net posted amount in that year it posts one line that brings the ledger to zero; one balancing line moves the year's profit (credit) or loss (debit) to a **reserves ledger the user chooses**. The plain "Lock this year" button is replaced by "Post closing journal and lock this year". **Re-opening** the year (same permission and written reason as today) posts a **reversal** of the closing journal in the same step; the original and the reversal are both kept and both marked "Year-end closing". The closing journal is never edited and cannot be reversed on its own. A company cannot change this setting once any year is locked or any closing journal exists, so the two treatments are never mixed in one set of books. |
| **Worked example** | Capital 50,000 (Cr), Sales 12,000 (Cr), Shop Rent 4,500.50 (Dr), Cash 57,499.50 (Dr). Closing journal, 31 March: **Dr Sales 12,000.00; Cr Shop Rent 4,500.50; Cr General Reserves 7,499.50.** The Profit and Loss for the year still shows a profit of 7,499.50 (the closing lines are left out of it). The Balance Sheet shows General Reserves 7,499.50 Cr and no "Profit and loss account" balance. Next year, Sales and Shop Rent open at zero and General Reserves opens at 7,499.50 Cr. |
| **What to verify** | (a) The closing entry is a journal dated the last day of the year with one line per income and expense ledger and one line to the reserves ledger. (b) The reserves ledger: the product accepts any **active ledger in a liability-type group**, because the chart has no separate capital class (capital is part of liability). Is that right, or must it be a named kind of ledger? (c) A loss is a debit to the reserves ledger and can make it a debit balance. (d) Reversing the journal on re-open and the original being kept. (e) The Profit and Loss, Balance Sheet and Trial Balance agree in both treatments (checked by tests for the same data under both). (f) A year with no income or expense cannot be closed this way ("nothing to close"); such a year needs the default treatment. (g) A closing journal can hold at most 199 income and expense ledgers. |
| **The one question** | When a year is closed, is it acceptable for the books to post a closing journal that transfers the year's net profit or loss to a reserves ledger chosen by the user (in a proprietorship, partnership or company), instead of carrying the profit as a visible line without any entry? |

## 2. Tax rounding: "Each tax line" (recorded only)

| | |
|---|---|
| **What it does (when built)** | Each tax line on an invoice is rounded half-up to the paisa, then the invoice total is rounded to the whole rupee. The default rounds only the final total to the whole rupee (the rule already used for invoices, CA-12). |
| **What to verify** | Which of the two the law and the GST portal expect on a tax invoice; whether the Round Off line is still needed under "Each tax line"; half-up rounding to the paisa of each line. |
| **The one question** | On a tax invoice, should each tax line be rounded to the paisa (half up) before the total is rounded to the whole rupee, or should only the final total be rounded? |

## 3. Stock valuation: "First in, first out (FIFO)" (active; the default, weighted average, is active too)

| | |
|---|---|
| **What it does** | Stock is perpetual (D-064): every purchase of an item and every sale of an item moves stock **inside the voucher that is posted**, and the cost of what goes out is fixed **at the moment of posting, in posting order** (a back-dated document never re-values an issue already posted). **Weighted average (default):** an issue costs (value on hand / quantity on hand) x quantity issued. **FIFO (second option):** an issue consumes the oldest purchase layers first, each at its own cost. Both round **half up to the paisa**, only for the cost of goods sold (never the invoice total, whose rounding is CA-12). Issuing **everything on hand** takes the whole value on hand, so nothing is left behind. A reversal puts the stock back at the **original recorded cost** and never re-values. A company cannot change the method (or the Inventory ledger) once any stock has been posted. |
| **Worked example** | Buy 10 at 100.00 (1,000.00), buy 10 at 120.00 (1,200.00), sell 15. **Weighted average:** (1,000.00 + 1,200.00) / 20 = 110.00 a unit, so the sale costs **1,650.00** and 5 units worth **550.00** remain. **FIFO:** 10 x 100.00 + 5 x 120.00 = **1,600.00** and 5 units worth **600.00** remain. The invoice (say 15 x 130.00 = 1,950.00) is unchanged; the books also post Dr Cost of Goods Sold / Cr Inventory for the cost. A second case: buy 3 for 100.00 and sell one at a time, the costs are 33.33, 33.34 (66.67 / 2 = 33.335 rounds up) and 33.33, which add to exactly 100.00. |
| **What to verify** | (a) That FIFO is acceptable for the entities we serve, and that weighted average here means a **perpetual (running) average recomputed at every issue**, not a period-end average. (b) Whether the method may change during a year or only at a year boundary (today: never once stock exists). (c) That the cost is fixed at posting time in posting order (the standard perpetual rule), not recomputed afterwards. (d) Half-up rounding to the paisa of each issue and "issue the whole quantity on hand = take the whole value". (e) Reversals at the original cost (including FIFO: a reversed sale returns as a new layer at its original value). (f) The system posting: a purchase debits Inventory at the line amount; a sale posts Dr Cost of Goods Sold / Cr Inventory in the same voucher; a stock adjustment posts against a Stock Adjustments ledger. (g) What closing stock and cost of goods sold must show on the Profit and Loss and the Balance Sheet: today they appear **only through the Inventory and Cost of Goods Sold ledgers**, with no separate closing-stock figure. |
| **The one question** | May a business choose FIFO instead of a perpetual weighted average, and may it change the method during a financial year? |

## 4. Negative stock: "Allowed" (active; the default, not allowed, is active too)

| | |
|---|---|
| **What it does** | **Not allowed (default, the owner's answer):** a sale or an adjustment-out above the quantity on hand is refused with a clear message and nothing is saved (the check happens under a lock, so two sessions cannot both take the last unit). Reversing a purchase that would leave a negative quantity is refused as well. **Allowed (second option):** the sale goes through; the part of the quantity that is **short** is costed at the item's **last known unit cost** (the most recent purchase or opening-stock line that had a value; nothing when the item never had one), and the whole quantity on hand is costed by the chosen method. The quantity and value on hand may then be negative until the purchase is posted; the stock report shows them as they are. Costs are never negative. A company cannot change this choice once any stock has been posted. |
| **Worked example** | 20 on hand worth 2,200.00; the last purchase was 10 at 120.00. Sell 25. **Not allowed:** refused. **Allowed:** the 20 on hand cost 2,200.00, the 5 short cost 5 x 120.00 = 600.00, so Cost of Goods Sold is **2,800.00**; the item shows -5 on hand worth -600.00 until it is bought. |
| **What to verify** | What the books and the closing stock must show while a quantity is negative; whether costing the short quantity at the last known unit cost is acceptable, or whether the cost must be adjusted when the purchase arrives (today it is **not** adjusted: the difference stays on the item's value until the item is next issued out completely); whether negative stock may be carried over a year-end. |
| **The one question** | Is it acceptable to allow stock to go below zero, costing the short quantity at the last known unit cost, and what must be shown for the negative quantity at a year-end? |

## 5. GST scope: "Tax invoices plus returns" (recorded only)

| | |
|---|---|
| **What it does (when built)** | Besides tax invoices, the company uses GSTR-1 and GSTR-3B exports, e-invoice and reverse charge. The default is tax invoices only. |
| **What to verify** | Which of these documents the entities we serve must produce, and from what turnover each becomes mandatory; the exact export formats. |
| **The one question** | Which GST returns and documents (GSTR-1, GSTR-3B, e-invoice, reverse charge) must the product produce, and from what turnover? |

## Not a pair: the retention period

The CA has already answered this one: records, invoices, the audit trail and backups are kept **at least 7 years from the date the audit report is issued**; a company may choose a longer period (the setting accepts 7 to 100 whole years). The number is a recorded policy. **Nothing is ever deleted automatically.** No CA input is needed unless the owner wants a different minimum.

## How the owner answers

For each row write the CA's answer next to the question and tell the project lead. A "yes" lets the Settings note be softened for that option; a "no" or a change request becomes an open question in `docs/decisions.md`. No option is switched on, hidden or changed without that answer.
