-- A short, permanent ID for every project (P-001, P-002, ...), so people can refer to one in a message or a link.
-- A quote keeps its ID when it becomes a project: they are the same record.
create sequence public.project_code_seq;
alter table public.projects add column code text unique;
with ordered as (select id, row_number() over (order by created_at, id) as n from public.projects)
update public.projects p set code = 'P-' || lpad(o.n::text, 3, '0') from ordered o where o.id = p.id;
select setval('public.project_code_seq', greatest((select count(*) from public.projects), 1));
create function private.project_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.code := 'P-' || lpad(nextval('public.project_code_seq')::text, 3, '0');
  else new.code := old.code; end if; -- the ID is given once and never changes
  return new;
end $$;
create trigger project_code before insert or update on public.projects for each row execute function private.project_code();
alter table public.projects alter column code set not null;
revoke all on sequence public.project_code_seq from anon, authenticated, public;
