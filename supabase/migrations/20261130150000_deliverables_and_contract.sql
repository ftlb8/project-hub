-- Deliverables: what a project has to hand over, by when, and who is responsible. Added once the contract is signed.
-- An instalment can be tied to a deliverable, so finance sees it is ready to invoice the moment the work is marked delivered.
create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  name text not null check (btrim(name) <> ''),
  due_date date,
  responsible_id uuid references public.people,
  delivered_on date,
  delivered_by uuid references public.people,
  link text not null default '',
  note text not null default '',
  sort int not null default 0,
  created_by uuid references public.people,
  created_at timestamptz not null default now()
);
create index on public.deliverables (project_id);
alter table public.payments add column deliverable_id uuid references public.deliverables on delete set null;

create function private.stamp_deliverable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.stage in ('active', 'completed')) then
    raise exception 'Deliverables are added once the contract is signed';
  end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, private.me()); end if;
  if new.delivered_on is null then new.delivered_by := null;
  elsif tg_op = 'INSERT' or old.delivered_on is null then new.delivered_by := coalesce(private.me(), new.delivered_by); end if;
  return new;
end $$;
create trigger stamp before insert or update on public.deliverables for each row execute function private.stamp_deliverable();
create trigger audit after insert or update or delete on public.deliverables for each row execute function private.audit();

alter table public.deliverables enable row level security;
revoke all on public.deliverables from anon;
grant select, insert, update, delete on public.deliverables to authenticated;
-- everyone on the project (owner, coordinators) and admins and project admins can see and change its deliverables
create policy deliverables_read on public.deliverables for select to authenticated using (private.can_see_project(project_id));
create policy deliverables_write on public.deliverables for all to authenticated using (private.can_see_project(project_id)) with check (private.can_see_project(project_id));

-- Signing: a client project cannot become active without a link to the signed contract.
create function private.require_contract() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.stage = 'quote' and new.stage = 'active' and new.type = 'client'
     and not exists (select 1 from public.project_money m where m.project_id = new.id and m.contract_url ~* '^https?://') then
    raise exception 'Add the link to the signed contract before marking this project as won';
  end if;
  return new;
end $$;
create trigger require_contract before update of stage on public.projects for each row execute function private.require_contract();

-- One call for the app: store the contract link and the signing date, then mark the quote as won.
create function public.sign_project(p_project uuid, p_signed_price numeric default null, p_contract_url text default null, p_signed_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare url text := btrim(coalesce(p_contract_url, ''));
begin
  if private.me() is null or not private.sees_money() or not private.can_see_project(p_project) then raise exception 'Your access level cannot change the stage of this project'; end if;
  if p_signed_on is not null and p_signed_on > current_date then raise exception 'The signing date cannot be in the future'; end if;
  if url <> '' and url !~* '^https?://' then raise exception 'The contract link must start with http:// or https://'; end if;
  if url <> '' then
    insert into public.project_money (project_id, contract_url) values (p_project, url) on conflict (project_id) do update set contract_url = excluded.contract_url;
  end if;
  perform public.set_stage(p_project, 'won', p_signed_price);
  if p_signed_on is not null then update public.projects set won_on = p_signed_on where id = p_project; end if;
end $$;
revoke execute on function public.sign_project(uuid, numeric, text, date) from anon, public;
grant execute on function public.sign_project(uuid, numeric, text, date) to authenticated;
