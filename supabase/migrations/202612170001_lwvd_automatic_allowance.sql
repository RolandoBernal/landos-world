-- LWVD (Violet Dineros) Automatic Allowance: three profile columns plus a
-- new overload of the profile versioned-update RPC carrying them.
-- Spec: lwvd-allowance-auto-deposit-spec-2026-12-16.md sections 5-6.
--
-- ORDER MATTERS: Chief runs this in the Supabase SQL Editor BEFORE the
-- Automatic Allowance PR merges/deploys. The new client sends the three
-- allowance fields on every profile insert/update and would error against
-- the old schema. Old clients keep working against the new schema: they
-- ignore the new columns, and the legacy guard below stops an old client
-- from silently changing payday/frequency (the allowance schedule) while
-- automatic allowance is on, which would bypass the restart rule it
-- cannot know about.
--
-- Safe to re-run: add column if not exists, create or replace function.
-- No data is touched: this only adds columns and functions; existing rows
-- get allowance_enabled = false, amount/starts-on null (feature off).

alter table public.lwvd_profiles
  add column if not exists allowance_amount_cents bigint
    check (allowance_amount_cents is null or allowance_amount_cents > 0),
  add column if not exists allowance_enabled boolean not null default false,
  add column if not exists allowance_starts_on date;

-- New overload: same versioned-update contract as the original, plus the
-- three allowance fields. PostgREST resolves by parameter names, so the
-- new client (which sends p_allowance_*) lands here and old clients
-- (which do not) land on the guarded original below.
create or replace function public.update_lwvd_profile_with_version(
  p_profile_key text,
  p_expected_version integer,
  p_first_name text,
  p_starting_balance_cents bigint,
  p_payday date,
  p_frequency text,
  p_allowance_amount_cents bigint,
  p_allowance_enabled boolean,
  p_allowance_starts_on date,
  p_entered_by text,
  p_last_edited_by text,
  p_deleted_at timestamptz,
  p_deleted_by text
)
returns public.lwvd_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  updated_profile public.lwvd_profiles;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'LWVD profile updates require an authenticated user.'
      using errcode = '28000';
  end if;

  update public.lwvd_profiles
  set
    first_name = p_first_name,
    starting_balance_cents = p_starting_balance_cents,
    payday = p_payday,
    frequency = coalesce(p_frequency, ''),
    allowance_amount_cents = p_allowance_amount_cents,
    allowance_enabled = coalesce(p_allowance_enabled, false),
    allowance_starts_on = p_allowance_starts_on,
    entered_by = coalesce(p_entered_by, 'Unknown'),
    last_edited_by = p_last_edited_by,
    deleted_at = p_deleted_at,
    deleted_by = p_deleted_by,
    version = public.lwvd_profiles.version + 1
  where
    user_id = current_user_id
    and profile_key = p_profile_key
    and version = p_expected_version
  returning * into updated_profile;

  return updated_profile;
end;
$$;

revoke all on function public.update_lwvd_profile_with_version(
  text, integer, text, bigint, date, text, bigint, boolean, date,
  text, text, timestamptz, text
) from public, anon;

grant execute on function public.update_lwvd_profile_with_version(
  text, integer, text, bigint, date, text, bigint, boolean, date,
  text, text, timestamptz, text
) to authenticated;

-- Legacy guard: the original signature stays for old clients, but its body
-- now refuses a payday/frequency change while automatic allowance is on.
-- Payday + frequency ARE the allowance schedule; changing them must reset
-- allowance_starts_on (the restart rule), which an old client cannot do.
-- 23514 is already in the client's deterministic-code set, so the old
-- client shows its existing "Needs attention - A change could not sync"
-- instead of silently moving the schedule; updating the app and re-saving
-- in Settings resolves it. Non-schedule edits from old clients (name,
-- Starting Balance) still apply and never clear the allowance fields,
-- because this update does not touch those columns. A stale-version call
-- still returns a null row (the conflict path), exactly as before.
create or replace function public.update_lwvd_profile_with_version(
  p_profile_key text,
  p_expected_version integer,
  p_first_name text,
  p_starting_balance_cents bigint,
  p_payday date,
  p_frequency text,
  p_entered_by text,
  p_last_edited_by text,
  p_deleted_at timestamptz,
  p_deleted_by text
)
returns public.lwvd_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  current_profile public.lwvd_profiles;
  updated_profile public.lwvd_profiles;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'LWVD profile updates require an authenticated user.'
      using errcode = '28000';
  end if;

  select * into current_profile
  from public.lwvd_profiles
  where
    user_id = current_user_id
    and profile_key = p_profile_key
    and version = p_expected_version;

  if not found then
    return null;
  end if;

  if current_profile.allowance_enabled
    and (current_profile.payday is distinct from p_payday
      or current_profile.frequency is distinct from coalesce(p_frequency, ''))
  then
    raise exception 'Automatic allowance is on: payday and pay frequency can only be changed from an updated app.'
      using errcode = '23514';
  end if;

  update public.lwvd_profiles
  set
    first_name = p_first_name,
    starting_balance_cents = p_starting_balance_cents,
    payday = p_payday,
    frequency = coalesce(p_frequency, ''),
    entered_by = coalesce(p_entered_by, 'Unknown'),
    last_edited_by = p_last_edited_by,
    deleted_at = p_deleted_at,
    deleted_by = p_deleted_by,
    version = public.lwvd_profiles.version + 1
  where
    user_id = current_user_id
    and profile_key = p_profile_key
    and version = p_expected_version
  returning * into updated_profile;

  return updated_profile;
end;
$$;

revoke all on function public.update_lwvd_profile_with_version(
  text, integer, text, bigint, date, text, text, text, timestamptz, text
) from public, anon;

grant execute on function public.update_lwvd_profile_with_version(
  text, integer, text, bigint, date, text, text, text, timestamptz, text
) to authenticated;

-- Verification (run manually in the SQL Editor after applying; read-only):
--
-- 1. The three columns exist with the right types (expect 3 rows:
--    allowance_amount_cents bigint, allowance_enabled boolean,
--    allowance_starts_on date):
--    select column_name, data_type, is_nullable, column_default
--    from information_schema.columns
--    where table_schema = 'public' and table_name = 'lwvd_profiles'
--      and column_name like 'allowance\_%'
--    order by column_name;
--
-- 2. Both RPC overloads exist (expect 2 rows; the longer argument list
--    contains p_allowance_amount_cents, p_allowance_enabled,
--    p_allowance_starts_on):
--    select p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)
--    from pg_catalog.pg_proc p
--    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public'
--      and p.proname = 'update_lwvd_profile_with_version'
--    order by pg_catalog.pg_get_function_identity_arguments(p.oid);
--
-- 3. Existing profiles are untouched and off (expect allowance_enabled =
--    false, amount and starts-on null, until a parent turns it on):
--    select profile_key, allowance_amount_cents, allowance_enabled,
--      allowance_starts_on
--    from public.lwvd_profiles
--    order by profile_key;
