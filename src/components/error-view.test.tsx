import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorView, safeDigest } from "./error-view";

const SECRET = "SELECT * FROM app.vouchers WHERE company_id = 'c-123' /* password=hunter2 */";

function errorWith(digest?: unknown): Error {
  const e = new Error(SECRET) as Error & { digest?: unknown };
  e.stack = `Error: ${SECRET}\n    at secretFunction (/srv/app.ts:1:1)`;
  if (digest !== undefined) e.digest = digest;
  return e;
}

describe("safeDigest", () => {
  it("accepts a plain opaque digest only", () => {
    expect(safeDigest(errorWith("1234567890"))).toBe("1234567890");
    expect(safeDigest(errorWith("a-b_C"))).toBe("a-b_C");
  });

  it.each([["<script>x</script>"], ["has space"], ["x".repeat(65)], [""], [42], [null]])(
    "rejects an unsafe digest %j",
    (digest) => {
      expect(safeDigest(errorWith(digest))).toBeNull();
    },
  );

  it("handles non-Error throwables", () => {
    expect(safeDigest("a string")).toBeNull();
    expect(safeDigest(null)).toBeNull();
    expect(safeDigest(undefined)).toBeNull();
    expect(safeDigest({ digest: "ok1" })).toBe("ok1");
  });
});

describe("ErrorView never leaks error details", () => {
  it("shows a fixed message and the digest, not the message or stack", () => {
    const html = renderToStaticMarkup(<ErrorView error={errorWith("abc123")} action={null} />);
    expect(html).toContain("Something went wrong");
    expect(html).toContain("abc123");
    expect(html).not.toContain("SELECT");
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("secretFunction");
    expect(html).toContain('role="alert"');
  });
});
