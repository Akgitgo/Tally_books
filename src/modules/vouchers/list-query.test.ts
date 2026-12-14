import { describe, expect, it } from "vitest";
import { escapeLike, likePattern, parseVoucherListQuery, voucherListQuerySchema } from "./schemas";

const defaults = {
  status: null,
  type: null,
  q: null,
  from: null,
  to: null,
  sort: "date",
  dir: "desc",
  page: 1,
  size: 50,
};

describe("the voucher list query (search parameters)", () => {
  it("falls back to newest first, page 1, fifty to a page when nothing is given", () => {
    expect(parseVoucherListQuery()).toEqual(defaults);
    expect(parseVoucherListQuery({})).toEqual(defaults);
  });

  it("reads valid values, including a repeated parameter (the first one counts)", () => {
    expect(
      parseVoucherListQuery({
        status: "posted",
        type: ["payment", "journal"],
        q: "  rent   april ",
        from: "2026-04-01",
        to: "2027-03-31",
        sort: "amount",
        dir: "asc",
        page: "3",
        size: "25",
      }),
    ).toEqual({
      status: "posted",
      type: "payment",
      q: "rent april",
      from: "2026-04-01",
      to: "2027-03-31",
      sort: "amount",
      dir: "asc",
      page: 3,
      size: 25,
    });
  });

  it("ignores every value that is not valid, and never throws", () => {
    const parsed = parseVoucherListQuery({
      status: "all",
      type: "sales",
      q: "   ",
      from: "2026-02-30",
      to: "yesterday",
      sort: "narration; DROP TABLE app.vouchers",
      dir: "sideways",
      page: "-4",
      size: "1000",
    });
    expect(parsed).toEqual(defaults);
    for (const junk of [undefined, null, 5, {}, [], [[]], Symbol.for("x")]) {
      expect(() => voucherListQuerySchema.parse({ status: junk, page: junk, q: junk, sort: junk })).not.toThrow();
    }
  });

  it("limits the page number and page size to what the list can show", () => {
    expect(parseVoucherListQuery({ page: "0" }).page).toBe(1);
    expect(parseVoucherListQuery({ page: "1.5" }).page).toBe(1);
    expect(parseVoucherListQuery({ page: "99999999999" }).page).toBe(1);
    expect(parseVoucherListQuery({ page: "1000000" }).page).toBe(1_000_000);
    for (const size of ["10", "25", "50", "100"]) expect(parseVoucherListQuery({ size }).size).toBe(Number(size));
    for (const size of ["0", "7", "200", "abc", ""]) expect(parseVoucherListQuery({ size }).size).toBe(50);
  });

  it("cuts a very long search at 100 characters and refuses control characters", () => {
    expect(parseVoucherListQuery({ q: "x".repeat(500) }).q).toBe("x".repeat(100));
    expect(parseVoucherListQuery({ q: "a\u0000b" }).q).toBeNull();
    expect(parseVoucherListQuery({ q: "line one\nline two" }).q).toBe("line one line two");
  });

  it("accepts only real calendar dates", () => {
    expect(parseVoucherListQuery({ from: "2028-02-29" }).from).toBe("2028-02-29");
    expect(parseVoucherListQuery({ from: "2027-02-29" }).from).toBeNull();
    expect(parseVoucherListQuery({ from: "1899-12-31" }).from).toBeNull();
    expect(parseVoucherListQuery({ to: "2026-4-1" }).to).toBeNull();
  });
});

describe("LIKE patterns", () => {
  it("matches typed text literally: % and _ are escaped", () => {
    expect(escapeLike("50%_off!")).toBe("50!%!_off!!");
    expect(likePattern("rent")).toBe("%rent%");
    expect(likePattern("100%")).toBe("%100!%%");
    expect(likePattern("")).toBeNull();
    expect(likePattern(null)).toBeNull();
    expect(likePattern(undefined)).toBeNull();
  });
});
