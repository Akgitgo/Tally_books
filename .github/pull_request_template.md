## What changed and why

<!-- One logical change. Link the feature spec or decision (D-xxx / Q-xxx). -->

## Evidence (paste real output — never claim a result that was not run)

- [ ] `pnpm verify` is green locally — format, lint, typecheck, unit tests, database tests, build, bundle scan
- [ ] CI is green on this PR (**GitHub cannot enforce this on a private Free repository: do not merge on red**)
- Migrations: <!-- none | file names; applied from an empty database; `pnpm db:drift` clean -->
- Tests added or changed and their results: <!-- counts -->

## Definition of Done (docs/DEVELOPMENT_STANDARD.md §5 — tick with evidence, not by habit)

- [ ] Tenant isolation: every tenant-scoped operation goes through `withTenant()` / `withUser()`; no `company_id` or `user_id` taken from the request as proof
- [ ] No floating point for money or quantity; money columns use `app.money_amount`
- [ ] Posted data is never edited in place (reversal + replacement)
- [ ] No secret, token, personal or financial payload is logged or sent to the browser; no `NEXT_PUBLIC_*` secret
- [ ] New table: RLS enabled **and forced**, policies reviewed, least-privilege grants, catalog tests updated
- [ ] Docs and the decision log are updated when architecture, schema or business rules changed

## Risks, what was NOT verified, open questions

<!-- Be explicit. Accounting/GST rules that are not specified are raised as a Q-xxx, never invented. -->
