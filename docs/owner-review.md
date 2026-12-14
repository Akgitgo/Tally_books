# Owner review — who can do what, the numbers I chose, and the four "browser id" reviews

> Written 2026-11-30 for the owner, in plain language. Nothing here is approved yet: every item is a **provisional choice I made under your delegation** (D-026) and you may change any of it. Items marked **[SECURITY]**, **[ACCOUNTING]** or **[LEGAL]** materially affect that area and are the ones to read first. Technical detail lives in `docs/decisions.md`; the accountant-facing list is `docs/ca-review-items.md`.

## 1. Who can do what (the role–permission matrix) **[SECURITY]**

### 1.1 The 11 permissions, in plain words
| Permission | What it lets a person do |
|---|---|
| `company.view` | open the company and see its profile |
| `company.update` | change the company's name and legal name |
| `members.view` | see the list of people in the company (names and e-mail addresses) |
| `members.invite` | invite people; cancel invitations |
| `members.manage` | change someone's role; suspend or reactivate someone |
| `roles.view` | see the roles and what each allows |
| `roles.manage` | create and edit custom roles |
| `fy.view` | see the financial years |
| `fy.manage` | create a financial year; lock one |
| `fy.unlock` | re-open a locked financial year (needs a written reason) |
| `audit.view` | read the audit log (who changed what, when) |

### 1.2 The six built-in roles
| | Owner | Admin | Accountant | Data Entry | Viewer | Auditor |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| company.view | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| company.update | ✔ | ✔ | | | | |
| members.view | ✔ | ✔ | ✔ | | ✔ | ✔ |
| members.invite | ✔ | ✔ | | | | |
| members.manage | ✔ | ✔ | | | | |
| roles.view | ✔ | ✔ | ✔ | | | ✔ |
| roles.manage | ✔ | ✔ | | | | |
| fy.view | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| fy.manage | ✔ | ✔ | | | | |
| fy.unlock | ✔ | | | | | |
| audit.view | ✔ | ✔ | | | | ✔ |
| **needs two-step verification** | **yes** | **yes** | no | no | no | no |

Accountant and Data Entry have almost nothing yet because the accounting features (ledgers, vouchers) do not exist; they will gain posting rights in Phase 1C. **Your decision:** is this the right starting set — in particular, should an Admin be able to lock a year (today yes) and should only an Owner be able to re-open one (today yes)?

### 1.3 The safety rules built into every action (the database enforces them, not just the screens)
- **You cannot give away more than you have.** Anyone who creates a role, invites someone, or changes a role can only use permissions *they hold themselves*. So an Admin cannot make an Owner, cannot demote or suspend an Owner, and cannot edit or cancel something meant for a role above theirs.
- **You cannot change your own membership** (no self-promotion, no self-suspension).
- **A company always keeps at least one active Owner**, even if two people try to demote each other at the same instant.
- **A custom role that holds every permission is, in effect, an Owner** (it can make Owners). That is a consequence of the first rule, not a bug; a role-maker should know it.
- **Two-step verification (a six-digit code from an authenticator app) is required for any role that holds `members.manage`, `roles.manage` or `fy.unlock`** — today Owner and Admin. Without it that person can open nothing in the company; the database itself refuses. Known gaps: **no recovery codes** (a lost phone needs the platform administrator to reset it), and the sign-in service lets the same code be used twice within 30 seconds. **[SECURITY]**

## 2. The numbers I chose (constants) — all provisional, none statutory
| Constant | Value | Why | If you change it |
|---|---|---|---|
| Companies one person can own | 10 | stops one account creating unlimited companies (abuse) | raise it for an accountant who runs many companies for clients; a migration changes it |
| Custom roles per company | 50 | stops role-spam | rarely matters |
| Pending invitations per company | 100 | stops invitation-spam | raise for large teams |
| Invitation lifetime | 7 days (hard cap 30) | a forgotten link should die | shorter is safer; longer is more convenient |
| Financial-year length limit | 732 days (about 24 months) | **only a typo guard** (catches the year 2062); first years may be shorter or longer **[ACCOUNTING]** | the accountant should confirm or replace it (CA-03) |
| Allowed date range | 2000 to 2100 (owner-confirmed register, 2026-12-01; was 1900) | typo guard | none |
| Re-open a locked year | needs `fy.unlock` **and** a reason of 30+ characters (owner-confirmed register, 2026-12-01; was 5) | accountability **[ACCOUNTING]** | who may re-open, and whether a reason is mandatory, are accountant decisions (CA-04, Q-005) |
| Audit viewer page size | latest 200 events | page speed | export is not built |
| Operational-log retention | 800 days (owner-confirmed register, 2026-12-01; was 30; configurable 1–3650) | applies only to technical logs, never to the audit log | set the same on the log platform |
| Audit log retention | **forever; nothing deletes it** | your interim rule D-038 **[LEGAL]** | the real period needs a CA/lawyer (CA-01); a purge job is deliberately not written |
| Sign-in token lifetime | the Auth service's (default 1 hour) | shorter limits what a stolen token can do **[SECURITY]** | change in the Auth project settings |
| Users who need two-step verification | roles holding `members.manage`, `roles.manage` or `fy.unlock` | protects administrators **[SECURITY]** | widen to everyone with write access once vouchers exist |

## 3. TIR-001 to TIR-004 — "the browser gave us an id": what they are and why they are safe
**Plain version.** Some pages need to know *which company* or *which person* you mean (it is in the web address or in a form). The browser can lie about that. The rule (your D-006) is: **an id from the browser is only a hint — the server never treats it as proof of access.** Every place the browser can send such an id must be written down and reviewed; that written list is the "tenant-input registry". It does not make the id trustworthy; it records that a human looked.

| Id | Where | What the browser sends | Why it cannot be abused | What I ask of you |
|---|---|---|---|---|
| TIR-001 | the company page address | "open company X" | before anything is read, the database checks that you are an **active member** of X; a company you are not in, one that does not exist and a mistyped id all look exactly the same (a generic "not found") | sign off |
| TIR-002 | the members, roles, financial-years and audit pages | the same company hint | same check, **plus** the specific permission each page needs; no permission also looks like "not found" | sign off |
| TIR-003 | every button that changes something (the company id is attached by the page) | the company hint | the action runs inside the same membership check, and the database function checks your permission again | sign off |
| TIR-004 | change-role, suspend, role edit, year lock, revoke invitation | *the target* of the action (which member / role / year / invitation) | it is never *you*: you are known from your signed-in session. The database looks the target up **inside your verified company only** (something from another company is "not found"), and applies the no-escalation, no-self-change and last-Owner rules | sign off |

All four are marked "pending owner sign-off" in `docs/tenant-input-reviews.md`; it is your call who may sign these off in future (the registry only provides the mechanism).

## 4. Decisions I need from you, ranked **[SECURITY] [ACCOUNTING] [LEGAL]**
1. **[SECURITY] Accept or reject SD-02 in writing.** With the new database-side token check (enabled locally only) a compromised server can no longer pretend to be *any* user, only users whose live sign-in tokens it can see, for up to an hour. If your hosted Supabase project uses the newer asymmetric signing keys, that check cannot be used there and the risk needs your written acceptance (or a different design). The read-only inspection that tells us is `docs/runbooks/hosted-readonly-inspection.md`; **I will not run it, and it needs you.**
2. **[SECURITY] SD-13 — extension creation on the hosted project.** Blocks production until the read-only check is done.
3. **[SECURITY] Two-step verification gaps:** accept "no recovery codes" for now? Who is the platform administrator who resets a lost authenticator?
4. **[SECURITY] Confirm the invite-only policy (D-046)** and its cost: every new person needs you (or a platform admin) to create their account first, with no password reset until an e-mail provider is approved.
5. **[ACCOUNTING/LEGAL] Retention and audit-trail scope** (CA-01, CA-02): the interim "keep everything" rule is safe but not a compliance claim.
6. **[ACCOUNTING] Financial-year rules** (CA-03, CA-04) and, for Phase 1B/1C, **default account groups, opening balances and voucher numbering** (CA-05 to CA-07) — nothing of those is final; anything I built for them is labelled provisional.
7. Approve or change the role matrix (1.2) and the constants (section 2).
8. Make the GitHub push possible (a permission rule for `git push`, or run it yourself) — the first CI run is still pending.
