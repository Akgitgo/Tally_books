import { describe, expect, it } from "vitest";
import { base32Decode, totp } from "../../tests/support/totp";

describe("test TOTP helper (RFC 6238 vectors)", () => {
  // RFC 6238 Appendix B, SHA-1, secret "12345678901234567890", 8-digit codes: truncated here to the last 6 digits
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // base32 of the ASCII secret
  it.each([
    [59_000, "287082"],
    [1111111109_000, "081804"],
    [1111111111_000, "050471"],
    [1234567890_000, "005924"],
    [2000000000_000, "279037"],
  ])("t=%i -> %s", (t, code) => {
    expect(totp(secret, t)).toBe(code);
  });
  it("decodes base32", () => expect(base32Decode(secret).toString("ascii")).toBe("12345678901234567890"));
});
