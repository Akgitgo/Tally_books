/**
 * khata/no-float-money  (decision D-007 principle; strengthened by D-028)
 *
 * "Use exact decimal arithmetic for monetary values; never use JavaScript binary floating-point
 * `number` for money calculations or persistence."
 *
 * WHAT THIS RULE IS: a *guardrail*. It spots the common ways a developer (or an AI assistant)
 * would put a monetary value into a JavaScript `number`. It works from IDENTIFIER NAMES
 * (amount, price, total, balance, debit, credit, tax, gst ...), because ESLint cannot know
 * the real type of a value without type information.
 *
 * WHAT THIS RULE IS NOT: proof that no float touches money. A money value held in a neutrally
 * named variable (`const v = ...`) is invisible to it. The real protection is the `Money`
 * type (src/lib/money: BigInt minor units, strings only, no number coercion) and database
 * `NUMERIC` columns. A clean lint run means "no obvious violations", nothing more.
 *
 * A computation is judged by BOTH its operands AND the name it is assigned/returned to:
 *   const gst = base * 0.18;            -> flagged (target `gst` looks monetary)
 *   const calcTax = (a, b) => a * b;    -> flagged (function name `calcTax`)
 *   Number(formData.get("amount"))      -> flagged (string literal given to a getter is the name)
 *
 * Flagged, when a NAME looks monetary:
 *   - parseFloat / parseInt / Number(...) / unary + or - applied to it, or producing it
 *   - arithmetic operators (+ - * / % **, compound assignment, ++/--) on it, or producing it
 *     (a string-literal operand means string concatenation and is allowed)
 *   - .toFixed / .toPrecision / .toExponential and Math.round|floor|ceil|trunc|abs|min|max|... on it
 *   - a numeric literal assigned to it (use a decimal STRING such as "10.50")
 *   - a TypeScript `number` type annotation on it, and `z.number()` / `z.coerce.number()` as its Zod type
 *
 * Escape hatch (must carry a reason; unused directives are errors):
 *   // eslint-disable-next-line khata/no-float-money -- <why this is not money>
 *
 * Not covered (not approved): quantities and rates. Rounding/percentage rules are deliberately
 * absent (open decision Q-006b).
 */

/** Words that make an identifier look monetary. Matched on camelCase / snake_case word parts. */
const MONEY_WORDS = new Set([
  "amount",
  "amt",
  "price",
  "total",
  "subtotal",
  "balance",
  "debit",
  "credit",
  "tax",
  "gst",
  "cgst",
  "sgst",
  "igst",
  "cess",
  "discount",
  "paise",
  "rupee",
  "rupees",
  "inr",
  "money",
  "monetary",
  "cost",
  "fee",
  "charge",
  "payable",
  "receivable",
  "outstanding",
  "gross",
  "net",
]);

/** Words that mean the identifier is NOT money even if it contains a money word (totalPages, itemCount ...). */
const NON_MONEY_WORDS = new Set([
  "count",
  "pages",
  "page",
  "items",
  "item",
  "rows",
  "row",
  "length",
  "index",
  "size",
  "limit",
  "offset",
  "duration",
  "ms",
  "seconds",
  "minutes",
  "width",
  "height",
  "number",
  "no",
  "id",
]);

const FLOAT_METHODS = new Set(["toFixed", "toPrecision", "toExponential"]);
const MATH_METHODS = new Set(["round", "floor", "ceil", "trunc", "abs", "min", "max", "sign", "pow", "sqrt", "fround"]);
const ARITHMETIC_OPERATORS = new Set(["+", "-", "*", "/", "%", "**"]);
const COMPOUND_OPERATORS = new Set(["+=", "-=", "*=", "/=", "%=", "**="]);
/** Methods that read a named field from a request-like object: `formData.get("amount")`. */
const GETTER_METHODS = new Set(["get", "getAll", "getItem", "header", "param", "query"]);
const WRAPPERS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "ChainExpression",
  "TSTypeAssertion",
]);

/** @param {string} name */
export function isMoneyName(name) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  const singular = (w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
  if (words.some((w) => NON_MONEY_WORDS.has(w) || NON_MONEY_WORDS.has(singular(w)))) return false;
  return words.some((w) => MONEY_WORDS.has(w) || MONEY_WORDS.has(singular(w)));
}

/** Best-effort identifier name of an expression / pattern / key, or null. */
function nameOf(node) {
  if (!node) return null;
  switch (node.type) {
    case "Identifier":
      return node.name;
    case "Literal":
      return typeof node.value === "string" ? node.value : null;
    case "MemberExpression":
      if (!node.computed && node.property.type === "Identifier") return node.property.name;
      if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") {
        return node.property.value;
      }
      return null;
    case "ChainExpression":
    case "TSNonNullExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
      return nameOf(node.expression);
    case "CallExpression": {
      const callee = node.callee;
      // formData.get("amount") / searchParams.get("total"): the string literal IS the field name.
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.type === "Identifier" &&
        GETTER_METHODS.has(callee.property.name)
      ) {
        const first = node.arguments[0];
        if (first && first.type === "Literal" && typeof first.value === "string") return first.value;
      }
      return nameOf(callee);
    }
    case "AwaitExpression":
      return nameOf(node.argument);
    case "TSPropertySignature":
    case "PropertyDefinition":
    case "Property":
      return nameOf(node.key);
    default:
      return null;
  }
}

const isMoney = (node) => {
  const n = nameOf(node);
  return n !== null && isMoneyName(n);
};

const isStringish = (node) =>
  node.type === "TemplateLiteral" || (node.type === "Literal" && typeof node.value === "string");

/** Is this call a numeric coercer/rounder (Number, parseFloat, parseInt, Number.parseFloat, Math.x)? */
function isNumericCoercer(call) {
  const c = call.callee;
  if (c.type === "Identifier") return ["Number", "parseFloat", "parseInt"].includes(c.name);
  if (
    c.type === "MemberExpression" &&
    !c.computed &&
    c.object.type === "Identifier" &&
    c.property.type === "Identifier"
  ) {
    if (c.object.name === "Number") return ["parseFloat", "parseInt"].includes(c.property.name);
    if (c.object.name === "Math") return MATH_METHODS.has(c.property.name);
  }
  return false;
}

/** Name of the function that encloses `node` (declaration, arrow assigned to a variable, method ...). */
function functionName(fn) {
  if (fn.id) return fn.id.name;
  const p = fn.parent;
  if (!p) return null;
  if (p.type === "VariableDeclarator") return nameOf(p.id);
  if (p.type === "Property" || p.type === "MethodDefinition" || p.type === "PropertyDefinition") return nameOf(p.key);
  if (p.type === "AssignmentExpression") return nameOf(p.left);
  return null;
}

/**
 * Name that the RESULT of `node` flows into: climbs through wrappers, arithmetic, numeric coercers
 * and conditionals up to a variable / property / assignment / return, and returns that name.
 */
function resultTargetName(node) {
  let cur = node;
  for (;;) {
    const p = cur.parent;
    if (!p) return null;
    const passthrough =
      WRAPPERS.has(p.type) ||
      p.type === "UnaryExpression" ||
      p.type === "LogicalExpression" ||
      (p.type === "BinaryExpression" && ARITHMETIC_OPERATORS.has(p.operator)) ||
      (p.type === "ConditionalExpression" && (p.consequent === cur || p.alternate === cur)) ||
      (p.type === "CallExpression" && p.arguments.includes(cur) && isNumericCoercer(p));
    if (!passthrough) break;
    cur = p;
  }
  const p = cur.parent;
  if (!p) return null;
  switch (p.type) {
    case "VariableDeclarator":
      return p.init === cur ? nameOf(p.id) : null;
    case "Property":
    case "PropertyDefinition":
      return p.value === cur ? nameOf(p.key) : null;
    case "AssignmentExpression":
    case "AssignmentPattern":
      return p.right === cur ? nameOf(p.left) : null;
    case "ReturnStatement": {
      let f = p.parent;
      while (f && !/Function/.test(f.type)) f = f.parent;
      return f ? functionName(f) : null;
    }
    case "ArrowFunctionExpression":
      return p.body === cur ? functionName(p) : null;
    default:
      return null;
  }
}

/** Is `callNode` (z.number() / z.coerce.number()) the Zod type of a money-named object property? */
function zodNumberPropertyName(callNode) {
  const callee = callNode.callee;
  if (callee.type !== "MemberExpression" || callee.computed || callee.property.name !== "number") return null;
  const obj = callee.object;
  const isZ =
    (obj.type === "Identifier" && obj.name === "z") ||
    (obj.type === "MemberExpression" &&
      obj.object.type === "Identifier" &&
      obj.object.name === "z" &&
      obj.property.name === "coerce");
  if (!isZ) return null;
  let cur = callNode;
  while (
    cur.parent &&
    ((cur.parent.type === "MemberExpression" && cur.parent.object === cur) ||
      (cur.parent.type === "CallExpression" && cur.parent.callee === cur))
  ) {
    cur = cur.parent;
  }
  return cur.parent && cur.parent.type === "Property" && cur.parent.value === cur ? nameOf(cur.parent.key) : null;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow JavaScript floating-point `number` for monetary values (D-007).",
    },
    schema: [],
    messages: {
      floatParse:
        "Monetary value `{{name}}` must not be parsed with {{fn}}. Keep money as a decimal string and use the Money type (src/lib/money).",
      floatCoercion: "Monetary value `{{name}}` must not be coerced to a JavaScript number. Use the Money type.",
      floatArithmetic:
        "Arithmetic operator `{{op}}` involving monetary value `{{name}}` uses binary floating point. Use the Money type (exact).",
      floatMethod: "`{{method}}` on monetary value `{{name}}` is floating-point behaviour. Use the Money type.",
      numericLiteral:
        'Monetary value `{{name}}` is assigned a JavaScript number literal. Use a decimal string such as "10.50".',
      numberType:
        "Monetary value `{{name}}` is typed as `number`. Use the Money type; money must never be a binary float.",
      zodNumber:
        "Monetary field `{{name}}` is declared with z.number(). Use a validated decimal STRING schema for money.",
    },
  },
  create(context) {
    const report = (node, messageId, data) => context.report({ node, messageId, data });

    return {
      CallExpression(node) {
        const callee = node.callee;

        // parseFloat(x) / parseInt(x) / Number(x) / Number.parseFloat(x) -- on or producing money
        let fn = null;
        if (callee.type === "Identifier" && ["parseFloat", "parseInt", "Number"].includes(callee.name))
          fn = callee.name;
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.object.type === "Identifier" &&
          callee.object.name === "Number" &&
          ["parseFloat", "parseInt"].includes(callee.property.name)
        ) {
          fn = `Number.${callee.property.name}`;
        }
        if (fn) {
          const arg = node.arguments[0];
          const argName = arg ? nameOf(arg) : null;
          const targetName = resultTargetName(node);
          const name =
            argName && isMoneyName(argName) ? argName : targetName && isMoneyName(targetName) ? targetName : null;
          if (name) report(node, fn === "Number" ? "floatCoercion" : "floatParse", { name, fn });
        }

        if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") {
          // amount.toFixed(2) etc.
          if (FLOAT_METHODS.has(callee.property.name) && isMoney(callee.object)) {
            report(node, "floatMethod", { method: `.${callee.property.name}()`, name: nameOf(callee.object) });
          }
          // Math.round(total) etc.
          if (
            callee.object.type === "Identifier" &&
            callee.object.name === "Math" &&
            MATH_METHODS.has(callee.property.name)
          ) {
            const money = node.arguments.find(isMoney);
            if (money) report(node, "floatMethod", { method: `Math.${callee.property.name}()`, name: nameOf(money) });
          }
        }

        // z.number() as the type of a money-named property
        const zName = zodNumberPropertyName(node);
        if (zName && isMoneyName(zName)) report(node, "zodNumber", { name: zName });
      },

      UnaryExpression(node) {
        if ((node.operator === "+" || node.operator === "-") && isMoney(node.argument)) {
          report(node, "floatCoercion", { name: nameOf(node.argument) });
        }
      },

      BinaryExpression(node) {
        if (!ARITHMETIC_OPERATORS.has(node.operator)) return;
        if (isStringish(node.left) || isStringish(node.right)) return; // string concatenation
        const side = [node.left, node.right].find(isMoney);
        if (side) {
          report(node, "floatArithmetic", { op: node.operator, name: nameOf(side) });
          return;
        }
        // Neutral operands, but the result is assigned/returned to a money-named target.
        const target = resultTargetName(node);
        if (target && isMoneyName(target)) report(node, "floatArithmetic", { op: node.operator, name: target });
      },

      AssignmentExpression(node) {
        if (!COMPOUND_OPERATORS.has(node.operator)) return;
        if (isStringish(node.right)) return;
        const side = [node.left, node.right].find(isMoney);
        if (side) report(node, "floatArithmetic", { op: node.operator, name: nameOf(side) });
      },

      UpdateExpression(node) {
        if (isMoney(node.argument)) report(node, "floatArithmetic", { op: node.operator, name: nameOf(node.argument) });
      },

      Literal(node) {
        if (typeof node.value !== "number") return;
        // Only a literal that is DIRECTLY assigned (optionally negated) is a literal violation;
        // literals inside arithmetic are reported by the BinaryExpression handler.
        let cur = node;
        while (cur.parent && cur.parent.type === "UnaryExpression" && cur.parent.operator === "-") cur = cur.parent;
        const p = cur.parent;
        if (!p) return;
        let name = null;
        if (p.type === "VariableDeclarator" && p.init === cur) name = nameOf(p.id);
        else if ((p.type === "Property" || p.type === "PropertyDefinition") && p.value === cur) name = nameOf(p.key);
        else if ((p.type === "AssignmentExpression" || p.type === "AssignmentPattern") && p.right === cur) {
          name = nameOf(p.left);
        }
        if (name && isMoneyName(name)) report(node, "numericLiteral", { name });
      },

      TSNumberKeyword(node) {
        // climb out of unions / arrays to the annotation owner
        let cur = node.parent;
        while (cur && ["TSUnionType", "TSArrayType", "TSParenthesizedType"].includes(cur.type)) cur = cur.parent;
        if (!cur || cur.type !== "TSTypeAnnotation") return;
        const owner = cur.parent;
        const name =
          owner &&
          (owner.type === "Identifier" || owner.type === "TSPropertySignature" || owner.type === "PropertyDefinition")
            ? nameOf(owner.type === "Identifier" ? owner : owner.key)
            : null;
        if (name && isMoneyName(name)) report(node, "numberType", { name });
      },
    };
  },
};

export default rule;
