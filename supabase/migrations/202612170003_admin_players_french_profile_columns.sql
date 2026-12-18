-- AURA RP: admin player list aligned with the actual profiles schema.
-- Keeps the caller JWT and database-side admin check; no service-role access.

create or replace function public.aura_admin_list_players(
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  perform public.aura_require_admin();

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)
    into result
  from (
    select
      p.id,
      coalesce(u.email, p.email, '') as email,
      p.username,
      p.role,
      p.cash,
      p.bank,
      p.level,
      p.job,
      p.created_at
    from public.profiles p
    left join auth.users u on u.id = p.id
    order by p.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, coalesce(p_offset, 0))
  ) as t;

  return result;
end;
$$;

revoke all on function public.aura_admin_list_players(integer, integer) from public, anon;
grant execute on function public.aura_admin_list_players(integer, integer) to authenticated;
