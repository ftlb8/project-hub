-- Metaculus Project Hub: initial schema
-- Tables, access rules (row level security) and the change log.
-- Saving quotes/budgets and the level-aware totals come in the next migration.

create schema if not exists private;

-- ---------- types ----------
create type public.access_level   as enum ('admin','padmin','owner','coord','none');
create type public.project_type   as enum ('client','internal');
create type public.project_stage  as enum ('quote','active','completed','lost');
create type public.version_kind   as enum ('quote','original','reforecast','correction');
create type public.cost_treatment as enum ('markup','pass');
create type public.cost_category  as enum ('prize','compute','travel','personnel','other');
create type public.payment_status as enum ('planned','invoiced','paid');
create type public.actual_type    as enum ('pro','markup','pass');

-- ---------- people, roles, rates ----------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- Client rate by role. Separate table so it can be hidden from owners and coordinators.
create table public.role_rates (
  role_id uuid primary key references public.roles on delete cascade,
  client_rate numeric(10,2) not null check (client_rate >= 0),
  updated_at timestamptz not null default now()
);
create table public.people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  role_id uuid references public.roles,
  kind text not null default 'Employee',
  weekly_hours numeric(5,2) not null default 40 check (weekly_hours between 0 and 80),
  project_share numeric(4,3) not null default 0.8 check (project_share between 0 and 1),
  start_date date,
  end_date date,
  access_level public.access_level not null default 'none',
  created_at timestamptz not null default now()
);
create unique index people_email_key on public.people (lower(email));
-- Salary, benefits and other costs, dated. Admin only.
create table public.comp_history (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people on delete cascade,
  effective_from date not null,
  salary numeric(12,2) not null default 0 check (salary >= 0),
  benefits numeric(12,2) not null default 0 check (benefits >= 0),
  other numeric(12,2) not null default 0 check (other >= 0),
  unique (person_id, effective_from)
);

-- ---------- clients ----------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default 'Commercial',
  created_by uuid references public.people,
  created_at timestamptz not null default now()
);
-- Contact and notes are only for people who work with the client.
create table public.client_details (
  client_id uuid primary key references public.clients on delete cascade,
  contact text not null default '',
  notes text not null default ''
);

-- ---------- projects ----------
-- Name, dates, stage and owner are visible to every member (Schedule and Capacity need them).
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type public.project_type not null default 'client',
  client_id uuid references public.clients,
  stage public.project_stage not null default 'quote',
  owner_id uuid not null references public.people,
  start_date date not null,
  end_date date not null,
  description text not null default '',
  follow_on_of uuid references public.projects,
  won_on date,
  lost_on date,
  completed_on date,
  created_by uuid references public.people,
  created_at timestamptz not null default now(),
  updated_by uuid references public.people,
  updated_at timestamptz not null default now(),
  constraint client_required check (type = 'internal' or client_id is not null),
  constraint start_on_half_month check (extract(day from start_date) in (1, 16)),
  constraint end_on_half_month check (extract(day from end_date) = 15 or extract(day from end_date + 1) = 1),
  constraint end_after_start check (end_date > start_date)
);
-- Price side of a project. Hidden from coordinators.
create table public.project_money (
  project_id uuid primary key references public.projects on delete cascade,
  indirect_pct numeric(6,4) not null default 0.10 check (indirect_pct >= 0),
  adjustment_pct numeric(6,4) not null default 0,
  target_price numeric(12,2),
  contracted_price numeric(12,2),
  contract_url text not null default ''
);
create table public.project_coordinators (
  project_id uuid not null references public.projects on delete cascade,
  person_id uuid not null references public.people,
  primary key (project_id, person_id)
);

-- ---------- budgets ----------
-- Every saved quote, original budget, reforecast and correction is a version. Nothing is overwritten.
create table public.budget_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  kind public.version_kind not null,
  note text not null default '',
  rates_as_of date not null,
  is_current boolean not null default true,
  is_baseline boolean not null default false,
  created_by uuid references public.people,
  created_at timestamptz not null default now()
);
create unique index one_current_version on public.budget_versions (project_id) where is_current;
create unique index one_baseline_version on public.budget_versions (project_id) where is_baseline;
-- Money totals frozen when the version was saved. Hidden from coordinators.
create table public.version_money (
  version_id uuid primary key references public.budget_versions on delete cascade,
  price numeric(12,2) not null default 0,
  budget_client numeric(12,2) not null default 0,
  staff_cost numeric(12,2) not null default 0,
  own_cost numeric(12,2) not null default 0,
  margin numeric(12,2) not null default 0
);
create table public.staff_lines (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.budget_versions on delete cascade,
  project_id uuid not null references public.projects on delete cascade,
  person_id uuid references public.people,
  role_id uuid references public.roles,
  hours numeric(9,2) not null default 0 check (hours >= 0),
  note text not null default '',
  manual boolean not null default false,
  sort int not null default 0,
  constraint person_or_role check ((person_id is null) <> (role_id is null))
);
create index on public.staff_lines (version_id);
create index on public.staff_lines (person_id);
-- Hours by half-month. Always stored, also for an even spread, so Capacity reads one table.
create table public.staff_line_periods (
  line_id uuid not null references public.staff_lines on delete cascade,
  period_start date not null check (extract(day from period_start) in (1, 16)),
  hours numeric(9,2) not null default 0 check (hours >= 0),
  primary key (line_id, period_start)
);
create table public.pro_lines (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.budget_versions on delete cascade,
  label text not null default 'Pro forecasters',
  forecasters numeric(7,2) not null default 1 check (forecasters >= 0),
  hours_each numeric(9,2) not null default 0 check (hours_each >= 0),
  rate numeric(10,2) not null default 0 check (rate >= 0),
  note text not null default '',
  sort int not null default 0
);
create index on public.pro_lines (version_id);
create table public.cost_lines (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.budget_versions on delete cascade,
  category public.cost_category not null default 'other',
  label text not null default '',
  amount numeric(12,2) not null default 0 check (amount >= 0),
  treatment public.cost_treatment not null default 'markup',
  note text not null default '',
  sort int not null default 0
);
create index on public.cost_lines (version_id);

-- ---------- invoices, actuals ----------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  label text not null default '',
  service_amount numeric(12,2) not null default 0 check (service_amount >= 0),
  pass_amount numeric(12,2) not null default 0 check (pass_amount >= 0),
  due_date date,
  status public.payment_status not null default 'planned',
  invoiced_on date,
  paid_on date,
  sort int not null default 0
);
create index on public.payments (project_id);
create table public.actual_costs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  cost_date date not null default current_date,
  label text not null,
  amount numeric(12,2) not null check (amount >= 0),
  type public.actual_type not null,
  category public.cost_category,
  created_by uuid references public.people,
  created_at timestamptz not null default now()
);
create index on public.actual_costs (project_id);
-- Hours worked, by half-month. Entered or imported; a time sheet sync can fill it later.
create table public.actual_hours (
  project_id uuid not null references public.projects on delete cascade,
  person_id uuid not null references public.people,
  period_start date not null check (extract(day from period_start) in (1, 16)),
  hours numeric(9,2) not null default 0 check (hours >= 0),
  source text not null default 'manual',
  primary key (project_id, person_id, period_start)
);

-- ---------- settings and change log ----------
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_email text,
  table_name text not null,
  row_id text,
  project_id uuid,
  action text not null,
  old_row jsonb,
  new_row jsonb
);
create index on public.audit_log (project_id, at desc);

-- ---------- who is signed in ----------
-- A signed-in email counts only if it is on the people list with an access level and has not left.
create function private.me() returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.people p
  where lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and p.access_level <> 'none'
    and (p.end_date is null or p.end_date >= current_date)
  limit 1
$$;
create function private.level() returns public.access_level language sql stable security definer set search_path = '' as $$
  select coalesce((select p.access_level from public.people p where p.id = private.me()), 'none'::public.access_level)
$$;
create function private.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() <> 'none'
$$;
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() = 'admin'
$$;
create function private.sees_all() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() in ('admin', 'padmin')
$$;
create function private.sees_money() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() in ('admin', 'padmin', 'owner')
$$;
create function private.can_see_project(pid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.sees_all()
      or exists (select 1 from public.projects p where p.id = pid and p.owner_id = private.me())
      or exists (select 1 from public.project_coordinators c where c.project_id = pid and c.person_id = private.me())
$$;
create function private.can_see_version(vid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.budget_versions v where v.id = vid and private.can_see_project(v.project_id))
$$;
create function private.can_see_client(cid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.sees_all()
      or exists (select 1 from public.clients c where c.id = cid and c.created_by = private.me())
      or exists (select 1 from public.projects p where p.client_id = cid and private.can_see_project(p.id))
$$;

-- ---------- stamps and change log ----------
create function private.stamp_project() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, private.me());
    new.created_at := now();
  end if;
  new.updated_by := coalesce(private.me(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;
create trigger stamp_project before insert or update on public.projects for each row execute function private.stamp_project();

-- Only people at Project owner level or above can be named as owner.
create function private.check_owner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.people p where p.id = new.owner_id and p.access_level in ('admin','padmin','owner')) then
    raise exception 'The owner must have Project owner access or above';
  end if;
  return new;
end $$;
create trigger check_owner before insert or update of owner_id on public.projects for each row execute function private.check_owner();

create function private.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  insert into public.audit_log (actor, actor_email, table_name, row_id, project_id, action, old_row, new_row)
  values (private.me(), auth.jwt() ->> 'email', tg_table_name,
          coalesce(r ->> 'id', r ->> 'project_id', r ->> 'role_id', r ->> 'client_id', r ->> 'key'),
          case when tg_table_name = 'projects' then (r ->> 'id')::uuid else (r ->> 'project_id')::uuid end,
          lower(tg_op), o, n);
  return coalesce(new, old);
end $$;
do $$
declare t text;
begin
  foreach t in array array['projects','project_money','project_coordinators','budget_versions','payments','actual_costs',
                           'people','comp_history','roles','role_rates','clients','client_details','settings'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function private.audit()', t);
  end loop;
end $$;

-- ---------- access rules ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;

-- roles and rates
create policy roles_read on public.roles for select to authenticated using ((select private.is_member()));
create policy roles_admin on public.roles for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy role_rates_read on public.role_rates for select to authenticated using ((select private.sees_all()));
create policy role_rates_admin on public.role_rates for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
-- people
create policy people_read on public.people for select to authenticated using ((select private.is_member()));
create policy people_admin on public.people for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy comp_admin on public.comp_history for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
-- clients
create policy clients_read on public.clients for select to authenticated using ((select private.is_member()));
create policy clients_add on public.clients for insert to authenticated with check ((select private.is_member()) and created_by = (select private.me()));
create policy clients_edit on public.clients for update to authenticated using (private.can_see_client(id)) with check (private.can_see_client(id));
create policy clients_delete on public.clients for delete to authenticated using ((select private.is_admin()));
create policy client_details_all on public.client_details for all to authenticated using (private.can_see_client(client_id)) with check (private.can_see_client(client_id));
-- projects: everyone on the list sees the basics; changes go through the save functions
create policy projects_read on public.projects for select to authenticated using ((select private.is_member()));
create policy projects_admin on public.projects for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy coordinators_read on public.project_coordinators for select to authenticated using ((select private.is_member()));
create policy coordinators_admin on public.project_coordinators for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy money_read on public.project_money for select to authenticated using ((select private.sees_money()) and private.can_see_project(project_id));
create policy money_edit on public.project_money for update to authenticated using ((select private.sees_money()) and private.can_see_project(project_id)) with check ((select private.sees_money()) and private.can_see_project(project_id));
-- budgets
create policy versions_read on public.budget_versions for select to authenticated using (private.can_see_project(project_id));
create policy version_money_read on public.version_money for select to authenticated using ((select private.sees_money()) and private.can_see_version(version_id));
create policy staff_lines_read on public.staff_lines for select to authenticated using ((select private.is_member()));
create policy staff_periods_read on public.staff_line_periods for select to authenticated using ((select private.is_member()));
create policy pro_lines_read on public.pro_lines for select to authenticated using (private.can_see_version(version_id));
create policy cost_lines_read on public.cost_lines for select to authenticated using (private.can_see_version(version_id));
-- invoices and actuals
create policy payments_all on public.payments for all to authenticated using ((select private.sees_money()) and private.can_see_project(project_id)) with check ((select private.sees_money()) and private.can_see_project(project_id));
create policy actual_costs_read on public.actual_costs for select to authenticated using (private.can_see_project(project_id));
create policy actual_costs_add on public.actual_costs for insert to authenticated with check (private.can_see_project(project_id) and created_by = (select private.me()));
create policy actual_costs_edit on public.actual_costs for update to authenticated using ((select private.sees_all()) or created_by = (select private.me())) with check (private.can_see_project(project_id));
create policy actual_costs_delete on public.actual_costs for delete to authenticated using ((select private.sees_all()) or created_by = (select private.me()));
create policy actual_hours_read on public.actual_hours for select to authenticated using ((select private.is_member()));
create policy actual_hours_admin on public.actual_hours for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
-- settings and change log
create policy settings_read on public.settings for select to authenticated using ((select private.is_member()));
create policy settings_admin on public.settings for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy audit_read on public.audit_log for select to authenticated using ((select private.is_admin()));

-- ---------- starting values ----------
insert into public.settings (key, value) values
  ('default_indirect_pct', '0.10'),
  ('health_watch_pct', '0.03'),
  ('health_risk_pct', '0.08');
