-- AURA RP: ensure every Supabase Auth signup gets a matching game profile.
-- Uses the actual schema: id, email, username.
-- Preserves existing profiles and roles; generates a unique fallback username on collision.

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

  if exists (
    select 1 from public.profiles p
    where lower(p.username) = lower(chosen_username)
      and p.id <> new.id
  ) then
    chosen_username := left(chosen_username, 48) || '_' || left(replace(new.id::text, '-', ''), 8);
  end if;

  insert into public.profiles (id, email, username)
  values (new.id, coalesce(new.email, ''), chosen_username)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists aura_on_auth_user_created on auth.users;
create trigger aura_on_auth_user_created
  after insert on auth.users
  for each row execute function public.aura_create_profile_for_new_user();

-- Backfill only missing profiles; duplicate usernames receive a stable ID suffix.
insert into public.profiles (id, email, username)
select
  u.id,
  coalesce(u.email, ''),
  case
    when exists (
      select 1 from public.profiles p
      where lower(p.username) = lower(coalesce(
        nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
        nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
        'Joueur'
      ))
    )
    then left(coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
      nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
      'Joueur'
    ), 48) || '_' || left(replace(u.id::text, '-', ''), 8)
    else coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
      nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
      'Joueur'
    )
  end
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;
