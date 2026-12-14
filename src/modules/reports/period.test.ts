import { describe, expect, it } from "vitest";
import {
  addDays,
  defaultPeriod,
  isReportDate,
  matchingYearId,
  parsePeriod,
  PERIOD_MESSAGES,
  readableDate,
  readLedgerParam,
  readPeriodParams,
  todayInIndia,
  type ReportYear,
} from "./period";

const year = (id: string, label: string, startDate: string, endDate: string): ReportYear => ({
  id,
  label,
  startDate,
  endDate,
  status: "open",
});

describe("isReportDate", () => {
  it.each(["2026-04-01", "2000-01-01", "2100-12-31", "2024-02-29", "2000-02-29", "2026-12-31"])("accepts %s", (d) => {
    expect(isReportDate(d)).toBe(true);
  });

  it.each([
    "2026-02-29", // not a leap year
    "2100-02-29", // 2100 is not a leap year
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2026-04-00",
    "1999-12-31", // the lower bound is 2000-01-01
    "1900-01-01",
    "2101-01-01",
    "26-04-01",
    "2026-4-1",
    "2026/04/01",
    "2026-04-01T00:00:00Z",
    " 2026-04-01",
    "2026-04-01 ",
    "",
    "abc",
    "٢٠٢٦-٠٤-٠١",
  ])("rejects %j", (d) => {
    expect(isReportDate(d)).toBe(false);
  });

  it("rejects anything that is not a string", () => {
    expect(isReportDate(20260401)).toBe(false);
    expect(isReportDate(null)).toBe(false);
    expect(isReportDate(undefined)).toBe(false);
    expect(isReportDate({})).toBe(false);
  });
});

describe("parsePeriod", () => {
  it("accepts a valid period, including a single day", () => {
    expect(parsePeriod({ from: "2026-04-01", to: "2027-03-31" })).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(parsePeriod({ from: "2026-04-12", to: "2026-04-12" })).toEqual({ from: "2026-04-12", to: "2026-04-12" });
  });

  it("drops unknown keys", () => {
    expect(parsePeriod({ from: "2026-04-01", to: "2026-04-30", companyId: "x" })).toEqual({
      from: "2026-04-01",
      to: "2026-04-30",
    });
  });

  it.each([
    [{ from: "2026-04-02", to: "2026-04-01" }],
    [{ from: "2026-04-01" }],
    [{ to: "2026-04-01" }],
    [{ from: "2026-02-30", to: "2026-03-01" }],
    [{ from: "1800-01-01", to: "2026-03-01" }],
    [{ from: "2026-01-01", to: "2200-03-01" }],
    [{ from: ["2026-01-01"], to: "2026-03-01" }],
    [null],
    ["2026-04-01"],
  ])("rejects %j", (raw) => {
    expect(parsePeriod(raw)).toBeNull();
  });
});

describe("readPeriodParams (untrusted query string)", () => {
  it("is 'none' when neither date is given, or both are blank", () => {
    expect(readPeriodParams({})).toEqual({ kind: "none" });
    expect(readPeriodParams({ from: "", to: "" })).toEqual({ kind: "none" });
  });

  it("is ok for a valid pair", () => {
    expect(readPeriodParams({ from: "2026-04-01", to: "2026-04-30" })).toEqual({
      kind: "ok",
      period: { from: "2026-04-01", to: "2026-04-30" },
    });
  });

  it("asks for both dates when only one is present or one is blank", () => {
    expect(readPeriodParams({ from: "2026-04-01" })).toEqual({ kind: "invalid", message: PERIOD_MESSAGES.both });
    expect(readPeriodParams({ to: "2026-04-01" })).toEqual({ kind: "invalid", message: PERIOD_MESSAGES.both });
    expect(readPeriodParams({ from: "", to: "2026-04-01" })).toEqual({
      kind: "invalid",
      message: PERIOD_MESSAGES.both,
    });
  });

  it("rejects repeated parameters, bad dates and from after to, with a fixed message", () => {
    const invalid = { kind: "invalid", message: PERIOD_MESSAGES.invalid };
    expect(readPeriodParams({ from: ["2026-04-01", "2026-05-01"], to: "2026-06-01" })).toEqual(invalid);
    expect(readPeriodParams({ from: "2026-04-01", to: ["2026-06-01"] })).toEqual(invalid);
    expect(readPeriodParams({ from: "yesterday", to: "today" })).toEqual(invalid);
    expect(readPeriodParams({ from: "2026-05-01", to: "2026-04-01" })).toEqual(invalid);
    expect(readPeriodParams({ from: "2026-04-01'; DROP TABLE app.vouchers;--", to: "2026-04-30" })).toEqual(invalid);
  });
});

describe("readLedgerParam", () => {
  const id = "0b9e8a3c-1d52-4f6e-9c1a-2f7d4e5a6b7c";
  it("is none for a missing or blank value", () => {
    expect(readLedgerParam({})).toEqual({ kind: "none" });
    expect(readLedgerParam({ ledgerId: "" })).toEqual({ kind: "none" });
  });
  it("accepts an id and normalises its case", () => {
    expect(readLedgerParam({ ledgerId: id })).toEqual({ kind: "ok", ledgerId: id });
    expect(readLedgerParam({ ledgerId: id.toUpperCase() })).toEqual({ kind: "ok", ledgerId: id });
  });
  it.each(["abc", `${id}x`, `${id}'`, "1 OR 1=1", "../../etc/passwd", id.replace(/-/g, "")])("rejects %j", (bad) => {
    expect(readLedgerParam({ ledgerId: bad })).toEqual({ kind: "invalid" });
  });
  it("rejects a repeated parameter", () => {
    expect(readLedgerParam({ ledgerId: [id, id] })).toEqual({ kind: "invalid" });
  });
});

describe("todayInIndia", () => {
  it("uses UTC+05:30, so 1 a.m. IST on the 1st is not 'yesterday'", () => {
    expect(todayInIndia(new Date("2026-03-31T19:30:00Z"))).toBe("2026-04-01"); // 01:00 IST on 1 April
    expect(todayInIndia(new Date("2026-03-31T18:29:59Z"))).toBe("2026-03-31"); // 23:59:59 IST on 31 March
    expect(todayInIndia(new Date("2026-11-30T09:00:00Z"))).toBe("2026-11-30");
  });
});

describe("defaultPeriod", () => {
  const years = [
    year("a", "2024-25", "2024-04-01", "2025-03-31"),
    year("b", "2026-27", "2026-04-01", "2027-03-31"),
    year("c", "2025-26", "2025-04-01", "2026-03-31"),
  ];
  it("is the year containing today", () => {
    expect(defaultPeriod(years, "2025-06-15")).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(defaultPeriod(years, "2026-04-01")).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(defaultPeriod(years, "2026-03-31")).toEqual({ from: "2025-04-01", to: "2026-03-31" });
  });
  it("is the latest year when today is in none of them", () => {
    expect(defaultPeriod(years, "2030-01-01")).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(defaultPeriod(years, "2020-01-01")).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });
  it("is null with no financial year", () => {
    expect(defaultPeriod([], "2026-11-30")).toBeNull();
  });
});

describe("matchingYearId", () => {
  const years = [year("a", "2025-26", "2025-04-01", "2026-03-31"), year("b", "2026-27", "2026-04-01", "2027-03-31")];
  it("finds the year whose dates are exactly the period", () => {
    expect(matchingYearId(years, { from: "2026-04-01", to: "2027-03-31" })).toBe("b");
  });
  it("is empty for custom dates or no period", () => {
    expect(matchingYearId(years, { from: "2026-04-01", to: "2026-04-30" })).toBe("");
    expect(matchingYearId(years, null)).toBe("");
  });
});

describe("readableDate", () => {
  it("writes day, month name and year", () => {
    expect(readableDate("2026-04-01")).toBe("1 Apr 2026");
    expect(readableDate("2027-03-31")).toBe("31 Mar 2027");
  });
  it("returns anything else unchanged", () => {
    expect(readableDate("soon")).toBe("soon");
  });
});

describe("addDays", () => {
  it("moves across month, year and leap-day boundaries", () => {
    expect(addDays("2026-04-01", -1)).toBe("2026-03-31");
    expect(addDays("2027-03-31", 1)).toBe("2027-04-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-04-01", 0)).toBe("2026-04-01");
  });
  it("is null for a date that is not a report date, a fraction, or a result outside 2000..2100", () => {
    expect(addDays("2026-02-30", 1)).toBeNull();
    expect(addDays("soon", 1)).toBeNull();
    expect(addDays("2026-04-01", 0.5)).toBeNull();
    expect(addDays("2000-01-01", -1)).toBeNull();
    expect(addDays("2100-12-31", 1)).toBeNull();
  });
});
