#!/usr/bin/env node
/**
 * LOCAL stack only (127.0.0.1): create a confirmed Auth user so a person can be invited (invite-only registration,
 * D-046). Usage: pnpm db:create-user -- <email> "<full name>". The password is the local demo password from the
 * git-ignored infra/local/.env and is never printed. The hosted equivalent is the owner adding the user in the
 * Supabase dashboard; the application never creates accounts (no service-role key, D-011).
 */
import { demoPassword } from "./lib.mjs";
import { ensureAuthUser } from "./seed.mjs";

const [email, ...nameParts] = process.argv.slice(2).filter((a) => a !== "--");
const fullName = nameParts.join(" ").trim();
if (!email || !/^[^@\s]+@[^@\s]+$/.test(email) || !fullName) {
  console.error('usage: pnpm db:create-user -- <email> "<full name>"');
  process.exit(2);
}
ensureAuthUser({ key: "cli", email: email.toLowerCase(), fullName }, demoPassword())
  .then(() =>
    console.log(
      `Created (or reset) the LOCAL Auth user ${email.toLowerCase()}. The password is DEMO_USER_PASSWORD in infra/local/.env.`,
    ),
  )
  .catch((error) => {
    console.error(`create-user failed: ${error.message}`);
    process.exit(1);
  });
