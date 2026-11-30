-- Security hardening after the Nov 30, 2026 review.

-- 1. Identity: a person is recognised only when they signed in with Google. An email-and-password account
--    carrying the same address is not accepted, whatever the Auth settings say.
create or replace function private.me() returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.people p
  where lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
    and p.access_level <> 'none'
    and (p.end_date is null or p.end_date >= current_date)
  limit 1
$$;

-- 2. Settings: everyone reads only what their screens need. Overhead rates are for people who see money,
--    reminder settings (including the trial address) are for admins.
drop policy settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (
  (select private.is_admin())
  or ((select private.is_member()) and key in ('time_tracking_start', 'time_due_days', 'default_indirect_pct', 'health_watch_pct', 'health_risk_pct'))
  or ((select private.sees_money()) and key in ('overhead_staff_pct', 'overhead_other_pct')));

-- 3. Programme contract links move to their own table, so the database (not only the screen) keeps them
--    from coordinators. Read: admins and project admins, and owners of a project in the programme.
create table public.programme_contracts (
  programme_id uuid primary key references public.programmes on delete cascade,
  contract_url text not null default '',
  updated_at timestamptz not null default now()
);
insert into public.programme_contracts (programme_id, contract_url) select id, contract_url from public.programmes where coalesce(contract_url, '') <> '';
alter table public.programmes drop column contract_url;
alter table public.programme_contracts enable row level security;
revoke all on public.programme_contracts from anon, public;
grant select, insert, update, delete on public.programme_contracts to authenticated;
create policy programme_contracts_read on public.programme_contracts for select to authenticated using (
  (select private.sees_all())
  or ((select private.sees_money()) and exists (select 1 from public.projects p where p.programme_id = programme_contracts.programme_id and private.can_see_project(p.id))));
create policy programme_contracts_write on public.programme_contracts for all to authenticated
  using ((select private.sees_all())) with check ((select private.sees_all()) and (contract_url = '' or contract_url ~* '^https?://'));

-- 4. Internal helpers: signed-out visitors lose the right to run them. Signed-in people keep exactly the
--    helpers they could already run (the access rules call them).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, has_function_privilege('authenticated', p.oid, 'execute') as auth_x
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.auth_x then execute format('grant execute on function %s to authenticated, service_role', f.sig); end if;
  end loop;
end $$;
alter default privileges in schema private revoke execute on functions from public, anon;
