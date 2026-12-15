-- Fix table grants on the four live Lee Lee's Tracker tables.
--
-- The migrations that created these tables revoked only update/delete (or
-- nothing) from authenticated before granting the intended privileges.
-- Supabase default privileges on new public tables can leave authenticated
-- holding the rest of the default set -- TRUNCATE, REFERENCES, TRIGGER, and
-- for lee_lee_foods / lee_lee_saved_meals also DELETE. TRUNCATE bypasses
-- RLS, so the documented client boundary was not actually guaranteed.
--
-- This revokes everything from the client roles, then grants back exactly
-- the intended privileges (matching the RLS policies: records and shared
-- settings are select/insert with edits via versioned RPCs; foods and
-- saved meals also allow direct update). The audit and sensor tables
-- already revoke all from authenticated and are not touched here.
--
-- Chief runs this in the Supabase SQL Editor, same as the other LLT
-- migrations. Safe to re-run (revoke/grant are idempotent) and touches no
-- data: it changes table privileges only, never rows.

begin;

revoke all on public.lee_lee_records from authenticated, anon, public;
grant select, insert on public.lee_lee_records to authenticated;

revoke all on public.lee_lee_shared_settings from authenticated, anon, public;
grant select, insert on public.lee_lee_shared_settings to authenticated;

revoke all on public.lee_lee_foods from authenticated, anon, public;
grant select, insert, update on public.lee_lee_foods to authenticated;

revoke all on public.lee_lee_saved_meals from authenticated, anon, public;
grant select, insert, update on public.lee_lee_saved_meals to authenticated;

commit;

-- Verification (run manually in the SQL Editor after applying; read-only):
-- expect exactly 10 rows, all for authenticated -- INSERT and SELECT on
-- lee_lee_records and lee_lee_shared_settings; INSERT, SELECT, and UPDATE
-- on lee_lee_foods and lee_lee_saved_meals; nothing for anon or public:
--
--    select grantee, table_name, privilege_type
--    from information_schema.role_table_grants
--    where table_schema = 'public'
--      and table_name in ('lee_lee_records', 'lee_lee_shared_settings',
--                         'lee_lee_foods', 'lee_lee_saved_meals')
--      and grantee in ('anon', 'authenticated', 'public')
--    order by table_name, grantee, privilege_type;
