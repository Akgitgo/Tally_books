-- Phase 1C, migration 1 (decision D-053): vouchers and the double-entry posting engine. Runs as `app_owner`.
-- Voucher types in this phase: payment, receipt, contra, journal, all with MANUAL amounts only (no computed or rounded
-- amount exists: Q-006b is open). Invariants enforced here, in the database first (INV-01..04, INV-06, INV-08):
--   INV-01  a posted voucher balances exactly (checked at posting, again by a DEFERRED constraint trigger at commit);
--   INV-02  drafts exist as rows but are invisible to reports (reports read status = 'posted' only, Phase 2);
--   INV-03  a posted (or discarded) voucher and its lines can never be updated or deleted, by anyone;
--   INV-04  corrections are a reversal voucher plus (optionally) a replacement draft; the original is never touched;
--   INV-08  a voucher is posted only on a date inside an OPEN financial year of its company.
--
-- PROVISIONAL, listed in docs/ca-review-items.md (nothing below is a statutory claim):
--   * numbering (Q-008, CA-07): "prefix + number", number assigned at POSTING, one gapless sequence per company,
--     financial year and voucher type; prefix and minimum digits are configurable per company and type;
--   * no rule ties a voucher type to ledger kinds (for example "a payment needs a cash or bank ledger"): that needs
--     a CA-approved ledger classification (CA-14), so the four types are structurally identical for now;
--   * role defaults for the new permissions (CA-09): Data Entry can create drafts but not post (maker/checker).
-- Opening balances remain undecided (Q-017): they will be a normal voucher posted through this engine.

-- ===== 1. Permissions =====================================================================================
CREATE OR REPLACE FUNCTION "app"."permission_catalogue"() RETURNS text[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT ARRAY[
    'accounts.manage', 'accounts.view',
    'audit.view', 'company.update', 'company.view', 'fy.manage', 'fy.unlock', 'fy.view',
    'members.invite', 'members.manage', 'members.view', 'roles.manage', 'roles.view',
    'vouchers.create', 'vouchers.post', 'vouchers.reverse', 'vouchers.view'
  ]::text[] $$;

ALTER TABLE "app"."roles" NO FORCE ROW LEVEL SECURITY;
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.manage','accounts.view','audit.view','company.update','company.view','fy.manage','fy.unlock','fy.view','members.invite','members.manage','members.view','roles.manage','roles.view','vouchers.create','vouchers.post','vouchers.reverse','vouchers.view']
 WHERE "company_id" IS NULL AND "name" = 'Owner';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.manage','accounts.view','audit.view','company.update','company.view','fy.manage','fy.view','members.invite','members.manage','members.view','roles.manage','roles.view','vouchers.create','vouchers.post','vouchers.reverse','vouchers.view']
 WHERE "company_id" IS NULL AND "name" = 'Admin';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.manage','accounts.view','company.view','fy.view','members.view','roles.view','vouchers.create','vouchers.post','vouchers.reverse','vouchers.view']
 WHERE "company_id" IS NULL AND "name" = 'Accountant';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.view','company.view','fy.view','vouchers.create','vouchers.view']
 WHERE "company_id" IS NULL AND "name" = 'Data Entry';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.view','company.view','fy.view','members.view','vouchers.view']
 WHERE "company_id" IS NULL AND "name" = 'Viewer';
UPDATE "app"."roles" SET "permissions" = ARRAY['accounts.view','audit.view','company.view','fy.view','members.view','roles.view','vouchers.view']
 WHERE "company_id" IS NULL AND "name" = 'Auditor';
ALTER TABLE "app"."roles" FORCE ROW LEVEL SECURITY;

-- ===== 2. Tables ==========================================================================================
CREATE TABLE "app"."vouchers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "voucher_type" TEXT NOT NULL,
    "voucher_date" DATE NOT NULL,
    -- NULL while a draft (the date may not be inside any year yet); set at posting from the date.
    "fy_id" UUID,
    "number" TEXT,
    "narration" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "replaces_voucher_id" UUID,
    "idempotency_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "posted_at" TIMESTAMPTZ(6),
    "posted_by" UUID,
    "discarded_at" TIMESTAMPTZ(6),
    "discarded_by" UUID,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "vouchers_company_id_id_key" ON "app"."vouchers"("company_id", "id");
CREATE UNIQUE INDEX "vouchers_number_key" ON "app"."vouchers"("company_id", "fy_id", "voucher_type", "number") WHERE "number" IS NOT NULL;
CREATE UNIQUE INDEX "vouchers_idempotency_key" ON "app"."vouchers"("company_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL;
-- At most one live (draft or posted) replacement per original voucher.
CREATE UNIQUE INDEX "vouchers_one_replacement" ON "app"."vouchers"("company_id", "replaces_voucher_id")
  WHERE "replaces_voucher_id" IS NOT NULL AND "status" <> 'discarded';
CREATE INDEX "vouchers_company_status_date_idx" ON "app"."vouchers"("company_id", "status", "voucher_date" DESC, "id");
CREATE INDEX "vouchers_company_fy_type_idx" ON "app"."vouchers"("company_id", "fy_id", "voucher_type");
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_fy_fkey"
  FOREIGN KEY ("company_id", "fy_id") REFERENCES "app"."financial_years"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_replaces_fkey"
  FOREIGN KEY ("company_id", "replaces_voucher_id") REFERENCES "app"."vouchers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_type_valid"
  CHECK ("voucher_type" IN ('payment', 'receipt', 'contra', 'journal'));
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_status_valid" CHECK ("status" IN ('draft', 'posted', 'discarded'));
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_date_sane"
  CHECK ("voucher_date" BETWEEN DATE '1900-01-01' AND DATE '2100-12-31');
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_narration_valid"
  CHECK ("narration" IS NULL OR (length("narration") BETWEEN 1 AND 500 AND "narration" !~ '[[:cntrl:]]'));
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_idempotency_key_valid"
  CHECK ("idempotency_key" IS NULL OR "idempotency_key" ~ '^[A-Za-z0-9_-]{8,64}$');
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_number_valid"
  CHECK ("number" IS NULL OR (length("number") BETWEEN 1 AND 40 AND "number" !~ '[[:cntrl:]]'));
-- A posted voucher has a number, a year and a poster; only a posted one does; a discarded one records who and when.
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_posted_shape" CHECK (
  ("status" = 'posted') = ("number" IS NOT NULL AND "fy_id" IS NOT NULL AND "posted_at" IS NOT NULL AND "posted_by" IS NOT NULL)
);
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_discarded_shape" CHECK (
  ("status" = 'discarded') = ("discarded_at" IS NOT NULL AND "discarded_by" IS NOT NULL)
);
ALTER TABLE "app"."vouchers" ADD CONSTRAINT "vouchers_not_own_replacement" CHECK ("replaces_voucher_id" IS DISTINCT FROM "id");

CREATE TABLE "app"."voucher_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "ledger_id" UUID NOT NULL,
    "debit" "app"."money_amount" NOT NULL DEFAULT 0,
    "credit" "app"."money_amount" NOT NULL DEFAULT 0,
    "narration" TEXT,

    CONSTRAINT "voucher_lines_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "voucher_lines_voucher_line_key" ON "app"."voucher_lines"("voucher_id", "line_no");
CREATE INDEX "voucher_lines_company_ledger_idx" ON "app"."voucher_lines"("company_id", "ledger_id", "voucher_id");
ALTER TABLE "app"."voucher_lines" ADD CONSTRAINT "voucher_lines_voucher_fkey"
  FOREIGN KEY ("company_id", "voucher_id") REFERENCES "app"."vouchers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."voucher_lines" ADD CONSTRAINT "voucher_lines_ledger_fkey"
  FOREIGN KEY ("company_id", "ledger_id") REFERENCES "app"."ledgers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Exactly one side per line, and the amount is positive: a line is either a debit or a credit.
ALTER TABLE "app"."voucher_lines" ADD CONSTRAINT "voucher_lines_one_side"
  CHECK (("debit" > 0 AND "credit" = 0) OR ("credit" > 0 AND "debit" = 0));
ALTER TABLE "app"."voucher_lines" ADD CONSTRAINT "voucher_lines_line_no_valid" CHECK ("line_no" BETWEEN 1 AND 200);
ALTER TABLE "app"."voucher_lines" ADD CONSTRAINT "voucher_lines_narration_valid"
  CHECK ("narration" IS NULL OR (length("narration") BETWEEN 1 AND 200 AND "narration" !~ '[[:cntrl:]]'));

-- The original is never modified; "reversed" is DERIVED from this table. Append-only.
CREATE TABLE "app"."voucher_reversals" (
    "company_id" UUID NOT NULL,
    "original_id" UUID NOT NULL,
    "reversal_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "reversed_by" UUID NOT NULL,
    "reversed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "voucher_reversals_pkey" PRIMARY KEY ("original_id")
);
CREATE UNIQUE INDEX "voucher_reversals_reversal_key" ON "app"."voucher_reversals"("reversal_id");
CREATE INDEX "voucher_reversals_company_idx" ON "app"."voucher_reversals"("company_id");
ALTER TABLE "app"."voucher_reversals" ADD CONSTRAINT "voucher_reversals_original_fkey"
  FOREIGN KEY ("company_id", "original_id") REFERENCES "app"."vouchers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."voucher_reversals" ADD CONSTRAINT "voucher_reversals_reversal_fkey"
  FOREIGN KEY ("company_id", "reversal_id") REFERENCES "app"."vouchers"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."voucher_reversals" ADD CONSTRAINT "voucher_reversals_distinct" CHECK ("original_id" <> "reversal_id");
ALTER TABLE "app"."voucher_reversals" ADD CONSTRAINT "voucher_reversals_reason_valid"
  CHECK (length("reason") BETWEEN 5 AND 500 AND "reason" !~ '[[:cntrl:]]');

-- One counter per company, financial year and voucher type, incremented under the row lock inside the posting
-- function: the increment rolls back with the transaction, so numbers have no gaps (provisional, Q-008).
CREATE TABLE "app"."voucher_sequences" (
    "company_id" UUID NOT NULL,
    "fy_id" UUID NOT NULL,
    "voucher_type" TEXT NOT NULL,
    "last_number" BIGINT NOT NULL,

    CONSTRAINT "voucher_sequences_pkey" PRIMARY KEY ("company_id", "fy_id", "voucher_type")
);
ALTER TABLE "app"."voucher_sequences" ADD CONSTRAINT "voucher_sequences_fy_fkey"
  FOREIGN KEY ("company_id", "fy_id") REFERENCES "app"."financial_years"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."voucher_sequences" ADD CONSTRAINT "voucher_sequences_positive" CHECK ("last_number" >= 1);
ALTER TABLE "app"."voucher_sequences" ADD CONSTRAINT "voucher_sequences_type_valid"
  CHECK ("voucher_type" IN ('payment', 'receipt', 'contra', 'journal'));

-- Numbering format per company and type (provisional, Q-008). No row = prefix '' and 1 digit ("1", "2", ...).
CREATE TABLE "app"."voucher_number_formats" (
    "company_id" UUID NOT NULL,
    "voucher_type" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT '',
    "min_digits" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "voucher_number_formats_pkey" PRIMARY KEY ("company_id", "voucher_type")
);
ALTER TABLE "app"."voucher_number_formats" ADD CONSTRAINT "voucher_number_formats_company_fkey"
  FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."voucher_number_formats" ADD CONSTRAINT "voucher_number_formats_type_valid"
  CHECK ("voucher_type" IN ('payment', 'receipt', 'contra', 'journal'));
ALTER TABLE "app"."voucher_number_formats" ADD CONSTRAINT "voucher_number_formats_prefix_valid"
  CHECK ("prefix" ~ '^[A-Za-z0-9/_-]{0,10}$');
ALTER TABLE "app"."voucher_number_formats" ADD CONSTRAINT "voucher_number_formats_digits_valid"
  CHECK ("min_digits" BETWEEN 1 AND 10);

-- ===== 3. Immutability and structural guards (triggers: they also bind direct SQL) ========================
-- Plain SECURITY INVOKER. They read the parent voucher with the privileges of the invoking role (the definer role
-- inside the functions below; superuser in tests).
CREATE FUNCTION "app"."vouchers_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
DECLARE
  v_debit numeric;
  v_credit numeric;
  v_lines integer;
  v_fy record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'draft' THEN
      RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation'; -- a voucher is born a draft
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE (DELETE is refused by its own trigger). Only a draft can change, and only forwards.
  IF OLD."status" <> 'draft' THEN
    RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."company_id" <> OLD."company_id" OR NEW."voucher_type" <> OLD."voucher_type"
     OR NEW."replaces_voucher_id" IS DISTINCT FROM OLD."replaces_voucher_id"
     OR NEW."idempotency_key" IS DISTINCT FROM OLD."idempotency_key" OR NEW."created_at" <> OLD."created_at"
     OR NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
    RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."status" = 'posted' THEN
    -- INV-08: the date lies inside an OPEN financial year of this company, and fy_id is that year.
    SELECT f."start_date", f."end_date", f."status" INTO v_fy
      FROM "app"."financial_years" f WHERE f."company_id" = NEW."company_id" AND f."id" = NEW."fy_id";
    IF NOT FOUND OR NEW."voucher_date" < v_fy."start_date" OR NEW."voucher_date" > v_fy."end_date" THEN
      RAISE EXCEPTION 'kg_no_financial_year' USING ERRCODE = 'check_violation';
    END IF;
    IF v_fy."status" <> 'open' THEN
      RAISE EXCEPTION 'kg_fy_locked' USING ERRCODE = 'check_violation';
    END IF;
    -- INV-01 (immediate): at least two lines, debits equal credits exactly, and not zero.
    SELECT coalesce(sum(l."debit"), 0), coalesce(sum(l."credit"), 0), count(*) INTO v_debit, v_credit, v_lines
      FROM "app"."voucher_lines" l WHERE l."company_id" = NEW."company_id" AND l."voucher_id" = NEW."id";
    IF v_lines < 2 OR v_debit <> v_credit OR v_debit <= 0 THEN
      RAISE EXCEPTION 'kg_voucher_unbalanced' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "vouchers_guard" BEFORE INSERT OR UPDATE ON "app"."vouchers"
  FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_guard"();

-- Lines may be added, changed or removed only while their voucher is a draft (INV-03).
CREATE FUNCTION "app"."voucher_lines_guard"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
DECLARE
  v_status text;
  v_company uuid;
  v_voucher uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD."voucher_id" ELSE NEW."voucher_id" END;
BEGIN
  SELECT v."status", v."company_id" INTO v_status, v_company FROM "app"."vouchers" v WHERE v."id" = v_voucher;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."voucher_id" <> OLD."voucher_id" OR NEW."company_id" <> OLD."company_id") THEN
    RAISE EXCEPTION 'kg_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
CREATE TRIGGER "voucher_lines_guard" BEFORE INSERT OR UPDATE OR DELETE ON "app"."voucher_lines"
  FOR EACH ROW EXECUTE FUNCTION "app"."voucher_lines_guard"();

-- Nothing here is ever deleted or truncated; the reversal log and the counters never change by UPDATE either
-- (the counter moves only through the posting function, column-level grant below).
CREATE FUNCTION "app"."vouchers_reject_change"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  RAISE EXCEPTION 'kg_no_delete' USING ERRCODE = 'restrict_violation';
END
$$;
CREATE TRIGGER "vouchers_no_delete" BEFORE DELETE ON "app"."vouchers"
  FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "vouchers_no_truncate" BEFORE TRUNCATE ON "app"."vouchers"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "voucher_lines_no_truncate" BEFORE TRUNCATE ON "app"."voucher_lines"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "voucher_reversals_append_only" BEFORE UPDATE OR DELETE ON "app"."voucher_reversals"
  FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "voucher_reversals_no_truncate" BEFORE TRUNCATE ON "app"."voucher_reversals"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "voucher_sequences_no_delete" BEFORE DELETE ON "app"."voucher_sequences"
  FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_reject_change"();
CREATE TRIGGER "voucher_sequences_no_truncate" BEFORE TRUNCATE ON "app"."voucher_sequences"
  FOR EACH STATEMENT EXECUTE FUNCTION "app"."vouchers_reject_change"();

-- INV-01 backstop: whatever path set a voucher to 'posted', at COMMIT it must still balance. SECURITY DEFINER
-- because a deferred trigger can fire after the calling function returned, when the session role (which may not see
-- the lines through row-level security) is current again. Read-only; nobody may call it.
CREATE FUNCTION "app"."vouchers_assert_balanced"() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_debit numeric;
  v_credit numeric;
  v_lines integer;
BEGIN
  IF NEW."status" = 'posted' THEN
    SELECT coalesce(sum(l."debit"), 0), coalesce(sum(l."credit"), 0), count(*) INTO v_debit, v_credit, v_lines
      FROM "app"."voucher_lines" l WHERE l."company_id" = NEW."company_id" AND l."voucher_id" = NEW."id";
    IF v_lines < 2 OR v_debit <> v_credit OR v_debit <= 0 THEN
      RAISE EXCEPTION 'kg_voucher_unbalanced' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION "app"."vouchers_assert_balanced"() FROM PUBLIC;
COMMENT ON FUNCTION "app"."vouchers_assert_balanced"() IS
  'SECURITY DEFINER trigger function (owner app_definer, search_path empty): deferred INV-01 check, read-only, no EXECUTE for anyone. Reviewed in D-053.';
CREATE CONSTRAINT TRIGGER "vouchers_balanced" AFTER INSERT OR UPDATE ON "app"."vouchers"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "app"."vouchers_assert_balanced"();

-- Audit capture (full row images: amounts are business data, not personal data).
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."vouchers"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."voucher_lines"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."voucher_reversals"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."voucher_number_formats"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"();

-- ===== 4. Row-level security and grants ===================================================================
ALTER TABLE "app"."vouchers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."vouchers" FORCE ROW LEVEL SECURITY;
CREATE POLICY "vouchers_select_company" ON "app"."vouchers" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "vouchers_definer_select" ON "app"."vouchers" FOR SELECT TO app_definer USING (true);
CREATE POLICY "vouchers_definer_insert" ON "app"."vouchers" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "vouchers_definer_update" ON "app"."vouchers" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."vouchers" TO app_runtime;
GRANT SELECT, INSERT ON "app"."vouchers" TO app_definer;
GRANT UPDATE ("voucher_date", "narration", "status", "number", "fy_id", "posted_at", "posted_by", "discarded_at", "discarded_by")
  ON "app"."vouchers" TO app_definer;

ALTER TABLE "app"."voucher_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."voucher_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY "voucher_lines_select_company" ON "app"."voucher_lines" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "voucher_lines_definer_select" ON "app"."voucher_lines" FOR SELECT TO app_definer USING (true);
CREATE POLICY "voucher_lines_definer_insert" ON "app"."voucher_lines" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "voucher_lines_definer_delete" ON "app"."voucher_lines" FOR DELETE TO app_definer USING (true);
GRANT SELECT ON "app"."voucher_lines" TO app_runtime;
-- DELETE is granted for replacing the lines of a DRAFT; the trigger above refuses it for any other voucher.
GRANT SELECT, INSERT, DELETE ON "app"."voucher_lines" TO app_definer;

ALTER TABLE "app"."voucher_reversals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."voucher_reversals" FORCE ROW LEVEL SECURITY;
CREATE POLICY "voucher_reversals_select_company" ON "app"."voucher_reversals" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "voucher_reversals_definer_select" ON "app"."voucher_reversals" FOR SELECT TO app_definer USING (true);
CREATE POLICY "voucher_reversals_definer_insert" ON "app"."voucher_reversals" FOR INSERT TO app_definer WITH CHECK (true);
GRANT SELECT ON "app"."voucher_reversals" TO app_runtime;
GRANT SELECT, INSERT ON "app"."voucher_reversals" TO app_definer;

ALTER TABLE "app"."voucher_sequences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."voucher_sequences" FORCE ROW LEVEL SECURITY;
CREATE POLICY "voucher_sequences_select_company" ON "app"."voucher_sequences" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "voucher_sequences_definer_select" ON "app"."voucher_sequences" FOR SELECT TO app_definer USING (true);
CREATE POLICY "voucher_sequences_definer_insert" ON "app"."voucher_sequences" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "voucher_sequences_definer_update" ON "app"."voucher_sequences" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."voucher_sequences" TO app_runtime;
GRANT SELECT, INSERT ON "app"."voucher_sequences" TO app_definer;
GRANT UPDATE ("last_number") ON "app"."voucher_sequences" TO app_definer;

ALTER TABLE "app"."voucher_number_formats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."voucher_number_formats" FORCE ROW LEVEL SECURITY;
CREATE POLICY "voucher_number_formats_select_company" ON "app"."voucher_number_formats" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('vouchers.view'));
CREATE POLICY "voucher_number_formats_definer_select" ON "app"."voucher_number_formats" FOR SELECT TO app_definer USING (true);
CREATE POLICY "voucher_number_formats_definer_insert" ON "app"."voucher_number_formats" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "voucher_number_formats_definer_update" ON "app"."voucher_number_formats" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."voucher_number_formats" TO app_runtime;
GRANT SELECT, INSERT ON "app"."voucher_number_formats" TO app_definer;
GRANT UPDATE ("prefix", "min_digits") ON "app"."voucher_number_formats" TO app_definer;

-- ===== 5. Functions (review checklist as in Phase 1A) =====================================================
-- owner app_definer | SET search_path = '' | schema-qualified | permission re-checked here | company from the verified
-- context (never an argument) | EXECUTE only app_runtime (internal helper: nobody) | no dynamic SQL.
-- PROVISIONAL technical caps: at most 200 lines and amounts up to 9 999 999 999 999 999.99 (the money domain).

-- Internal: the single place where a draft becomes posted (also used by reversals). Nobody but other definer
-- functions can call it; every caller has already checked its own permission.
CREATE FUNCTION "app"."post_voucher_core"(p_company uuid, p_id uuid, p_allow_inactive_ledgers boolean) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v "app"."vouchers"%ROWTYPE;
  v_fy record;
  v_n bigint;
  v_prefix text;
  v_digits integer;
  v_number text;
BEGIN
  SELECT * INTO v FROM "app"."vouchers" x WHERE x."id" = p_id AND x."company_id" = p_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v."status" = 'posted' THEN
    RETURN v."number"; -- idempotent: posting twice returns the number the first call assigned
  END IF;
  IF v."status" <> 'draft' THEN
    RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NOT p_allow_inactive_ledgers AND EXISTS (
       SELECT 1 FROM "app"."voucher_lines" l JOIN "app"."ledgers" g ON g."company_id" = l."company_id" AND g."id" = l."ledger_id"
        WHERE l."voucher_id" = v."id" AND NOT g."is_active") THEN
    RAISE EXCEPTION 'kg_ledger_inactive' USING ERRCODE = 'check_violation';
  END IF;
  IF v."replaces_voucher_id" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "app"."voucher_reversals" r WHERE r."original_id" = v."replaces_voucher_id") THEN
    RAISE EXCEPTION 'kg_original_not_reversed' USING ERRCODE = 'check_violation';
  END IF;
  -- The year containing the date, shared-locked so it cannot be locked while this posting is in flight.
  SELECT f."id", f."status" INTO v_fy FROM "app"."financial_years" f
   WHERE f."company_id" = p_company AND v."voucher_date" BETWEEN f."start_date" AND f."end_date" FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_no_financial_year' USING ERRCODE = 'check_violation';
  END IF;
  IF v_fy."status" <> 'open' THEN
    RAISE EXCEPTION 'kg_fy_locked' USING ERRCODE = 'check_violation';
  END IF;
  -- Number: incremented under the row lock of the counter; rolled back with this transaction (no gaps).
  INSERT INTO "app"."voucher_sequences" ("company_id", "fy_id", "voucher_type", "last_number")
  VALUES (p_company, v_fy."id", v."voucher_type", 1)
  ON CONFLICT ("company_id", "fy_id", "voucher_type")
    DO UPDATE SET "last_number" = "app"."voucher_sequences"."last_number" + 1
  RETURNING "last_number" INTO v_n;
  SELECT n."prefix", n."min_digits" INTO v_prefix, v_digits FROM "app"."voucher_number_formats" n
   WHERE n."company_id" = p_company AND n."voucher_type" = v."voucher_type";
  -- NOT lpad(): lpad truncates a number longer than the width ('10' would become '1' and collide).
  v_number := coalesce(v_prefix, '') || repeat('0', greatest(coalesce(v_digits, 1) - length(v_n::text), 0)) || v_n::text;
  BEGIN
    UPDATE "app"."vouchers"
       SET "status" = 'posted', "number" = v_number, "fy_id" = v_fy."id",
           "posted_at" = clock_timestamp(), "posted_by" = "app"."current_user_id"()
     WHERE "id" = v."id";
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation'; -- a changed prefix produced an existing number
  END;
  RETURN v_number;
END
$$;

-- Create or edit a DRAFT. `p_lines` is a JSON array of {"ledger_id": uuid, "debit": "123.45"} or
-- {"ledger_id": uuid, "credit": "123.45", "narration": "..."}; amounts are decimal STRINGS (never JSON numbers).
CREATE FUNCTION "app"."save_voucher_draft"(p_id uuid, p_type text, p_date date, p_narration text, p_lines jsonb, p_idempotency_key text) RETURNS uuid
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
  IF p_date IS NULL OR p_date < DATE '1900-01-01' OR p_date > DATE '2100-12-31' THEN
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

-- Discarding a draft is a soft delete: the row stays (audit), it never reaches a report, it can never be posted.
CREATE FUNCTION "app"."discard_voucher_draft"(p_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.create');
  v_status text;
BEGIN
  SELECT x."status" INTO v_status FROM "app"."vouchers" x WHERE x."id" = p_id AND x."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_status = 'discarded' THEN
    RETURN;
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'kg_voucher_immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  UPDATE "app"."vouchers" SET "status" = 'discarded', "discarded_at" = clock_timestamp(), "discarded_by" = "app"."current_user_id"()
   WHERE "id" = p_id;
END
$$;

CREATE FUNCTION "app"."post_voucher"(p_id uuid) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.post');
BEGIN
  RETURN "app"."post_voucher_core"(v_company, p_id, false);
END
$$;

-- Reversal (INV-04): a NEW posted voucher of the same type with every line's side swapped, dated `p_date` (which must
-- lie in an open year), linked to the original in voucher_reversals. The original row is never touched.
CREATE FUNCTION "app"."reverse_voucher"(p_id uuid, p_reason text, p_date date) RETURNS uuid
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
  IF p_date IS NULL OR p_date < DATE '1900-01-01' OR p_date > DATE '2100-12-31' THEN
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

-- "Alter" in two steps (D-008): reverse, then this: a DRAFT pre-filled from the original, linked by replaces_voucher_id.
CREATE FUNCTION "app"."create_replacement_draft"(p_original_id uuid) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('vouchers.create');
  v "app"."vouchers"%ROWTYPE;
  v_new uuid;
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
  RETURN v_new;
END
$$;

-- Numbering format (provisional, Q-008): affects numbers assigned from now on; numbers already assigned never change.
CREATE FUNCTION "app"."set_voucher_number_format"(p_type text, p_prefix text, p_min_digits integer) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('company.update');
  v_prefix text := btrim(coalesce(p_prefix, ''));
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('payment', 'receipt', 'contra', 'journal') THEN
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

REVOKE ALL ON FUNCTION
  "app"."post_voucher_core"(uuid, uuid, boolean), "app"."save_voucher_draft"(uuid, text, date, text, jsonb, text),
  "app"."discard_voucher_draft"(uuid), "app"."post_voucher"(uuid), "app"."reverse_voucher"(uuid, text, date),
  "app"."create_replacement_draft"(uuid), "app"."set_voucher_number_format"(text, text, integer)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  "app"."save_voucher_draft"(uuid, text, date, text, jsonb, text), "app"."discard_voucher_draft"(uuid),
  "app"."post_voucher"(uuid), "app"."reverse_voucher"(uuid, text, date), "app"."create_replacement_draft"(uuid),
  "app"."set_voucher_number_format"(text, text, integer)
  TO app_runtime;
COMMENT ON FUNCTION "app"."post_voucher_core"(uuid, uuid, boolean) IS
  'SECURITY DEFINER INTERNAL (owner app_definer, search_path empty, no EXECUTE for anyone but definer functions): the only draft-to-posted transition; FY open check, number allocation. Reviewed in D-053.';
COMMENT ON FUNCTION "app"."save_voucher_draft"(uuid, text, date, text, jsonb, text) IS
  'SECURITY DEFINER: creates or edits a DRAFT of the CURRENT company; needs vouchers.create; amounts are strings validated to 2 decimals; ledgers must be active ledgers of the company. Reviewed in D-053.';
COMMENT ON FUNCTION "app"."discard_voucher_draft"(uuid) IS
  'SECURITY DEFINER: soft-discards a draft of the CURRENT company; needs vouchers.create. Reviewed in D-053.';
COMMENT ON FUNCTION "app"."post_voucher"(uuid) IS
  'SECURITY DEFINER: posts a draft of the CURRENT company (balance, open year, number); needs vouchers.post; idempotent. Reviewed in D-053.';
COMMENT ON FUNCTION "app"."reverse_voucher"(uuid, text, date) IS
  'SECURITY DEFINER: posts the mirror-image reversal of a posted voucher and links it; needs vouchers.reverse and a reason; never touches the original. Reviewed in D-053.';
COMMENT ON FUNCTION "app"."create_replacement_draft"(uuid) IS
  'SECURITY DEFINER: creates a draft pre-filled from a reversed voucher, linked by replaces_voucher_id; needs vouchers.create. Reviewed in D-053.';
COMMENT ON FUNCTION "app"."set_voucher_number_format"(text, text, integer) IS
  'SECURITY DEFINER: sets prefix and minimum digits for FUTURE voucher numbers of the CURRENT company; needs company.update. Provisional (Q-008). Reviewed in D-053.';

GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."vouchers_assert_balanced"() OWNER TO app_definer;
ALTER FUNCTION "app"."post_voucher_core"(uuid, uuid, boolean) OWNER TO app_definer;
ALTER FUNCTION "app"."save_voucher_draft"(uuid, text, date, text, jsonb, text) OWNER TO app_definer;
ALTER FUNCTION "app"."discard_voucher_draft"(uuid) OWNER TO app_definer;
ALTER FUNCTION "app"."post_voucher"(uuid) OWNER TO app_definer;
ALTER FUNCTION "app"."reverse_voucher"(uuid, text, date) OWNER TO app_definer;
ALTER FUNCTION "app"."create_replacement_draft"(uuid) OWNER TO app_definer;
ALTER FUNCTION "app"."set_voucher_number_format"(text, text, integer) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
