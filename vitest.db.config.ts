import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Database tests (D-014): they run against the REAL local PostgreSQL started by `pnpm db:up` (never mocks).
 * Files run one after another because they share one database. Start with `pnpm test:db`.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/support/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    globalSetup: ["tests/db/support/global-setup.ts"],
    fileParallelism: false,
    restoreMocks: true,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
