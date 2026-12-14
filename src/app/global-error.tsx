"use client";

import { ErrorView } from "@/components/error-view";
import { Button } from "@/components/ui/button";
import "./globals.css";

/**
 * Last-resort boundary for failures in the root layout. It replaces the layout, so it must render its own
 * <html>/<body> and does not inherit the layout's global styles: it imports `globals.css` itself so the same design
 * tokens apply (the stylesheet is a normal same-origin file, allowed by the CSP). No inline styles (the CSP forbids
 * them), no error text, no router: a plain button and a plain link only. `<html>`/`<body>` carry no classes because
 * `globals.css` already styles both elements.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong | Khata Grid</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <main className="flex min-h-dvh flex-col justify-center">
          <ErrorView
            error={error}
            action={
              <Button className="h-11 sm:h-9" onClick={() => retry()}>
                Try again
              </Button>
            }
          />
        </main>
      </body>
    </html>
  );
}
