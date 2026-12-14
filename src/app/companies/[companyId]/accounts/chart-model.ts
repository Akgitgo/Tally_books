import type { FormState } from "../../_components/form-ui";

/**
 * Plain, client-safe shapes and helpers for the chart-of-accounts screens. The page (a Server Component) computes
 * these from the module's data and passes them down as props; nothing here touches the server or a database.
 */

/** A group as the pickers need it: `label` is its path, e.g. "Current Assets / Bank Accounts". */
export interface GroupOption {
  id: string;
  parentId: string | null;
  name: string;
  nature: string;
  isActive: boolean;
  label: string;
}

export interface NatureOption {
  value: string;
  label: string;
}

/** A form's result. `values` echoes what was typed after a refusal, so a mistake does not lose the person's input. */
export interface ChartFormState extends FormState {
  values?: Record<string, string>;
}
export const INITIAL_CHART_FORM: ChartFormState = { error: null };

/** Ids of everything below `rootId` (not including it). Safe against a corrupt cycle. */
export function descendantIds(groups: readonly Pick<GroupOption, "id" | "parentId">[], rootId: string): Set<string> {
  const found = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const g of groups) {
      if (g.parentId === current && !found.has(g.id) && g.id !== rootId) {
        found.add(g.id);
        queue.push(g.id);
      }
    }
  }
  return found;
}

/**
 * The groups a person may pick as "where does this belong?": active ones only (in the order given, which is tree
 * order), optionally only one class and without some ids. `keep` is the current choice of the thing being edited: it
 * stays in the list even when inactive, so saving an unrelated change never silently moves it.
 */
export function groupChoices(
  groups: readonly GroupOption[],
  options: { nature?: string | null; exclude?: ReadonlySet<string>; keep?: string | null } = {},
): GroupOption[] {
  return groups.filter(
    (g) =>
      (g.isActive || g.id === options.keep) &&
      (options.nature == null || g.nature === options.nature) &&
      !options.exclude?.has(g.id),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The explorer: a serialisable tree for the client, and the search over it. Pure helpers (unit-tested), no amounts.
// ---------------------------------------------------------------------------------------------------------------------

export interface TreeLedger {
  id: string;
  groupId: string;
  name: string;
  code: string | null;
  description: string | null;
  isActive: boolean;
}

/** A group with everything the explorer shows, in plain serialisable data (the page builds it once on the server). */
export interface TreeGroup {
  id: string;
  parentId: string | null;
  name: string;
  nature: string;
  /** Plain-English class name: Assets, Liabilities, Income, Expenses. */
  natureLabel: string;
  isActive: boolean;
  /** Ledgers in this group and in every group below it (active and inactive). */
  ledgerCount: number;
  children: TreeGroup[];
  ledgers: TreeLedger[];
}

/** The shape of the module's `GroupNode`, spelled out so this file needs no server import. */
interface GroupNodeLike {
  group: { id: string; parentId: string | null; name: string; nature: string; isActive: boolean };
  children: readonly GroupNodeLike[];
  ledgers: readonly TreeLedger[];
}

export function toTreeGroups(nodes: readonly GroupNodeLike[], labels: Readonly<Record<string, string>>): TreeGroup[] {
  return nodes.map((node) => {
    const children = toTreeGroups(node.children, labels);
    let ledgerCount = node.ledgers.length;
    for (const child of children) ledgerCount += child.ledgerCount;
    return {
      id: node.group.id,
      parentId: node.group.parentId,
      name: node.group.name,
      nature: node.group.nature,
      natureLabel: labels[node.group.nature] ?? node.group.nature,
      isActive: node.group.isActive,
      ledgerCount,
      children,
      ledgers: node.ledgers.map((l) => ({
        id: l.id,
        groupId: l.groupId,
        name: l.name,
        code: l.code,
        description: l.description,
        isActive: l.isActive,
      })),
    };
  });
}

/** Ids of the groups that have something inside (a sub-group or a ledger): the ones that can be collapsed. */
export function collapsibleGroupIds(roots: readonly TreeGroup[]): string[] {
  const ids: string[] = [];
  const walk = (list: readonly TreeGroup[]) => {
    for (const g of list) {
      if (g.children.length > 0 || g.ledgers.length > 0) ids.push(g.id);
      walk(g.children);
    }
  };
  walk(roots);
  return ids;
}

export interface ChartSearch {
  /** False for an empty query: nothing is filtered and the other fields are empty. */
  active: boolean;
  /** Groups to show: a hit, something below a hit, or the path down to a hit. */
  visibleGroups: ReadonlySet<string>;
  visibleLedgers: ReadonlySet<string>;
  /** Groups with a hit somewhere below them: they stay open so the path to the hit is visible. */
  forceOpen: ReadonlySet<string>;
  hitGroups: number;
  hitLedgers: number;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();
export const NO_SEARCH: ChartSearch = {
  active: false,
  visibleGroups: EMPTY_IDS,
  visibleLedgers: EMPTY_IDS,
  forceOpen: EMPTY_IDS,
  hitGroups: 0,
  hitLedgers: 0,
};

const contains = (value: string | null, needle: string): boolean =>
  value !== null && value.toLowerCase().includes(needle);

/**
 * Filters the tree by name or code (case-insensitive). A group that matches shows everything inside it; a ledger that
 * matches shows with every group above it, so the path to it is always visible.
 */
export function searchChart(roots: readonly TreeGroup[], rawQuery: string): ChartSearch {
  const needle = rawQuery.trim().toLowerCase();
  if (needle === "") return NO_SEARCH;
  const visibleGroups = new Set<string>();
  const visibleLedgers = new Set<string>();
  const forceOpen = new Set<string>();
  let hitGroups = 0;
  let hitLedgers = 0;

  /** Returns whether the group has a hit strictly below it. */
  const visit = (group: TreeGroup, inheritedShow: boolean): { visible: boolean; hitBelow: boolean } => {
    const hit = contains(group.name, needle);
    if (hit) hitGroups += 1;
    const show = inheritedShow || hit;
    let visible = show;
    let hitBelow = false;
    for (const child of group.children) {
      const result = visit(child, show);
      if (result.visible) visible = true;
      if (result.hitBelow || contains(child.name, needle)) hitBelow = true;
    }
    for (const ledger of group.ledgers) {
      const ledgerHit = contains(ledger.name, needle) || contains(ledger.code, needle);
      if (ledgerHit) {
        hitLedgers += 1;
        hitBelow = true;
      }
      if (show || ledgerHit) {
        visible = true;
        visibleLedgers.add(ledger.id);
      }
    }
    if (visible) visibleGroups.add(group.id);
    if (hitBelow) forceOpen.add(group.id);
    return { visible, hitBelow };
  };
  for (const root of roots) visit(root, false);
  return { active: true, visibleGroups, visibleLedgers, forceOpen, hitGroups, hitLedgers };
}

/** Splits `text` around the first (case-insensitive) occurrence of `query`, for highlighting; `null` when absent. */
export function splitAtMatch(text: string, query: string): { before: string; match: string; after: string } | null {
  const needle = query.trim().toLowerCase();
  if (needle === "") return null;
  const lower = text.toLowerCase();
  if (lower.length !== text.length) return null; // a few characters change length when lower-cased: skip the highlight
  const at = lower.indexOf(needle);
  if (at < 0) return null;
  return {
    before: text.slice(0, at),
    match: text.slice(at, at + needle.length),
    after: text.slice(at + needle.length),
  };
}

/** "3 ledgers", "1 ledger". */
export function ledgerCountLabel(count: number): string {
  return `${count} ${count === 1 ? "ledger" : "ledgers"}`;
}
