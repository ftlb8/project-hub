-- Time-log reminders, as Felipe set them on 12-18:
--   * the first message goes the day after a half-month closes (the 1st or the 16th; the next weekday if that is a weekend);
--   * after that, at most one message a week per person while they still have any half-month not logged.
-- Each message lists every half-month the person still owes: 'open' while before its due date, 'late' after it.
-- The weekly gap is the setting 'time_remind_every_days', now 7. public.reminders_due() also says whether a
-- half-month was already mentioned before ('again'), so the wording can say "a reminder".
update public.settings set value = '7'::jsonb where key = 'time_remind_every_days';

create or replace function private.reminders_due(p_today date default current_date)
returns table (person_id uuid, name text, email text, kind text, period_start date, period_end date, due_by date)
language sql stable security definer set search_path = '' as $$
  with cfg as (select
      coalesce((select (s.value #>> '{}')::boolean from public.settings s where s.key = 'time_reminders_on'), false) as on_,
      lower(coalesce((select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_test_email'), '')) as test,
      private.setting('time_due_days', 7)::int as due_days, greatest(1, private.setting('time_remind_every_days', 7)::int) as every,
      greatest(
        (select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_tracking_start'),
        coalesce((select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_reminders_from'), '2000-01-01'::date)) as ts),
  per as (select x as period_start, private.period_end(x) as period_end from cfg, lateral private.periods(cfg.ts, p_today) x where private.period_end(x) < p_today),
  missing as (select pe.id, pe.name, pe.email, per.period_start, per.period_end, per.period_end + cfg.due_days as due_by, cfg.every,
      per.period_start = (select max(p2.period_start) from per p2) as latest
    from cfg, public.people pe cross join per
    where extract(isodow from p_today) < 6
      and (cfg.test <> '' or cfg.on_) and (cfg.test = '' or lower(pe.email) = cfg.test)
      and pe.access_level <> 'none' and pe.email is not null and not pe.is_test
      and (pe.start_date is null or pe.start_date <= per.period_end) and (pe.end_date is null or pe.end_date >= per.period_start)
      and not exists (select 1 from public.time_logs t where t.person_id = pe.id and t.period_start = per.period_start)),
  due_people as (select distinct m.id from missing m
    where (m.latest and not exists (select 1 from public.time_reminders r where r.person_id = m.id and r.period_start = m.period_start))
       or not exists (select 1 from public.time_reminders r where r.person_id = m.id and r.sent_at::date > p_today - m.every))
  select m.id, m.name, m.email, case when p_today <= m.due_by then 'open' else 'late' end, m.period_start, m.period_end, m.due_by
    from missing m join due_people d on d.id = m.id
$$;
revoke execute on function private.reminders_due(date) from anon, public;

create or replace function public.reminders_due() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(p.j), '[]'::jsonb) from (
    select jsonb_build_object('person_id', d.person_id, 'name', d.name, 'email', d.email,
      'items', jsonb_agg(jsonb_build_object('kind', d.kind, 'period_start', d.period_start,
        'label', to_char(d.period_start, 'Mon FMDD') || '–' || to_char(d.period_end, 'FMDD, YYYY'), 'due_by', to_char(d.due_by, 'Mon FMDD'),
        'again', exists (select 1 from public.time_reminders r where r.person_id = d.person_id and r.period_start = d.period_start)) order by d.period_start)) as j
    from private.reminders_due() d group by d.person_id, d.name, d.email) p
$$;
revoke execute on function public.reminders_due() from anon, authenticated, public;
grant execute on function public.reminders_due() to service_role;
