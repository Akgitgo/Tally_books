# Second options for the Chartered Accountant (D-061)

**What this page is.** On 2026-12-08 the owner directed (D-061) that, wherever a question to the Chartered Accountant (CA) has two workable answers, Khata Grid holds **both**, and a company Owner or Admin picks one in **Settings > Accounting policies**. The first option of each pair is the **default**: it is either the answer the owner and CA already gave or the safer one. The **second option has not been checked by a CA**; the Settings screen says "Not verified by a Chartered Accountant" next to it. This page is the list to hand to the CA: for each second option, what it does, what to verify, and the one question that settles it.

**What is built.** Only the first row is active today. The other four are stored and audited per company, and nothing reads them yet, because the stock and GST modules do not exist; the screen marks them "Not active yet". When a module is built it must implement both options and tests for each (D-061), and a choice already made is kept.

| # | Setting | Default (first option) | Second option | Status today |
|---|---|---|---|---|
| 1 | Year-end treatment | Balance forward | Close to reserves | **Active** |
| 2 | Tax rounding | Invoice total only | Each tax line | Recorded only |
| 3 | Stock valuation | Weighted average | First in, first out (FIFO) | Recorded only |
| 4 | Negative stock | Not allowed | Allowed | Recorded only |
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

## 3. Stock valuation: "First in, first out (FIFO)" (recorded only)

| | |
|---|---|
| **What it does (when built)** | Stock issued or sold is valued at the cost of the oldest purchases first. The default values each issue at the running weighted-average cost. |
| **What to verify** | That FIFO is acceptable for the entities we serve; whether the method may change during a year or only at a year boundary; what closing stock and cost of goods sold must show under each. |
| **The one question** | May a business choose FIFO instead of weighted average, and may it change the method during a financial year? |

## 4. Negative stock: "Allowed" (recorded only)

| | |
|---|---|
| **What it does (when built)** | A sale or issue may take a stock quantity below zero, for example when a bill is entered before the purchase. The default refuses any movement that would make a quantity negative (the owner's answer). |
| **What to verify** | What the books and the closing stock must show while a quantity is negative, and how the cost of such a sale is worked out once the purchase arrives. |
| **The one question** | Is it acceptable to allow stock to go below zero, and if so what must be shown for the negative quantity at a year-end? |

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
