import { activityTime, type ActivityRow } from "@/modules/dashboard";
import { companyHref } from "./format";
import { Note, Panel, PanelLink } from "./panel";

/**
 * The latest changes in this company: what kind of record and what happened, and when. Nothing about WHO (no name, no
 * e-mail address, no user id) and no before/after values: the audit log page is the place for the full record.
 */
export function RecentActivityPanel({ companyId, rows }: { companyId: string; rows: ActivityRow[] }) {
  return (
    <Panel
      id="activity-heading"
      title="Recent activity"
      action={<PanelLink href={companyHref(companyId, "/audit")}>Open audit log</PanelLink>}
    >
      {rows.length === 0 ? (
        <p className="text-muted-foreground px-4 py-4 text-[13px]">Nothing has been recorded yet.</p>
      ) : (
        <>
          <ul aria-label="The latest changes, newest first" className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-[13px]">
                <span className="min-w-0">
                  <span className="font-medium">{r.what}</span>{" "}
                  <span className="text-muted-foreground">{r.action}</span>
                </span>
                <span className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
                  {activityTime(r.at)}
                </span>
              </li>
            ))}
          </ul>
          <Note className="border-t px-4 py-2.5">
            Times are India time. A voucher&apos;s individual lines are left out here; the audit log has everything.
          </Note>
        </>
      )}
    </Panel>
  );
}
