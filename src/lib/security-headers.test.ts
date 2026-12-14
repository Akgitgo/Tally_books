import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, nonceFromBytes, staticSecurityHeaders } from "./security-headers";

const NONCE = nonceFromBytes(new Uint8Array(16).fill(7));

function directives(csp: string): Map<string, string> {
  return new Map(
    csp.split("; ").map((d) => {
      const [name, ...rest] = d.split(" ");
      return [name!, rest.join(" ")];
    }),
  );
}

describe("nonceFromBytes", () => {
  it("is standard base64 of the bytes (16 bytes -> 24 chars)", () => {
    expect(nonceFromBytes(new Uint8Array(16))).toBe("AAAAAAAAAAAAAAAAAAAAAA==");
    expect(NONCE).toHaveLength(24);
  });

  it("rejects fewer than 16 bytes", () => {
    expect(() => nonceFromBytes(new Uint8Array(15))).toThrow(RangeError);
  });

  it("different random bytes give different nonces", () => {
    const a = nonceFromBytes(crypto.getRandomValues(new Uint8Array(16)));
    const b = nonceFromBytes(crypto.getRandomValues(new Uint8Array(16)));
    expect(a).not.toBe(b);
  });
});

describe("buildContentSecurityPolicy", () => {
  const prod = directives(buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: false, isProduction: true }));

  it("scripts need the request nonce; no unsafe-inline, no unsafe-eval in production", () => {
    expect(prod.get("script-src")).toBe(`'self' 'nonce-${NONCE}' 'strict-dynamic'`);
    expect(prod.get("script-src")).not.toContain("unsafe-inline");
    expect(prod.get("script-src")).not.toContain("unsafe-eval");
  });

  it("styles need the nonce (no unsafe-inline)", () => {
    expect(prod.get("style-src")).toBe(`'self' 'nonce-${NONCE}'`);
  });

  it("inline styles are allowed in development only (Next.js dev overlay), never in production or test", () => {
    const dev = directives(buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: true, isProduction: false }));
    expect(dev.get("style-src")).toBe("'self' 'unsafe-inline'");
    const test = directives(buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: false, isProduction: false }));
    expect(test.get("style-src")).toBe(`'self' 'nonce-${NONCE}'`);
    expect(prod.get("style-src")).not.toContain("unsafe-inline");
  });

  it("locks down framing, plugins, base URI, forms and third-party connections", () => {
    expect(prod.get("default-src")).toBe("'self'");
    expect(prod.get("frame-ancestors")).toBe("'none'");
    expect(prod.get("object-src")).toBe("'none'");
    expect(prod.get("base-uri")).toBe("'self'");
    expect(prod.get("form-action")).toBe("'self'");
    expect(prod.get("connect-src")).toBe("'self'");
    expect(prod.get("font-src")).toBe("'self'");
  });

  it("upgrade-insecure-requests only in production", () => {
    expect(prod.has("upgrade-insecure-requests")).toBe(true);
    const dev = directives(buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: true, isProduction: false }));
    expect(dev.has("upgrade-insecure-requests")).toBe(false);
  });

  it("unsafe-eval is allowed in development only", () => {
    const dev = buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: true, isProduction: false });
    expect(directives(dev).get("script-src")).toContain("'unsafe-eval'");
    const test = buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: false, isProduction: false });
    expect(test).not.toContain("unsafe-eval");
  });

  it("allows no wildcard or http(s) origin anywhere", () => {
    const csp = buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: false, isProduction: true });
    expect(csp).not.toMatch(/\*|https?:/);
  });

  it.each(["", "short", "has space in it 1234567890", "bad'quote1234567890123456", "x;y=1234567890123456789"])(
    "rejects an unsafe nonce %j (header-injection guard)",
    (nonce) => {
      expect(() => buildContentSecurityPolicy({ nonce, isDevelopment: false, isProduction: true })).toThrow(RangeError);
    },
  );
});

describe("staticSecurityHeaders", () => {
  const byKey = (headers: ReturnType<typeof staticSecurityHeaders>) => new Map(headers.map((h) => [h.key, h.value]));

  it("sets the baseline headers in every environment", () => {
    const h = byKey(staticSecurityHeaders(false));
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("X-Frame-Options")).toBe("DENY");
    expect(h.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(h.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(h.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(h.get("Permissions-Policy")).toContain("camera=()");
    expect(h.get("Permissions-Policy")).toContain("geolocation=()");
  });

  it("HSTS only in production, two years, no preload", () => {
    expect(byKey(staticSecurityHeaders(false)).has("Strict-Transport-Security")).toBe(false);
    const value = byKey(staticSecurityHeaders(true)).get("Strict-Transport-Security");
    expect(value).toBe("max-age=63072000; includeSubDomains");
    expect(value).not.toContain("preload");
  });

  it("has no duplicate header names and no control characters", () => {
    const headers = staticSecurityHeaders(true);
    expect(new Set(headers.map((h) => h.key)).size).toBe(headers.length);
    for (const h of headers) expect(`${h.key}${h.value}`).not.toMatch(/[\r\n]/);
  });
});
