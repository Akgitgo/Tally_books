"use client";

import { createContext, useActionState, useCallback, useContext, useId, useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { setGroupActiveAction, setLedgerActiveAction } from "./actions";
import { EditGroupForm, EditLedgerForm, NewGroupForm, NewLedgerForm } from "./chart-forms";
import {
  collapsibleGroupIds,
  INITIAL_CHART_FORM,
  ledgerCountLabel,
  searchChart,
  splitAtMatch,
  type ChartSearch,
  type TreeGroup,
  type TreeLedger,
} from "./chart-model";
import { ActionCluster, ActiveToggle, FolderPlusIcon, IconAction, Panel, PencilIcon, RowMessage } from "./row-actions";

/**
 * The chart of accounts as a tree explorer (Client Component: expand / collapse, search, one open form at a time).
 *
 * The structure stays native lists: a screen reader announces "list, 3 items" and the nesting level, each group's inner
 * list is labelled "Inside <group>", and a group that has something inside is a button with `aria-expanded` (its name is
 * the group's name). The class (Assets, Liabilities, Income, Expenses) and the Inactive state are always words, never
 * colour alone. Management controls exist only for people with `accounts.manage` (the page decides); hiding a button is
 * convenience, every action re-checks the permission on the server and in the database.
 */

type PanelState =
  { kind: "top-group" | "top-ledger" } | { kind: "subgroup" | "ledger" | "edit-group" | "edit-ledger"; id: string };

interface ExplorerValue {
  companyId: string;
  canManage: boolean;
  query: string;
  search: ChartSearch;
  collapsed: ReadonlySet<string>;
  panel: PanelState | null;
  baseId: string;
  panelId: string;
  toggleGroup: (id: string) => void;
  /** Opens a form (or closes it when it is the one already open). A form inside a group opens that group. */
  togglePanel: (next: PanelState) => void;
  closePanel: () => void;
}

const Explorer = createContext<ExplorerValue | null>(null);

function useExplorer(): ExplorerValue {
  const value = useContext(Explorer);
  if (!value) throw new Error("useExplorer must be used inside <ChartExplorer>.");
  return value;
}

const samePanel = (a: PanelState | null, kind: PanelState["kind"], id?: string): boolean =>
  a !== null && a.kind === kind && ("id" in a ? a.id === id : true);

/** The text with the searched part marked. */
function Hit({ text, query }: { text: string; query: string }) {
  const parts = splitAtMatch(text, query);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.before}
      <mark className="bg-warning-soft text-foreground rounded-sm px-0.5">{parts.match}</mark>
      {parts.after}
    </>
  );
}

/** Columns of a row from the tablet width up: name, class, ledger count and (for managers) the actions. */
const ROW_GRID_MANAGE = "md:grid-cols-[minmax(0,1fr)_7rem_6rem_9.5rem]";
const ROW_GRID_VIEW = "md:grid-cols-[minmax(0,1fr)_7rem_6rem] md:pr-3";

function LedgerItem({ ledger }: { ledger: TreeLedger }) {
  const ex = useExplorer();
  const [toggleState, toggleAction] = useActionState(
    setLedgerActiveAction.bind(null, ex.companyId),
    INITIAL_CHART_FORM,
  );
  const editing = samePanel(ex.panel, "edit-ledger", ledger.id);
  return (
    <li>
      <div
        className={cn(
          "group/row hover:bg-muted/50 focus-within:bg-muted/50 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b",
          ex.canManage ? ROW_GRID_MANAGE : ROW_GRID_VIEW,
        )}
      >
        <div className="flex min-h-11 min-w-0 items-center gap-1 py-1 pr-2 pl-1 md:min-h-10">
          <span aria-hidden="true" className="size-6 shrink-0" />
          <Icon name="file-text" className="text-muted-foreground size-4 shrink-0" />
          <div className="min-w-0 flex-1 pl-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
              <span className="sr-only">Ledger: </span>
              <span className={cn("font-medium break-words", !ledger.isActive && "text-muted-foreground")}>
                <Hit text={ledger.name} query={ex.query} />
              </span>
              {ledger.code ? (
                <span className="text-muted-foreground font-mono text-xs">
                  <span className="sr-only">Code </span>
                  <Hit text={ledger.code} query={ex.query} />
                </span>
              ) : null}
              {ledger.isActive ? null : <Badge variant="warning">Inactive</Badge>}
            </p>
            {ledger.description ? (
              <p className="text-muted-foreground text-xs break-words">{ledger.description}</p>
            ) : null}
          </div>
        </div>
        {ex.canManage ? (
          <div className="col-start-2 justify-self-end pr-1 md:col-start-4">
            <ActionCluster pinned={editing}>
              <IconAction
                label={`Edit ${ledger.name}`}
                aria-expanded={editing}
                aria-controls={editing ? ex.panelId : undefined}
                onClick={() => ex.togglePanel({ kind: "edit-ledger", id: ledger.id })}
              >
                <PencilIcon />
              </IconAction>
              <ActiveToggle action={toggleAction} id={ledger.id} isActive={ledger.isActive} name={ledger.name} />
            </ActionCluster>
          </div>
        ) : null}
      </div>
      {ex.canManage ? <RowMessage state={toggleState} /> : null}
      {editing ? (
        <div className="px-2 pt-1 pb-3 sm:px-3">
          <Panel id={ex.panelId} label={`Edit ${ledger.name}`}>
            <EditLedgerForm companyId={ex.companyId} ledger={ledger} onClose={ex.closePanel} />
          </Panel>
        </div>
      ) : null}
    </li>
  );
}

function GroupItem({ node, top = false }: { node: TreeGroup; top?: boolean }) {
  const ex = useExplorer();
  const [toggleState, toggleAction] = useActionState(setGroupActiveAction.bind(null, ex.companyId), INITIAL_CHART_FORM);
  const { search } = ex;
  if (search.active && !search.visibleGroups.has(node.id)) return null;

  const hasContent = node.children.length > 0 || node.ledgers.length > 0;
  const expanded = hasContent && (!ex.collapsed.has(node.id) || search.forceOpen.has(node.id));
  const children = search.active ? node.children.filter((c) => search.visibleGroups.has(c.id)) : node.children;
  const ledgers = search.active ? node.ledgers.filter((l) => search.visibleLedgers.has(l.id)) : node.ledgers;
  const listId = `${ex.baseId}-in-${node.id}`;
  const open = (kind: "subgroup" | "ledger" | "edit-group") => samePanel(ex.panel, kind, node.id);
  const panelOpen = open("subgroup") || open("ledger") || open("edit-group");

  const nameBlock = (
    <>
      <span aria-hidden="true" className="text-muted-foreground grid size-6 shrink-0 place-items-center">
        {hasContent ? <Icon name={expanded ? "chevron-down" : "chevron-right"} /> : null}
      </span>
      <Icon name="folder" className="text-muted-foreground size-4 shrink-0" />
      <span className="sr-only">Group: </span>
      <span className={cn("font-semibold break-words", !node.isActive && "text-muted-foreground")}>
        <Hit text={node.name} query={ex.query} />
      </span>
    </>
  );

  return (
    <li>
      <div
        className={cn(
          "group/row hover:bg-muted/50 focus-within:bg-muted/50 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-b",
          top && "bg-muted/30",
          ex.canManage ? ROW_GRID_MANAGE : ROW_GRID_VIEW,
        )}
      >
        <div className="flex min-h-11 min-w-0 items-center gap-1 py-1 pr-1 pl-1 text-[13px] md:min-h-10 md:pr-2">
          {hasContent ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={expanded ? listId : undefined}
              onClick={() => ex.toggleGroup(node.id)}
              className="focus-visible:ring-ring flex min-h-9 min-w-0 items-center gap-1 rounded-md pr-1 text-left outline-none focus-visible:ring-2"
            >
              {nameBlock}
            </button>
          ) : (
            <div className="flex min-w-0 items-center gap-1">{nameBlock}</div>
          )}
          {node.isActive ? null : <Badge variant="warning">Inactive</Badge>}
        </div>
        <div
          className={cn(
            "col-span-2 row-start-2 flex items-center gap-2 pr-2 pb-1.5 pl-13 md:contents",
            !top && "max-md:hidden",
          )}
        >
          <div className="md:col-start-2 md:row-start-1">
            <Badge variant="neutral">{node.natureLabel}</Badge>
          </div>
          <p className="text-muted-foreground text-xs whitespace-nowrap tabular-nums md:col-start-3 md:row-start-1 md:text-right">
            {ledgerCountLabel(node.ledgerCount)}
          </p>
        </div>
        {ex.canManage ? (
          <div className="col-start-2 row-start-1 justify-self-end pr-1 md:col-start-4">
            <ActionCluster pinned={panelOpen}>
              {node.isActive ? (
                <IconAction
                  label={`Add sub-group to ${node.name}`}
                  aria-expanded={open("subgroup")}
                  aria-controls={open("subgroup") ? ex.panelId : undefined}
                  onClick={() => ex.togglePanel({ kind: "subgroup", id: node.id })}
                >
                  <FolderPlusIcon />
                </IconAction>
              ) : null}
              {node.isActive ? (
                <IconAction
                  label={`Add ledger to ${node.name}`}
                  aria-expanded={open("ledger")}
                  aria-controls={open("ledger") ? ex.panelId : undefined}
                  onClick={() => ex.togglePanel({ kind: "ledger", id: node.id })}
                >
                  <Icon name="plus" />
                </IconAction>
              ) : null}
              <IconAction
                label={`Edit ${node.name}`}
                aria-expanded={open("edit-group")}
                aria-controls={open("edit-group") ? ex.panelId : undefined}
                onClick={() => ex.togglePanel({ kind: "edit-group", id: node.id })}
              >
                <PencilIcon />
              </IconAction>
              <ActiveToggle action={toggleAction} id={node.id} isActive={node.isActive} name={node.name} />
            </ActionCluster>
          </div>
        ) : null}
      </div>
      {ex.canManage ? <RowMessage state={toggleState} /> : null}
      {open("subgroup") ? (
        <div className="px-2 pt-1 pb-3 sm:px-3">
          <Panel id={ex.panelId} label={`Add a sub-group to ${node.name}`}>
            <NewGroupForm companyId={ex.companyId} parentId={node.id} onClose={ex.closePanel} />
          </Panel>
        </div>
      ) : null}
      {open("ledger") ? (
        <div className="px-2 pt-1 pb-3 sm:px-3">
          <Panel id={ex.panelId} label={`Add a ledger to ${node.name}`}>
            <NewLedgerForm companyId={ex.companyId} defaultGroupId={node.id} onClose={ex.closePanel} />
          </Panel>
        </div>
      ) : null}
      {open("edit-group") ? (
        <div className="px-2 pt-1 pb-3 sm:px-3">
          <Panel id={ex.panelId} label={`Edit ${node.name}`}>
            <EditGroupForm companyId={ex.companyId} groupId={node.id} onClose={ex.closePanel} />
          </Panel>
        </div>
      ) : null}
      {expanded && (children.length > 0 || ledgers.length > 0) ? (
        <ul id={listId} aria-label={`Inside ${node.name}`} className="border-border ml-4 border-l">
          {children.map((child) => (
            <GroupItem key={child.id} node={child} />
          ))}
          {ledgers.map((ledger) => (
            <LedgerItem key={ledger.id} ledger={ledger} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The search box: filters by name or code, keeps the path to every match visible. */
function SearchBox({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <div className="relative w-full sm:w-72">
      <Icon
        name="search"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            onChange("");
          }
        }}
        placeholder="Search by name or code"
        aria-label="Search groups and ledgers"
        autoComplete="off"
        className="h-11 pr-9 pl-9 sm:h-9 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value !== "" ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-md outline-none focus-visible:ring-2 sm:size-7"
        >
          <Icon name="x" />
        </button>
      ) : null}
    </div>
  );
}

export function ChartExplorer({
  roots,
  companyId,
  canManage,
  groupCount,
  ledgerCount,
  inactiveCount,
}: {
  roots: TreeGroup[];
  companyId: string;
  canManage: boolean;
  groupCount: number;
  ledgerCount: number;
  inactiveCount: number;
}) {
  const baseId = useId();
  const panelId = `${baseId}-panel`;
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [panel, setPanel] = useState<PanelState | null>(null);
  const search = useMemo(() => searchChart(roots, query), [roots, query]);
  const collapsible = useMemo(() => collapsibleGroupIds(roots), [roots]);
  const anyCollapsed = collapsible.some((id) => collapsed.has(id));
  const anyExpanded = collapsible.some((id) => !collapsed.has(id));

  const toggleGroup = useCallback((id: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const closePanel = useCallback(() => setPanel(null), []);
  const togglePanel = useCallback((next: PanelState) => {
    setPanel((current) => (samePanel(current, next.kind, "id" in next ? next.id : undefined) ? null : next));
    // A form that opens inside a group needs the group open: it sits between the group's row and what is inside it.
    if ("id" in next && next.kind !== "edit-ledger") {
      setCollapsed((current) => {
        if (!current.has(next.id)) return current;
        const out = new Set(current);
        out.delete(next.id);
        return out;
      });
    }
  }, []);

  const value = useMemo<ExplorerValue>(
    () => ({
      companyId,
      canManage,
      query,
      search,
      collapsed,
      panel,
      baseId,
      panelId,
      toggleGroup,
      togglePanel,
      closePanel,
    }),
    [companyId, canManage, query, search, collapsed, panel, baseId, panelId, toggleGroup, togglePanel, closePanel],
  );

  const shownRoots = search.active ? roots.filter((r) => search.visibleGroups.has(r.id)) : roots;
  const hits = search.hitGroups + search.hitLedgers;
  const summary = [
    `${groupCount} ${groupCount === 1 ? "group" : "groups"}`,
    ledgerCountLabel(ledgerCount),
    ...(inactiveCount > 0 ? [`${inactiveCount} inactive`] : []),
  ].join(" · ");

  return (
    <Explorer value={value}>
      <section aria-labelledby="chart-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h2 id="chart-heading" className="text-[15px] font-semibold">
            Groups and ledgers
          </h2>
          <p className="text-muted-foreground text-[13px] tabular-nums">
            {search.active ? `${hits} ${hits === 1 ? "match" : "matches"} for “${query.trim()}”` : summary}
          </p>
          <p role="status" className="sr-only">
            {search.active
              ? `${search.hitGroups} ${search.hitGroups === 1 ? "group" : "groups"} and ${ledgerCountLabel(search.hitLedgers)} match`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={query} onChange={setQuery} />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 sm:h-9"
              disabled={!anyCollapsed}
              onClick={() => setCollapsed(new Set())}
            >
              <Icon name="chevrons-up-down" />
              Expand all
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 sm:h-9"
              disabled={!anyExpanded}
              onClick={() => setCollapsed(new Set(collapsible))}
            >
              <Icon name="chevrons-up-down" />
              Collapse all
            </Button>
          </div>
          {canManage ? (
            <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
              <Button
                type="button"
                variant="outline"
                className="h-11 sm:h-9"
                aria-expanded={samePanel(panel, "top-group")}
                aria-controls={samePanel(panel, "top-group") ? panelId : undefined}
                onClick={() => togglePanel({ kind: "top-group" })}
              >
                <Icon name="plus" />
                Add a group
              </Button>
              <Button
                type="button"
                className="h-11 sm:h-9"
                aria-expanded={samePanel(panel, "top-ledger")}
                aria-controls={samePanel(panel, "top-ledger") ? panelId : undefined}
                onClick={() => togglePanel({ kind: "top-ledger" })}
              >
                <Icon name="plus" />
                Add a ledger
              </Button>
            </div>
          ) : null}
        </div>

        {samePanel(panel, "top-group") ? (
          <Panel id={panelId} label="Add a top-level group">
            <NewGroupForm companyId={companyId} parentId={null} onClose={closePanel} />
          </Panel>
        ) : null}
        {samePanel(panel, "top-ledger") ? (
          <Panel id={panelId} label="Add a ledger">
            <NewLedgerForm companyId={companyId} defaultGroupId={null} onClose={closePanel} />
          </Panel>
        ) : null}

        <div className="bg-card overflow-hidden rounded-lg border">
          <div
            aria-hidden="true"
            className={cn(
              "bg-muted/60 text-muted-foreground hidden items-center gap-x-2 border-b py-2 pl-10 text-xs font-medium md:grid",
              canManage ? ROW_GRID_MANAGE : ROW_GRID_VIEW,
            )}
          >
            <span>Name</span>
            <span>Class</span>
            <span className="text-right">Ledgers</span>
            {canManage ? <span /> : null}
          </div>
          {shownRoots.length === 0 ? (
            <div className="space-y-3 px-4 py-10 text-center">
              <p className="text-sm font-semibold">No groups or ledgers match “{query.trim()}”.</p>
              <p className="text-muted-foreground text-sm">Check the spelling, or search by a ledger code.</p>
              <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </div>
          ) : (
            <ul aria-label="Groups and ledgers" className="-mb-px">
              {shownRoots.map((node) => (
                <GroupItem key={node.id} node={node} top />
              ))}
            </ul>
          )}
          <p className="text-muted-foreground bg-muted/30 border-t px-3 py-2 text-xs">
            {canManage
              ? "Nothing is ever deleted: deactivate what you no longer use."
              : "You can view the chart; changing it needs permission to manage accounts."}
            {canManage ? (
              <span className="hidden [@media(hover:hover)]:inline">
                {" "}
                Point at a row to see what you can do with it.
              </span>
            ) : null}
          </p>
        </div>
      </section>
    </Explorer>
  );
}
