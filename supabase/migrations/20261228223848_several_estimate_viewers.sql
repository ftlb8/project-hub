-- The setting estimated_cost_viewer can now hold a list of people. A single id, as saved before, still works.
create or replace function private.cost_share() returns numeric language sql stable security definer set search_path = '' as $$
  select case when private.level() = 'padmin'
    and exists (select 1 from public.settings v where v.key = 'estimated_cost_viewer' and v.value ? private.me()::text)
    then (select nullif((r.value #>> '{}')::numeric, 0) from public.settings r where r.key = 'estimated_cost_share') end
$$;
