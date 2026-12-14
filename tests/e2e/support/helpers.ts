import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { passMfaIfAsked } from "./mfa";

// Playwright loads TypeScript as CommonJS, and the db scripts are ES modules: import them lazily (dynamic import).
type Seed = typeof import("../../../scripts/db/seed.mjs");
type Lib = typeof import("../../../scripts/db/lib.mjs");
let demo: { seed: Seed; lib: Lib } | undefined;

/** Call once per spec file (`test.beforeAll(initDemo)`) before using company(), user() or signIn(). */
export async function initDemo(): Promise<void> {
  demo ??= {
    seed: await import("../../../scripts/db/seed.mjs"),
    lib: await import("../../../scripts/db/lib.mjs"),
  };
}
const d = () => {
  if (!demo) throw new Error("initDemo() must run first (test.beforeAll(initDemo))");
  return demo;
};

export const COOKIE_ACCESS = "__Host-kg_at"; // production names: the E2E server is a production build
export const COOKIE_REFRESH = "__Host-kg_rt";

export const company = (key: "sharma" | "patel") => d().seed.DEMO_COMPANIES.find((c) => c.key === key)!;
export const user = (key: "alice" | "bob" | "carol") => d().seed.DEMO_USERS.find((u) => u.key === key)!;

/** Collect anything that would show the CSP or the page is broken: console errors, page errors, CSP violations. */
export function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console.error: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  void page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return problems;
}

export async function signIn(
  page: Page,
  who: "alice" | "bob" | "carol",
  password = d().lib.demoPassword(),
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("E-mail address").fill(user(who).email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signInAndWait(page: Page, who: "alice" | "bob" | "carol"): Promise<void> {
  await signIn(page, who);
  // Owners and Admins (alice, bob) are ALWAYS sent to two-step verification after a fresh password sign-in (D-048). The
  // client can show "/companies" for a moment before the server redirect lands, so wait for the real destination
  // instead of guessing from a transient URL.
  if (who !== "carol") await page.waitForURL((u) => u.pathname.startsWith("/account/mfa"), { timeout: 20_000 });
  await passMfaIfAsked(page, user(who).email);
  await expect(page).toHaveURL((u) => u.pathname === "/companies"); // not "/account/mfa?next=/companies"
}

export async function sessionCookies(context: BrowserContext) {
  const all = await context.cookies();
  return {
    access: all.find((c) => c.name === COOKIE_ACCESS),
    refresh: all.find((c) => c.name === COOKIE_REFRESH),
    all,
  };
}

/** A JWT-shaped string whose `exp` is in the past, so only the refresh token can renew the session. */
export function staleJwt(): string {
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) - 600 })}.not-a-real-signature`;
}

/** The visible text of the main region, for comparing pages that must be indistinguishable. */
export async function mainText(page: Page): Promise<string> {
  return (await page.locator("main").innerText()).replace(/\s+/g, " ").trim();
}

/** A brand-new LOCAL Auth user (confirmed e-mail) so a test never depends on, or exhausts limits of, the demo users. */
export async function newUser(label: string): Promise<{ email: string; password: string; fullName: string }> {
  const password = d().lib.demoPassword();
  const email = `${label}-${randomUUID().slice(0, 8)}@demo.example.test`;
  const fullName = `E2E ${label}`;
  await d().seed.ensureAuthUser({ key: label, email, fullName }, password);
  return { email, password, fullName };
}

export async function signInWith(page: Page, email: string, password: string, next?: string): Promise<void> {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("E-mail address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signOutUi(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Create a company and settle past two-step verification if the creator becomes Owner on an aal1 session.
 * Waits for the rendered dashboard heading or `/account/mfa`, never the transient `/companies/<id>` URL while a
 * chained Server Action / RSC redirect to `/account/mfa` is still in flight.
 */
export async function createCompanyAs(page: Page, name: string, email: string, legalName?: string): Promise<string> {
  await page.getByRole("link", { name: "New company" }).first().click();
  await expect(page.getByRole("heading", { name: "New company" })).toBeVisible();
  await page.getByLabel("Company name").fill(name);
  if (legalName !== undefined) await page.getByLabel("Legal name (optional)").fill(legalName);
  await page.getByRole("button", { name: "Create company" }).click();
  await Promise.race([
    page.waitForURL((u) => u.pathname.startsWith("/account/mfa"), { timeout: 30_000 }),
    page.getByRole("heading", { name, level: 1 }).waitFor({ timeout: 30_000 }),
  ]);
  await passMfaIfAsked(page, email);
  await expect(page).toHaveURL(new RegExp(`/companies/${UUID}$`), { timeout: 30_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}
