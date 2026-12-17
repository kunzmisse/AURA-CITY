-- AURA RP — métiers persistants et affectations sécurisées
create table if not exists public.player_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_code text not null check (job_code in ('delivery','taxi','mechanic','medic','police')),
  job_title text not null,
  status text not null default 'active' check (status in ('active','inactive')),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index if not exists player_jobs_one_active_per_user
  on public.player_jobs(user_id) where status = 'active';
create index if not exists player_jobs_user_history_idx
  on public.player_jobs(user_id, assigned_at desc);
alter table public.player_jobs enable row level security;
drop policy if exists "Players read own job history" on public.player_jobs;
create policy "Players read own job history" on public.player_jobs
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.aura_apply_for_job(p_job_code text)
returns table(job_code text, job_title text, assigned_at timestamptz)
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_title text;
begin
  if v_user is null then raise exception 'Authentification requise'; end if;
  v_title := case p_job_code
    when 'delivery' then 'Livreur'
    when 'taxi' then 'Chauffeur taxi'
    when 'mechanic' then 'Mécanicien'
    when 'medic' then 'Médecin'
    when 'police' then 'Policier'
    else null end;
  if v_title is null then raise exception 'Métier invalide'; end if;
  if not exists (select 1 from public.characters c where c.user_id = v_user) then
    raise exception 'Crée un personnage avant de choisir un métier';
  end if;
  update public.player_jobs set status = 'inactive', ended_at = now()
    where user_id = v_user and status = 'active';
  insert into public.player_jobs(user_id, job_code, job_title)
    values (v_user, p_job_code, v_title);
  return query select p_job_code, v_title, now();
end;
$$;

create or replace function public.aura_leave_job()
returns boolean language plpgsql security definer set search_path = public
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Authentification requise'; end if;
  update public.player_jobs set status = 'inactive', ended_at = now()
    where user_id = v_user and status = 'active';
  return found;
end;
$$;

revoke all on function public.aura_apply_for_job(text) from public;
revoke all on function public.aura_leave_job() from public;
grant execute on function public.aura_apply_for_job(text) to authenticated;
grant execute on function public.aura_leave_job() to authenticated;
