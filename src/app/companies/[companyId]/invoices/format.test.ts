import { describe, expect, it } from "vitest";
import { showQuantity } from "./format";

describe("showQuantity", () => {
  it("drops trailing zeros of the fraction and keeps every significant digit", () => {
    expect(showQuantity("2.500")).toBe("2.5");
    expect(showQuantity("10.000")).toBe("10");
    expect(showQuantity("0.001")).toBe("0.001");
    expect(showQuantity("1.050")).toBe("1.05");
    expect(showQuantity("100.000")).toBe("100");
  });

  it("leaves a whole number and anything unexpected as it is", () => {
    expect(showQuantity("100")).toBe("100");
    expect(showQuantity("")).toBe("");
    expect(showQuantity("abc")).toBe("abc");
  });
});
