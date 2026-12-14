import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { devSignInAction } from "./dev-sign-in";

const ACCOUNTS = [
  { who: "carol", name: "Carol Iyer", role: "Viewer at Patel Hardware (read-only view)" },
  { who: "alice", name: "Alice Sharma", role: "Owner of Sharma Traders (full view, incl. members, roles, audit)" },
  { who: "bob", name: "Bob Patel", role: "Owner of Patel Hardware, Accountant at Sharma Traders" },
] as const;

/**
 * LOCAL DEVELOPMENT ONLY (`next dev`, rendered when NODE_ENV is "development"): one-click sign-in for the seeded demo
 * accounts. The button posts to a server action that refuses to run outside development; no secret is in this markup.
 * Never shown by a production build (an end-to-end test checks the production HTML).
 */
export function DevDemoHint({ problem }: { problem: string | null }) {
  return (
    <section
      aria-label="Local demo accounts"
      className="bg-card mx-auto w-full max-w-md space-y-4 rounded-lg border border-dashed p-4 sm:p-5 lg:max-w-none"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="warning">Development only</Badge>
          <p className="text-sm font-semibold">Sign in as a demo user</p>
        </div>
        <p className="text-muted-foreground text-xs">
          Shown only while you run <code>pnpm dev</code>. One click, no password or code to type.
        </p>
      </div>
      {problem ? (
        <p role="alert" className="text-destructive text-xs font-medium">
          {problem === "nopassword"
            ? "Could not read the local demo password. Run pnpm db:up, pnpm db:setup and pnpm db:seed first."
            : "Demo sign-in failed. Is Docker running? Try: pnpm db:up, pnpm db:setup, pnpm db:seed, then pnpm db:demo-login."}
        </p>
      ) : null}
      <ul className="grid gap-3 lg:grid-cols-3">
        {ACCOUNTS.map((a) => (
          <li key={a.who} className="bg-muted/40 flex flex-col justify-between gap-3 rounded-lg border p-3">
            <span className="min-w-0 text-xs">
              <strong className="block text-sm">{a.name}</strong>
              <span className="text-muted-foreground">{a.role}</span>
            </span>
            <form action={devSignInAction}>
              <input type="hidden" name="who" value={a.who} />
              <Button type="submit" size="sm" variant="outline" className="h-10 w-full sm:h-8">
                Sign in as {a.name.split(" ")[0]}
              </Button>
            </form>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs">
        Prefer typing? Run <code>pnpm db:demo-login</code> in a terminal: it prints each e-mail, the password and the
        current code.
      </p>
    </section>
  );
}
