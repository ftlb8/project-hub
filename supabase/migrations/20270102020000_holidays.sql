-- Company holidays: days off for everyone. They are not working days, so they lower the hours expected in their half-month.
-- One row per date, not "every year": a holiday that falls on a weekend is often taken on another day, and some move.

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  day date not null unique check (extract(isodow from day) < 6), -- a weekend day is off already
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);
alter table public.holidays enable row level security;
revoke all on public.holidays from anon, public;
grant select, insert, update, delete on public.holidays to authenticated;
-- everyone who logs time reads them (My time shows them); only admins change them
create policy holidays_read on public.holidays for select to authenticated using ((select private.can_log()));
create policy holidays_admin on public.holidays for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create trigger audit after insert or update or delete on public.holidays for each row execute function private.audit();

insert into public.holidays (day, name) values ('2026-12-24', 'Christmas Eve'), ('2026-12-25', 'Christmas Day'), ('2026-12-31', 'New Year''s Eve'), ('2027-01-01', 'New Year''s Day');

-- Working hours in a half-month for a person: weekdays that are not holidays x their daily hours.
create or replace function private.period_hours(pid uuid, p date) returns numeric language sql stable security definer set search_path = '' as $$
  select round((select count(*) from generate_series(p::timestamp, private.period_end(p)::timestamp, interval '1 day') d
                 where extract(isodow from d) < 6 and not exists (select 1 from public.holidays h where h.day = d::date))
         * coalesce((select pe.weekly_hours from public.people pe where pe.id = pid), 40) / 5.0, 2)
$$;

-- Dec 16-31, 2026 was already open when this was added. People who logged it in percentages keep their percentages;
-- the hours these make are worked out again on the shorter half-month. Logs typed in hours, and older periods, stay as they are.
update public.time_entries e set hours = round(e.value / 100 * private.period_hours(e.person_id, e.period_start), 2)
  from public.time_logs l
  where l.person_id = e.person_id and l.period_start = e.period_start and l.period_start = '2026-12-16' and l.unit = 'percent';
update public.time_logs l set expected_hours = private.period_hours(l.person_id, l.period_start) where l.period_start = '2026-12-16';
