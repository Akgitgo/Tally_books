import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const refreshTokens = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/auth-client.server", () => ({ createAuthClient: () => ({ marker: "auth" }) }));
vi.mock("@/lib/auth/session.server", () => ({ refreshTokens }));

import { proxy } from "./proxy";

const NOW = Math.floor(Date.now() / 1000);
function jwt(exp: number): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ exp })}.sig`;
}
const request = (cookie?: string) => new NextRequest("http://localhost:3000/", { headers: cookie ? { cookie } : {} });

beforeEach(() => {
  refreshTokens.mockReset();
});

describe("proxy: CSP", () => {
  it("always sets a fresh nonce CSP, forwards it to the app, and never touches an anonymous request's cookies", async () => {
    const res = await proxy(request());
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{22,}' 'strict-dynamic'/);
    expect(res.headers.get("x-middleware-request-x-nonce")).toBeTruthy();
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(refreshTokens).not.toHaveBeenCalled();
  });

  it("uses a different nonce for every request", async () => {
    const a = (await proxy(request())).headers.get("x-middleware-request-x-nonce");
    const b = (await proxy(request())).headers.get("x-middleware-request-x-nonce");
    expect(a).not.toBe(b);
  });
});

describe("proxy: session refresh (D-034)", () => {
  it("does NOT refresh while the access token is still fresh", async () => {
    const res = await proxy(request(`kg_at=${jwt(NOW + 3600)}; kg_rt=rt-1`));
    expect(refreshTokens).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("does NOT refresh without a refresh token, and does not invent cookies", async () => {
    const res = await proxy(request(`kg_at=${jwt(NOW - 100)}`));
    expect(refreshTokens).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("refreshes an expired access token: sets httpOnly cookies for the browser AND forwards them to this request", async () => {
    refreshTokens.mockResolvedValue({ accessToken: "NEW-AT", refreshToken: "NEW-RT", expiresIn: 3600 });
    const res = await proxy(request(`kg_at=${jwt(NOW - 100)}; kg_rt=OLD-RT`));
    expect(refreshTokens).toHaveBeenCalledExactlyOnceWith({ marker: "auth" }, "OLD-RT");

    const set = res.headers.getSetCookie();
    expect(set).toHaveLength(2);
    const at = set.find((c) => c.startsWith("kg_at="))!;
    const rt = set.find((c) => c.startsWith("kg_rt="))!;
    expect(at).toContain("NEW-AT");
    expect(rt).toContain("NEW-RT");
    for (const c of [at, rt]) {
      expect(c).toMatch(/HttpOnly/i);
      expect(c).toMatch(/SameSite=lax/i);
      expect(c).toMatch(/Path=\//);
    }
    expect(at).toMatch(/Max-Age=3600/);
    expect(rt).toMatch(/Max-Age=1209600/);

    // Server Components rendered for this very request must see the NEW tokens, not the stale ones.
    const forwarded = res.headers.get("x-middleware-request-cookie") ?? "";
    expect(forwarded).toContain("kg_at=NEW-AT");
    expect(forwarded).toContain("kg_rt=NEW-RT");
    expect(forwarded).not.toContain("OLD-RT");
  });

  it("refreshes when the access cookie is missing but a refresh cookie exists", async () => {
    refreshTokens.mockResolvedValue({ accessToken: "A2", refreshToken: "R2", expiresIn: 60 });
    const res = await proxy(request("kg_rt=OLD"));
    expect(refreshTokens).toHaveBeenCalledOnce();
    expect(res.headers.getSetCookie().some((c) => c.startsWith("kg_at=A2"))).toBe(true);
  });

  it("a FAILED refresh clears both cookies (fail closed) and forwards no stale token", async () => {
    refreshTokens.mockResolvedValue(null);
    const res = await proxy(request(`kg_at=${jwt(NOW - 100)}; kg_rt=REVOKED`));
    const set = res.headers.getSetCookie();
    // Expired with the FULL attribute set: a bare delete is ignored by browsers for __Host- cookies.
    for (const name of ["kg_at", "kg_rt"]) {
      const cleared = set.find((c) => c.startsWith(`${name}=;`));
      expect(cleared, name).toBeDefined();
      expect(cleared).toMatch(/Max-Age=0/);
      expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/); // survives Next.js re-serialising the proxy cookies on a redirect
      expect(cleared).toMatch(/HttpOnly/i);
      expect(cleared).toMatch(/SameSite=lax/i);
      expect(cleared).toMatch(/Path=\//);
    }
    const forwarded = res.headers.get("x-middleware-request-cookie") ?? "";
    expect(forwarded).not.toContain("REVOKED");
  });

  it("never puts a token in a response header other than Set-Cookie (no leakage via custom headers)", async () => {
    refreshTokens.mockResolvedValue({ accessToken: "TOKEN-VALUE-A", refreshToken: "TOKEN-VALUE-R", expiresIn: 60 });
    const res = await proxy(request("kg_rt=OLD"));
    for (const [name, value] of res.headers.entries()) {
      if (["set-cookie", "x-middleware-set-cookie", "x-middleware-request-cookie"].includes(name)) continue;
      expect(value, name).not.toContain("TOKEN-VALUE");
    }
  });
});
