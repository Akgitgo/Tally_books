// ESLint flat config (Next.js 16: `next lint` was removed; run `pnpm lint`, i.e. `eslint .`).
//
// Layers:
//   1. Next.js + React + TypeScript recommended rules (eslint-config-next), Prettier-compatible.
//   2. Khata Grid guardrails (local plugin, tools/eslint-plugin-khata):
//        - D-007 (principle): no floating-point money
//        - D-006 (amended):   no unreviewed tenant ids in browser-supplied input (D-028: repo-wide, registry)
//        - server-only boundary (by filename AND by content) and module boundaries (D-001, relative paths too)
//        - owner-required control: no unsafe raw-SQL APIs
//   All guardrails are verified against THIS configuration by tests/lint/*.test.ts.
//
// Coverage note (D-028): guardrails apply to every source language under src/, and ALSO to a stray
// root `app/` or `pages/` folder. tests/structure/layout.test.ts additionally fails if such a root
// folder exists (Next.js prefers a root `app/` over `src/app`, which would silently bypass src/ rules).
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import khata from "./tools/eslint-plugin-khata/index.mjs";

const EXT = "{ts,tsx,js,jsx,mjs,cjs}";
const SRC = [`src/**/*.${EXT}`, `app/**/*.${EXT}`, `pages/**/*.${EXT}`];
const TESTS = ["**/*.test.{ts,tsx,js,jsx,mjs,cjs}"];

/** Files that must never be bundled for the browser, recognised BY NAME (content is checked separately). */
const SERVER_ONLY_FILES = [
  `src/**/*.server.${EXT}`,
  `src/lib/db.${EXT}`,
  `src/lib/db/**/*.${EXT}`,
  `src/modules/**/repo.${EXT}`,
  `src/modules/**/repository.${EXT}`,
  `src/modules/**/service.${EXT}`,
  `src/modules/**/repo/**/*.${EXT}`,
  `src/modules/**/repositories/**/*.${EXT}`,
  `src/modules/**/services/**/*.${EXT}`,
];

const restrict = (patterns) => ["error", { patterns }];

/** Prisma may be imported ONLY inside src/lib/db (D-035): everything else uses withUser()/withTenant(). */
const PRISMA_ONLY_IN_DB = {
  group: [
    "@prisma/*",
    "@prisma/**",
    "@/generated/prisma",
    "@/generated/prisma/**",
    "**/generated/prisma",
    "**/generated/prisma/**",
  ],
  message:
    "Prisma is private to src/lib/db. Reach the database only through withUser() / withTenant() (D-035); a raw client would bypass the tenant context.",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,

  globalIgnores([".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts", "src/generated/**"]),

  // A disable comment that no longer suppresses anything is itself an error (stops stale/blanket disables).
  { linterOptions: { reportUnusedDisableDirectives: "error" } },

  // --- Khata Grid guardrails -------------------------------------------------------------
  {
    files: SRC,
    plugins: { khata },
    rules: {
      "khata/no-float-money": "error",
      "khata/no-server-import-in-client": "error",
      "khata/no-relative-boundary-escape": "error",
      // Owner-required control (execution queue, "Critical security model"): no unsafe raw SQL.
      // Individually reviewed exceptions need `// eslint-disable-next-line no-restricted-syntax -- <reason>`.
      "no-restricted-syntax": [
        "error",
        {
          selector: "Identifier[name=/^\\$(query|execute)RawUnsafe$/]",
          message:
            "Unsafe raw SQL APIs ($queryRawUnsafe / $executeRawUnsafe) are not allowed. Use parameterised queries; a reviewed, narrowly scoped exception needs a disable comment with a reason.",
        },
        {
          selector: "Literal[value=/^\\$(query|execute)RawUnsafe$/]",
          message: "Unsafe raw SQL APIs are not allowed, including string-keyed access (db['$queryRawUnsafe']).",
        },
        {
          // `import("@/modules/x/repo")` bypasses the static-import boundary rules.
          selector: "ImportExpression[source.value=/^@\\/modules\\/[^/]+\\/./]",
          message: "Dynamic imports must also use a module's public index (`@/modules/<name>`), never its internals.",
        },
      ],
    },
  },
  {
    // Tenant ids in browser-supplied input need an auditable review (docs/tenant-input-reviews.md).
    files: SRC,
    ignores: TESTS,
    plugins: { khata },
    rules: { "khata/no-tenant-id-in-mutation-schema": "error" },
  },
  {
    files: SERVER_ONLY_FILES,
    ignores: TESTS,
    plugins: { khata },
    rules: { "khata/require-server-only": "error" },
  },
  {
    // Content-based: any file that reads process.env (except NEXT_PUBLIC_*) or imports database /
    // server packages must be server-only, whatever it is called.
    files: SRC,
    ignores: TESTS,
    plugins: { khata },
    rules: { "khata/require-server-only-for-server-apis": "error" },
  },

  // --- Module boundaries (D-001: modular monolith) ----------------------------------------
  // Disjoint file sets so each `no-restricted-imports` block applies cleanly. Relative-path escapes
  // are covered by khata/no-relative-boundary-escape; the `**/x/**` patterns below are a second net.
  {
    files: [`src/lib/**/*.${EXT}`],
    ignores: [`src/lib/db/**/*.${EXT}`],
    rules: {
      "no-restricted-imports": restrict([
        {
          group: ["@/modules", "@/modules/**", "@/components", "@/components/**", "@/app", "@/app/**"],
          message: "src/lib is foundational: it must not depend on modules, components or app routes.",
        },
        PRISMA_ONLY_IN_DB,
      ]),
    },
  },
  {
    // The database boundary itself: the only place Prisma may be imported.
    files: [`src/lib/db/**/*.${EXT}`],
    rules: {
      "no-restricted-imports": restrict([
        {
          group: ["@/modules", "@/modules/**", "@/components", "@/components/**", "@/app", "@/app/**"],
          message: "src/lib is foundational: it must not depend on modules, components or app routes.",
        },
      ]),
    },
  },
  {
    files: [`src/components/**/*.${EXT}`],
    rules: {
      "no-restricted-imports": restrict([
        {
          group: ["@/lib/db", "@/lib/db/**", "@/modules/*/repo", "@/modules/*/service", "@/app", "@/app/**"],
          message:
            "UI components must not import repositories, services, database access or app routes. Receive data as props.",
        },
        PRISMA_ONLY_IN_DB,
      ]),
    },
  },
  {
    files: [`src/modules/**/*.${EXT}`],
    rules: {
      "no-restricted-imports": restrict([
        {
          group: ["@/app", "@/app/**", "@/components", "@/components/**"],
          message: "Domain modules must not depend on UI or app routes.",
        },
        {
          group: ["@/modules/*/*"],
          message:
            "Import another module only through its public index (`@/modules/<name>`), never its internals. Use relative imports inside your own module.",
        },
        PRISMA_ONLY_IN_DB,
      ]),
    },
  },
  {
    files: [`src/app/**/*.${EXT}`, `src/proxy.${EXT}`],
    rules: {
      "no-restricted-imports": restrict([
        {
          group: ["@/modules/*/*"],
          message: "Import a module only through its public index (`@/modules/<name>`), never its internals.",
        },
        PRISMA_ONLY_IN_DB,
      ]),
    },
  },
]);
