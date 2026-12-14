import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ErrorBoundary from "./error";
import GlobalError from "./global-error";

const SECRET = "SELECT * FROM app.vouchers WHERE company_id = 'c-123' /* password=hunter2 */";
const retry = () => undefined;

function errorWith(digest: string): Error {
  const e = new Error(SECRET) as Error & { digest?: string };
  e.stack = `Error: ${SECRET}
    at secretFunction (/srv/app.ts:1:1)`;
  e.digest = digest;
  return e;
}

describe("error boundaries never leak error details", () => {
  it("segment boundary renders a retry button, the digest and no error text", () => {
    const html = renderToStaticMarkup(<ErrorBoundary error={errorWith("d1")} retry={retry} />);
    expect(html).toContain("Try again");
    expect(html).toContain("d1");
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("company_id");
  });

  it("global boundary renders its own document, a retry button and no error text", () => {
    const html = renderToStaticMarkup(<GlobalError error={errorWith("d2")} retry={retry} />);
    expect(html).toMatch(/^<html lang="en">/);
    expect(html).toContain("<body>");
    expect(html).toContain("Try again");
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("secretFunction");
    expect(html).not.toContain("style=");
  });

  it("works when a non-Error value was thrown", () => {
    const html = renderToStaticMarkup(<ErrorBoundary error={"boom: password=hunter2"} retry={retry} />);
    expect(html).not.toContain("hunter2");
    expect(html).toContain("Something went wrong");
  });
});
