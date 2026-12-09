-- Time only: can sign in, log their own time, and nothing else.
-- "Member" now means someone who works with project information; time-only people are not members, so every rule
-- that asks for a member (projects, plans, people, clients, programmes, capacity) leaves them out without being touched.
create or replace function private.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() not in ('none', 'time')
$$;
create function private.can_log() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() <> 'none'
$$;
revoke execute on function private.can_log() from public, anon;
grant execute on function private.can_log() to authenticated, service_role;

-- A time-only person cannot open a project even if someone names them on it.
create or replace function private.can_see_project(pid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member() and (private.sees_all()
      or exists (select 1 from public.projects p where p.id = pid and p.owner_id = private.me())
      or exists (select 1 from public.project_coordinators c where c.project_id = pid and c.person_id = private.me())
      or exists (select 1 from public.test_projects t where t.project_id = pid and t.person_id = private.me()))
$$;

-- What the time sheet needs: the categories and two settings.
drop policy time_categories_read on public.time_categories;
create policy time_categories_read on public.time_categories for select to authenticated using ((select private.can_log()));
drop policy settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (
  (select private.is_admin())
  or ((select private.can_log()) and key in ('time_tracking_start', 'time_due_days'))
  or ((select private.is_member()) and key in ('default_indirect_pct', 'health_watch_pct', 'health_risk_pct'))
  or ((select private.sees_money()) and key in ('overhead_staff_pct', 'overhead_other_pct')));

-- People: a time-only person gets their own row and nobody else's. Everyone else also learns who can be named as a coordinator.
create or replace function public.people_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
      (to_jsonb(p) - 'access_level')
      || jsonb_build_object('has_access', p.access_level <> 'none', 'can_own', p.access_level in ('admin', 'padmin', 'owner'),
                            'can_coordinate', p.access_level in ('admin', 'padmin', 'owner', 'coord'))
      || case when private.is_admin() or p.id = private.me() then jsonb_build_object('access_level', p.access_level) else '{}'::jsonb end
      order by p.name), '[]'::jsonb)
  from public.people p
  where (private.is_member() and (not p.is_test or private.is_admin() or p.id = private.me()))
     or (private.can_log() and p.id = private.me())
$$;

-- The projects a person can log time against: name, type and client only. Active ones, plus any they have already logged on.
create function public.time_projects() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when private.can_log() then coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'type', p.type, 'stage', p.stage, 'client', c.name) order by p.name)
    from public.projects p left join public.clients c on c.id = p.client_id
    where p.stage = 'active' or exists (select 1 from public.time_entries e where e.project_id = p.id and e.person_id = private.me())), '[]'::jsonb)
  else '[]'::jsonb end
$$;
revoke execute on function public.time_projects() from public, anon;
grant execute on function public.time_projects() to authenticated, service_role;

-- Saving a quote or a budget is for members only.
do $$
declare d text; old text := $o$if me is null then raise exception 'You are not signed in, or you have no access'; end if;$o$;
begin
  d := pg_get_functiondef('public.save_budget(jsonb)'::regprocedure);
  if position(old in d) = 0 then raise exception 'public.save_budget no longer has the expected sign-in check'; end if;
  execute replace(d, old, $n$if me is null or not private.is_member() then raise exception 'You are not signed in, or you have no access'; end if;$n$);
end $$;
