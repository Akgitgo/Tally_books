/**
 * khata/no-relative-boundary-escape  (decision D-001 modular monolith; added by D-028)
 *
 * The alias-based `no-restricted-imports` blocks in eslint.config.mjs stop `@/modules/x/repo`
 * style imports. A RELATIVE path (`../vouchers/repo`, `../../app/page`) reaches the same file and
 * would bypass them, so this rule resolves relative specifiers to a layer and applies the same
 * boundaries:
 *
 *   src/lib         may import only src/lib
 *   src/components  may not import src/app, src/lib/db, or a module's repo/service internals
 *   src/modules/a   may not import src/app, src/components, or ANY file of another module
 *                   (use the other module's public index through the `@/modules/<name>` alias)
 *   src/app         may not reach into a module's internals (only its public index)
 *
 * Alias imports (`@/...`) are handled by the alias rules; bare packages are ignored.
 */
import path from "node:path";

const INTERNAL = /^(repo|repository|service)(\.|$)/;

function classify(absolute, srcRoot) {
  const rel = path.relative(srcRoot, absolute).split(path.sep);
  if (rel[0] === ".." || rel[0] === "") return { layer: "outside" };
  if (rel[0] === "lib") return { layer: "lib", inner: rel.slice(1) };
  if (rel[0] === "components") return { layer: "components", inner: rel.slice(1) };
  if (rel[0] === "app") return { layer: "app", inner: rel.slice(1) };
  if (rel[0] === "modules" && rel[1]) return { layer: "module", name: rel[1], inner: rel.slice(2) };
  return { layer: "other", inner: rel };
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: { description: "Disallow relative imports that cross the architectural layer boundaries (D-001)." },
    schema: [],
    messages: {
      escape: "Relative import `{{spec}}` crosses an architectural boundary ({{from}} -> {{to}}). {{hint}}",
    },
  },
  create(context) {
    const srcRoot = path.join(context.cwd, "src");
    const here = classify(context.filename, srcRoot);
    if (here.layer === "outside" || here.layer === "other") return {};
    const dir = path.dirname(context.filename);

    function check(node, specifier) {
      if (typeof specifier !== "string" || !specifier.startsWith(".")) return;
      const there = classify(path.resolve(dir, specifier), srcRoot);
      if (there.layer === "outside" || there.layer === "other") return;
      let hint = null;

      if (here.layer === "lib" && there.layer !== "lib") {
        hint = "src/lib is foundational and may import only src/lib.";
      } else if (here.layer === "components") {
        if (there.layer === "app") hint = "UI components must not import app routes.";
        else if (there.layer === "lib" && there.inner[0] === "db")
          hint = "UI components must not import database access.";
        else if (there.layer === "module" && there.inner[0] && INTERNAL.test(there.inner[0])) {
          hint = "UI components must not import repositories or services.";
        }
      } else if (here.layer === "module") {
        if (there.layer === "app" || there.layer === "components")
          hint = "Domain modules must not depend on UI or app routes.";
        else if (there.layer === "module" && there.name !== here.name) {
          hint = "Import another module only through its public index via the `@/modules/<name>` alias.";
        }
      } else if (here.layer === "app") {
        if (
          there.layer === "module" &&
          there.inner.length > 0 &&
          !(there.inner.length === 1 && /^index(\.|$)/.test(there.inner[0]))
        ) {
          hint = "Import a module only through its public index (`@/modules/<name>`), never its internals.";
        }
      }
      if (hint) {
        context.report({
          node,
          messageId: "escape",
          data: { spec: specifier, from: here.layer, to: there.layer, hint },
        });
      }
    }

    return {
      ImportDeclaration: (node) => check(node, node.source.value),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      ExportAllDeclaration: (node) => check(node, node.source.value),
      ImportExpression: (node) => node.source.type === "Literal" && check(node, node.source.value),
    };
  },
};

export default rule;
