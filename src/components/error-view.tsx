import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";

/** Reference id safe to show: only Next.js's opaque `digest` (a hash), and only if it has a plain shape. */
export function safeDigest(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(digest) ? digest : null;
}

/**
 * Generic failure UI. It NEVER renders `error.message` or the stack: server errors can carry SQL, tenant or
 * financial detail. The user gets a fixed message and the opaque digest, which support can match to the
 * (redacted) server log line.
 *
 * It is also used by `global-error.tsx`, which replaces the root layout: so it uses a plain `<a>` (a full page load is
 * the right way back after a crash, and it needs no router) and only static markup.
 */
export function ErrorView({ error, action }: { error: unknown; action: ReactNode }) {
  const digest = safeDigest(error);
  return (
    <PageContainer narrow className="max-w-lg sm:py-16">
      <section role="alert" className="bg-card rounded-lg border px-5 py-8 text-center sm:px-10 sm:py-10">
        <div className="flex flex-col items-center gap-5">
          <span
            aria-hidden="true"
            className="bg-danger-soft text-destructive grid size-11 place-items-center rounded-lg"
          >
            <Icon name="alert" className="size-5" />
          </span>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
            <p className="text-muted-foreground mx-auto max-w-sm text-sm">
              The request could not be completed. Your data has not been changed by this error. You can try again; if
              the problem continues, contact support and quote the reference below.
            </p>
          </div>
          {digest ? (
            <p className="bg-muted text-muted-foreground max-w-full rounded-lg px-3 py-1.5 text-xs break-all">
              Reference: <span className="text-foreground font-mono">{digest}</span>
            </p>
          ) : null}
          <div className="flex w-full flex-col items-stretch justify-center gap-2 pt-1 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
            {action}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- global-error has no router context; a full page load is the intended way out of a crash */}
            <a href="/companies" className={buttonVariants({ variant: "outline", className: "h-11 sm:h-9" })}>
              Back to your companies
            </a>
          </div>
        </div>
      </section>
    </PageContainer>
  );
}
