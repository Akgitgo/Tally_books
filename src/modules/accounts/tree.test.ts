import { describe, expect, it } from "vitest";
import { buildTree, flattenTree, groupPaths, isNature, type ChartGroup, type ChartLedger } from "./tree";

const g = (
  id: string,
  name: string,
  parentId: string | null,
  nature: ChartGroup["nature"],
  isActive = true,
): ChartGroup => ({
  id,
  parentId,
  name,
  nature,
  isActive,
});
const l = (id: string, groupId: string, name: string): ChartLedger => ({
  id,
  groupId,
  name,
  code: null,
  description: null,
  isActive: true,
});

const groups: ChartGroup[] = [
  g("exp", "Direct Expenses", null, "expense"),
  g("ca", "Current Assets", null, "asset"),
  g("cl", "Current Liabilities", null, "liability"),
  g("inc", "Sales Accounts", null, "income"),
  g("bank", "Bank Accounts", "ca", "asset"),
  g("cash", "Cash-in-hand", "ca", "asset"),
  g("fa", "Fixed Assets", null, "asset"),
];

describe("buildTree", () => {
  it("orders top-level groups by class (assets, liabilities, income, expenses) then name, and children by name", () => {
    const tree = buildTree(groups, []);
    expect(tree.map((n) => n.group.name)).toEqual([
      "Current Assets",
      "Fixed Assets",
      "Current Liabilities",
      "Sales Accounts",
      "Direct Expenses",
    ]);
    expect(tree[0]!.children.map((n) => n.group.name)).toEqual(["Bank Accounts", "Cash-in-hand"]);
  });

  it("puts each ledger under its group, sorted by name ignoring case", () => {
    const tree = buildTree(groups, [l("1", "bank", "hdfc"), l("2", "bank", "Axis"), l("3", "ca", "Petty cash")]);
    const bank = tree[0]!.children[0]!;
    expect(bank.ledgers.map((x) => x.name)).toEqual(["Axis", "hdfc"]);
    expect(tree[0]!.ledgers.map((x) => x.name)).toEqual(["Petty cash"]);
  });

  it("shows a group whose parent is missing at the top level instead of dropping it, and ignores orphan ledgers", () => {
    const tree = buildTree([g("a", "Orphan", "gone", "asset")], [l("1", "nowhere", "Lost")]);
    expect(tree.map((n) => n.group.name)).toEqual(["Orphan"]);
    expect(tree[0]!.ledgers).toEqual([]);
  });

  it("does not loop on a corrupt self-parent", () => {
    expect(buildTree([g("a", "Self", "a", "asset")], []).map((n) => n.group.id)).toEqual(["a"]);
  });
});

describe("flattenTree and groupPaths", () => {
  it("lists parents before their sub-groups, in the order the tree shows them", () => {
    expect(flattenTree(buildTree(groups, [])).map((x) => x.name)).toEqual([
      "Current Assets",
      "Bank Accounts",
      "Cash-in-hand",
      "Fixed Assets",
      "Current Liabilities",
      "Sales Accounts",
      "Direct Expenses",
    ]);
  });

  it("builds the path with ' / '", () => {
    const paths = groupPaths(groups);
    expect(paths.get("bank")).toBe("Current Assets / Bank Accounts");
    expect(paths.get("ca")).toBe("Current Assets");
  });

  it("stops at a corrupt cycle", () => {
    const paths = groupPaths([g("a", "A", "b", "asset"), g("b", "B", "a", "asset")]);
    expect(paths.get("a")).toBe("B / A");
  });
});

describe("isNature", () => {
  it("accepts only the four classes", () => {
    expect(["asset", "liability", "income", "expense"].every(isNature)).toBe(true);
    expect([isNature("Asset"), isNature("equity"), isNature(null), isNature(1)]).toEqual([false, false, false, false]);
  });
});
