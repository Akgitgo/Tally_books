#!/usr/bin/env node
/**
 * LOCAL stack only: two-step verification for the demo Owners (D-048), so a person can sign in to the dev server.
 *   pnpm db:demo-mfa enrol          enrol alice and bob (demo Owners) through the real Auth service
 *   pnpm db:demo-mfa code alice     print the current 6-digit code for a demo user (what an authenticator app shows)
 *   pnpm db:demo-login              print every demo account with the password and (for alice and bob) the current code,
 *                                   enrolling the two demo Owners first if that has not been done yet
 * The seeds live in a git-ignored cache under node_modules; they protect throw-away LOCAL accounts only.
 */
import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AUTH_URL, ROOT, demoPassword } from "./lib.mjs";
import { DEMO_USERS, authAdmin } from "./seed.mjs";

const FILE = path.join(ROOT, "node_modules", ".cache", "khata-e2e-mfa.json");
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const read = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return {};
  }
};

function totp(secret, atMs = Date.now()) {
  let bits = "";
  for (const ch of secret.replace(/[\s=]/g, "").toUpperCase())
    bits += ALPHABET.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(atMs / 30000)));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

async function hasVerifiedFactor(email) {
  const list = await authAdmin("GET", "/admin/users?page=1&per_page=1000");
  const user = (list.json.users ?? []).find((u) => u.email === email);
  if (!user) return false;
  const factors = await authAdmin("GET", `/admin/users/${user.id}/factors`);
  return (Array.isArray(factors.json) ? factors.json : []).some((f) => f.status === "verified");
}

async function enrol(email) {
  const list = await authAdmin("GET", "/admin/users?page=1&per_page=1000");
  const user = (list.json.users ?? []).find((u) => u.email === email);
  if (!user) throw new Error(`demo user ${email} not found: run pnpm db:seed first`);
  const factors = await authAdmin("GET", `/admin/users/${user.id}/factors`);
  for (const f of Array.isArray(factors.json) ? factors.json : [])
    await authAdmin("DELETE", `/admin/users/${user.id}/factors/${f.id}`);
  const login = await fetch(`${AUTH_URL}/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: demoPassword() }),
  });
  const token = (await login.json()).access_token;
  const post = async (p, body) =>
    (
      await fetch(`${AUTH_URL}${p}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })
    ).json();
  const e = await post("/factors", { factor_type: "totp", friendly_name: "demo", issuer: "Khata Grid" });
  const c = await post(`/factors/${e.id}/challenge`, {});
  const v = await post(`/factors/${e.id}/verify`, { challenge_id: c.id, code: totp(e.totp.secret) });
  if (!v.access_token) throw new Error(`could not enrol ${email}`);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...read(), [email]: e.totp.secret }));
}

const [cmd, who] = process.argv.slice(2).filter((a) => a !== "--");
try {
  if (cmd === "enrol") {
    for (const key of ["alice", "bob"]) await enrol(DEMO_USERS.find((u) => u.key === key).email);
    console.log("Enrolled alice and bob. Next: pnpm db:demo-mfa code alice");
  } else if (cmd === "code" && who) {
    const user = DEMO_USERS.find((u) => u.key === who);
    const secret = user && read()[user.email];
    if (!secret)
      throw new Error(`no code available for "${who}": run pnpm db:demo-mfa enrol first (only alice and bob need one)`);
    console.log(`${totp(secret)}   (valid for about ${30 - (Math.floor(Date.now() / 1000) % 30)} more seconds)`);
  } else if (cmd === "login") {
    // One command that answers "what do I type?": e-mail, password, and the current code where one is asked for.
    // A cached seed is only trusted while Auth still holds a VERIFIED factor for the user: after a database reset the
    // cache file outlives the factors, and a stale seed would produce codes Auth rejects.
    const stale = [];
    for (const key of ["alice", "bob"]) {
      const email = DEMO_USERS.find((u) => u.key === key).email;
      if (!read()[email] || !(await hasVerifiedFactor(email))) stale.push(email);
    }
    for (const email of stale) await enrol(email);
    const codes = read();
    const left = 30 - (Math.floor(Date.now() / 1000) % 30);
    const line = "-".repeat(78);
    console.log(`
Khata Grid - LOCAL demo sign-in (open http://localhost:3000)
${line}`);
    console.log(`Password for all three accounts: ${demoPassword()}
${line}`);
    const notes = {
      alice: "Owner of Sharma Traders",
      bob: "Owner of Patel Hardware, Accountant at Sharma Traders",
      carol: "Viewer at Patel Hardware (the quickest way to look around)",
    };
    for (const u of DEMO_USERS) {
      const secret = codes[u.email];
      const code = secret ? `6-digit code NOW: ${totp(secret)}  (~${left}s left)` : "no code needed";
      console.log(`${u.email.padEnd(28)} ${notes[u.key]}
${" ".repeat(29)}${code}`);
    }
    console.log(`${line}
Sign in with e-mail + password. If the app asks for a code, type the one above (re-run this command for a fresh one).`);
  } else {
    console.error("usage: pnpm db:demo-mfa enrol | code <alice|bob> | login   (or: pnpm db:demo-login)");
    process.exit(2);
  }
} catch (error) {
  console.error(`demo-mfa failed: ${error.message}`);
  process.exit(1);
}
