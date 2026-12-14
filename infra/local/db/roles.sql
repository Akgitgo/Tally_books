-- Runs once, when the database volume is first initialised (mounted into the image's init-scripts).
-- Gives ONLY the Auth service's database role a password (GoTrue must log in to create its tables).
-- Every other Supabase service role keeps no password, so it cannot log in; the stack does not run those
-- services. The password is the local-only POSTGRES_PASSWORD from infra/local/.env.
\set pgpass `echo "$POSTGRES_PASSWORD"`
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
