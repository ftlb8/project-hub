-- Changing the signed price of an active client project, for contract amendments.
-- The price stays fixed by every budget edit; this is the one way to change it, by admins and project admins,
-- with a reason and the date the new price applies from. Each change is kept in price_changes.

create table public.price_changes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  old_price numeric(12,2),
  new_price numeric(12,2) not null check (new_price >= 0),
  reason text not null check (btrim(reason) <> ''),
  effective_on date not null,
  changed_by uuid references public.people,
  changed_at timestamptz not null default now()
);
create index on public.price_changes (project_id, changed_at);
alter table public.price_changes enable row level security;
create policy price_changes_read on public.price_changes for select to authenticated
  using ((select private.sees_money()) and private.can_see_project(project_id));
revoke insert, update, delete on public.price_changes from anon, authenticated;
grant select on public.price_changes to authenticated;
create trigger audit after insert or update or delete on public.price_changes for each row execute function private.audit();

create function public.change_signed_price(p_project uuid, p_price numeric, p_reason text, p_effective_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); p public.projects; old numeric;
begin
  if me is null or not private.sees_all() or not private.can_see_project(p_project) then
    raise exception 'Only admins and project admins can change a signed price'; end if;
  select * into p from public.projects where id = p_project for update;
  if not found then raise exception 'Project not found'; end if;
  if p.type <> 'client' then raise exception 'Only client projects have a signed price'; end if;
  if p.stage <> 'active' then raise exception 'Only an active project''s signed price can be changed'; end if;
  if p_price is null or p_price < 0 then raise exception 'Enter the new signed price'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Add the reason for the change, e.g. the contract amendment'; end if;
  if p_effective_on is null then raise exception 'Enter the date the new price applies from'; end if;
  if p_effective_on > current_date then raise exception 'The date cannot be in the future'; end if;
  if p.won_on is not null and p_effective_on < p.won_on then raise exception 'The date cannot be before the project was signed'; end if;
  select contracted_price into old from public.project_money where project_id = p_project for update;
  if old is not null and round(old, 2) = round(p_price, 2) then raise exception 'The new price is the same as the current one'; end if;
  update public.project_money set contracted_price = round(p_price, 2) where project_id = p_project;
  insert into public.price_changes (project_id, old_price, new_price, reason, effective_on, changed_by)
  values (p_project, old, round(p_price, 2), btrim(p_reason), p_effective_on, me);
end $$;
revoke execute on function public.change_signed_price(uuid, numeric, text, date) from anon, public;
grant execute on function public.change_signed_price(uuid, numeric, text, date) to authenticated;
