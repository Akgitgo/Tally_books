/**
 * Invoices: the pure rules. Number-to-words (Indian numbering) is checked against an independent inverse parser; the
 * oldest-first allocation (AC-12) against its invariants and an independent big.js implementation.
 */
import Big from "big.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ageBucket,
  AGE_BUCKETS,
  allocateOldestFirst,
  amountInWords,
  daysBetween,
  invoiceNumberLabel,
  invoiceStatus,
  invoiceTitle,
  isInvoiceKind,
  isInvoiceNotice,
  lineAmount,
  previewTotals,
  type AgeingInput,
} from "./model";

Big.strict = true;
const SEED = Number(process.env.FC_SEED ?? Math.floor(Math.random() * 2 ** 31));
const cfg = { numRuns: Number(process.env.FC_RUNS ?? 500), seed: SEED };

describe("kinds and small helpers", () => {
  it("recognises exactly the two kinds and the fixed notices", () => {
    expect(isInvoiceKind("sales")).toBe(true);
    expect(isInvoiceKind("purchase")).toBe(true);
    for (const bad of ["payment", "Sales", "", null, undefined, 4]) expect(isInvoiceKind(bad)).toBe(false);
    expect(isInvoiceNotice("posted")).toBe(true);
    expect(isInvoiceNotice("<script>")).toBe(false);
    expect(invoiceNumberLabel(null)).toBe("Draft");
    expect(invoiceNumberLabel("INV-0007")).toBe("INV-0007");
    expect(invoiceTitle("sales", "12")).toBe("Invoice 12");
    expect(invoiceTitle("purchase", "B-3")).toBe("Bill B-3");
    expect(invoiceTitle("sales", null)).toBe("Invoice (draft)");
  });

  it("re-exports the exact line math", () => {
    expect(lineAmount("3", "33.33")?.toString()).toBe("99.99");
    expect(lineAmount("0.5", "33.33")).toBeNull();
    expect(previewTotals([{ quantity: "1", rate: "1234.50" }]).total.toString()).toBe("1235.00");
  });
});

describe("invoiceStatus", () => {
  it("is Unpaid when nothing is paid, Paid when nothing is outstanding, Partly paid in between", () => {
    expect(invoiceStatus("1000.00", "1000.00")).toBe("unpaid");
    expect(invoiceStatus("1000.00", "999.99")).toBe("partly_paid");
    expect(invoiceStatus("1000.00", "0.01")).toBe("partly_paid");
    expect(invoiceStatus("1000.00", "0.00")).toBe("paid");
  });
});

describe("daysBetween and ageBucket", () => {
  it("counts calendar days across months, years and leap days", () => {
    expect(daysBetween("2026-04-01", "2026-04-01")).toBe(0);
    expect(daysBetween("2026-04-01", "2026-05-01")).toBe(30);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2); // 2028 is a leap year
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysBetween("2026-06-10", "2026-06-01")).toBe(-9);
    expect(() => daysBetween("2026-6-1", "2026-06-01")).toThrow(RangeError);
  });

  it("buckets by days past the due date (the invoice date when there is none)", () => {
    const due = "2026-06-01";
    const at = (days: number) =>
      ageBucket(due, "2026-05-01", new Date(Date.UTC(2026, 5, 1 + days)).toISOString().slice(0, 10));
    expect([-5, 0].map(at)).toEqual(["not_due", "not_due"]);
    expect([1, 30].map(at)).toEqual(["d1_30", "d1_30"]);
    expect([31, 60].map(at)).toEqual(["d31_60", "d31_60"]);
    expect([61, 90].map(at)).toEqual(["d61_90", "d61_90"]);
    expect([91, 400].map(at)).toEqual(["over_90", "over_90"]);
    expect(ageBucket(null, "2026-05-01", "2026-05-01")).toBe("not_due");
    expect(ageBucket(null, "2026-05-01", "2026-05-02")).toBe("d1_30");
    expect(ageBucket(null, "2026-01-01", "2026-06-01")).toBe("over_90");
  });
});

describe("amountInWords: Indian numbering", () => {
  it.each([
    ["123456.00", "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only"],
    ["0.00", "Rupees Zero Only"],
    ["1.00", "Rupees One Only"],
    ["10.00", "Rupees Ten Only"],
    ["19.00", "Rupees Nineteen Only"],
    ["20.00", "Rupees Twenty Only"],
    ["21.00", "Rupees Twenty One Only"],
    ["99.00", "Rupees Ninety Nine Only"],
    ["100.00", "Rupees One Hundred Only"],
    ["101.00", "Rupees One Hundred One Only"],
    ["999.00", "Rupees Nine Hundred Ninety Nine Only"],
    ["1000.00", "Rupees One Thousand Only"],
    ["12000.00", "Rupees Twelve Thousand Only"],
    ["99999.00", "Rupees Ninety Nine Thousand Nine Hundred Ninety Nine Only"],
    ["100000.00", "Rupees One Lakh Only"],
    ["1000000.00", "Rupees Ten Lakh Only"],
    ["9999999.00", "Rupees Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine Only"],
    ["10000000.00", "Rupees One Crore Only"],
    ["12345678.00", "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only"],
    ["100000000.00", "Rupees Ten Crore Only"],
    ["1000000000.00", "Rupees One Hundred Crore Only"],
    ["1234.50", "Rupees One Thousand Two Hundred Thirty Four and Fifty Paise Only"],
    ["0.05", "Rupees Zero and Five Paise Only"],
    ["200.01", "Rupees Two Hundred and One Paise Only"],
  ])("%s -> %s", (amount, words) => {
    expect(amountInWords(amount)).toBe(words);
  });

  it("works at the largest supported amount and refuses a negative one", () => {
    const words = amountInWords("9999999999999999.00");
    expect(words.startsWith("Rupees Ninety Nine Crore")).toBe(true);
    expect(words.endsWith("Hundred Ninety Nine Only")).toBe(true);
    expect(() => amountInWords("-1.00")).toThrow(RangeError);
  });

  // An independent inverse: read the words back into a number and compare with the input.
  const VALUES: Record<string, number> = {
    Zero: 0,
    One: 1,
    Two: 2,
    Three: 3,
    Four: 4,
    Five: 5,
    Six: 6,
    Seven: 7,
    Eight: 8,
    Nine: 9,
    Ten: 10,
    Eleven: 11,
    Twelve: 12,
    Thirteen: 13,
    Fourteen: 14,
    Fifteen: 15,
    Sixteen: 16,
    Seventeen: 17,
    Eighteen: 18,
    Nineteen: 19,
    Twenty: 20,
    Thirty: 30,
    Forty: 40,
    Fifty: 50,
    Sixty: 60,
    Seventy: 70,
    Eighty: 80,
    Ninety: 90,
  };
  function readBack(words: string): bigint {
    const body = words.replace(/^Rupees /, "").replace(/ Only$/, "");
    let value = 0n;
    let pending = 0n; // lakhs and thousands of the current crore group
    let part = 0n; // the sub-thousand group being built
    for (const token of body.split(" ")) {
      if (token in VALUES) {
        part += BigInt(VALUES[token] ?? 0);
      } else if (token === "Hundred") {
        part *= 100n;
      } else if (token === "Thousand") {
        pending += part * 1000n;
        part = 0n;
      } else if (token === "Lakh") {
        pending += part * 100_000n;
        part = 0n;
      } else if (token === "Crore") {
        value = (value + pending + part) * 10_000_000n;
        pending = 0n;
        part = 0n;
      } else {
        throw new Error(`unexpected word ${token}`);
      }
    }
    return value + pending + part;
  }

  it("reads back to the same number for any whole amount (independent inverse parser)", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 9_999_999_999_999_999n }), (rupees) => {
        const words = amountInWords(`${rupees}.00`);
        expect(words).toMatch(/^Rupees [A-Z][A-Za-z ]+ Only$/);
        expect(readBack(words)).toBe(rupees);
        expect(words).not.toMatch(/ {2}| -/); // single spaces, no hyphens
      }),
      cfg,
    );
  });

  it("small amounts 0..1200 read back exactly (every boundary of the grammar)", () => {
    for (let n = 0; n <= 1200; n++) expect(readBack(amountInWords(`${n}.00`))).toBe(BigInt(n));
  });
});

// ---------------------------------------------------------------------------------------------------------------------

const inv = (id: string, date: string, total: string, dueDate: string | null = null): AgeingInput => ({
  id,
  number: id,
  date,
  dueDate,
  total,
});
const AS_OF = "2026-09-30";
const outstandings = (a: ReturnType<typeof allocateOldestFirst>) => a.invoices.map((i) => i.outstanding);

describe("allocateOldestFirst (AC-12): the oldest invoices are taken as paid first", () => {
  const three = [
    inv("a", "2026-04-10", "1000.00"),
    inv("b", "2026-05-10", "2000.00"),
    inv("c", "2026-06-10", "3000.00"),
  ];

  it("balance zero: everything is paid; nothing is left over", () => {
    const r = allocateOldestFirst({ balance: "0.00", invoices: three, asOf: AS_OF });
    expect(outstandings(r)).toEqual(["0.00", "0.00", "0.00"]);
    expect(r.invoices.map((i) => i.status)).toEqual(["paid", "paid", "paid"]);
    expect(r.invoices.map((i) => i.bucket)).toEqual([null, null, null]);
    expect([r.outstanding, r.earlier]).toEqual(["0.00", "0.00"]);
  });

  it("balance equal to the invoices: nothing is paid", () => {
    const r = allocateOldestFirst({ balance: "6000.00", invoices: three, asOf: AS_OF });
    expect(outstandings(r)).toEqual(["1000.00", "2000.00", "3000.00"]);
    expect(r.invoices.map((i) => i.status)).toEqual(["unpaid", "unpaid", "unpaid"]);
    expect([r.outstanding, r.earlier]).toEqual(["6000.00", "0.00"]);
  });

  it("a balance between: the oldest are paid first, one invoice is partly paid, the newest are untouched", () => {
    const r = allocateOldestFirst({ balance: "3500.50", invoices: three, asOf: AS_OF });
    // paid = 6000.00 - 3500.50 = 2499.50: invoice a fully, b by 1499.50, c not at all
    expect(r.invoices.map((i) => i.paid)).toEqual(["1000.00", "1499.50", "0.00"]);
    expect(outstandings(r)).toEqual(["0.00", "500.50", "3000.00"]);
    expect(r.invoices.map((i) => i.status)).toEqual(["paid", "partly_paid", "unpaid"]);
    expect([r.outstanding, r.earlier]).toEqual(["3500.50", "0.00"]);
  });

  it("a balance larger than the invoices: the rest is the separate 'earlier balance and other entries'", () => {
    const r = allocateOldestFirst({ balance: "7250.00", invoices: three, asOf: AS_OF });
    expect(outstandings(r)).toEqual(["1000.00", "2000.00", "3000.00"]);
    expect([r.outstanding, r.earlier]).toEqual(["6000.00", "1250.00"]);
  });

  it("a negative balance (the party holds a credit): everything is paid and the credit is the earlier line", () => {
    const r = allocateOldestFirst({ balance: "-400.00", invoices: three, asOf: AS_OF });
    expect(outstandings(r)).toEqual(["0.00", "0.00", "0.00"]);
    expect([r.outstanding, r.earlier]).toEqual(["0.00", "-400.00"]);
  });

  it("no invoices: the whole balance is the earlier line", () => {
    const r = allocateOldestFirst({ balance: "500.00", invoices: [], asOf: AS_OF });
    expect(r.invoices).toEqual([]);
    expect([r.outstanding, r.earlier]).toEqual(["0.00", "500.00"]);
    expect(allocateOldestFirst({ balance: "0.00", invoices: [], asOf: AS_OF }).earlier).toBe("0.00");
  });

  it("orders by invoice date, then by the order given, whatever order the caller listed them in", () => {
    const shuffled = [
      inv("late", "2026-06-10", "300.00"),
      inv("early", "2026-04-10", "100.00"),
      inv("tie-1", "2026-05-01", "50.00"),
      inv("tie-2", "2026-05-01", "50.00"),
    ];
    const r = allocateOldestFirst({ balance: "300.00", invoices: shuffled, asOf: AS_OF });
    expect(r.invoices.map((i) => i.id)).toEqual(["early", "tie-1", "tie-2", "late"]);
    // paid = 500 - 300 = 200: early 100, tie-1 50, tie-2 50, late none
    expect(outstandings(r)).toEqual(["0.00", "0.00", "0.00", "300.00"]);
  });

  it("puts what is outstanding into age buckets by due date (invoice date when there is none)", () => {
    const list = [
      inv("not-due", "2026-09-01", "100.00", "2026-10-15"),
      inv("recent", "2026-08-01", "200.00", "2026-09-10"), // 20 days
      inv("mid", "2026-07-01", "300.00", "2026-08-10"), // 51 days
      inv("old", "2026-05-01", "400.00", "2026-06-20"), // 102 days
      inv("no-due", "2026-07-15", "500.00"), // 77 days from the invoice date
    ];
    const r = allocateOldestFirst({ balance: "1500.00", invoices: list, asOf: AS_OF });
    expect(r.buckets).toEqual({
      not_due: "100.00",
      d1_30: "200.00",
      d31_60: "300.00",
      d61_90: "500.00",
      over_90: "400.00",
    });
    expect(Object.keys(r.buckets)).toEqual([...AGE_BUCKETS]);
    expect(r.invoices.find((i) => i.id === "recent")?.daysPastDue).toBe(20);
    expect(r.invoices.find((i) => i.id === "not-due")?.daysPastDue).toBeLessThan(0);
  });

  it("a paid invoice has no bucket and no days past due; the buckets only count what is outstanding", () => {
    const r = allocateOldestFirst({ balance: "3000.00", invoices: three, asOf: AS_OF });
    expect(r.invoices[0]).toMatchObject({ status: "paid", bucket: null, daysPastDue: null });
    expect(r.invoices[2]).toMatchObject({ status: "unpaid", bucket: "over_90" });
    expect(r.buckets.over_90).toBe("3000.00");
  });
});

describe("allocateOldestFirst: properties (against invariants and an independent big.js implementation)", () => {
  const dateArb = fc
    .integer({ min: 0, max: 400 })
    .map((d) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10));
  const totalArb = fc.bigInt({ min: 1n, max: 5_000_000n }).map((r) => `${r}.00`);
  const invoicesArb = fc.array(fc.record({ date: dateArb, total: totalArb, due: fc.option(dateArb, { nil: null }) }), {
    maxLength: 12,
  });
  const balanceArb = fc.bigInt({ min: -2_000_000_000n, max: 3_000_000_000n }).map((p) => {
    const sign = p < 0n ? "-" : "";
    const abs = p < 0n ? -p : p;
    return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
  });

  it("always: earlier + outstanding = balance; each invoice splits exactly; paid ones form an oldest prefix", () => {
    fc.assert(
      fc.property(invoicesArb, balanceArb, (rows, balance) => {
        const list = rows.map((r, i) => inv(`i${i}`, r.date, r.total, r.due));
        const r = allocateOldestFirst({ balance, invoices: list, asOf: "2027-03-31" });
        const B = new Big(balance);
        expect(new Big(r.earlier).plus(new Big(r.outstanding)).eq(B)).toBe(true);
        let sumOut = new Big("0");
        let sumTotal = new Big("0");
        for (const x of r.invoices) {
          const total = new Big(x.total);
          expect(new Big(x.paid).plus(new Big(x.outstanding)).eq(total)).toBe(true);
          expect(new Big(x.outstanding).gte("0") && new Big(x.outstanding).lte(total)).toBe(true);
          sumOut = sumOut.plus(new Big(x.outstanding));
          sumTotal = sumTotal.plus(total);
        }
        expect(sumOut.eq(new Big(r.outstanding))).toBe(true);
        const clamp = B.lte("0") ? new Big("0") : B.gte(sumTotal) ? sumTotal : B;
        expect(new Big(r.outstanding).eq(clamp)).toBe(true); // outstanding = the balance, clamped into [0, sum of invoices]
        // oldest first: no invoice is (partly) outstanding-free after one that still has something paid less... precisely:
        // once an invoice is not fully paid, every LATER invoice is fully unpaid
        let reachedOpen = false;
        for (const x of r.invoices) {
          if (reachedOpen) expect(x.status).toBe("unpaid");
          if (x.status !== "paid") reachedOpen = true;
        }
        // the order is by date
        for (let i = 1; i < r.invoices.length; i++) expect(r.invoices[i - 1]!.date <= r.invoices[i]!.date).toBe(true);
        // bucket totals add up to what is outstanding
        const bucketSum = Object.values(r.buckets).reduce((a, b) => a.plus(new Big(b)), new Big("0"));
        expect(bucketSum.eq(new Big(r.outstanding))).toBe(true);
      }),
      cfg,
    );
  });
});
