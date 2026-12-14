import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnvValidationError } from "./env/schema";
import { getServerEnv, resetServerEnvForTests } from "./env.server";

beforeEach(() => {
  // Vitest sets NODE_ENV=test; the rest of the required configuration is stubbed (never real credentials).
  vi.stubEnv("DATABASE_URL", "postgresql://app_runtime:pw-not-real@127.0.0.1:54322/postgres");
  vi.stubEnv("AUTH_API_URL", "http://127.0.0.1:54321");
  resetServerEnvForTests();
});

afterEach(() => {
  resetServerEnvForTests();
  vi.unstubAllEnvs();
});

describe("getServerEnv (reads the real process.env, memoised)", () => {
  it("returns the validated environment (vitest sets NODE_ENV=test)", () => {
    expect(getServerEnv().NODE_ENV).toBe("test");
  });

  it("memoises: the same frozen object every call", () => {
    expect(getServerEnv()).toBe(getServerEnv());
  });

  it("fails fast on an invalid environment, naming the variable and not the value", () => {
    vi.stubEnv("LOG_LEVEL", "SENTINEL-not-a-level-123");
    resetServerEnvForTests();
    expect(() => getServerEnv()).toThrow(EnvValidationError);
    try {
      getServerEnv();
    } catch (error) {
      expect((error as Error).message).toContain("LOG_LEVEL");
      expect((error as Error).message).not.toContain("SENTINEL-not-a-level-123");
    }
  });

  it("does not memoise a failure: fixing the environment recovers", () => {
    vi.stubEnv("LOG_LEVEL", "bogus");
    resetServerEnvForTests();
    expect(() => getServerEnv()).toThrow();
    vi.stubEnv("LOG_LEVEL", "warn");
    expect(getServerEnv().LOG_LEVEL).toBe("warn");
  });
});
