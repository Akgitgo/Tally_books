-- Owner-confirmed CA register edits of 2026-12-01 (D-058). Runs as `app_owner`.
--   CA-03 / provisional constants: date bounds are now 2000-01-01 to 2100-12-31 (were 1900): financial years, the books-begin
--     date, voucher dates (draft save, reversal date).
--   CA-04: the written reason for re-opening a locked financial year must be at least 30 characters (was 5).
-- The reversal REASON keeps its own, unchanged minimum (5 characters): the register edit concerns the financial-year re-open.
-- Behaviour is otherwise identical to the migrations the functions came from (their bodies are re-created verbatim apart
-- from the constants above). The functions are owned by app_definer and are replaced as that role, exactly as migration
-- 20261130010000 does; their ACL and comments are kept by CREATE OR REPLACE.

-- Table constraints (existing rows are all 2026 demo/test data and satisfy the narrower range).
ALTER TABLE "app"."financial_years" DROP CONSTRAINT "financial_years_dates_sane";
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_dates_sane"
  CHECK ("start_date" >= DATE '2000-01-01' AND "end_date" <= DATE '2100-12-31' AND ("end_date" - "start_date") <= 732);
ALTER TABLE "app"."vouchers" DROP CONSTRAINT "vouchers_date_sane";
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_date_sane"
  CHECK ("voucher_date" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31');

GRANT CREATE ON SCHEMA "app" TO app_definer;
SET ROLE app_definer;

-- from 20261129010000_company_and_membership_functions
CREATE OR REPLACE FUNCTION "app"."create_company"(p_name text, p_legal_name text, p_fy_start_month integer, p_books_begin_date date)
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
  IF p_books_begin_date IS NOT NULL AND p_books_begin_date NOT BETWEEN DATE '2000-01-01' AND DATE '2100-12-31' THEN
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

-- from 20261130010000_serialise_financial_year_creation
CREATE OR REPLACE FUNCTION "app"."create_financial_year"(p_label text, p_start_date date, p_end_date date) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('fy.manage');
  v_label text := btrim(p_label);
  v_id uuid;
BEGIN
  IF v_label IS NULL OR length(v_label) NOT BETWEEN 1 AND 30 OR v_label ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_invalid_label' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date <= p_start_date
     OR p_start_date < DATE '2000-01-01' OR p_end_date > DATE '2100-12-31' OR (p_end_date - p_start_date) > 732 THEN
    RAISE EXCEPTION 'kg_invalid_dates' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- One creation at a time per company (released at commit/rollback).
  PERFORM pg_advisory_xact_lock(1003, hashtext(v_company::text));
  BEGIN
    INSERT INTO "app"."financial_years" ("company_id", "label", "start_date", "end_date", "created_by")
    VALUES (v_company, v_label, p_start_date, p_end_date, "app"."current_user_id"())
    RETURNING "id" INTO v_id;
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE EXCEPTION 'kg_fy_overlap' USING ERRCODE = 'exclusion_violation';
    WHEN unique_violation THEN
      RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
  RETURN v_id;
END
$$;

-- from 20261129020000_financial_years
CREATE OR REPLACE FUNCTION "app"."set_financial_year_status"(p_id uuid, p_status text, p_reason text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid;
  v_current text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('open', 'locked') THEN
    RAISE EXCEPTION 'kg_invalid_status' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_company := "app"."assert_actor"(CASE p_status WHEN 'locked' THEN 'fy.manage' ELSE 'fy.unlock' END);
  IF v_reason IS NOT NULL AND (length(v_reason) > 500 OR v_reason ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_reason' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_status = 'open' AND (v_reason IS NULL OR length(v_reason) < 30) THEN
    RAISE EXCEPTION 'kg_reason_required' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT f."status" INTO v_current FROM "app"."financial_years" f
   WHERE f."id" = p_id AND f."company_id" = v_company FOR UPDATE;
  IF v_current IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_current <> p_status THEN
    UPDATE "app"."financial_years"
       SET "status" = p_status, "status_reason" = v_reason,
           "status_changed_at" = clock_timestamp(), "status_changed_by" = "app"."current_user_id"()
     WHERE "id" = p_id;
  END IF;
END
$$;

-- from 20261130020000_vouchers_and_posting
CREATE OR REPLACE FUNCTION "app"."save_voucher_draft"(p_id uuid, p_type text, p_date date, p_narration text, p_lines jsonb, p_idempotency_key text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.create');
  v_narration text := nullif(btrim(coalesce(p_narration, '')), '');
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_id uuid := p_id;
  v_status text;
  v_type text;
  v_count integer;
  v_line jsonb;
  v_ledger uuid;
  v_ledger_text text;
  v_debit text;
  v_credit text;
  v_line_narration text;
  i integer;
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('payment', 'receipt', 'contra', 'journal') THEN
    RAISE EXCEPTION 'kg_invalid_voucher_type' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_date IS NULL OR p_date < DATE '2000-01-01' OR p_date > DATE '2100-12-31' THEN
    RAISE EXCEPTION 'kg_invalid_date' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_narration IS NOT NULL AND (length(v_narration) > 500 OR v_narration ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_narration' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_key IS NOT NULL AND v_key !~ '^[A-Za-z0-9_-]{8,64}$' THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) > 200 THEN
    RAISE EXCEPTION 'kg_invalid_lines' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_count := jsonb_array_length(p_lines);

  IF v_id IS NULL THEN
    -- A repeated submission with the same key returns the voucher the first call created.
    IF v_key IS NOT NULL THEN
      SELECT x."id" INTO v_id FROM "app"."vouchers" x WHERE x."company_id" = v_company AND x."idempotency_key" = v_key;
      IF FOUND THEN
        RETURN v_id;
      END IF;
    END IF;
    INSERT INTO "app"."vouchers" ("company_id", "voucher_type", "voucher_date", "narration", "idempotency_key", "created_by")
    VALUES (v_company, p_type, p_date, v_narration, v_key, "app"."current_user_id"())
    RETURNING "id" INTO v_id;
  ELSE
    SELECT x."status", x."voucher_type" INTO v_status, v_type
      FROM "app"."vouchers" x WHERE x."id" = v_id AND x."company_id" = v_company FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    IF v_type <> p_type THEN
      RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    UPDATE "app"."vouchers" SET "voucher_date" = p_date, "narration" = v_narration WHERE "id" = v_id;
    DELETE FROM "app"."voucher_lines" WHERE "voucher_id" = v_id AND "company_id" = v_company;
  END IF;

  FOR i IN 0 .. v_count - 1 LOOP
    v_line := p_lines -> i;
    IF jsonb_typeof(v_line) <> 'object' THEN
      RAISE EXCEPTION 'kg_invalid_lines' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_ledger_text := v_line ->> 'ledger_id';
    IF v_ledger_text IS NULL OR v_ledger_text !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'kg_invalid_lines' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_ledger := v_ledger_text::uuid;
    -- Amounts are strings with at most two decimals; exactly one side carries an amount greater than zero.
    v_debit := nullif(btrim(coalesce(v_line ->> 'debit', '')), '');
    v_credit := nullif(btrim(coalesce(v_line ->> 'credit', '')), '');
    IF (v_debit IS NULL) = (v_credit IS NULL) THEN
      RAISE EXCEPTION 'kg_invalid_amount' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF (v_debit IS NOT NULL AND v_debit !~ '^[0-9]{1,16}(\.[0-9]{1,2})?$')
       OR (v_credit IS NOT NULL AND v_credit !~ '^[0-9]{1,16}(\.[0-9]{1,2})?$')
       OR jsonb_typeof(v_line -> 'debit') = 'number' OR jsonb_typeof(v_line -> 'credit') = 'number' THEN
      RAISE EXCEPTION 'kg_invalid_amount' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF coalesce(v_debit::numeric, v_credit::numeric) <= 0 THEN
      RAISE EXCEPTION 'kg_invalid_amount' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_line_narration := nullif(btrim(coalesce(v_line ->> 'narration', '')), '');
    IF v_line_narration IS NOT NULL AND (length(v_line_narration) > 200 OR v_line_narration ~ '[[:cntrl:]]') THEN
      RAISE EXCEPTION 'kg_invalid_narration' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    -- The ledger must be one of THIS company's and active (a draft cannot be built on a retired ledger).
    IF NOT EXISTS (SELECT 1 FROM "app"."ledgers" g WHERE g."id" = v_ledger AND g."company_id" = v_company) THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "app"."ledgers" g WHERE g."id" = v_ledger AND g."company_id" = v_company AND g."is_active") THEN
      RAISE EXCEPTION 'kg_ledger_inactive' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO "app"."voucher_lines" ("company_id", "voucher_id", "line_no", "ledger_id", "debit", "credit", "narration")
    VALUES (v_company, v_id, i + 1, v_ledger, coalesce(v_debit::numeric(18,2), 0.00), coalesce(v_credit::numeric(18,2), 0.00), v_line_narration);
  END LOOP;
  RETURN v_id;
END
$$;

-- from 20261130020000_vouchers_and_posting
CREATE OR REPLACE FUNCTION "app"."reverse_voucher"(p_id uuid, p_reason text, p_date date) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.reverse');
  v_reason text := btrim(coalesce(p_reason, ''));
  v "app"."vouchers"%ROWTYPE;
  v_new uuid;
  v_number text;
BEGIN
  IF length(v_reason) < 5 OR length(v_reason) > 500 OR v_reason ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'kg_reason_required' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_date IS NULL OR p_date < DATE '2000-01-01' OR p_date > DATE '2100-12-31' THEN
    RAISE EXCEPTION 'kg_invalid_date' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT * INTO v FROM "app"."vouchers" x WHERE x."id" = p_id AND x."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v."status" <> 'posted' THEN
    RAISE EXCEPTION 'kg_not_reversible' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "app"."voucher_reversals" r WHERE r."original_id" = v."id") THEN
    RAISE EXCEPTION 'kg_already_reversed' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "app"."voucher_reversals" r WHERE r."reversal_id" = v."id") THEN
    RAISE EXCEPTION 'kg_not_reversible' USING ERRCODE = 'check_violation'; -- a reversal is never itself reversed
  END IF;
  INSERT INTO "app"."vouchers" ("company_id", "voucher_type", "voucher_date", "narration", "created_by")
  VALUES (v_company, v."voucher_type", p_date, left('Reversal of ' || v."number" || ': ' || v_reason, 500), "app"."current_user_id"())
  RETURNING "id" INTO v_new;
  INSERT INTO "app"."voucher_lines" ("company_id", "voucher_id", "line_no", "ledger_id", "debit", "credit", "narration")
  SELECT v_company, v_new, l."line_no", l."ledger_id", l."credit", l."debit", l."narration"
    FROM "app"."voucher_lines" l WHERE l."voucher_id" = v."id" AND l."company_id" = v_company ORDER BY l."line_no";
  v_number := "app"."post_voucher_core"(v_company, v_new, true); -- a retired ledger must not make a correction impossible
  INSERT INTO "app"."voucher_reversals" ("company_id", "original_id", "reversal_id", "reason", "reversed_by")
  VALUES (v_company, v."id", v_new, v_reason, "app"."current_user_id"());
  RETURN v_new;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
