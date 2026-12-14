import type { ReactNode } from "react";

/** Friendly "nothing here yet" block with an optional next step. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="bg-card flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center">
      <p className="text-sm font-semibold">{title}</p>
      {children ? <div className="text-muted-foreground max-w-md text-sm">{children}</div> : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}
