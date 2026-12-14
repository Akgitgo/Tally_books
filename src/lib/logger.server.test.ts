import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "./env.server";

const VALID = {
  DATABASE_URL: "postgresql://app_runtime:pw-not-real@127.0.0.1:54322/postgres",
  AUTH_API_URL: "http://127.0.0.1:54321",
};

beforeEach(() => {
  vi.resetModules();
  resetServerEnvForTests();
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

describe("logger.server is lazy (a build must not need runtime secrets)", () => {
  it("importing the module does NOT validate or read the environment", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AUTH_API_URL", "");
    await expect(import("./logger.server")).resolves.toHaveProperty("logger");
  });

  it("creating a child logger at import time does not read the environment either", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AUTH_API_URL", "");
    const { logger } = await import("./logger.server");
    expect(() => logger.child({ module: "x" })).not.toThrow();
  });

  it("the first log call validates the environment and fails loudly if it is invalid", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AUTH_API_URL", "");
    const { logger } = await import("./logger.server");
    expect(() => logger.info("x")).toThrow(/Invalid environment configuration/);
  });

  it("with a valid environment it writes one redacted JSON line (info to stdout, error to stderr)", async () => {
    vi.stubEnv("DATABASE_URL", VALID.DATABASE_URL);
    vi.stubEnv("AUTH_API_URL", VALID.AUTH_API_URL);
    vi.stubEnv("LOG_LEVEL", "debug");
    const out = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { logger } = await import("./logger.server");
    logger.info("hello", { requestId: "r1", password: "hunter2" });
    logger.error("bad", { token: "abc" });
    expect(out).toHaveBeenCalledOnce();
    expect(err).toHaveBeenCalledOnce();
    const line = JSON.parse(String(out.mock.calls[0]![0])) as Record<string, unknown>;
    expect(line).toMatchObject({ level: "info", msg: "hello", requestId: "r1", password: "[REDACTED]" });
    expect(String(err.mock.calls[0]![0])).not.toContain("abc");
  });

  it("child loggers keep their bound fields and respect the configured level", async () => {
    vi.stubEnv("DATABASE_URL", VALID.DATABASE_URL);
    vi.stubEnv("AUTH_API_URL", VALID.AUTH_API_URL);
    vi.stubEnv("LOG_LEVEL", "warn");
    const out = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { logger } = await import("./logger.server");
    const child = logger.child({ a: 1 }).child({ b: 2 });
    child.info("dropped"); // below the level
    child.warn("kept");
    expect(out).not.toHaveBeenCalled();
    expect(JSON.parse(String(err.mock.calls[0]![0]))).toMatchObject({ a: 1, b: 2, msg: "kept", level: "warn" });
  });
});
