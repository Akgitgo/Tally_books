import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EnvValidationError, parseServerEnv } from "./schema";

const BASE = {
  DATABASE_URL: "postgresql://app_runtime:pw-not-real@127.0.0.1:54322/postgres",
  AUTH_API_URL: "http://127.0.0.1:54321",
  NODE_ENV: "production",
};
const parse = (extra: Record<string, string>) => parseServerEnv({ ...BASE, ...extra });
const problems = (extra: Record<string, string>): string[] => {
  try {
    parse(extra);
    return [];
  } catch (error) {
    return (error as EnvValidationError).issues.map((i) => `${i.name}:${i.problem}`);
  }
};

describe("MFA_ENCRYPTION_KEY (D-075)", () => {
  it("is optional: unset means application-held two-step verification is off", () => {
    expect(parse({}).MFA_ENCRYPTION_KEY).toBeUndefined();
  });
  it("accepts exactly 32 bytes, as base64 or base64url", () => {
    const key = randomBytes(32);
    expect(parse({ MFA_ENCRYPTION_KEY: key.toString("base64url") }).MFA_ENCRYPTION_KEY).toBe(key.toString("base64url"));
    expect(parse({ MFA_ENCRYPTION_KEY: key.toString("base64") }).MFA_ENCRYPTION_KEY).toBe(key.toString("base64"));
  });
  it.each([16, 31, 33, 64])("rejects %i bytes, naming the variable and never the value", (bytes) => {
    const value = randomBytes(bytes).toString("base64url");
    expect(problems({ MFA_ENCRYPTION_KEY: value })).toEqual(["MFA_ENCRYPTION_KEY:invalid"]);
    try {
      parse({ MFA_ENCRYPTION_KEY: value });
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain(value);
      expect((error as Error).message).not.toContain(value);
    }
  });
});
