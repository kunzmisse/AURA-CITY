-- AURA-CITY security hardening: new accounts are always players.
-- Existing valid staff roles are preserved; unknown/null role values are normalized.
-- Apply through Supabase SQL Editor after reviewing the migration.

alter table public.profiles
  add column if not exists role text;

update public.profiles
set role = 'player'
where role is null or role not in ('player', 'moderator', 'admin');

alter table public.profiles
  alter column role set default 'player',
  alter column role set not null;

alter table public.profiles
  drop constraint if exists profiles_role_allowed;

alter table public.profiles
  add constraint profiles_role_allowed
  check (role in ('player', 'moderator', 'admin'));

-- Signup trigger: never copy a role from user metadata or client input.
create or replace function public.aura_create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_username text;
  candidate_username text;
  suffix text;
  attempt integer := 0;
begin
  base_username := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Joueur'
  );
  candidate_username := base_username;
  suffix := '_' || left(replace(new.id::text, '-', ''), 8);

  loop
    begin
      insert into public.profiles (id, email, username, role)
      values (new.id, coalesce(new.email, ''), candidate_username, 'player')
      on conflict (id) do nothing;
      return new;
    exception when unique_violation then
      attempt := attempt + 1;
      candidate_username := left(base_username, greatest(1, 63 - length(suffix) - length(attempt::text) - 1))
        || suffix || case when attempt > 1 then '_' || attempt::text else '' end;
    end;
  end loop;
end;
$$;

drop trigger if exists aura_on_auth_user_created on auth.users;
create trigger aura_on_auth_user_created
  after insert on auth.users
  for each row execute function public.aura_create_profile_for_new_user();

-- Defense in depth: authenticated users may edit their own username, but cannot
-- change identity, staff role, wallet, level, job, or inventory through profile updates.
create or replace function public.aura_protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.id := old.id;
    new.email := old.email;
    new.role := old.role;
    new.cash := old.cash;
    new.bank := old.bank;
    new.level := old.level;
    new.job := old.job;
    new.inventory := old.inventory;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists aura_protect_profile_fields on public.profiles;
create trigger aura_protect_profile_fields
  before update on public.profiles
  for each row execute function public.aura_protect_profile_fields();

-- Trigger functions are invoked by PostgreSQL triggers, not exposed as RPC endpoints.
revoke all on function public.aura_create_profile_for_new_user() from public, anon, authenticated;
revoke all on function public.aura_protect_profile_fields() from public, anon, authenticated;
