/**
 * Structural checks on the CI pipeline (queue item Q6). They cannot prove the workflow runs (a run exists since the
 * push of 2026-12-01, but nobody has read its result — that is stated in the workflow and the runbook); they prove it
 * is wired the way the decisions require, and that it cannot silently fall out of step with `pnpm verify`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { format } from "prettier";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const workflow = read(".github/workflows/ci.yml");
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string>; packageManager: string };
const uncommented = workflow
  .split("\n")
  .filter((l) => !l.trim().startsWith("#"))
  .join("\n");

describe("the YAML files are valid YAML (GitHub rejects an invalid workflow outright)", () => {
  it.each([".github/workflows/ci.yml", ".github/dependabot.yml", "infra/local/compose.yaml"])(
    "%s parses",
    async (file) => {
      await expect(format(read(file), { parser: "yaml" })).resolves.toBeTypeOf("string");
    },
  );

  it("every step has a name, and a name containing a colon is quoted (an unquoted `a: b` is a nested mapping)", () => {
    const names = [...uncommented.matchAll(/^\s*- name: (.*)$/gm)].map((m) => m[1]!.trim());
    expect(names.length).toBeGreaterThan(10);
    for (const n of names) {
      if (/:\s/.test(n)) expect(n, n).toMatch(/^".*"$|^'.*'$/);
    }
  });
});

describe("workflow safety", () => {
  it("the token is read-only and no write permission exists anywhere", () => {
    expect(uncommented).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(uncommented).not.toMatch(/:\s*write\b/);
  });

  it("uses no secrets, no pull_request_target, no workflow_run", () => {
    expect(uncommented).not.toMatch(/secrets\./);
    expect(uncommented).not.toMatch(/pull_request_target|workflow_run/);
  });

  it("every action is first-party and pinned to a full 40-character commit SHA (tags can be moved)", () => {
    const uses = [...uncommented.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThanOrEqual(2);
    for (const u of uses) {
      expect(u, u).toMatch(/^actions\/(checkout|setup-node)@[0-9a-f]{40}$/);
    }
  });

  it("checkout does not persist credentials into the workspace", () => {
    expect(uncommented).toMatch(/persist-credentials: false/);
  });

  it("the gitleaks download is pinned to a version and verified against a SHA-256 before it runs", () => {
    expect(uncommented).toMatch(/VERSION=\d+\.\d+\.\d+/);
    expect(uncommented).toMatch(/SHA256=[0-9a-f]{64}/);
    const checkAt = uncommented.indexOf("sha256sum -c");
    const runAt = uncommented.indexOf("/tmp/gitleaks/gitleaks git");
    expect(checkAt).toBeGreaterThan(-1);
    expect(runAt).toBeGreaterThan(checkAt);
  });

  it("pnpm comes from Corepack at the version pinned in package.json, not from an unpinned install", () => {
    expect(pkg.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
    expect(uncommented).toMatch(/corepack enable/);
    expect(uncommented).not.toMatch(/npm (i|install) -g|pnpm\/action-setup/);
  });

  it("is honest about what it is: it does not block merges and has not been run yet", () => {
    expect(workflow).toMatch(/does NOT BLOCK/);
    expect(workflow).toMatch(/NEVER been run/);
  });

  it("runs on pull requests and on pushes to main and develop", () => {
    expect(uncommented).toMatch(/pull_request:\n\s+branches: \[main, develop\]/);
    expect(uncommented).toMatch(/push:\n\s+branches: \[main, develop\]/);
  });
});

describe("workflow covers the whole local gate", () => {
  const verifySteps = [...pkg.scripts.verify!.matchAll(/pnpm run ([\w:-]+)/g)].map((m) => m[1]!);

  it("`pnpm verify` is the chain we think it is (a change here must be reviewed against ci.yml)", () => {
    expect(verifySteps).toEqual([
      "hygiene",
      "format:check",
      "lint",
      "typecheck",
      "test",
      "test:db",
      "build",
      "scan:bundle",
      "e2e",
    ]);
  });

  it.each(verifySteps)("CI runs `pnpm run %s`", (step) => {
    expect(uncommented).toContain(`pnpm run ${step}`);
  });

  it("CI also runs what verify cannot (it needs the network or full history): secret scan, dependency audit, install --frozen-lockfile", () => {
    expect(uncommented).toContain("pnpm install --frozen-lockfile");
    expect(uncommented).toContain("pnpm run audit:deps");
    expect(pkg.scripts["audit:deps"]).toBe("pnpm audit --prod && pnpm audit --audit-level=high");
    expect(uncommented).toMatch(/gitleaks git --redact/);
    expect(uncommented).toContain("fetch-depth: 0");
  });

  it("the secret scan and the dependency audit are their OWN jobs, so a red one cannot make GitHub skip the quality gate", () => {
    // A failing step stops every later step of the SAME job. Before 2026-12-01 both checks sat in front of lint, tests,
    // build and the browser tests, so one advisory (or one scan finding) would have hidden every other result.
    const jobs = [...uncommented.matchAll(/^ {2}([a-z-]+):\r?\n {4}name: /gm)].map((m) => m[1]);
    expect(jobs).toEqual(["verify", "secret-scan", "dependency-audit"]);
    const gate = uncommented.slice(uncommented.indexOf("  verify:"), uncommented.indexOf("  secret-scan:"));
    expect(gate).not.toContain("gitleaks");
    expect(gate).not.toContain("audit:deps");
    const scan = uncommented.slice(uncommented.indexOf("  secret-scan:"), uncommented.indexOf("  dependency-audit:"));
    expect(scan).toContain("fetch-depth: 0"); // the scan needs the full history
    expect(scan).toMatch(/gitleaks git --redact/);
  });

  it("brings the database stack up and sets it up BEFORE the database tests, and checks drift", () => {
    const order = ["pnpm run db:up", "pnpm run db:setup", "pnpm run test:db", "pnpm run db:drift"].map((s) =>
      uncommented.indexOf(s),
    );
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("builds BEFORE the database stack exists, so the build is proven to need no runtime secrets", () => {
    const build = uncommented.indexOf("pnpm run build");
    const dbUp = uncommented.indexOf("pnpm run db:up");
    const e2e = uncommented.indexOf("pnpm run e2e");
    expect(build).toBeGreaterThan(-1);
    expect(build).toBeLessThan(dbUp);
    expect(e2e).toBeGreaterThan(dbUp); // the E2E step reuses that build, after the stack is up
  });

  it("runs on Linux (case-sensitive filesystem) with a pinned runner image, and has a timeout", () => {
    expect(uncommented).toMatch(/runs-on: ubuntu-\d+\.\d+/);
    expect(uncommented).toMatch(/timeout-minutes: \d+/);
  });

  it("uses the Node version from .nvmrc (single source of truth)", () => {
    expect(uncommented).toMatch(/node-version-file: \.nvmrc/);
    expect(read(".nvmrc").trim()).toMatch(/^\d+/);
  });
});

describe("dependabot and the pull-request template", () => {
  const dependabot = read(".github/dependabot.yml");

  it("version updates wait 7 days, like the pnpm minimumReleaseAge rule", () => {
    expect((dependabot.match(/default-days: 7/g) ?? []).length).toBe(2);
    expect(read("pnpm-workspace.yaml")).toMatch(/minimumReleaseAge: 10080/);
  });

  it("covers npm and github-actions only (Docker images are pinned by digest and bumped by hand, D-030)", () => {
    const ecosystems = [...dependabot.matchAll(/package-ecosystem: (\S+)/g)].map((m) => m[1]);
    expect(ecosystems).toEqual(["npm", "github-actions"]);
  });

  it("the PR template states that GitHub cannot enforce green CI and asks for real evidence", () => {
    const t = read(".github/pull_request_template.md");
    expect(t).toMatch(/do not merge on red/i);
    expect(t).toMatch(/never claim a result that was not run/i);
    expect(t).toMatch(/DEVELOPMENT_STANDARD\.md §5/);
  });
});

describe("git hooks (compensating controls, D-021)", () => {
  it("pre-commit runs hygiene and gitleaks on staged changes; pre-push runs the full verify", () => {
    const commit = read(".githooks/pre-commit");
    const push = read(".githooks/pre-push");
    expect(commit).toContain("scripts/ci/hygiene.mjs");
    expect(commit).toMatch(/git --staged/);
    expect(push).toContain("pnpm run verify");
    expect(pkg.scripts["hooks:install"]).toBe("git config core.hooksPath .githooks");
  });

  it("hooks are tracked with LF endings (a CRLF shebang fails on Linux/macOS)", () => {
    for (const f of [".githooks/pre-commit", ".githooks/pre-push"]) expect(read(f)).not.toContain("\r");
    expect(read(".gitattributes")).toMatch(/\* text=auto eol=lf/);
  });
});
