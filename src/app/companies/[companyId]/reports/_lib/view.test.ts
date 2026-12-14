import { describe, expect, it } from "vitest";
import { balanceView, naturalView, sizeText, viewText } from "./view";

describe("naturalView", () => {
  it("a normal balance has no marker and Indian grouping", () => {
    expect(naturalView("1234567.50", "income")).toEqual({ amount: "12,34,567.50", side: "" });
    expect(naturalView("20.00", "asset")).toEqual({ amount: "20.00", side: "" });
  });

  it("a contra balance shows its size without a minus sign and the side it really falls on", () => {
    expect(naturalView("-150.00", "income")).toEqual({ amount: "150.00", side: "Dr" });
    expect(naturalView("-150.00", "liability")).toEqual({ amount: "150.00", side: "Dr" });
    expect(naturalView("-2500.50", "expense")).toEqual({ amount: "2,500.50", side: "Cr" });
    expect(naturalView("-38020.50", "asset")).toEqual({ amount: "38,020.50", side: "Cr" });
  });

  it("zero has no marker", () => {
    expect(naturalView("0.00", "asset")).toEqual({ amount: "0.00", side: "" });
  });

  it("refuses a malformed amount (MoneyError) instead of guessing", () => {
    expect(() => naturalView("1.505", "income")).toThrow();
    expect(() => naturalView("abc", "income")).toThrow();
  });
});

describe("viewText and sizeText", () => {
  it("joins the amount and its side for the summary strips", () => {
    expect(viewText({ amount: "1,00,500.00", side: "" })).toBe("1,00,500.00");
    expect(viewText({ amount: "20.00", side: "Dr" })).toBe("20.00 Dr");
  });

  it("sizeText is the formatted size of a signed amount (the word beside it says profit or loss)", () => {
    expect(sizeText("33979.50")).toBe("33,979.50");
    expect(sizeText("-1500.50")).toBe("1,500.50");
    expect(sizeText("0.00")).toBe("0.00");
  });

  it("balanceView keeps the Trial Balance behaviour", () => {
    expect(balanceView("-20.00")).toEqual({ amount: "20.00", side: "Cr" });
    expect(balanceView("552000.00")).toEqual({ amount: "5,52,000.00", side: "Dr" });
  });
});
