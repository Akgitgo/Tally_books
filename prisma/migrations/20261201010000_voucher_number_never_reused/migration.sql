-- CA-07 (owner-confirmed register, 2026-12-01; D-058): once a voucher number has been given it is never reassigned to
-- another voucher, and the same holds strictly for invoice numbers (built on the same counters). Runs as `app_owner`.
-- What already held: a unique index on (company, financial year, type, number); posted vouchers are immutable; nothing
-- is deleted or truncated (vouchers, counters). The one path left open was the counter itself: the definer role holds
-- UPDATE on `last_number`, and only the posting function ever used it (+1). This makes the rule structural: the counter
-- can only move up by exactly one, and the row's key never changes, whoever runs the statement.
CREATE FUNCTION "app"."voucher_sequences_monotonic"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  IF NEW."company_id" IS DISTINCT FROM OLD."company_id"
     OR NEW."fy_id" IS DISTINCT FROM OLD."fy_id"
     OR NEW."voucher_type" IS DISTINCT FROM OLD."voucher_type"
     OR NEW."last_number" <> OLD."last_number" + 1 THEN
    RAISE EXCEPTION 'kg_number_never_reused' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "voucher_sequences_monotonic" BEFORE UPDATE ON "app"."voucher_sequences"
  FOR EACH ROW EXECUTE FUNCTION "app"."voucher_sequences_monotonic"();
