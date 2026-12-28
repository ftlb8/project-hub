-- Project owners ticked in Settings can see the estimated cost and margin too, on the projects they can open.
create or replace function private.cost_share() returns numeric language sql stable security definer set search_path = '' as $$
  select case when private.level() in ('padmin', 'owner')
    and exists (select 1 from public.settings v where v.key = 'estimated_cost_viewer' and v.value ? private.me()::text)
    then (select nullif((r.value #>> '{}')::numeric, 0) from public.settings r where r.key = 'estimated_cost_share') end
$$;
