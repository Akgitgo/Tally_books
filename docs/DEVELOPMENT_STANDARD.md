<!--
Owner-supplied standard, stored verbatim (decision D-019). Mandatory for all development; see CLAUDE.md. Copied from the text the owner pasted on 2026-11-26.
Do not edit the standard below without owner approval. Project-specific interpretation lives in CLAUDE.md and docs/decisions.md.
-->

# VIBE CODING → PRODUCTION-READY SAAS BUILD STANDARD

**Mandatory standard for every application, module, feature, integration and release.**

## 1. PLAN & DESIGN

Before writing code:

- Define the product objective, target users and business problem.
- Define the feature scope, boundaries and acceptance criteria.
- Map the primary user journeys and important alternate journeys.
- Identify edge cases, empty states, loading states, validation errors and failure states.
- Design the application architecture and module boundaries.
- Define database entities, relationships, constraints and indexes.
- Define APIs, request/response contracts and error handling.
- Identify security, privacy, performance and scalability requirements.
- Identify assumptions and unresolved business decisions.
- Document significant architectural and business-rule decisions.

**Rule:** Do not start implementation when a material business or architectural decision remains unresolved. Ask for clarification or document an explicitly approved assumption.

## 2. BUILD

Implementation must follow the approved architecture.

### Frontend
- Responsive across desktop, tablet and mobile.
- Consistent design system and reusable components.
- Accessible forms, navigation, keyboard interactions and feedback.
- Proper loading, empty, success and error states.
- Client-side validation for usability, backed by server-side validation.

### Backend
- Business rules must be enforced on the server.
- Validate every input and never trust client-supplied permissions, ownership or company IDs.
- Keep business logic separate from UI components.
- Use clear module boundaries and reusable domain services.
- Handle errors explicitly; never silently swallow failures.

### Database
- Design robust schemas with appropriate constraints, indexes and relationships.
- Use migrations for all schema changes.
- Protect data integrity at the database level wherever possible.
- Use transactions for operations that must succeed or fail together.
- Prevent duplicate operations and race conditions.
- Preserve audit history for important business actions.
- Use exact decimal arithmetic for financial values.

### Authentication and authorization
- Secure authentication and session handling.
- Enforce authorization on every protected server operation.
- Implement company/tenant isolation.
- Apply least-privilege access.
- Test that one tenant cannot access another tenant's data.

### Integrations
- Store credentials securely.
- Validate external API responses.
- Handle timeouts, retries, rate limits and partial failures.
- Make integrations idempotent where appropriate.
- Log failures without exposing secrets or sensitive information.

## 3. SECURE & STRENGTHEN

Before a feature is considered complete:

- Apply secure defaults and least-privilege access.
- Keep secrets out of source code, browser bundles and logs.
- Validate and sanitize untrusted input.
- Protect against common web application vulnerabilities.
- Add rate limiting and abuse protection where appropriate.
- Apply intentional caching with correct invalidation and tenant isolation.
- Implement structured logging and error monitoring.
- Avoid logging passwords, tokens, financial secrets or unnecessary personal data.
- Define backup and recovery procedures.
- Test backup restoration, not just backup creation.
- Review data retention, privacy and deletion requirements.
- Identify performance bottlenecks and resource limits.

## 4. TEST, SHIP & MAINTAIN

### Testing
- Unit tests for business rules and calculations.
- Integration tests for APIs, database operations and external services.
- End-to-end tests for critical user journeys.
- Negative tests for invalid input, permissions and failure scenarios.
- Regression tests for previously fixed defects.
- Manual QA for usability and responsive behaviour.
- Performance tests for important high-volume operations.

### Release engineering
- Use Git with meaningful commits and reviewed changes.
- Maintain separate development, staging and production environments.
- Use automated CI checks for linting, formatting, type checking and tests.
- Apply database migrations through a controlled release process.
- Use HTTPS/TLS and secure production configuration.
- Document deployment, rollback and recovery procedures.
- Never deploy untested changes directly to production.

### Maintenance
- Monitor application errors, availability and performance.
- Track dependencies and security vulnerabilities.
- Maintain technical and user documentation.
- Document known limitations and operational procedures.
- Plan for upgrades, backups, recovery and ongoing support.

## 5. DEFINITION OF DONE

A feature is not complete merely because it works on the developer's machine.

Every feature must satisfy all applicable checks:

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

## 6. PRODUCTION RELEASE CHECKLIST

Before a production release, verify:

- [ ] A new user can complete the primary business task.
- [ ] Users cannot access data or actions outside their permissions.
- [ ] Critical business calculations and workflows are tested.
- [ ] Failure and recovery paths have been tested.
- [ ] Database migrations and rollback strategy are documented.
- [ ] Backups exist and restoration has been tested.
- [ ] Production secrets and environment variables are secured.
- [ ] Application errors and performance are monitored.
- [ ] Deployment and recovery instructions are documented.
- [ ] Outstanding risks are explicitly accepted by the owner.

## 7. CLAUDE CODE WORKING RULES

Claude Code must:

1. Inspect the existing repository before changing files.
2. Read the project's README, context, architecture, technology, database, roadmap and CLAUDE instructions before significant changes.
3. Follow the approved architecture and business rules.
4. Propose a plan before substantial implementation.
5. Ask before making material assumptions or changing approved decisions.
6. Work in small, reviewable, tested increments.
7. Avoid unnecessary dependencies and infrastructure.
8. Never delete or overwrite important existing work without approval.
9. Run relevant tests and report the actual results.
10. Never claim a test, deployment, backup or security check passed unless it was actually performed.
11. Summarise changed files, migrations, tests, risks and remaining work.
12. Update documentation and the decision log whenever architecture, schema or business rules change.

## FINAL PRINCIPLE

**Plan properly. Build incrementally. Secure by design. Test the actual behaviour. Verify before release. Maintain continuously.**

Production readiness must be demonstrated through evidence, not claimed because AI-generated code compiles or appears to work.
