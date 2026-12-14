import { describe, expect, it } from "vitest";
import { indentClass, reportHref, textParam, toSearchParams, voucherHref } from "./links";

const company = "00000000-0000-4000-8000-00000000a001";

describe("reportHref", () => {
  it("builds a report URL with its filters, leaving empty values out", () => {
    expect(reportHref(company, "/ledger", { ledgerId: "abc", from: "2026-04-01", to: "2027-03-31" })).toBe(
      `/companies/${company}/reports/ledger?ledgerId=abc&from=2026-04-01&to=2027-03-31`,
    );
    expect(reportHref(company, "/day-book", { from: "", to: undefined })).toBe(
      `/companies/${company}/reports/day-book`,
    );
    expect(reportHref(company, "")).toBe(`/companies/${company}/reports`);
  });

  it("encodes values instead of trusting them", () => {
    expect(reportHref(company, "/ledger", { ledgerId: "a&b=c#d" })).toBe(
      `/companies/${company}/reports/ledger?ledgerId=a%26b%3Dc%23d`,
    );
  });
});

describe("voucherHref", () => {
  it("points at the voucher detail page", () => {
    expect(voucherHref(company, "v-1")).toBe(`/companies/${company}/vouchers/v-1`);
  });
});

describe("textParam", () => {
  it("returns a single string and treats a missing or repeated value as empty", () => {
    expect(textParam({ from: "2026-04-01" }, "from")).toBe("2026-04-01");
    expect(textParam({}, "from")).toBe("");
    expect(textParam({ from: ["a", "b"] }, "from")).toBe("");
    expect(textParam({ from: undefined }, "from")).toBe("");
  });
});

describe("toSearchParams", () => {
  it("keeps a single value as a string and repeated values as an array", () => {
    const sp = toSearchParams(new URLSearchParams("from=2026-04-01&to=2026-04-30&to=2026-05-31&ledgerId="));
    expect(sp).toEqual({ from: "2026-04-01", to: ["2026-04-30", "2026-05-31"], ledgerId: "" });
  });
});

describe("indentClass", () => {
  it("indents by depth and stays inside the table", () => {
    expect(indentClass(0)).toBe("");
    expect(indentClass(1)).toBe("ml-4");
    expect(indentClass(10)).toBe("ml-40");
    expect(indentClass(99)).toBe("ml-40");
    expect(indentClass(-3)).toBe("");
  });
});
