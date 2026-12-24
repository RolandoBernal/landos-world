-- LSA (Levi's School Agenda) Family Sync tables: the agenda link and one
-- review-status record per week, synced under the same shared family
-- Supabase account LLT and LWVD Family Sharing use.
-- Spec: lsa-phase-4-guided-review-sync-spec-draft-2026-12-23.md
-- sections 5/6/9 (Phase 4B).
--
-- Chief runs this in the Supabase SQL Editor (same as the LLT/LWVD
-- migrations), ideally before merging the Phase 4B PR — and in any case
-- before turning Family sync on anywhere. The app is inert until sync
-- is turned on per device, and turning it on before this migration
-- only queues locally with an error status; nothing is lost. The
-- browser app uses only the publishable/anon key; RLS below is the
-- security boundary. updated_by/recorded_by are device/role labels for
-- attribution, not authorization (shared-account model, spec section 4).
--
-- Agenda content is never stored here: only the link the family entered
-- and the review status (Monday, days marked, reviewed-at, content
-- state, week label, device label). Each device fetches the agenda
-- document from the link and parses it on-device. Class choices stay
-- on each device and have no table.
--
-- No Realtime publication: review status is not money, so the app
-- reconciles on LSA open and on coming online (spec section 5).
--
-- Safe to re-run: create table if not exists, drop policy/trigger if
-- exists, create or replace function. Note "if not exists" also means
-- a re-run will not reshape a table that already exists with a
-- different definition. No data is touched: this only creates schema
-- objects and grants; it never inserts, updates, or deletes rows.

create table if not exists public.lsa_family_settings (
  user_id uuid not null references auth.users(id) on delete restrict,
  -- The agenda link exactly as a parent entered it. Empty means the
  -- link was removed on a family phone and that removal synced.
  source_url text not null default ''
    check (char_length(source_url) <= 2048
      and (source_url = '' or source_url ~ '^https?://[^[:space:]]+$')),
  version integer not null default 1 check (version > 0),
  updated_by text not null default 'unset'
    check (updated_by in ('levi', 'parent', 'unset')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id)
);

create table if not exists public.lsa_reviews (
  user_id uuid not null references auth.users(id) on delete restrict,
  -- The target week's Monday; the week label is display text only, so
  -- a teacher fixing the label resets nothing.
  monday_date date not null
    check (extract(isodow from monday_date) = 1),
  days_reviewed text[] not null default '{}'
    check (days_reviewed <@ array['monday', 'tuesday', 'wednesday', 'thursday', 'friday']
      and cardinality(days_reviewed) <= 5),
  -- Null until Done: partial progress ("3 of 5") is a row too.
  reviewed_at timestamptz,
  content_state text
    check (content_state in ('structured', 'source-order', 'cached')),
  week_label text not null default '' check (char_length(week_label) <= 200),
  recorded_by text
    check (recorded_by in ('levi', 'parent', 'unset')),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, monday_date)
);

create or replace function public.set_lsa_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists set_lsa_family_settings_updated_at
  on public.lsa_family_settings;

create trigger set_lsa_family_settings_updated_at
before update on public.lsa_family_settings
for each row
execute function public.set_lsa_updated_at();

drop trigger if exists set_lsa_reviews_updated_at on public.lsa_reviews;

create trigger set_lsa_reviews_updated_at
before update on public.lsa_reviews
for each row
execute function public.set_lsa_updated_at();

-- Versioned updates, LWVD pattern: the client has no UPDATE grant, so
-- every edit goes through one of these security definer RPCs. The
-- update only lands when the row is still at p_expected_version; no
-- matching row returns a null row, which the client treats as a
-- conflict — for reviews it re-reads and merges (Done is monotonic:
-- earliest reviewed_at wins, days union, never un-done), for the link
-- it shows both links and waits for a parent's choice. Never silent
-- last-write-wins. COALESCE is SQL syntax and must never be
-- schema-qualified (see 202608150002_fix_versioned_rpc_coalesce.sql).

create or replace function public.update_lsa_family_settings_with_version(
  p_expected_version integer,
  p_source_url text,
  p_updated_by text
)
returns public.lsa_family_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  updated_settings public.lsa_family_settings;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'LSA family settings updates require an authenticated user.'
      using errcode = '28000';
  end if;

  update public.lsa_family_settings
  set
    source_url = coalesce(p_source_url, ''),
    updated_by = coalesce(p_updated_by, 'unset'),
    version = public.lsa_family_settings.version + 1
  where
    user_id = current_user_id
    and version = p_expected_version
  returning * into updated_settings;

  return updated_settings;
end;
$$;

revoke all on function public.update_lsa_family_settings_with_version(
  integer, text, text
) from public, anon;

grant execute on function public.update_lsa_family_settings_with_version(
  integer, text, text
) to authenticated;

create or replace function public.update_lsa_review_with_version(
  p_monday_date date,
  p_expected_version integer,
  p_days_reviewed text[],
  p_reviewed_at timestamptz,
  p_content_state text,
  p_week_label text,
  p_recorded_by text
)
returns public.lsa_reviews
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  updated_review public.lsa_reviews;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'LSA review updates require an authenticated user.'
      using errcode = '28000';
  end if;

  update public.lsa_reviews
  set
    days_reviewed = coalesce(p_days_reviewed, '{}'),
    reviewed_at = p_reviewed_at,
    content_state = p_content_state,
    week_label = coalesce(p_week_label, ''),
    recorded_by = p_recorded_by,
    version = public.lsa_reviews.version + 1
  where
    user_id = current_user_id
    and monday_date = p_monday_date
    and version = p_expected_version
  returning * into updated_review;

  return updated_review;
end;
$$;

revoke all on function public.update_lsa_review_with_version(
  date, integer, text[], timestamptz, text, text, text
) from public, anon;

grant execute on function public.update_lsa_review_with_version(
  date, integer, text[], timestamptz, text, text, text
) to authenticated;

alter table public.lsa_family_settings enable row level security;
alter table public.lsa_reviews enable row level security;

-- Intentionally no UPDATE or DELETE policies, and no UPDATE/DELETE
-- grants: authenticated browser clients can only select and insert
-- their own rows. Every edit goes through the versioned RPCs above,
-- so a stale write becomes a visible conflict instead of overwriting.
-- Rows are never deleted by the client; removing the agenda link
-- syncs as an empty source_url, and review records stand.
--
-- Revoke ALL first, then grant back only select/insert: Supabase
-- default privileges on new public tables can leave authenticated
-- holding TRUNCATE, REFERENCES, and TRIGGER, and TRUNCATE bypasses
-- RLS. Revoking only update/delete would not guarantee the
-- select/insert-only boundary above (the LWVD lesson).

revoke all on public.lsa_family_settings from authenticated, anon, public;
grant select, insert on public.lsa_family_settings to authenticated;

revoke all on public.lsa_reviews from authenticated, anon, public;
grant select, insert on public.lsa_reviews to authenticated;

drop policy if exists "LSA family settings select owned rows"
  on public.lsa_family_settings;
create policy "LSA family settings select owned rows"
on public.lsa_family_settings
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "LSA family settings insert owned rows"
  on public.lsa_family_settings;
create policy "LSA family settings insert owned rows"
on public.lsa_family_settings
for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "LSA reviews select owned rows" on public.lsa_reviews;
create policy "LSA reviews select owned rows"
on public.lsa_reviews
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "LSA reviews insert owned rows" on public.lsa_reviews;
create policy "LSA reviews insert owned rows"
on public.lsa_reviews
for insert
to authenticated
with check (user_id = auth.uid());

-- Verification (run manually in the SQL Editor after applying; all read-only):
--
-- 1. Tables exist (expect 2 rows):
--    select table_name from information_schema.tables
--    where table_schema = 'public'
--      and table_name in ('lsa_family_settings', 'lsa_reviews')
--    order by table_name;
--
-- 2. RLS enabled (expect relrowsecurity = true for both):
--    select c.relname, c.relrowsecurity
--    from pg_catalog.pg_class c
--    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public'
--      and c.relname in ('lsa_family_settings', 'lsa_reviews')
--    order by c.relname;
--
-- 3. Client grants are select/insert only (expect authenticated: INSERT and
--    SELECT per table, nothing for anon; the table owner / service_role rows
--    with full privileges are normal and not client access):
--    select grantee, table_name, privilege_type
--    from information_schema.role_table_grants
--    where table_schema = 'public'
--      and table_name in ('lsa_family_settings', 'lsa_reviews')
--      and grantee in ('anon', 'authenticated', 'public')
--    order by table_name, grantee, privilege_type;
--
-- 4. Policies are select/insert only (expect 4 rows, cmd SELECT or INSERT):
--    select tablename, policyname, cmd from pg_catalog.pg_policies
--    where schemaname = 'public'
--      and tablename in ('lsa_family_settings', 'lsa_reviews')
--    order by tablename, cmd;
--
-- 5. Versioned RPCs exist (expect the 2 update_lsa_*_with_version functions):
--    select p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)
--    from pg_catalog.pg_proc p
--    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.proname like 'update_lsa\_%'
--    order by p.proname;
--
-- 6. No Realtime for LSA (expect 0 rows — reconcile on open/online only):
--    select tablename from pg_catalog.pg_publication_tables
--    where pubname = 'supabase_realtime'
--      and tablename in ('lsa_family_settings', 'lsa_reviews')
--    order by tablename;
