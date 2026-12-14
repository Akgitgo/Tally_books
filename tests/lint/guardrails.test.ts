/**
 * Verifies the lint guardrails against the PROJECT'S REAL ESLint configuration (eslint.config.mjs).
 * Source snippets are linted under virtual file paths so we also prove WHICH rule applies WHERE.
 *
 * These tests prove the guardrails catch the patterns they claim to catch. They do not prove
 * that no float ever touches money: the money rule is a naming heuristic (see its header).
 */
import path from "node:path";
import { ESLint, type Linter } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
let eslint: ESLint;

// ESLint loads Next.js' config, typescript-eslint and the plugins from disk on its FIRST lint call,
// which can take tens of seconds on a slow or busy filesystem. Pay that cold start once, here, with
// its own generous timeout, so no individual test can time out because it happened to run first
// (an intermittent 30 s timeout of the first test was observed before this warm-up was added).
beforeAll(async () => {
  eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, "eslint.config.mjs") });
  await eslint.lintText("export {};", { filePath: path.join(root, "src/lib/warmup.ts") });
}, 180_000);

async function lint(code: string, filePath: string): Promise<Linter.LintMessage[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, filePath) });
  const messages = result?.messages ?? [];
  // A snippet that does not even parse would make every "no violation" assertion meaningless.
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  return messages;
}

const only = (messages: Linter.LintMessage[], ruleId: string) => messages.filter((m) => m.ruleId === ruleId);

// ---------------------------------------------------------------------------------------------
describe("khata/no-float-money (D-007 principle)", () => {
  const FILE = "src/modules/ledger/domain/posting.ts";
  const RULE = "khata/no-float-money";

  const violations: Array<[string, string]> = [
    ["parseFloat on an amount", "const total = parseFloat(input.amount);"],
    ["Number() coercion of money", "const totalAmount = Number(form.amount);"],
    ["Number.parseFloat", "const price = Number.parseFloat(raw);"],
    ["multiplication with a price", "const gross = price * 1.18;"],
    ["addition of balances", "const net = balance + debit;"],
    ["compound assignment", "let total = '0'; total += credit;"],
    ["increment of money", "let balance = '0'; balance++;"],
    ["unary plus coercion", "const n = +amount;"],
    ["toFixed on money", "const s = amount.toFixed(2);"],
    ["Math.round on money", "const r = Math.round(total);"],
    ["numeric literal assigned to money", "const price = 99.99;"],
    ["integer literal assigned to money", "const amount = 100;"],
    ["numeric literal in an object", "const line = { debit: 10.5 };"],
    ["number-typed money in an interface", "export interface Line { amount: number }"],
    ["number-typed money parameter", "export function post(amount: number) { return amount; }"],
    ["nullable number money type", "export type T = { balance: number | null };"],
    ["z.number() money field", "const s = z.object({ amount: z.number().min(0) });"],
    ["z.coerce.number() money field", "const s = z.object({ price: z.coerce.number() });"],
  ];

  it.each(violations)("flags: %s", async (_label, code) => {
    expect(only(await lint(code, FILE), RULE).length).toBeGreaterThan(0);
  });

  const allowed: Array<[string, string]> = [
    ["money as a decimal string", 'const amount: string = "10.50";'],
    ["string concatenation with a money name", 'const label = "Total: " + total;'],
    ["Zod decimal-string schema", "const s = z.object({ amount: z.string().regex(/^\\d+(\\.\\d{1,2})?$/) });"],
    ["non-money 'total' words (pages)", "const totalPages: number = 3;"],
    ["non-money count", "const itemCount = rows.length + 1;"],
    ["plain loop counter", "for (let i = 0; i < 3; i++) { void i; }"],
    ["comparison is not arithmetic", "const ok = balance === other;"],
  ];

  it.each(allowed)("does not flag: %s", async (_label, code) => {
    expect(only(await lint(code, FILE), RULE)).toEqual([]);
  });

  it("is also active in React/UI files (not just domain code)", async () => {
    const msgs = await lint("export const x = () => parseFloat(amount);", "src/app/page.tsx");
    expect(only(msgs, RULE).length).toBeGreaterThan(0);
  });

  it("a disable comment WITH a reason suppresses it", async () => {
    const code = [
      "// eslint-disable-next-line khata/no-float-money -- test fixture for a reviewed exception",
      "const price = 99.99;",
    ].join("\n");
    const msgs = await lint(code, FILE);
    expect(only(msgs, RULE)).toEqual([]);
    expect(msgs.filter((m) => /Unused eslint-disable directive/.test(m.message))).toEqual([]);
  });

  it("a stale disable comment is itself an error (no blanket/leftover disables)", async () => {
    const code = ["// eslint-disable-next-line khata/no-float-money -- nothing to suppress", "const a = 1;"].join("\n");
    const msgs = await lint(code, FILE);
    expect(msgs.some((m) => /Unused eslint-disable directive/.test(m.message))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
describe("khata/no-tenant-id-in-mutation-schema (D-006 as amended; D-028: repo-wide, registry-backed, NOT a blanket ban)", () => {
  const RULE = "khata/no-tenant-id-in-mutation-schema";
  const schemaWith = (key: string) => `import { z } from "zod";\nexport const s = z.object({ ${key}: z.string() });`;

  it.each([
    ["a conventionally named schema file", "src/modules/ledger/schema.ts"],
    ["a Server Action file (inline schema)", "src/app/actions.ts"],
    ["an unconventionally named file", "src/modules/ledger/input.ts"],
    ["a shared lib file", "src/lib/anything.ts"],
    ["a plain JS file", "src/modules/ledger/input.js"],
  ])("flags a tenant id in a Zod schema in %s", async (_what, file) => {
    const found = only(await lint(schemaWith("companyId"), file), RULE);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toMatch(/selection hint, never proof of access/);
  });

  it.each([["company_id"], ["tenantId"], ["tenant_id"], ['"company_id"']])("flags the key %s too", async (key) => {
    expect(only(await lint(schemaWith(key), "src/modules/ledger/schema.ts"), RULE)).toHaveLength(1);
  });

  it("flags a computed key that cannot be checked statically", async () => {
    const code = 'import { z } from "zod";\nexport const s = z.object({ ["company" + "Id"]: z.string() });';
    const found = only(await lint(code, "src/modules/ledger/schema.ts"), RULE);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toMatch(/computed key/i);
  });

  it.each([
    ['formData.get("companyId")', 'export async function a(fd: FormData) { return fd.get("companyId"); }'],
    ['searchParams.get("company_id")', 'export const f = (p: URLSearchParams) => p.get("company_id");'],
    [
      "await request.json() destructuring",
      "export async function a(r: Request) { const { companyId } = await r.json(); return companyId; }",
    ],
  ])("flags a tenant id read straight from request data: %s", async (_what, code) => {
    expect(only(await lint(code, "src/app/actions.ts"), RULE)).toHaveLength(1);
  });

  it("allows a REVIEWED, REGISTERED input (tag above the statement)", async () => {
    const code = [
      'import { z } from "zod";',
      "// tenant-input-reviewed: TIR-000 company selector used for switching; membership re-verified server-side (D-006)",
      "export const selectCompanyInput = z.object({ companyId: z.string() });",
    ].join("\n");
    expect(only(await lint(code, "src/modules/company/schema.ts"), RULE)).toEqual([]);
  });

  it("allows a reviewed property (tag above the property) and a reviewed read", async () => {
    const prop = [
      'import { z } from "zod";',
      "export const s = z.object({",
      "  // tenant-input-reviewed: TIR-000 company switcher hint; server verifies membership on every request",
      "  companyId: z.string(),",
      "});",
    ].join("\n");
    expect(only(await lint(prop, "src/app/actions.ts"), RULE)).toEqual([]);
    const read = [
      "// tenant-input-reviewed: TIR-000 company switcher hint; server verifies membership on every request",
      'export const f = (fd: FormData) => fd.get("companyId");',
    ].join("\n");
    expect(only(await lint(read, "src/app/actions.ts"), RULE)).toEqual([]);
  });

  it("rejects a tag whose id is not in the registry", async () => {
    const code = [
      'import { z } from "zod";',
      "// tenant-input-reviewed: TIR-999 pretend this was reviewed by somebody",
      "export const s = z.object({ companyId: z.string() });",
    ].join("\n");
    const found = only(await lint(code, "src/modules/ledger/schema.ts"), RULE);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toMatch(/not listed in the tenant-input review registry/);
  });

  it("rejects a registered tag without a real reason", async () => {
    const code = [
      'import { z } from "zod";',
      "// tenant-input-reviewed: TIR-000 ok",
      "export const s = z.object({ companyId: z.string() });",
    ].join("\n");
    const found = only(await lint(code, "src/modules/ledger/schema.ts"), RULE);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toMatch(/needs a real reason/);
  });

  it("rejects the old free-text tag (no registry id)", async () => {
    const code = [
      'import { z } from "zod";',
      "// tenant-input-reviewed: company selector used for switching; membership re-verified",
      "export const s = z.object({ companyId: z.string() });",
    ].join("\n");
    expect(only(await lint(code, "src/modules/ledger/schema.ts"), RULE)).toHaveLength(1);
  });

  it("does not flag schemas without tenant ids, nor test files (no blanket ban)", async () => {
    const ok =
      'import { z } from "zod";\nexport const s = z.object({ name: z.string(), notes: z.string().optional() });';
    expect(only(await lint(ok, "src/modules/ledger/schema.ts"), RULE)).toEqual([]);
    expect(only(await lint(schemaWith("companyId"), "src/modules/ledger/schema.test.ts"), RULE)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("server-only guardrails", () => {
  const REQUIRE = "khata/require-server-only";
  const NO_CLIENT = "khata/no-server-import-in-client";

  it.each([
    ["repository", "src/modules/ledger/repo.ts"],
    ["service", "src/modules/ledger/service.ts"],
    ["database access", "src/lib/db/client.ts"],
    ["server env", "src/lib/env.server.ts"],
  ])('requires `import "server-only"` in a %s file', async (_what, file) => {
    expect(only(await lint("export const x = 1;", file), REQUIRE)).toHaveLength(1);
    expect(only(await lint('import "server-only";\nexport const x = 1;', file), REQUIRE)).toEqual([]);
  });

  it("does not require it in test files or ordinary modules", async () => {
    expect(only(await lint("export const x = 1;", "src/modules/ledger/repo.test.ts"), REQUIRE)).toEqual([]);
    expect(only(await lint("export const x = 1;", "src/modules/ledger/domain/posting.ts"), REQUIRE)).toEqual([]);
  });

  it.each([
    ['import "server-only";'],
    ['import { env } from "@/lib/env.server";'],
    ['import { db } from "@/lib/db/client";'],
    ['import { q } from "@/modules/ledger/repo";'],
  ])('a "use client" file must not import: %s', async (importLine) => {
    const code = `"use client";\n${importLine}\nexport const W = () => null;`;
    expect(only(await lint(code, "src/components/widget.tsx"), NO_CLIENT)).toHaveLength(1);
  });

  it("does not object when there is no use-client directive, or the import is client-safe", async () => {
    expect(
      only(await lint('import "server-only";\nexport const W = () => null;', "src/app/page.tsx"), NO_CLIENT),
    ).toEqual([]);
    const ok = '"use client";\nimport { Button } from "@/components/ui/button";\nexport const W = () => Button;';
    expect(only(await lint(ok, "src/components/widget.tsx"), NO_CLIENT)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("module boundaries (D-001: modular monolith)", () => {
  const RULE = "no-restricted-imports";

  it("src/lib may not depend on modules, components or app", async () => {
    expect(only(await lint('import { x } from "@/modules/ledger";\nvoid x;', "src/lib/a.ts"), RULE)).toHaveLength(1);
    expect(only(await lint('import { x } from "@/components/ui/button";\nvoid x;', "src/lib/a.ts"), RULE)).toHaveLength(
      1,
    );
  });

  it("UI components may not import repositories, services or database access", async () => {
    for (const src of ["@/modules/ledger/repo", "@/modules/ledger/service", "@/lib/db/client"]) {
      expect(only(await lint(`import { q } from "${src}";\nvoid q;`, "src/components/a.tsx"), RULE)).toHaveLength(1);
    }
  });

  it("routes must use a module's public index, not its internals", async () => {
    expect(
      only(await lint('import { q } from "@/modules/ledger/repo";\nvoid q;', "src/app/page.tsx"), RULE),
    ).toHaveLength(1);
    expect(only(await lint('import { q } from "@/modules/ledger";\nvoid q;', "src/app/page.tsx"), RULE)).toEqual([]);
  });

  it("modules may not depend on UI/app, and may not reach into another module's internals", async () => {
    const file = "src/modules/ledger/domain/a.ts";
    expect(only(await lint('import { x } from "@/app/page";\nvoid x;', file), RULE)).toHaveLength(1);
    expect(only(await lint('import { x } from "@/components/ui/button";\nvoid x;', file), RULE)).toHaveLength(1);
    expect(only(await lint('import { x } from "@/modules/vouchers/repo";\nvoid x;', file), RULE)).toHaveLength(1);
    expect(only(await lint('import { x } from "@/modules/vouchers";\nvoid x;', file), RULE)).toEqual([]);
    expect(only(await lint('import { y } from "../repo";\nvoid y;', file), RULE)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("Prisma is private to src/lib/db (D-035)", () => {
  const RULE = "no-restricted-imports";
  const IMPORTS = [
    'import { PrismaClient } from "@prisma/client";',
    'import { PrismaPg } from "@prisma/adapter-pg";',
    'import { PrismaClient } from "@/generated/prisma/client";',
    'import { Prisma } from "@/generated/prisma";',
  ];
  const outside = [
    "src/modules/ledger/repo.ts",
    "src/modules/ledger/domain/a.ts",
    "src/app/page.tsx",
    "src/app/api/x/route.ts",
    "src/components/a.tsx",
    "src/lib/other/a.ts",
    "src/proxy.ts",
  ];

  it.each(IMPORTS)("flags %s outside src/lib/db", async (code) => {
    for (const file of outside) {
      expect(
        only(
          await lint(
            `${code}
void 0;`,
            file,
          ),
          RULE,
        ),
        `${file}: ${code}`,
      ).toHaveLength(1);
    }
  });

  it("allows Prisma inside src/lib/db (the boundary itself)", async () => {
    for (const code of IMPORTS) {
      expect(
        only(
          await lint(
            `${code}
void 0;`,
            "src/lib/db/client.server.ts",
          ),
          RULE,
        ),
      ).toEqual([]);
    }
  });

  it("src/lib/db still may not depend on modules, components or app", async () => {
    const code = 'import { x } from "@/modules/ledger";\nvoid x;';
    expect(only(await lint(code, "src/lib/db/a.server.ts"), RULE)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
describe("owner-required control: no unsafe raw SQL APIs", () => {
  const RULE = "no-restricted-syntax";

  it.each([["$queryRawUnsafe"], ["$executeRawUnsafe"]])("flags %s", async (api) => {
    const code = `export const f = (db: { ${api}: (s: string) => unknown }) => db.${api}("select 1");`;
    expect(only(await lint(code, "src/modules/ledger/domain/q.ts"), RULE).length).toBeGreaterThan(0);
  });

  it("does not flag the parameterised tagged-template forms", async () => {
    const code =
      "export const f = (db: { $queryRaw: (s: TemplateStringsArray) => unknown }) => db.$queryRaw`select 1`;";
    expect(only(await lint(code, "src/modules/ledger/domain/q.ts"), RULE)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("server-only by CONTENT (D-028)", () => {
  const RULE = "khata/require-server-only-for-server-apis";

  it.each([
    ["reading process.env", "export const secret = process.env.DATABASE_URL;"],
    ['process.env["X"]', 'export const secret = process.env["X"];'],
    ["importing pg", 'import { Pool } from "pg";\nexport const p = Pool;'],
    ["importing @prisma/client", 'import { PrismaClient } from "@prisma/client";\nexport const c = PrismaClient;'],
    [
      "importing @supabase/ssr",
      'import { createServerClient } from "@supabase/ssr";\nexport const c = createServerClient;',
    ],
    ["importing node:fs", 'import fs from "node:fs";\nexport const r = fs.readFileSync;'],
  ])("requires server-only when a file uses a server API: %s", async (_what, code) => {
    expect(only(await lint(code, "src/lib/whatever.ts"), RULE)).toHaveLength(1);
    expect(only(await lint(`import "server-only";\n${code}`, "src/lib/whatever.ts"), RULE)).toEqual([]);
  });

  it("allows NEXT_PUBLIC_* variables and test files without server-only", async () => {
    expect(
      only(await lint("export const u = process.env.NEXT_PUBLIC_APP_URL;", "src/lib/env.client.ts"), RULE),
    ).toEqual([]);
    expect(only(await lint("export const s = process.env.SECRET;", "src/lib/x.test.ts"), RULE)).toEqual([]);
  });

  it("also requires it by filename patterns that drifted before (db.ts, repository.ts)", async () => {
    expect(only(await lint("export const db = {};", "src/lib/db.ts"), "khata/require-server-only")).toHaveLength(1);
    expect(
      only(await lint("export const q = 1;", "src/modules/ledger/repository.ts"), "khata/require-server-only"),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
describe("relative-path and dynamic-import boundary escapes (D-028)", () => {
  const REL = "khata/no-relative-boundary-escape";

  it.each([
    ["lib reaching into modules", "src/lib/a.ts", "../modules/ledger/repo"],
    ["lib reaching into components", "src/lib/a.ts", "../components/ui/button"],
    ["module reaching into another module's internals", "src/modules/ledger/a.ts", "../vouchers/repo"],
    ["module reaching into app", "src/modules/ledger/domain/a.ts", "../../../app/page"],
    ["component reaching into app", "src/components/a.tsx", "../app/page"],
    ["component reaching into database access", "src/components/a.tsx", "../lib/db/client"],
    ["app reaching into a module's internals", "src/app/page.tsx", "../modules/ledger/repo"],
  ])("flags: %s", async (_what, file, spec) => {
    expect(only(await lint(`import { x } from "${spec}";\nvoid x;`, file), REL)).toHaveLength(1);
  });

  it("allows legitimate relative imports", async () => {
    const ok: Array<[string, string]> = [
      ["src/modules/ledger/service.ts", "./repo"],
      ["src/modules/ledger/domain/a.ts", "../repo"],
      ["src/app/page.tsx", "../modules/ledger"],
      ["src/components/a.tsx", "../lib/utils"],
      ["src/lib/a.ts", "./utils"],
    ];
    for (const [file, spec] of ok) {
      expect(only(await lint(`import { x } from "${spec}";\nvoid x;`, file), REL)).toEqual([]);
    }
  });

  it("flags a dynamic import of a module internal by alias", async () => {
    const msgs = await lint('export const f = () => import("@/modules/ledger/repo");', "src/app/page.tsx");
    expect(only(msgs, "no-restricted-syntax").length).toBeGreaterThan(0);
  });

  it("flags string-keyed access to unsafe SQL APIs", async () => {
    const code = "export const f = (db: { [k: string]: (s: string) => unknown }) => db['$queryRawUnsafe']('select 1');";
    expect(only(await lint(code, "src/modules/ledger/domain/q.ts"), "no-restricted-syntax").length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
describe("coverage: guardrails also apply outside src/**/*.ts(x) (D-028)", () => {
  it.each([
    ["a .js file under src/", "src/modules/ledger/domain/x.js"],
    ["a .mjs file under src/", "src/lib/x.mjs"],
    ["a stray ROOT app/ folder", "app/page.tsx"],
    ["a stray ROOT pages/ folder", "pages/index.tsx"],
  ])("applies the money rule to %s", async (_what, file) => {
    const code = "export const f = (price) => price * 1.18;";
    expect(only(await lint(code, file), "khata/no-float-money").length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Permanent regression suite of the 31 realistic probes from the independent Q1 review (2026-11-27).
// `caught` = at least one of the listed rule ids must fire. KNOWN GAPS are `it.fails`: they document
// what the guardrails cannot do (naming heuristic, type-only inputs, open policy) -- if one starts to
// be caught the test fails, which is the signal to move it to the `caught` list and update the docs.
describe("regression probes (independent Q1 review)", () => {
  const MONEY_FILE = "src/modules/ledger/domain/x.ts";
  const SCHEMA_FILE = "src/modules/ledger/schema.ts";
  type Probe = [id: string, what: string, file: string, code: string, rules: string[]];

  const caught: Probe[] = [
    [
      "M01",
      "Number(formData.get('amount'))",
      MONEY_FILE,
      'export const f = (formData: FormData) => Number(formData.get("amount"));',
      ["khata/no-float-money"],
    ],
    [
      "M02",
      "gst = Number(base) * 0.18",
      MONEY_FILE,
      "export const f = (base: string) => { const gst = Number(base) * 0.18; return gst; };",
      ["khata/no-float-money"],
    ],
    [
      "M03",
      "tax computed from neutral operands",
      MONEY_FILE,
      "export const f = (a: number, b: number) => { const tax = a * b; return tax; };",
      ["khata/no-float-money"],
    ],
    [
      "M04",
      "gross.toFixed(2)",
      MONEY_FILE,
      "export const f = (gross: number) => gross.toFixed(2);",
      ["khata/no-float-money"],
    ],
    [
      "M05",
      "reduce summing i.price",
      MONEY_FILE,
      "export const f = (items: { price: string }[]) => items.reduce((s, i) => s + Number(i.price), 0);",
      ["khata/no-float-money"],
    ],
    [
      "M06",
      "amount - discount",
      MONEY_FILE,
      "export const f = (amount: string, discount: string) => amount - discount;",
      ["khata/no-float-money"],
    ],
    [
      "M08",
      "Math.floor(paise / 100)",
      MONEY_FILE,
      "export const f = (paise: number) => Math.floor(paise / 100);",
      ["khata/no-float-money"],
    ],
    [
      "M09",
      "optional number param",
      MONEY_FILE,
      "export function f(price?: number) { return price; }",
      ["khata/no-float-money"],
    ],
    ["M10", "number[] of amounts", MONEY_FILE, "export const amounts: number[] = [];", ["khata/no-float-money"]],
    [
      "M11",
      "Intl.NumberFormat on a money value",
      MONEY_FILE,
      "export const f = (total: string) => new Intl.NumberFormat('en-IN').format(Number(total));",
      ["khata/no-float-money"],
    ],
    [
      "M12",
      "money in a .js file under src/",
      "src/modules/ledger/domain/x.js",
      "export const f = (price) => price * 1.18;",
      ["khata/no-float-money"],
    ],
    [
      "M13",
      "money in a ROOT app/ dir",
      "app/page.tsx",
      "export const f = (price: number) => price * 1.18;",
      ["khata/no-float-money"],
    ],
    [
      "M14",
      "arrow function named calcTax returning a product",
      MONEY_FILE,
      "export const calcTax = (a: number, b: number) => a * b;",
      ["khata/no-float-money"],
    ],
    [
      "T01",
      "companyId in schema.ts",
      SCHEMA_FILE,
      'import { z } from "zod";\nexport const s = z.object({ companyId: z.string() });',
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "T02",
      "companyId in a Server Action file",
      "src/app/actions.ts",
      '"use server";\nimport { z } from "zod";\nexport const s = z.object({ companyId: z.string() });',
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "T03",
      "companyId in an unconventionally named file",
      "src/modules/ledger/input.ts",
      'import { z } from "zod";\nexport const s = z.object({ companyId: z.string() });',
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "T04",
      "computed key",
      SCHEMA_FILE,
      'import { z } from "zod";\nexport const s = z.object({ ["company" + "Id"]: z.string() });',
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "T06",
      "reading companyId from FormData",
      "src/app/actions.ts",
      'export async function a(fd: FormData) { const id = fd.get("companyId"); return id; }',
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "S01",
      "src/lib/db.ts without server-only",
      "src/lib/db.ts",
      "export const db = {};",
      ["khata/require-server-only"],
    ],
    [
      "S02",
      "repository.ts without server-only",
      "src/modules/ledger/repository.ts",
      "export const q = 1;",
      ["khata/require-server-only"],
    ],
    [
      "S03",
      "client component importing env.server",
      "src/components/w.tsx",
      '"use client";\nimport { env } from "@/lib/env.server";\nexport const W = () => env;',
      ["khata/no-server-import-in-client"],
    ],
    [
      "B01",
      "relative cross-module deep import",
      "src/modules/ledger/a.ts",
      'import { x } from "../vouchers/repo";\nvoid x;',
      ["khata/no-relative-boundary-escape"],
    ],
    [
      "B02",
      "lib reaching into modules via relative path",
      "src/lib/a.ts",
      'import { x } from "../modules/ledger/repo";\nvoid x;',
      ["khata/no-relative-boundary-escape"],
    ],
    [
      "B03",
      "dynamic import of a module internal",
      "src/app/page.tsx",
      'export const f = () => import("@/modules/ledger/repo");',
      ["no-restricted-syntax"],
    ],
    [
      "B04",
      "re-export of a module internal in app",
      "src/app/page.tsx",
      'export * from "@/modules/ledger/repo";',
      ["no-restricted-imports"],
    ],
    [
      "B05",
      "component importing @/app",
      "src/components/a.tsx",
      'import { x } from "@/app/page";\nvoid x;',
      ["no-restricted-imports"],
    ],
    [
      "Q01",
      "db.$queryRawUnsafe",
      MONEY_FILE,
      "export const f = (db: { $queryRawUnsafe: (s: string) => unknown }) => db.$queryRawUnsafe('select 1');",
      ["no-restricted-syntax"],
    ],
    [
      "Q02",
      'db["$queryRawUnsafe"]',
      MONEY_FILE,
      "export const f = (db: { [k: string]: (s: string) => unknown }) => db['$queryRawUnsafe']('select 1');",
      ["no-restricted-syntax"],
    ],
  ];

  it.each(caught)("%s caught: %s", async (_id, _what, file, code, rules) => {
    const fired = new Set((await lint(code, file)).map((m) => m.ruleId));
    expect(rules.some((r) => fired.has(r))).toBe(true);
  });

  const knownGaps: Probe[] = [
    [
      "M07",
      "parseFloat on a NEUTRALLY named value (inherent to a naming heuristic; the Money type is the real guard)",
      MONEY_FILE,
      "export const f = (v: string) => parseFloat(v);",
      ["khata/no-float-money"],
    ],
    [
      "T05",
      "TypeScript-only input type with companyId (only Zod schemas / request reads are checked)",
      SCHEMA_FILE,
      "export interface CreateLedgerInput { companyId: string; name: string }",
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "T07",
      "key 'company' is not recognised as a tenant id",
      SCHEMA_FILE,
      'import { z } from "zod";\nexport const s = z.object({ company: z.string() });',
      ["khata/no-tenant-id-in-mutation-schema"],
    ],
    [
      "Q03",
      "Prisma.raw(userInput) -- tagged/raw SQL policy is still open (SD-07)",
      MONEY_FILE,
      "export const f = (P: { raw: (s: string) => unknown }, u: string) => P.raw(u);",
      ["no-restricted-syntax"],
    ],
  ];

  it.fails.each(knownGaps)("KNOWN GAP %s: %s", async (_id, _what, file, code, rules) => {
    const fired = new Set((await lint(code, file)).map((m) => m.ruleId));
    expect(rules.some((r) => fired.has(r))).toBe(true);
  });
});
