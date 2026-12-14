/**
 * D-059: no route-level `loading.tsx` under the company routes.
 *
 * A `loading.tsx` makes Next.js stream the page behind a Suspense fallback. Once the fallback has been sent the HTTP
 * status is already 200, so `notFound()` for another company's page (the same refusal for "no such company" and "not
 * yours", D-024/TIR) can no longer answer 404, and the real content is briefly present twice in the document. Twelve
 * browser tests failed on exactly this when skeletons were added on 2026-12-02. Loading states for slow work belong in
 * a client component with its own pending state, not in a route boundary.
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../src/app");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("route-level loading boundaries (D-059)", () => {
  it("there is no loading.* file anywhere under src/app", () => {
    const found = walk(root)
      .filter((f) => /^loading\.(tsx?|jsx?)$/.test(path.basename(f)))
      .map((f) => path.relative(root, f));
    expect(found).toEqual([]);
  });
});
