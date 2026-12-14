import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import {
  createPartySchema,
  IDEMPOTENCY_KEY,
  markPartySchema,
  moneyMovementSchema,
  partyTargetSchema,
  tokenForInvalid,
} from "./schemas";

const ID = "3f2b8a52-0c5e-4c8a-9d3e-6a1f4b7c9e10";
const OTHER = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
const KEY = "form-instance-0001";

function failure(schema: ZodType, value: unknown) {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  if (result.success) throw new Error("unreachable");
  return tokenForInvalid(result.error);
}

describe("createPartySchema", () => {
  it("accepts a customer and trims the name; empty optional fields become null", () => {
    expect(
      createPartySchema.parse({ kind: "customer", name: "  Mehta & Sons ", code: "", description: "", groupId: ID }),
    ).toEqual({
      kind: "customer",
      name: "Mehta & Sons",
      code: null,
      description: null,
      groupId: ID,
    });
  });
  it("keeps a code and a description", () => {
    const parsed = createPartySchema.parse({
      kind: "supplier",
      name: "X",
      code: "SUP-01",
      description: "Cloth",
      groupId: ID,
    });
    expect(parsed.code).toBe("SUP-01");
    expect(parsed.description).toBe("Cloth");
  });
  it("refuses a bad kind, name, code, description or group with the right fixed message", () => {
    const ok = { kind: "customer", name: "Mehta", code: "", description: "", groupId: ID };
    expect(failure(createPartySchema, { ...ok, kind: "" })).toBe("kg_invalid_party_kind");
    expect(failure(createPartySchema, { ...ok, kind: "vendor" })).toBe("kg_invalid_party_kind");
    expect(failure(createPartySchema, { ...ok, name: "   " })).toBe("kg_invalid_name");
    expect(failure(createPartySchema, { ...ok, name: "x".repeat(101) })).toBe("kg_invalid_name");
    expect(failure(createPartySchema, { ...ok, name: "bad\u0007name" })).toBe("kg_invalid_name");
    expect(failure(createPartySchema, { ...ok, code: "-bad" })).toBe("kg_invalid_code");
    expect(failure(createPartySchema, { ...ok, description: "x".repeat(201) })).toBe("kg_invalid_description");
    expect(failure(createPartySchema, { ...ok, groupId: "not-a-uuid" })).toBe("kg_not_found");
  });
});

describe("markPartySchema / partyTargetSchema", () => {
  it("accepts a kind, or none (null / empty = remove the marker)", () => {
    expect(markPartySchema.parse({ ledgerId: ID, kind: "supplier" })).toEqual({ ledgerId: ID, kind: "supplier" });
    expect(markPartySchema.parse({ ledgerId: ID, kind: "" })).toEqual({ ledgerId: ID, kind: null });
    expect(markPartySchema.parse({ ledgerId: ID, kind: null })).toEqual({ ledgerId: ID, kind: null });
  });
  it("refuses an unknown kind and a malformed id", () => {
    expect(failure(markPartySchema, { ledgerId: ID, kind: "both" })).toBe("kg_invalid_party_kind");
    expect(failure(markPartySchema, { ledgerId: "x", kind: "customer" })).toBe("kg_not_found");
    expect(failure(partyTargetSchema, { ledgerId: "" })).toBe("kg_not_found");
  });
});

describe("moneyMovementSchema", () => {
  const ok = {
    partyLedgerId: ID,
    cashOrBankLedgerId: OTHER,
    amount: "5000",
    date: "2026-11-30",
    narration: "",
    idempotencyKey: KEY,
  };

  it("canonicalises the amount to two decimals and keeps it a string", () => {
    expect(moneyMovementSchema.parse(ok).amount).toBe("5000.00");
    expect(moneyMovementSchema.parse({ ...ok, amount: "1500.5" }).amount).toBe("1500.50");
    expect(moneyMovementSchema.parse({ ...ok, amount: " 0.01 " }).amount).toBe("0.01");
    expect(moneyMovementSchema.parse({ ...ok, amount: "9999999999999999.99" }).amount).toBe("9999999999999999.99");
  });

  it("turns an empty narration into null and keeps a typed one", () => {
    expect(moneyMovementSchema.parse(ok).narration).toBeNull();
    expect(moneyMovementSchema.parse({ ...ok, narration: " Received from X " }).narration).toBe("Received from X");
  });

  it("refuses every amount that is not a positive money string with at most two decimals", () => {
    for (const amount of [
      "12.345",
      "abc",
      "0",
      "0.00",
      "-5",
      "1,500",
      "1e3",
      "",
      " ",
      ".5",
      "5.",
      "+5",
      "0x10",
      "10000000000000000",
    ]) {
      expect(failure(moneyMovementSchema, { ...ok, amount }), `amount ${JSON.stringify(amount)}`).toBe(
        "kg_invalid_amount",
      );
    }
  });

  it("never accepts a JavaScript number as an amount", () => {
    // eslint-disable-next-line khata/no-float-money -- the test input: a JSON number must be refused
    expect(failure(moneyMovementSchema, { ...ok, amount: 5000 })).toBe("kg_invalid_amount");
    expect(failure(moneyMovementSchema, { ...ok, amount: null })).toBe("kg_invalid_amount");
    expect(failure(moneyMovementSchema, { ...ok, amount: undefined })).toBe("kg_invalid_amount");
  });

  it("refuses a date that is not a real calendar date", () => {
    for (const date of ["", "2026-02-30", "30-11-2026", "2026-11-30T10:00", "1899-01-01", "2101-01-01"]) {
      expect(failure(moneyMovementSchema, { ...ok, date })).toBe("kg_invalid_date");
    }
  });

  it("refuses a narration that is too long or has control characters", () => {
    expect(failure(moneyMovementSchema, { ...ok, narration: "x".repeat(501) })).toBe("kg_invalid_narration");
    expect(failure(moneyMovementSchema, { ...ok, narration: "a\nb" })).toBe("kg_invalid_narration");
  });

  it("refuses a malformed id, the same ledger on both sides, and a bad idempotency key", () => {
    expect(failure(moneyMovementSchema, { ...ok, partyLedgerId: "nope" })).toBe("kg_not_found");
    expect(failure(moneyMovementSchema, { ...ok, cashOrBankLedgerId: "" })).toBe("kg_not_found");
    expect(failure(moneyMovementSchema, { ...ok, cashOrBankLedgerId: ID.toUpperCase() })).toBe("kg_invalid_argument");
    for (const idempotencyKey of ["", "short", "has space in it", "x".repeat(65), "semi;colon-1234"]) {
      expect(failure(moneyMovementSchema, { ...ok, idempotencyKey })).toBe("kg_invalid_argument");
    }
  });

  it("carries no company, user or role id", () => {
    expect(Object.keys(moneyMovementSchema.parse(ok)).sort()).toEqual([
      "amount",
      "cashOrBankLedgerId",
      "date",
      "idempotencyKey",
      "narration",
      "partyLedgerId",
    ]);
  });

  it("the key pattern matches the database constraint (8-64 of A-Z a-z 0-9 _ -)", () => {
    expect(IDEMPOTENCY_KEY.test("0123456789abcdef-ABCDEF_0123456789")).toBe(true);
    expect(IDEMPOTENCY_KEY.test("a".repeat(7))).toBe(false);
  });
});
