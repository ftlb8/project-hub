-- Other people's access level is no longer readable by non-admins.
-- The people table stays readable column by column, without access_level; the app reads people through people_list(),
-- which gives everyone two yes/no facts per person (has access, can own a project), each person their own level, and admins every level.
-- Step 1 of 2: the function. The table is locked down in the next migration, once the app reads people through this function.
create function public.people_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
      (to_jsonb(p) - 'access_level')
      || jsonb_build_object('has_access', p.access_level <> 'none', 'can_own', p.access_level in ('admin', 'padmin', 'owner'))
      || case when private.is_admin() or p.id = private.me() then jsonb_build_object('access_level', p.access_level) else '{}'::jsonb end
      order by p.name), '[]'::jsonb)
  from public.people p
  where private.is_member() and (not p.is_test or private.is_admin() or p.id = private.me())
$$;
revoke execute on function public.people_list() from public, anon;
grant execute on function public.people_list() to authenticated, service_role;
