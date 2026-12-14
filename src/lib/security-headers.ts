/**
 * Security response headers (queue item Q3; build standard §3). Pure functions: no environment access,
 * no I/O, so every header is unit-tested. They are wired in two places:
 *  - `src/proxy.ts` sets the per-request, nonce-based Content-Security-Policy (needs a fresh nonce per request);
 *  - `next.config.ts` `headers()` sets the static headers below on every response, including API routes.
 *
 * CSP choices (document, don't loosen without a decision-log entry):
 *  - `script-src 'self' 'nonce-…' 'strict-dynamic'`: only scripts Next.js stamps with the request nonce run;
 *    no `unsafe-inline`; `unsafe-eval` only in development (React debugging, per the Next.js docs).
 *  - `style-src 'self' 'nonce-…'`: no inline `style=""` attributes without a nonce-stamped <style>; Tailwind
 *    output is an external same-origin stylesheet. If a future component needs inline styles, give it a
 *    reviewed exception. Development alone allows `'unsafe-inline'` styles (instead of the nonce) so the
 *    Next.js dev overlay renders; production and test builds never do.
 *  - `connect-src 'self'`, `img-src 'self' blob: data:`, `font-src 'self'`: no third-party origins. The hosted
 *    Supabase Auth origin is added (by exact origin, from validated env) when Q5 introduces it.
 *  - `frame-ancestors 'none'` + `X-Frame-Options: DENY`: no clickjacking. `object-src 'none'`,
 *    `base-uri 'self'`, `form-action 'self'`.
 *  - `upgrade-insecure-requests` in production only (it would break plain-http local runs).
 * HSTS is production-only and has no `preload` (preload is effectively irreversible; owner decision later).
 */

export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

/** 128-bit random nonce, standard base64. `bytes` must come from a CSPRNG (the proxy passes crypto.getRandomValues). */
export function nonceFromBytes(bytes: Uint8Array): string {
  if (bytes.length < 16) throw new RangeError("A CSP nonce needs at least 16 random bytes.");
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export interface CspOptions {
  readonly nonce: string;
  readonly isDevelopment: boolean;
  readonly isProduction: boolean;
}

const NONCE_PATTERN = /^[A-Za-z0-9+/]{22,}={0,2}$/;

export function buildContentSecurityPolicy({ nonce, isDevelopment, isProduction }: CspOptions): string {
  if (!NONCE_PATTERN.test(nonce)) throw new RangeError("Invalid CSP nonce.");
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    // Development only: `'unsafe-inline'` instead of the nonce (a nonce makes browsers ignore `'unsafe-inline'`).
    // The Next.js dev overlay and dev indicator inject <style> elements and `style=""` attributes without the
    // nonce; blocked, they render as an unstyled grey box in the top-left corner. Never emitted otherwise.
    isDevelopment ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (isProduction) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

/** Headers that do not vary per request. */
export function staticSecurityHeaders(isProduction: boolean): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    { key: "X-DNS-Prefetch-Control", value: "off" },
  ];
  if (isProduction) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  }
  return headers;
}
