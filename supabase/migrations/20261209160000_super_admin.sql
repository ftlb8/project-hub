-- One person is the super admin. Nobody else, not even another admin, can take away their access:
-- their access level, email, end date and the super admin mark itself can only be changed by them, and their row cannot be deleted.
-- Who it is gets set directly in the database, not here, so no name or address sits in this file.
alter table public.people add column is_super boolean not null default false;
alter table public.people add constraint super_is_admin check (not is_super or access_level = 'admin');
create unique index people_one_super on public.people ((true)) where is_super;

create function private.guard_super() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  signed boolean := coalesce(auth.jwt() ->> 'role', '') <> '';   -- a person or a service using the app; database migrations are not
  me uuid := private.me();
  i_am_super boolean := exists (select 1 from public.people p where p.id = me and p.is_super);
begin
  if not signed then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if old.is_super then raise exception 'The super admin cannot be removed'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.is_super then raise exception 'Only the super admin can change who the super admin is'; end if;
    return new;
  end if;
  if new.is_super is distinct from old.is_super and not i_am_super then raise exception 'Only the super admin can change who the super admin is'; end if;
  if old.is_super and me is distinct from old.id
     and (new.access_level is distinct from old.access_level or lower(new.email) is distinct from lower(old.email) or new.end_date is distinct from old.end_date) then
    raise exception 'This person is the super admin. Only they can change their own access, email or end date';
  end if;
  return new;
end $$;
revoke execute on function private.guard_super() from public, anon, authenticated;
create trigger guard_super before insert or update or delete on public.people for each row execute function private.guard_super();

-- Only admins learn who the super admin is.
create or replace function public.people_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
      (to_jsonb(p) - 'access_level' - 'is_super')
      || jsonb_build_object('has_access', p.access_level <> 'none', 'can_own', p.access_level in ('admin', 'padmin', 'owner'),
                            'can_coordinate', p.access_level in ('admin', 'padmin', 'owner', 'coord'))
      || case when private.is_admin() or p.id = private.me() then jsonb_build_object('access_level', p.access_level) else '{}'::jsonb end
      || case when private.is_admin() then jsonb_build_object('is_super', p.is_super) else '{}'::jsonb end
      order by p.name), '[]'::jsonb)
  from public.people p
  where (private.is_member() and (not p.is_test or private.is_admin() or p.id = private.me()))
     or (private.can_log() and p.id = private.me())
$$;
