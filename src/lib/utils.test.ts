import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn (class-name helper used by shadcn/ui components)", () => {
  it("joins truthy class names and drops falsy ones", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
  });

  it("lets a later Tailwind utility override a conflicting earlier one", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });
});
