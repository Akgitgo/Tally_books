import { z } from "zod";
import type { KgToken } from "@/lib/kg-errors";
import { NATURES } from "./tree";

/**
 * Input validation for the chart of accounts. It mirrors the database CHECKs and function guards (which stay the
 * authority) so a person gets the right message before a round trip. A form sends "" for an empty field and
 * `FormData.get` can return `null`: both mean "not given".
 */
const emptyToNull = (value: unknown): unknown => (value === "" || value === undefined ? null : value);
const NO_CONTROL = /^[^\p{Cc}]*$/u;

const id = z.string().uuid();
const name = z.string().trim().min(1).max(100).regex(NO_CONTROL);
/** Optional text: trimmed, "" and missing become null. */
const optionalText = (max: number, pattern: RegExp) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : emptyToNull(v)),
    z.string().max(max).regex(pattern).nullable(),
  );

export const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,19}$/;
const code = optionalText(20, CODE_PATTERN);
const description = optionalText(200, NO_CONTROL);
const nature = z.preprocess(emptyToNull, z.enum(NATURES).nullable());
/** A group choice that may be "none" (top level). */
const optionalId = z.preprocess(emptyToNull, id.nullable());

export const createGroupSchema = z.object({ name, parentId: optionalId, nature }).superRefine((value, ctx) => {
  // A sub-group takes its parent's class in the database; a top-level group must choose one.
  if (value.parentId === null && value.nature === null) {
    ctx.addIssue({ code: "custom", path: ["nature"], message: "class required" });
  }
});
export const updateGroupSchema = z.object({ id, name, parentId: optionalId });
export const setActiveSchema = z.object({ id, active: z.boolean() });
export const createLedgerSchema = z.object({ groupId: id, name, code, description });
export const updateLedgerSchema = z.object({ id, groupId: id, name, code, description });

const FIELD_TOKENS: Readonly<Record<string, KgToken>> = {
  name: "kg_invalid_name",
  nature: "kg_invalid_nature",
  code: "kg_invalid_code",
  description: "kg_invalid_description",
  active: "kg_invalid_status",
  // A malformed id names something that cannot exist.
  id: "kg_not_found",
  groupId: "kg_not_found",
  parentId: "kg_not_found",
};

/** Which fixed message to show for a failed validation: decided by the first offending field. */
export function tokenForInvalid(error: z.ZodError): KgToken {
  const field = error.issues[0]?.path[0];
  return (typeof field === "string" ? FIELD_TOKENS[field] : undefined) ?? "kg_invalid_argument";
}
