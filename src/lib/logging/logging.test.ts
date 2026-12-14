import { describe, expect, it } from "vitest";
import { Money } from "../money";
import { REDACTED, createLogger, isSensitiveKey, redact, scrubString, type LogLevel } from "./index";

const JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";

function capture(level: "debug" | "info" | "warn" | "error" | "silent" = "debug") {
  const lines: { level: LogLevel; line: string }[] = [];
  const logger = createLogger({
    level,
    sink: (l, line) => lines.push({ level: l, line }),
    now: () => new Date("2026-11-27T10:00:00.000Z"),
  });
  return { lines, logger };
}

describe("isSensitiveKey", () => {
  it.each([
    "password",
    "Password",
    "newPassword",
    "user_password",
    "token",
    "accessToken",
    "access_token",
    "refresh-token",
    "authorization",
    "Authorization",
    "cookie",
    "set-cookie",
    "apiKey",
    "api_key",
    "x-api-key",
    "secret",
    "clientSecret",
    "sessionId",
    "jwt",
    "privateKey",
    "serviceRoleKey",
    "otp",
    "cardNumber",
    "pan",
    "aadhaar",
    "accountNumber",
    "email",
    "userEmail",
    "phone",
    "amount",
    "debitAmount",
    "totalCredit",
    "closingBalance",
    "unitPrice",
  ])("%s is sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(["id", "requestId", "path", "method", "status", "durationMs", "voucherId", "code", "name", "level"])(
    "%s is not sensitive",
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe("scrubString", () => {
  it("masks JWTs", () => {
    expect(scrubString(`got ${JWT} here`)).toBe(`got ${REDACTED} here`);
  });

  it("masks Bearer tokens", () => {
    expect(scrubString("Authorization: Bearer abcDEF123456.xyz")).toBe(`Authorization: Bearer ${REDACTED}`);
  });

  it("masks credentials inside URLs but keeps the user and host", () => {
    expect(scrubString("postgres://app_runtime:hunter2pass@db.example.com:5432/khata")).toBe(
      `postgres://app_runtime:${REDACTED}@db.example.com:5432/khata`,
    );
  });

  it("masks secret query parameters", () => {
    const out = scrubString("GET /cb?code=abc123&state=ok&access_token=zzz999&x=1");
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("zzz999");
    expect(out).toContain("state=ok");
    expect(out).toContain("x=1");
  });

  it("masks PAN-shaped and Aadhaar-shaped values", () => {
    expect(scrubString("pan ABCDE1234F filed")).toBe(`pan ${REDACTED} filed`);
    expect(scrubString("id 2345 6789 0123 end")).toBe(`id ${REDACTED} end`);
    expect(scrubString("id 234567890123 end")).toBe(`id ${REDACTED} end`);
  });

  it("leaves ordinary text alone", () => {
    expect(scrubString("voucher 42 posted in 12ms")).toBe("voucher 42 posted in 12ms");
  });

  it("truncates very long strings", () => {
    const out = scrubString("x".repeat(2000));
    expect(out.length).toBeLessThan(600);
    expect(out).toContain("[truncated 1500 chars]");
  });
});

describe("redact", () => {
  it("replaces sensitive keys at any depth and keeps the rest", () => {
    const out = redact({
      requestId: "r1",
      user: { id: "u1", password: "pw", profile: { email: "a@b.c", city: "Pune" } },
      headers: [{ authorization: "Bearer x", accept: "json" }],
    });
    expect(out).toEqual({
      requestId: "r1",
      user: { id: "u1", password: REDACTED, profile: { email: REDACTED, city: "Pune" } },
      headers: [{ authorization: REDACTED, accept: "json" }],
    });
  });

  it("always redacts Money, whatever the key, and raw bigint", () => {
    expect(redact({ value: Money.parse("1234.50"), x: 5n })).toEqual({ value: `${REDACTED}:money`, x: REDACTED });
    expect(JSON.stringify(redact({ list: [Money.parse("99.99")] }))).not.toContain("99.99");
  });

  it("scrubs secret-shaped strings under innocent keys", () => {
    const out = redact({ note: `token was ${JWT}` }) as { note: string };
    expect(out.note).not.toContain("eyJ");
  });

  it("serialises errors without losing the message, and scrubs them", () => {
    const err = new Error(`failed with Bearer abcdefghijklmnop`, { cause: new Error("inner") });
    const out = redact({ err }) as { err: { name: string; message: string; cause: { message: string } } };
    expect(out.err.name).toBe("Error");
    expect(out.err.message).toBe(`failed with Bearer ${REDACTED}`);
    expect(out.err.cause.message).toBe("inner");
  });

  it("breaks cycles, bounds depth and does not mutate its input", () => {
    const a: Record<string, unknown> = { name: "a", password: "pw" };
    a.self = a;
    const snapshot = JSON.stringify({ name: a.name, password: a.password });
    const out = redact(a) as Record<string, unknown>;
    expect(out.self).toBe("[Circular]");
    expect(out.password).toBe(REDACTED);
    expect(a.password).toBe("pw");
    expect(JSON.stringify({ name: a.name, password: a.password })).toBe(snapshot);

    let deep: Record<string, unknown> = { v: 1 };
    for (let i = 0; i < 20; i++) deep = { n: deep };
    expect(JSON.stringify(redact(deep))).toContain("[Truncated]");
  });

  it("a shared (non-cyclic) object referenced twice is not mistaken for a cycle", () => {
    const shared = { ok: 1 };
    expect(redact({ a: shared, b: shared })).toEqual({ a: { ok: 1 }, b: { ok: 1 } });
  });

  it("caps array and object size", () => {
    const out = redact(Array.from({ length: 150 }, (_, i) => i)) as unknown[];
    expect(out).toHaveLength(101);
    expect(out[100]).toBe("[50 more items]");
  });

  it("handles functions, symbols, dates, maps, null and undefined without throwing", () => {
    expect(
      redact({
        f: () => 1,
        s: Symbol("x"),
        d: new Date("2026-01-02T03:04:05Z"),
        m: new Map([[1, 2]]),
        n: null,
        u: undefined,
      }),
    ).toEqual({
      f: "[Function]",
      s: "[Symbol]",
      d: "2026-01-02T03:04:05.000Z",
      m: "[Map size=1]",
      n: null,
      u: undefined,
    });
    expect(redact(new Date("nope"))).toBe("[Invalid Date]");
  });

  it("does not run getters that throw on exotic objects it cannot read? (own enumerable keys only)", () => {
    const o = Object.create({ inherited: "x" }) as Record<string, unknown>;
    o.own = 1;
    expect(redact(o)).toEqual({ own: 1 });
  });
});

describe("createLogger", () => {
  it("emits one JSON object per line with time, level, msg and redacted fields", () => {
    const { lines, logger } = capture();
    logger.info("voucher posted", { voucherId: "v1", amount: "100.00", password: "pw" });
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!.line) as Record<string, unknown>;
    expect(parsed).toEqual({
      voucherId: "v1",
      amount: REDACTED,
      password: REDACTED,
      time: "2026-11-27T10:00:00.000Z",
      level: "info",
      msg: "voucher posted",
    });
    expect(lines[0]!.line).not.toContain("\n");
  });

  it("reserved keys cannot be spoofed by caller fields", () => {
    const { lines, logger } = capture();
    logger.warn("real", { level: "debug", msg: "fake", time: "1999" });
    const parsed = JSON.parse(lines[0]!.line) as Record<string, unknown>;
    expect(parsed.level).toBe("warn");
    expect(parsed.msg).toBe("real");
    expect(parsed.time).toBe("2026-11-27T10:00:00.000Z");
  });

  it("scrubs the message itself", () => {
    const { lines, logger } = capture();
    logger.error(`call failed: Bearer abcdefghijklmnop`);
    expect(lines[0]!.line).not.toContain("abcdefghijklmnop");
  });

  it.each([
    ["debug", ["debug", "info", "warn", "error"]],
    ["info", ["info", "warn", "error"]],
    ["warn", ["warn", "error"]],
    ["error", ["error"]],
    ["silent", []],
  ] as const)("level %s emits %j", (setting, expected) => {
    const { lines, logger } = capture(setting);
    logger.debug("m");
    logger.info("m");
    logger.warn("m");
    logger.error("m");
    expect(lines.map((l) => l.level)).toEqual(expected);
  });

  it("child loggers add redacted base fields, and do not leak into the parent", () => {
    const { lines, logger } = capture();
    const child = logger.child({ requestId: "r1", token: "t" });
    child.info("a");
    logger.info("b");
    const [a, b] = lines.map((l) => JSON.parse(l.line) as Record<string, unknown>);
    expect(a).toMatchObject({ requestId: "r1", token: REDACTED });
    expect(b).not.toHaveProperty("requestId");
  });

  it("never throws on circular or hostile fields", () => {
    const { lines, logger } = capture();
    const c: Record<string, unknown> = {};
    c.c = c;
    expect(() => logger.info("x", { c, big: 5n, fn: () => 0 })).not.toThrow();
    expect(lines).toHaveLength(1);
  });
});
