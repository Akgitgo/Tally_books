/**
 * The companies module (the walking skeleton's data access) against the REAL PostgreSQL through withUser/withTenant:
 * what a signed-in user may list and open, the member list, and that nothing leaks across tenants.
 *
 * Fixture: A is an active member of X; B is INVITED to X and an active member of Y; C is SUSPENDED in S; Z has nobody.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { issueVerifiedUser as issueRaw, type VerifiedUser } from "../../src/lib/auth/verified-user.server";
import { disconnectPrismaForTests } from "../../src/lib/db/client.server";
import { resetServerEnvForTests } from "../../src/lib/env.server";
import { getCompanyOverview, listMyCompanies } from "../../src/modules/companies";
import { localUrl } from "../../scripts/db/lib.mjs";
import { createFixture, uuid, type Fixture, mintToken } from "./support/db";

/** A VerifiedUser carrying a real-shaped access token: the database verifies it itself (D-047). */
const issue = (f: { id: string; email: string | null; emailConfirmed: boolean }) =>
  issueRaw({ ...f, accessToken: mintToken({ sub: f.id }) });

let f: Fixture;
let A: VerifiedUser, B: VerifiedUser, C: VerifiedUser;
const who = (id: string) => issue({ id, email: null, emailConfirmed: false });

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", localUrl("app_runtime"));
  vi.stubEnv("AUTH_API_URL", "http://127.0.0.1:54321");
  resetServerEnvForTests();
  f = await createFixture();
  [A, B, C] = [who(f.userA), who(f.userB), who(f.userC)];
});
afterAll(async () => {
  await disconnectPrismaForTests();
  await f.cleanup();
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

const ownCompanyIds = async (user: VerifiedUser) => (await listMyCompanies(user)).map((c) => c.id).sort();

describe("listMyCompanies", () => {
  it("returns only companies with an ACTIVE membership (no invitation, no suspension, no other tenant)", async () => {
    expect(await ownCompanyIds(A)).toEqual([f.companyX]);
    expect(await ownCompanyIds(B)).toEqual([f.companyY]); // invited to X does not count
    expect(await ownCompanyIds(C)).toEqual([]); // suspended
  });

  it("returns display fields and the role name where it is visible", async () => {
    const [x] = await listMyCompanies(A);
    expect(x).toMatchObject({ id: f.companyX, role: expect.stringMatching(/^Owner /) as unknown as string });
    expect(x!.name).toMatch(/^Company X /);
  });

  it("a user with no memberships at all gets an empty list, not an error", async () => {
    expect(await listMyCompanies(who(uuid()))).toEqual([]);
  });
});

describe("getCompanyOverview", () => {
  it("an active member gets the profile and the member list (all statuses) of THEIR company", async () => {
    const o = await getCompanyOverview(A, f.companyX);
    expect(o).not.toBeNull();
    expect(o!.profile).toMatchObject({ id: f.companyX, baseCurrency: "INR", fyStartMonth: 4, isActive: true });
    expect(o!.profile.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(o!.members!.map((m) => `${m.userId}:${m.status}`).sort()).toEqual(
      [`${f.userA}:active`, `${f.userB}:invited`].sort(),
    );
    const alice = o!.members!.find((m) => m.userId === f.userA)!;
    expect(alice).toMatchObject({ fullName: "User A", status: "active" });
    expect(alice.email).toMatch(/@example\.test$/);
  });

  it("lists members active first, then invited, then suspended", async () => {
    const o = await getCompanyOverview(A, f.companyX);
    expect(o!.members!.map((m) => m.status)).toEqual(["active", "invited"]);
  });

  it.each([
    ["a company the user does not belong to (A -> Y)", () => ({ user: A, company: f.companyY })],
    ["an INVITED, not active, membership (B -> X)", () => ({ user: B, company: f.companyX })],
    ["a SUSPENDED membership (C -> S)", () => ({ user: C, company: f.companyS })],
    ["a company with no members (Z)", () => ({ user: A, company: f.companyZ })],
    ["a company that does not exist", () => ({ user: A, company: uuid() })],
    ["a malformed id", () => ({ user: A, company: "not-a-uuid" })],
    ["an injection attempt", () => ({ user: A, company: `${f.companyY}' OR '1'='1` })],
  ])("returns null for %s, and null is all it says", async (_name, make) => {
    const { user, company } = make();
    expect(await getCompanyOverview(user, company)).toBeNull();
  });

  it("never exposes another tenant's rows, in either direction, whoever asks", async () => {
    const asB = await getCompanyOverview(B, f.companyY);
    expect(asB!.members!.map((m) => m.userId)).toEqual([f.userB]);
    const everything = JSON.stringify(asB);
    for (const secret of [f.userA, f.userC, f.companyX, f.companyS, f.roleX]) expect(everything).not.toContain(secret);
  });

  it("the result contains plain data only (no Prisma objects, Decimals or Dates leak into pages)", async () => {
    const o = await getCompanyOverview(A, f.companyX);
    expect(JSON.parse(JSON.stringify(o))).toEqual(o);
  });
});
