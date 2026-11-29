-- What the time logs say about overhead: hours and staff cost by kind of work, over a range of half-months.
-- Admin only, because it uses cost rates. Logged time only; estimates are left out.
create function public.overhead_measured(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o jsonb;
begin
  if not private.is_admin() then raise exception 'Only an admin can see measured overhead'; end if;
  select jsonb_build_object(
      'from', min(x.period_start), 'to', max(x.period_start), 'logs', count(distinct (x.person_id, x.period_start)), 'people', count(distinct x.person_id),
      'groups', coalesce((select jsonb_object_agg(g.grp, jsonb_build_object('hours', g.hours, 'cost', g.cost)) from (
          select y.grp, round(sum(y.hours), 2) as hours, round(sum(y.hours * private.cost_rate(y.person_id, y.period_start)), 2) as cost
          from (select e.person_id, e.period_start, e.hours,
                  case when e.project_id is not null then (select case when p.type = 'internal' then 'internal' else 'client' end from public.projects p where p.id = e.project_id)
                       else (select c.type::text from public.time_categories c where c.id = e.category_id) end as grp
                from public.time_entries e
                where e.hours > 0 and (p_from is null or e.period_start >= p_from) and (p_to is null or e.period_start <= p_to)) y
          group by y.grp) g), '{}'::jsonb))
    into o
  from public.time_entries x
  where x.hours > 0 and (p_from is null or x.period_start >= p_from) and (p_to is null or x.period_start <= p_to);
  return o;
end $$;
revoke execute on function public.overhead_measured(date, date) from anon, public;
grant execute on function public.overhead_measured(date, date) to authenticated;
