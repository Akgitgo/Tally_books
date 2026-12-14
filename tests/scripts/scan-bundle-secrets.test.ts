import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(__dirname, "../../scripts/scan-bundle-secrets.mjs");
// Built at runtime so this test file itself never contains a secret-shaped literal.
const JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "abcdefghij1234567890"].join(".");
const PASS = "hunter2" + "pass";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "khata-scan-"));
  mkdirSync(path.join(dir, "static", "chunks"), { recursive: true });
  mkdirSync(path.join(dir, "server", "app"), { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run() {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" });
}

describe("scan-bundle-secrets", () => {
  it("passes a clean build", () => {
    writeFileSync(path.join(dir, "static", "chunks", "app.js"), 'console.log("hello"); const x = 1;');
    writeFileSync(path.join(dir, "server", "app", "index.html"), "<html><body>ok</body></html>");
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("OK");
  });

  it.each([
    ["jwt", `const t="${JWT}";`],
    ["pem-private-key", "const k='-----BEGIN PRIVATE KEY-----\\nMII'"],
    ["credentialed-url", `const u="postgres://app_runtime:${PASS}@db.example.com:5432/khata";`],
    ["supabase-secret-key", "const k='sb_secret_" + "abcdefgh12345678';"],
    ["aws-access-key", "const k='AKIA" + "ABCDEFGHIJKLMNOP';"],
    ["server-only-variable-name", "const v = process.env.SUPABASE_SERVICE_ROLE_KEY;"],
    ["server-only-variable-name", "fetch(DATABASE_URL)"],
  ])("fails when static JS contains a %s", (rule, content) => {
    writeFileSync(path.join(dir, "static", "chunks", "leak.js"), `// padding\n${content}\n`);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`[${rule}]`);
    expect(r.stderr).toContain("leak.js:2");
  });

  it("scans pre-rendered HTML and RSC payloads", () => {
    writeFileSync(path.join(dir, "server", "app", "page.html"), `<script>${JWT}</script>`);
    writeFileSync(path.join(dir, "server", "app", "page.rsc"), `0:"${JWT}"`);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("page.html");
    expect(r.stderr).toContain("page.rsc");
  });

  it("does NOT scan server-only output (server code legitimately names these variables)", () => {
    mkdirSync(path.join(dir, "server", "chunks"), { recursive: true });
    writeFileSync(path.join(dir, "server", "chunks", "db.js"), "process.env.DATABASE_URL");
    writeFileSync(path.join(dir, "server", "app", "route.js"), "process.env.DATABASE_URL");
    expect(run().status).toBe(0);
  });

  it("scans source maps and CSS too", () => {
    writeFileSync(path.join(dir, "static", "chunks", "a.js.map"), `{"sourcesContent":["${JWT}"]}`);
    writeFileSync(path.join(dir, "static", "chunks", "a.css"), `/* ${JWT} */`);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("a.js.map");
    expect(r.stderr).toContain("a.css");
  });

  it("NEVER prints the matched secret", () => {
    writeFileSync(
      path.join(dir, "static", "chunks", "leak.js"),
      `const u="postgres://u:${PASS}@h/d"; const t="${JWT}";`,
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toContain(PASS);
    expect(r.stdout + r.stderr).not.toContain(JWT);
    expect(r.stdout + r.stderr).not.toContain("abcdefghij1234567890");
  });

  it("reports every finding, not only the first", () => {
    writeFileSync(path.join(dir, "static", "chunks", "a.js"), `${JWT}`);
    writeFileSync(path.join(dir, "static", "chunks", "b.js"), `process.env.DATABASE_URL`);
    const r = run();
    expect(r.stderr).toContain("2 finding(s)");
  });

  it("exits 2 with a clear message when the build directory is missing", () => {
    const r = spawnSync(process.execPath, [SCRIPT, path.join(dir, "does-not-exist")], { encoding: "utf8" });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("pnpm build");
  });

  it("finds nothing in a directory that merely mentions harmless text", () => {
    writeFileSync(path.join(dir, "static", "chunks", "ok.js"), "const eyJ = 'not a jwt'; const sk = 'sk_live';");
    expect(execFileSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" })).toContain("OK");
  });
});
