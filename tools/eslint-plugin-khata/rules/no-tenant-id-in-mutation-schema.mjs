/**
 * khata/no-tenant-id-in-mutation-schema  (decision D-006 as amended by the owner; scope per D-028)
 *
 * Owner-approved wording (verbatim from the execution queue):
 *   "A company identifier submitted by the browser may be used only as a selection/request hint,
 *    never as proof of access. ... Do not add a blanket lint rule that prevents a legitimate
 *    company-selection input; instead prohibit tenant IDs in ordinary business mutation schemas
 *    unless the specific schema is explicitly reviewed and the server re-verifies membership."
 *
 * This rule is NOT a blanket ban. It flags a tenant identifier (companyId, company_id, tenantId,
 * tenant_id) wherever the browser can supply one in `src/`:
 *   - as a key of a Zod object schema (z.object / strictObject / looseObject / extend / merge ...),
 *     including computed keys that cannot be checked statically;
 *   - read straight from request data: formData.get("companyId"), searchParams.get(...), headers,
 *     or destructured from `await request.json()`.
 * Each occurrence must carry an explicit review reference:
 *
 *   // tenant-input-reviewed: TIR-001 company switcher hint; membership re-verified server-side
 *
 * The id must exist in the review registry (docs/tenant-input-reviews.md), so every reviewed
 * input is an auditable, versioned record. The tag records that a human reviewed the input; it does
 * NOT make the value trustworthy -- the server must still authenticate, verify membership and
 * permission from trusted data on every request (D-006). Test files are not covered.
 */
import fs from "node:fs";
import path from "node:path";

const TENANT_KEYS = new Set(["companyid", "tenantid", "companyuuid"]);
const SCHEMA_CALLEES = new Set(["object", "strictObject", "looseObject", "extend", "safeExtend", "merge"]);
const GETTERS = new Set(["get", "getAll", "getItem", "header", "param", "query"]);
const REVIEW_TAG = /tenant-input-reviewed:\s*(TIR-\d{3,})\b\s*(.*)/;
const MIN_REASON = 10;

const normalise = (key) => key.replace(/[_-]/g, "").toLowerCase();
const isTenantKey = (name) => typeof name === "string" && TENANT_KEYS.has(normalise(name));

const registryCache = new Map();
/** Read the ids (TIR-nnn) listed in the registry; cached by file mtime. Returns null if unreadable. */
function loadRegistry(file) {
  try {
    const mtime = fs.statSync(file).mtimeMs;
    const hit = registryCache.get(file);
    if (hit && hit.mtime === mtime) return hit.ids;
    const text = fs.readFileSync(file, "utf8");
    const ids = new Set([...text.matchAll(/^\s*\|?\s*(TIR-\d{3,})\b/gm)].map((m) => m[1]));
    registryCache.set(file, { mtime, ids });
    return ids;
  } catch {
    return null;
  }
}

function keyName(property) {
  if (property.key.type === "Identifier" && !property.computed) return property.key.name;
  if (property.key.type === "Literal" && typeof property.key.value === "string") return property.key.value;
  return undefined; // computed non-literal key: cannot be checked statically
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow unreviewed tenant ids in browser-supplied input (D-006, D-028)." },
    schema: [
      {
        type: "object",
        properties: { registry: { type: "string" } },
        additionalProperties: false,
      },
    ],
    messages: {
      tenantId:
        "`{{key}}` is a tenant identifier supplied by the browser. It is only a selection hint, never proof of access (D-006). If this is a reviewed company-selection input, add `// tenant-input-reviewed: TIR-nnn <reason>` above it (register it in docs/tenant-input-reviews.md) and make the server re-verify membership.",
      computedKey:
        "A computed key in a Zod object schema cannot be checked for tenant identifiers. Use a literal key, or add a `tenant-input-reviewed: TIR-nnn <reason>` tag.",
      unknownReview:
        "`{{id}}` is not listed in the tenant-input review registry ({{registry}}). Register the review first.",
      reviewNeedsReason:
        "`tenant-input-reviewed: {{id}}` needs a real reason (at least 10 characters) explaining why this input may carry a tenant id.",
      registryMissing: "The tenant-input review registry could not be read: {{registry}}.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const registryRel = context.options[0]?.registry ?? "docs/tenant-input-reviews.md";
    const registryPath = path.resolve(context.cwd, registryRel);

    /** Find a review tag on the node or any enclosing statement. */
    function reviewTagFor(node) {
      for (let cur = node; cur && cur.type !== "Program"; cur = cur.parent) {
        for (const comment of sourceCode.getCommentsBefore(cur)) {
          const m = REVIEW_TAG.exec(comment.value);
          if (m) return { id: m[1], reason: (m[2] ?? "").trim() };
        }
      }
      return null;
    }

    function check(node, key, messageId) {
      const tag = reviewTagFor(node);
      if (!tag) {
        context.report({ node, messageId, data: { key } });
        return;
      }
      const ids = loadRegistry(registryPath);
      if (ids === null) {
        context.report({ node, messageId: "registryMissing", data: { registry: registryRel } });
      } else if (!ids.has(tag.id)) {
        context.report({ node, messageId: "unknownReview", data: { id: tag.id, registry: registryRel } });
      } else if (tag.reason.length < MIN_REASON) {
        context.report({ node, messageId: "reviewNeedsReason", data: { id: tag.id } });
      }
    }

    return {
      // z.object({ companyId: ... }) and friends
      Property(property) {
        const obj = property.parent;
        if (!obj || obj.type !== "ObjectExpression") return;
        const call = obj.parent;
        if (!call || call.type !== "CallExpression" || !call.arguments.includes(obj)) return;
        const callee = call.callee;
        const calleeName =
          callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier"
            ? callee.property.name
            : null;
        if (!calleeName || !SCHEMA_CALLEES.has(calleeName)) return;

        const key = keyName(property);
        if (key === undefined) {
          check(property, "<computed key>", "computedKey");
        } else if (isTenantKey(key)) {
          check(property, key, "tenantId");
        }
      },

      // formData.get("companyId"), searchParams.get("company_id"), headers.get(...)
      CallExpression(call) {
        const callee = call.callee;
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier" &&
          GETTERS.has(callee.property.name)
        ) {
          const first = call.arguments[0];
          if (first && first.type === "Literal" && isTenantKey(first.value))
            check(call, String(first.value), "tenantId");
        }
      },

      // const { companyId } = await request.json()
      VariableDeclarator(decl) {
        if (decl.id.type !== "ObjectPattern" || !decl.init) return;
        let init = decl.init;
        if (init.type === "AwaitExpression") init = init.argument;
        if (
          init.type !== "CallExpression" ||
          init.callee.type !== "MemberExpression" ||
          init.callee.computed ||
          init.callee.property.type !== "Identifier" ||
          !["json", "formData"].includes(init.callee.property.name)
        ) {
          return;
        }
        for (const prop of decl.id.properties) {
          if (prop.type === "Property") {
            const key = keyName(prop);
            if (key && isTenantKey(key)) check(prop, key, "tenantId");
          }
        }
      },
    };
  },
};

export default rule;
