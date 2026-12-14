/**
 * Structural guards for the database/auth boundary (D-034, D-035). These read the SOURCE TREE, so a future change
 * that quietly bypasses the boundary fails here even if it passes lint and every behavioural test.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "src", "tests"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter((f) => /\.(ts|tsx|mjs)$/.test(f))
  .filter((f) => !f.startsWith("src/generated/"));
const isTest = (f: string) => /\.test\.(ts|tsx)$/.test(f) || f.startsWith("tests/");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const sources = files.filter((f) => !isTest(f)).map((f) => ({ file: f, text: read(f) }));
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("transaction-local context only", () => {
  it("`set_config(` appears ONLY in src/lib/db/context.server.ts", () => {
    const hits = sources.filter((s) => /set_config\s*\(/.test(stripComments(s.text))).map((s) => s.file);
    expect(hits).toEqual(["src/lib/db/context.server.ts"]);
  });

  it("every set_config call in the boundary is transaction-local (third argument `true`)", () => {
    const code = stripComments(read("src/lib/db/context.server.ts"));
    const calls = code.match(/set_config\s*\([^)]*\)/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const call of calls) expect(call).toMatch(/,\s*true\s*\)$/);
  });

  it("no source file sets a role or session authorisation (no impersonation primitives)", () => {
    const hits = sources
      .filter((s) => /\bSET\s+(LOCAL\s+|SESSION\s+)?(ROLE|SESSION\s+AUTHORIZATION)\b/i.test(stripComments(s.text)))
      .map((s) => s.file);
    expect(hits).toEqual([]);
  });
});

describe("only the session core can mint a verified identity", () => {
  it("`issueVerifiedUser(` is called only by session.server.ts (and defined in verified-user.server.ts)", () => {
    const hits = sources
      .filter((s) => /issueVerifiedUser\s*\(/.test(stripComments(s.text)))
      .map((s) => s.file)
      .sort();
    expect(hits).toEqual(["src/lib/auth/session.server.ts", "src/lib/auth/verified-user.server.ts"]);
  });

  it("the database boundary accepts a VerifiedUser and asserts it at runtime in every entry point", () => {
    const code = stripComments(read("src/lib/db/context.server.ts"));
    const entryPoints = code.match(/export async function (withUser|withTenant|provisionUser)\b/g) ?? [];
    expect(entryPoints).toHaveLength(3);
    expect((code.match(/assertVerifiedUser\(user\)/g) ?? []).length).toBe(3);
  });
});

describe("Prisma and credentials stay behind the boundary", () => {
  it("only src/lib/db imports Prisma or the generated client (non-test source)", () => {
    const hits = sources
      .filter((s) => /from\s+["'](@prisma\/|@\/generated\/prisma|.*generated\/prisma)/.test(stripComments(s.text)))
      .map((s) => s.file)
      .filter((f) => !f.startsWith("src/lib/db/"));
    expect(hits).toEqual([]);
  });

  it("the raw Prisma client getter is not re-exported from the module's public surface", () => {
    for (const s of sources) {
      if (s.file === "src/lib/db/client.server.ts") continue;
      if (s.file.startsWith("src/lib/db/")) continue;
      expect(/getPrisma/.test(stripComments(s.text)), s.file).toBe(false);
    }
  });

  it("the service-role / secret key is never referenced by application source (D-011)", () => {
    const hits = sources
      .filter((s) => /service_?role|SERVICE_?ROLE|sb_secret_/i.test(stripComments(s.text)))
      .map((s) => s.file);
    // The log redactor only NAMES it, to scrub it from output (the env guard's pattern is written differently).
    // Nothing may read, send or use a service-role key.
    expect(hits.sort()).toEqual(["src/lib/logging/redact.ts"]);
  });

  it("browser-visible code never imports the auth/session modules (they are server-only)", () => {
    const clientFiles = sources.filter((s) => /^\s*["']use client["']/m.test(s.text));
    for (const s of clientFiles) expect(/@\/lib\/(auth|db)\b/.test(s.text), s.file).toBe(false);
  });
});
