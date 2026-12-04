-- A test user: a sign-in an admin controls to see what each access level sees. It is a real person row, flagged
-- is_test, so sign-in and every access rule work exactly as for anyone else. What is special about it:
--   * nobody but admins (and the test user itself) can read its row, so it appears in no list;
--   * it never gets Slack reminders;
--   * it can be put "on" chosen projects without touching their real owner or coordinators;
--   * it can never be an admin.
alter table public.people add column is_test boolean not null default false;
alter table public.people add constraint test_user_not_admin check (not (is_test and access_level = 'admin'));

drop policy people_read on public.people;
create policy people_read on public.people for select to authenticated using (
  (select private.is_member()) and (not is_test or (select private.is_admin()) or id = (select private.me())));

create table public.test_projects (
  person_id uuid not null references public.people on delete cascade,
  project_id uuid not null references public.projects on delete cascade,
  primary key (person_id, project_id)
);
alter table public.test_projects enable row level security;
revoke all on public.test_projects from anon, public;
grant select, insert, update, delete on public.test_projects to authenticated;
create policy test_projects_admin on public.test_projects for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy test_projects_own on public.test_projects for select to authenticated using (person_id = (select private.me()));
create function private.test_projects_only() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.people p where p.id = new.person_id and p.is_test) then raise exception 'Only the test user can be put on projects this way'; end if;
  return new;
end $$;
create trigger test_projects_only before insert or update on public.test_projects for each row execute function private.test_projects_only();

-- Being on a project this way counts like owning or coordinating it. What is then visible still depends on the access level.
create or replace function private.can_see_project(pid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.sees_all()
      or exists (select 1 from public.projects p where p.id = pid and p.owner_id = private.me())
      or exists (select 1 from public.project_coordinators c where c.project_id = pid and c.person_id = private.me())
      or exists (select 1 from public.test_projects t where t.project_id = pid and t.person_id = private.me())
$$;

-- No Slack reminders for a test user.
do $$
declare d text; old text := $o$and pe.access_level <> 'none' and pe.email is not null$o$;
begin
  select pg_get_functiondef('private.reminders_due(date)'::regprocedure) into d;
  if position(old in d) = 0 then raise exception 'private.reminders_due no longer has the expected line'; end if;
  execute replace(d, old, old || ' and not pe.is_test');
end $$;
