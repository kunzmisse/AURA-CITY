-- AURA RP admin API: all privileged reads/writes are gated by the caller's JWT and database role.
-- Apply this migration in Supabase SQL Editor after the existing core migration.

create or replace function public.aura_require_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ) then
    raise exception 'Accès administrateur requis' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.aura_admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public.aura_require_admin();
  select jsonb_build_object(
    'players_total', (select count(*) from public.profiles),
    'players_online', 0,
    'reports_open', (select count(*) from public.player_reports where status = 'open'),
    'reports_reviewing', (select count(*) from public.player_reports where status = 'reviewing'),
    'bans_total', (select count(*) from public.moderation_actions where action = 'ban')
  ) into result;
  return result;
end;
$$;

create or replace function public.aura_admin_list_players(p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public.aura_require_admin();
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
  from (
    select id, email, username, role, cash, bank, level, job, created_at
    from public.profiles
    order by created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, coalesce(p_offset, 0))
  ) t;
  return result;
end;
$$;

create or replace function public.aura_admin_list_reports(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public.aura_require_admin();
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into result
  from (
    select r.id, r.reporter_id, reporter.username as reporter_username,
           r.target_user_id, target.username as target_username,
           r.category, r.description, r.status, r.created_at
    from public.player_reports r
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.profiles target on target.id = r.target_user_id
    order by r.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) t;
  return result;
end;
$$;

create or replace function public.aura_admin_update_report(p_report_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare updated public.player_reports;
begin
  perform public.aura_require_admin();
  if p_status not in ('open', 'reviewing', 'closed') then
    raise exception 'Statut de signalement invalide';
  end if;
  update public.player_reports set status = p_status
  where id = p_report_id returning * into updated;
  if updated.id is null then raise exception 'Signalement introuvable'; end if;
  return jsonb_build_object('id', updated.id, 'status', updated.status);
end;
$$;

create or replace function public.aura_admin_moderate(
  p_target_user_id uuid,
  p_action text,
  p_reason text,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare inserted public.moderation_actions;
begin
  perform public.aura_require_admin();
  if p_action not in ('warn', 'kick', 'ban', 'unban') then
    raise exception 'Action de modération invalide';
  end if;
  if p_reason is null or char_length(trim(p_reason)) not between 3 and 1000 then
    raise exception 'Le motif doit contenir entre 3 et 1000 caractères';
  end if;
  if p_target_user_id = auth.uid() then
    raise exception 'Cette action ne peut pas cibler le compte administrateur connecté';
  end if;
  insert into public.moderation_actions (moderator_id, target_user_id, action, reason, expires_at)
  values (auth.uid(), p_target_user_id, p_action, trim(p_reason), p_expires_at)
  returning * into inserted;
  return jsonb_build_object('id', inserted.id, 'action', inserted.action, 'created_at', inserted.created_at);
end;
$$;

revoke all on function public.aura_require_admin() from public, anon, authenticated;
revoke all on function public.aura_admin_overview() from public, anon;
revoke all on function public.aura_admin_list_players(integer, integer) from public, anon;
revoke all on function public.aura_admin_list_reports(integer) from public, anon;
revoke all on function public.aura_admin_update_report(uuid, text) from public, anon;
revoke all on function public.aura_admin_moderate(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.aura_admin_overview() to authenticated;
grant execute on function public.aura_admin_list_players(integer, integer) to authenticated;
grant execute on function public.aura_admin_list_reports(integer) to authenticated;
grant execute on function public.aura_admin_update_report(uuid, text) to authenticated;
grant execute on function public.aura_admin_moderate(uuid, text, text, timestamptz) to authenticated;
