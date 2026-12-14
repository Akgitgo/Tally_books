import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // The real `server-only` package throws when imported outside a React Server environment.
      // Under Vitest (plain Node) we swap in an empty module so server-only files stay testable.
      "server-only": path.resolve(__dirname, "tests/support/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
    // Database tests need the local PostgreSQL stack and have their own config: `pnpm test:db`.
    exclude: [...configDefaults.exclude, "tests/db/**"],
    restoreMocks: true,
    // Lint-guardrail tests spin up ESLint with the full project config; give them headroom.
    testTimeout: 30_000,
  },
});
