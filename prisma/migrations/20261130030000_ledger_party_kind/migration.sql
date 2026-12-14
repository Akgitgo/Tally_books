-- Phase 2, migration 1 (decision D-054). Runs as `app_owner`.
-- "Parties" (customers and suppliers) are a friendly VIEW over ledgers, not a new kind of account: a ledger can be
-- marked as a customer or a supplier so the application can list parties, show "you will receive / you will pay" and
-- offer the Receive money / Pay money screens. The marker changes no accounting: balances, postings and reports are
-- exactly those of the ledger. Nothing here is a GST, credit-limit or contact-detail rule (Phase 4, CA-08; contact
-- details are personal data and are deliberately not stored yet).
ALTER TABLE "app"."ledgers" ADD COLUMN "party_kind" TEXT;
ALTER TABLE "app"."ledgers" ADD CONSTRAINT "ledgers_party_kind_valid" CHECK ("party_kind" IS NULL OR "party_kind" IN ('customer', 'supplier'));
CREATE INDEX "ledgers_company_party_idx" ON "app"."ledgers"("company_id", "party_kind") WHERE "party_kind" IS NOT NULL;
GRANT UPDATE ("party_kind") ON "app"."ledgers" TO app_definer;

CREATE FUNCTION "app"."set_ledger_party_kind"(p_id uuid, p_kind text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('accounts.manage');
BEGIN
  IF p_kind IS NOT NULL AND p_kind NOT IN ('customer', 'supplier') THEN
    RAISE EXCEPTION 'kg_invalid_party_kind' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM "app"."ledgers" l WHERE l."id" = p_id AND l."company_id" = v_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  UPDATE "app"."ledgers" SET "party_kind" = p_kind WHERE "id" = p_id;
END
$$;

REVOKE ALL ON FUNCTION "app"."set_ledger_party_kind"(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."set_ledger_party_kind"(uuid, text) TO app_runtime;
COMMENT ON FUNCTION "app"."set_ledger_party_kind"(uuid, text) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): marks a ledger of the CURRENT company as a customer, a supplier or neither; needs accounts.manage; changes no accounting. Reviewed in D-054.';

GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."set_ledger_party_kind"(uuid, text) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
