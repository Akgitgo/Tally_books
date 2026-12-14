# SD-02 — database-side verification of the user's own token: architecture, implications, cost

> Status: **implemented for the legacy HS256 secret and ENABLED on the local/CI stack (D-047); not enabled anywhere hosted; SD-02 is still OPEN and NOT accepted.** It shrinks what a compromised application can do; it does not remove the residual risk. Companion to [sd-02-compromised-application.md](sd-02-compromised-application.md).

## 1. The problem it addresses
Until now the database trusted a session variable (`app.user_id`) that the application sets. Anything able to run SQL as `app_runtime` (SQL injection, a compromised server, a leaked `DATABASE_URL`) could set it to **any** user. The permission checks inside the database functions then ran *as that user*.

## 2. Architecture
```
browser ──cookie──▶ Server Action / page
                      │ 1. getUser(token) at the Auth server: authentic AND not revoked (D-034)
                      │ 2. withUser()/withTenant(): ONE transaction; set_config(…, true):
                      │        app.jwt      = the user's OWN access token      ← the new input
                      │        app.user_id  = user id                          ← ignored in strong mode
                      ▼
 PostgreSQL:  app.current_user_id()  [SECURITY DEFINER, owner app_definer, empty search_path]
                1. mode = verified_hs256?  (table app.auth_settings, unreadable by app_runtime)
                2. app.verified_claims(): token shape → header alg = HS256 only → HMAC-SHA256 recomputed with the key pads
                   (stored as K⊕ipad / K⊕opad, never as readable text) → digests compared → exp > now → aud =
                   'authenticated' → role = 'authenticated' → not anonymous → sub is a UUID. ANY defect → NULL.
                3. user id := verified `sub`;  assurance level := verified `aal`
              every RLS policy, is_member(), has_permission(), every write function, and the audit actor use that id
```
Operations: `scripts/db/configure-identity.mjs` (`pnpm db:identity`) runs as `app_owner` and calls `app.configure_identity(mode, secret)`; the secret comes from the git-ignored `infra/local/.env` locally and is never in git, in a migration, in Vercel, or in the audit log.

## 3. What it changes
| Attack by code running as `app_runtime` | Before (trusted context) | Now (strong mode) |
|---|---|---|
| Claim any user by setting `app.user_id` | works | **ignored**; no valid token = no identity |
| Forge a token (wrong secret, `alg:none`, other algorithm, tampered payload/signature, expired, wrong audience/role, anonymous, non-UUID subject, oversize) | n/a | **no identity** (38 tests) |
| Read the key material | n/a | no grant, no policy; `app_runtime` cannot call the verifier or `configure_identity` |
| Act as a user whose **live** token it has seen | works | **still works** until the token expires (≤ 1 h by default) |
| Replay a token that was **revoked** but has not expired | n/a | **still works** — the database cannot see Auth |
| Choose the company | membership still verified per user | same (the verified user must be a member) |

**Net effect:** from "any user, any time" to "only users whose valid tokens it can obtain, for the token's remaining life". For a *read-only SQL injection* (no access to other users' tokens) the strong mode closes cross-tenant reads completely.

## 4. MFA in the database (D-048)
The verified `aal` claim lets the database enforce two-step verification itself: a role with an administrative permission (`members.manage`, `roles.manage`, `fy.unlock` — Owner, Admin and any custom role holding one) has **no permission at all** unless the verified token says `aal2` (`has_permission()` and therefore every policy and write function). The application additionally redirects to `/account/mfa`. In trusted-context mode the database cannot see `aal`, so only the application enforces it.

## 5. Security implications (so the owner can judge)
- **Key custody.** The HS256 secret is *already* held by the Auth service and visible in the Supabase dashboard; it is now also stored in the database (as HMAC pads, equivalent to the secret). Whoever can read the table (superuser, the platform operator) or a **database backup** can mint a valid token for any user. This does not widen the application server's reach (it never receives the secret), but it makes **backups and the platform administrator more sensitive**. Backups must be treated as secret-bearing.
- **Rotation.** Rotating the JWT secret at Auth invalidates all sessions; run `configure_identity` with the new secret at the same moment. Between the two steps users are refused (fail closed), not mis-authenticated (tested: a rotated key replaces the old one at once).
- **Token in the database path.** The token travels as a bound parameter of `set_config`. PostgreSQL logs bound parameters of logged statements unless told not to: the bootstrap sets `log_parameter_max_length = 0` on `app_runtime` (tested). `log_parameter_max_length_on_error` defaults to 0. Hosted logging settings are **unverified** (hosted inspection pack reads them).
- **No new trust in the browser or in Vercel.** Nothing new reaches either.
- **Fail closed.** A database that is switched to the strong mode without key material cannot happen (the function refuses a short key); a missing or bad token yields no identity, i.e. no data.

## 6. Implementation cost (measured and estimated)
- **Built:** one migration (~230 lines of reviewed SQL: 3 definer functions, one table, one trigger), a 40-line operations script, token plumbing in `withUser`/`withTenant` (a branded `VerifiedUser` that carries the token privately), and a test-harness change (a `mintToken` helper, so every database test now runs in the strong mode). 38 new database tests, 11 real-Auth MFA tests.
- **Runtime:** `current_user_id()` now does two SHA-256 computations and JSON parsing per evaluation: @@PERF@@. Acceptable for current volumes; before Phase 2 reports, policies should evaluate it once per statement (`(SELECT app.current_user_id())`).
- **Maintenance:** HS256 only; every future migration that touches identity must keep the review checklist; the secret must be re-loaded after a database restore from a backup taken before configuration.

## 7. Applicability to the hosted project (UNVERIFIED — decides everything)
Supabase is moving projects to **asymmetric JWT signing keys (ES256/RS256)** and recommends verifying tokens at the Auth server rather than locally with the shared secret; the legacy `anon`/`service_role` keys are scheduled for deprecation. The strong mode **only works while the project signs with the legacy HS256 secret**. Check with the read-only inspection (`docs/runbooks/hosted-readonly-inspection.md`, item 2):
| Hosted key type | What it means |
|---|---|
| Legacy HS256 secret | the strong mode can be enabled (a hosted change needing your approval: the owner runs `configure_identity` with the project secret) — the secret goes into the database, **not** into Vercel |
| Asymmetric (ES256/RS256) | **not applicable.** Options, each needing a decision: (a) an ES256 verifier in the database — security-critical big-number cryptography in SQL, no audited library, slow; **not recommended**; (b) an extension — none offers ES256 verification and extension creation is exactly what SD-13 restricts; (c) staying on the legacy secret — vendor discourages and is retiring it; (d) a separate verification service — violates D-001/rule 9 without a new decision. In this case SD-02 stays at the guardrail plus least privilege, and needs your written acceptance |

## 8. What this does not change
SD-02 stays OPEN: a compromised application with live tokens can still act as those users; a database superuser can still do anything; trusted-context mode (the migration default, used only if no key is configured) is the old guardrail. Production use needs **either** the strong mode on a project that supports it **or** your explicit written acceptance (decisions.md Part D).
