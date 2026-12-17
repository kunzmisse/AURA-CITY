-- AURA RP core schema — apply in Supabase SQL Editor.
-- Existing profiles table is upgraded safely; no client can assign staff roles or currency.
create extension if not exists pgcrypto;

alter table public.profiles
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists bank bigint not null default 0 check (bank >= 0),
  add column if not exists job text not null default 'unemployed',
  add column if not exists inventory jsonb not null default '[]'::jsonb;

alter table public.profiles enable row level security;

drop policy if exists "Players can read their own profile" on public.profiles;
create policy "Players can read their own profile"
on public.profiles for select to authenticated using (auth.uid() = id);

drop policy if exists "Players can update their own username" on public.profiles;
create policy "Players can update their own username"
on public.profiles for update to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

create or replace function public.aura_protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public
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
create trigger aura_protect_profile_fields before update on public.profiles
for each row execute function public.aura_protect_profile_fields();

create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  first_name text not null check (char_length(first_name) between 2 and 32),
  last_name text not null check (char_length(last_name) between 2 and 32),
  appearance jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists characters_user_id_idx on public.characters(user_id);
alter table public.characters enable row level security;
drop policy if exists "Players manage their own characters" on public.characters;
create policy "Players manage their own characters" on public.characters
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.player_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid references auth.users(id) on delete set null,
  category text not null,
  description text not null check (char_length(description) between 10 and 2000),
  status text not null default 'open' check (status in ('open','reviewing','closed')),
  created_at timestamptz not null default now()
);
alter table public.player_reports enable row level security;
drop policy if exists "Players create reports" on public.player_reports;
create policy "Players create reports" on public.player_reports
for insert to authenticated with check (auth.uid() = reporter_id);
drop policy if exists "Players read own reports" on public.player_reports;
create policy "Players read own reports" on public.player_reports
for select to authenticated using (auth.uid() = reporter_id);

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid not null references auth.users(id),
  target_user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('warn','kick','ban','unban')),
  reason text not null check (char_length(reason) between 3 and 1000),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.moderation_actions enable row level security;
-- No client-side staff policies: staff workflows must go through a trusted server
-- that validates role from the database before executing moderation commands.

-- Founder bootstrap: run ONLY after registering and verifying the founder account.
-- Replace the email below with the verified founder email, then uncomment:
-- update public.profiles set role = 'admin' where lower(email) = lower('FOUNDER_EMAIL_HERE');

