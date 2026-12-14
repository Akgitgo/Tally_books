-- Phase 1B, migration 2 (decision D-051). Runs as `app_owner`.
-- Two simultaneous creations of overlapping financial years for ONE company could, under load, end with PostgreSQL
-- reporting "deadlock detected" for one of them instead of the intended `kg_fy_overlap` (both inserts wait for the
-- other's exclusion-constraint check). The invariant (INV-08: never two overlapping years) held either way; the
-- user-facing message did not. The function now takes a per-company advisory lock first, exactly like the last-owner
-- rule and the starter chart, so the second call waits, then sees the first call's committed row and is refused with
-- a clean `kg_fy_overlap`. Behaviour is otherwise identical to migration 20261129020000.
--
-- The function is owned by app_definer: it is replaced as that role (app_owner may SET ROLE to it, the same
-- mechanism migration 20261129000000 uses) with CREATE on the schema granted for these statements only. Its ACL and
-- comment are kept by CREATE OR REPLACE.
GRANT CREATE ON SCHEMA "app" TO app_definer;
SET ROLE app_definer;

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
     OR p_start_date < DATE '1900-01-01' OR p_end_date > DATE '2100-12-31' OR (p_end_date - p_start_date) > 732 THEN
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

RESET ROLE;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
