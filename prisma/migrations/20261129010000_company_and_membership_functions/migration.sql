-- Phase 1A, migration 2 of 4 (decisions D-040, D-017, D-024; SD-04, SD-05, SD-11).
-- Runs as `app_owner`. The reviewed WRITE PATH for companies, memberships and roles: `app_runtime` still holds no
-- DML on these tables; each change is one SECURITY DEFINER function owned by `app_definer`.
--
-- Review checklist for every definer function below (asserted by tests/db/roles-and-grants.test.ts):
--   owner app_definer | SET search_path = '' | everything schema-qualified | EXECUTE only for app_runtime |
--   no dynamic SQL | identity from the transaction context (never a parameter) | the permission is re-checked
--   HERE, in the database (defence in depth against a missing service-layer check) | arguments validated |
--   failures raise a stable `kg_*` token (the application maps tokens to messages; database text is never shown).
-- Remember (SD-02): the context is a guardrail. Code able to run SQL as app_runtime can claim to be any user and
-- call these functions as that user; what it still cannot do is write any table directly, edit the audit log, or
-- exceed the permissions of the user it claims to be.

-- ===== 1. What the definer role may touch (the minimum these functions need) ============================
-- Each privilege has a policy that names app_definer: FORCE'd RLS gives no role a row without one.
GRANT SELECT ON "app"."users" TO app_definer;
CREATE POLICY "users_definer_read" ON "app"."users" FOR SELECT TO app_definer USING (true);

GRANT SELECT, INSERT ON "app"."companies" TO app_definer;
GRANT UPDATE ("name", "legal_name") ON "app"."companies" TO app_definer;
CREATE POLICY "companies_definer_select" ON "app"."companies" FOR SELECT TO app_definer USING (true);
CREATE POLICY "companies_definer_insert" ON "app"."companies" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "companies_definer_update" ON "app"."companies" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);

GRANT INSERT ON "app"."memberships" TO app_definer;
GRANT UPDATE ("role_id", "status") ON "app"."memberships" TO app_definer;
CREATE POLICY "memberships_definer_insert" ON "app"."memberships" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "memberships_definer_update" ON "app"."memberships" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);

-- The definer role can only ever create or edit COMPANY roles (policy AND the roles_guard trigger).
GRANT INSERT ON "app"."roles" TO app_definer;
GRANT UPDATE ("name", "permissions") ON "app"."roles" TO app_definer;
CREATE POLICY "roles_definer_insert" ON "app"."roles" FOR INSERT TO app_definer
  WITH CHECK ("company_id" IS NOT NULL AND NOT "is_system");
CREATE POLICY "roles_definer_update" ON "app"."roles" FOR UPDATE TO app_definer
  USING ("company_id" IS NOT NULL AND NOT "is_system") WITH CHECK ("company_id" IS NOT NULL AND NOT "is_system");

-- ===== 2. Internal helpers (SECURITY INVOKER, callable only by app_definer) ==============================
-- They run as app_definer inside the definer functions; they are NOT definer functions themselves.

-- The CURRENT user and company, and the permission, or raise. Returns the company id.
CREATE FUNCTION "app"."assert_actor"(p_permission text) RETURNS uuid
  LANGUAGE plpgsql STABLE
  SET search_path = ''
  AS $$
DECLARE
  v_user uuid := "app"."current_user_id"();
  v_company uuid := "app"."current_company_id"();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'kg_not_authenticated' USING ERRCODE = 'invalid_authorization_specification';
  END IF;
  IF v_company IS NULL OR NOT "app"."has_permission"(p_permission) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_company;
END
$$;

-- Non-escalation: does the caller's own role hold EVERY permission in the list?
CREATE FUNCTION "app"."caller_covers"(p_permissions text[]) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = ''
  AS $$
    SELECT p_permissions <@ coalesce((
      SELECT r."permissions"
        FROM "app"."memberships" m
        JOIN "app"."roles" r ON r."id" = m."role_id"
       WHERE m."user_id" = "app"."current_user_id"()
         AND m."company_id" = "app"."current_company_id"()
         AND m."status" = 'active'
    ), ARRAY[]::text[])
  $$;

-- Is this role the system Owner template?
CREATE FUNCTION "app"."is_owner_role"(p_role_id uuid) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM "app"."roles" r WHERE r."id" = p_role_id AND r."company_id" IS NULL AND r."name" = 'Owner') $$;

REVOKE ALL ON FUNCTION "app"."assert_actor"(text), "app"."caller_covers"(text[]), "app"."is_owner_role"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."assert_actor"(text), "app"."caller_covers"(text[]), "app"."is_owner_role"(uuid) TO app_definer;

-- ===== 3. Last-owner rule ================================================================================
-- A company always keeps at least one ACTIVE Owner. The check runs under a per-company advisory lock, so two
-- concurrent demotions serialise and the second one sees the first one's committed result (READ COMMITTED).
CREATE FUNCTION "app"."memberships_last_owner"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  IF OLD."status" = 'active' AND "app"."is_owner_role"(OLD."role_id")
     AND NOT (NEW."status" = 'active' AND "app"."is_owner_role"(NEW."role_id")) THEN
    PERFORM pg_advisory_xact_lock(1001, hashtext(OLD."company_id"::text));
    IF NOT EXISTS (
      SELECT 1 FROM "app"."memberships" m
       WHERE m."company_id" = OLD."company_id" AND m."status" = 'active'
         AND "app"."is_owner_role"(m."role_id") AND m."id" <> OLD."id"
    ) THEN
      RAISE EXCEPTION 'kg_last_owner' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "memberships_last_owner" BEFORE UPDATE OF "role_id", "status" ON "app"."memberships"
  FOR EACH ROW EXECUTE FUNCTION "app"."memberships_last_owner"();
GRANT EXECUTE ON FUNCTION "app"."memberships_last_owner"() TO app_definer;

-- ===== 4. Company creation ===============================================================================
-- Company + the creator's Owner membership, atomically. A per-user cap (PROVISIONAL, SD-11) limits abuse.
CREATE FUNCTION "app"."create_company"(p_name text, p_legal_name text, p_fy_start_month integer, p_books_begin_date date)
  RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_user uuid := "app"."current_user_id"();
  v_name text := btrim(p_name);
  v_legal text := nullif(btrim(coalesce(p_legal_name, '')), '');
  v_company uuid;
  v_owner uuid;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM "app"."users" u WHERE u."id" = v_user AND u."is_active") THEN
    RAISE EXCEPTION 'kg_not_authenticated' USING ERRCODE = 'invalid_authorization_specification';
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 200 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_legal IS NOT NULL AND (length(v_legal) > 200 OR v_legal ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_legal_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_fy_start_month IS NULL OR p_fy_start_month NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'kg_invalid_fy_start_month' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- Sanity bounds only (typo guard), not an accounting rule.
  IF p_books_begin_date IS NOT NULL AND p_books_begin_date NOT BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN
    RAISE EXCEPTION 'kg_invalid_books_begin_date' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  PERFORM pg_advisory_xact_lock(1002, hashtext(v_user::text));
  IF (SELECT count(*) FROM "app"."memberships" m
        WHERE m."user_id" = v_user AND m."status" = 'active' AND "app"."is_owner_role"(m."role_id")) >= 10 THEN
    RAISE EXCEPTION 'kg_limit_reached' USING ERRCODE = 'program_limit_exceeded';
  END IF;

  SELECT r."id" INTO v_owner FROM "app"."roles" r WHERE r."company_id" IS NULL AND r."name" = 'Owner';
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;

  INSERT INTO "app"."companies" ("name", "legal_name", "fy_start_month", "books_begin_date")
  VALUES (v_name, v_legal, p_fy_start_month::smallint, p_books_begin_date)
  RETURNING "id" INTO v_company;
  INSERT INTO "app"."memberships" ("company_id", "user_id", "role_id", "status")
  VALUES (v_company, v_user, v_owner, 'active');
  RETURN v_company;
END
$$;

CREATE FUNCTION "app"."update_company_profile"(p_name text, p_legal_name text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('company.update');
  v_name text := btrim(p_name);
  v_legal text := nullif(btrim(coalesce(p_legal_name, '')), '');
BEGIN
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 200 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_legal IS NOT NULL AND (length(v_legal) > 200 OR v_legal ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_legal_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE "app"."companies" SET "name" = v_name, "legal_name" = v_legal WHERE "id" = v_company;
END
$$;

-- ===== 5. Membership management ==========================================================================
-- The target is identified by user id WITHIN the current company (a hint from the member list, re-checked here).
CREATE FUNCTION "app"."change_member_role"(p_user_id uuid, p_role_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('members.manage');
  v_membership uuid;
  v_old_perms text[];
  v_new_perms text[];
BEGIN
  IF p_user_id IS NULL OR p_role_id IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF p_user_id = "app"."current_user_id"() THEN
    RAISE EXCEPTION 'kg_self_change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_advisory_xact_lock(1001, hashtext(v_company::text));
  SELECT m."id", r."permissions" INTO v_membership, v_old_perms
    FROM "app"."memberships" m JOIN "app"."roles" r ON r."id" = m."role_id"
   WHERE m."company_id" = v_company AND m."user_id" = p_user_id;
  SELECT r."permissions" INTO v_new_perms FROM "app"."roles" r
   WHERE r."id" = p_role_id AND (r."company_id" IS NULL OR r."company_id" = v_company);
  IF v_membership IS NULL OR v_new_perms IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  -- Non-escalation: the caller must already hold everything the member holds now and everything the new role grants.
  IF NOT "app"."caller_covers"(v_old_perms) OR NOT "app"."caller_covers"(v_new_perms) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE "app"."memberships" SET "role_id" = p_role_id WHERE "id" = v_membership;
END
$$;

CREATE FUNCTION "app"."set_member_status"(p_user_id uuid, p_status text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('members.manage');
  v_membership uuid;
  v_current text;
  v_perms text[];
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'kg_invalid_status' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_user_id = "app"."current_user_id"() THEN
    RAISE EXCEPTION 'kg_self_change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_advisory_xact_lock(1001, hashtext(v_company::text));
  SELECT m."id", m."status", r."permissions" INTO v_membership, v_current, v_perms
    FROM "app"."memberships" m JOIN "app"."roles" r ON r."id" = m."role_id"
   WHERE m."company_id" = v_company AND m."user_id" = p_user_id;
  IF v_membership IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT "app"."caller_covers"(v_perms) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_current = 'invited' THEN
    -- An invited membership becomes active only by acceptance, never by an administrator's click.
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF v_current <> p_status THEN
    UPDATE "app"."memberships" SET "status" = p_status WHERE "id" = v_membership;
  END IF;
END
$$;

-- ===== 6. Custom roles ===================================================================================
-- A custom role belongs to ONE company, can never be a system template, may not reuse a system role's name, and
-- may never hold a permission its creator does not hold. PROVISIONAL cap of 50 custom roles per company.
CREATE FUNCTION "app"."create_custom_role"(p_name text, p_permissions text[]) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('roles.manage');
  v_name text := btrim(p_name);
  v_perms text[];
  v_id uuid;
BEGIN
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 60 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT "app"."permissions_valid"(p_permissions) THEN
    RAISE EXCEPTION 'kg_invalid_permissions' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_perms := ARRAY(SELECT DISTINCT unnest(p_permissions) ORDER BY 1);
  IF NOT "app"."caller_covers"(v_perms) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM "app"."roles" r WHERE r."company_id" IS NULL AND lower(r."name") = lower(v_name)) THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF (SELECT count(*) FROM "app"."roles" r WHERE r."company_id" = v_company) >= 50 THEN
    RAISE EXCEPTION 'kg_limit_reached' USING ERRCODE = 'program_limit_exceeded';
  END IF;
  BEGIN
    INSERT INTO "app"."roles" ("company_id", "name", "is_system", "permissions")
    VALUES (v_company, v_name, false, v_perms) RETURNING "id" INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
  RETURN v_id;
END
$$;

CREATE FUNCTION "app"."update_custom_role"(p_role_id uuid, p_name text, p_permissions text[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('roles.manage');
  v_name text := btrim(p_name);
  v_old text[];
  v_perms text[];
BEGIN
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 60 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT "app"."permissions_valid"(p_permissions) THEN
    RAISE EXCEPTION 'kg_invalid_permissions' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_perms := ARRAY(SELECT DISTINCT unnest(p_permissions) ORDER BY 1);
  SELECT r."permissions" INTO v_old FROM "app"."roles" r
   WHERE r."id" = p_role_id AND r."company_id" = v_company AND NOT r."is_system";
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  -- Cannot edit a role that is more powerful than you, nor make one more powerful than you.
  IF NOT "app"."caller_covers"(v_old) OR NOT "app"."caller_covers"(v_perms) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM "app"."roles" r WHERE r."company_id" IS NULL AND lower(r."name") = lower(v_name)) THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END IF;
  BEGIN
    UPDATE "app"."roles" SET "name" = v_name, "permissions" = v_perms WHERE "id" = p_role_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
END
$$;

-- ===== 7. Privileges, comments, hand-over ================================================================
REVOKE ALL ON FUNCTION
  "app"."create_company"(text, text, integer, date),
  "app"."update_company_profile"(text, text),
  "app"."change_member_role"(uuid, uuid),
  "app"."set_member_status"(uuid, text),
  "app"."create_custom_role"(text, text[]),
  "app"."update_custom_role"(uuid, text, text[])
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  "app"."create_company"(text, text, integer, date),
  "app"."update_company_profile"(text, text),
  "app"."change_member_role"(uuid, uuid),
  "app"."set_member_status"(uuid, text),
  "app"."create_custom_role"(text, text[]),
  "app"."update_custom_role"(uuid, text, text[])
  TO app_runtime;

COMMENT ON FUNCTION "app"."create_company"(text, text, integer, date) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): creates a company and the CURRENT user''s Owner membership atomically; cap of 10 owned companies (provisional). Reviewed in D-040.';
COMMENT ON FUNCTION "app"."update_company_profile"(text, text) IS
  'SECURITY DEFINER: edits name and legal name of the CURRENT company; needs company.update. Reviewed in D-040.';
COMMENT ON FUNCTION "app"."change_member_role"(uuid, uuid) IS
  'SECURITY DEFINER: changes a member''s role in the CURRENT company; needs members.manage; no escalation, no self-change, last owner protected. Reviewed in D-040.';
COMMENT ON FUNCTION "app"."set_member_status"(uuid, text) IS
  'SECURITY DEFINER: suspends or reactivates a member of the CURRENT company; needs members.manage; no escalation, no self-change, last owner protected. Reviewed in D-040.';
COMMENT ON FUNCTION "app"."create_custom_role"(text, text[]) IS
  'SECURITY DEFINER: creates a company role; needs roles.manage; only permissions the caller holds. Reviewed in D-040.';
COMMENT ON FUNCTION "app"."update_custom_role"(uuid, text, text[]) IS
  'SECURITY DEFINER: edits a company role; needs roles.manage; only permissions the caller holds. Reviewed in D-040.';

GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."create_company"(text, text, integer, date) OWNER TO app_definer;
ALTER FUNCTION "app"."update_company_profile"(text, text) OWNER TO app_definer;
ALTER FUNCTION "app"."change_member_role"(uuid, uuid) OWNER TO app_definer;
ALTER FUNCTION "app"."set_member_status"(uuid, text) OWNER TO app_definer;
ALTER FUNCTION "app"."create_custom_role"(text, text[]) OWNER TO app_definer;
ALTER FUNCTION "app"."update_custom_role"(uuid, text, text[]) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
