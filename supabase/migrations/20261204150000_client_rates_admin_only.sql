-- Client rates per role and per person are for admins only, for now. Project admins keep project totals.
-- One switch decides it, so it can be opened to project admins later by changing a setting, not the code:
--   insert into public.settings (key, value) values ('padmin_sees_client_rates', 'true') on conflict (key) do update set value = excluded.value;
create function private.sees_rates() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() = 'admin'
      or (private.level() = 'padmin' and coalesce((select (s.value #>> '{}')::boolean from public.settings s where s.key = 'padmin_sees_client_rates'), false))
$$;
revoke execute on function private.sees_rates() from public, anon;
grant execute on function private.sees_rates() to authenticated, service_role;

drop policy role_rates_read on public.role_rates;
create policy role_rates_read on public.role_rates for select to authenticated using ((select private.sees_rates()));

-- The per-person client rate on a project page follows the same switch.
do $$
declare d text; old text := $o$case when lvl in ('admin', 'padmin') and not internal then jsonb_build_object('client_rate'$o$;
begin
  select pg_get_functiondef('private.summary(uuid)'::regprocedure) into d;
  if position(old in d) = 0 then raise exception 'private.summary no longer has the expected client_rate line'; end if;
  execute replace(d, old, $n$case when private.sees_rates() and not internal then jsonb_build_object('client_rate'$n$);
end $$;
