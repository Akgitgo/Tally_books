/**
 * Structural guards (D-028). Next.js prefers a root `app/` (or `pages/`) over `src/app`, so a stray
 * root folder would silently replace the guarded application and bypass every `src/**` lint rule.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const exists = (p: string) => fs.existsSync(path.join(root, p));

describe("repository layout", () => {
  it.each([["app"], ["pages"], ["src/pages"]])("has no `%s/` folder (it would shadow or bypass src/app)", (dir) => {
    expect(exists(dir)).toBe(false);
  });

  it.each([["middleware.ts"], ["middleware.js"], ["src/middleware.ts"], ["src/middleware.js"]])(
    "does not use the deprecated `%s` convention (Next.js 16 renamed it to proxy)",
    (file) => {
      expect(exists(file)).toBe(false);
    },
  );

  it("keeps the application inside src/app", () => {
    expect(exists("src/app/layout.tsx")).toBe(true);
  });

  it("keeps the tenant-input review registry that the lint rule depends on", () => {
    expect(exists("docs/tenant-input-reviews.md")).toBe(true);
  });
});
