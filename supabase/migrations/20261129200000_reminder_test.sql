-- A test message: an admin can ask the sender to message them (and only them) in Slack, to check the connection.
create function private.run_test_reminder(p_email text) returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://tmwhyndeiodqbyvvbvie.supabase.co/functions/v1/time-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v.decrypted_secret from vault.decrypted_secrets v where v.name = 'hub_cron_secret')),
    body := jsonb_build_object('test_email', p_email))
$$;
revoke execute on function private.run_test_reminder(text) from anon, authenticated, public;
create function public.send_test_reminder() returns void language plpgsql security definer set search_path = '' as $$
declare em text := (select p.email from public.people p where p.id = private.me());
begin
  if not private.is_admin() then raise exception 'Only an admin can send a test message'; end if;
  if em is null then raise exception 'Your Team entry has no email'; end if;
  perform private.run_test_reminder(em);
end $$;
revoke execute on function public.send_test_reminder() from anon, public;
grant execute on function public.send_test_reminder() to authenticated;
create function public.reminder_test_done(p_ok boolean, p_note text) returns void language sql security definer set search_path = '' as $$
  insert into public.time_reminder_runs (sent, problems) values (case when p_ok then 1 else 0 end,
    case when p_ok then '[]'::jsonb else jsonb_build_array(jsonb_build_object('name', 'Test message', 'problem', p_note)) end)
$$;
revoke execute on function public.reminder_test_done(boolean, text) from anon, authenticated, public;
grant execute on function public.reminder_test_done(boolean, text) to service_role;
