-- Saving quotes and budgets, and moving a project between stages.
-- All writes to projects and budgets go through these functions, so the rules are in one place.

alter table public.budget_versions add column indirect_pct numeric(6,4) not null default 0.10;

-- ---------- rates ----------
-- Cost per hour of a person on a date: yearly cost in force on that date / (weekly hours x 52).
create function private.cost_rate(pid uuid, d date) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (c.salary + c.benefits + c.other) / nullif(p.weekly_hours * 52, 0)
    from public.people p
    join lateral (
      select h.* from public.comp_history h where h.person_id = p.id
      order by (h.effective_from <= d) desc,
               case when h.effective_from <= d then h.effective_from end desc,
               h.effective_from asc
      limit 1) c on true
    where p.id = pid), 0)
$$;
-- A line is a person, or a role whose person is not decided yet (average of the people in that role).
create function private.line_cost(pid uuid, rid uuid, d date) returns numeric language sql stable security definer set search_path = '' as $$
  select case when pid is not null then private.cost_rate(pid, d)
    else coalesce(
      (select avg(private.cost_rate(p.id, d)) from public.people p
        where p.role_id = rid and (p.end_date is null or p.end_date >= d) and (p.start_date is null or p.start_date <= d)),
      (select avg(private.cost_rate(p.id, d)) from public.people p where p.role_id = rid), 0) end
$$;
create function private.line_price(pid uuid, rid uuid) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select r.client_rate from public.role_rates r
    where r.role_id = coalesce(rid, (select p.role_id from public.people p where p.id = pid))), 0)
$$;
-- Half-months between two dates: the 1st and the 16th of each month.
create function private.periods(d1 date, d2 date) returns setof date language sql stable set search_path = '' as $$
  select v.d from generate_series(date_trunc('month', d1::timestamp), d2::timestamp, interval '1 month') m,
    lateral (values (m::date), (m::date + 15)) v(d)
  where v.d >= d1 and v.d <= d2 order by 1
$$;

-- ---------- totals of one saved version ----------
create function private.version_totals(vid uuid, as_of date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare internal boolean; ind numeric; adj numeric; hrs numeric; sc numeric; sp numeric; pro numeric; mk numeric; pass numeric; indirect numeric; cost numeric;
begin
  select p.type = 'internal', v.indirect_pct, coalesce(m.adjustment_pct, 0) into internal, ind, adj
  from public.budget_versions v join public.projects p on p.id = v.project_id
  left join public.project_money m on m.project_id = p.id where v.id = vid;
  select coalesce(sum(l.hours), 0),
         coalesce(sum(l.hours * private.line_cost(l.person_id, l.role_id, as_of)), 0),
         coalesce(sum(l.hours * private.line_price(l.person_id, l.role_id)), 0)
    into hrs, sc, sp from public.staff_lines l where l.version_id = vid;
  select coalesce(sum(forecasters * hours_each * rate), 0) into pro from public.pro_lines where version_id = vid;
  select coalesce(sum(amount) filter (where treatment = 'markup'), 0), coalesce(sum(amount) filter (where treatment = 'pass'), 0)
    into mk, pass from public.cost_lines where version_id = vid;
  if internal then sp := sc; mk := mk + pass; pass := 0; ind := 0; adj := 0; end if;
  indirect := (sp + pro + mk) * ind;
  cost := sp + pro + mk + indirect + pass;
  return jsonb_build_object('hours', hrs, 'staff_cost', round(sc, 2), 'staff_price', round(sp, 2), 'pro', pro, 'markup', mk, 'pass', pass,
    'indirect', round(indirect, 2), 'budget', round(cost, 2), 'suggested', round(cost * (1 + adj), 2),
    'own', round(sc + pro + mk + indirect + pass, 2));
end $$;

create function private.write_lines(vid uuid, pid uuid, j jsonb, d1 date, d2 date) returns void language plpgsql security definer set search_path = '' as $$
declare s jsonb; lid uuid; n int; i int := 0; per date[]; man boolean;
begin
  select array_agg(x) into per from private.periods(d1, d2) x;
  n := coalesce(array_length(per, 1), 0);
  for s in select * from jsonb_array_elements(coalesce(j -> 'staff', '[]'::jsonb)) loop
    man := coalesce((s ->> 'manual')::boolean, false) and jsonb_typeof(s -> 'periods') = 'object';
    if not man and coalesce((s ->> 'hours')::numeric, 0) <= 0 then continue; end if;
    insert into public.staff_lines (version_id, project_id, person_id, role_id, hours, note, manual, sort)
    values (vid, pid, nullif(s ->> 'person_id', '')::uuid, nullif(s ->> 'role_id', '')::uuid,
            coalesce((s ->> 'hours')::numeric, 0), coalesce(s ->> 'note', ''), man, i) returning id into lid;
    if man then
      insert into public.staff_line_periods (line_id, period_start, hours)
        select lid, e.key::date, e.value::numeric from jsonb_each_text(s -> 'periods') e where e.value::numeric > 0;
      update public.staff_lines set hours = (select coalesce(sum(hours), 0) from public.staff_line_periods where line_id = lid) where id = lid;
    elsif n > 0 then
      insert into public.staff_line_periods (line_id, period_start, hours)
        select lid, x, round((s ->> 'hours')::numeric / n, 2) from unnest(per) x;
    end if;
    i := i + 1;
  end loop;
  insert into public.pro_lines (version_id, label, forecasters, hours_each, rate, note, sort)
    select vid, coalesce(nullif(e.v ->> 'label', ''), 'Pro forecasters'), coalesce((e.v ->> 'forecasters')::numeric, 0),
           coalesce((e.v ->> 'hours_each')::numeric, 0), coalesce((e.v ->> 'rate')::numeric, 0), coalesce(e.v ->> 'note', ''), e.o
    from jsonb_array_elements(coalesce(j -> 'pro', '[]'::jsonb)) with ordinality e(v, o)
    where coalesce((e.v ->> 'forecasters')::numeric, 0) * coalesce((e.v ->> 'hours_each')::numeric, 0) * coalesce((e.v ->> 'rate')::numeric, 0) > 0;
  insert into public.cost_lines (version_id, category, label, amount, treatment, note, sort)
    select vid, coalesce(nullif(e.v ->> 'category', ''), 'other')::public.cost_category, coalesce(e.v ->> 'label', ''),
           (e.v ->> 'amount')::numeric, coalesce(nullif(e.v ->> 'treatment', ''), 'markup')::public.cost_treatment, coalesce(e.v ->> 'note', ''), e.o
    from jsonb_array_elements(coalesce(j -> 'costs', '[]'::jsonb)) with ordinality e(v, o)
    where coalesce((e.v ->> 'amount')::numeric, 0) > 0;
end $$;

create function private.freeze_money(vid uuid, as_of date) returns void language plpgsql security definer set search_path = '' as $$
declare t jsonb; p public.projects; m public.project_money; price numeric;
begin
  select pr.* into p from public.projects pr join public.budget_versions v on v.project_id = pr.id where v.id = vid;
  select * into m from public.project_money where project_id = p.id;
  t := private.version_totals(vid, as_of);
  price := case when p.type = 'internal' then 0
                when p.stage = 'quote' then coalesce(m.target_price, (t ->> 'suggested')::numeric)
                else coalesce(m.contracted_price, 0) end;
  insert into public.version_money (version_id, price, budget_client, staff_cost, own_cost, margin)
  values (vid, price, (t ->> 'budget')::numeric, (t ->> 'staff_cost')::numeric, (t ->> 'own')::numeric, price - (t ->> 'own')::numeric);
end $$;

-- ---------- save a quote, a revised quote, a reforecast or a correction ----------
create function public.save_budget(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.me(); money boolean := private.sees_money();
  mode text := payload ->> 'mode'; pid uuid := nullif(payload ->> 'project_id', '')::uuid;
  d1 date := (payload ->> 'start_date')::date; d2 date := (payload ->> 'end_date')::date;
  ptype public.project_type := coalesce(nullif(payload ->> 'type', ''), 'client')::public.project_type;
  p public.projects; cid uuid; vid uuid; knd public.version_kind; asof date := current_date;
  cur boolean := true; base boolean := false; ind numeric;
begin
  if me is null then raise exception 'You are not signed in, or you have no access'; end if;
  if mode is null or mode not in ('new', 'revise', 'reforecast', 'correct') then raise exception 'Unknown save mode'; end if;
  if coalesce(trim(payload ->> 'name'), '') = '' then raise exception 'Give the project a name first'; end if;
  if d1 is null or d2 is null then raise exception 'Set a start and an end date'; end if;

  if mode = 'new' then
    cid := nullif(payload ->> 'client_id', '')::uuid;
    if ptype = 'client' and cid is null then
      if coalesce(trim(payload ->> 'new_client_name'), '') = '' then raise exception 'Choose a client first'; end if;
      insert into public.clients (name, created_by) values (trim(payload ->> 'new_client_name'), me) returning id into cid;
      insert into public.client_details (client_id) values (cid);
    end if;
    insert into public.projects (name, type, client_id, owner_id, start_date, end_date, description, follow_on_of)
    values (trim(payload ->> 'name'), ptype, case when ptype = 'internal' then null else cid end, (payload ->> 'owner_id')::uuid,
            d1, d2, coalesce(payload ->> 'description', ''), nullif(payload ->> 'follow_on_of', '')::uuid)
    returning * into p;
    pid := p.id;
    insert into public.project_money (project_id, indirect_pct, adjustment_pct, target_price) values (pid,
      case when ptype = 'internal' then 0
           when money and nullif(payload ->> 'indirect_pct', '') is not null then (payload ->> 'indirect_pct')::numeric
           else coalesce((select (s.value #>> '{}')::numeric from public.settings s where s.key = 'default_indirect_pct'), 0.10) end,
      case when money and ptype = 'client' then coalesce(nullif(payload ->> 'adjustment_pct', '')::numeric, 0) else 0 end,
      case when money and ptype = 'client' then nullif(payload ->> 'target_price', '')::numeric end);
    knd := 'quote';
  else
    select * into p from public.projects where id = pid for update;
    if not found or not private.can_see_project(pid) then raise exception 'Project not found'; end if;
    if mode = 'revise' and p.stage <> 'quote' then raise exception 'Only an open quote can be revised'; end if;
    if mode in ('reforecast', 'correct') and p.stage <> 'active' then raise exception 'Only an active project can be reforecast or corrected'; end if;
    if mode = 'correct' and not money then raise exception 'Your access level cannot correct the original budget'; end if;
    if mode = 'correct' and coalesce(trim(payload ->> 'note'), '') = '' then raise exception 'Add a short reason for the correction'; end if;
    update public.projects set name = trim(payload ->> 'name'), start_date = d1, end_date = d2,
      description = coalesce(payload ->> 'description', description),
      owner_id = case when money then coalesce(nullif(payload ->> 'owner_id', '')::uuid, owner_id) else owner_id end,
      follow_on_of = case when payload ? 'follow_on_of' then nullif(payload ->> 'follow_on_of', '')::uuid else follow_on_of end
    where id = pid;
    if money and p.type = 'client' then
      update public.project_money set
        indirect_pct = coalesce(nullif(payload ->> 'indirect_pct', '')::numeric, indirect_pct),
        adjustment_pct = case when mode = 'revise' then coalesce(nullif(payload ->> 'adjustment_pct', '')::numeric, adjustment_pct) else adjustment_pct end,
        target_price = case when mode = 'revise' then nullif(payload ->> 'target_price', '')::numeric else target_price end
      where project_id = pid;
    end if;
    knd := case mode when 'revise' then 'quote' when 'reforecast' then 'reforecast' else 'correction' end;
    if mode = 'correct' then
      asof := coalesce(p.won_on, current_date);
      -- the correction also becomes the working budget only when there has been no reforecast
      cur := exists (select 1 from public.budget_versions where project_id = pid and is_current and is_baseline);
      update public.budget_versions set is_baseline = false where project_id = pid and is_baseline;
      base := true;
    end if;
    if cur then update public.budget_versions set is_current = false where project_id = pid and is_current; end if;
  end if;

  if payload ? 'coordinators' then
    delete from public.project_coordinators where project_id = pid;
    insert into public.project_coordinators (project_id, person_id)
      select pid, x::uuid from jsonb_array_elements_text(payload -> 'coordinators') x on conflict do nothing;
  end if;

  select indirect_pct into ind from public.project_money where project_id = pid;
  insert into public.budget_versions (project_id, kind, note, rates_as_of, is_current, is_baseline, created_by, indirect_pct)
  values (pid, knd, coalesce(payload ->> 'note', ''), asof, cur, base, me, coalesce(ind, 0)) returning id into vid;
  perform private.write_lines(vid, pid, payload, d1, d2);
  perform private.freeze_money(vid, asof);

  if money and p.type = 'client' and mode in ('new', 'revise') and payload ? 'payments' then
    delete from public.payments where project_id = pid;
    insert into public.payments (project_id, label, service_amount, pass_amount, due_date, sort)
      select pid, coalesce(e.v ->> 'label', ''), coalesce(nullif(e.v ->> 'service_amount', '')::numeric, 0),
             coalesce(nullif(e.v ->> 'pass_amount', '')::numeric, 0), nullif(e.v ->> 'due_date', '')::date, e.o
      from jsonb_array_elements(payload -> 'payments') with ordinality e(v, o);
  end if;
  return pid;
end $$;

-- ---------- won, lost, completed ----------
create function public.set_stage(p_project uuid, p_action text, p_signed_price numeric default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); p public.projects; m public.project_money; old_v uuid; new_v uuid; l public.staff_lines; nl uuid; t jsonb;
begin
  if me is null or not private.sees_money() or not private.can_see_project(p_project) then raise exception 'Your access level cannot change the stage of this project'; end if;
  select * into p from public.projects where id = p_project for update;
  if p_action = 'won' then
    if p.stage <> 'quote' then raise exception 'Only an open quote can be marked as won'; end if;
    select id into old_v from public.budget_versions where project_id = p.id and is_current;
    select * into m from public.project_money where project_id = p.id;
    update public.budget_versions set is_current = false where id = old_v;
    -- the original budget is a copy of the last quote, at the cost rates of the day it was won
    insert into public.budget_versions (project_id, kind, rates_as_of, is_current, is_baseline, created_by, indirect_pct)
      select project_id, 'original', current_date, true, true, me, indirect_pct from public.budget_versions where id = old_v returning id into new_v;
    for l in select * from public.staff_lines where version_id = old_v order by sort loop
      insert into public.staff_lines (version_id, project_id, person_id, role_id, hours, note, manual, sort)
        values (new_v, l.project_id, l.person_id, l.role_id, l.hours, l.note, l.manual, l.sort) returning id into nl;
      insert into public.staff_line_periods (line_id, period_start, hours) select nl, period_start, hours from public.staff_line_periods where line_id = l.id;
    end loop;
    insert into public.pro_lines (version_id, label, forecasters, hours_each, rate, note, sort)
      select new_v, label, forecasters, hours_each, rate, note, sort from public.pro_lines where version_id = old_v;
    insert into public.cost_lines (version_id, category, label, amount, treatment, note, sort)
      select new_v, category, label, amount, treatment, note, sort from public.cost_lines where version_id = old_v;
    t := private.version_totals(new_v, current_date);
    update public.projects set stage = 'active', won_on = current_date where id = p.id;
    if p.type = 'client' then
      update public.project_money set contracted_price = coalesce(p_signed_price, m.target_price, round((t ->> 'suggested')::numeric)) where project_id = p.id;
    end if;
    perform private.freeze_money(new_v, current_date);
  elsif p_action = 'lost' then
    if p.stage <> 'quote' then raise exception 'Only an open quote can be marked as lost'; end if;
    update public.projects set stage = 'lost', lost_on = current_date where id = p.id;
  elsif p_action = 'completed' then
    if p.stage <> 'active' then raise exception 'Only an active project can be completed'; end if;
    update public.projects set stage = 'completed', completed_on = current_date where id = p.id;
  else
    raise exception 'Unknown action';
  end if;
end $$;

revoke execute on function public.save_budget(jsonb) from anon, public;
revoke execute on function public.set_stage(uuid, text, numeric) from anon, public;
grant execute on function public.save_budget(jsonb) to authenticated;
grant execute on function public.set_stage(uuid, text, numeric) to authenticated;
