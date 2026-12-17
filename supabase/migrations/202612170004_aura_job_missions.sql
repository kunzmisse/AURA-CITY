-- AURA RP — première boucle de missions métiers et portefeuille séparé
-- Les récompenses sont déterminées exclusivement par PostgreSQL, jamais par le navigateur.
create table if not exists public.player_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
alter table public.player_wallets enable row level security;
drop policy if exists "Players read own wallet" on public.player_wallets;
create policy "Players read own wallet" on public.player_wallets
  for select to authenticated using (auth.uid() = user_id);

create table if not exists public.job_missions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_code text not null check (job_code in ('delivery','taxi','mechanic','medic','police')),
  mission_title text not null,
  reward bigint not null check (reward > 0),
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create unique index if not exists job_missions_one_active_per_player
  on public.job_missions(user_id) where status = 'active';
create index if not exists job_missions_player_history
  on public.job_missions(user_id, started_at desc);
alter table public.job_missions enable row level security;
drop policy if exists "Players read own missions" on public.job_missions;
create policy "Players read own missions" on public.job_missions
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.aura_start_job_mission()
returns table(mission_id uuid, mission_title text, reward bigint, started_at timestamptz)
language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid(); v_job text; v_title text; v_reward bigint; v_id uuid; v_started timestamptz;
begin
  if v_user is null then raise exception 'Authentification requise'; end if;
  select job_code into v_job from public.player_jobs where user_id = v_user and status = 'active' limit 1;
  if v_job is null then raise exception 'Choisis d’abord un métier à la mairie'; end if;
  if exists (select 1 from public.job_missions where user_id = v_user and status = 'active') then
    raise exception 'Tu as déjà une mission en cours';
  end if;
  v_title := case v_job
    when 'delivery' then 'Livraison express'
    when 'taxi' then 'Course de taxi'
    when 'mechanic' then 'Assistance mécanique'
    when 'medic' then 'Intervention médicale'
    when 'police' then 'Patrouille de quartier' end;
  v_reward := case v_job when 'delivery' then 120 when 'taxi' then 150 when 'mechanic' then 180 when 'medic' then 200 when 'police' then 175 end;
  insert into public.job_missions(user_id, job_code, mission_title, reward)
    values (v_user, v_job, v_title, v_reward)
    returning id, job_missions.started_at into v_id, v_started;
  return query select v_id, v_title, v_reward, v_started;
end;
$$;

create or replace function public.aura_complete_job_mission()
returns table(earned bigint, wallet_balance bigint)
language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid(); v_mission public.job_missions%rowtype; v_balance bigint;
begin
  if v_user is null then raise exception 'Authentification requise'; end if;
  select * into v_mission from public.job_missions
    where user_id = v_user and status = 'active' for update;
  if not found then raise exception 'Aucune mission en cours'; end if;
  if v_mission.started_at > now() - interval '45 seconds' then
    raise exception 'Mission trop récente : attends encore un peu avant de la valider';
  end if;
  update public.job_missions set status = 'completed', completed_at = now() where id = v_mission.id;
  insert into public.player_wallets(user_id, balance) values (v_user, v_mission.reward)
    on conflict (user_id) do update
      set balance = public.player_wallets.balance + excluded.balance, updated_at = now()
    returning balance into v_balance;
  return query select v_mission.reward, v_balance;
end;
$$;

revoke all on function public.aura_start_job_mission() from public;
revoke all on function public.aura_complete_job_mission() from public;
grant execute on function public.aura_start_job_mission() to authenticated;
grant execute on function public.aura_complete_job_mission() to authenticated;
