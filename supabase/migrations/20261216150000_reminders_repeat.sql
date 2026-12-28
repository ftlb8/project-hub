-- Time-log reminders become one Slack message a week, on Monday (Felipe, 12-28). The message lists, for that person:
--   late: a half-month that is past its due date and not logged;
--   open: a half-month that opened for logging since last Monday (it closed on the 1st or the 16th) and is not logged yet;
--   soon: a half-month that opens for logging this week (the 1st or the 16th falls between today and Sunday).
-- Nobody gets more than one message a week. A person who is up to date only hears about the half-month opening that week.
alter table public.time_reminders drop constraint if exists time_reminders_kind_check;
alter table public.time_reminders add constraint time_reminders_kind_check check (kind in ('open', 'late', 'soon'));

drop function if exists public.reminders_due();
drop function if exists private.reminders_due(date);
create function private.reminders_due(p_today date default current_date)
returns table (person_id uuid, name text, email text, kind text, period_start date, period_end date, due_by date)
language sql stable security definer set search_path = '' as $$
  with cfg as (select
      coalesce((select (s.value #>> '{}')::boolean from public.settings s where s.key = 'time_reminders_on'), false) as on_,
      lower(coalesce((select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_test_email'), '')) as test,
      private.setting('time_due_days', 7)::int as due_days,
      greatest(
        (select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_tracking_start'),
        coalesce((select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_reminders_from'), '2000-01-01'::date)) as ts),
  -- every half-month that opens for logging by Sunday of this week (it opens the day after it closes)
  per as (select x as period_start, private.period_end(x) as period_end from cfg, lateral private.periods(cfg.ts, p_today + 6) x where private.period_end(x) < p_today + 6),
  owed as (select pe.id, pe.name, pe.email, per.period_start, per.period_end, per.period_end + cfg.due_days as due_by
    from cfg, public.people pe cross join per
    where extract(isodow from p_today) = 1
      and (cfg.test <> '' or cfg.on_) and (cfg.test = '' or lower(pe.email) = cfg.test)
      and pe.access_level <> 'none' and pe.email is not null and not pe.is_test
      and (pe.start_date is null or pe.start_date <= per.period_end) and (pe.end_date is null or pe.end_date >= per.period_start)
      and not exists (select 1 from public.time_logs t where t.person_id = pe.id and t.period_start = per.period_start)
      and not exists (select 1 from public.time_reminders r where r.person_id = pe.id and r.sent_at::date = p_today))
  select o.id, o.name, o.email,
      case when o.period_end >= p_today then 'soon' when p_today > o.due_by then 'late' else 'open' end,
      o.period_start, o.period_end, o.due_by
    from owed o
$$;
revoke execute on function private.reminders_due(date) from anon, public;

create function public.reminders_due() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(p.j), '[]'::jsonb) from (
    select jsonb_build_object('person_id', d.person_id, 'name', d.name, 'email', d.email,
      'items', jsonb_agg(jsonb_build_object('kind', d.kind, 'period_start', d.period_start,
        'label', to_char(d.period_start, 'Mon FMDD') || '–' || to_char(d.period_end, 'FMDD'),
        'opens', case when d.period_end + 1 = current_date then 'today' else to_char(d.period_end + 1, 'FMDay, Mon FMDD') end,
        'due_by', to_char(d.due_by, 'FMDay, Mon FMDD')) order by d.period_start)) as j
    from private.reminders_due() d group by d.person_id, d.name, d.email) p
$$;
revoke execute on function public.reminders_due() from anon, authenticated, public;
grant execute on function public.reminders_due() to service_role;

-- The weekly gap is now fixed, so the old repeat setting is no longer used.
delete from public.settings where key = 'time_remind_every_days';
-- Run on Mondays only (the function also checks the day).
select cron.unschedule('hub-time-reminders');
select cron.schedule('hub-time-reminders', '0 15 * * 1', 'select private.run_reminders()');
