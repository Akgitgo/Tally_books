/** The orientation panel beside the new-company form. Every step names something the application really offers. */
const STEPS = [
  {
    title: "Create a financial year",
    text: "Confirm the dates of the first financial year on the Financial years page.",
  },
  {
    title: "Set up the chart of accounts",
    text: "Load the provisional starter groups or build your own, then add ledgers.",
  },
  {
    title: "Add parties",
    text: "Record the customers and suppliers you trade with.",
  },
  {
    title: "Enter vouchers",
    text: "Save drafts, then post them to the books.",
  },
] as const;

export function WhatHappensNext() {
  return (
    <aside aria-labelledby="what-next-title" className="bg-muted/40 space-y-5 rounded-lg border p-5">
      <div className="space-y-1.5">
        <h2 id="what-next-title" className="text-[15px] font-semibold">
          What happens next
        </h2>
        <p className="text-muted-foreground text-[13px] leading-5">
          You become the company&apos;s Owner. Owners need two-step verification, so you may be asked to set it up
          before the company opens.
        </p>
      </div>
      <div className="space-y-3 border-t pt-4">
        <p className="text-xs font-medium">Then, inside the company</p>
        <ol className="space-y-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span
                aria-hidden="true"
                className="bg-card text-muted-foreground grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold"
              >
                {i + 1}
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm leading-6 font-medium">{s.title}</p>
                <p className="text-muted-foreground text-[13px] leading-5">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}
