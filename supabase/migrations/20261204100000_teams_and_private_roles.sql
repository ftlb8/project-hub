-- Teams, and roles kept private.
-- A person's role says something about their level, so only admins may see who has which role. Everyone else
-- sees the person's team instead. The role moves out of public.people (readable by every member) into its own
-- admin-only table; prices and costs are still worked out from it inside the database.

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.teams enable row level security;
revoke all on public.teams from anon, public;
grant select, insert, update, delete on public.teams to authenticated;
create policy teams_read on public.teams for select to authenticated using ((select private.is_member()));
create policy teams_admin on public.teams for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create trigger audit after insert or update or delete on public.teams for each row execute function private.audit();

alter table public.people add column team_id uuid references public.teams;
create index on public.people (team_id);

-- One row per person who has a role. The key is the person's id (named id so the change log records it).
create table public.person_roles (
  id uuid primary key references public.people on delete cascade,
  role_id uuid not null references public.roles,
  updated_at timestamptz not null default now()
);
create index on public.person_roles (role_id);
insert into public.person_roles (id, role_id) select id, role_id from public.people where role_id is not null;
alter table public.person_roles enable row level security;
revoke all on public.person_roles from anon, public;
grant select, insert, update, delete on public.person_roles to authenticated;
create policy person_roles_admin on public.person_roles for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create trigger audit after insert or update or delete on public.person_roles for each row execute function private.audit();

create or replace function private.line_cost(pid uuid, rid uuid, d date) returns numeric language sql stable security definer set search_path = '' as $$
  select case when pid is not null then private.cost_rate(pid, d)
    else coalesce(
      (select avg(private.cost_rate(p.id, d)) from public.people p join public.person_roles pr on pr.id = p.id
        where pr.role_id = rid and (p.end_date is null or p.end_date >= d) and (p.start_date is null or p.start_date <= d)),
      (select avg(private.cost_rate(pr.id, d)) from public.person_roles pr where pr.role_id = rid), 0) end
$$;
create or replace function private.line_price(pid uuid, rid uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select r.client_rate from public.role_rates r
    where r.role_id = coalesce(rid, (select pr.role_id from public.person_roles pr where pr.id = pid))), 0)
$$;

alter table public.people drop column role_id;
