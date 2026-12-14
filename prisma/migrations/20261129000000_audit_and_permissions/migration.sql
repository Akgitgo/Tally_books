-- Phase 1A, migration 1 of 4 (decisions D-038, D-040, D-041; SD-03, SD-04, SD-05).
-- Runs as `app_owner`. Contents:
--   1. the permission catalogue and `roles.permissions` (validated by a CHECK),
--   2. the system role templates (the first DATA written by a migration: SD-03 resolution),
--   3. guards on roles (the definer role can never touch system roles),
--   4. `app.has_permission()` (SECURITY DEFINER, read-only),
--   5. the append-only `app.audit_log`, its capture trigger and the application-event function,
--   6. the member-list policies now require `members.view`,
--   7. hand-over of the new definer functions to `app_definer`.
-- Review checklist for every definer function here: owner app_definer | SET search_path = '' | schema-qualified |
-- EXECUTE only app_runtime (trigger functions: nobody) | no dynamic SQL | identity from the transaction context.

-- ===== 1. Permission catalogue ===========================================================================
-- The catalogue is a function (a CHECK may not contain a subquery, and a reference table would need DELETE-less
-- maintenance for nothing). It is mirrored by src/modules/identity/permissions.ts; a test fails if they differ.
-- PROVISIONAL: extended per phase by a migration. These are authorisation names, not accounting rules.
CREATE FUNCTION "app"."permission_catalogue"() RETURNS text[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT ARRAY[
    'audit.view', 'company.update', 'company.view', 'fy.manage', 'fy.unlock', 'fy.view',
    'members.invite', 'members.manage', 'members.view', 'roles.manage', 'roles.view'
  ]::text[] $$;

-- A permission set is valid when it holds only catalogue entries, no NULL and no duplicate.
CREATE FUNCTION "app"."permissions_valid"(p_permissions text[]) RETURNS boolean
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT p_permissions IS NOT NULL
       AND array_position(p_permissions, NULL) IS NULL
       AND p_permissions <@ "app"."permission_catalogue"()
       AND cardinality(p_permissions) = cardinality(ARRAY(SELECT DISTINCT unnest(p_permissions)))
  $$;
GRANT EXECUTE ON FUNCTION "app"."permission_catalogue"(), "app"."permissions_valid"(text[]) TO app_definer;

ALTER TABLE "app"."roles" ADD COLUMN "permissions" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "app"."roles" ADD CONSTRAINT "roles_permissions_valid" CHECK ("app"."permissions_valid"("permissions"));
ALTER TABLE "app"."roles" ADD CONSTRAINT "roles_system_has_no_company" CHECK ("is_system" = ("company_id" IS NULL));

-- ===== 2. System role templates (SD-03: data written by a migration) =====================================
-- `roles` is FORCE'd, so even its owner sees and writes no rows without a policy. The owner suspends FORCE for
-- the duration of THIS file only: the file runs as one implicit transaction (a failure rolls everything back,
-- including the NO FORCE) and FORCE is restored below. tests/db/rls-catalog.test.ts asserts every table is FORCE'd
-- afterwards. No BYPASSRLS role is involved.
-- Defaults are PROVISIONAL product choices for the owner to review (docs/features/1a-identity-company-fy-audit.md §8).
ALTER TABLE "app"."roles" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "app"."roles" ("company_id", "name", "is_system", "permissions") VALUES
  (NULL, 'Owner', true, ARRAY['audit.view','company.update','company.view','fy.manage','fy.unlock','fy.view','members.invite','members.manage','members.view','roles.manage','roles.view']),
  (NULL, 'Admin', true, ARRAY['audit.view','company.update','company.view','fy.manage','fy.view','members.invite','members.manage','members.view','roles.manage','roles.view']),
  (NULL, 'Accountant', true, ARRAY['company.view','fy.view','members.view','roles.view']),
  (NULL, 'Data Entry', true, ARRAY['company.view','fy.view']),
  (NULL, 'Viewer', true, ARRAY['company.view','fy.view','members.view']),
  (NULL, 'Auditor', true, ARRAY['audit.view','company.view','fy.view','members.view','roles.view'])
ON CONFLICT ("name") WHERE "company_id" IS NULL
  DO UPDATE SET "permissions" = EXCLUDED."permissions", "is_system" = true;
ALTER TABLE "app"."roles" FORCE ROW LEVEL SECURITY;

-- ===== 3. Guards on roles ================================================================================
-- Plain (SECURITY INVOKER) so that current_user is the role running the statement. The definer role may only
-- create and edit COMPANY roles; it can never create, edit or move a system template. Migrations (app_owner) and
-- the local seed (superuser) are not restricted by this guard.
CREATE FUNCTION "app"."roles_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  IF current_user = 'app_definer' AND (
       NEW."is_system" OR NEW."company_id" IS NULL
       OR (TG_OP = 'UPDATE' AND (OLD."is_system" OR OLD."company_id" IS DISTINCT FROM NEW."company_id"))
     ) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "roles_guard" BEFORE INSERT OR UPDATE ON "app"."roles"
  FOR EACH ROW EXECUTE FUNCTION "app"."roles_guard"();

-- ===== 4. app.has_permission(): does the CURRENT user hold the permission in the CURRENT company? ========
-- Read-only SECURITY DEFINER (same shape as is_member): an ACTIVE membership whose role lists the permission.
-- Used by policies and by the write functions. The context is a guardrail, not a boundary (SD-02).
GRANT SELECT ON "app"."roles" TO app_definer;
CREATE POLICY "roles_definer_read" ON "app"."roles" FOR SELECT TO app_definer USING (true);
GRANT EXECUTE ON FUNCTION "app"."current_company_id"() TO app_definer;

CREATE FUNCTION "app"."has_permission"(p_permission text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
    SELECT EXISTS (
      SELECT 1
        FROM "app"."memberships" m
        JOIN "app"."roles" r ON r."id" = m."role_id"
       WHERE m."user_id" = "app"."current_user_id"()
         AND m."company_id" = "app"."current_company_id"()
         AND m."status" = 'active'
         AND p_permission = ANY (r."permissions")
    )
  $$;
REVOKE ALL ON FUNCTION "app"."has_permission"(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."has_permission"(text) TO app_runtime;
COMMENT ON FUNCTION "app"."has_permission"(text) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): true when the CURRENT user holds the permission through an ACTIVE membership of the CURRENT company. Reviewed in D-040.';

-- ===== 5. Audit log (append-only) ========================================================================
CREATE TABLE "app"."audit_log" (
    "id" BIGINT GENERATED ALWAYS AS IDENTITY NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    -- No foreign key on purpose: audit history must never block, or be removed by, a master-data change (D-041).
    "company_id" UUID,
    "actor_user_id" UUID,
    -- The LOGIN role that wrote the row (app_runtime, app_owner, a superuser...). Not forgeable through the
    -- application context, unlike actor_user_id (SD-02).
    "db_role" TEXT NOT NULL DEFAULT session_user,
    "source" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "details" JSONB,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "app"."audit_log" ADD CONSTRAINT "audit_log_shape" CHECK (
  ("source" = 'trigger' AND "action" IN ('insert', 'update', 'delete') AND "details" IS NULL)
  OR
  ("source" = 'app' AND "action" ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,3}$' AND "before" IS NULL AND "after" IS NULL)
);
ALTER TABLE "app"."audit_log" ADD CONSTRAINT "audit_log_entity_type_shape" CHECK ("entity_type" ~ '^[a-z][a-z0-9_.]{0,63}$');
ALTER TABLE "app"."audit_log" ADD CONSTRAINT "audit_log_entity_id_length" CHECK ("entity_id" IS NULL OR length("entity_id") <= 128);
ALTER TABLE "app"."audit_log" ADD CONSTRAINT "audit_log_details_bounded"
  CHECK ("details" IS NULL OR (jsonb_typeof("details") = 'object' AND pg_column_size("details") <= 4096));
CREATE INDEX "audit_log_company_id_id_idx" ON "app"."audit_log"("company_id", "id" DESC);
CREATE INDEX "audit_log_company_entity_idx" ON "app"."audit_log"("company_id", "entity_type", "entity_id", "id" DESC);

-- Append-only for EVERY role, the owner and a superuser session included (a superuser can still disable the
-- trigger: D-038 states that limit). TRUNCATE is covered by a statement-level trigger.
CREATE FUNCTION "app"."audit_log_reject_change"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  RAISE EXCEPTION 'kg_audit_append_only' USING ERRCODE = 'restrict_violation';
END
$$;
CREATE TRIGGER "audit_log_no_update_delete" BEFORE UPDATE OR DELETE ON "app"."audit_log"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_log_reject_change"();
CREATE TRIGGER "audit_log_no_truncate" BEFORE TRUNCATE ON "app"."audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."audit_log_reject_change"();

ALTER TABLE "app"."audit_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."audit_log" FORCE ROW LEVEL SECURITY;
-- Read: only the CURRENT company's rows, only for a holder of audit.view (has_permission also proves an active membership).
CREATE POLICY "audit_log_select_company" ON "app"."audit_log" FOR SELECT TO app_runtime
  USING ("company_id" IS NOT NULL AND "company_id" = "app"."current_company_id"() AND "app"."has_permission"('audit.view'));
-- Write: only the definer role (its functions are the only writers).
CREATE POLICY "audit_log_insert_definer" ON "app"."audit_log" FOR INSERT TO app_definer WITH CHECK (true);
GRANT SELECT ON "app"."audit_log" TO app_runtime;
GRANT INSERT ON "app"."audit_log" TO app_definer;

-- Row-change capture. SECURITY DEFINER so it works for any invoking role (including app_runtime's own
-- `users.full_name` update) without giving that role any right on audit_log. TG_ARGV lists columns EXCLUDED from
-- the images (personal data and secrets): users.email/full_name, invitations.token_hash (D-038, D-041).
CREATE FUNCTION "app"."audit_capture"() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_company uuid;
  v_col text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW); v_row := v_new;
  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_row := v_new;
  ELSE
    v_old := to_jsonb(OLD); v_row := v_old;
  END IF;
  IF TG_NARGS > 0 THEN  -- TG_ARGV is NULL, not empty, when the trigger has no arguments
    FOREACH v_col IN ARRAY TG_ARGV LOOP
      v_old := v_old - v_col;
      v_new := v_new - v_col;
    END LOOP;
  END IF;
  IF TG_OP = 'UPDATE' AND v_old = v_new THEN
    RETURN NULL; -- nothing that is recorded changed
  END IF;
  v_company := CASE TG_TABLE_NAME
    WHEN 'companies' THEN (v_row ->> 'id')::uuid
    WHEN 'users' THEN NULL
    ELSE (v_row ->> 'company_id')::uuid
  END;
  INSERT INTO "app"."audit_log" ("company_id", "actor_user_id", "source", "action", "entity_type", "entity_id", "before", "after")
  VALUES (v_company, "app"."current_user_id"(), 'trigger', lower(TG_OP), TG_TABLE_NAME, v_row ->> 'id', v_old, v_new);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION "app"."audit_capture"() FROM PUBLIC;
COMMENT ON FUNCTION "app"."audit_capture"() IS
  'SECURITY DEFINER trigger function (owner app_definer, search_path empty): appends one audit_log row per changed row. No EXECUTE for anyone. Reviewed in D-041.';

CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."companies"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."memberships"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."roles"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."users"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"('email', 'full_name');

-- Application events (sign-in, sign-out, an invitation link being issued, ...). The company, when present, is
-- the verified current company; the action name is validated by the table's CHECK.
CREATE FUNCTION "app"."record_audit_event"(p_action text, p_entity_type text, p_entity_id text, p_details jsonb)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_user uuid := "app"."current_user_id"();
  v_company uuid := "app"."current_company_id"();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'kg_not_authenticated' USING ERRCODE = 'invalid_authorization_specification';
  END IF;
  IF v_company IS NOT NULL AND NOT "app"."is_member"(v_company) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO "app"."audit_log" ("company_id", "actor_user_id", "source", "action", "entity_type", "entity_id", "details")
  VALUES (v_company, v_user, 'app', p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
END
$$;
REVOKE ALL ON FUNCTION "app"."record_audit_event"(text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."record_audit_event"(text, text, text, jsonb) TO app_runtime;
COMMENT ON FUNCTION "app"."record_audit_event"(text, text, text, jsonb) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): appends an application event for the CURRENT user (and verified current company). Reviewed in D-041.';

-- ===== 6. The member list now needs members.view (tightens D-037) ========================================
DROP POLICY "memberships_select_company" ON "app"."memberships";
CREATE POLICY "memberships_select_company" ON "app"."memberships" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."is_member"("company_id") AND "app"."has_permission"('members.view'));

DROP POLICY "users_select_company_members" ON "app"."users";
CREATE POLICY "users_select_company_members" ON "app"."users" FOR SELECT TO app_runtime
  USING (
    "app"."current_company_id"() IS NOT NULL
    AND "app"."is_member"("app"."current_company_id"())
    AND "app"."has_permission"('members.view')
    AND EXISTS (
      SELECT 1 FROM "app"."memberships" m
      WHERE m."user_id" = "users"."id" AND m."company_id" = "app"."current_company_id"()
    )
  );

-- ===== 7. Hand the new definer functions to app_definer ==================================================
-- ALTER ... OWNER TO needs the new owner to hold CREATE on the schema for these statements only. Every GRANT,
-- REVOKE and COMMENT on the functions was done above, BEFORE the hand-over (afterwards app_owner cannot).
GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."has_permission"(text) OWNER TO app_definer;
ALTER FUNCTION "app"."audit_capture"() OWNER TO app_definer;
ALTER FUNCTION "app"."record_audit_event"(text, text, text, jsonb) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;

-- The MIGRATION role must keep the right to attach audit_capture to tables created by later migrations (CREATE
-- TRIGGER needs EXECUTE on the function). A grant made BEFORE the hand-over would be absorbed into the old owner's
-- implicit rights and move with the function, so the new owner grants it: app_owner may SET ROLE app_definer
-- (bootstrap: GRANT app_definer TO app_owner WITH SET TRUE, INHERIT FALSE). A trigger function cannot be called
-- directly ("can only be called as a trigger"), so this exposes nothing.
SET ROLE app_definer;
GRANT EXECUTE ON FUNCTION "app"."audit_capture"() TO app_owner;
RESET ROLE;
