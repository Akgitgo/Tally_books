/**
 * Server-only guardrails (Next.js docs: "Server and Client Components > Preventing environment
 * poisoning"). The `server-only` package turns an accidental client import into a BUILD error;
 * these rules give the same feedback earlier (in the editor / lint) and make the convention
 * mandatory for the files that must never reach a browser.
 *
 *  khata/require-server-only                   -> files configured by NAME as server-only must `import "server-only"`
 *  khata/require-server-only-for-server-apis   -> files that USE server-only APIs must `import "server-only"` (D-028)
 *  khata/no-server-import-in-client            -> a "use client" file must not import server-only code
 */

/** Import sources that are server-only by convention (repositories, services, DB access, server env). */
const SERVER_SOURCE_PATTERNS = [
  /^server-only$/,
  /(^|\/)[^/]*\.server(\.[cm]?[jt]sx?)?$/,
  /(^|\/)lib\/db(\/|\.|$)/,
  /(^|\/)modules\/[^/]+\/(repo|repository|service)(\.[cm]?[jt]sx?)?$/,
  /^\.\.?\/(repo|repository|service)(\.[cm]?[jt]sx?)?$/,
];

/** Packages whose use means the file runs on the server only. */
const SERVER_API_PACKAGES = [
  /^pg$/,
  /^@prisma\//,
  /^prisma$/,
  /^@supabase\//,
  /^node:(fs|child_process|net|tls)(\/|$)/,
  /^(fs|child_process)$/,
];

const isServerSource = (source) => SERVER_SOURCE_PATTERNS.some((re) => re.test(source));

const hasServerOnlyImport = (program) =>
  program.body.some(
    (stmt) => stmt.type === "ImportDeclaration" && stmt.source.value === "server-only" && stmt.specifiers.length === 0,
  );

/** @type {import("eslint").Rule.RuleModule} */
export const requireServerOnly = {
  meta: {
    type: "problem",
    docs: { description: 'Require `import "server-only"` in files that must never be bundled for the browser.' },
    schema: [],
    messages: {
      missing:
        'This file is server-only by convention (repository, service, database access or server environment). Add `import "server-only";` at the top so importing it from a Client Component fails the build.',
    },
  },
  create(context) {
    return {
      Program(node) {
        if (!hasServerOnlyImport(node)) context.report({ node, loc: { line: 1, column: 0 }, messageId: "missing" });
      },
    };
  },
};

/** @type {import("eslint").Rule.RuleModule} */
export const requireServerOnlyForServerApis = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Require `import "server-only"` in any file that reads process.env or imports database / server-only packages.',
    },
    schema: [],
    messages: {
      usesServerApi:
        'This file uses a server-only API ({{what}}) but does not `import "server-only";`. Add it so the file can never be bundled for the browser (only `process.env.NEXT_PUBLIC_*` may be read without it).',
    },
  },
  create(context) {
    let firstUse = null; // { node, what }
    const note = (node, what) => {
      if (!firstUse) firstUse = { node, what };
    };
    return {
      ImportDeclaration(node) {
        const source = String(node.source.value);
        if (SERVER_API_PACKAGES.some((re) => re.test(source))) note(node, `import of "${source}"`);
      },
      MemberExpression(node) {
        // process.env.X  (allowed: process.env.NEXT_PUBLIC_*), process.env["X"], and bare process.env
        const obj = node.object;
        if (
          obj.type === "MemberExpression" &&
          obj.object.type === "Identifier" &&
          obj.object.name === "process" &&
          !obj.computed &&
          obj.property.type === "Identifier" &&
          obj.property.name === "env"
        ) {
          const key = node.computed
            ? node.property.type === "Literal"
              ? String(node.property.value)
              : null
            : node.property.name;
          if (!(typeof key === "string" && key.startsWith("NEXT_PUBLIC_"))) note(node, "process.env");
        }
      },
      "Program:exit"(program) {
        if (firstUse && !hasServerOnlyImport(program)) {
          context.report({ node: firstUse.node, messageId: "usesServerApi", data: { what: firstUse.what } });
        }
      },
    };
  },
};

/** @type {import("eslint").Rule.RuleModule} */
export const noServerImportInClient = {
  meta: {
    type: "problem",
    docs: { description: "Disallow importing server-only modules from a file marked `use client`." },
    schema: [],
    messages: {
      serverInClient:
        'A "use client" file must not import `{{source}}`: it is server-only and would leak server code, secrets or database access to the browser. Move the call to a Server Component / Server Action and pass plain data down.',
    },
  },
  create(context) {
    return {
      Program(program) {
        const isClient = program.body.some(
          (stmt) => stmt.type === "ExpressionStatement" && stmt.directive === "use client",
        );
        if (!isClient) return;
        for (const stmt of program.body) {
          if (stmt.type !== "ImportDeclaration") continue;
          const source = String(stmt.source.value);
          if (isServerSource(source) || SERVER_API_PACKAGES.some((re) => re.test(source))) {
            context.report({ node: stmt, messageId: "serverInClient", data: { source } });
          }
        }
      },
    };
  },
};
