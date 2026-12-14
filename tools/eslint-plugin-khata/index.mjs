/**
 * Local ESLint plugin: Khata Grid guardrails.
 *
 * These rules encode APPROVED decisions (D-006 amended, D-007 principle, D-001 module boundaries)
 * and the owner's required security controls. They are guardrails against common mistakes, not
 * proofs of correctness: see the header of each rule for exactly what it does and does not catch.
 * Behaviour is verified by tests/lint/*.test.ts, which run the PROJECT'S REAL ESLint configuration
 * so the wiring (which rule applies to which files) is tested too.
 */
import noFloatMoney from "./rules/no-float-money.mjs";
import noRelativeBoundaryEscape from "./rules/no-relative-boundary-escape.mjs";
import noTenantIdInMutationSchema from "./rules/no-tenant-id-in-mutation-schema.mjs";
import {
  noServerImportInClient,
  requireServerOnly,
  requireServerOnlyForServerApis,
} from "./rules/server-only-boundary.mjs";

const plugin = {
  meta: { name: "eslint-plugin-khata", version: "0.1.0" },
  rules: {
    "no-float-money": noFloatMoney,
    "no-tenant-id-in-mutation-schema": noTenantIdInMutationSchema,
    "no-relative-boundary-escape": noRelativeBoundaryEscape,
    "require-server-only": requireServerOnly,
    "require-server-only-for-server-apis": requireServerOnlyForServerApis,
    "no-server-import-in-client": noServerImportInClient,
  },
};

export default plugin;
