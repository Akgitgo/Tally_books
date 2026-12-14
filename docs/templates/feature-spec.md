# Feature Spec — <name> (Phase <n>)

> Copy to `docs/features/<phase>-<name>.md` and complete **before** implementation (build standard §1). Mark unresolved items as `Q-xxx`; implementation starts only when none that matter remain open (or an assumption is explicitly approved and recorded in `docs/decisions.md`).

**Status:** Draft | Approved by owner on <date>
**Related:** invariants `INV-xx` · decisions `D-xxx` · questions `Q-xxx`

## 1. Objective, users, problem
## 2. Scope / out of scope
## 3. Acceptance criteria (testable, numbered `AC-1…`)
## 4. User journeys
Primary · alternate · error/recovery.
## 5. UI states
Loading · empty · success · validation error · permission denied · failure · responsive (desktop/tablet/mobile) · accessibility (keyboard, labels, focus, contrast).
## 6. Data model
Entities · relationships · constraints (DB-enforced) · indexes · RLS/tenancy · migration plan · audit events.
## 7. API / actions contract
Inputs (Zod) · outputs · error codes · idempotency · authorization (permission strings) · rate limits.
## 8. Business rules & calculations
Written rules with worked numeric examples (exact decimals), rounding per policy (Q-006). Rules needing CA validation are flagged and attached with the CA-approved wording.
## 9. Security & privacy review
Threats (tenant isolation, injection, abuse), data classification, logging/redaction, retention/deletion, caching and tenant isolation.
## 10. Performance & scalability
Expected volumes (Q-011), hot queries, limits.
## 11. Test plan (mapped to ACs and INVs)
Unit · property · DB integration (real Postgres) · negative/permission · tenant-isolation · regression · E2E · manual QA (usability/responsive) · performance.
## 12. Observability
Logs (structured, redacted), metrics/alerts, error monitoring.
## 13. Rollout & rollback
Migration order · feature flags · rollback/forward-fix · docs to update.
## 14. Known gaps & limitations
(Also record any risk that needs the owner's explicit acceptance → `docs/decisions.md` Part D.)
## 15. Definition of Done — verbatim from docs/DEVELOPMENT_STANDARD.md §5
A feature is not complete merely because it works on the developer's machine. Every feature must satisfy all applicable checks. **Tick a box only with evidence** (command output, CI link, test name, file/line) written next to it; an `N/A` needs a one-line reason.

- [ ] Business requirements and acceptance criteria are documented.
- [ ] Architecture and data model are approved.
- [ ] Server-side validation and business rules are implemented.
- [ ] Authentication, authorization and tenant isolation are enforced.
- [ ] Database constraints and migrations are in place.
- [ ] Loading, empty, success and error states are handled.
- [ ] Unit and integration tests are written and executed.
- [ ] Critical end-to-end journeys are tested.
- [ ] Security and privacy implications are reviewed.
- [ ] Responsive behaviour and accessibility are checked.
- [ ] Logging and monitoring are appropriate.
- [ ] Documentation is updated.
- [ ] Linting, type checking and relevant test suites pass.
- [ ] Known gaps and limitations are recorded.

## 16. Evidence (filled at completion)
Test run output/links · CI run · migration applied from scratch · manual QA notes · who approved the spec and when.
