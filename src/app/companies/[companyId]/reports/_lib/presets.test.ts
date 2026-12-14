import { describe, expect, it } from "vitest";
import { buildAsOnPresets, buildPresets, monthRange, yearContaining } from "./presets";

describe("monthRange", () => {
  it("returns the whole calendar month of today and of the month before", () => {
    expect(monthRange("2026-12-01", 0)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2026-12-31", -1)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthRange("2026-07-15", 0)).toEqual({ from: "2026-07-01", to: "2026-07-31" });
  });

  it("rolls the year over in January and knows leap Februaries", () => {
    expect(monthRange("2027-01-10", -1)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2024-03-15", -1)).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthRange("2026-03-15", -1)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthRange("2100-03-01", -1)).toEqual({ from: "2100-02-01", to: "2100-02-28" }); // 2100 is not a leap year
    expect(monthRange("2000-03-01", -1)).toEqual({ from: "2000-02-01", to: "2000-02-29" });
  });

  it("refuses text that is not a date and months outside 2000 to 2100", () => {
    expect(monthRange("not a date", 0)).toBeNull();
    expect(monthRange("2026-1-1", 0)).toBeNull();
    expect(monthRange("2000-01-05", -1)).toBeNull();
    expect(monthRange("1999-12-31", 0)).toBeNull();
    expect(monthRange("2000-01-31", 0)).toEqual({ from: "2000-01-01", to: "2000-01-31" });
    expect(monthRange("2100-12-31", 1)).toBeNull();
    expect(monthRange("2100-12-31", 0)).toEqual({ from: "2100-12-01", to: "2100-12-31" });
  });
});

describe("yearContaining", () => {
  const years = [
    { id: "a", from: "2025-04-01", to: "2026-03-31" },
    { id: "b", from: "2026-04-01", to: "2027-03-31" },
  ];
  it("includes both ends and returns null outside every year", () => {
    expect(yearContaining(years, "2026-03-31")?.id).toBe("a");
    expect(yearContaining(years, "2026-04-01")?.id).toBe("b");
    expect(yearContaining(years, "2027-04-01")).toBeNull();
  });
});

describe("buildPresets", () => {
  const years = [
    { id: "a", from: "2025-04-01", to: "2026-03-31" },
    { id: "b", from: "2026-04-01", to: "2027-03-31" },
  ];
  const fallbackYear = { from: "2026-04-01", to: "2027-03-31" };

  it("offers the year of the period shown, this month and last month", () => {
    const presets = buildPresets({
      today: "2026-12-01",
      years,
      current: { from: "2025-06-01", to: "2025-06-30" },
      fallbackYear,
    });
    expect(presets.map((p) => [p.id, p.from, p.to])).toEqual([
      ["year", "2025-04-01", "2026-03-31"],
      ["this-month", "2026-12-01", "2026-12-31"],
      ["last-month", "2026-11-01", "2026-11-30"],
    ]);
    expect(presets.map((p) => p.label)).toEqual(["Whole financial year", "This month", "Last month"]);
  });

  it("falls back to the default period when the shown period is in no financial year or invalid", () => {
    const outside = buildPresets({
      today: "2026-12-01",
      years,
      current: { from: "2030-01-01", to: "2030-01-31" },
      fallbackYear,
    });
    expect(outside[0]).toMatchObject({ id: "year", from: "2026-04-01", to: "2027-03-31" });
    const none = buildPresets({ today: "2026-12-01", years, current: null, fallbackYear });
    expect(none[0]).toMatchObject({ id: "year", from: "2026-04-01", to: "2027-03-31" });
  });

  it("leaves the year preset out when the company has no financial year", () => {
    const presets = buildPresets({ today: "2026-12-01", years: [], current: null, fallbackYear: null });
    expect(presets.map((p) => p.id)).toEqual(["this-month", "last-month"]);
  });
});

describe("buildAsOnPresets", () => {
  const years = [
    { id: "a", from: "2025-04-01", to: "2026-03-31" },
    { id: "b", from: "2026-04-01", to: "2027-03-31" },
  ];
  const fallbackYear = { from: "2026-04-01", to: "2027-03-31" };

  it("offers today, the end of last month and the end of the year of the date shown", () => {
    const presets = buildAsOnPresets({ today: "2026-12-01", years, current: "2025-09-30", fallbackYear });
    expect(presets.map((p) => [p.id, p.date])).toEqual([
      ["today", "2026-12-01"],
      ["last-month-end", "2026-11-30"],
      ["year-end", "2026-03-31"],
    ]);
  });

  it("uses the year of today without a date shown, and the fallback year when no year contains either", () => {
    expect(buildAsOnPresets({ today: "2026-12-01", years, current: null, fallbackYear }).at(-1)).toEqual({
      id: "year-end",
      label: "End of financial year",
      date: "2027-03-31",
    });
    expect(
      buildAsOnPresets({ today: "2030-01-15", years, current: null, fallbackYear }).map((p) => [p.id, p.date]),
    ).toEqual([
      ["today", "2030-01-15"],
      ["last-month-end", "2029-12-31"],
      ["year-end", "2027-03-31"],
    ]);
  });

  it("leaves out what it cannot build (no year at all, today that is not a date)", () => {
    expect(
      buildAsOnPresets({ today: "2026-12-01", years: [], current: null, fallbackYear: null }).map((p) => p.id),
    ).toEqual(["today", "last-month-end"]);
    expect(buildAsOnPresets({ today: "nonsense", years, current: null, fallbackYear }).map((p) => p.id)).toEqual([
      "year-end",
    ]);
    expect(buildAsOnPresets({ today: "nonsense", years, current: null, fallbackYear: null })).toEqual([]);
  });
});
