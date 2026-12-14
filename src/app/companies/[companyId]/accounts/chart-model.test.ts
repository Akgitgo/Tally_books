import { describe, expect, it } from "vitest";
import {
  collapsibleGroupIds,
  descendantIds,
  groupChoices,
  ledgerCountLabel,
  searchChart,
  splitAtMatch,
  toTreeGroups,
  type GroupOption,
  type TreeGroup,
} from "./chart-model";

const o = (id: string, parentId: string | null, nature: string, isActive = true): GroupOption => ({
  id,
  parentId,
  name: id,
  nature,
  isActive,
  label: id,
});

// a (asset) > b > c ; a > d ; x (liability) ; y (asset, inactive)
const groups = [
  o("a", null, "asset"),
  o("b", "a", "asset"),
  o("c", "b", "asset"),
  o("d", "a", "asset"),
  o("x", null, "liability"),
  o("y", null, "asset", false),
];

describe("descendantIds", () => {
  it("finds every level below a group, not the group itself", () => {
    expect([...descendantIds(groups, "a")].sort()).toEqual(["b", "c", "d"]);
    expect([...descendantIds(groups, "b")]).toEqual(["c"]);
    expect(descendantIds(groups, "c").size).toBe(0);
  });

  it("terminates on a corrupt cycle", () => {
    const cyc = [o("p", "q", "asset"), o("q", "p", "asset")];
    expect([...descendantIds(cyc, "p")]).toEqual(["q"]);
  });
});

describe("groupChoices", () => {
  it("lists only active groups, in the given order", () => {
    expect(groupChoices(groups).map((g) => g.id)).toEqual(["a", "b", "c", "d", "x"]);
  });

  it("can restrict to one class and leave out a group and everything below it (a move must not create a cycle)", () => {
    const exclude = new Set(["b", ...descendantIds(groups, "b")]);
    expect(groupChoices(groups, { nature: "asset", exclude }).map((g) => g.id)).toEqual(["a", "d"]);
  });

  it("keeps the current choice even when it is inactive, so an unrelated edit does not move the item", () => {
    expect(groupChoices(groups, { nature: "asset", keep: "y" }).map((g) => g.id)).toEqual(["a", "b", "c", "d", "y"]);
  });
});

// Assets > Current Assets > (Bank Accounts > [HDFC Current BANK-01], Cash-in-hand > [Cash CASH]) ; Expenses > Rent (empty)
const tree: TreeGroup[] = toTreeGroups(
  [
    {
      group: { id: "ca", parentId: null, name: "Current Assets", nature: "asset", isActive: true },
      ledgers: [],
      children: [
        {
          group: { id: "bank", parentId: "ca", name: "Bank Accounts", nature: "asset", isActive: true },
          children: [],
          ledgers: [
            { id: "l1", groupId: "bank", name: "HDFC Current", code: "BANK-01", description: null, isActive: true },
          ],
        },
        {
          group: { id: "cash", parentId: "ca", name: "Cash-in-hand", nature: "asset", isActive: true },
          children: [],
          ledgers: [{ id: "l2", groupId: "cash", name: "Cash", code: "CASH", description: "Till", isActive: false }],
        },
      ],
    },
    {
      group: { id: "rent", parentId: null, name: "Rent", nature: "expense", isActive: true },
      children: [],
      ledgers: [],
    },
  ],
  { asset: "Assets", expense: "Expenses" },
);

describe("toTreeGroups", () => {
  it("adds the class label and counts the ledgers of a group and everything below it", () => {
    expect(tree[0]?.natureLabel).toBe("Assets");
    expect(tree[0]?.ledgerCount).toBe(2);
    expect(tree[0]?.children.map((c) => c.ledgerCount)).toEqual([1, 1]);
    expect(tree[1]?.ledgerCount).toBe(0);
  });
  it("lists the groups that have something inside, for Collapse all", () => {
    expect(collapsibleGroupIds(tree)).toEqual(["ca", "bank", "cash"]);
  });
});

describe("ledgerCountLabel", () => {
  it("is singular for one", () => {
    expect(ledgerCountLabel(0)).toBe("0 ledgers");
    expect(ledgerCountLabel(1)).toBe("1 ledger");
    expect(ledgerCountLabel(26)).toBe("26 ledgers");
  });
});

describe("searchChart", () => {
  it("does nothing for an empty or blank query", () => {
    expect(searchChart(tree, "").active).toBe(false);
    expect(searchChart(tree, "   ").active).toBe(false);
  });

  it("keeps the path to a matching ledger: its group and the groups above, and opens them", () => {
    const result = searchChart(tree, "hdfc");
    expect(result.active).toBe(true);
    expect([...result.visibleGroups].sort()).toEqual(["bank", "ca"]);
    expect([...result.visibleLedgers]).toEqual(["l1"]);
    expect([...result.forceOpen].sort()).toEqual(["bank", "ca"]);
    expect(result.hitLedgers).toBe(1);
    expect(result.hitGroups).toBe(0);
  });

  it("matches a ledger by its code, ignoring case", () => {
    const result = searchChart(tree, "bank-01");
    expect([...result.visibleLedgers]).toEqual(["l1"]);
  });

  it("shows everything inside a group that matches, without forcing it open", () => {
    const result = searchChart(tree, "current assets");
    expect([...result.visibleGroups].sort()).toEqual(["bank", "ca", "cash"]);
    expect([...result.visibleLedgers].sort()).toEqual(["l1", "l2"]);
    expect(result.forceOpen.size).toBe(0);
    expect(result.hitGroups).toBe(1);
  });

  it("shows nothing when nothing matches", () => {
    const result = searchChart(tree, "zzz");
    expect(result.visibleGroups.size).toBe(0);
    expect(result.visibleLedgers.size).toBe(0);
  });
});

describe("splitAtMatch", () => {
  it("splits around the first occurrence, keeping the original capitals", () => {
    expect(splitAtMatch("HDFC Current", "cur")).toEqual({ before: "HDFC ", match: "Cur", after: "rent" });
    expect(splitAtMatch("Cash", "")).toBeNull();
    expect(splitAtMatch("Cash", "bank")).toBeNull();
  });
});
