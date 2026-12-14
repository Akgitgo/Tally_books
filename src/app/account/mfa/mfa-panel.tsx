"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { startEnrollmentAction, verifyMfaAction, type VerifyState } from "./actions";

const INITIAL: VerifyState = { error: null };

function CodeForm({ factorId, next, label }: { factorId: string; next: string; label: string }) {
  const [state, action, pending] = useActionState(verifyMfaAction.bind(null, factorId, next), INITIAL);
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="text-center">
        <Field id="mfa-code" label={label} hint="Six digits from your authenticator app.">
          <Input
            id="mfa-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={10}
            required
            aria-describedby="mfa-code-hint"
            className="h-14 text-center font-mono text-2xl tracking-[0.3em]"
          />
        </Field>
      </div>
      {state.error ? (
        <Alert variant="error" role="alert">
          {state.error}
        </Alert>
      ) : null}
      <Button type="submit" size="lg" className="h-11 w-full sm:h-10" disabled={pending}>
        {pending ? "Checking…" : "Verify"}
      </Button>
    </form>
  );
}

/** Group the Base32 seed in fours so it is easy to type into an authenticator app. */
const grouped = (secret: string) =>
  secret
    .replace(/=+$/, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

/** One numbered step of the enrolment. The number is decorative: the list itself carries the order. */
function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="bg-primary text-primary-foreground grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 text-sm leading-6">{children}</div>
    </li>
  );
}

export function MfaPanel({ verifiedFactorId, next }: { verifiedFactorId: string | null; next: string }) {
  const [enrol, setEnrol] = useState<{ factorId: string; secret: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (verifiedFactorId) {
    return <CodeForm factorId={verifiedFactorId} next={next} label="Authentication code" />;
  }
  if (enrol) {
    return (
      <div className="space-y-6">
        <ol className="space-y-5">
          <Step n={1}>
            <p>
              In an authenticator app (any TOTP app), add an account and choose <strong>enter a setup key</strong>.
            </p>
          </Step>
          <Step n={2}>
            <p>Type or paste this key (account name: Khata Grid; type: time based):</p>
            <code
              data-testid="mfa-secret"
              className="bg-muted block rounded-lg border px-4 py-3 text-center font-mono text-base font-semibold tracking-wider break-words select-all text-balance sm:text-lg"
            >
              {grouped(enrol.secret)}
            </code>
            <p className="text-muted-foreground text-xs">Click the key once to select all of it, then copy it.</p>
          </Step>
          <Step n={3}>
            <p>Enter the six-digit code the app shows below.</p>
            <div className="pt-2">
              <CodeForm factorId={enrol.factorId} next={next} label="Code from the app" />
            </div>
          </Step>
        </ol>
        <Alert variant="warning">
          Keep the key private. It is shown only now. If you lose your authenticator device an administrator of the
          platform must reset your two-step verification: there are no recovery codes yet.
        </Alert>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div className="bg-muted/50 space-y-1.5 rounded-lg border p-4">
        <h2 className="text-[15px] font-semibold">Why is this required?</h2>
        <p className="text-muted-foreground text-[13px] leading-5">
          Two-step verification is required for Owner and Admin roles, which can manage members, roles and locked
          financial years. It adds a six-digit code from an authenticator app to your password, so a stolen password
          alone is not enough.
        </p>
      </div>
      <p className="text-sm">
        You will need an authenticator app on your phone. Any app that supports time-based codes works.
      </p>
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
            const r = await startEnrollmentAction();
            if (r.error || !r.factorId || !r.secret) setError(r.error);
            else setEnrol({ factorId: r.factorId, secret: r.secret });
          })
        }
      >
        {pending ? "Starting…" : "Set up two-step verification"}
      </Button>
    </div>
  );
}
