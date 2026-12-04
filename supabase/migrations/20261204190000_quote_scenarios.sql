-- Scenarios: alternative budgets kept beside an open quote, for pricing and negotiation.
-- The quote itself stays where it is (budget_versions and its lines) and is the "main" scenario: it alone feeds
-- Capacity, Schedule, the price in lists, and the project budget when the quote is won.
-- Every other scenario is stored whole as the same payload the quote editor sends, so nothing else in the database reads it.

alter table public.projects add column scenario_name text not null default '';   -- name of the main scenario; empty shows as "Base"

create table public.quote_scenarios (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  scope jsonb not null default '{}'::jsonb,        -- start_date, end_date, description, staff, pro, costs
  created_by uuid references public.people,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.quote_scenarios (project_id);
-- The pricing side, hidden from coordinators like the rest of the money.
create table public.quote_scenario_money (
  scenario_id uuid primary key references public.quote_scenarios on delete cascade,
  money jsonb not null default '{}'::jsonb,        -- indirect_pct, adjustment_pct, target_price, payments
  frozen jsonb                                     -- totals as they stood when the quote was won or lost
);
alter table public.quote_scenarios enable row level security;
alter table public.quote_scenario_money enable row level security;
revoke all on public.quote_scenarios, public.quote_scenario_money from anon, public;
revoke insert, update, delete on public.quote_scenarios, public.quote_scenario_money from authenticated;
grant select on public.quote_scenarios, public.quote_scenario_money to authenticated;
create policy scenarios_read on public.quote_scenarios for select to authenticated using (private.can_see_project(project_id));
create policy scenario_money_read on public.quote_scenario_money for select to authenticated
  using ((select private.sees_money()) and exists (select 1 from public.quote_scenarios s where s.id = scenario_id and private.can_see_project(s.project_id)));
create trigger audit after insert or update or delete on public.quote_scenarios for each row execute function private.audit();

-- The open quote of a project, written out as the two halves a scenario is stored in.
create function private.quote_scope(pid uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('start_date', p.start_date, 'end_date', p.end_date, 'description', p.description,
    'staff', coalesce((select jsonb_agg(jsonb_build_object('person_id', coalesce(l.person_id::text, ''), 'role_id', coalesce(l.role_id::text, ''),
        'hours', l.hours, 'note', l.note, 'manual', l.manual) || case when l.manual then jsonb_build_object('periods',
          coalesce((select jsonb_object_agg(sp.period_start::text, sp.hours) from public.staff_line_periods sp where sp.line_id = l.id), '{}'::jsonb)) else '{}'::jsonb end
        order by l.sort) from public.staff_lines l where l.version_id = v.id), '[]'::jsonb),
    'pro', coalesce((select jsonb_agg(jsonb_build_object('label', x.label, 'forecasters', x.forecasters, 'hours_each', x.hours_each, 'rate', x.rate, 'note', x.note) order by x.sort)
        from public.pro_lines x where x.version_id = v.id), '[]'::jsonb),
    'costs', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'label', c.label, 'amount', c.amount, 'treatment', c.treatment, 'note', c.note) order by c.sort)
        from public.cost_lines c where c.version_id = v.id), '[]'::jsonb))
  from public.projects p join public.budget_versions v on v.project_id = p.id and v.is_current where p.id = pid
$$;
create function private.quote_money(pid uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('indirect_pct', m.indirect_pct::text, 'adjustment_pct', m.adjustment_pct::text, 'target_price', coalesce(m.target_price::text, ''),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('label', y.label, 'service_amount', y.service_amount, 'pass_amount', y.pass_amount, 'due_date', coalesce(y.due_date::text, '')) order by y.sort)
        from public.payments y where y.project_id = pid), '[]'::jsonb))
  from public.project_money m where m.project_id = pid
$$;
revoke execute on function private.quote_scope(uuid), private.quote_money(uuid) from public, anon, authenticated;

-- Checks shared by the functions below: signed in, may see the project, and it is still an open quote.
create function private.scenario_project(pid uuid) returns public.projects language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if private.me() is null then raise exception 'You are not signed in, or you have no access'; end if;
  select * into p from public.projects where id = pid for update;
  if not found or not private.can_see_project(pid) then raise exception 'Project not found'; end if;
  if p.stage <> 'quote' then raise exception 'Scenarios can only be changed while the project is an open quote'; end if;
  return p;
end $$;
revoke execute on function private.scenario_project(uuid) from public, anon, authenticated;

-- Adds a scenario (p_id null) or saves over one. A coordinator's save leaves the pricing side as it was.
create function public.scenario_save(p_project uuid, p_id uuid, p_name text, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.projects := private.scenario_project(p_project); nm text := trim(coalesce(p_name, '')); sid uuid := p_id; sc jsonb; mo jsonb;
begin
  if nm = '' then raise exception 'Give the scenario a name'; end if;
  if lower(nm) = lower(case when p.scenario_name = '' then 'Base' else p.scenario_name end)
     or exists (select 1 from public.quote_scenarios s where s.project_id = p.id and lower(s.name) = lower(nm) and s.id is distinct from p_id) then
    raise exception 'This quote already has a scenario called "%"', nm;
  end if;
  if nullif(p_payload ->> 'start_date', '') is null or nullif(p_payload ->> 'end_date', '') is null
     or (p_payload ->> 'end_date')::date < (p_payload ->> 'start_date')::date then raise exception 'Set a start and an end date'; end if;
  sc := jsonb_build_object('start_date', p_payload ->> 'start_date', 'end_date', p_payload ->> 'end_date', 'description', coalesce(p_payload ->> 'description', ''),
    'staff', coalesce(p_payload -> 'staff', '[]'::jsonb), 'pro', coalesce(p_payload -> 'pro', '[]'::jsonb), 'costs', coalesce(p_payload -> 'costs', '[]'::jsonb));
  mo := jsonb_build_object('indirect_pct', coalesce(p_payload ->> 'indirect_pct', ''), 'adjustment_pct', coalesce(p_payload ->> 'adjustment_pct', ''),
    'target_price', coalesce(p_payload ->> 'target_price', ''), 'payments', coalesce(p_payload -> 'payments', '[]'::jsonb));
  if sid is null then
    if (select count(*) from public.quote_scenarios s where s.project_id = p.id) >= 11 then raise exception 'A quote can hold up to 12 scenarios'; end if;
    insert into public.quote_scenarios (project_id, name, scope, created_by) values (p.id, nm, sc, private.me()) returning id into sid;
    -- a coordinator cannot set prices, so their new scenario starts with the main one's pricing
    insert into public.quote_scenario_money (scenario_id, money) values (sid, case when private.sees_money() then mo else coalesce(private.quote_money(p.id), '{}'::jsonb) end);
  else
    update public.quote_scenarios set name = nm, scope = sc, updated_at = now() where id = sid and project_id = p.id;
    if not found then raise exception 'Scenario not found'; end if;
    if private.sees_money() then update public.quote_scenario_money set money = mo where scenario_id = sid; end if;
  end if;
  return sid;
end $$;

-- Renames a scenario; p_id null renames the main one.
create function public.scenario_rename(p_project uuid, p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.projects := private.scenario_project(p_project); nm text := trim(coalesce(p_name, ''));
begin
  if nm = '' or length(nm) > 60 then raise exception 'Give the scenario a name of up to 60 characters'; end if;
  if (p_id is not null and lower(nm) = lower(case when p.scenario_name = '' then 'Base' else p.scenario_name end))
     or exists (select 1 from public.quote_scenarios s where s.project_id = p.id and lower(s.name) = lower(nm) and s.id is distinct from p_id) then
    raise exception 'This quote already has a scenario called "%"', nm;
  end if;
  if p_id is null then update public.projects set scenario_name = nm where id = p.id;
  else update public.quote_scenarios set name = nm, updated_at = now() where id = p_id and project_id = p.id;
    if not found then raise exception 'Scenario not found'; end if;
  end if;
end $$;

create function public.scenario_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare pid uuid; p public.projects;
begin
  select project_id into pid from public.quote_scenarios where id = p_id;
  if pid is null then raise exception 'Scenario not found'; end if;
  p := private.scenario_project(pid);
  if not private.sees_money() then raise exception 'Your access level cannot delete a scenario'; end if;
  delete from public.quote_scenarios where id = p_id;
end $$;

-- Makes a scenario the main one. The two swap places: the scenario becomes the quote (saved as a new quote version,
-- like any revision), and what was the quote is kept as a scenario under its old name.
create function public.scenario_make_main(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.quote_scenarios; mo jsonb; p public.projects; old_scope jsonb; old_money jsonb; old_name text;
begin
  select * into s from public.quote_scenarios where id = p_id;
  if s.id is null then raise exception 'Scenario not found'; end if;
  p := private.scenario_project(s.project_id);
  if not private.sees_money() then raise exception 'Your access level cannot change which scenario is the main one'; end if;
  select money into mo from public.quote_scenario_money where scenario_id = s.id;
  old_scope := private.quote_scope(p.id); old_money := coalesce(private.quote_money(p.id), '{}'::jsonb);
  old_name := case when p.scenario_name = '' then 'Base' else p.scenario_name end;
  if old_scope is null then raise exception 'This quote has no saved budget'; end if;
  perform public.save_budget(s.scope || coalesce(mo, '{}'::jsonb) || jsonb_build_object('mode', 'revise', 'project_id', p.id, 'name', p.name,
    'note', 'Main scenario changed to ' || s.name));
  update public.projects set scenario_name = s.name where id = p.id;
  update public.quote_scenarios set name = old_name, scope = old_scope, updated_at = now() where id = s.id;
  update public.quote_scenario_money set money = old_money where scenario_id = s.id;
end $$;

-- Totals for the comparison table. While the quote is open they are worked out live, the main one first.
-- Afterwards the other scenarios show the totals frozen when the quote was won or lost.
create function public.scenario_totals(p_project uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.projects; out jsonb := '[]'::jsonb; s record; base jsonb; money boolean := private.sees_money();
begin
  if private.me() is null then raise exception 'You are not signed in, or you have no access'; end if;
  select * into p from public.projects where id = p_project;
  if not found or not private.can_see_project(p_project) then raise exception 'Project not found'; end if;
  base := jsonb_build_object('mode', 'revise', 'project_id', p.id);
  if p.stage = 'quote' then
    out := jsonb_build_array(jsonb_build_object('id', null, 'totals',
      public.preview_budget(coalesce(private.quote_scope(p.id), '{}'::jsonb) || coalesce(private.quote_money(p.id), '{}'::jsonb) || base)));
  end if;
  for s in select q.id, q.scope, m.money, m.frozen from public.quote_scenarios q left join public.quote_scenario_money m on m.scenario_id = q.id
           where q.project_id = p.id order by q.created_at loop
    out := out || jsonb_build_object('id', s.id, 'totals', case
      when p.stage = 'quote' then public.preview_budget(s.scope || coalesce(s.money, '{}'::jsonb) || base)
      when money then coalesce(s.frozen, '{}'::jsonb)
      else coalesce(s.frozen, '{}'::jsonb) - array['staff_price','staff_cost','indirect','budget','suggested','price','overhead','oh_staff_pct','oh_other_pct','own','margin'] end);
  end loop;
  return out;
end $$;

-- When a quote is won or lost, each scenario keeps the totals it had at that moment.
create function private.freeze_scenarios() returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; t jsonb;
begin
  if private.me() is null or not private.sees_money() then return new; end if;   -- nothing to work the totals out with
  for s in select q.id, q.scope, m.money from public.quote_scenarios q join public.quote_scenario_money m on m.scenario_id = q.id where q.project_id = old.id loop
    t := public.preview_budget(s.scope || s.money || jsonb_build_object('mode', 'revise', 'project_id', old.id));
    update public.quote_scenario_money set frozen = t where scenario_id = s.id;
  end loop;
  return new;
end $$;
create trigger freeze_scenarios before update of stage on public.projects for each row
  when (old.stage = 'quote' and new.stage <> 'quote') execute function private.freeze_scenarios();

revoke execute on function public.scenario_save(uuid, uuid, text, jsonb), public.scenario_rename(uuid, uuid, text), public.scenario_delete(uuid),
  public.scenario_make_main(uuid), public.scenario_totals(uuid) from public, anon;
grant execute on function public.scenario_save(uuid, uuid, text, jsonb), public.scenario_rename(uuid, uuid, text), public.scenario_delete(uuid),
  public.scenario_make_main(uuid), public.scenario_totals(uuid) to authenticated, service_role;
revoke execute on function private.freeze_scenarios() from public, anon, authenticated;
