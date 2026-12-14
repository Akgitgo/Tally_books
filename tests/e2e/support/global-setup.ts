/** (Re)create the demo users and companies in the LOCAL stack before the browser tests run. Idempotent. */
export default async function globalSetup(): Promise<void> {
  const seed = await import("../../../scripts/db/seed.mjs"); // ES module: dynamic import from CommonJS
  const lib = await import("../../../scripts/db/lib.mjs");
  const { users } = await seed.seedDemo();
  // Owners and Admins need two-step verification (D-048): enrol the demo Owners through the real Auth service.
  const { enrolThroughAuth } = await import("./mfa");
  for (const key of ["alice", "bob"]) {
    const demo = seed.DEMO_USERS.find((u) => u.key === key)!;
    await enrolThroughAuth({
      authUrl: lib.AUTH_URL,
      userId: users[key]!,
      email: demo.email,
      password: lib.demoPassword(),
      adminRequest: seed.authAdmin,
    });
  }
}
