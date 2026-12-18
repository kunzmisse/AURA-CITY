-- AURA RP: ensure every Supabase Auth signup gets a matching game profile.
-- Safe to apply to the existing project: keeps existing profiles and roles unchanged.
-- Also backfills Auth users created before this trigger existed.

create or replace function public.aura_create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  chosen_username text;
begin
  chosen_username := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Joueur'
  );

  insert into public.profiles (id, email, "nom d'utilisateur")
  values (new.id, coalesce(new.email, ''), chosen_username)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists aura_on_auth_user_created on auth.users;
create trigger aura_on_auth_user_created
  after insert on auth.users
  for each row execute function public.aura_create_profile_for_new_user();

-- Backfill only missing profiles; never overwrite existing player data or staff roles.
insert into public.profiles (id, email, "nom d'utilisateur")
select
  u.id,
  coalesce(u.email, ''),
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Joueur'
  )
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;
