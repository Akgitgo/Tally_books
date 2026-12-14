"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { acceptInvitationAction } from "./actions";

const STORAGE_KEY = "kg.invitation";
const FRAGMENT = /^#t=([A-Za-z0-9_-]{43})$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The invitation token travels in the URL FRAGMENT, which a browser never sends to any server (so it stays out of
 * access logs and Referer headers). On the first read it is moved into sessionStorage (so it survives the sign-in
 * round trip in this tab only), removed from the address bar and history entry, and sent to the server only as the
 * body of the accept action. sessionStorage is cleared as soon as the token is used or refused. The token is
 * single-use, expires, and works only for the invited e-mail address, so an exposure here is bounded (D-039).
 */
let cached: string | null | undefined;
function readToken(): string | null {
  if (cached !== undefined) return cached; // computed ONCE per page load, so getSnapshot stays stable
  let found: string | null = null;
  try {
    const match = FRAGMENT.exec(window.location.hash);
    if (match) {
      found = match[1] ?? null;
      window.history.replaceState(null, "", window.location.pathname); // the token leaves the address bar at once
      if (found) window.sessionStorage.setItem(STORAGE_KEY, found);
    } else {
      const stored = window.sessionStorage.getItem(STORAGE_KEY);
      found = stored && TOKEN.test(stored) ? stored : null;
    }
  } catch {
    // storage unavailable (private mode): the token still works from the fragment of this very page load
  }
  cached = found;
  return cached;
}
function forgetToken(): void {
  cached = null;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to clear */
  }
}
const noSubscribe = () => () => undefined;

export function AcceptInvitation({ signedInAs }: { signedInAs: string | null }) {
  const router = useRouter();
  const ready = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const stored = useSyncExternalStore(noSubscribe, readToken, () => null);
  const [spent, setSpent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const token = spent ? null : stored;

  if (!ready) return <p className="text-muted-foreground text-center text-sm">Checking the invitation link…</p>;

  if (!token) {
    return (
      <div className="space-y-4">
        <Alert variant={error ? "error" : "info"} role="status">
          {error ?? "Open the invitation link you were sent. It looks like this link is missing its code."}
        </Alert>
        <Link
          href="/companies"
          className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 w-full sm:h-10" })}
        >
          Go to your companies
        </Link>
      </div>
    );
  }

  if (!signedInAs) {
    return (
      <div className="space-y-5">
        <p className="text-center text-sm">
          You have an invitation. Sign in with the e-mail address it was sent to, then come back here.
        </p>
        <Link
          href="/login?next=/invitations/accept"
          className={buttonVariants({ size: "lg", className: "h-11 w-full sm:h-10" })}
        >
          Sign in to accept the invitation
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-muted/50 rounded-lg border p-4 text-center text-sm">
        You are signed in as <strong className="font-semibold wrap-anywhere">{signedInAs}</strong>. Accept the
        invitation with this account?
      </div>
      {error ? (
        <Alert variant="error" role="alert">
          {error}
        </Alert>
      ) : null}
      <Button
        type="button"
        size="lg"
        className="h-11 w-full sm:h-10"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await acceptInvitationAction(token);
            forgetToken(); // used or refused: either way the token is spent in this tab
            if (result.error || !result.companyId) {
              setError(result.error);
              setSpent(true);
              return;
            }
            router.push(`/companies/${result.companyId}`);
          })
        }
      >
        {pending ? "Accepting…" : "Accept invitation"}
      </Button>
    </div>
  );
}
