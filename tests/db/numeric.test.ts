/**
 * Numeric round-trip and PostgreSQL numeric facts (AC-C6, D-027, docs/money.md). Real PostgreSQL through the
 * REAL Prisma client (driver adapter, app_runtime). Everything uses transaction-scoped TEMP tables: no
 * accounting table exists yet and nothing persists.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, PrismaClient } from "../../src/generated/prisma/client";
import { moneyFromDecimal, moneyToDecimal } from "../../src/lib/db/money-adapter";
import { Money } from "../../src/lib/money";
import { localConnection } from "../../scripts/db/lib.mjs";
import { inRolledBackTx, tryStatement } from "./support/db";

let prisma: PrismaClient;
beforeAll(() => {
  const c = localConnection("app_runtime");
  const adapter = new PrismaPg({
    connectionString: `postgresql://${c.user}:${encodeURIComponent(c.password)}@${c.host}:${c.port}/${c.database}`,
  });
  prisma = new PrismaClient({ adapter });
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("PostgreSQL facts that justify the app.money_amount domain (documented behaviour, now demonstrated)", () => {
  it("a bare NUMERIC(18,2) column SILENTLY ROUNDS excess decimals and accepts NaN", async () => {
    await inRolledBackTx("runtime", {}, async (c: pg.Client) => {
      await c.query("CREATE TEMP TABLE t_bare (a numeric(18,2))");
      await c.query("INSERT INTO t_bare VALUES (1.005), (2.994), ('NaN')");
      const { rows } = await c.query("SELECT a::text AS a FROM t_bare ORDER BY a");
      expect(rows.map((r) => r.a)).toEqual(["1.01", "2.99", "NaN"]); // 1.005 -> 1.01 without any error
    });
  });

  it("SUM() is unbounded: a total can exceed the column's own 18-digit limit without an error", async () => {
    await inRolledBackTx("runtime", {}, async (c: pg.Client) => {
      await c.query("CREATE TEMP TABLE t_sum (a numeric(18,2))");
      await c.query("INSERT INTO t_sum SELECT 9999999999999999.99 FROM generate_series(1, 10)");
      const { rows } = await c.query("SELECT sum(a)::text AS s FROM t_sum");
      expect(rows[0].s).toBe("99999999999999999.90"); // 19 digits: the Money module range-checks totals, SQL does not
    });
  });
});

describe("app.money_amount rejects what a bare numeric(18,2) would silently accept", () => {
  const reject: [string, string][] = [
    ["excess decimals (would round)", "1.005"],
    ["three decimals even if trailing zero", "1.500"],
    ["NaN", "'NaN'"],
    ["Infinity", "'Infinity'"],
    ["-Infinity", "'-Infinity'"],
    ["above the range", "10000000000000000.00"],
    ["below the range", "-10000000000000000.00"],
  ];
  it.each(reject)("rejects %s", async (_name, literal) => {
    await inRolledBackTx("runtime", {}, async (c) => {
      await c.query("CREATE TEMP TABLE t_dom (a app.money_amount NOT NULL)");
      expect(await tryStatement(c, `INSERT INTO t_dom VALUES (${literal})`)).toBe("23514");
    });
  });

  const accept = [
    "0",
    "0.1",
    "0.01",
    "1.50",
    "100",
    "123456789012345.67",
    "9999999999999999.99",
    "-9999999999999999.99",
  ];
  it.each(accept)("accepts %s", async (literal) => {
    await inRolledBackTx("runtime", {}, async (c) => {
      await c.query("CREATE TEMP TABLE t_dom (a app.money_amount NOT NULL)");
      expect(await tryStatement(c, `INSERT INTO t_dom VALUES (${literal})`)).toBe("OK");
    });
  });

  it("NULL is rejected by NOT NULL on the column, not by the domain (domains pass NULL by design)", async () => {
    await inRolledBackTx("runtime", {}, async (c) => {
      await c.query("CREATE TEMP TABLE t_dom (a app.money_amount NOT NULL)");
      expect(await tryStatement(c, "INSERT INTO t_dom VALUES (NULL)")).toBe("23502");
    });
  });
});

const VALUES = [
  "0.00",
  "0.01",
  "0.10",
  "1.50",
  "99.99",
  "123456789012345.67",
  "9999999999999999.99",
  "-9999999999999999.99",
  "9007199254740993.01", // > 2^53
  "1234567890123456.78",
];

describe("every digit survives a Money -> Prisma -> PostgreSQL -> Prisma -> Money round trip (AC-C6)", () => {
  it.each(["app.money_amount", "numeric(18,2)"])("through a %s column", async (type) => {
    await prisma.$transaction(async (tx) => {
      if (type === "app.money_amount") {
        await tx.$executeRaw`CREATE TEMP TABLE t_rt (n int, a app.money_amount NOT NULL) ON COMMIT DROP`;
      } else {
        await tx.$executeRaw`CREATE TEMP TABLE t_rt (n int, a numeric(18,2) NOT NULL) ON COMMIT DROP`;
      }
      for (const [i, text] of VALUES.entries()) {
        await tx.$executeRaw`INSERT INTO t_rt (n, a) VALUES (${i}, ${moneyToDecimal(Money.parse(text))})`;
      }
      const rows = await tx.$queryRaw<{ n: number; a: Prisma.Decimal }[]>`SELECT n, a FROM t_rt ORDER BY n`;
      expect(rows.map((r) => moneyFromDecimal(r.a).toString())).toEqual(VALUES);
    });
  });

  it("sums computed IN SQL are exact and come back as the same digits (0.1 + 0.2 = 0.3, no float error)", async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`CREATE TEMP TABLE t_sum2 (a app.money_amount NOT NULL) ON COMMIT DROP`;
      await tx.$executeRaw`INSERT INTO t_sum2 VALUES (${moneyToDecimal(Money.parse("0.10"))}), (${moneyToDecimal(Money.parse("0.20"))})`;
      const [row] = await tx.$queryRaw<{ s: Prisma.Decimal }[]>`SELECT sum(a) AS s FROM t_sum2`;
      expect(moneyFromDecimal(row!.s).toString()).toBe("0.30");
      expect(0.1 + 0.2).not.toBe(0.3); // what a float would have given
    });
  });

  it("a value the domain rejects fails inside Prisma too (no silent rounding through the driver adapter)", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`CREATE TEMP TABLE t_bad (a app.money_amount NOT NULL) ON COMMIT DROP`;
        await tx.$executeRaw`INSERT INTO t_bad VALUES (${new Prisma.Decimal("1.005")})`;
      }),
    ).rejects.toThrow(/money_amount_exact_2dp_in_range/);
  });

  it("a total beyond the Money range read back from SQL is REJECTED by the adapter, never clamped", async () => {
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ s: Prisma.Decimal }[]>`SELECT (9999999999999999.99::numeric + 1) AS s`;
      expect(() => moneyFromDecimal(row!.s)).toThrow();
    });
  });
});

describe("the Prisma client connects as the restricted role", () => {
  it("current_user is app_runtime and BYPASSRLS is false", async () => {
    const [row] = await prisma.$queryRaw<{ u: string; b: boolean }[]>`
      SELECT current_user AS u, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS b`;
    expect(row).toEqual({ u: "app_runtime", b: false });
  });
});
