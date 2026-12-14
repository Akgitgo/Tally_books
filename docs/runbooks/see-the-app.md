# See the app on your own machine (about 5 minutes)

> LOCAL only: it runs against the Docker database and Auth service on your computer. Nothing is deployed, nothing is sent anywhere. The accounting screens (chart of accounts, vouchers, reports) do not exist yet; what you see is everything built through Phase 1A.

## One-time setup
1. Start **Docker Desktop** and wait until it says it is running.
2. In a terminal at the project folder: `pnpm install --frozen-lockfile` (first time only).
3. `pnpm db:up` then `pnpm db:setup` then `pnpm db:seed` (creates two demo companies and three demo users).
4. `pnpm db:seed-books` (demo books for Sharma Traders: ledgers, eleven posted vouchers, one corrected by reversal and replacement, one draft). Then `pnpm db:demo-login` (enrols the demo Owners for two-step verification if needed and prints the sign-in details; safe to run again).

## Every time
5. `pnpm dev` and open **http://localhost:3000**.
6. Run **`pnpm db:demo-login`** in a second terminal. It prints, for each demo account, the e-mail, the password (a random local-only value, also the line `DEMO_USER_PASSWORD` in `infra/local/.env`) and the **current six-digit code** where one is asked for. The login page itself also lists the three accounts while you run `pnpm dev`.
   - **carol@demo.example.test** - Viewer at *Patel Hardware*; **no code needed**: the quickest way to look around. Start here.
   - **alice@demo.example.test** - Owner of *Sharma Traders*. After the password the app asks for a six-digit code: type the one printed for alice (it changes every 30 seconds; re-run the command for a fresh one).
   - **bob@demo.example.test** - Owner of *Patel Hardware* and Accountant at *Sharma Traders* (same code step, use the code printed for bob).

## What to look at
- **Your companies** → open one → **Overview** (profile; edit if you are Owner/Admin).
- **Members**: roles, suspend/reactivate, and **Invite someone** (you get a one-time link; e-mail sending is switched off by design).
- **Roles**: the permission matrix; create a custom role.
- **Financial years**: suggested April–March dates; create, lock, re-open (needs a reason).
- **Audit log**: who changed what (Owner/Admin/Auditor only).
- Header link **Two-step verification**: the MFA page. Try signing in as carol and as alice to see how the same company looks with different permissions.

## If something does not work
- **`pnpm dev` crashes with "Cache corruption detected" or a Turbopack panic:** stop every `pnpm dev`, delete the folder `.next` in the project, and start ONE `pnpm dev` again. The on-disk development cache is switched off in `next.config.ts` (`turbopackFileSystemCacheForDev: false`) so this should not recur; keep a single dev server per project folder and do not run two at once.
`pnpm db:ps` shows whether the database and Auth are up; `pnpm db:reset && pnpm db:up && pnpm db:setup && pnpm db:seed && pnpm db:demo-mfa enrol` rebuilds the local data from empty (local demo data only).
