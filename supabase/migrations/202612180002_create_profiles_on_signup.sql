-- AURA RP: create a profile for each Auth user without overwriting existing profiles.
-- Actual schema: profiles(id, email, username). Existing profiles and roles are preserved.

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
      insert into public.profiles (id, email, username)
      values (new.id, coalesce(new.email, ''), candidate_username)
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

-- Process missing profiles one by one so two users with the same requested username
-- cannot select the same username during a single bulk INSERT.
do $$
declare
  auth_user record;
  base_username text;
  candidate_username text;
  suffix text;
  attempt integer;
begin
  for auth_user in
    select u.id, u.email, u.raw_user_meta_data
    from auth.users u
    where not exists (select 1 from public.profiles p where p.id = u.id)
    order by u.created_at, u.id
  loop
    base_username := coalesce(
      nullif(trim(auth_user.raw_user_meta_data ->> 'username'), ''),
      nullif(split_part(coalesce(auth_user.email, ''), '@', 1), ''),
      'Joueur'
    );
    candidate_username := base_username;
    suffix := '_' || left(replace(auth_user.id::text, '-', ''), 8);
    attempt := 0;

    loop
      begin
        insert into public.profiles (id, email, username)
        values (auth_user.id, coalesce(auth_user.email, ''), candidate_username)
        on conflict (id) do nothing;
        exit;
      exception when unique_violation then
        attempt := attempt + 1;
        candidate_username := left(base_username, greatest(1, 63 - length(suffix) - length(attempt::text) - 1))
          || suffix || case when attempt > 1 then '_' || attempt::text else '' end;
      end;
    end loop;
  end loop;
end;
$$;
