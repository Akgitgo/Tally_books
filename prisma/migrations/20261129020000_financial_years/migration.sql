-- Phase 1A, migration 3 of 4 (decision D-042; INV-08 structure; neutral to Q-005, Q-008, Q-017).
-- Runs as `app_owner`. Financial years: states `open` and `locked` only. The `closed` state, year-end, carry-forward
-- and the re-open policy for closed years are Phase 5 / Q-005 and are NOT decided here. Which date a voucher may
-- carry (INV-08 at posting time) arrives with vouchers in Phase 1C.
--
-- `btree_gist` (needed by the overlap exclusion constraint) is created by scripts/db/bootstrap.mjs as the platform
-- admin, NOT by this migration: an extension is a cluster-trust decision (SD-13), not something the migration
-- role should be relying on a platform loophole to create.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
    RAISE EXCEPTION 'extension btree_gist is required: run `pnpm db:setup` (scripts/db/bootstrap.mjs creates it as the platform admin)';
  END IF;
END
$$;

CREATE TABLE "app"."financial_years" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "status_reason" TEXT,
    "status_changed_at" TIMESTAMPTZ(6),
    "status_changed_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "financial_years_pkey" PRIMARY KEY ("id")
);
-- Composite key so later tables can reference (company_id, financial_year_id) and never cross companies (D-005).
CREATE UNIQUE INDEX "financial_years_company_id_id_key" ON "app"."financial_years"("company_id", "id");
CREATE UNIQUE INDEX "financial_years_company_id_label_key" ON "app"."financial_years"("company_id", "label");
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_label_valid"
  CHECK (btrim("label") = "label" AND length("label") BETWEEN 1 AND 30 AND "label" !~ '[[:cntrl:]]');
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_dates_ordered" CHECK ("end_date" > "start_date");
-- Technical SANITY limits (typo guards such as the year 2062), NOT statutory rules: CA to confirm (ca-review-items.md).
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_dates_sane"
  CHECK ("start_date" >= DATE '1900-01-01' AND "end_date" <= DATE '2100-12-31' AND ("end_date" - "start_date") <= 732);
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_status_valid" CHECK ("status" IN ('open', 'locked'));
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_reason_length"
  CHECK ("status_reason" IS NULL OR length("status_reason") <= 500);
-- INV-08: the financial years of one company never overlap (both end dates are inclusive).
ALTER TABLE "app"."financial_years" ADD CONSTRAINT "financial_years_no_overlap"
  EXCLUDE USING gist ("company_id" WITH =, daterange("start_date", "end_date", '[]') WITH &&);

CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."financial_years"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();

ALTER TABLE "app"."financial_years" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."financial_years" FORCE ROW LEVEL SECURITY;
CREATE POLICY "financial_years_select_company" ON "app"."financial_years" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('fy.view'));
CREATE POLICY "financial_years_definer_select" ON "app"."financial_years" FOR SELECT TO app_definer USING (true);
CREATE POLICY "financial_years_definer_insert" ON "app"."financial_years" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "financial_years_definer_update" ON "app"."financial_years" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);

GRANT SELECT ON "app"."financial_years" TO app_runtime;
GRANT SELECT, INSERT ON "app"."financial_years" TO app_definer;
-- Dates, label and company are immutable once created: the definer role can change the lock state and nothing else.
GRANT UPDATE ("status", "status_reason", "status_changed_at", "status_changed_by") ON "app"."financial_years" TO app_definer;

-- ===== Functions (same review checklist as migration 2) ==================================================
CREATE FUNCTION "app"."create_financial_year"(p_label text, p_start_date date, p_end_date date) RETURNS uuid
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

-- Lock needs fy.manage; re-opening a locked year needs fy.unlock AND a written reason (provisional policy).
CREATE FUNCTION "app"."set_financial_year_status"(p_id uuid, p_status text, p_reason text) RETURNS void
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
  IF p_status = 'open' AND (v_reason IS NULL OR length(v_reason) < 5) THEN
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

REVOKE ALL ON FUNCTION "app"."create_financial_year"(text, date, date), "app"."set_financial_year_status"(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."create_financial_year"(text, date, date), "app"."set_financial_year_status"(uuid, text, text) TO app_runtime;
COMMENT ON FUNCTION "app"."create_financial_year"(text, date, date) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): creates a financial year of the CURRENT company; needs fy.manage; overlap refused by the exclusion constraint. Reviewed in D-042.';
COMMENT ON FUNCTION "app"."set_financial_year_status"(uuid, text, text) IS
  'SECURITY DEFINER: locks (fy.manage) or re-opens (fy.unlock + reason) a financial year of the CURRENT company. Reviewed in D-042.';

GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."create_financial_year"(text, date, date) OWNER TO app_definer;
ALTER FUNCTION "app"."set_financial_year_status"(uuid, text, text) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
