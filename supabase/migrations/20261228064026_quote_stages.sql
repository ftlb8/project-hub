-- Open quotes get a stage of their own (draft, sent, likely, on hold), a mark for dates nobody has agreed yet,
-- a history of stage changes, a reason when they are lost, and a way back when they were closed by mistake.
-- projects.stage stays as it is: a quote of any quote_stage is still stage 'quote'.

alter table public.projects
  add column quote_stage text not null default 'draft' check (quote_stage in ('draft', 'sent', 'likely', 'hold')),
  add column dates_assumed boolean not null default false;
update public.projects set dates_assumed = true where stage = 'quote' and description like 'DATES ASSUMED:%';

-- One row per change of stage. Written only by the trigger and the functions below.
create table public.quote_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  kind text not null check (kind in ('stage', 'won', 'lost', 'completed', 'reopened')),
  from_stage text not null,
  to_stage text not null,
  reason text not null default '' check (reason in ('', 'price', 'timing', 'funding', 'no_reply', 'scope', 'competitor', 'other')),
  note text not null default '',
  changed_by uuid references public.people,
  changed_at timestamptz not null default clock_timestamp()
);
create index on public.quote_events (project_id, changed_at);
alter table public.quote_events enable row level security;
-- why a quote was lost can say something about its price, so it follows the rule for prices
create policy quote_events_read on public.quote_events for select to authenticated
  using ((select private.sees_money()) and private.can_see_project(project_id));
revoke all on public.quote_events from anon, public, authenticated;
grant select on public.quote_events to authenticated;

create function private.log_quote_stage() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.quote_events (project_id, kind, from_stage, to_stage, changed_by)
  values (new.id,
    case when new.stage = old.stage then 'stage' when new.stage = 'quote' then 'reopened' when new.stage = 'active' then 'won' else new.stage::text end,
    case when old.stage = 'quote' then old.quote_stage else old.stage::text end,
    case when new.stage = 'quote' then new.quote_stage else new.stage::text end, private.me());
  return new;
end $$;
create trigger log_quote_stage after update on public.projects for each row
  when (old.stage is distinct from new.stage or (new.stage = 'quote' and old.quote_stage is distinct from new.quote_stage))
  execute function private.log_quote_stage();

-- New dates are real dates: the mark goes, and so does the sentence an import wrote about it.
-- A quote cannot be won while its dates are still assumed, whichever screen or function tries.
create function private.quote_dates() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.dates_assumed and new.dates_assumed and (old.start_date, old.end_date) is distinct from (new.start_date, new.end_date) then new.dates_assumed := false; end if;
  if old.dates_assumed and not new.dates_assumed then new.description := ltrim(regexp_replace(new.description, '^DATES ASSUMED:.*?spread over them\.', '')); end if;
  if old.stage = 'quote' and new.stage = 'active' and new.dates_assumed then
    raise exception 'The dates of this quote are assumed. Set the real dates before marking it as won';
  end if;
  return new;
end $$;
create trigger quote_dates before update on public.projects for each row execute function private.quote_dates();

-- Moves an open quote to another stage.
create function public.set_quote_stage(p_project uuid, p_stage text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if private.me() is null or not private.sees_money() or not private.can_see_project(p_project) then raise exception 'Your access level cannot change the stage of this project'; end if;
  if p_stage is null or p_stage not in ('draft', 'sent', 'likely', 'hold') then raise exception 'Unknown stage'; end if;
  select * into p from public.projects where id = p_project for update;
  if p.stage <> 'quote' then raise exception 'This is not an open quote any more'; end if;
  update public.projects set quote_stage = p_stage where id = p.id and quote_stage <> p_stage;
end $$;

-- Marks the dates of an open quote as assumed, or as confirmed. Whoever can edit the quote can do it.
create function public.set_dates_assumed(p_project uuid, p_assumed boolean) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if private.me() is null or not private.can_see_project(p_project) then raise exception 'Project not found'; end if;
  select * into p from public.projects where id = p_project for update;
  if p.stage <> 'quote' then raise exception 'This is not an open quote any more'; end if;
  update public.projects set dates_assumed = coalesce(p_assumed, false) where id = p.id and dates_assumed <> coalesce(p_assumed, false);
end $$;

-- Marks a quote as won after the check of its dates. New dates are saved as a new version of the quote first,
-- so the original budget is fixed with the hours on the right half-months.
create function public.win_quote(p_project uuid, p_start date, p_end date, p_dates_confirmed boolean, p_signed_price numeric default null,
  p_contract_url text default null, p_signed_on date default null) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if private.me() is null or not private.sees_money() or not private.can_see_project(p_project) then raise exception 'Your access level cannot change the stage of this project'; end if;
  select * into p from public.projects where id = p_project for update;
  if p.stage <> 'quote' then raise exception 'Only an open quote can be marked as won'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Set a start and an end date'; end if;
  if (p_start, p_end) is distinct from (p.start_date, p.end_date) then
    if extract(day from p_start) not in (1, 16) or (extract(day from p_end) <> 15 and extract(day from p_end + 1) <> 1) then
      raise exception 'A project starts on the 1st or 16th, and ends on the 15th or the last day of a month';
    end if;
    if exists (select 1 from public.budget_versions v join public.staff_lines l on l.version_id = v.id and l.manual join public.staff_line_periods s on s.line_id = l.id
               where v.project_id = p.id and v.is_current and s.hours > 0 and (s.period_start < p_start or s.period_start > p_end)) then
      raise exception 'Some hours were placed by hand outside the new dates. Open the quote, change the dates and place those hours there first';
    end if;
    perform public.save_budget((private.quote_scope(p.id) || (coalesce(private.quote_money(p.id), '{}'::jsonb) - 'payments')) || jsonb_build_object(
      'mode', 'revise', 'project_id', p.id, 'name', p.name, 'start_date', p_start, 'end_date', p_end, 'note', 'Dates set when the quote was won'));
  end if;
  if p.dates_assumed and coalesce(p_dates_confirmed, false) then update public.projects set dates_assumed = false where id = p.id and dates_assumed; end if;
  perform public.sign_project(p.id, p_signed_price, p_contract_url, p_signed_on);
end $$;

-- Marks a quote as lost, with the reason.
create function public.lose_quote(p_project uuid, p_reason text, p_note text default '') returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_reason is null or p_reason not in ('price', 'timing', 'funding', 'no_reply', 'scope', 'competitor', 'other') then raise exception 'Choose why the quote was lost'; end if;
  perform public.set_stage(p_project, 'lost');
  update public.quote_events set reason = p_reason, note = left(btrim(coalesce(p_note, '')), 500)
    where id = (select e.id from public.quote_events e where e.project_id = p_project and e.kind = 'lost' order by e.changed_at desc limit 1);
end $$;

-- Puts a quote that was closed by mistake back to an open quote, at the stage it had. Admins only.
-- A won project only comes back while nothing has been recorded on it. Its original budget stays in the history.
create function public.reopen_project(p_project uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects; back jsonb;
begin
  if private.me() is null or not private.is_admin() then raise exception 'Only an admin can reopen a quote'; end if;
  select * into p from public.projects where id = p_project for update;
  if not found then raise exception 'Project not found'; end if;
  if p.stage = 'lost' then
    update public.projects set stage = 'quote', lost_on = null where id = p.id;
  elsif p.stage = 'active' then
    if exists (select 1 from public.time_entries where project_id = p.id) or exists (select 1 from public.actual_hours where project_id = p.id) then
      raise exception 'Hours are already logged on this project, so it cannot go back to a quote'; end if;
    if exists (select 1 from public.payments where project_id = p.id and status <> 'planned') then
      raise exception 'An instalment is already invoiced or paid, so this project cannot go back to a quote'; end if;
    if exists (select 1 from public.actual_costs where project_id = p.id) then
      raise exception 'Costs are already recorded on this project, so it cannot go back to a quote'; end if;
    if exists (select 1 from public.deliverables where project_id = p.id) then
      raise exception 'This project has deliverables, so it cannot go back to a quote'; end if;
    if exists (select 1 from public.price_changes where project_id = p.id) then
      raise exception 'The signed price was changed after signing, so this project cannot go back to a quote'; end if;
    back := private.quote_scope(p.id) || (coalesce(private.quote_money(p.id), '{}'::jsonb) - 'payments');
    if back is null then raise exception 'This project has no saved budget'; end if;
    update public.budget_versions set is_baseline = false where project_id = p.id and is_baseline;
    update public.project_money set contracted_price = null where project_id = p.id;
    update public.projects set stage = 'quote', won_on = null where id = p.id;
    perform public.save_budget(back || jsonb_build_object('mode', 'revise', 'project_id', p.id, 'name', p.name, 'note', 'Reopened as a quote'));
  else
    raise exception 'Only a lost quote or an active project can be reopened';
  end if;
end $$;

revoke execute on function private.log_quote_stage(), private.quote_dates() from public, anon, authenticated;
revoke execute on function public.set_quote_stage(uuid, text), public.set_dates_assumed(uuid, boolean), public.win_quote(uuid, date, date, boolean, numeric, text, date),
  public.lose_quote(uuid, text, text), public.reopen_project(uuid) from public, anon;
grant execute on function public.set_quote_stage(uuid, text), public.set_dates_assumed(uuid, boolean), public.win_quote(uuid, date, date, boolean, numeric, text, date),
  public.lose_quote(uuid, text, text), public.reopen_project(uuid) to authenticated, service_role;
