"use server";

import "server-only";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redirect } from "next/navigation";
import { completeMfa, getMfaPageState, signInWithPassword } from "@/lib/auth/session.next.server";
import { provisionUser } from "@/lib/db";
import { logger } from "@/lib/logger.server";
import { recordUserEvent } from "@/modules/audit";

/**
 * LOCAL DEVELOPMENT ONLY: one-click sign-in for the three seeded demo accounts, so nobody has to find the random
 * local password or a six-digit code. It refuses to run unless `next dev` is serving (NODE_ENV "development"):
 * production and test builds return before touching anything. The password is read on the server from the
 * git-ignored infra/local/.env and never reaches the browser; the sign-in itself goes through the same real Auth
 * service, `provisionUser` and audit event as the normal form, so no security check is skipped. The two-step code for
 * the demo Owners is computed from the seed that `pnpm db:demo-login` stores in a git-ignored cache.
 */
const DEMO = {
  alice: "alice@demo.example.test",
  bob: "bob@demo.example.test",
  carol: "carol@demo.example.test",
} as const;
type DemoKey = keyof typeof DEMO;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function demoPassword(): string | null {
  try {
    const text = fs.readFileSync(path.join(process.cwd(), "infra", "local", ".env"), "utf8");
    return /^DEMO_USER_PASSWORD=(.+)$/m.exec(text)?.[1]?.trim() ?? null;
  } catch {
    return null;
  }
}

function demoSeed(email: string): string | null {
  try {
    const cache = path.join(process.cwd(), "node_modules", ".cache", "khata-e2e-mfa.json");
    const seeds = JSON.parse(fs.readFileSync(cache, "utf8")) as Record<string, string>;
    return seeds[email] ?? null;
  } catch {
    return null;
  }
}

/** RFC 6238 (SHA-1, 30 s, 6 digits): what an authenticator app shows for the seed. */
function totp(seed: string): string {
  let bits = "";
  for (const ch of seed.replace(/[\s=]/g, "").toUpperCase()) bits += ALPHABET.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  const n = ((h[o]! & 127) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, "0");
}

export async function devSignInAction(formData: FormData): Promise<void> {
  if (process.env.NODE_ENV !== "development") redirect("/login");
  const who = String(formData.get("who") ?? "");
  if (!Object.hasOwn(DEMO, who)) redirect("/login?dev=failed");
  const email = DEMO[who as DemoKey];
  const password = demoPassword();
  if (!password) redirect("/login?dev=nopassword");
  const user = await signInWithPassword(email, password);
  if (!user) redirect("/login?dev=failed");
  try {
    await provisionUser(user);
  } catch {
    redirect("/login?dev=failed");
  }
  try {
    await recordUserEvent(user, "auth.sign_in");
  } catch {
    logger.warn("audit.sign_in_event_failed");
  }
  // Owners are asked for a code: if the demo seed exists, pass the step like a person typing the app's code.
  const seed = demoSeed(email);
  if (seed) {
    const factorId = (await getMfaPageState())?.verifiedFactorId;
    if (factorId) await completeMfa(factorId, totp(seed));
  }
  redirect("/companies");
}
