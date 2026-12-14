#!/usr/bin/env node
/**
 * Build-output secret scanner (queue item Q3; INV-10 "no privileged credential in the browser").
 *
 * Scans everything the build can DELIVER TO A BROWSER for secret-shaped content:
 *   - `.next/static/**`           client JavaScript, CSS, source maps, media
 *   - `.next/server/app/**` pre-rendered `.html` / `.rsc` / `.segment.rsc` (static pages sent as-is)
 * and fails (exit 1) on a finding. It prints FILE, RULE and LINE only - never the matched text.
 *
 * It is a guardrail, not a proof: it catches secret SHAPES (JWTs, PEM keys, credentialed URLs, well-known
 * key prefixes) and server-only variable NAMES; it cannot recognise an arbitrary opaque secret. Combined
 * with `server-only`, the env module, and lint rules it makes an accidental leak loud.
 *
 * Usage:  node scripts/scan-bundle-secrets.mjs [buildDir=.next]
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** @type {{ id: string, re: RegExp, why: string }[]} */
export const RULES = [
  { id: "jwt", re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, why: "JSON Web Token" },
  { id: "pem-private-key", re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/, why: "PEM private key" },
  {
    id: "credentialed-url",
    re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^/\s:@'"`]+:[^/\s@'"`]+@/i,
    why: "connection string with a password",
  },
  { id: "supabase-secret-key", re: /\bsb_secret_[A-Za-z0-9_-]{8,}/, why: "Supabase secret key" },
  { id: "aws-access-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, why: "AWS access key id" },
  { id: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, why: "GitHub token" },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, why: "Slack token" },
  { id: "stripe-secret", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/, why: "Stripe secret key" },
  {
    id: "server-only-variable-name",
    re: /\b(?:SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY|DATABASE_URL|DIRECT_URL|SHADOW_DATABASE_URL|JWT_SECRET|SUPABASE_JWT_SECRET|APP_RUNTIME_PASSWORD|APP_OWNER_PASSWORD)\b/,
    why: "name of a server-only variable referenced in browser-deliverable output",
  },
];

const SCAN_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".css", ".map", ".html", ".rsc", ".json", ".txt", ".svg"]);
const MAX_BYTES = 20 * 1024 * 1024;

async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

/**
 * @param {string} root directory to scan
 * @param {(file: string) => boolean} [accept] extra file filter
 * @returns {Promise<{ file: string, rule: string, why: string, line: number }[]>}
 */
export async function scanDirectory(root, accept = () => true) {
  const findings = [];
  for await (const file of walk(root)) {
    if (!SCAN_EXTENSIONS.has(path.extname(file).toLowerCase()) || !accept(file)) continue;
    const info = await stat(file);
    if (info.size > MAX_BYTES) {
      findings.push({ file, rule: "file-too-large-to-scan", why: "file exceeds the scanner limit", line: 0 });
      continue;
    }
    const text = await readFile(file, "utf8");
    const lines = text.split("\n");
    for (const rule of RULES) {
      for (let i = 0; i < lines.length; i++) {
        if (rule.re.test(lines[i])) findings.push({ file, rule: rule.id, why: rule.why, line: i + 1 });
      }
    }
  }
  return findings;
}

/** Scan the browser-deliverable parts of a Next.js build directory. */
export async function scanBuild(buildDir) {
  const staticFindings = await scanDirectory(path.join(buildDir, "static"));
  const prerendered = await scanDirectory(path.join(buildDir, "server", "app"), (f) => /\.(html|rsc)$/i.test(f));
  return [...staticFindings, ...prerendered];
}

async function main() {
  const buildDir = path.resolve(process.argv[2] ?? ".next");
  try {
    await stat(buildDir);
  } catch {
    console.error(`scan-bundle-secrets: build directory not found: ${buildDir}. Run \`pnpm build\` first.`);
    process.exit(2);
  }
  const findings = await scanBuild(buildDir);
  if (findings.length > 0) {
    console.error(`scan-bundle-secrets: ${findings.length} finding(s) in browser-deliverable build output:`);
    for (const f of findings) {
      console.error(`  ${path.relative(process.cwd(), f.file)}:${f.line}  [${f.rule}] ${f.why}`);
    }
    console.error("The matched text is intentionally not printed. Remove the secret/reference and rebuild.");
    process.exit(1);
  }
  console.log("scan-bundle-secrets: OK - no secret-shaped content in browser-deliverable build output.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
