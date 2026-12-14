# SD-02 — tenant context and a compromised application: threat model, review, residual risk

> Status: **OPEN. Not accepted by the owner. Not resolved.** Decision record: D-044. Tests: `tests/db/adversarial.test.ts`, `tests/db/isolation-matrix.test.ts`, `tests/db/permission-matrix.test.ts`. This document updates [security-design-review.md](security-design-review.md) §2 with what Phase 1A actually built and measured.

## 1. The statement we can honestly make
Row-level security driven by `app.user_id` / `app.company_id` is **defence in depth against application mistakes** (a missing filter, a wrong id, a missing context). It is **not** a boundary against code that can run arbitrary SQL as the application's database role. Anything able to run SQL as `app_runtime` — SQL injection, a compromised server or dependency, a leaked `DATABASE_URL`, a malicious insider with the credential — can set the context to **any** user and **any** company. We do not claim otherwise anywhere, and a test pins it (`tests/db/adversarial.test.ts`, part 1).

## 2. What remains possible if the application server is compromised (measured)
| Capability | Possible? | Evidence |
|---|---|---|
| Read any tenant's data that the claimed user could read (members, FYs, audit log, invitations list) | **Yes** — set the context to that user/company | adversarial §1 |
| Perform, through the reviewed functions, anything the claimed user is permitted to do (an Owner claim can invite an attacker as Admin, create roles, create/lock years, suspend members) | **Yes** | adversarial §1 |
| Re-target a transaction mid-way with an injected `set_config()` | **Yes** | adversarial §1 |
| Remove or change the role's own timeouts (`ALTER ROLE app_runtime SET statement_timeout = 0`) | **Yes** (any role may change its own defaults) — a denial-of-service lever, not a data lever | adversarial §1 |
| Obtain a real user's session/identity beyond what is in memory | n/a (the attacker already holds the server's secrets and any in-flight user tokens) | — |
| Exfiltrate data over the network | Through the application server itself, yes. **Through the database host via extensions** — closed on local/CI, **unverified on the hosted project (SD-13)** | D-045 |

## 3. What remains impossible (the actual protection — least privilege)
| Attack | Why it fails | Test |
|---|---|---|
| Exceed the permissions of the claimed user (a forged Viewer creating years or roles; an Admin minting an Owner or demoting one) | every write function re-checks the permission **in the database** and applies the subset rule | adversarial §2 |
| Write any authorisation, FY, invitation, company, user-status or audit table directly | `app_runtime` holds **no** DML on them (only SELECT, and INSERT of its own `users` row, UPDATE of its own `full_name`) | adversarial §2, roles-and-grants |
| Edit, delete or truncate the audit log | no privilege; append-only trigger for every role incl. owner and superuser sessions | audit |
| Forge an audit row | no INSERT; only `record_audit_event`, which validates and records the **real login role** (`db_role`) beside the claimed actor | audit, adversarial §1 |
| Read an invitation's redemption hash | column-level SELECT excludes `token_hash`; the hash is never in audit images | invitations, audit |
| Read `auth.*`, `vault`, `app_meta`, password hashes | no privileges | adversarial §2, roles-and-grants |
| Take the owner/definer/superuser role, disable triggers or RLS, change privileged settings, create objects/roles/schemas, run `COPY ... PROGRAM` | no membership, not superuser, not owner, `NOBYPASSRLS` | adversarial §2 (also on a **real** `app_runtime` connection) |
| Shadow our definer functions through `search_path` | every definer function sets an empty `search_path` and schema-qualifies everything; catalog test | roles-and-grants |
| Create extensions (outbound HTTP, scheduled jobs) | local/CI: closed by configuration (SD-13) | extensions-sd13 |
| Learn that a name/label exists in another tenant through an error | uniqueness is per company; errors are generic tokens | adversarial §2 |

## 4. Review of roles, application access and query boundaries (Phase 1A)
- **Roles:** `app_owner` (migrations only, never at runtime), `app_runtime` (the application), `app_definer` (NOLOGIN; owns exactly the 15 reviewed functions; holds only the table privileges they need, column-level for UPDATE; no DELETE/TRUNCATE; cannot touch system roles).
- **Application access:** one door, `withUser()` / `withTenant()`, runtime-branded `VerifiedUser`, membership re-verified in the database inside the same transaction; `set_config` appears in exactly one file (structural test); Prisma is private to `src/lib/db` (lint + structural test).
- **Query boundaries:** tagged-template (parameterised) raw SQL only; `$queryRawUnsafe`/`$executeRawUnsafe` are lint errors; every definer function takes **typed** arguments and uses no dynamic SQL (catalog test); the module code never builds SQL from strings.
- **New in 1A:** the write path moved from "seed only" to 13 definer functions — each a place a compromised app can act *as a claimed user*. That is why each re-checks the permission and refuses escalation inside the database, and why every one of them is audited with the real login role.

## 5. Options to remove the "claim any user" capability (not adopted; for the pre-production decision)
1. **DB-side verification of the user's own JWT** (security-design-review §2.4 option B): the application passes the user's access token into the transaction and a database function verifies its signature and derives `sub`. A compromised app could then act only as users whose **live tokens it can see**, not as arbitrary users. Needs: asymmetric signing keys on the Auth project (**unverified for the hosted project**), a verification routine in the database (pgcrypto is installed; ES256/RS256 in pure SQL is non-trivial; an HS256 variant would put the JWT secret in the database), and replay/expiry handling. Highest value for the cost; **recommended to prototype before launch**.
2. Per-tenant database roles — heavy operationally for many small companies.
3. Keep the guardrail and the least-privilege matrix (current), with detection (audit `db_role`, DB connection logging, network restrictions on the hosted project — **unverified**).

## 6. Decision still needed from the owner (not taken by the assistant)
Accept the residual risk **in writing** (decisions.md Part D) for a defined scope, **or** commission option 1 before launch. The assistant has not marked SD-02 accepted, harmless or resolved, and **does not consider "documented" to be a production-ready posture**: production needs either the owner's explicit acceptance with a review date, or the stronger mechanism.
