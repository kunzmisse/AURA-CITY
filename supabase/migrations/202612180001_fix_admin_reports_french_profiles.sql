-- Fix the admin reports RPC for the French profile column names used by AURA.
-- Apply this migration in Supabase SQL Editor after the existing admin migrations.

create or replace function public.aura_admin_list_reports(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public.aura_require_admin();

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into result
  from (
    select
      r.id,
      r.reporter_id,
      reporter."nom d'utilisateur" as reporter_username,
      r.target_user_id,
      target."nom d'utilisateur" as target_username,
      r.category,
      r.description,
      r.status,
      r.created_at
    from public.player_reports r
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.profiles target on target.id = r.target_user_id
    order by r.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) as t;

  return result;
end;
$$;

revoke all on function public.aura_admin_list_reports(integer) from public, anon;
grant execute on function public.aura_admin_list_reports(integer) to authenticated;
