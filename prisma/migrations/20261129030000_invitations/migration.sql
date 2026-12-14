-- Phase 1A, migration 4 of 4 (decision D-039; SD-10, SD-11, SD-12).
-- Runs as `app_owner`. Invitations: one company, one role, one recipient e-mail, a random token that is stored
-- ONLY as a SHA-256 hash, single-use, expiring (hard cap 30 days), revocable. Accepting needs a signed-in user whose
-- verified e-mail equals the invited e-mail. Every acceptance failure raises the same token (`kg_invitation_invalid`).
-- Delivery (e-mail) is NOT here: it is an application concern behind a provider abstraction and is disabled.

CREATE TABLE "app"."invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role_id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "invited_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" UUID,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "app"."invitations"("token_hash");
CREATE INDEX "invitations_company_id_status_idx" ON "app"."invitations"("company_id", "status");
-- One pending invitation per recipient and company (a new one revokes the previous one).
CREATE UNIQUE INDEX "invitations_pending_email_key" ON "app"."invitations"("company_id", "email") WHERE "status" = 'pending';
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "app"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_role_id_fkey"
  FOREIGN KEY ("role_id") REFERENCES "app"."roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_email_valid"
  CHECK ("email" = lower(btrim("email")) AND length("email") BETWEEN 3 AND 320 AND "email" ~ '^[^@[:space:]]+@[^@[:space:]]+$');
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_token_hash_sha256" CHECK (octet_length("token_hash") = 32);
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_status_valid" CHECK ("status" IN ('pending', 'accepted', 'revoked'));
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_lifetime_capped"
  CHECK ("expires_at" > "created_at" AND "expires_at" <= "created_at" + INTERVAL '30 days');
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_state_consistent" CHECK (
  ("status" = 'accepted') = ("accepted_at" IS NOT NULL AND "accepted_by" IS NOT NULL)
  AND ("status" = 'revoked') = ("revoked_at" IS NOT NULL)
  AND NOT ("accepted_at" IS NOT NULL AND "revoked_at" IS NOT NULL)
);

-- The token hash is never copied into the audit log.
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."invitations"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"('token_hash');

ALTER TABLE "app"."invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."invitations" FORCE ROW LEVEL SECURITY;
-- Who was invited (an e-mail address) is visible only to holders of members.invite in the CURRENT company.
CREATE POLICY "invitations_select_company" ON "app"."invitations" FOR SELECT TO app_runtime
  USING ("company_id" = "app"."current_company_id"() AND "app"."has_permission"('members.invite'));
CREATE POLICY "invitations_definer_select" ON "app"."invitations" FOR SELECT TO app_definer USING (true);
CREATE POLICY "invitations_definer_insert" ON "app"."invitations" FOR INSERT TO app_definer WITH CHECK (true);
CREATE POLICY "invitations_definer_update" ON "app"."invitations" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
-- The application role may read every column EXCEPT token_hash: the hash is what accept_invitation() takes as input,
-- so it must not be readable by anything that merely holds members.invite (or by a SQL-injection read).
GRANT SELECT ("id", "company_id", "email", "role_id", "status", "expires_at", "invited_by", "created_at",
              "accepted_at", "accepted_by", "revoked_at", "revoked_by") ON "app"."invitations" TO app_runtime;
GRANT SELECT, INSERT ON "app"."invitations" TO app_definer;
GRANT UPDATE ("status", "accepted_at", "accepted_by", "revoked_at", "revoked_by") ON "app"."invitations" TO app_definer;

-- ===== Functions (same review checklist as migration 2) ==================================================
-- The expiry is computed by the DATABASE clock from a bounded number of hours, never accepted from the client.
CREATE FUNCTION "app"."create_invitation"(p_email text, p_role_id uuid, p_token_hash bytea, p_ttl_hours integer)
  RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('members.invite');
  v_user uuid := "app"."current_user_id"();
  v_email text := lower(btrim(p_email));
  v_role_perms text[];
  v_id uuid;
BEGIN
  IF v_email IS NULL OR length(v_email) NOT BETWEEN 3 AND 320 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'kg_invalid_email' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_token_hash IS NULL OR octet_length(p_token_hash) <> 32 THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_ttl_hours IS NULL OR p_ttl_hours NOT BETWEEN 1 AND 720 THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT r."permissions" INTO v_role_perms FROM "app"."roles" r
   WHERE r."id" = p_role_id AND (r."company_id" IS NULL OR r."company_id" = v_company);
  IF v_role_perms IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  -- Non-escalation: only roles whose permissions the inviter holds.
  IF NOT "app"."caller_covers"(v_role_perms) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_advisory_xact_lock(1003, hashtext(v_company::text || ':' || v_email));
  -- Already a member (active or suspended): inviting again is a conflict, not a way to change a membership.
  IF EXISTS (
    SELECT 1 FROM "app"."memberships" m JOIN "app"."users" u ON u."id" = m."user_id"
     WHERE m."company_id" = v_company AND u."email" = v_email AND m."status" IN ('active', 'suspended')
  ) THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END IF;
  -- PROVISIONAL abuse cap (SD-11): at most 100 pending invitations per company.
  IF (SELECT count(*) FROM "app"."invitations" i WHERE i."company_id" = v_company AND i."status" = 'pending') >= 100 THEN
    RAISE EXCEPTION 'kg_limit_reached' USING ERRCODE = 'program_limit_exceeded';
  END IF;
  -- Re-inviting revokes the earlier pending invitation for that e-mail: only when the caller could have issued THAT
  -- invitation (the no-escalation rule also covers cancelling, found by the independent review).
  IF EXISTS (
    SELECT 1 FROM "app"."invitations" i JOIN "app"."roles" r ON r."id" = i."role_id"
     WHERE i."company_id" = v_company AND i."email" = v_email AND i."status" = 'pending'
       AND NOT "app"."caller_covers"(r."permissions")
  ) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Re-inviting the same person revokes the earlier, still pending, invitation (its token stops working).
  UPDATE "app"."invitations"
     SET "status" = 'revoked', "revoked_at" = clock_timestamp(), "revoked_by" = v_user
   WHERE "company_id" = v_company AND "email" = v_email AND "status" = 'pending';
  BEGIN
    INSERT INTO "app"."invitations" ("company_id", "email", "role_id", "token_hash", "expires_at", "invited_by")
    VALUES (v_company, v_email, p_role_id, p_token_hash, clock_timestamp() + make_interval(hours => p_ttl_hours), v_user)
    RETURNING "id" INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'kg_conflict' USING ERRCODE = 'unique_violation';
  END;
  RETURN v_id;
END
$$;

CREATE FUNCTION "app"."revoke_invitation"(p_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_company uuid := "app"."assert_actor"('members.invite');
  v_perms text[];
BEGIN
  SELECT r."permissions" INTO v_perms
    FROM "app"."invitations" i JOIN "app"."roles" r ON r."id" = i."role_id"
   WHERE i."id" = p_id AND i."company_id" = v_company AND i."status" = 'pending'
     FOR UPDATE OF i;
  IF v_perms IS NULL THEN
    RAISE EXCEPTION 'kg_not_found' USING ERRCODE = 'no_data_found';
  END IF;
  -- Non-escalation applies to cancelling too: nobody cancels an invitation for a role above their own.
  IF NOT "app"."caller_covers"(v_perms) THEN
    RAISE EXCEPTION 'kg_forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE "app"."invitations"
     SET "status" = 'revoked', "revoked_at" = clock_timestamp(), "revoked_by" = "app"."current_user_id"()
   WHERE "id" = p_id;
END
$$;

-- Accept: user context only (no company yet). Returns the company id. EVERY failure is the same token.
-- `p_auth_email` is the e-mail the application has JUST obtained from the Auth server for the signed-in user (getUser),
-- and only when Auth reports it confirmed. It must equal BOTH the invited address and the address stored in app.users:
-- the stored copy is a snapshot from first sign-in, so an Auth e-mail change after that (or an address that was never
-- really verified) cannot be used to redeem someone else's invitation (independent review, finding 1). The database
-- cannot see Auth, so this value is application-supplied: it is a guardrail like the rest of the context (SD-02).
CREATE FUNCTION "app"."accept_invitation"(p_token_hash bytea, p_auth_email text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_user uuid := "app"."current_user_id"();
  v_email text;
  v_auth text := lower(btrim(coalesce(p_auth_email, '')));
  v_inv "app"."invitations"%ROWTYPE;
  v_role_perms text[];
  v_existing text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'kg_not_authenticated' USING ERRCODE = 'invalid_authorization_specification';
  END IF;
  SELECT u."email" INTO v_email FROM "app"."users" u WHERE u."id" = v_user AND u."is_active";
  IF v_email IS NULL OR v_auth <> v_email OR p_token_hash IS NULL OR octet_length(p_token_hash) <> 32 THEN
    RAISE EXCEPTION 'kg_invitation_invalid' USING ERRCODE = 'no_data_found';
  END IF;
  -- Single use: the row is locked, so two simultaneous acceptances serialise and the second finds it 'accepted'.
  SELECT * INTO v_inv FROM "app"."invitations" i
   WHERE i."token_hash" = p_token_hash AND i."status" = 'pending'
     AND i."expires_at" > clock_timestamp() AND i."email" = v_email
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'kg_invitation_invalid' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT r."permissions" INTO v_role_perms FROM "app"."roles" r
   WHERE r."id" = v_inv."role_id" AND (r."company_id" IS NULL OR r."company_id" = v_inv."company_id");
  -- The inviter must STILL be an active member who may invite and still covers the role (a suspended or demoted
  -- inviter's outstanding invitations die with their access).
  IF v_role_perms IS NULL OR NOT EXISTS (
    SELECT 1 FROM "app"."memberships" m JOIN "app"."roles" r ON r."id" = m."role_id"
     WHERE m."company_id" = v_inv."company_id" AND m."user_id" = v_inv."invited_by" AND m."status" = 'active'
       AND 'members.invite' = ANY (r."permissions") AND v_role_perms <@ r."permissions"
  ) THEN
    RAISE EXCEPTION 'kg_invitation_invalid' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT m."status" INTO v_existing FROM "app"."memberships" m
   WHERE m."company_id" = v_inv."company_id" AND m."user_id" = v_user;
  IF v_existing IS NULL THEN
    INSERT INTO "app"."memberships" ("company_id", "user_id", "role_id", "status", "invited_by")
    VALUES (v_inv."company_id", v_user, v_inv."role_id", 'active', v_inv."invited_by");
  ELSIF v_existing = 'invited' THEN
    UPDATE "app"."memberships" SET "role_id" = v_inv."role_id", "status" = 'active'
     WHERE "company_id" = v_inv."company_id" AND "user_id" = v_user;
  ELSIF v_existing = 'suspended' THEN
    -- An invitation never lifts a suspension; an administrator must do that deliberately.
    RAISE EXCEPTION 'kg_invitation_invalid' USING ERRCODE = 'no_data_found';
  END IF;  -- already active: nothing changes, the invitation is simply consumed
  UPDATE "app"."invitations"
     SET "status" = 'accepted', "accepted_at" = clock_timestamp(), "accepted_by" = v_user
   WHERE "id" = v_inv."id";
  RETURN v_inv."company_id";
END
$$;

REVOKE ALL ON FUNCTION "app"."create_invitation"(text, uuid, bytea, integer), "app"."revoke_invitation"(uuid), "app"."accept_invitation"(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."create_invitation"(text, uuid, bytea, integer), "app"."revoke_invitation"(uuid), "app"."accept_invitation"(bytea, text) TO app_runtime;
COMMENT ON FUNCTION "app"."create_invitation"(text, uuid, bytea, integer) IS
  'SECURITY DEFINER (owner app_definer, search_path empty): stores an invitation for an e-mail and a role of the CURRENT company (token HASH only); needs members.invite; no escalation. Reviewed in D-039.';
COMMENT ON FUNCTION "app"."revoke_invitation"(uuid) IS
  'SECURITY DEFINER: revokes a pending invitation of the CURRENT company; needs members.invite. Reviewed in D-039.';
COMMENT ON FUNCTION "app"."accept_invitation"(bytea, text) IS
  'SECURITY DEFINER: the CURRENT user (the freshly verified Auth e-mail AND the stored e-mail must equal the invited e-mail) redeems a token hash once; every failure is kg_invitation_invalid. Reviewed in D-039.';

GRANT CREATE ON SCHEMA "app" TO app_definer;
ALTER FUNCTION "app"."create_invitation"(text, uuid, bytea, integer) OWNER TO app_definer;
ALTER FUNCTION "app"."revoke_invitation"(uuid) OWNER TO app_definer;
ALTER FUNCTION "app"."accept_invitation"(bytea, text) OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
