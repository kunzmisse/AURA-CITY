-- AURA RP — schéma initial Supabase
-- À exécuter dans Supabase > SQL Editor.
-- Le rôle admin est attribué uniquement à l'adresse propriétaire vérifiée.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  username text not null unique,
  role text not null default 'player' check (role in ('player','moderator','admin')),
  cash bigint not null default 500 check (cash >= 0),
  level integer not null default 1 check (level >= 1),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Players can read their own profile" on public.profiles;
create policy "Players can read their own profile"
  on public.profiles for select to authenticated
  using (auth.uid() = id);

drop policy if exists "Players can update their own username" on public.profiles;
create policy "Players can update their own username"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Empêche les joueurs de modifier leur rôle, leur argent ou leur niveau.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.role := old.role;
    new.cash := old.cash;
    new.level := old.level;
    new.email := old.email;
    new.id := old.id;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_fields_trigger on public.profiles;
create trigger protect_profile_fields_trigger
before update on public.profiles
for each row execute function public.protect_profile_fields();

create or replace function public.handle_new_aura_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  clean_username text;
begin
  clean_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    split_part(new.email, '@', 1)
  );
  insert into public.profiles (id, email, username, role)
  values (
    new.id,
    new.email,
    clean_username,
    case when lower(new.email) = 'kunz_misse@yahoo.com' then 'admin' else 'player' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_aura_auth_user_created on auth.users;
create trigger on_aura_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_aura_user();

-- Données staff : seul le backend privilégié doit créer/modifier les rôles staff.
-- Ne jamais exposer la clé service_role dans le navigateur.
