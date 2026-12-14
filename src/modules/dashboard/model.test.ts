import { describe, expect, it } from "vitest";
import {
  actionLabel,
  activityTime,
  buildChecklist,
  buildMonthBars,
  chartMonthKeys,
  clampShare,
  describeBars,
  entityLabel,
  hasOpenSteps,
  monthBounds,
  monthKey,
  monthLabel,
  monthsInRange,
  partiesText,
  pickCurrentYear,
  type SetupCounts,
} from "./model";

const Y2526 = { id: "a", startDate: "2025-04-01", endDate: "2026-03-31" };
const Y2627 = { id: "b", startDate: "2026-04-01", endDate: "2027-03-31" };

describe("pickCurrentYear", () => {
  it("returns the year that contains today", () => {
    expect(pickCurrentYear([Y2526, Y2627], "2026-12-01")).toEqual({ year: Y2627, relation: "current" });
    expect(pickCurrentYear([Y2627, Y2526], "2026-03-31")).toEqual({ year: Y2526, relation: "current" });
    expect(pickCurrentYear([Y2526, Y2627], "2026-04-01")?.year.id).toBe("b");
    expect(pickCurrentYear([Y2526, Y2627], "2027-03-31")?.year.id).toBe("b");
  });

  it("falls back to the latest year and says how today relates to it", () => {
    expect(pickCurrentYear([Y2526, Y2627], "2027-04-01")).toEqual({ year: Y2627, relation: "past" });
    expect(pickCurrentYear([Y2526, Y2627], "2024-01-01")).toEqual({ year: Y2627, relation: "future" });
  });

  it("has nothing to pick without a year", () => {
    expect(pickCurrentYear([], "2026-12-01")).toBeNull();
  });
});

describe("calendar months", () => {
  it("reads month keys and labels without a Date", () => {
    expect(monthKey("2026-04-15")).toBe("2026-04");
    expect(monthLabel("2026-04")).toBe("Apr");
    expect(monthLabel("2026-04", true)).toBe("Apr 2026");
    expect(monthLabel("nonsense")).toBe("nonsense");
    expect(monthLabel("2026-13")).toBe("2026-13");
  });

  it("finds the first and last day of a month, leap years included", () => {
    expect(monthBounds("2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthBounds("2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthBounds("2024-02-10")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthBounds("2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthBounds("2100-02-10")).toEqual({ from: "2100-02-01", to: "2100-02-28" });
    expect(monthBounds("2000-02-10")).toEqual({ from: "2000-02-01", to: "2000-02-29" });
    expect(monthBounds("garbage")).toBeNull();
  });

  it("lists months across a year boundary, oldest first", () => {
    expect(monthsInRange("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsInRange("2026-04", "2026-04")).toEqual(["2026-04"]);
    expect(monthsInRange("2026-05", "2026-04")).toEqual([]);
    expect(monthsInRange("x", "2026-04")).toEqual([]);
  });

  it("keeps only the last `cap` months of a very long range", () => {
    const keys = monthsInRange("2020-01", "2026-12", 12);
    expect(keys).toHaveLength(12);
    expect(keys[0]).toBe("2026-01");
    expect(keys[11]).toBe("2026-12");
  });
});

describe("the voucher-count chart", () => {
  it("draws the months from the start of the year to the current month", () => {
    expect(chartMonthKeys(Y2627, "2026-12-01", [])).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
  });

  it("never goes past the end of the year, and never before its start", () => {
    expect(chartMonthKeys(Y2526, "2026-12-01", [])).toHaveLength(12);
    expect(chartMonthKeys(Y2526, "2026-12-01", [])[11]).toBe("2026-03");
    expect(chartMonthKeys(Y2627, "2026-01-15", [])).toEqual(["2026-04"]);
  });

  it("reaches the last month that has a posted voucher when that is later than today", () => {
    expect(chartMonthKeys(Y2627, "2026-06-10", ["2026-04", "2026-08"]).at(-1)).toBe("2026-08");
  });

  it("builds one bar per month with whole-number heights relative to the tallest", () => {
    const bars = buildMonthBars(
      ["2026-04", "2026-05", "2026-06"],
      [
        { month: "2026-04", count: 11 },
        { month: "2026-06", count: 1 },
      ],
    );
    expect(bars.map((b) => [b.label, b.count, b.height])).toEqual([
      ["Apr", 11, 100],
      ["May", 0, 0],
      ["Jun", 1, 9],
    ]);
    expect(bars[0]?.longLabel).toBe("Apr 2026");
  });

  it("never draws a non-zero count thinner than a sliver", () => {
    const bars = buildMonthBars(
      ["2026-04", "2026-05"],
      [
        { month: "2026-04", count: 1000 },
        { month: "2026-05", count: 1 },
      ],
    );
    expect(bars[1]?.height).toBe(6);
  });

  it("describes the bars in words", () => {
    const bars = buildMonthBars(
      ["2026-04", "2026-05", "2026-06"],
      [
        { month: "2026-04", count: 11 },
        { month: "2026-06", count: 1 },
      ],
    );
    expect(describeBars(bars)).toBe("Apr 2026: 11 vouchers. May 2026: none. Jun 2026: 1 voucher.");
  });
});

describe("the getting started checklist", () => {
  const none: SetupCounts = { years: 0, groups: 0, ledgers: 0, parties: 0, posted: 0 };
  const all: SetupCounts = { years: 1, groups: 26, ledgers: 9, parties: 2, posted: 11 };
  const OWNER = [
    "accounts.manage",
    "accounts.view",
    "fy.manage",
    "fy.view",
    "vouchers.create",
    "vouchers.post",
    "vouchers.view",
  ];

  it("lists the five steps in order, each open for an empty company", () => {
    const items = buildChecklist(OWNER, none);
    expect(items.map((i) => i.key)).toEqual(["year", "chart", "ledger", "party", "voucher"]);
    expect(items.every((i) => !i.done)).toBe(true);
    expect(items.map((i) => i.path)).toEqual([
      "/financial-years",
      "/accounts",
      "/accounts",
      "/parties",
      "/vouchers/new",
    ]);
    expect(hasOpenSteps(items)).toBe(true);
  });

  it("marks a step done only when the data it creates exists", () => {
    const items = buildChecklist(OWNER, { ...none, years: 1, groups: 26 });
    expect(items.map((i) => [i.key, i.done])).toEqual([
      ["year", true],
      ["chart", true],
      ["ledger", false],
      ["party", false],
      ["voucher", false],
    ]);
  });

  it("has nothing open when everything is done", () => {
    expect(hasOpenSteps(buildChecklist(OWNER, all))).toBe(false);
  });

  it("leaves out a step whose state the member may not see, and flags what they may not do", () => {
    const viewer = buildChecklist(["accounts.view", "fy.view", "vouchers.view"], none);
    expect(viewer).toHaveLength(5);
    expect(viewer.every((i) => !i.canDo)).toBe(true);
    expect(viewer.find((i) => i.key === "voucher")?.path).toBe("/vouchers");

    const accountsOnly = buildChecklist(["accounts.view"], none);
    expect(accountsOnly.map((i) => i.key)).toEqual(["chart", "ledger", "party"]);
    expect(buildChecklist([], none)).toEqual([]);
  });
});

describe("audit events in words", () => {
  it("names the record kind", () => {
    expect(entityLabel("vouchers")).toBe("Voucher");
    expect(entityLabel("financial_years")).toBe("Financial year");
    expect(entityLabel("account_groups")).toBe("Account group");
    expect(entityLabel("some_new_table")).toBe("Some new table");
    expect(entityLabel("toString")).toBe("ToString");
  });

  it("names what happened", () => {
    expect(actionLabel("trigger", "insert")).toBe("Added");
    expect(actionLabel("trigger", "update")).toBe("Changed");
    expect(actionLabel("trigger", "delete")).toBe("Removed");
    expect(actionLabel("app", "accounts.starter_chart_applied")).toBe("Starter chart applied");
    expect(actionLabel("app", "invitation.link_issued")).toBe("Link issued");
  });

  it("writes the time in India time without a year unless asked", () => {
    expect(activityTime("2026-11-30 14:35")).toBe("30 Nov, 14:35");
    expect(activityTime("2026-11-30 14:35", true)).toBe("30 Nov 2026, 14:35");
    expect(activityTime("whenever")).toBe("whenever");
  });
});

describe("money position helpers", () => {
  it("keeps a non-zero side from drawing nothing, and never lets one side take everything", () => {
    expect(clampShare(50, false, false)).toBe(50);
    expect(clampShare(0, false, false)).toBe(1);
    expect(clampShare(100, false, false)).toBe(99);
    expect(clampShare(100, false, true)).toBe(100);
    expect(clampShare(0, true, false)).toBe(0);
    expect(clampShare(null, false, false)).toBeNull();
    expect(clampShare(0, true, true)).toBeNull();
  });

  it("counts parties", () => {
    expect(partiesText(1)).toBe("1 party");
    expect(partiesText(0)).toBe("0 parties");
    expect(partiesText(3)).toBe("3 parties");
  });
});
