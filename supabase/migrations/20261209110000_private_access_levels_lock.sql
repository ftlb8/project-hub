-- Step 2 of 2: non-admins can no longer read access_level from the people table. Run after the app that uses people_list() is live.
revoke select on public.people from authenticated;
grant select (id, name, email, kind, weekly_hours, project_share, start_date, end_date, created_at, team_id, is_test) on public.people to authenticated;

