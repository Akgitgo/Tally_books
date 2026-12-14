import { describe, expect, it } from "vitest";
import {
  ariaSortFor,
  buildHref,
  compareDecimalStrings,
  compareIsoDates,
  compareText,
  describeRange,
  filterRows,
  nextSort,
  normalizeSearch,
  pageRange,
  pageWindow,
  sortRows,
  wholeNumber,
} from "./logic";

interface Row {
  id: string;
  name: string | null;
  amount: string | null;
  date: string | null;
}

const rows: Row[] = [
  { id: "a", name: "Rent", amount: "25000.00", date: "2026-04-10" },
  { id: "b", name: "electricity", amount: "3120.00", date: "2026-04-12" },
  { id: "c", name: "Goods", amount: "38400.50", date: "2026-04-11" },
  { id: "d", name: null, amount: null, date: null },
  { id: "e", name: "Bank", amount: "3120.00", date: "2026-04-12" },
  { id: "f", name: "Credit", amount: "-100.00", date: "2025-12-31" },
];
const ids = (list: Row[]) => list.map((r) => r.id);

describe("compareDecimalStrings", () => {
  it("orders amounts exactly, by value and not as text", () => {
    expect(compareDecimalStrings("9.00", "10.00")).toBe(-1);
    expect(compareDecimalStrings("10.00", "9.00")).toBe(1);
    expect(compareDecimalStrings("100", "100.00")).toBe(0);
    expect(compareDecimalStrings("-5.00", "2.00")).toBe(-1);
    expect(compareDecimalStrings("-5.00", "-50.00")).toBe(1);
    expect(compareDecimalStrings("0.00", "0.01")).toBe(-1);
  });

  it("is exact beyond what a JavaScript number can hold", () => {
    // 9,999,999,999,999,999.99 and ...98 are the same double; as Money they differ by one paisa.
    expect(compareDecimalStrings("9999999999999999.99", "9999999999999999.98")).toBe(1);
    expect(compareDecimalStrings("9999999999999999.98", "9999999999999999.99")).toBe(-1);
  });

  it("puts text that is not an amount after every amount", () => {
    expect(compareDecimalStrings("5.00", "abc")).toBe(-1);
    expect(compareDecimalStrings("abc", "5.00")).toBe(1);
    expect(compareDecimalStrings("abc", "abd")).toBeLessThan(0);
  });
});

describe("compareText and compareIsoDates", () => {
  it("ignores case and orders digits by value", () => {
    expect(compareText("apple", "Banana")).toBeLessThan(0);
    expect(compareText("Item 2", "item 10")).toBeLessThan(0);
    expect(compareText("same", "SAME")).toBe(0);
  });

  it("orders ISO dates without a Date object", () => {
    expect(compareIsoDates("2026-04-09", "2026-04-10")).toBe(-1);
    expect(compareIsoDates("2027-01-01", "2026-12-31")).toBe(1);
    expect(compareIsoDates("2026-04-10", "2026-04-10")).toBe(0);
  });
});

describe("sortRows", () => {
  it("sorts text ascending and descending, empty values always last", () => {
    const spec = (dir: "asc" | "desc") => ({ value: (r: Row) => r.name, type: "text" as const, dir });
    expect(ids(sortRows(rows, spec("asc")))).toEqual(["e", "f", "b", "c", "a", "d"]);
    expect(ids(sortRows(rows, spec("desc")))).toEqual(["a", "c", "b", "f", "e", "d"]);
  });

  it("sorts decimal strings by value, including negatives, without float math", () => {
    const spec = (dir: "asc" | "desc") => ({ value: (r: Row) => r.amount, type: "decimal" as const, dir });
    expect(ids(sortRows(rows, spec("asc")))).toEqual(["f", "b", "e", "a", "c", "d"]);
    expect(ids(sortRows(rows, spec("desc")))).toEqual(["c", "a", "b", "e", "f", "d"]);
  });

  it("sorts dates", () => {
    const spec = { value: (r: Row) => r.date, type: "date" as const, dir: "asc" as const };
    expect(ids(sortRows(rows, spec))).toEqual(["f", "a", "c", "b", "e", "d"]);
  });

  it("is stable: equal values keep their original order in both directions", () => {
    // b and e both have 3120.00 and 2026-04-12.
    const asc = sortRows(rows, { value: (r) => r.amount, type: "decimal", dir: "asc" });
    const desc = sortRows(rows, { value: (r) => r.amount, type: "decimal", dir: "desc" });
    expect(ids(asc).indexOf("b")).toBeLessThan(ids(asc).indexOf("e"));
    expect(ids(desc).indexOf("b")).toBeLessThan(ids(desc).indexOf("e"));
  });

  it("returns a copy in the original order when there is no sort, and never mutates its input", () => {
    const before = ids(rows);
    const copy = sortRows(rows, null);
    expect(ids(copy)).toEqual(before);
    expect(copy).not.toBe(rows);
    sortRows(rows, { value: (r) => r.name, type: "text", dir: "asc" });
    expect(ids(rows)).toEqual(before);
  });
});

describe("nextSort and ariaSortFor", () => {
  it("cycles ascending, descending, none, and starts over on another column", () => {
    const first = nextSort(null, "date");
    expect(first).toEqual({ key: "date", dir: "asc" });
    const second = nextSort(first, "date");
    expect(second).toEqual({ key: "date", dir: "desc" });
    expect(nextSort(second, "date")).toBeNull();
    expect(nextSort(second, "amount")).toEqual({ key: "amount", dir: "asc" });
  });

  it("reports aria-sort only for the sorted column", () => {
    expect(ariaSortFor({ key: "date", dir: "asc" }, "date")).toBe("ascending");
    expect(ariaSortFor({ key: "date", dir: "desc" }, "date")).toBe("descending");
    expect(ariaSortFor({ key: "date", dir: "desc" }, "amount")).toBe("none");
    expect(ariaSortFor(null, "date")).toBe("none");
  });
});

describe("filterRows", () => {
  const text = (r: Row) => [r.name, r.amount].filter(Boolean).join(" ");

  it("matches case-insensitively and requires every word, in any order", () => {
    expect(ids(filterRows(rows, "ELEC", text))).toEqual(["b"]);
    expect(ids(filterRows(rows, "3120 elec", text))).toEqual(["b"]);
    expect(ids(filterRows(rows, "3120", text))).toEqual(["b", "e"]);
    expect(ids(filterRows(rows, "rent nothing", text))).toEqual([]);
  });

  it("keeps everything for an empty or blank query", () => {
    expect(filterRows(rows, "", text)).toHaveLength(rows.length);
    expect(filterRows(rows, "   ", text)).toHaveLength(rows.length);
  });

  it("collapses whitespace in both the query and the text", () => {
    expect(normalizeSearch("  Goods   BOUGHT ")).toBe("goods bought");
    expect(ids(filterRows([{ id: "x", name: "Goods   bought", amount: null, date: null }], " goods  bought ", text))).toEqual([
      "x",
    ]);
  });
});

describe("pageRange", () => {
  it("describes the first, a middle and the last page", () => {
    expect(pageRange(312, 1, 25)).toMatchObject({ page: 1, pageCount: 13, offset: 0, from: 1, to: 25, rowCount: 312 });
    expect(pageRange(312, 2, 25)).toMatchObject({ page: 2, offset: 25, from: 26, to: 50 });
    expect(pageRange(312, 13, 25)).toMatchObject({ page: 13, offset: 300, from: 301, to: 312 });
  });

  it("clamps a page past the end or before the start", () => {
    expect(pageRange(312, 99, 25).page).toBe(13);
    expect(pageRange(312, 0, 25).page).toBe(1);
    expect(pageRange(312, -4, 25).page).toBe(1);
    expect(pageRange(312, Number.NaN, 25).page).toBe(1);
  });

  it("handles no rows, one row and an exact multiple", () => {
    expect(pageRange(0, 1, 50)).toMatchObject({ page: 1, pageCount: 1, from: 0, to: 0, rowCount: 0 });
    expect(pageRange(1, 1, 50)).toMatchObject({ from: 1, to: 1, pageCount: 1 });
    expect(pageRange(100, 2, 50)).toMatchObject({ pageCount: 2, from: 51, to: 100 });
    expect(pageRange(101, 3, 50)).toMatchObject({ pageCount: 3, from: 101, to: 101 });
  });

  it("describes the range in words", () => {
    expect(describeRange(pageRange(312, 2, 25))).toBe("Showing 26-50 of 312");
    expect(describeRange(pageRange(3, 1, 25))).toBe("Showing 3 of 3");
    expect(describeRange(pageRange(0, 1, 25), "vouchers")).toBe("No vouchers");
  });
});

describe("pageWindow", () => {
  it("lists every page when there are few", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("collapses the far pages into gaps and always keeps first, last and the current page", () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, 5, "gap", 20]);
    expect(pageWindow(4, 20)).toEqual([1, 2, 3, 4, 5, "gap", 20]);
    expect(pageWindow(10, 20)).toEqual([1, "gap", 9, 10, 11, "gap", 20]);
    expect(pageWindow(20, 20)).toEqual([1, "gap", 16, 17, 18, 19, 20]);
    for (let p = 1; p <= 20; p += 1) {
      const items = pageWindow(p, 20);
      expect(items).toContain(p);
      expect(items[0]).toBe(1);
      expect(items.at(-1)).toBe(20);
      expect(items.length).toBeLessThanOrEqual(7);
    }
  });
});

describe("wholeNumber and buildHref", () => {
  it("accepts only positive whole numbers", () => {
    expect(wholeNumber("3", 1)).toBe(3);
    expect(wholeNumber(7, 1)).toBe(7);
    for (const bad of ["0", "-2", "1.5", "abc", "", "1e3", null, undefined, Number.NaN, "9999999999"]) {
      expect(wholeNumber(bad, 1)).toBe(1);
    }
  });

  it("leaves empty parameters out and encodes the rest", () => {
    const base = "/companies/x/vouchers";
    expect(buildHref(base, {})).toBe(base);
    expect(buildHref(base, { status: null, type: undefined, q: "" })).toBe(base);
    expect(buildHref(base, { status: "posted", page: 2 })).toBe(`${base}?status=posted&page=2`);
    expect(buildHref(base, { q: "a&b c" })).toBe(`${base}?q=a%26b+c`);
  });
});
