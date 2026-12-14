-- Phase 1B, migration 1 (decision D-051): chart of accounts STRUCTURE. Runs as `app_owner`.
-- Account groups (a tree per company) and ledgers (each in one group), with the permissions to view and manage them.
--
-- NOT decided here, on purpose (listed in docs/ca-review-items.md, nothing below pretends otherwise):
--   * the default group list (CA-05): `apply_starter_chart()` loads a PROVISIONAL, Tally-style starter set that the
--     company may edit freely; it is labelled provisional in the product and was never reviewed by a CA;
--   * opening balances (CA-06 / Q-017): no amount of any kind is stored on a ledger;
--   * behaviour that affects reports (gross-profit grouping, party/GST/bank details): later phases, with CA input.
-- The only accounting-flavoured fact fixed here is the four-way classification (asset | liability | income |
-- expense) and that a group tree never mixes classes; everything else is structure and safety (no cycles, no
-- deletion, tenant isolation, audit).

-- ===== 1. Permissions =====================================================================================
-- Same mechanism as migration 1 of Phase 1A: the catalogue function is replaced, the system role templates are
-- updated with FORCE suspended for this file only (one transaction; restored below). Company CUSTOM roles are not
-- touched: they gain nothing automatically (an Owner can add the permission to a custom role).
CREATE OR REPLACE FUNCTION "app"."permission_catalogue"() RETURNS text[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT ARRAY[
    'accounts.manage', 'accounts.view',
    'audit.view', 'company.update', 'company.view', 'fy.manage', 'fy.unlock', 'fy.view',
    'members.invite', 'members.manage', 'members.view', 'roles.manage', 'roles.view'
  ]::text[] $$;

ALTER TABLE "app"."roles" NO FORCE ROW LEVEL SECURITY;
-- PROVISIONAL defaults (owner/CA to review, CA-09): Owner and Admin and Accountant manage the chart, the rest read it.
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.manage','accounts.view','audit.view','company.update','company.view','fy.manage','fy.unlock','fy.view','members.invite','members.manage','members.view','roles.manage','roles.view']
 WHERE "company_id" IS NULL AND "name" = 'Owner';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.manage','accounts.view','audit.view','company.update','company.view','fy.manage','fy.view','members.invite','members.manage','members.view','roles.manage','roles.view']
 WHERE "company_id" IS NULL AND "name" = 'Admin';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.manage','accounts.view','company.view','fy.view','members.view','roles.view']
 WHERE "company_id" IS NULL AND "name" = 'Accountant';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.view','company.view','fy.view']
 WHERE "company_id" IS NULL AND "name" = 'Data Entry';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.view','company.view','fy.view','members.view']
 WHERE "company_id" IS NULL AND "name" = 'Viewer';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.view','audit.view','company.view','fy.view','members.view','roles.view']
 WHERE "company_id" IS NULL AND "name" = 'Auditor';
ALTER TABLE "app"."roles" FORCE ROW LEVEL SECURITY;

-- ===== 2. Account groups ==================================================================================
CREATE TABLE "app"."account_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "account_groups_pkey" PRIMARY KEY ("id")
);
-- Composite key: children and ledgers reference (company_id, id), so a row can never point into another company (D-005).
CREATE UNIQUE INDEX "account_groups_company_id_id_key" ON "app"."account_groups"("company_id", "id");
-- Names are unique per company ignoring case ("Sales" and "sales" would be the same thing to a person).
CREATE UNIQUE INDEX "account_groups_company_name_key" ON "app"."account_groups"("company_id", lower("name"));
CREATE INDEX "account_groups_company_parent_idx" ON "app"."account_groups"("company_id", "parent_id");
ALTER TABLE "app"."account_groups" ADD CONSTRAINT "account_groups_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."account_groups" ADD CONSTRAINT "account_groups_parent_fkey"
  FOREIGN KEY ("company_id", "parent_id") REFERENCES "app"."account_groups"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."account_groups" ADD CONSTRAINT "account_groups_name_valid"
  CHECK (btrim("name") = "name" AND length("name") BETWEEN 1 AND 100 AND "name" !~ '[[:cntrl:]]');
ALTER TABLE "app"."account_groups" ADD CONSTRAINT "account_groups_nature_valid"
  CHECK ("nature" IN ('asset', 'liability', 'income', 'expense'));
ALTER TABLE "app"."account_groups" ADD CONSTRAINT "account_groups_not_own_parent" CHECK ("parent_id" IS DISTINCT FROM "id");

-- ===== 3. Ledgers =========================================================================================
CREATE TABLE "app"."ledgers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "ledgers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ledgers_company_id_id_key" ON "app"."ledgers"("company_id", "id");
CREATE UNIQUE INDEX "ledgers_company_name_key" ON "app"."ledgers"("company_id", lower("name"));
CREATE UNIQUE INDEX "ledgers_company_code_key" ON "app"."ledgers"("company_id", lower("code")) WHERE "code" IS NOT NULL;
CREATE INDEX "ledgers_company_group_idx" ON "app"."ledgers"("company_id", "group_id");
ALTER TABLE "app"."ledgers" ADD CONSTRAINT "ledgers_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ledgers" ADD CONSTRAINT "ledgers_group_fkey"
  FOREIGN KEY ("company_id", "group_id") REFERENCES "app"."account_groups"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ledgers" ADD CONSTRAINT "ledgers_name_valid"
  CHECK (btrim("name") = "name" AND length("name") BETWEEN 1 AND 100 AND "name" !~ '[[:cntrl:]]');
ALTER TABLE "app"."ledgers" ADD CONSTRAINT "ledgers_code_valid"
  CHECK ("code" IS NULL OR "code" ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,19}$');
ALTER TABLE "app"."ledgers" ADD CONSTRAINT "ledgers_description_valid"
  CHECK ("description" IS NULL OR (btrim("description") = "description" AND length("description") BETWEEN 1 AND 200 AND "description" !~ '[[:cntrl:]]'));

-- ===== 4. Structural guards (triggers, so they also bind direct SQL, not just the functions below) ========
-- Plain SECURITY INVOKER: they read only the rows the invoking role may see (the definer role in the functions).
CREATE FUNCTION "app"."account_groups_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
DECLARE
  v_parent record;
  v_cursor uuid;
  v_depth integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."company_id" <> OLD."company_id" OR NEW."nature" <> OLD."nature"
       OR NEW."is_system" <> OLD."is_system" THEN
      RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."is_system" AND (NEW."name" <> OLD."name" OR NEW."parent_id" IS DISTINCT FROM OLD."parent_id"
                            OR NEW."is_active" <> OLD."is_active") THEN
      RAISE EXCEPTION 'kg_system_protected' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;

  IF NEW."parent_id" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."parent_id" IS DISTINCT FROM OLD."parent_id") THEN
    SELECT g."nature", g."is_active" INTO v_parent
      FROM "app"."account_groups" g WHERE g."company_id" = NEW."company_id" AND g."id" = NEW."parent_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    -- A tree never mixes classes: a group has the class of its parent.
    IF v_parent."nature" <> NEW."nature" THEN
      RAISE EXCEPTION 'kg_nature_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT v_parent."is_active" THEN
      RAISE EXCEPTION 'kg_parent_inactive' USING ERRCODE = 'check_violation';
    END IF;
    -- Walk up from the new parent: reaching this very group is a cycle; the depth cap is a technical sanity
    -- limit (provisional, not a statutory number: see ca-review-items.md), so a bug cannot build an endless chain.
    v_cursor := NEW."parent_id";
    v_depth := 1;
    WHILE v_cursor IS NOT NULL LOOP
      IF TG_OP = 'UPDATE' AND v_cursor = NEW."id" THEN
        RAISE EXCEPTION 'kg_group_cycle' USING ERRCODE = 'check_violation';
      END IF;
      v_depth := v_depth + 1;
      IF v_depth > 10 THEN
        RAISE EXCEPTION 'kg_group_too_deep' USING ERRCODE = 'check_violation';
      END IF;
      SELECT g."parent_id" INTO v_cursor
        FROM "app"."account_groups" g WHERE g."company_id" = NEW."company_id" AND g."id" = v_cursor;
    END LOOP;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Deactivating needs an empty group; re-activating needs an active parent.
    IF OLD."is_active" AND NOT NEW."is_active" THEN
      IF EXISTS (SELECT 1 FROM "app"."account_groups" c
                  WHERE c."company_id" = NEW."company_id" AND c."parent_id" = NEW."id" AND c."is_active")
         OR EXISTS (SELECT 1 FROM "app"."ledgers" l
                     WHERE l."company_id" = NEW."company_id" AND l."group_id" = NEW."id" AND l."is_active") THEN
        RAISE EXCEPTION 'kg_group_not_empty' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT OLD."is_active" AND NEW."is_active" AND NEW."parent_id" IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM "app"."account_groups" p
                      WHERE p."company_id" = NEW."company_id" AND p."id" = NEW."parent_id" AND p."is_active") THEN
        RAISE EXCEPTION 'kg_parent_inactive' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "account_groups_guard" BEFORE INSERT OR UPDATE ON "app"."account_groups"
  FOR EACH ROW EXECUTE FUNCTION "app"."account_groups_guard"();

CREATE FUNCTION "app"."ledgers_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
DECLARE
  v_group record;
  v_old_nature text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."id" <> OLD."id" OR NEW."company_id" <> OLD."company_id") THEN
    RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' OR NEW."group_id" <> OLD."group_id" OR (NEW."is_active" AND NOT OLD."is_active") THEN
    SELECT g."nature", g."is_active" INTO v_group
      FROM "app"."account_groups" g WHERE g."company_id" = NEW."company_id" AND g."id" = NEW."group_id";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF NOT v_group."is_active" AND NEW."is_active" THEN
      RAISE EXCEPTION 'kg_group_inactive' USING ERRCODE = 'check_violation';
    END IF;
    -- Moving a ledger to a group of another class would silently restate what it means: refused.
    IF TG_OP = 'UPDATE' AND NEW."group_id" <> OLD."group_id" THEN
      SELECT g."nature" INTO v_old_nature
        FROM "app"."account_groups" g WHERE g."company_id" = OLD."company_id" AND g."id" = OLD."group_id";
      IF v_old_nature IS DISTINCT FROM v_group."nature" THEN
        RAISE EXCEPTION 'kg_nature_mismatch' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "ledgers_guard" BEFORE INSERT OR UPDATE ON "app"."ledgers"
  FOR EACH ROW EXECUTE FUNCTION "app"."ledgers_guard"();

-- Masters are never deleted: they are deactivated (their history, and later their postings, must stay readable).
-- A trigger rather than only a missing GRANT, so it also stops the owner and a maintenance session by accident.
CREATE FUNCTION "app"."masters_reject_delete"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  RAISE EXCEPTION 'kg_no_delete' USING ERRCODE = 'restrict_violation';
END
$$;
CREATE TRIGGER "account_groups_no_delete" BEFORE DELETE ON "app"."account_groups"
  FOR EACH ROW EXECUTE FUNCTION "app"."masters_reject_delete"();
CREATE TRIGGER "account_groups_no_truncate" BEFORE TRUNCATE ON "app"."account_groups"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."masters_reject_delete"();
CREATE TRIGGER "ledgers_no_delete" BEFORE DELETE ON "app"."ledgers"
  FOR EACH ROW EXECUTE FUNCTION "app"."masters_reject_delete"();
CREATE TRIGGER "ledgers_no_truncate" BEFORE TRUNCATE ON "app"."ledgers"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."masters_reject_delete"();

-- Audit capture on both tables (full row images: names and codes are business data, not personal data).
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."account_groups"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."ledgers"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();

-- ===== 5. Row-level security and grants ===================================================================
ALTER TABLE "app"."account_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."account_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "account_groups_select_company" ON "app"."account_groups" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('accounts.view'));
CREATE POLICY "account_groups_definer_select" ON "app"."account_groups" FOR SELECT TO app_definer USING (true);
CREATE POLICY "account_groups_definer_insert" ON "app"."account_groups" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "account_groups_definer_update" ON "app"."account_groups" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."account_groups" TO app_runtime;
GRANT SELECT, INSERT ON "app"."account_groups" TO app_definer;
-- Class, system flag, company and id never change: only these columns can be updated, and only by the definer role.
GRANT UPDATE ("name", "parent_id", "is_active") ON "app"."account_groups" TO app_definer;

ALTER TABLE "app"."ledgers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."ledgers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "ledgers_select_company" ON "app"."ledgers" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('accounts.view'));
CREATE POLICY "ledgers_definer_select" ON "app"."ledgers" FOR SELECT TO app_definer USING (true);
CREATE POLICY "ledgers_definer_insert" ON "app"."ledgers" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "ledgers_definer_update" ON "app"."ledgers" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."ledgers" TO app_runtime;
GRANT SELECT, INSERT ON "app"."ledgers" TO app_definer;
GRANT UPDATE ("group_id", "name", "code", "description", "is_active") ON "app"."ledgers" TO app_definer;

-- ===== 6. Write functions (review checklist as in Phase 1A) ===============================================
-- owner app_definer | SET search_path = '' | schema-qualified | permission re-checked here | company from the verified
-- context (never an argument) | EXECUTE only app_runtime | no dynamic SQL.
-- PROVISIONAL technical caps (resource guards, not statutory): 500 groups and 10 000 ledgers per company.

CREATE FUNCTION "app"."create_account_group"(p_name text, p_parent_id uuid, p_nature text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
  v_name text := btrim(coalesce(p_name, ''));
  v_nature text := p_nature;
  v_parent_nature text;
  v_id uuid;
BEGIN
  IF length(v_name) NOT BETWEEN 1 AND 100 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_parent_id IS NOT NULL THEN
    SELECT g."nature" INTO v_parent_nature
      FROM "app"."account_groups" g WHERE g."company_id" = v_company AND g."id" = p_parent_id;
    IF v_parent_nature IS NULL THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_nature IS NOT NULL AND v_nature <> v_parent_nature THEN
      RAISE EXCEPTION 'kg_nature_mismatch' USING ERRCODE = 'check_violation';
    END IF;
    v_nature := v_parent_nature;
  END IF;
  IF v_nature IS NULL OR v_nature NOT IN ('asset', 'liability', 'income', 'expense') THEN
    RAISE EXCEPTION 'kg_invalid_nature' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF (SELECT count(*) FROM "app"."account_groups" g WHERE g."company_id" = v_company) >= 500 THEN
    RAISE EXCEPTION 'kg_limit_reached' USING ERRCODE = 'program_limit_exceeded';
  END IF;
  BEGIN
    INSERT INTO "app"."account_groups" ("company_id", "parent_id", "name", "nature", "created_by")
    VALUES (v_company, p_parent_id, v_name, v_nature, "app"."current_user_id"())
    RETURNING "id" INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
  RETURN v_id;
END
$$;

CREATE FUNCTION "app"."update_account_group"(p_id uuid, p_name text, p_parent_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
  v_name text := btrim(coalesce(p_name, ''));
BEGIN
  IF length(v_name) NOT BETWEEN 1 AND 100 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM "app"."account_groups" g WHERE g."id" = p_id AND g."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  BEGIN
    UPDATE "app"."account_groups" SET "name" = v_name, "parent_id" = p_parent_id WHERE "id" = p_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
END
$$;

CREATE FUNCTION "app"."set_account_group_active"(p_id uuid, p_active boolean) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
BEGIN
  IF p_active IS NULL THEN
    RAISE EXCEPTION 'kg_invalid_status' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM "app"."account_groups" g WHERE g."id" = p_id AND g."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  UPDATE "app"."account_groups" SET "is_active" = p_active WHERE "id" = p_id;
END
$$;

CREATE FUNCTION "app"."create_ledger"(p_group_id uuid, p_name text, p_code text, p_description text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_id uuid;
BEGIN
  IF length(v_name) NOT BETWEEN 1 AND 100 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_code IS NOT NULL AND v_code !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,19}$' THEN
    RAISE EXCEPTION 'kg_invalid_code' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_description IS NOT NULL AND (length(v_description) > 200 OR v_description ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_description' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF (SELECT count(*) FROM "app"."ledgers" l WHERE l."company_id" = v_company) >= 10000 THEN
    RAISE EXCEPTION 'kg_limit_reached' USING ERRCODE = 'program_limit_exceeded';
  END IF;
  BEGIN
    INSERT INTO "app"."ledgers" ("company_id", "group_id", "name", "code", "description", "created_by")
    VALUES (v_company, p_group_id, v_name, v_code, v_description, "app"."current_user_id"())
    RETURNING "id" INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
  RETURN v_id;
END
$$;

CREATE FUNCTION "app"."update_ledger"(p_id uuid, p_group_id uuid, p_name text, p_code text, p_description text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
BEGIN
  IF length(v_name) NOT BETWEEN 1 AND 100 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_name' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_code IS NOT NULL AND v_code !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,19}$' THEN
    RAISE EXCEPTION 'kg_invalid_code' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_description IS NOT NULL AND (length(v_description) > 200 OR v_description ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_description' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM "app"."ledgers" l WHERE l."id" = p_id AND l."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  BEGIN
    UPDATE "app"."ledgers"
       SET "group_id" = p_group_id, "name" = v_name, "code" = v_code, "description" = v_description
     WHERE "id" = p_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
END
$$;

CREATE FUNCTION "app"."set_ledger_active"(p_id uuid, p_active boolean) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
BEGIN
  IF p_active IS NULL THEN
    RAISE EXCEPTION 'kg_invalid_status' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM "app"."ledgers" l WHERE l."id" = p_id AND l."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  UPDATE "app"."ledgers" SET "is_active" = p_active WHERE "id" = p_id;
END
$$;

-- The PROVISIONAL starter chart. Group names, parents and classes follow the structure Tally's help page lists for its
-- predefined groups (https://help.tallysolutions.com/ledgers-and-groups-in-tallyprime/, read 2026-11-30); the page
-- does not state a class per group, so each class below is an INFERENCE from the section headings, and two Tally
-- groups whose class the page does not state (Branch/Divisions, Suspense A/c) are deliberately left out. None of this
-- is CA-reviewed (CA-05). Only for a company that has no groups and no ledgers yet; every group stays editable.
CREATE FUNCTION "app"."apply_starter_chart"() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
  v_user uuid := "app"."current_user_id"();
  -- Parallel arrays, parents listed before their children: (name, parent name or '', class).
  v_names text[] := ARRAY[
    'Capital Account', 'Current Assets', 'Current Liabilities', 'Direct Expenses', 'Direct Incomes', 'Fixed Assets',
    'Indirect Expenses', 'Indirect Incomes', 'Investments', 'Loans (Liability)', 'Misc. Expenses (ASSET)',
    'Purchase Accounts', 'Sales Accounts',
    'Reserves & Surplus', 'Bank Accounts', 'Cash-in-hand', 'Deposits (Asset)', 'Loans & Advances (Asset)',
    'Stock-in-hand', 'Sundry Debtors', 'Duties & Taxes', 'Provisions', 'Sundry Creditors', 'Bank OD A/c',
    'Secured Loans', 'Unsecured Loans'];
  v_parents text[] := ARRAY[
    '', '', '', '', '', '', '', '', '', '', '', '', '',
    'Capital Account', 'Current Assets', 'Current Assets', 'Current Assets', 'Current Assets', 'Current Assets',
    'Current Assets', 'Current Liabilities', 'Current Liabilities', 'Current Liabilities', 'Loans (Liability)',
    'Loans (Liability)', 'Loans (Liability)'];
  v_natures text[] := ARRAY[
    'liability', 'asset', 'liability', 'expense', 'income', 'asset', 'expense', 'income', 'asset', 'liability',
    'asset', 'expense', 'income',
    'liability', 'asset', 'asset', 'asset', 'asset', 'asset', 'asset', 'liability', 'liability', 'liability',
    'liability', 'liability', 'liability'];
  v_parent_id uuid;
  v_count integer := 0;
  i integer;
BEGIN
  -- One at a time per company, and only into an empty chart.
  PERFORM pg_advisory_xact_lock(1002, hashtext(v_company::text));
  IF EXISTS (SELECT 1 FROM "app"."account_groups" g WHERE g."company_id" = v_company)
     OR EXISTS (SELECT 1 FROM "app"."ledgers" l WHERE l."company_id" = v_company) THEN
    RAISE EXCEPTION 'kg_chart_not_empty' USING ERRCODE = 'check_violation';
  END IF;
  FOR i IN 1 .. cardinality(v_names) LOOP
    v_parent_id := NULL;
    IF v_parents[i] <> '' THEN
      SELECT g."id" INTO v_parent_id FROM "app"."account_groups" g
       WHERE g."company_id" = v_company AND g."name" = v_parents[i];
    END IF;
    INSERT INTO "app"."account_groups" ("company_id", "parent_id", "name", "nature", "created_by")
    VALUES (v_company, v_parent_id, v_names[i], v_natures[i], v_user);
    v_count := v_count + 1;
  END LOOP;
  PERFORM "app"."record_audit_event"('accounts.starter_chart_applied', 'account_groups', NULL,
                                     jsonb_build_object('groups', v_count, 'provisional', true));
  RETURN v_count;
END
$$;

REVOKE ALL ON FUNCTION
  "app"."create_account_group"(text, uuid, text), "app"."update_account_group"(uuid, text, uuid),
  "app"."set_account_group_active"(uuid, boolean), "app"."create_ledger"(uuid, text, text, text),
  "app"."update_ledger"(uuid, uuid, text, text, text), "app"."set_ledger_active"(uuid, boolean),
  "app"."apply_starter_chart"()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  "app"."create_account_group"(text, uuid, text), "app"."update_account_group"(uuid, text, uuid),
  "app"."set_account_group_active"(uuid, boolean), "app"."create_ledger"(uuid, text, text, text),
  "app"."update_ledger"(uuid, uuid, text, text, text), "app"."set_ledger_active"(uuid, boolean),
  "app"."apply_starter_chart"()
  TO app_runtime;
COMMENT ON FUNCTION "app"."create_account_group"(text, uuid, text) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): creates a group of the CURRENT company; needs accounts.manage; a child takes its parent''s class. Reviewed in D-051.';
COMMENT ON FUNCTION "app"."update_account_group"(uuid, text, uuid) IS
  'SECURITY DEFINER: renames / moves a group of the CURRENT company; needs accounts.manage; cycles, class changes and system groups refused by the account_groups_guard trigger. Reviewed in D-051.';
COMMENT ON FUNCTION "app"."set_account_group_active"(uuid, boolean) IS
  'SECURITY DEFINER: (de)activates a group of the CURRENT company; needs accounts.manage; a group with active children or ledgers cannot be deactivated. Reviewed in D-051.';
COMMENT ON FUNCTION "app"."create_ledger"(uuid, text, text, text) IS
  'SECURITY DEFINER: creates a ledger in a group of the CURRENT company; needs accounts.manage. No amount of any kind (opening balances are Q-017). Reviewed in D-051.';
COMMENT ON FUNCTION "app"."update_ledger"(uuid, uuid, text, text, text) IS
  'SECURITY DEFINER: edits a ledger of the CURRENT company; needs accounts.manage; a move to a group of another class is refused. Reviewed in D-051.';
COMMENT ON FUNCTION "app"."set_ledger_active"(uuid, boolean) IS
  'SECURITY DEFINER: (de)activates a ledger of the CURRENT company; needs accounts.manage; re-activation needs an active group. Reviewed in D-051.';
COMMENT ON FUNCTION "app"."apply_starter_chart"() IS
  'SECURITY DEFINER: loads the PROVISIONAL starter groups into an EMPTY chart of the CURRENT company; needs accounts.manage. Not CA-reviewed (CA-05). Reviewed in D-051.';

GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."create_account_group"(text, uuid, text) OWNER TO app_definer;
ALTER FUNCTION "app"."update_account_group"(uuid, text, uuid) OWNER TO app_definer;
ALTER FUNCTION "app"."set_account_group_active"(uuid, boolean) OWNER TO app_definer;
ALTER FUNCTION "app"."create_ledger"(uuid, text, text, text) OWNER TO app_definer;
ALTER FUNCTION "app"."update_ledger"(uuid, uuid, text, text, text) OWNER TO app_definer;
ALTER FUNCTION "app"."set_ledger_active"(uuid, boolean) OWNER TO app_definer;
ALTER FUNCTION "app"."apply_starter_chart"() OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
