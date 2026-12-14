/**
 * Walking skeleton, end to end (queue item Q7, D-023): real browser, production build, real Auth service, real
 * PostgreSQL. The point of this file is the CROSS-TENANT proof: a signed-in user cannot read a company they do not
 * belong to, and cannot even tell whether it exists.
 *
 *   alice  Owner of Sharma Traders
 *   bob    Owner of Patel Hardware + Accountant at Sharma Traders
 *   carol  Viewer at Patel Hardware + INVITED (not active) at Sharma Traders
 */
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  COOKIE_ACCESS,
  COOKIE_REFRESH,
  company,
  initDemo,
  mainText,
  sessionCookies,
  signIn,
  signInAndWait,
  staleJwt,
  user,
  watchForProblems,
} from "./support/helpers";

test.beforeAll(initDemo);

test.describe("anonymous visitors", () => {
  test("every protected route redirects to the sign-in page", async ({ page }) => {
    for (const path of ["/", "/companies", `/companies/${company("sharma").id}`, `/companies/${company("patel").id}`]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login$/);
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    }
  });

  test("the sign-in form is labelled, keyboard reachable, and has no demo credentials on it", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("E-mail address")).toBeVisible();
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "password");
    const html = await page.content();
    expect(html).not.toMatch(/alice@|bob@|carol@|demo\.example/);
    await page.keyboard.press("Tab"); // skip link
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toBeVisible();
  });

  test("documents carry the security headers and a per-request CSP nonce; API routes have the static headers", async ({
    request,
  }) => {
    const a = await request.get("/login");
    const b = await request.get("/login");
    const cspA = a.headers()["content-security-policy"] ?? "";
    const cspB = b.headers()["content-security-policy"] ?? "";
    expect(cspA).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(cspA).not.toBe(cspB); // fresh nonce every request
    expect(cspA).not.toContain("unsafe-inline");
    expect(cspA).toContain("frame-ancestors 'none'");
    expect(a.headers()["x-frame-options"]).toBe("DENY");
    expect(a.headers()["x-content-type-options"]).toBe("nosniff");
    expect(a.headers()["x-powered-by"]).toBeUndefined();
    expect(a.headers()["strict-transport-security"]).toContain("max-age=");
    const health = await request.get("/api/health");
    expect(health.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("wrong password and unknown account give the SAME generic message and set no session", async ({
    page,
    context,
  }) => {
    for (const [email, password] of [
      [user("alice").email, "Wrong-password-123456"],
      [`nobody-${randomUUID().slice(0, 8)}@demo.example.test`, "Wrong-password-123456"],
    ] as const) {
      await page.goto("/login");
      await page.getByLabel("E-mail address").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.locator("form").getByRole("alert")).toHaveText(
        /Sign-in failed\. Check your e-mail address and password/,
      );
      await expect(page).toHaveURL(/\/login$/);
    }
    const { access, refresh } = await sessionCookies(context);
    expect(access).toBeUndefined();
    expect(refresh).toBeUndefined();
  });
});

test.describe("alice (Owner of Sharma Traders)", () => {
  test("signs in, sees ONLY her company, with no CSP violations or page errors", async ({ page }) => {
    const problems = watchForProblems(page);
    await signInAndWait(page, "alice");
    await expect(page.getByRole("heading", { name: "Your companies" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Sharma Traders/ })).toBeVisible();
    await expect(page.getByText("Patel Hardware")).toHaveCount(0);
    await expect(page.getByTestId("signed-in-as")).toHaveText(user("alice").email);
    expect(problems).toEqual([]);
  });

  test("the session lives in httpOnly, Secure, SameSite=Lax cookies; no token is readable by page scripts or in the HTML", async ({
    page,
    context,
  }) => {
    await signInAndWait(page, "alice");
    const { access, refresh } = await sessionCookies(context);
    for (const c of [access, refresh]) {
      expect(c, "session cookie present").toBeDefined();
      expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
    }
    const readable = await page.evaluate(() => document.cookie);
    expect(readable).not.toContain("kg_at");
    expect(readable).not.toContain("kg_rt");
    const html = await page.content();
    expect(html).not.toContain(access!.value);
    expect(html).not.toContain(refresh!.value);
    expect(html).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./); // no JWT anywhere in the document
    const storage = await page.evaluate(
      () => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
    );
    expect(storage).not.toMatch(/eyJ|access_token|refresh_token/);
  });

  test("opens her company: profile and the full member list with roles and statuses", async ({ page }) => {
    const problems = watchForProblems(page);
    await signInAndWait(page, "alice");
    await page.getByRole("link", { name: /Sharma Traders/ }).click();
    await expect(page).toHaveURL(new RegExp(`/companies/${company("sharma").id}$`));
    await expect(page.getByRole("heading", { name: "Sharma Traders", level: 1 })).toBeVisible(); // the dashboard
    await page.goto(`/companies/${company("sharma").id}/settings`); // profile and member list live on Settings

    const profile = page.getByRole("region", { name: "Company profile" });
    await expect(profile).toContainText("INR");
    await expect(profile).toContainText("April");
    await expect(profile).toContainText("2026-04-01");

    const rows = page.getByRole("region", { name: "Members" }).getByRole("row");
    await expect(rows).toHaveCount(4); // header + 3
    await expect(rows.nth(1)).toContainText(user("alice").email);
    await expect(rows.nth(1)).toContainText("Owner");
    await expect(rows.nth(1)).toContainText(/active/i);
    await expect(page.getByRole("row", { name: new RegExp(user("bob").email) })).toContainText("Accountant");
    await expect(page.getByRole("row", { name: new RegExp(user("carol").email) })).toContainText(/invited/i);
    expect(problems).toEqual([]);
  });

  test("CROSS-TENANT: another company's URL, a made-up one and a malformed one are indistinguishable 404s that leak nothing", async ({
    page,
  }) => {
    await signInAndWait(page, "alice");
    const attempts = [
      `/companies/${company("patel").id}`,
      `/companies/${randomUUID()}`,
      "/companies/not-a-uuid",
      `/companies/${company("patel").id.toUpperCase()}`,
    ];
    const texts: string[] = [];
    for (const path of attempts) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
      const html = await page.content();
      expect(html, path).not.toContain("Patel");
      expect(html, path).not.toContain(user("bob").email);
      texts.push(await mainText(page));
    }
    expect(new Set(texts).size).toBe(1); // the user-visible page is identical for all of them
  });

  test("CROSS-TENANT: injection-style and traversal-style ids are plain 404s (no 500, no error text)", async ({
    page,
  }) => {
    await signInAndWait(page, "alice");
    for (const id of [
      encodeURIComponent(`${company("sharma").id}' OR '1'='1`),
      encodeURIComponent("1; DROP TABLE app.companies; --"),
      "..%2F..%2Fcompanies",
      encodeURIComponent("a".repeat(2000)),
      "%00",
    ]) {
      const response = await page.goto(`/companies/${id}`);
      expect(response?.status(), id.slice(0, 40)).toBe(404);
      const html = await page.content();
      // (the requested id is echoed back in the page payload as the user's own input; that is not a leak)
      expect(html).not.toMatch(
        /syntax error at|PrismaClient|PrismaClientKnownRequestError|ECONNREFUSED|invalid input syntax|at .*\(.*:\d+:\d+\)/i,
      );
    }
  });

  test("a company id in different letter case still resolves for her OWN company", async ({ page }) => {
    await signInAndWait(page, "alice");
    const response = await page.goto(`/companies/${company("sharma").id.toUpperCase()}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Sharma Traders", level: 1 })).toBeVisible();
  });
});

test.describe("bob (Owner of Patel, Accountant at Sharma)", () => {
  test("sees both companies with the right role in each, and can open both", async ({ page }) => {
    await signInAndWait(page, "bob");
    const list = page.getByRole("list", { name: "Companies" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list.getByRole("link", { name: /Patel Hardware/ })).toContainText("Owner");
    await expect(list.getByRole("link", { name: /Sharma Traders/ })).toContainText("Accountant");
    for (const c of [company("patel"), company("sharma")]) {
      const response = await page.goto(`/companies/${c.id}`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { name: c.name, level: 1 })).toBeVisible();
    }
  });

  test("each company's member list shows only that company's people", async ({ page }) => {
    await signInAndWait(page, "bob");
    await page.goto(`/companies/${company("patel").id}/settings`);
    const patelRows = page.getByRole("region", { name: "Members" }).getByRole("row");
    await expect(patelRows).toHaveCount(3); // header + bob + carol
    await expect(page.getByText(user("alice").email)).toHaveCount(0); // alice is not in Patel
    await page.goto(`/companies/${company("sharma").id}/settings`);
    await expect(page.getByRole("region", { name: "Members" }).getByRole("row")).toHaveCount(4);
  });
});

test.describe("carol (Viewer at Patel; only INVITED to Sharma)", () => {
  test("an invitation grants nothing: she sees and can open only Patel Hardware", async ({ page }) => {
    await signInAndWait(page, "carol");
    const list = page.getByRole("list", { name: "Companies" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list.getByRole("link", { name: /Patel Hardware/ })).toContainText("Viewer");
    await expect(page.getByText("Sharma Traders")).toHaveCount(0);

    const denied = await page.goto(`/companies/${company("sharma").id}`);
    expect(denied?.status()).toBe(404);
    expect(await page.content()).not.toContain("Sharma");
    expect((await page.goto(`/companies/${company("patel").id}`))?.status()).toBe(200);
  });
});

test.describe("sessions", () => {
  test("sign-out ends the session: cookies cleared, protected pages redirect, and the OLD cookies are rejected (revoked at the Auth server)", async ({
    page,
    context,
    browser,
  }) => {
    await signInAndWait(page, "alice");
    const stolen = await context.storageState(); // what an attacker who copied the cookies would hold
    expect(stolen.cookies.some((c) => c.name === COOKIE_ACCESS)).toBe(true);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    const { access, refresh } = await sessionCookies(context);
    expect(access).toBeUndefined();
    expect(refresh).toBeUndefined();
    await page.goto("/companies");
    await expect(page).toHaveURL(/\/login$/);

    // Replay: a fresh browser context carrying the copied cookies. The access token has NOT expired, but the
    // session was revoked at the Auth server, and getUser() asks it every time (SD-01).
    const attacker = await browser.newContext({ storageState: stolen, baseURL: page.url().replace(/\/login$/, "") });
    const replay = await attacker.newPage();
    await replay.goto("/companies");
    await expect(replay).toHaveURL(/\/login$/);
    await replay.goto(`/companies/${company("sharma").id}`);
    await expect(replay).toHaveURL(/\/login$/);
    await attacker.close();
  });

  test("an expired access token is silently renewed from the refresh token (proxy), and the cookies change", async ({
    page,
    context,
  }) => {
    await signInAndWait(page, "alice");
    const before = await sessionCookies(context);
    await context.addCookies([{ ...before.access!, value: staleJwt() }]); // the browser now holds an expired token
    await page.goto("/companies");
    await expect(page).toHaveURL(/\/companies$/); // still signed in
    await expect(page.getByRole("link", { name: /Sharma Traders/ })).toBeVisible();
    const after = await sessionCookies(context);
    // The stale cookie was replaced by a real token. (The new access token may be byte-identical to the first one
    // when both were issued within the same second, so it is not compared; the ROTATED refresh token is the proof
    // that a refresh really happened.)
    expect(after.access!.value).not.toContain("not-a-real-signature");
    expect(after.refresh!.value).not.toBe(before.refresh!.value);
  });

  test("a forged access token without a refresh token is not a session", async ({ page, context }) => {
    await signInAndWait(page, "alice");
    const { access, refresh } = await sessionCookies(context);
    await context.clearCookies({ name: COOKIE_REFRESH });
    await context.addCookies([{ ...access!, value: `${access!.value.slice(0, -4)}AAAA` }]);
    expect(refresh).toBeDefined();
    await page.goto("/companies");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("a dead refresh token clears both cookies and leaves nothing signed in", async ({ page, context }) => {
    await signInAndWait(page, "alice");
    const { access, refresh } = await sessionCookies(context);
    await context.addCookies([
      { ...access!, value: staleJwt() },
      { ...refresh!, value: "not-a-real-refresh-token" },
    ]);
    await page.goto("/companies");
    await expect(page).toHaveURL(/\/login$/);
    const after = await sessionCookies(context);
    expect(after.access).toBeUndefined();
    expect(after.refresh).toBeUndefined();
  });

  test("two different users in two browser contexts never see each other's data", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxC = await browser.newContext();
    const [pa, pc] = [await ctxA.newPage(), await ctxC.newPage()];
    await Promise.all([signInAndWait(pa, "alice"), signInAndWait(pc, "carol")]);
    await expect(pa.getByRole("link", { name: /Sharma Traders/ })).toBeVisible();
    await expect(pc.getByRole("link", { name: /Patel Hardware/ })).toBeVisible();
    await expect(pa.getByText("Patel Hardware")).toHaveCount(0);
    await expect(pc.getByText("Sharma Traders")).toHaveCount(0);
    await ctxA.close();
    await ctxC.close();
  });
});

test.describe("responsive and accessible basics", () => {
  test("sign-in and companies pages fit a 360px phone without horizontal scrolling", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
    const page = await ctx.newPage();
    await page.goto("/login");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
    await signIn(page, "bob");
    await expect(page).toHaveURL(/\/companies$/);
    await page.goto(`/companies/${company("sharma").id}`);
    // the member table may scroll inside its own container, but the PAGE must not
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
    await ctx.close();
  });

  test("a signed-out visitor to a 404 still gets the same generic page", async ({ page }) => {
    const response = await page.goto("/definitely-not-a-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });
});
