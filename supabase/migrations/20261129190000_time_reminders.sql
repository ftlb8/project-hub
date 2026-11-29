-- Slack reminders for time logs. The database decides who is due a reminder; a small edge function sends them.
--   open: the latest half-month has closed and the person has not logged it yet (sent once).
--   late: a half-month is still not logged after the due date (repeated every few days until it is).
-- Nothing is sent until an admin switches reminders on, or sets a test email to try it on one person.
insert into public.settings (key, value) values ('time_reminders_on', 'false'), ('time_reminders_test_email', '""'), ('time_remind_every_days', '3') on conflict (key) do nothing;

create table public.time_reminders (
  person_id uuid not null references public.people,
  period_start date not null,
  kind text not null check (kind in ('open', 'late')),
  sent_at timestamptz not null default now()
);
create index on public.time_reminders (person_id, period_start, kind, sent_at);
create table public.time_reminder_runs (
  ran_at timestamptz primary key default now(),
  sent int not null default 0,
  problems jsonb not null default '[]'::jsonb
);
alter table public.time_reminders enable row level security;
alter table public.time_reminder_runs enable row level security;
revoke all on public.time_reminders, public.time_reminder_runs from anon, authenticated;
grant select on public.time_reminders, public.time_reminder_runs to authenticated;
create policy time_reminders_read on public.time_reminders for select to authenticated using ((select private.sees_all()));
create policy time_reminder_runs_read on public.time_reminder_runs for select to authenticated using ((select private.is_admin()));

-- One row per person and half-month that is due a reminder today.
create function private.reminders_due(p_today date default current_date)
returns table (person_id uuid, name text, email text, kind text, period_start date, period_end date, due_by date)
language sql stable security definer set search_path = '' as $$
  with cfg as (select
      coalesce((select (s.value #>> '{}')::boolean from public.settings s where s.key = 'time_reminders_on'), false) as on_,
      lower(coalesce((select s.value #>> '{}' from public.settings s where s.key = 'time_reminders_test_email'), '')) as test,
      private.setting('time_due_days', 7)::int as due_days, greatest(1, private.setting('time_remind_every_days', 3)::int) as every,
      (select private.period_of((s.value #>> '{}')::date) from public.settings s where s.key = 'time_tracking_start') as ts),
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
revoke execute on function private.reminders_due(date) from anon, public;

-- For the sender only (service role): what to send, grouped by person, and a way to record what was sent.
create function public.reminders_due() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(p.j), '[]'::jsonb) from (
    select jsonb_build_object('person_id', d.person_id, 'name', d.name, 'email', d.email,
      'items', jsonb_agg(jsonb_build_object('kind', d.kind, 'period_start', d.period_start,
        'label', to_char(d.period_start, 'Mon FMDD') || '–' || to_char(d.period_end, 'FMDD, YYYY'), 'due_by', to_char(d.due_by, 'Mon FMDD')) order by d.period_start)) as j
    from private.reminders_due() d group by d.person_id, d.name, d.email) p
$$;
create function public.reminders_done(p_sent jsonb, p_problems jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.time_reminders (person_id, period_start, kind)
    select (x ->> 'person_id')::uuid, (x ->> 'period_start')::date, x ->> 'kind' from jsonb_array_elements(coalesce(p_sent, '[]'::jsonb)) x;
  insert into public.time_reminder_runs (sent, problems) values (jsonb_array_length(coalesce(p_sent, '[]'::jsonb)), coalesce(p_problems, '[]'::jsonb));
$$;
-- The scheduled call proves itself with a random secret kept in the database vault. Nobody needs to know its value.
create function public.cron_ok(p_secret text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_secret, '') <> '' and exists (select 1 from vault.decrypted_secrets v where v.name = 'hub_cron_secret' and v.decrypted_secret = p_secret)
$$;
revoke execute on function public.reminders_due(), public.reminders_done(jsonb, jsonb), public.cron_ok(text) from anon, authenticated, public;
grant execute on function public.reminders_due(), public.reminders_done(jsonb, jsonb), public.cron_ok(text) to service_role;

-- Daily schedule: weekdays at 15:00 UTC the database calls the sender.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'hub_cron_secret', 'Proves the scheduled call to the time-reminders function')
  where not exists (select 1 from vault.secrets where name = 'hub_cron_secret');
create function private.run_reminders() returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://tmwhyndeiodqbyvvbvie.supabase.co/functions/v1/time-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v.decrypted_secret from vault.decrypted_secrets v where v.name = 'hub_cron_secret')),
    body := '{}'::jsonb)
$$;
revoke execute on function private.run_reminders() from anon, authenticated, public;
select cron.schedule('hub-time-reminders', '0 15 * * 1-5', 'select private.run_reminders()');
