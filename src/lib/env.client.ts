/**
 * Browser-visible configuration. Only `NEXT_PUBLIC_*` variables can ever be inlined into the browser
 * bundle, and each one must be (a) listed in DECLARED_PUBLIC_ENV (src/lib/env/schema.ts) and (b) NOT
 * secret-like. Both are enforced at server boot; `pnpm scan:bundle` re-checks the built client assets.
 *
 * There are currently NO public variables. When one is added it must be read as a LITERAL
 * (`process.env.NEXT_PUBLIC_X`), because Next.js only inlines literal references - dynamic lookups are
 * not inlined and would silently be undefined in the browser.
 */
export const clientEnv = Object.freeze({});
