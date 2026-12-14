-- Hardening migration (decisions D-047 database-side verification of the user's own token, D-048 MFA; SD-02).
-- Runs as `app_owner`. WHAT THIS CHANGES: `app.current_user_id()` no longer has to trust a settable variable. In
-- mode `verified_hs256` the application hands the database the user's own Auth access token (`app.jwt`, set by
-- withUser()/withTenant()); the database verifies its HS256 signature, expiry, audience and role ITSELF, with key
-- material that `app_runtime` cannot read, and derives the user id (and the `aal` assurance level) from the
-- VERIFIED claims. A compromised application can then act only as users whose live tokens it can see, not as an
-- arbitrary user, and MFA (`aal2`) can be enforced by the database. Mode `trusted_context` (the Phase 1A behaviour,
-- identity from `app.user_id`) remains the migration default so a database without key material is not bricked;
-- switching to the strong mode is an operations step (scripts/db/configure-identity.mjs) and is never done by a
-- migration, because the key must not be in git.
--
-- LIMITS (stated, not hidden): only HS256 (the legacy shared secret) can be verified here; an asymmetric (ES256/RS256)
-- project needs a different verifier (docs/sd-02-database-side-verification.md). The database cannot see Auth, so a
-- revoked-but-unexpired token still verifies until it expires (the application still asks the Auth server on every
-- request, D-034). The key material is readable by superusers and by app_definer's functions, never by app_runtime.
--
-- Review checklist for every definer function here (asserted by tests/db/roles-and-grants.test.ts): owner app_definer |
-- SET search_path = '' | schema-qualified | no dynamic SQL | EXECUTE only where listed. (No FROM/EXECUTE words in comments
-- inside function bodies: the catalog test scans the source text.)

-- ===== 1. Identity settings and key material =============================================================
CREATE TABLE "app"."auth_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "identity_mode" TEXT NOT NULL DEFAULT 'trusted_context',
    -- HMAC key pads derived from the JWT secret (K xor 0x36 and K xor 0x5c, 64 bytes each). Equivalent in
    -- sensitivity to the secret itself: never granted to the application role, never copied into the audit log.
    "jwt_ipad" BYTEA,
    "jwt_opad" BYTEA,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "auth_settings_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "app"."auth_settings" ADD CONSTRAINT "auth_settings_singleton" CHECK ("id" = 1);
ALTER TABLE "app"."auth_settings" ADD CONSTRAINT "auth_settings_mode_valid" CHECK ("identity_mode" IN ('trusted_context', 'verified_hs256'));
ALTER TABLE "app"."auth_settings" ADD CONSTRAINT "auth_settings_pads_present" CHECK (
  "identity_mode" <> 'verified_hs256' OR (octet_length("jwt_ipad") = 64 AND octet_length("jwt_opad") = 64)
);
INSERT INTO "app"."auth_settings" ("id") VALUES (1); -- before RLS is enabled: the owner may still insert
ALTER TABLE "app"."auth_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app"."auth_settings" FORCE ROW LEVEL SECURITY;
-- Only the definer role ever sees the row (its functions verify tokens); the application role has no policy and no grant.
CREATE POLICY "auth_settings_definer_read" ON "app"."auth_settings" FOR SELECT TO app_definer USING (true);
CREATE POLICY "auth_settings_definer_update" ON "app"."auth_settings" FOR UPDATE TO app_definer USING (true) WITH CHECK (true);
GRANT SELECT ON "app"."auth_settings" TO app_definer;
GRANT UPDATE ("identity_mode", "jwt_ipad", "jwt_opad", "updated_at") ON "app"."auth_settings" TO app_definer;
-- A change of mode is audited; the key pads are NEVER copied into an audit image.
CREATE TRIGGER "audit_capture" AFTER INSERT OR UPDATE OR DELETE ON "app"."auth_settings"
  FOR EACH ROW EXECUTE FUNCTION "app"."audit_capture"('jwt_ipad', 'jwt_opad');

-- ===== 2. Roles that need MFA: derived, never set by hand =================================================
-- A role needs two-step verification when it holds an administrative permission. PROVISIONAL rule (D-048): Owner and
-- Admin (they hold members.manage / roles.manage / fy.unlock) and any custom role with one of those permissions.
ALTER TABLE "app"."roles" ADD COLUMN "requires_mfa" BOOLEAN NOT NULL DEFAULT false;
CREATE FUNCTION "app"."roles_set_requires_mfa"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
  AS $$
BEGIN
  NEW."requires_mfa" := NEW."permissions" && ARRAY['members.manage', 'roles.manage', 'fy.unlock']::text[];
  RETURN NEW;
END
$$;
CREATE TRIGGER "roles_requires_mfa" BEFORE INSERT OR UPDATE OF "permissions", "requires_mfa" ON "app"."roles"
  FOR EACH ROW EXECUTE FUNCTION "app"."roles_set_requires_mfa"();
-- Recompute for the roles that already exist (system role templates): same in-migration NO FORCE bracket as SD-03.
ALTER TABLE "app"."roles" NO FORCE ROW LEVEL SECURITY;
UPDATE "app"."roles" SET "permissions" = "permissions";
ALTER TABLE "app"."roles" FORCE ROW LEVEL SECURITY;

-- ===== 3. current_user_id(): trusted context OR a database-verified token =================================
-- Replaced by the owner first (it is still owned by app_owner), handed to app_definer at the end.
CREATE OR REPLACE FUNCTION "app"."current_user_id"() RETURNS uuid
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_verified boolean;
  v_claims jsonb;
BEGIN
  SELECT s."identity_mode" = 'verified_hs256' INTO v_verified FROM "app"."auth_settings" s WHERE s."id" = 1;
  IF coalesce(v_verified, false) THEN
    v_claims := "app"."verified_claims"();
    IF v_claims IS NULL THEN
      RETURN NULL;
    END IF;
    RETURN (v_claims ->> 'sub')::uuid;
  END IF;
  RETURN nullif(current_setting('app.user_id', true), '')::uuid;
END
$$;

-- ===== 4. Functions owned by app_definer (created AS app_definer, so there is no hand-over to get wrong) ====
GRANT CREATE ON SCHEMA "app" TO app_definer;
SET ROLE app_definer;

-- The VERIFIED claims of the token in `app.jwt`, or NULL. Any defect (not verified mode, no token, wrong shape, bad
-- encoding, wrong algorithm, bad signature, expired, wrong audience or role, anonymous, subject not a UUID) is NULL: fail closed.
CREATE FUNCTION "app"."verified_claims"() RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_ipad bytea;
  v_opad bytea;
  v_jwt text;
  v_parts text[];
  v_header jsonb;
  v_payload jsonb;
  v_sig bytea;
  v_expected bytea;
  v_exp numeric;
BEGIN
  SELECT s."jwt_ipad", s."jwt_opad" INTO v_ipad, v_opad
    FROM "app"."auth_settings" s WHERE s."id" = 1 AND s."identity_mode" = 'verified_hs256';
  IF v_ipad IS NULL OR v_opad IS NULL THEN
    RETURN NULL;
  END IF;
  v_jwt := current_setting('app.jwt', true);
  IF v_jwt IS NULL OR length(v_jwt) NOT BETWEEN 20 AND 4096
     OR v_jwt !~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' THEN
    RETURN NULL;
  END IF;
  v_parts := string_to_array(v_jwt, '.');
  BEGIN
    v_header := convert_from(decode(translate(v_parts[1], '-_', '+/') || repeat('=', (4 - length(v_parts[1]) % 4) % 4), 'base64'), 'UTF8')::jsonb;
    v_payload := convert_from(decode(translate(v_parts[2], '-_', '+/') || repeat('=', (4 - length(v_parts[2]) % 4) % 4), 'base64'), 'UTF8')::jsonb;
    v_sig := decode(translate(v_parts[3], '-_', '+/') || repeat('=', (4 - length(v_parts[3]) % 4) % 4), 'base64');
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF jsonb_typeof(v_header) IS DISTINCT FROM 'object' OR jsonb_typeof(v_payload) IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  -- Only HS256 is accepted: never "none", never another algorithm the attacker might choose.
  IF v_header ->> 'alg' IS DISTINCT FROM 'HS256' THEN
    RETURN NULL;
  END IF;
  -- HMAC-SHA256(key, message) = sha256(opad || sha256(ipad || message)), pads precomputed at configuration time.
  v_expected := sha256(v_opad || sha256(v_ipad || convert_to(v_parts[1] || '.' || v_parts[2], 'UTF8')));
  -- Compare digests of both values so the comparison time does not depend on how many leading bytes match.
  IF sha256(v_expected) <> sha256(v_sig) THEN
    RETURN NULL;
  END IF;
  BEGIN
    v_exp := (v_payload ->> 'exp')::numeric;
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF v_exp IS NULL OR v_exp <= date_part('epoch', clock_timestamp()) THEN
    RETURN NULL;
  END IF;
  IF v_payload ->> 'aud' IS DISTINCT FROM 'authenticated' OR v_payload ->> 'role' IS DISTINCT FROM 'authenticated' THEN
    RETURN NULL;
  END IF;
  IF coalesce(v_payload ->> 'is_anonymous', 'false') = 'true' THEN
    RETURN NULL;
  END IF;
  IF coalesce(v_payload ->> 'sub', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;
  RETURN v_payload;
END
$$;

-- Is the CURRENT session two-step verified? In verified mode: the verified token says aal2. In trusted-context mode the
-- database cannot know, so it returns true and the APPLICATION is the only enforcer (documented limitation).
CREATE FUNCTION "app"."mfa_satisfied"() RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_verified boolean;
  v_claims jsonb;
BEGIN
  SELECT s."identity_mode" = 'verified_hs256' INTO v_verified FROM "app"."auth_settings" s WHERE s."id" = 1;
  IF NOT coalesce(v_verified, false) THEN
    RETURN true;
  END IF;
  v_claims := "app"."verified_claims"();
  RETURN v_claims IS NOT NULL AND v_claims ->> 'aal' = 'aal2';
END
$$;

-- has_permission now also requires two-step verification for roles that need it.
CREATE OR REPLACE FUNCTION "app"."has_permission"(p_permission text) RETURNS boolean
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
         AND (NOT r."requires_mfa" OR "app"."mfa_satisfied"())
    )
  $$;

-- The operations entry point: turn the strong mode on (or back off) and load the key. EXECUTE only for app_owner.
-- The key arrives as a parameter from the operations script and is stored as HMAC pads; it is never in git and
-- never in the audit log.
CREATE FUNCTION "app"."configure_identity"(p_mode text, p_secret bytea) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  AS $$
DECLARE
  v_key bytea;
  v_ipad bytea;
  v_opad bytea;
  i integer;
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('trusted_context', 'verified_hs256') THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_mode = 'trusted_context' THEN
    UPDATE "app"."auth_settings" SET "identity_mode" = 'trusted_context', "jwt_ipad" = NULL, "jwt_opad" = NULL,
           "updated_at" = clock_timestamp() WHERE "id" = 1;
    RETURN;
  END IF;
  IF p_secret IS NULL OR octet_length(p_secret) < 32 THEN
    RAISE EXCEPTION 'kg_invalid_argument' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- HMAC key preparation: longer than the 64-byte block is hashed first, then zero-padded to 64 bytes.
  v_key := CASE WHEN octet_length(p_secret) > 64 THEN sha256(p_secret) ELSE p_secret END;
  v_key := v_key || decode(repeat('00', 64 - octet_length(v_key)), 'hex');
  v_ipad := v_key;
  v_opad := v_key;
  FOR i IN 0..63 LOOP
    v_ipad := set_byte(v_ipad, i, get_byte(v_key, i) # 54);
    v_opad := set_byte(v_opad, i, get_byte(v_key, i) # 92);
  END LOOP;
  UPDATE "app"."auth_settings" SET "identity_mode" = 'verified_hs256', "jwt_ipad" = v_ipad, "jwt_opad" = v_opad,
         "updated_at" = clock_timestamp() WHERE "id" = 1;
END
$$;

REVOKE ALL ON FUNCTION "app"."verified_claims"(), "app"."mfa_satisfied"(), "app"."configure_identity"(text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."configure_identity"(text, bytea) TO app_owner;
COMMENT ON FUNCTION "app"."verified_claims"() IS
  'SECURITY DEFINER, internal (no EXECUTE for the application role): the claims of the user''s own HS256 token in app.jwt after the database verified signature, expiry, audience and role; NULL otherwise. Reviewed in D-047.';
COMMENT ON FUNCTION "app"."mfa_satisfied"() IS
  'SECURITY DEFINER, internal: true when the verified token says aal2 (verified mode) or always true in trusted-context mode (the application enforces then). Reviewed in D-048.';
COMMENT ON FUNCTION "app"."configure_identity"(text, bytea) IS
  'SECURITY DEFINER, EXECUTE only for app_owner (operations): selects the identity mode and loads the HMAC key material. Reviewed in D-047.';
RESET ROLE;

-- ===== 5. current_user_id() is now a definer function: hand it over (privileges first, then the owner) ==========
REVOKE ALL ON FUNCTION "app"."current_user_id"() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "app"."current_user_id"() TO app_runtime, app_definer;
COMMENT ON FUNCTION "app"."current_user_id"() IS
  'SECURITY DEFINER (owner app_definer, search_path empty): the CURRENT user id: from the database-verified token in app.jwt (mode verified_hs256) or from app.user_id (mode trusted_context, a guardrail only: SD-02). Reviewed in D-047.';
ALTER FUNCTION "app"."current_user_id"() OWNER TO app_definer;
REVOKE CREATE ON SCHEMA "app" FROM app_definer;
