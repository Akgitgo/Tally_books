"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChipFilter, DataTable, TableEmpty, type Column } from "@/components/ui/data-table";
import { RoleSelect, StatusButton, type RoleOption } from "./member-controls";

/** One member as the page hands it over: plain data, everything already decided by the server. */
export interface MemberRow {
  membershipId: string;
  userId: string;
  fullName: string | null;
  email: string;
  role: string | null;
  status: string;
  isSelf: boolean;
  currentRoleId: string | null;
}

/** Membership status as a labelled badge (the word is always shown; colour only reinforces it). */
function StatusBadge({ status }: { status: string }) {
  const variant =
    status === "active" ? "success" : status === "invited" ? "info" : status === "suspended" ? "warning" : "neutral";
  return (
    <Badge variant={variant} className="capitalize">
      {status}
    </Badge>
  );
}

const STATUS_ORDER = ["active", "invited", "suspended"];

/**
 * The member table: search by name, e-mail, role or status; role and status chips; sort by any column. Every control
 * a row had before is still there with the same accessible name ("Role of ...", "Change role of ...", "Suspend ...").
 * Only the page shown in the browser changes: the database still decides what each action may do.
 */
export function MembersTable({
  rows,
  roles,
  companyId,
  canManage,
}: {
  rows: MemberRow[];
  /** The roles this person may hand out. */
  roles: RoleOption[];
  companyId: string;
  canManage: boolean;
}) {
  const [role, setRole] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const roleOptions = useMemo(
    () => [
      { label: "All roles", value: null },
      ...[...new Set(rows.map((m) => m.role).filter((r): r is string => Boolean(r)))]
        .sort((a, b) => a.localeCompare(b))
        .map((r) => ({ label: r, value: r as string | null })),
    ],
    [rows],
  );
  const statusOptions = useMemo(
    () => [
      { label: "All", value: null },
      ...STATUS_ORDER.filter((s) => rows.some((m) => m.status === s)).map((s) => ({
        label: s.charAt(0).toUpperCase() + s.slice(1),
        value: s as string | null,
      })),
    ],
    [rows],
  );

  const visible = useMemo(
    () => rows.filter((m) => (role === null || m.role === role) && (status === null || m.status === status)),
    [rows, role, status],
  );

  const columns: Column<MemberRow>[] = [
    {
      id: "name",
      header: "Name",
      sortable: true,
      value: (m) => m.fullName ?? m.email,
      className: "font-medium",
      cell: (m) => (
        <>
          {m.fullName ?? "—"}
          {m.isSelf ? (
            <Badge variant="neutral" className="ml-2 align-middle">
              You
            </Badge>
          ) : null}
          {/* On a phone the e-mail column is hidden; the address shows under the name instead. */}
          <span className="text-muted-foreground block text-xs font-normal md:hidden">{m.email}</span>
        </>
      ),
    },
    {
      id: "email",
      header: "E-mail",
      sortable: true,
      hideBelow: "md",
      value: (m) => m.email,
      className: "text-muted-foreground",
      cell: (m) => m.email,
    },
    {
      id: "role",
      header: "Role",
      sortable: true,
      value: (m) => m.role,
      cell: (m) => (m.role ? <Badge variant="neutral">{m.role}</Badge> : "—"),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      value: (m) => m.status,
      cell: (m) => <StatusBadge status={m.status} />,
    },
  ];

  const actions = canManage
    ? (m: MemberRow) => {
        if (m.isSelf || m.status === "invited") {
          return (
            <span className="text-muted-foreground text-xs whitespace-normal">
              {m.isSelf ? "You cannot change your own membership" : "Becomes active when accepted"}
            </span>
          );
        }
        const label = m.fullName ?? m.email;
        return (
          <div className="flex flex-wrap items-start justify-end gap-2 py-1 whitespace-normal">
            <RoleSelect
              companyId={companyId}
              memberUserId={m.userId}
              currentRoleId={m.currentRoleId}
              roles={roles}
              memberLabel={label}
            />
            <StatusButton
              companyId={companyId}
              memberUserId={m.userId}
              to={m.status === "suspended" ? "active" : "suspended"}
              memberLabel={label}
            />
          </div>
        );
      }
    : undefined;

  return (
    <DataTable
      columns={columns}
      rows={visible}
      rowKey={(m) => m.membershipId}
      caption="People with access"
      noun="members"
      searchLabel="Search members"
      searchPlaceholder="Search name, e-mail or role"
      searchText={(m) => [m.fullName ?? "", m.email, m.role ?? "", m.status].join(" ")}
      filters={
        <>
          <ChipFilter label="Filter by role" heading="Role" options={roleOptions} value={role} onChange={setRole} />
          <ChipFilter
            label="Filter by status"
            heading="Status"
            options={statusOptions}
            value={status}
            onChange={setStatus}
          />
        </>
      }
      actions={actions}
      actionsHeader="Actions"
      empty={
        <TableEmpty
          title="No members match these filters."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setRole(null);
                setStatus(null);
              }}
            >
              Clear filters
            </Button>
          }
        />
      }
    />
  );
}
