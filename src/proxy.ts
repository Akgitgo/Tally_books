import { NextResponse, type NextRequest } from "next/server";
import { createAuthClient } from "@/lib/auth/auth-client.server";
import {
  REFRESH_COOKIE_MAX_AGE_SECONDS,
  accessMaxAge,
  cookieNames,
  expiredCookieOptions,
  sessionCookieOptions,
  shouldRefresh,
} from "@/lib/auth/cookies";
import { refreshTokens, type Tokens } from "@/lib/auth/session.server";
import { buildContentSecurityPolicy, nonceFromBytes } from "@/lib/security-headers";

/**
 * Next.js 16 "proxy" (formerly middleware). It does two things and makes NO authorisation decision
 * (authentication and tenant checks live in server code, D-024/D-034), so a proxy bypass can weaken CSP or skip a
 * refresh but cannot expose data:
 *
 *  1. refresh an expired / nearly expired session BEFORE the page renders - this is the only place cookies can be
 *     rewritten for the current request. The access token's unverified `exp` is only a trigger; verification is
 *     always `getUser()` in the data layer. A failed refresh clears the dead cookies (fail closed).
 *  2. set the per-request nonce-based Content-Security-Policy (pages must render dynamically for the nonce).
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  // NODE_ENV is inlined by Next.js at build time; it is not a secret and is read only to choose strictness.
  // eslint-disable-next-line khata/require-server-only-for-server-apis -- framework build flag, proxy is server-side
  const mode = process.env.NODE_ENV;
  const isProduction = mode === "production";

  const names = cookieNames(isProduction);
  const access = request.cookies.get(names.access)?.value;
  const refresh = request.cookies.get(names.refresh)?.value;
  let renewed: Tokens | null = null;
  let dropCookies = false;
  if (shouldRefresh(access, refresh, Math.floor(Date.now() / 1000))) {
    renewed = refresh ? await refreshTokens(createAuthClient(), refresh) : null;
    if (renewed) {
      // Make the new tokens visible to the Server Components rendered for THIS request.
      request.cookies.set(names.access, renewed.accessToken);
      request.cookies.set(names.refresh, renewed.refreshToken);
    } else {
      request.cookies.delete(names.access);
      request.cookies.delete(names.refresh);
      dropCookies = true;
    }
  }

  const nonce = nonceFromBytes(crypto.getRandomValues(new Uint8Array(16)));
  const csp = buildContentSecurityPolicy({
    nonce,
    isDevelopment: mode === "development",
    isProduction,
  });

  const requestHeaders = new Headers(request.headers); // carries the updated Cookie header
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  if (renewed) {
    response.cookies.set(
      names.access,
      renewed.accessToken,
      sessionCookieOptions(isProduction, accessMaxAge(renewed.expiresIn)),
    );
    response.cookies.set(
      names.refresh,
      renewed.refreshToken,
      sessionCookieOptions(isProduction, REFRESH_COOKIE_MAX_AGE_SECONDS),
    );
  }
  if (dropCookies) {
    // Same attributes as when they were set (a bare delete is ignored for `__Host-` cookies); see clearTokens().
    response.cookies.set(names.access, "", expiredCookieOptions(isProduction));
    response.cookies.set(names.refresh, "", expiredCookieOptions(isProduction));
  }
  return response;
}

export const config = {
  matcher: [
    {
      // Documents only: not API routes, static assets, images, or the favicon; not prefetches.
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
