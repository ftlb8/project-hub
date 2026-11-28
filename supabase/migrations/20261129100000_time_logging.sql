-- Time logging: each person logs their time per half-month, in percentages or in hours,
-- against projects and against categories that are not projects (general work, time off).

create type public.time_unit as enum ('percent', 'hours');
create type public.time_category_type as enum ('general', 'time_off');

-- Things people log time to that are not projects.
create table public.time_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  type public.time_category_type not null default 'general',
  description text not null default '',
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
-- One row per person and half-month: the unit they used and when they logged.
create table public.time_logs (
  person_id uuid not null references public.people,
  period_start date not null check (extract(day from period_start) in (1, 16)),
  unit public.time_unit not null,
  expected_hours numeric(7,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.people,
  primary key (person_id, period_start)
);
-- The lines of a log. "value" is what the person typed; "hours" is what it means in hours.
-- Deleting a project or category is refused while time is logged to it (no cascade).
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null,
  period_start date not null,
  project_id uuid references public.projects,
  category_id uuid references public.time_categories,
  value numeric(9,2) not null check (value > 0),
  hours numeric(9,2) not null check (hours >= 0),
  original_value numeric(9,2),
  corrected_by uuid references public.people,
  corrected_at timestamptz,
  foreign key (person_id, period_start) references public.time_logs on delete cascade,
  constraint one_target check ((project_id is null) <> (category_id is null))
);
create unique index time_entries_one_per_target on public.time_entries (person_id, period_start, coalesce(project_id, category_id));
create index on public.time_entries (project_id, period_start);

-- Working hours in a half-month for a person: weekdays in the period x their daily hours.
create function private.period_end(p date) returns date language sql immutable set search_path = '' as $$
  select case when extract(day from p) = 1 then p + 14 else (make_date(extract(year from p)::int, extract(month from p)::int, 1) + interval '1 month' - interval '1 day')::date end
$$;
create function private.period_hours(pid uuid, p date) returns numeric language sql stable security definer set search_path = '' as $$
  select round((select count(*) from generate_series(p::timestamp, private.period_end(p)::timestamp, interval '1 day') d where extract(isodow from d) < 6)
         * coalesce((select pe.weekly_hours from public.people pe where pe.id = pid), 40) / 5.0, 2)
$$;

-- Saves a person's whole log for one half-month. Replaces what was there, in one step.
create function public.save_time(p_period date, p_unit public.time_unit, p_entries jsonb, p_person uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); who uuid := coalesce(p_person, me); expected numeric; tot numeric; e jsonb; v numeric; pj uuid; ct uuid;
begin
  if me is null then raise exception 'You are not signed in, or you have no access'; end if;
  if who <> me and not private.is_admin() then raise exception 'Only an admin can change someone else''s time'; end if;
  if p_period is null or extract(day from p_period) not in (1, 16) then raise exception 'A period starts on the 1st or the 16th'; end if;
  if p_period > private.period_of(current_date) then raise exception 'That period has not started yet'; end if;
  select coalesce(sum((x ->> 'value')::numeric), 0) into tot from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) x where coalesce(nullif(x ->> 'value', '')::numeric, 0) > 0;
  if tot <= 0 then raise exception 'Enter your time before saving'; end if;
  if p_unit = 'percent' and abs(tot - 100) > 0.01 then raise exception 'Percentages must add up to 100. They add up to %', tot; end if;
  if p_unit = 'hours' and tot > 300 then raise exception '% hours is more than a half-month can hold', tot; end if;
  expected := private.period_hours(who, p_period);
  insert into public.time_logs (person_id, period_start, unit, expected_hours, updated_by) values (who, p_period, p_unit, expected, me)
    on conflict (person_id, period_start) do update set unit = excluded.unit, expected_hours = excluded.expected_hours, updated_at = now(), updated_by = me;
  delete from public.time_entries where person_id = who and period_start = p_period;
  for e in select * from jsonb_array_elements(p_entries) loop
    v := coalesce(nullif(e ->> 'value', '')::numeric, 0);
    if v <= 0 then continue; end if;
    pj := nullif(e ->> 'project_id', '')::uuid; ct := nullif(e ->> 'category_id', '')::uuid;
    if (pj is null) = (ct is null) then raise exception 'Each line needs a project or a category'; end if;
    insert into public.time_entries (person_id, period_start, project_id, category_id, value, hours)
    values (who, p_period, pj, ct, v, case when p_unit = 'percent' then round(v / 100 * expected, 2) else v end);
  end loop;
end $$;
revoke execute on function public.save_time(date, public.time_unit, jsonb, uuid) from anon, public;
grant execute on function public.save_time(date, public.time_unit, jsonb, uuid) to authenticated;

-- Access: everyone sees the categories; a person sees their own time, admins and project admins see everyone's.
alter table public.time_categories enable row level security;
alter table public.time_logs enable row level security;
alter table public.time_entries enable row level security;
revoke all on public.time_categories, public.time_logs, public.time_entries from anon;
grant select, insert, update, delete on public.time_categories, public.time_logs, public.time_entries to authenticated;
create policy time_categories_read on public.time_categories for select to authenticated using ((select private.is_member()));
create policy time_categories_write on public.time_categories for all to authenticated using ((select private.sees_all())) with check ((select private.sees_all()));
create policy time_logs_read on public.time_logs for select to authenticated using (person_id = (select private.me()) or (select private.sees_all()));
create policy time_entries_read on public.time_entries for select to authenticated using (person_id = (select private.me()) or (select private.sees_all()));
create trigger audit after insert or update or delete on public.time_logs for each row execute function private.audit();
create trigger audit after insert or update or delete on public.time_categories for each row execute function private.audit();

insert into public.time_categories (name, type, description, sort) values
  ('General Program Activities', 'general', 'Program work that does not belong to one project', 10),
  ('Operations', 'general', 'Finance, HR, legal and running the organization', 20),
  ('Business Development', 'general', 'Prospecting and proposals before a quote exists', 30),
  ('Platform Administration', 'general', 'Keeping the platform running: moderation, support, upkeep', 40),
  ('Time Off', 'time_off', 'Paid time not worked: vacation, holidays, sick leave', 90);
insert into public.settings (key, value) values ('time_tracking_start', '"2026-12-01"'), ('time_due_days', '7') on conflict (key) do nothing;
