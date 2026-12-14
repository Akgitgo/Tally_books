/**
 * Two-step verification helpers for the browser tests (D-048): the demo Owners/Admins are enrolled through the REAL
 * Auth service in global setup; a fresh user enrols through the UI. The TOTP seeds live only in a git-ignored cache
 * file under node_modules for the duration of local runs (they protect throw-away LOCAL accounts, nothing else).
 */
import fs from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { totp } from "../../support/totp";

const FILE = path.resolve("node_modules", ".cache", "khata-e2e-mfa.json");
const memory = new Map<string, string>();

function readFile(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}
export function rememberSecret(email: string, secret: string): void {
  memory.set(email, secret);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...readFile(), [email]: secret }));
}
export function secretFor(email: string): string | undefined {
  return memory.get(email) ?? readFile()[email];
}

/** Enrol a TOTP factor for a LOCAL Auth user through the Auth API (global setup). Removes any earlier factors first. */
export async function enrolThroughAuth(opts: {
  authUrl: string;
  userId: string;
  email: string;
  password: string;
  adminRequest: (method: string, route: string, body?: unknown) => Promise<{ status: number; json: unknown }>;
}): Promise<void> {
  const factors = await opts.adminRequest("GET", `/admin/users/${opts.userId}/factors`);
  for (const f of (Array.isArray(factors.json) ? factors.json : []) as { id: string }[]) {
    await opts.adminRequest("DELETE", `/admin/users/${opts.userId}/factors/${f.id}`);
  }
  const login = await fetch(`${opts.authUrl}/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: opts.email, password: opts.password }),
  });
  const token = ((await login.json()) as { access_token: string }).access_token;
  const call = async (p: string, body: unknown) => {
    const r = await fetch(`${opts.authUrl}${p}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return (await r.json()) as Record<string, unknown> & {
      id: string;
      totp: { secret: string };
      access_token?: string;
    };
  };
  const enrol = await call("/factors", { factor_type: "totp", friendly_name: "e2e", issuer: "Khata Grid" });
  const challenge = await call(`/factors/${enrol.id}/challenge`, {});
  const verified = await call(`/factors/${enrol.id}/verify`, {
    challenge_id: challenge.id,
    code: totp(enrol.totp.secret),
  });
  if (!verified.access_token) throw new Error(`could not enrol the e2e factor for ${opts.email}`);
  rememberSecret(opts.email, enrol.totp.secret);
}

/** On /account/mfa with an enrolled factor: type the current code and continue. */
export async function completeChallenge(page: Page, email: string): Promise<void> {
  const secret = secretFor(email);
  if (!secret) throw new Error(`no e2e TOTP secret for ${email}`);
  // The Auth service can refuse a code that was already used for another session within the same 30-second step (many
  // sign-ins in quick succession): wait for the next step and try again once, with a fresh code.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByLabel("Authentication code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify" }).click();
    const accepted = page
      .waitForURL((u) => !u.pathname.startsWith("/account/mfa"), { timeout: 8_000 })
      .then(() => "accepted")
      .catch(() => "pending");
    const refused = page
      .getByRole("alert")
      .filter({ hasText: /not accepted/i })
      .waitFor({ timeout: 8_000 })
      .then(() => "refused")
      .catch(() => "pending");
    const outcome = await Promise.race([accepted, refused]);
    if (outcome !== "refused") return;
    await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 750);
  }
}

/** On /account/mfa without a factor: enrol through the UI like a user would, and continue. */
export async function enrolThroughUi(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Set up two-step verification" }).click();
  const seed = (await page.getByTestId("mfa-secret").innerText()).replace(/\s+/g, "");
  expect(seed).toMatch(/^[A-Z2-7]{16,}$/);
  rememberSecret(email, seed);
  await page.getByLabel("Code from the app").fill(totp(seed));
  await page.getByRole("button", { name: "Verify" }).click();
}

/** After any step that may land on the MFA page: complete it (challenge or enrolment) if the app asks. */
export async function passMfaIfAsked(page: Page, email: string): Promise<void> {
  // Server Action redirects and the MFA redirect can chain: wait until the page has stopped navigating.
  await page.waitForLoadState("networkidle");
  let last = "";
  await expect
    .poll(
      async () => {
        const now = page.url();
        const stable = now === last;
        last = now;
        return stable;
      },
      { intervals: [250], timeout: 8_000 },
    )
    .toBe(true);
  if (!page.url().includes("/account/mfa")) return;
  if (secretFor(email) && (await page.getByLabel("Authentication code").count()) > 0)
    await completeChallenge(page, email);
  else await enrolThroughUi(page, email);
  await page.waitForURL((u) => !u.pathname.startsWith("/account/mfa"), { timeout: 30_000 });
}
