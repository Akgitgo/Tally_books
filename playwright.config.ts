import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (queue item Q7). They drive a real browser against the PRODUCTION build (`next start`) with the
 * real local Postgres and the real Auth service: no fake auth, no mocked database (project hard rule 14).
 *
 *   pnpm e2e          run against the EXISTING production build (`pnpm build` first; `pnpm verify` does)
 *   pnpm e2e:full     build, then run
 *   (needs: pnpm db:up && pnpm db:setup)
 *
 * Browser: on a developer machine the installed Microsoft Edge is used (no download); in CI the bundled Chromium
 * (`playwright install --with-deps chromium`). Override with PW_CHANNEL (e.g. PW_CHANNEL=chrome).
 */
const PORT = 3210;
const baseURL = `http://localhost:${PORT}`;
const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : "msedge");

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  expect: { timeout: 15_000 },
  globalSetup: "./tests/e2e/support/global-setup.ts",
  use: {
    ...devices["Desktop Chrome"],
    ...(channel ? { channel } : {}),
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    url: `${baseURL}/api/health`,
    // Never reuse a running server: it could be a stale build, and E2E would test the wrong code.
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
