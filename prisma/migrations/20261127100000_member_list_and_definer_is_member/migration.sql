-- Walking-skeleton migration (queue item Q7; decisions D-023, D-024, D-037; SD-04).
-- Runs as `app_owner`. Purpose: let an ACTIVE member read their company's member list (memberships + the users
-- behind them) without opening cross-tenant reads, and do it WITHOUT a policy-recursion trap.
--
-- The trap: a company-scoped policy on `memberships` has to ask "is the current user an active member of this
-- company?", and that question reads `memberships`, which re-enters the policy. PostgreSQL rejects that
-- ("infinite recursion detected in policy"). The reviewed answer (security-design-review.md §6) is ONE narrow
-- SECURITY DEFINER function, owned by a dedicated NOLOGIN role that has exactly one extra privilege: reading
-- `memberships` through its own policy. `app.is_member()` becomes that function.
--
-- Review checklist for the definer function (each item is asserted by tests/db/roles-and-grants.test.ts):
--   owner app_definer (NOLOGIN, not BYPASSRLS, no password) | SET search_path = '' | everything schema-qualified |
--   EXECUTE only for app_runtime (and its owner), none for PUBLIC | no dynamic SQL | read-only | takes no identity
--   parameter (identity comes from the transaction-local context) | returns only a boolean.
-- Note the context is a guardrail, not a boundary (SD-02): anything able to run SQL as app_runtime can set another
-- user's context, which is why this function reveals nothing beyond one boolean.

-- ===== 1. What the definer role may do: read memberships, and nothing else ===============================
GRANT USAGE ON SCHEMA "app" TO app_definer;
GRANT SELECT ON "app"."memberships" TO app_definer;
GRANT EXECUTE ON FUNCTION "app"."current_user_id"() TO app_definer;
-- FORCE'd RLS applies to every role that is not BYPASSRLS, so the grant above is useless without a policy that
-- names the role. This policy is the only way app_definer sees any row, and it only exists for SELECT.
CREATE POLICY "memberships_definer_read" ON "app"."memberships" FOR SELECT TO app_definer USING (true);

-- ===== 2. app.is_member becomes the reviewed SECURITY DEFINER function ===================================
ALTER FUNCTION "app"."is_member"(uuid) SECURITY DEFINER;
ALTER FUNCTION "app"."is_member"(uuid) SET search_path = '';
-- Privileges and the comment are set BEFORE the owner changes: afterwards app_owner is no longer the owner and
-- could not run them. The ACL moves to the new owner with the function.
REVOKE ALL ON FUNCTION "app"."is_member"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."is_member"(uuid) TO app_runtime;
COMMENT ON FUNCTION "app"."is_member"(uuid) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): true when the CURRENT user (transaction-local context) has an ACTIVE membership of the company. Reviewed in D-037.';
-- ALTER ... OWNER TO needs the new owner to hold CREATE on the schema; grant it for this one statement only.
GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."is_member"(uuid) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;

-- ===== 3. Company-scoped read policies (the member list) =================================================
-- An ACTIVE member of the selected company may list that company's memberships (all statuses: an administrator
-- must see invited and suspended people too). Invisible without a company context or without an active membership.
CREATE POLICY "memberships_select_company" ON "app"."memberships" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."is_member"("company_id"));

-- ...and the user rows behind those memberships (name and e-mail of co-members, nothing from anyone else).
CREATE POLICY "users_select_company_members" ON "app"."users" FOR SELECT TO app_runtime
  USING (
    "app"."current_company_id"() IS NOT NULL
    AND "app"."is_member"("app"."current_company_id"())
    AND EXISTS (
      SELECT 1 FROM "app"."memberships" m
      WHERE m."user_id" = "users"."id" AND m."company_id" = "app"."current_company_id"()
    )
  );
