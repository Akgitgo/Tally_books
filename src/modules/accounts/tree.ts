/**
 * Chart of accounts: shapes and pure tree helpers (no database, no server-only API, so unit-testable and usable
 * by the page). There is no amount of any kind here: ledgers hold structure only (opening balances are Q-017).
 */
export const NATURES = ["asset", "liability", "income", "expense"] as const;
export type Nature = (typeof NATURES)[number];

/** Plain-English class names for people (the stored words are asset / liability / income / expense). */
export const NATURE_LABELS: Readonly<Record<Nature, string>> = {
  asset: "Assets",
  liability: "Liabilities",
  income: "Income",
  expense: "Expenses",
};

export function isNature(value: unknown): value is Nature {
  return typeof value === "string" && (NATURES as readonly string[]).includes(value);
}

export interface ChartGroup {
  id: string;
  parentId: string | null;
  name: string;
  nature: Nature;
  isActive: boolean;
}

export interface ChartLedger {
  id: string;
  groupId: string;
  name: string;
  code: string | null;
  description: string | null;
  isActive: boolean;
}

export interface GroupNode {
  group: ChartGroup;
  /** Sub-groups, by name. */
  children: GroupNode[];
  /** Ledgers directly in this group, by name. */
  ledgers: ChartLedger[];
}

const byName = (a: { name: string }, b: { name: string }): number =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true });

/**
 * Builds the forest. Top-level groups come in the order Assets, Liabilities, Income, Expenses (then by name);
 * everything below is by name. A group whose parent is missing from the list (cannot happen under the database's
 * constraints) is shown at the top level rather than dropped.
 */
export function buildTree(groups: readonly ChartGroup[], ledgers: readonly ChartLedger[]): GroupNode[] {
  const nodes = new Map<string, GroupNode>();
  for (const group of groups) nodes.set(group.id, { group, children: [], ledgers: [] });
  const roots: GroupNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.group.parentId ? nodes.get(node.group.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  for (const ledger of ledgers) nodes.get(ledger.groupId)?.ledgers.push(ledger);
  const order = (n: GroupNode) => NATURES.indexOf(n.group.nature);
  roots.sort((a, b) => order(a) - order(b) || byName(a.group, b.group));
  const sortDeep = (list: GroupNode[]) => {
    for (const node of list) {
      node.children.sort((a, b) => byName(a.group, b.group));
      node.ledgers.sort(byName);
      sortDeep(node.children);
    }
  };
  sortDeep(roots);
  return roots;
}

/** The groups in the order the tree shows them (parent first, then its sub-groups), for pickers. */
export function flattenTree(roots: readonly GroupNode[]): ChartGroup[] {
  const out: ChartGroup[] = [];
  const walk = (list: readonly GroupNode[]) => {
    for (const node of list) {
      out.push(node.group);
      walk(node.children);
    }
  };
  walk(roots);
  return out;
}

/** "Current Assets / Bank Accounts" for every group id. A depth cap keeps a corrupt cycle from looping forever. */
export function groupPaths(groups: readonly ChartGroup[]): Map<string, string> {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const paths = new Map<string, string>();
  for (const group of groups) {
    const names: string[] = [];
    const seen = new Set<string>();
    let cursor: ChartGroup | undefined = group;
    while (cursor && !seen.has(cursor.id) && names.length < 12) {
      seen.add(cursor.id);
      names.unshift(cursor.name);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    paths.set(group.id, names.join(" / "));
  }
  return paths;
}
