import { describe, expect, it } from "vitest";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";
import { quickActionGroups } from "./quick-actions";

const COMPANY = "0b8c4a7e-3d52-4f0a-9d63-1f2e3a4b5c6d";
const groups = (permissions: readonly string[]) =>
  quickActionGroups(COMPANY, permissions as Parameters<typeof quickActionGroups>[1]);
const invoiceActions = (permissions: readonly string[]) =>
  groups(permissions)
    .find((g) => g.title === "Invoices")
    ?.actions.map((a) => [a.label, a.href]);

describe("quickActionGroups: invoices", () => {
  it("offers a new sales invoice and a new purchase bill to someone who may create vouchers", () => {
    expect(invoiceActions(PERMISSIONS)).toEqual([
      ["New sales invoice", `/companies/${COMPANY}/invoices/new?kind=sales`],
      ["New purchase bill", `/companies/${COMPANY}/invoices/new?kind=purchase`],
    ]);
    expect(invoiceActions(SYSTEM_ROLES["Data Entry"])).toBeDefined();
  });

  it("offers neither to someone who may only view (a Viewer, an Auditor)", () => {
    expect(invoiceActions(SYSTEM_ROLES.Viewer)).toBeUndefined();
    expect(invoiceActions(SYSTEM_ROLES.Auditor)).toBeUndefined();
    expect(invoiceActions(["vouchers.view"])).toBeUndefined();
  });
});
