# Khata Grid design system (2026-12-01)

An original, restrained interface for daily accounting work: calm slate surfaces, one deep ledger-blue accent, dense but readable tables, keyboard-first entry. Nothing here copies another product's interface or assets. Tokens live in `src/app/globals.css`; components in `src/components/`. No icon library, no web fonts, no inline styles (the production CSP forbids them), no animation beyond 150 ms colour changes (reduced motion respected).

## 1. Principles
1. **Trust first:** every number is exact (decimal strings, the `Money` module, Indian digit grouping), every status has text (never colour alone), every provisional rule is labelled provisional.
2. **Density with room to breathe:** 14 px text, 13 px table body, 36 px controls and 40 px rows on desktop; 44 px touch targets where fingers are expected.
3. **Keyboard before mouse:** everything reachable and operable by keyboard with a visible focus ring; the entry grid and the Go To palette are built for speed.
4. **One product, two audiences:** a shop owner sees plain words ("To receive", "To pay"); the accountant sees Dr/Cr, groups and vouchers.
5. **Quiet chrome:** a slim top bar, a left sidebar for the company, breadcrumbs, then the page. No decorative cards, gradients or heavy shadows.

## 2. Tokens (colour, type, space)
- **Colour:** semantic tokens only (`bg-background`, `bg-card`, `text-muted-foreground`, `bg-primary`, `border`, `success/warning/info` and their `-soft` pairs, `destructive`), light and dark defined; AA contrast checked by axe on the dashboard (0 violations at 1280 and 360).
- **Type:** system font stack; page title 20 px semibold (`text-xl`), section title 15 px semibold, body 14 px, table 13 px, labels 12-13 px medium, `tabular-nums` and right alignment for every amount.
- **Radius and elevation:** `rounded-lg` panels with a 1 px border; the only shadow is `shadow-xs` on controls.
- **Space:** 4 px scale; page padding 16 px (phone) to 24-32 px (desktop); the company content column is at most 1400 px.

## 3. Components
| Area | Component | Notes |
|---|---|---|
| Foundations | `Icon` (`components/icons.tsx`), `PageContainer`, `PageHeader` | Inline SVG set (about 40 glyphs), decorative by default; PageHeader renders the single `<h1>`, optional back link, description, meta and actions |
| Shell | `components/shell/*` (company sidebar, mobile drawer, breadcrumbs, nav config) | 240 px sticky sidebar from 1024 px, off-canvas drawer below; groups Dashboard / Daily work / Books / Company; items filtered by permission; `aria-current`; breadcrumb trail built from the path (ids never shown) |
| Actions | `Button` (+`buttonVariants`), `Tooltip` | Primary / outline / secondary / ghost / destructive / link; sizes xs-lg; tooltips on icon-only buttons |
| Forms | `Input`, `Select`, `Textarea`, `Field`, `Alert`, `Badge` | One control style; labels bound to inputs; messages are `role="alert"` (errors) or `role="status"` (confirmations) |
| Surfaces | `Card` parts, `EmptyState` | Bordered panels; friendly empty states with a next step |
| Tables | `Table` pieces (`TableWrap`, `Th`, `Td` ...) and the **data-table kit** (`components/ui/data-table`) | `DataTable` (client search, sort, paging), `DataTableView` (server pages), `Toolbar`, `FilterChips`/`ChipFilter`, `SearchBox`, `FilterForm`, `Pagination`/`PaginationBar`, `RowLink`, skeleton and empty states; sort keeps a stable order and compares amounts with `Money`, never floats; scroll wrappers are focusable regions named after the table caption |
| Navigation helpers | Go To palette (`components/command-palette`) | Ctrl+K / Alt+G, permission-aware destinations, listbox semantics |
| Domain patterns | voucher sheet and totals bar, trial-balance tree, party register, chart explorer, dashboard panels | Built from the pieces above inside their feature folders |

## 4. Patterns
- **List page:** `PageHeader` (title, one-line description, primary action) -> `Toolbar` (search, chips, date range, clear) -> table -> `PaginationBar` ("Showing 26-50 of 312"). Server pages keep state in the URL so views are shareable; small tables filter and sort on the client.
- **Entry page (vouchers, opening balances):** a sheet with a header row, a tight grid, a sticky totals bar (Debit total, Credit total, Difference, a status chip with icon and text) and an action bar (primary Save and post, secondary Save draft, quiet destructive Discard). Enter moves along the row, Ctrl+Enter saves, shortcut hints are shown, never required.
- **Report page:** toolbar (period select, dates, presets, Print, Export CSV) -> summary strip (totals and a "Totals agree" chip) -> report table with sticky header and total row; drill-down links on ledger names and voucher numbers; print styles hide the app chrome.
- **Status language:** Draft (amber), Posted (green), Discarded (grey), Reversed / Reversal of N / Replacement (blue or amber), Open / Locked, Provisional (amber badge). The word is always present.
- **Provisional labelling:** anything not approved by a Chartered Accountant carries a compact "Provisional" notice with an info icon; the exact sentences are fixed in the code and the CA register.

## 5. Responsive behaviour
- **360 px:** top bar collapses to icons with tooltips, the sidebar becomes a drawer behind a "Menu" button, tables scroll inside their own wrapper (or switch to stacked rows), summary strips become 2x2, the voucher grid becomes compact cards with the totals bar kept visible. **768 px:** sidebar still in the drawer, tables show more columns. **1024 px and up:** sidebar visible. **1280-1600 px:** two-column dashboard, wide tables. Page-level horizontal overflow is 0 px on all 20 audited screens at 360, 768 and 1280 (screenshots in `docs/ui/after`).

## 6. Accessibility checklist (applied and tested)
Skip link and a second skip link inside the shell; landmarks (banner, `nav` "Company sections", `main`, contentinfo); one `<h1>` per page; labelled controls; `aria-current` on navigation, `aria-sort` on sortable headers, `aria-expanded` on disclosures; tables with captions and `<th scope>`; focus ring on every control; no colour-only status; reduced-motion respected; axe-core showed 0 violations on the dashboard (1280 and 360). **Not yet done:** testing with a screen reader and with browsers other than Edge.

## 7. Rules for contributors
Use tokens and the components above; add a new component only inside your feature folder until two screens need it; never add an inline `style`, an icon or font library, or an external request; money is a decimal string and goes through `Money` / `formatInr`; keep accessible names that browser tests rely on (see `tests/e2e`) or update the test in the same change.
