-- Slack reminders can start later than time tracking itself. Half-months before 'time_reminders_from' still
-- count as due and late in the app, but nobody is messaged about them.
insert into public.settings (key, value) values ('time_reminders_from', '"2026-12-01"') on conflict (key) do update set value = excluded.value;

create or replace function private.reminders_due(p_today date default current_date)
returns table (person_id uuid, name text, email text, kind text, period_start date, period_end date, due_by date)
language sql stable security definer set search_path = '' as $$
  with cfg as (select
      coalesce((select (s.value #>> '{}')::boolean from public.settings s where s.key = 'time_reminders_on'), false) as on_,
      lower(coalesce((select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_test_email'), '')) as test,
      private.setting('time_due_days', 7)::int as due_days, greatest(1, private.setting('time_remind_every_days', 3)::int) as every,
      greatest(
        (select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_tracking_start'),
        coalesce((select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_reminders_from'), '2000-01-01'::date)) as ts),
  per as (select x as period_start, private.period_end(x) as period_end from cfg, lateral private.periods(cfg.ts, p_today) x where private.period_end(x) < p_today),
  missing as (select pe.id, pe.name, pe.email, per.period_start, per.period_end, per.period_end + cfg.due_days as due_by, cfg.every,
      per.period_start = (select max(p2.period_start) from per p2) as latest
    from cfg, public.people pe cross join per
    where extract(isodow from p_today) < 6
      and (cfg.test <> '' or cfg.on_) and (cfg.test = '' or lower(pe.email) = cfg.test)
      and pe.access_level <> 'none' and pe.email is not null
      and (pe.start_date is null or pe.start_date <= per.period_end) and (pe.end_date is null or pe.end_date >= per.period_start)
      and not exists (select 1 from public.time_logs t where t.person_id = pe.id and t.period_start = per.period_start))
  select m.id, m.name, m.email, 'open', m.period_start, m.period_end, m.due_by from missing m
    where m.latest and p_today <= m.due_by
      and not exists (select 1 from public.time_reminders r where r.person_id = m.id and r.period_start = m.period_start and r.kind = 'open')
  union all
  select m.id, m.name, m.email, 'late', m.period_start, m.period_end, m.due_by from missing m
    where p_today > m.due_by
      and not exists (select 1 from public.time_reminders r where r.person_id = m.id and r.period_start = m.period_start and r.kind = 'late' and r.sent_at::date > p_today - m.every)
$$;
