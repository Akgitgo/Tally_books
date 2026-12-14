import { describe, expect, it } from "vitest";
import { suggestFinancialYear } from "./suggest";

const d = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("suggestFinancialYear (provisional, presentation only)", () => {
  it.each([
    ["2026-04-01", 4, "2026-27", "2026-04-01", "2027-03-31"],
    ["2026-11-29", 4, "2026-27", "2026-04-01", "2027-03-31"],
    ["2027-03-31", 4, "2026-27", "2026-04-01", "2027-03-31"], // the last day belongs to the old year
    ["2027-04-01", 4, "2027-28", "2027-04-01", "2028-03-31"],
    ["2026-01-15", 4, "2025-26", "2025-04-01", "2026-03-31"],
    ["2099-06-01", 4, "2099-00", "2099-04-01", "2100-03-31"], // century wrap of the two-digit suffix
    ["2026-03-15", 1, "2026", "2026-01-01", "2026-12-31"], // calendar year
    ["2026-12-31", 1, "2026", "2026-01-01", "2026-12-31"],
    ["2026-07-10", 7, "2026-27", "2026-07-01", "2027-06-30"],
    ["2026-02-10", 3, "2025-26", "2025-03-01", "2026-02-28"],
    ["2027-02-10", 3, "2026-27", "2026-03-01", "2027-02-28"],
    ["2028-02-10", 3, "2027-28", "2027-03-01", "2028-02-29"], // leap year end
  ])("%s with start month %i -> %s (%s .. %s)", (today, month, label, start, end) => {
    expect(suggestFinancialYear(month, d(today))).toEqual({ label, startDate: start, endDate: end });
  });

  it("depends on the UTC date only, never on the machine's time zone", () => {
    expect(suggestFinancialYear(4, new Date("2027-03-31T23:59:59Z")).label).toBe("2026-27");
    expect(suggestFinancialYear(4, new Date("2027-04-01T00:00:00Z")).label).toBe("2027-28");
  });

  it.each([0, 13, -1, 1.5, Number.NaN])("rejects start month %s", (m) => {
    expect(() => suggestFinancialYear(m, d("2026-04-01"))).toThrow(RangeError);
  });
});
