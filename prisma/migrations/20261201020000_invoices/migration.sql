-- Phase 3a, migration 1 (D-058; docs/features/3a-invoices.md): sales invoices and purchase bills. Runs as `app_owner`.
-- An invoice IS a voucher of the new types `sales` or `purchase`: numbering, posting, reversal, replacement, audit and
-- immutability are the proven voucher engine, unchanged. This migration adds:
--   * the two voucher types in every check that lists the types (vouchers, counters, number formats) and in
--     `set_voucher_number_format`; the generic `save_voucher_draft` is NOT touched: it keeps refusing both new types
--     (`kg_invalid_voucher_type`), so the generic grid can never create or alter an invoice (AC-1);
--   * tables `invoices` (header), `invoice_lines` and `invoice_settings` (the company's Round Off ledger): composite
--     company foreign keys, money in `app.money_amount`, CHECKs that prove the arithmetic again at the table level
--     (amount = quantity x rate exactly; total = floor(subtotal + 0.5); round_off = total - subtotal), row-level
--     security ENABLE + FORCE, SELECT-only for the application role;
--   * immutability triggers (a posted or discarded invoice and its lines can never change; nothing is deleted or
--     truncated), audit capture, and the reviewed SECURITY DEFINER functions `save_invoice_draft` and
--     `set_round_off_ledger`; `create_replacement_draft` is re-created with ONE addition: it also copies the invoice
--     header and lines when the original is an invoice.
-- ALL arithmetic is exact `numeric` in SQL, never a float, and a rule that is not in the owner-confirmed register
-- (CA-12: only the final total is rounded, to the whole rupee, exactly .50 up) is not invented: a line amount with more
-- than two decimals is REFUSED (`kg_line_amount_inexact`), never rounded (D-027). No tax, discount or stock exists here.

-- ===== 1. The two new voucher types ========================================================================
ALTER TABLE "app"."vouchers" DROP CONSTRAINT "vouchers_type_valid";
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_type_valid"
  CHECK ("voucher_type" IN ('payment', 'receipt', 'contra', 'journal', 'sales', 'purchase'));
ALTER TABLE "app"."voucher_sequences" DROP CONSTRAINT "voucher_sequences_type_valid";
ALTER TABLE "app"."voucher_sequences" ADD CONSTRAINT "voucher_sequences_type_valid"
  CHECK ("voucher_type" IN ('payment', 'receipt', 'contra', 'journal', 'sales', 'purchase'));
ALTER TABLE "app"."voucher_number_formats" DROP CONSTRAINT "voucher_number_formats_type_valid";
ALTER TABLE "app"."voucher_number_formats" ADD CONSTRAINT "voucher_number_formats_type_valid"
  CHECK ("voucher_type" IN ('payment', 'receipt', 'contra', 'journal', 'sales', 'purchase'));

-- ===== 2. Tables ===========================================================================================
-- One row per invoice voucher. `kind` always equals the voucher's type (the guard trigger checks it).
CREATE TABLE "app"."invoices" (
    "voucher_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "party_ledger_id" UUID NOT NULL,
    "due_date" DATE,
    "party_reference" TEXT,
    "notes" TEXT,
    "subtotal" "app"."money_amount" NOT NULL,
    "round_off" "app"."money_amount" NOT NULL,
    "total" "app"."money_amount" NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("voucher_id")
);
CREATE UNIQUE INDEX "invoices_company_voucher_key" ON "app"."invoices"("company_id", "voucher_id");
CREATE INDEX "invoices_company_kind_idx" ON "app"."invoices"("company_id", "kind", "voucher_id");
CREATE INDEX "invoices_company_party_idx" ON "app"."invoices"("company_id", "party_ledger_id");
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_voucher_fkey"
  FOREIGN KEY ("company_id", "voucher_id") REFERENCES "app"."vouchers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_party_fkey"
  FOREIGN KEY ("company_id", "party_ledger_id") REFERENCES "app"."ledgers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_kind_valid" CHECK ("kind" IN ('sales', 'purchase'));
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_due_date_sane"
  CHECK ("due_date" IS NULL OR "due_date" BETWEEN DATE '2000-01-01' AND DATE '2100-12-31');
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_reference_valid"
  CHECK ("party_reference" IS NULL OR (length("party_reference") BETWEEN 1 AND 60 AND "party_reference" !~ '[[:cntrl:]]'));
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_notes_valid"
  CHECK ("notes" IS NULL OR (length("notes") BETWEEN 1 AND 500 AND "notes" !~ '[[:cntrl:]]'));
-- CA-12 at the table level: the total is the whole-rupee amount floor(subtotal + 0.5) (50 paise or more goes up), the
-- round-off is exactly the difference, and a total of zero cannot exist. Exact numeric arithmetic, no rounding function.
ALTER TABLE "app"."invoices" ADD CONSTRAINT "invoices_amounts_valid" CHECK (
  "subtotal" > 0
  AND "total" > 0
  AND "total" = floor("subtotal" + 0.5)
  AND "round_off" = "total" - "subtotal"
  AND "round_off" BETWEEN -0.49 AND 0.50
);

CREATE TABLE "app"."invoice_lines" (
    "voucher_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "company_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" NUMERIC(15,3) NOT NULL,
    "rate" "app"."money_amount" NOT NULL,
    "amount" "app"."money_amount" NOT NULL,
    "ledger_id" UUID NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("voucher_id", "line_no")
);
CREATE INDEX "invoice_lines_company_ledger_idx" ON "app"."invoice_lines"("company_id", "ledger_id");
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_fkey"
  FOREIGN KEY ("company_id", "voucher_id") REFERENCES "app"."invoices"("company_id", "voucher_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_ledger_fkey"
  FOREIGN KEY ("company_id", "ledger_id") REFERENCES "app"."ledgers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_line_no_valid" CHECK ("line_no" BETWEEN 1 AND 100);
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_description_valid"
  CHECK (length("description") BETWEEN 1 AND 200 AND "description" !~ '[[:cntrl:]]');
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_quantity_valid" CHECK ("quantity" > 0);
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_rate_valid" CHECK ("rate" >= 0);
-- D-027: the amount is EXACTLY quantity x rate. The domain allows two decimals at most, so a product with more
-- decimals cannot be stored at all (it is refused, never rounded).
ALTER TABLE "app"."invoice_lines" ADD CONSTRAINT "invoice_lines_amount_exact"
  CHECK ("amount" > 0 AND "amount" = "quantity" * "rate");

-- The company's choice of Round Off ledger (a row exists only once it was chosen).
CREATE TABLE "app"."invoice_settings" (
    "company_id" UUID NOT NULL,
    "round_off_ledger_id" UUID NOT NULL,

    CONSTRAINT "invoice_settings_pkey" PRIMARY KEY ("company_id")
);
ALTER TABLE "app"."invoice_settings" ADD CONSTRAINT "invoice_settings_round_off_ledger_fkey"
  FOREIGN KEY ("company_id", "round_off_ledger_id") REFERENCES "app"."ledgers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== 3. Immutability and structural guards (triggers: they also bind direct SQL) =========================
-- Plain SECURITY INVOKER, exactly like vouchers_guard / voucher_lines_guard: they read the parent voucher with the
-- privileges of the invoking role (the definer role inside the functions below; a superuser in tests).
CREATE FUNCTION "app"."invoices_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
DECLARE
  v_status text;
  v_type text;
  v_date date;
BEGIN
  SELECT v."status", v."voucher_type", v."voucher_date" INTO v_status, v_type, v_date
    FROM "app"."vouchers" v WHERE v."id" = NEW."voucher_id" AND v."company_id" = NEW."company_id";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  -- The header can be written only while its voucher is a draft (a posted or discarded invoice never changes).
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."voucher_id" <> OLD."voucher_id" OR NEW."company_id" <> OLD."company_id" OR NEW."kind" <> OLD."kind") THEN
    RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."kind" <> v_type THEN
    RAISE EXCEPTION 'kg_invalid_invoice_kind' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."due_date" IS NOT NULL AND NEW."due_date" < v_date THEN
    RAISE EXCEPTION 'kg_invalid_due_date' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "invoices_guard" BEFORE INSERT OR UPDATE ON "app"."invoices"
  FOR EACH ROW EXECUTE FUNCTION "app"."invoices_guard"();

-- Lines may be added or removed only while their voucher is a draft; they are never updated in place.
CREATE FUNCTION "app"."invoice_lines_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
DECLARE
  v_status text;
  v_voucher uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."voucher_id" ELSE NEW."voucher_id" END;
BEGIN
  SELECT v."status" INTO v_status FROM "app"."vouchers" v WHERE v."id" = v_voucher;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
CREATE TRIGGER "invoice_lines_guard" BEFORE INSERT OR UPDATE OR DELETE ON "app"."invoice_lines"
  FOR EACH ROW EXECUTE FUNCTION "app"."invoice_lines_guard"();

-- Nothing here is ever deleted or truncated (the reject function is the voucher engine's own).
CREATE TRIGGER "invoices_no_delete" BEFORE DELETE ON "app"."invoices"
  FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "invoices_no_truncate" BEFORE TRUNCATE ON "app"."invoices"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "invoice_lines_no_truncate" BEFORE TRUNCATE ON "app"."invoice_lines"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "invoice_settings_no_delete" BEFORE DELETE ON "app"."invoice_settings"
  FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "invoice_settings_no_truncate" BEFORE TRUNCATE ON "app"."invoice_settings"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();

-- ===== 4. Audit capture (full row images: amounts and descriptions are business data) ======================
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."invoices"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."invoice_lines"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."invoice_settings"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();

-- ===== 5. Row-level security and grants (the application role can only READ) =================================
ALTER TABLE "app"."invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY "invoices_select_company" ON "app"."invoices" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "invoices_definer_select" ON "app"."invoices" FOR SELECT TO app_definer USING (true);
CREATE POLICY "invoices_definer_insert" ON "app"."invoices" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "invoices_definer_update" ON "app"."invoices" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."invoices" TO app_runtime;
GRANT SELECT, INSERT ON "app"."invoices" TO app_definer;
-- Column-level: the voucher, company and kind of an invoice never change after it was created.
GRANT UPDATE ("party_ledger_id", "due_date", "party_reference", "notes", "subtotal", "round_off", "total")
  ON "app"."invoices" TO app_definer;

ALTER TABLE "app"."invoice_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."invoice_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY "invoice_lines_select_company" ON "app"."invoice_lines" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "invoice_lines_definer_select" ON "app"."invoice_lines" FOR SELECT TO app_definer USING (true);
CREATE POLICY "invoice_lines_definer_insert" ON "app"."invoice_lines" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "invoice_lines_definer_delete" ON "app"."invoice_lines" FOR DELETE TO app_definer USING (true);
GRANT SELECT ON "app"."invoice_lines" TO app_runtime;
-- DELETE is granted for replacing the lines of a DRAFT; the trigger above refuses it for any other voucher.
GRANT SELECT, INSERT, DELETE ON "app"."invoice_lines" TO app_definer;

ALTER TABLE "app"."invoice_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."invoice_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY "invoice_settings_select_company" ON "app"."invoice_settings" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "invoice_settings_definer_select" ON "app"."invoice_settings" FOR SELECT TO app_definer USING (true);
CREATE POLICY "invoice_settings_definer_insert" ON "app"."invoice_settings" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "invoice_settings_definer_update" ON "app"."invoice_settings" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."invoice_settings" TO app_runtime;
GRANT SELECT, INSERT ON "app"."invoice_settings" TO app_definer;
GRANT UPDATE ("round_off_ledger_id") ON "app"."invoice_settings" TO app_definer;

-- ===== 6. Functions (review checklist as in the voucher migration) ==========================================
-- owner app_definer | SET search_path = '' | schema-qualified | permission re-checked here | company from the verified
-- context (never an argument) | EXECUTE only app_runtime | no dynamic SQL.
-- No comment INSIDE a function body may use the words that the review gate looks for as SQL (from, join, execute ...).

-- Create or edit a DRAFT invoice or bill. `p_lines` is a JSON array of
--   {"description": "text", "quantity": "2.5", "rate": "10.50", "ledger_id": uuid}
-- with quantity and rate as decimal STRINGS (never JSON numbers). The database computes every amount exactly:
-- amount = quantity x rate (REFUSED when it has more than two decimals), subtotal = their sum, total = floor(subtotal + 0.5),
-- round_off = total - subtotal (CA-12), and writes the balanced voucher lines (AC-4) so the posting engine applies
-- unchanged at post_voucher.
CREATE FUNCTION "app"."save_invoice_draft"(p_id uuid, p_kind text, p_party uuid, p_date date, p_due date, p_reference text, p_notes text, p_lines jsonb, p_key text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.create');
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_key text := nullif(btrim(coalesce(p_key, '')), '');
  v_id uuid := p_id;
  v_sales boolean := (p_kind = 'sales');
  v_status text;
  v_type text;
  v_party_kind text;
  v_active boolean;
  v_count integer;
  v_line jsonb;
  v_text text;
  v_ledger uuid;
  v_description text;
  v_qty numeric;
  v_rate numeric;
  v_exact numeric;
  v_amount numeric;
  v_descriptions text[] := ARRAY[]::text[];
  v_ledgers uuid[] := ARRAY[]::uuid[];
  v_qtys numeric[] := ARRAY[]::numeric[];
  v_rates numeric[] := ARRAY[]::numeric[];
  v_amounts numeric[] := ARRAY[]::numeric[];
  v_group_ledgers uuid[] := ARRAY[]::uuid[];
  v_group_amounts numeric[] := ARRAY[]::numeric[];
  v_pos integer;
  v_subtotal numeric := 0;
  v_total numeric;
  v_round_off numeric;
  v_round_ledger uuid;
  v_ro_credit boolean;
  i integer;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('sales', 'purchase') THEN
    RAISE EXCEPTION 'kg_invalid_invoice_kind' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_date IS NULL OR p_date < DATE '2000-01-01' OR p_date > DATE '2100-12-31' THEN
    RAISE EXCEPTION 'kg_invalid_date' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_due IS NOT NULL AND (p_due < p_date OR p_due > DATE '2100-12-31') THEN
    RAISE EXCEPTION 'kg_invalid_due_date' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_reference IS NOT NULL AND (length(v_reference) > 60 OR v_reference ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_reference' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_notes IS NOT NULL AND (length(v_notes) > 500 OR v_notes ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'kg_invalid_notes' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_key IS NOT NULL AND v_key !~ '^[A-Za-z0-9_-]{8,64}$' THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'kg_invalid_invoice_lines' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_count := jsonb_array_length(p_lines);
  IF v_count < 1 OR v_count > 100 THEN
    RAISE EXCEPTION 'kg_invalid_invoice_lines' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- The party: an active ledger of THIS company that is marked as a customer or a supplier (either kind is accepted).
  IF p_party IS NULL THEN
    RAISE EXCEPTION 'kg_invalid_party' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT g."party_kind", g."is_active" INTO v_party_kind, v_active
    FROM "app"."ledgers" g WHERE g."id" = p_party AND g."company_id" = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_party_kind IS NULL THEN
    RAISE EXCEPTION 'kg_invalid_party' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT v_active THEN
    RAISE EXCEPTION 'kg_ledger_inactive' USING ERRCODE = 'check_violation';
  END IF;

  IF v_id IS NULL THEN
    -- A repeated submission with the same key returns the invoice the first call created (never another kind of voucher).
    IF v_key IS NOT NULL THEN
      SELECT x."id", x."voucher_type" INTO v_id, v_type
        FROM "app"."vouchers" x WHERE x."company_id" = v_company AND x."idempotency_key" = v_key;
      IF FOUND THEN
        IF v_type <> p_kind THEN
          RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
        END IF;
        RETURN v_id;
      END IF;
    END IF;
  ELSE
    SELECT x."status", x."voucher_type" INTO v_status, v_type
      FROM "app"."vouchers" x WHERE x."id" = v_id AND x."company_id" = v_company FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    IF v_type <> p_kind THEN
      RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;

  -- Pass 1: validate every line and compute its exact amount; nothing is written yet.
  FOR i IN 0 .. v_count - 1 LOOP
    v_line := p_lines -> i;
    IF jsonb_typeof(v_line) <> 'object' THEN
      RAISE EXCEPTION 'kg_invalid_invoice_lines' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF jsonb_typeof(v_line -> 'description') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'kg_invalid_line_description' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_description := btrim(v_line ->> 'description');
    IF length(v_description) NOT BETWEEN 1 AND 200 OR v_description ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'kg_invalid_line_description' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_text := v_line ->> 'ledger_id';
    IF jsonb_typeof(v_line -> 'ledger_id') IS DISTINCT FROM 'string'
       OR v_text !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
      RAISE EXCEPTION 'kg_invalid_invoice_lines' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_ledger := v_text::uuid;
    -- Quantity: a decimal string, greater than zero, at most 3 decimals (numeric(15,3): 12 integer digits).
    IF jsonb_typeof(v_line -> 'quantity') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'kg_invalid_quantity' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_text := btrim(v_line ->> 'quantity');
    IF v_text !~ '^[0-9]{1,12}(\.[0-9]{1,3})?$' THEN
      RAISE EXCEPTION 'kg_invalid_quantity' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_qty := v_text::numeric;
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'kg_invalid_quantity' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    -- Rate: a decimal string, zero or more, at most 2 decimals.
    IF jsonb_typeof(v_line -> 'rate') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'kg_invalid_rate' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_text := btrim(v_line ->> 'rate');
    IF v_text !~ '^[0-9]{1,16}(\.[0-9]{1,2})?$' THEN
      RAISE EXCEPTION 'kg_invalid_rate' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_rate := v_text::numeric;
    -- amount = quantity x rate, exactly. A product with more than two decimals is REFUSED, never rounded (D-027).
    v_exact := v_qty * v_rate;
    IF v_exact <> trunc(v_exact, 2) THEN
      RAISE EXCEPTION 'kg_line_amount_inexact' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF v_exact <= 0 THEN
      RAISE EXCEPTION 'kg_line_amount_zero' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF v_exact > 9999999999999999.99 THEN
      RAISE EXCEPTION 'kg_invalid_amount' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_amount := trunc(v_exact, 2); -- the product was just proven to have no digit beyond the second decimal
    -- The ledger must be an ACTIVE ledger of this company.
    SELECT g."is_active" INTO v_active FROM "app"."ledgers" g WHERE g."id" = v_ledger AND g."company_id" = v_company;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    IF NOT v_active THEN
      RAISE EXCEPTION 'kg_ledger_inactive' USING ERRCODE = 'check_violation';
    END IF;

    v_descriptions := array_append(v_descriptions, v_description);
    v_ledgers := array_append(v_ledgers, v_ledger);
    v_qtys := array_append(v_qtys, v_qty);
    v_rates := array_append(v_rates, v_rate);
    v_amounts := array_append(v_amounts, v_amount);
    -- One posting per distinct ledger, in order of first use.
    v_pos := array_position(v_group_ledgers, v_ledger);
    IF v_pos IS NULL THEN
      v_group_ledgers := array_append(v_group_ledgers, v_ledger);
      v_group_amounts := array_append(v_group_amounts, v_amount);
    ELSE
      v_group_amounts[v_pos] := v_group_amounts[v_pos] + v_amount;
    END IF;
    v_subtotal := v_subtotal + v_amount;
  END LOOP;

  -- CA-12: round ONLY the final total, to the whole rupee: below 50 paise goes down, 50 paise or more goes up.
  IF v_subtotal > 9999999999999999.99 THEN
    RAISE EXCEPTION 'kg_invalid_amount' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  v_total := floor(v_subtotal + 0.5);
  v_round_off := v_total - v_subtotal;
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'kg_invoice_total_zero' USING ERRCODE = 'check_violation';
  END IF;
  IF v_total > 9999999999999999 THEN
    RAISE EXCEPTION 'kg_invalid_amount' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_round_off <> 0 THEN
    SELECT s."round_off_ledger_id" INTO v_round_ledger FROM "app"."invoice_settings" s WHERE s."company_id" = v_company;
    IF v_round_ledger IS NULL THEN
      RAISE EXCEPTION 'kg_round_off_ledger_required' USING ERRCODE = 'check_violation';
    END IF;
    SELECT g."is_active" INTO v_active FROM "app"."ledgers" g WHERE g."id" = v_round_ledger AND g."company_id" = v_company;
    IF NOT FOUND OR NOT v_active THEN
      RAISE EXCEPTION 'kg_ledger_inactive' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Write the voucher and the header (or replace the contents of the existing draft).
  IF v_id IS NULL THEN
    INSERT INTO "app"."vouchers" ("company_id", "voucher_type", "voucher_date", "idempotency_key", "created_by")
    VALUES (v_company, p_kind, p_date, v_key, "app"."current_user_id"())
    RETURNING "id" INTO v_id;
    INSERT INTO "app"."invoices" ("voucher_id", "company_id", "kind", "party_ledger_id", "due_date", "party_reference", "notes", "subtotal", "round_off", "total")
    VALUES (v_id, v_company, p_kind, p_party, p_due, v_reference, v_notes, v_subtotal::numeric(18,2), v_round_off::numeric(18,2), v_total::numeric(18,2));
  ELSE
    UPDATE "app"."vouchers" SET "voucher_date" = p_date WHERE "id" = v_id AND "company_id" = v_company;
    DELETE FROM "app"."voucher_lines" WHERE "voucher_id" = v_id AND "company_id" = v_company;
    DELETE FROM "app"."invoice_lines" WHERE "voucher_id" = v_id AND "company_id" = v_company;
    UPDATE "app"."invoices"
       SET "party_ledger_id" = p_party, "due_date" = p_due, "party_reference" = v_reference, "notes" = v_notes,
           "subtotal" = v_subtotal::numeric(18,2), "round_off" = v_round_off::numeric(18,2), "total" = v_total::numeric(18,2)
     WHERE "voucher_id" = v_id AND "company_id" = v_company;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
  END IF;

  FOR i IN 1 .. v_count LOOP
    INSERT INTO "app"."invoice_lines" ("voucher_id", "line_no", "company_id", "description", "quantity", "rate", "amount", "ledger_id")
    VALUES (v_id, i, v_company, v_descriptions[i], v_qtys[i]::numeric(15,3), v_rates[i]::numeric(18,2), v_amounts[i]::numeric(18,2), v_ledgers[i]);
  END LOOP;

  -- AC-4: the postings. Sales: debit the party by the total; credit each distinct line ledger by the sum of its lines;
  -- a positive round-off is credited to the Round Off ledger, a negative one debited (by its absolute value).
  -- Purchase is the mirror image: credit the party, debit the line ledgers, positive round-off debited, negative credited.
  INSERT INTO "app"."voucher_lines" ("company_id", "voucher_id", "line_no", "ledger_id", "debit", "credit")
  VALUES (v_company, v_id, 1, p_party,
          (CASE WHEN v_sales THEN v_total ELSE 0 END)::numeric(18,2),
          (CASE WHEN v_sales THEN 0 ELSE v_total END)::numeric(18,2));
  FOR i IN 1 .. cardinality(v_group_ledgers) LOOP
    INSERT INTO "app"."voucher_lines" ("company_id", "voucher_id", "line_no", "ledger_id", "debit", "credit")
    VALUES (v_company, v_id, i + 1, v_group_ledgers[i],
            (CASE WHEN v_sales THEN 0 ELSE v_group_amounts[i] END)::numeric(18,2),
            (CASE WHEN v_sales THEN v_group_amounts[i] ELSE 0 END)::numeric(18,2));
  END LOOP;
  IF v_round_off <> 0 THEN
    v_ro_credit := (v_sales AND v_round_off > 0) OR (NOT v_sales AND v_round_off < 0);
    INSERT INTO "app"."voucher_lines" ("company_id", "voucher_id", "line_no", "ledger_id", "debit", "credit")
    VALUES (v_company, v_id, cardinality(v_group_ledgers) + 2, v_round_ledger,
            (CASE WHEN v_ro_credit THEN 0 ELSE abs(v_round_off) END)::numeric(18,2),
            (CASE WHEN v_ro_credit THEN abs(v_round_off) ELSE 0 END)::numeric(18,2));
  END IF;
  RETURN v_id;
END
$$;

-- The company's Round Off ledger (the screen offers to create a ledger named "Round Off"; no classification is
-- imposed). Needs company.update; an active ledger of the CURRENT company.
CREATE FUNCTION "app"."set_round_off_ledger"(p_ledger uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('company.update');
  v_active boolean;
BEGIN
  IF p_ledger IS NULL THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT g."is_active" INTO v_active FROM "app"."ledgers" g WHERE g."id" = p_ledger AND g."company_id" = v_company;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT v_active THEN
    RAISE EXCEPTION 'kg_ledger_inactive' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO "app"."invoice_settings" ("company_id", "round_off_ledger_id")
  VALUES (v_company, p_ledger)
  ON CONFLICT ("company_id") DO UPDATE SET "round_off_ledger_id" = EXCLUDED."round_off_ledger_id";
END
$$;

REVOKE ALL ON FUNCTION
  "app"."save_invoice_draft"(uuid, text, uuid, date, date, text, text, jsonb, text), "app"."set_round_off_ledger"(uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  "app"."save_invoice_draft"(uuid, text, uuid, date, date, text, text, jsonb, text), "app"."set_round_off_ledger"(uuid)
  TO app_runtime;
COMMENT ON FUNCTION "app"."save_invoice_draft"(uuid, text, uuid, date, date, text, text, jsonb, text) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): creates or edits a DRAFT sales invoice or purchase bill of the CURRENT company; needs vouchers.create; computes every amount in exact numeric (CA-12 rounding of the total only; a line amount with more than 2 decimals is refused) and writes the balanced voucher lines. Phase 3a, D-058.';
COMMENT ON FUNCTION "app"."set_round_off_ledger"(uuid) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): chooses the Round Off ledger of the CURRENT company (an active ledger); needs company.update. Phase 3a, D-058.';

-- ===== 7. Hand-over of the new functions, and the three functions this feature changes =======================
GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."save_invoice_draft"(uuid, text, uuid, date, date, text, text, jsonb, text) OWNER TO app_definer;
ALTER FUNCTION "app"."set_round_off_ledger"(uuid) OWNER TO app_definer;

-- The replaced functions are owned by app_definer: they are re-created as that role (app_owner may SET ROLE to it,
-- exactly as migrations 20261130010000 and 20261201000000 do); their ACL and comments are kept by CREATE OR REPLACE.
SET ROLE app_definer;

-- from 20261129000000_audit_and_permissions. The ONLY change: a row without an `id` column but with a `voucher_id`
-- (invoices, invoice_lines) records the voucher id as its entity id, so the history of one invoice can be found.
-- Every other table keeps exactly the entity id it had.
CREATE OR REPLACE FUNCTION "app"."audit_capture"() RETURNS trigger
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
  VALUES (v_company, "app"."current_user_id"(), 'trigger', lower(TG_OP), TG_TABLE_NAME, coalesce(v_row ->> 'id', v_row ->> 'voucher_id'), v_old, v_new);
  RETURN NULL;
END
$$;

-- from 20261130020000_vouchers_and_posting. The ONLY change: the two invoice types are accepted.
CREATE OR REPLACE FUNCTION "app"."set_voucher_number_format"(p_type text, p_prefix text, p_min_digits integer) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('company.update');
  v_prefix text := btrim(coalesce(p_prefix, ''));
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('payment', 'receipt', 'contra', 'journal', 'sales', 'purchase') THEN
    RAISE EXCEPTION 'kg_invalid_voucher_type' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_prefix !~ '^[A-Za-z0-9/_-]{0,10}$' OR p_min_digits IS NULL OR p_min_digits NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'kg_invalid_number_format' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  INSERT INTO "app"."voucher_number_formats" ("company_id", "voucher_type", "prefix", "min_digits")
  VALUES (v_company, p_type, v_prefix, p_min_digits)
  ON CONFLICT ("company_id", "voucher_type") DO UPDATE SET "prefix" = EXCLUDED."prefix", "min_digits" = EXCLUDED."min_digits";
END
$$;

-- from 20261130020000_vouchers_and_posting. The ONLY change: when the original is an invoice, the replacement draft
-- also gets a copy of the invoice header and lines (so it is an invoice draft again). For every other voucher the
-- behaviour is exactly as before.
CREATE OR REPLACE FUNCTION "app"."create_replacement_draft"(p_original_id uuid) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.create');
  v "app"."vouchers"%ROWTYPE;
  v_new uuid;
  v_copied integer;
BEGIN
  SELECT * INTO v FROM "app"."vouchers" x WHERE x."id" = p_original_id AND x."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v."status" <> 'posted' THEN
    RAISE EXCEPTION 'kg_not_reversible' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "app"."voucher_reversals" r WHERE r."original_id" = v."id") THEN
    RAISE EXCEPTION 'kg_original_not_reversed' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "app"."voucher_reversals" r WHERE r."reversal_id" = v."id") THEN
    RAISE EXCEPTION 'kg_not_reversible' USING ERRCODE = 'check_violation';
  END IF;
  BEGIN
    INSERT INTO "app"."vouchers" ("company_id", "voucher_type", "voucher_date", "narration", "replaces_voucher_id", "created_by")
    VALUES (v_company, v."voucher_type", v."voucher_date", v."narration", v."id", "app"."current_user_id"())
    RETURNING "id" INTO v_new;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_replacement_exists' USING ERRCODE = 'unique_violation';
  END;
  INSERT INTO "app"."voucher_lines" ("company_id", "voucher_id", "line_no", "ledger_id", "debit", "credit", "narration")
  SELECT v_company, v_new, l."line_no", l."ledger_id", l."debit", l."credit", l."narration"
    FROM "app"."voucher_lines" l WHERE l."voucher_id" = v."id" AND l."company_id" = v_company ORDER BY l."line_no";
  IF v."voucher_type" IN ('sales', 'purchase') THEN
    INSERT INTO "app"."invoices" ("voucher_id", "company_id", "kind", "party_ledger_id", "due_date", "party_reference", "notes", "subtotal", "round_off", "total")
    SELECT v_new, i."company_id", i."kind", i."party_ledger_id", i."due_date", i."party_reference", i."notes", i."subtotal", i."round_off", i."total"
      FROM "app"."invoices" i WHERE i."voucher_id" = v."id" AND i."company_id" = v_company;
    GET DIAGNOSTICS v_copied = ROW_COUNT;
    IF v_copied <> 1 THEN
      RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
    END IF;
    INSERT INTO "app"."invoice_lines" ("voucher_id", "line_no", "company_id", "description", "quantity", "rate", "amount", "ledger_id")
    SELECT v_new, n."line_no", n."company_id", n."description", n."quantity", n."rate", n."amount", n."ledger_id"
      FROM "app"."invoice_lines" n WHERE n."voucher_id" = v."id" AND n."company_id" = v_company ORDER BY n."line_no";
  END IF;
  RETURN v_new;
END
$$;
COMMENT ON FUNCTION "app"."create_replacement_draft"(uuid) IS
  'SECURITY DEFINER: creates a draft pre-filled from a reversed voucher, linked by replaces_voucher_id (an invoice also gets its header and lines copied); needs vouchers.create. Reviewed in D-053, extended in Phase 3a (D-058).';

RESET ROLE;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
