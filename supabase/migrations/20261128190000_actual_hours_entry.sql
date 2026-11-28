-- Actual hours can be entered by admins and project admins. Changes are recorded in the change log.
drop policy actual_hours_admin on public.actual_hours;
create policy actual_hours_write on public.actual_hours for all to authenticated
  using ((select private.sees_all())) with check ((select private.sees_all()));
alter table public.actual_hours add column updated_by uuid references public.people, add column updated_at timestamptz not null default now();
create function private.stamp_hours() returns trigger language plpgsql security definer set search_path = '' as $$
begin new.updated_by := coalesce(private.me(), new.updated_by); new.updated_at := now(); return new; end $$;
create trigger stamp_hours before insert or update on public.actual_hours for each row execute function private.stamp_hours();
create trigger audit after insert or update or delete on public.actual_hours for each row execute function private.audit();
