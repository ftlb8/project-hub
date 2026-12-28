-- Time-log reminders, as Felipe set them on 12-28:
--   * When a half-month opens for logging (the day after it closes: the 1st or the 16th, or the next weekday),
--     one post goes to a team channel saying it is open and when it is due.
--   * Individual Slack messages go only to people with a late half-month (past its due date, not logged),
--     once a week, on Tuesday. One message lists all their late half-months.
-- Both follow the same switch and trial email in Settings. While a trial email is filled in, the channel post
-- goes to that person as a direct message instead of the channel, so it can be checked first.
-- The channel starts as a test channel; Felipe switches it to the team channel in Settings when going live.
insert into public.settings (key, value) values ('time_reminders_channel', '"C0BUNC45YT1"') on conflict (key) do nothing;
delete from public.settings where key = 'time_remind_every_days';

create table public.time_announcements (
  period_start date not null,
  trial boolean not null default false,   -- true: sent to the trial person only, not to the channel
  sent_at timestamptz not null default now(),
  primary key (period_start, trial)
);
alter table public.time_announcements enable row level security;
revoke all on public.time_announcements from anon, authenticated;
grant select on public.time_announcements to authenticated;
create policy time_announcements_read on public.time_announcements for select to authenticated using ((select private.is_admin()));

drop function if exists public.reminders_due();
drop function if exists private.reminders_due(date);

-- Late half-months per person, on Tuesdays only.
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
  per as (select x as period_start, private.period_end(x) as period_end from cfg, lateral private.periods(cfg.ts, p_today) x
    where private.period_end(x) + cfg.due_days < p_today)
  select pe.id, pe.name, pe.email, 'late', per.period_start, per.period_end, per.period_end + cfg.due_days
    from cfg, public.people pe cross join per
    where extract(isodow from p_today) = 2
      and (cfg.test <> '' or cfg.on_) and (cfg.test = '' or lower(pe.email) = cfg.test)
      and pe.access_level <> 'none' and pe.email is not null and not pe.is_test
      and (pe.start_date is null or pe.start_date <= per.period_end) and (pe.end_date is null or pe.end_date >= per.period_start)
      and not exists (select 1 from public.time_logs t where t.person_id = pe.id and t.period_start = per.period_start)
      and not exists (select 1 from public.time_reminders r where r.person_id = pe.id and r.sent_at::date = p_today)
$$;
revoke execute on function private.reminders_due(date) from anon, public;

-- The half-month to announce today, if any: the latest one that has closed, not announced yet, on a weekday,
-- at most 3 days after it opened (so switching on mid-period does not announce an old half-month).
create function private.announcement_due(p_today date default current_date)
returns table (period_start date, period_end date, due_by date)
language sql stable security definer set search_path = '' as $$
  with cfg as (select
      coalesce((select (s.value #>> '{}')::boolean from public.settings s where s.key = 'time_reminders_on'), false) as on_,
      lower(coalesce((select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_test_email'), '')) as test,
      private.setting('time_due_days', 7)::int as due_days),
  q as (select private.period_of(private.period_of(p_today) - 1) as s)
  select q.s, private.period_end(q.s), private.period_end(q.s) + cfg.due_days from cfg, q
    where extract(isodow from p_today) < 6 and (cfg.test <> '' or cfg.on_)
      and p_today - private.period_end(q.s) <= 4
      and not exists (select 1 from public.time_announcements a where a.period_start = q.s and a.trial = (cfg.test <> ''))
$$;
revoke execute on function private.announcement_due(date) from anon, public;

-- For the sender only (service role): what to send today.
create function public.reminders_plan() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'channel', (select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_channel'),
    'test_email', nullif(lower(coalesce((select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_test_email'), '')), ''),
    'announce', (select jsonb_build_object('period_start', a.period_start,
        'label', to_char(a.period_start, 'Mon FMDD') || '–' || to_char(a.period_end, 'FMDD'),
        'due_by', to_char(a.due_by, 'FMDay, Mon FMDD')) from private.announcement_due() a limit 1),
    'people', (select coalesce(jsonb_agg(p.j), '[]'::jsonb) from (
      select jsonb_build_object('person_id', d.person_id, 'name', d.name, 'email', d.email,
        'items', jsonb_agg(jsonb_build_object('kind', d.kind, 'period_start', d.period_start,
          'label', to_char(d.period_start, 'Mon FMDD') || '–' || to_char(d.period_end, 'FMDD'),
          'due_by', to_char(d.due_by, 'FMDay, Mon FMDD')) order by d.period_start)) as j
      from private.reminders_due() d group by d.person_id, d.name, d.email) p))
$$;
create function public.announcement_done(p_period date, p_trial boolean) returns void language sql security definer set search_path = '' as $$
  insert into public.time_announcements (period_start, trial) values (p_period, p_trial) on conflict do nothing
$$;
revoke execute on function public.reminders_plan(), public.announcement_done(date, boolean) from anon, authenticated, public;
grant execute on function public.reminders_plan(), public.announcement_done(date, boolean) to service_role;
-- The schedule stays as it is: weekdays at 15:00 UTC (announcements can fall on any weekday; late messages only go on Tuesday).
