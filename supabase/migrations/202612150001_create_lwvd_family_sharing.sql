-- LWVD (Violet Dineros) Family Sharing tables: per-kid profiles, transactions,
-- and goals, synced under the same shared family Supabase account LLT uses.
-- Spec: lwvd-family-sharing-spec-2026-12-15.md sections 5/7/11 (PR A).
--
-- Chief runs this in the Supabase SQL Editor (same as the LLT migrations).
-- The browser app uses only the publishable/anon key; RLS below is the
-- security boundary. entered_by/last_edited_by/deleted_by are device labels
-- for attribution, not authorization (shared-account model, spec section 2).
--
-- Safe to re-run: create table/index if not exists, drop policy/trigger if
-- exists, create or replace function, and the Realtime publication adds are
-- wrapped so duplicates are ignored. Note "if not exists" also means a re-run
-- will not reshape a table that already exists with a different definition.
-- No data is touched: this only creates schema objects and grants; it never
-- inserts, updates, or deletes rows.

create table if not exists public.lwvd_profiles (
  user_id uuid not null references auth.users(id) on delete restrict,
  profile_key text not null check (profile_key in ('levi', 'violet')),
  first_name text not null
    check (char_length(first_name) between 1 and 40
      and char_length(btrim(first_name)) > 0),
  starting_balance_cents bigint not null check (starting_balance_cents >= 0),
  payday date,
  frequency text not null default ''
    check (frequency in ('', 'weekly', 'biweekly', 'monthly')),
  version integer not null default 1 check (version > 0),
  entered_by text not null default 'Unknown'
    check (entered_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  last_edited_by text
    check (last_edited_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  deleted_at timestamptz,
  deleted_by text
    check (deleted_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, profile_key)
);

create table if not exists public.lwvd_transactions (
  user_id uuid not null references auth.users(id) on delete restrict,
  profile_key text not null check (profile_key in ('levi', 'violet')),
  id text not null check (char_length(id) > 0),
  type text not null check (type in ('income', 'expense')),
  amount_cents bigint not null check (amount_cents > 0),
  -- Label set is exactly today's client set (violet-dineros/model.js
  -- TRANSACTION_LABELS); ledger labels are deferred to backlog item 5.
  label text not null check (
    (type = 'income' and label in ('Allowance', 'Paycheck', 'Gift', 'Other'))
    or (type = 'expense' and label in ('Food', 'Shopping', 'Fun', 'Gas', 'Other'))
  ),
  description text not null default '' check (char_length(description) <= 120),
  recorded_at timestamptz not null,
  version integer not null default 1 check (version > 0),
  entered_by text not null default 'Unknown'
    check (entered_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  last_edited_by text
    check (last_edited_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  deleted_at timestamptz,
  deleted_by text
    check (deleted_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, profile_key, id)
);

create index if not exists lwvd_transactions_user_profile_recorded_idx
  on public.lwvd_transactions (user_id, profile_key, recorded_at desc);

create table if not exists public.lwvd_goals (
  user_id uuid not null references auth.users(id) on delete restrict,
  profile_key text not null check (profile_key in ('levi', 'violet')),
  id text not null check (char_length(id) > 0),
  name text not null
    check (char_length(name) <= 80 and char_length(btrim(name)) > 0),
  emoji text not null default '' check (char_length(emoji) <= 64),
  target_cents bigint not null check (target_cents > 0),
  reserved_cents bigint not null check (reserved_cents >= 0),
  archived boolean not null default false,
  sort_order integer not null default 0 check (sort_order >= 0),
  version integer not null default 1 check (version > 0),
  entered_by text not null default 'Unknown'
    check (entered_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  last_edited_by text
    check (last_edited_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  deleted_at timestamptz,
  deleted_by text
    check (deleted_by in ('Rolando', 'Emily', 'Levi', 'Violet', 'Unknown')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, profile_key, id),
  check (reserved_cents <= target_cents),
  check (not archived or reserved_cents = 0)
);

create index if not exists lwvd_goals_user_profile_sort_idx
  on public.lwvd_goals (user_id, profile_key, sort_order);

create or replace function public.set_lwvd_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists set_lwvd_profiles_updated_at on public.lwvd_profiles;

create trigger set_lwvd_profiles_updated_at
before update on public.lwvd_profiles
for each row
execute function public.set_lwvd_updated_at();

drop trigger if exists set_lwvd_transactions_updated_at on public.lwvd_transactions;

create trigger set_lwvd_transactions_updated_at
before update on public.lwvd_transactions
for each row
execute function public.set_lwvd_updated_at();

drop trigger if exists set_lwvd_goals_updated_at on public.lwvd_goals;

create trigger set_lwvd_goals_updated_at
before update on public.lwvd_goals
for each row
execute function public.set_lwvd_updated_at();

-- Versioned updates, LLT records pattern: the client has no UPDATE grant, so
-- every edit (including soft-delete via deleted_at/deleted_by) goes through
-- one of these security definer RPCs. The update only lands when the row is
-- still at p_expected_version; no matching row returns a null row, which the
-- client treats as a conflict (never silent last-write-wins on money).
-- COALESCE is SQL syntax and must never be schema-qualified (see
-- 202608150002_fix_versioned_rpc_coalesce.sql).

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

create or replace function public.update_lwvd_transaction_with_version(
  p_profile_key text,
  p_id text,
  p_expected_version integer,
  p_type text,
  p_amount_cents bigint,
  p_label text,
  p_description text,
  p_recorded_at timestamptz,
  p_entered_by text,
  p_last_edited_by text,
  p_deleted_at timestamptz,
  p_deleted_by text
)
returns public.lwvd_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  updated_transaction public.lwvd_transactions;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'LWVD transaction updates require an authenticated user.'
      using errcode = '28000';
  end if;

  update public.lwvd_transactions
  set
    type = p_type,
    amount_cents = p_amount_cents,
    label = p_label,
    description = coalesce(p_description, ''),
    recorded_at = p_recorded_at,
    entered_by = coalesce(p_entered_by, 'Unknown'),
    last_edited_by = p_last_edited_by,
    deleted_at = p_deleted_at,
    deleted_by = p_deleted_by,
    version = public.lwvd_transactions.version + 1
  where
    user_id = current_user_id
    and profile_key = p_profile_key
    and id = p_id
    and version = p_expected_version
  returning * into updated_transaction;

  return updated_transaction;
end;
$$;

revoke all on function public.update_lwvd_transaction_with_version(
  text, text, integer, text, bigint, text, text, timestamptz, text, text,
  timestamptz, text
) from public, anon;

grant execute on function public.update_lwvd_transaction_with_version(
  text, text, integer, text, bigint, text, text, timestamptz, text, text,
  timestamptz, text
) to authenticated;

create or replace function public.update_lwvd_goal_with_version(
  p_profile_key text,
  p_id text,
  p_expected_version integer,
  p_name text,
  p_emoji text,
  p_target_cents bigint,
  p_reserved_cents bigint,
  p_archived boolean,
  p_sort_order integer,
  p_entered_by text,
  p_last_edited_by text,
  p_deleted_at timestamptz,
  p_deleted_by text
)
returns public.lwvd_goals
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  updated_goal public.lwvd_goals;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'LWVD goal updates require an authenticated user.'
      using errcode = '28000';
  end if;

  update public.lwvd_goals
  set
    name = p_name,
    emoji = coalesce(p_emoji, ''),
    target_cents = p_target_cents,
    reserved_cents = p_reserved_cents,
    archived = p_archived,
    sort_order = p_sort_order,
    entered_by = coalesce(p_entered_by, 'Unknown'),
    last_edited_by = p_last_edited_by,
    deleted_at = p_deleted_at,
    deleted_by = p_deleted_by,
    version = public.lwvd_goals.version + 1
  where
    user_id = current_user_id
    and profile_key = p_profile_key
    and id = p_id
    and version = p_expected_version
  returning * into updated_goal;

  return updated_goal;
end;
$$;

revoke all on function public.update_lwvd_goal_with_version(
  text, text, integer, text, text, bigint, bigint, boolean, integer, text,
  text, timestamptz, text
) from public, anon;

grant execute on function public.update_lwvd_goal_with_version(
  text, text, integer, text, text, bigint, bigint, boolean, integer, text,
  text, timestamptz, text
) to authenticated;

alter table public.lwvd_profiles enable row level security;
alter table public.lwvd_transactions enable row level security;
alter table public.lwvd_goals enable row level security;

-- Intentionally no UPDATE or DELETE policies, and no UPDATE/DELETE grants:
-- authenticated browser clients can only select and insert their own rows.
-- Every edit goes through the versioned RPCs above (so a stale write becomes
-- a visible conflict instead of overwriting), and deletion is a soft-delete
-- (deleted_at/deleted_by set via RPC) so a stale device cannot resurrect a
-- deleted row. Rows are never permanently deleted by the client.
--
-- Revoke ALL first, then grant back only select/insert: Supabase default
-- privileges on new public tables can leave authenticated holding TRUNCATE,
-- REFERENCES, and TRIGGER, and TRUNCATE bypasses RLS. Revoking only
-- update/delete would not guarantee the select/insert-only boundary above.

revoke all on public.lwvd_profiles from authenticated, anon, public;
grant select, insert on public.lwvd_profiles to authenticated;

revoke all on public.lwvd_transactions from authenticated, anon, public;
grant select, insert on public.lwvd_transactions to authenticated;

revoke all on public.lwvd_goals from authenticated, anon, public;
grant select, insert on public.lwvd_goals to authenticated;

drop policy if exists "LWVD profiles select owned rows" on public.lwvd_profiles;
create policy "LWVD profiles select owned rows"
on public.lwvd_profiles
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "LWVD profiles insert owned rows" on public.lwvd_profiles;
create policy "LWVD profiles insert owned rows"
on public.lwvd_profiles
for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "LWVD transactions select owned rows" on public.lwvd_transactions;
create policy "LWVD transactions select owned rows"
on public.lwvd_transactions
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "LWVD transactions insert owned rows" on public.lwvd_transactions;
create policy "LWVD transactions insert owned rows"
on public.lwvd_transactions
for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "LWVD goals select owned rows" on public.lwvd_goals;
create policy "LWVD goals select owned rows"
on public.lwvd_goals
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "LWVD goals insert owned rows" on public.lwvd_goals;
create policy "LWVD goals insert owned rows"
on public.lwvd_goals
for insert
to authenticated
with check (user_id = auth.uid());

-- Realtime is an enhancement over reconcile-on-enter/online (spec section 7);
-- each add is wrapped separately so re-running, or a project without the
-- supabase_realtime publication, cannot fail the migration or skip a table.
do $$
begin
  begin
    alter publication supabase_realtime add table public.lwvd_profiles;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.lwvd_transactions;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.lwvd_goals;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end;
$$;

-- Verification (run manually in the SQL Editor after applying; all read-only):
--
-- 1. Tables exist (expect 3 rows):
--    select table_name from information_schema.tables
--    where table_schema = 'public'
--      and table_name in ('lwvd_profiles', 'lwvd_transactions', 'lwvd_goals')
--    order by table_name;
--
-- 2. RLS enabled (expect relrowsecurity = true for all 3):
--    select c.relname, c.relrowsecurity
--    from pg_catalog.pg_class c
--    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public'
--      and c.relname in ('lwvd_profiles', 'lwvd_transactions', 'lwvd_goals')
--    order by c.relname;
--
-- 3. Client grants are select/insert only (expect authenticated: INSERT and
--    SELECT per table, nothing for anon; the table owner / service_role rows
--    with full privileges are normal and not client access):
--    select grantee, table_name, privilege_type
--    from information_schema.role_table_grants
--    where table_schema = 'public'
--      and table_name in ('lwvd_profiles', 'lwvd_transactions', 'lwvd_goals')
--      and grantee in ('anon', 'authenticated', 'public')
--    order by table_name, grantee, privilege_type;
--
-- 4. Policies are select/insert only (expect 6 rows, cmd SELECT or INSERT):
--    select tablename, policyname, cmd from pg_catalog.pg_policies
--    where schemaname = 'public'
--      and tablename in ('lwvd_profiles', 'lwvd_transactions', 'lwvd_goals')
--    order by tablename, cmd;
--
-- 5. Versioned RPCs exist (expect the 3 update_lwvd_*_with_version functions):
--    select p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)
--    from pg_catalog.pg_proc p
--    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.proname like 'update_lwvd\_%'
--    order by p.proname;
--
-- 6. Realtime publication includes all 3 tables (expect 3 rows):
--    select tablename from pg_catalog.pg_publication_tables
--    where pubname = 'supabase_realtime'
--      and tablename in ('lwvd_profiles', 'lwvd_transactions', 'lwvd_goals')
--    order by tablename;
