import { describe, expect, it } from "vitest";
import {
  createGroupSchema,
  createLedgerSchema,
  setActiveSchema,
  tokenForInvalid,
  updateGroupSchema,
  updateLedgerSchema,
} from "./schemas";

const ID = "3f2b8a52-0c5e-4c8a-9d3e-6a1f4b7c9e10";
const OTHER = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

function failure(schema: { safeParse: (v: unknown) => { success: boolean; error?: unknown } }, value: unknown) {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  return tokenForInvalid((result as { error: Parameters<typeof tokenForInvalid>[0] }).error);
}

describe("createGroupSchema", () => {
  it("accepts a top-level group with a class and trims the name", () => {
    expect(createGroupSchema.parse({ name: "  Fixed Things ", parentId: "", nature: "asset" })).toEqual({
      name: "Fixed Things",
      parentId: null,
      nature: "asset",
    });
  });

  it("accepts a sub-group without a class (the parent decides)", () => {
    expect(createGroupSchema.parse({ name: "Machines", parentId: ID, nature: null })).toEqual({
      name: "Machines",
      parentId: ID,
      nature: null,
    });
  });

  it("needs a class for a top-level group", () => {
    expect(failure(createGroupSchema, { name: "X", parentId: null, nature: "" })).toBe("kg_invalid_nature");
  });

  it.each([
    ["an empty name", { name: "   ", parentId: null, nature: "asset" }, "kg_invalid_name"],
    ["a 101-character name", { name: "a".repeat(101), parentId: null, nature: "asset" }, "kg_invalid_name"],
    ["a control character", { name: "bad\tname", parentId: null, nature: "asset" }, "kg_invalid_name"],
    ["a NUL character", { name: "bad\u0000name", parentId: null, nature: "asset" }, "kg_invalid_name"],
    ["a missing name (null from FormData)", { name: null, parentId: null, nature: "asset" }, "kg_invalid_name"],
    ["an unknown class", { name: "X", parentId: null, nature: "equity" }, "kg_invalid_nature"],
    ["a malformed parent id", { name: "X", parentId: "not-a-uuid", nature: "asset" }, "kg_not_found"],
  ])("refuses %s with the matching message token", (_label, value, token) => {
    expect(failure(createGroupSchema, value)).toBe(token);
  });

  it("accepts a 100-character name", () => {
    expect(createGroupSchema.safeParse({ name: "a".repeat(100), parentId: null, nature: "income" }).success).toBe(true);
  });
});

describe("updateGroupSchema", () => {
  it("accepts a rename that moves to the top level", () => {
    expect(updateGroupSchema.parse({ id: ID, name: "New", parentId: "" })).toEqual({
      id: ID,
      name: "New",
      parentId: null,
    });
  });
  it("accepts a move under another group and refuses a malformed target", () => {
    expect(updateGroupSchema.parse({ id: ID, name: "New", parentId: OTHER }).parentId).toBe(OTHER);
    expect(failure(updateGroupSchema, { id: "x", name: "New", parentId: null })).toBe("kg_not_found");
  });
});

describe("ledger schemas", () => {
  it("makes code and description optional: blank and missing become null, text is trimmed", () => {
    expect(createLedgerSchema.parse({ groupId: ID, name: " Cash ", code: "", description: null })).toEqual({
      groupId: ID,
      name: "Cash",
      code: null,
      description: null,
    });
    expect(
      createLedgerSchema.parse({ groupId: ID, name: "Cash", code: " BANK-01 ", description: " Main till " }),
    ).toEqual({
      groupId: ID,
      name: "Cash",
      code: "BANK-01",
      description: "Main till",
    });
    expect(updateLedgerSchema.parse({ id: OTHER, groupId: ID, name: "Cash" }).code).toBeNull();
  });

  it.each([
    ["starts with a dash", "-1"],
    ["has a space inside", "A B"],
    ["is 21 characters long", "A".repeat(21)],
    ["has a disallowed character", "A#1"],
  ])("refuses a code that %s", (_label, code) => {
    expect(failure(createLedgerSchema, { groupId: ID, name: "Cash", code })).toBe("kg_invalid_code");
  });

  it.each(["1", "A", "1001", "BANK-01", "a.b/c-d", "A".repeat(20)])("accepts the code %s", (code) => {
    expect(createLedgerSchema.safeParse({ groupId: ID, name: "Cash", code }).success).toBe(true);
  });

  it("limits the description to 200 characters without control characters", () => {
    expect(createLedgerSchema.safeParse({ groupId: ID, name: "Cash", description: "d".repeat(200) }).success).toBe(
      true,
    );
    expect(failure(createLedgerSchema, { groupId: ID, name: "Cash", description: "d".repeat(201) })).toBe(
      "kg_invalid_description",
    );
    expect(failure(createLedgerSchema, { groupId: ID, name: "Cash", description: "line\nbreak" })).toBe(
      "kg_invalid_description",
    );
  });

  it("refuses a malformed group or ledger id as 'not found'", () => {
    expect(failure(createLedgerSchema, { groupId: "", name: "Cash" })).toBe("kg_not_found");
    expect(failure(updateLedgerSchema, { id: "nope", groupId: ID, name: "Cash" })).toBe("kg_not_found");
  });
});

describe("setActiveSchema", () => {
  it("takes a real boolean only", () => {
    expect(setActiveSchema.parse({ id: ID, active: false })).toEqual({ id: ID, active: false });
    expect(failure(setActiveSchema, { id: ID, active: "false" })).toBe("kg_invalid_status");
    expect(failure(setActiveSchema, { id: "x", active: true })).toBe("kg_not_found");
  });
});

describe("tokenForInvalid", () => {
  it("falls back to the generic message for a field it does not know", () => {
    const result = createGroupSchema.safeParse(null);
    expect(result.success).toBe(false);
    if (!result.success) expect(tokenForInvalid(result.error)).toBe("kg_invalid_argument");
  });
});
