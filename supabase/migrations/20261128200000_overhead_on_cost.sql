-- Overhead on our own costs, separate from the indirect charged to the client.
--   Price side: indirect % on staff time at client rates, pro forecasters and marked-up costs (unchanged).
--   Cost side:  overhead = staff cost x staff rate + (pro forecasters + other costs) x other-cost rate.
-- The same two rates apply to budget and to actual, so a project that runs to plan shows no difference.

insert into public.settings (key, value) values ('overhead_staff_pct', '0.30'), ('overhead_other_pct', '0.10') on conflict (key) do nothing;
alter table public.budget_versions add column oh_staff_pct numeric(6,4) not null default 0.30, add column oh_other_pct numeric(6,4) not null default 0.10;
alter table public.version_money add column overhead numeric(12,2) not null default 0;

create function private.setting(k text, fallback numeric) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.value #>> '{}')::numeric from public.settings s where s.key = k), fallback)
$$;

create or replace function private.version_totals(vid uuid, as_of date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare internal boolean; ind numeric; adj numeric; ohs numeric; oho numeric; overhead numeric; hrs numeric; sc numeric; sp numeric; pro numeric; mk numeric; pass numeric; indirect numeric; cost numeric;
begin
  select p.type = 'internal', v.indirect_pct, coalesce(m.adjustment_pct, 0), v.oh_staff_pct, v.oh_other_pct into internal, ind, adj, ohs, oho
  from public.budget_versions v join public.projects p on p.id = v.project_id
  left join public.project_money m on m.project_id = p.id where v.id = vid;
  select coalesce(sum(l.hours), 0),
         coalesce(sum(l.hours * private.line_cost(l.person_id, l.role_id, as_of)), 0),
         coalesce(sum(l.hours * private.line_price(l.person_id, l.role_id)), 0)
    into hrs, sc, sp from public.staff_lines l where l.version_id = vid;
  select coalesce(sum(forecasters * hours_each * rate), 0) into pro from public.pro_lines where version_id = vid;
  select coalesce(sum(amount) filter (where treatment = 'markup'), 0), coalesce(sum(amount) filter (where treatment = 'pass'), 0)
    into mk, pass from public.cost_lines where version_id = vid;
  if internal then sp := sc; mk := mk + pass; pass := 0; ind := 0; adj := 0; ohs := 0; oho := 0; end if;
  indirect := (sp + pro + mk) * ind;
  cost := sp + pro + mk + indirect + pass;
  -- overhead is a cost: a share of what the work costs us, not of what the client is charged
  overhead := sc * ohs + (pro + mk) * oho;
  return jsonb_build_object('hours', hrs, 'staff_cost', round(sc, 2), 'staff_price', round(sp, 2), 'pro', pro, 'markup', mk, 'pass', pass,
    'indirect', round(indirect, 2), 'budget', round(cost, 2), 'suggested', round(cost * (1 + adj), 2),
    'overhead', round(overhead, 2), 'own', round(sc + pro + mk + overhead + pass, 2));
end $$;

create or replace function public.save_budget(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.me(); money boolean := private.sees_money();
  mode text := payload ->> 'mode'; pid uuid := nullif(payload ->> 'project_id', '')::uuid;
  d1 date := (payload ->> 'start_date')::date; d2 date := (payload ->> 'end_date')::date;
  ptype public.project_type := coalesce(nullif(payload ->> 'type', ''), 'client')::public.project_type;
  p public.projects; cid uuid; vid uuid; knd public.version_kind; asof date := current_date;
  cur boolean := true; base boolean := false; ind numeric; ohs numeric; oho numeric;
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
  -- a signed project keeps the overhead rates it was won with; quotes take the current setting
  if mode in ('reforecast', 'correct') then
    select v.oh_staff_pct, v.oh_other_pct into ohs, oho from public.budget_versions v
      where v.project_id = pid and v.kind in ('original', 'correction') order by v.created_at desc limit 1;
  end if;
  if ohs is null then ohs := private.setting('overhead_staff_pct', 0.30); oho := private.setting('overhead_other_pct', 0.10); end if;
  insert into public.budget_versions (project_id, kind, note, rates_as_of, is_current, is_baseline, created_by, indirect_pct, oh_staff_pct, oh_other_pct)
  values (pid, knd, coalesce(payload ->> 'note', ''), asof, cur, base, me, coalesce(ind, 0), ohs, oho) returning id into vid;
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

create or replace function public.set_stage(p_project uuid, p_action text, p_signed_price numeric default null) returns void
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
    insert into public.budget_versions (project_id, kind, rates_as_of, is_current, is_baseline, created_by, indirect_pct, oh_staff_pct, oh_other_pct)
      select project_id, 'original', current_date, true, true, me, indirect_pct, private.setting('overhead_staff_pct', 0.30), private.setting('overhead_other_pct', 0.10) from public.budget_versions where id = old_v returning id into new_v;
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

create or replace function public.preview_budget(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.me(); money boolean := private.sees_money();
  mode text := coalesce(payload ->> 'mode', 'new'); pid uuid := nullif(payload ->> 'project_id', '')::uuid;
  ptype public.project_type := coalesce(nullif(payload ->> 'type', ''), 'client')::public.project_type;
  p public.projects; m public.project_money; asof date := current_date; s jsonb; h numeric;
  hrs numeric := 0; sc numeric := 0; sp numeric := 0; pro numeric := 0; mk numeric := 0; pass numeric := 0;
  ind numeric; adj numeric := 0; indirect numeric; cost numeric; suggested numeric; price numeric; own numeric; base jsonb; ohs numeric; oho numeric; overhead numeric;
begin
  if me is null then raise exception 'You are not signed in, or you have no access'; end if;
  if pid is not null then
    select * into p from public.projects where id = pid;
    if not found or not private.can_see_project(pid) then raise exception 'Project not found'; end if;
    select * into m from public.project_money where project_id = pid;
    ptype := p.type;
    if mode = 'correct' then asof := coalesce(p.won_on, current_date); end if;
  end if;
  for s in select * from jsonb_array_elements(coalesce(payload -> 'staff', '[]'::jsonb)) loop
    h := coalesce(nullif(s ->> 'hours', '')::numeric, 0);
    if h <= 0 or (nullif(s ->> 'person_id', '') is null and nullif(s ->> 'role_id', '') is null) then continue; end if;
    hrs := hrs + h;
    sc := sc + h * private.line_cost(nullif(s ->> 'person_id', '')::uuid, nullif(s ->> 'role_id', '')::uuid, asof);
    sp := sp + h * private.line_price(nullif(s ->> 'person_id', '')::uuid, nullif(s ->> 'role_id', '')::uuid);
  end loop;
  select coalesce(sum(coalesce(nullif(e ->> 'forecasters', '')::numeric, 0) * coalesce(nullif(e ->> 'hours_each', '')::numeric, 0) * coalesce(nullif(e ->> 'rate', '')::numeric, 0)), 0)
    into pro from jsonb_array_elements(coalesce(payload -> 'pro', '[]'::jsonb)) e;
  select coalesce(sum(coalesce(nullif(e ->> 'amount', '')::numeric, 0)) filter (where coalesce(e ->> 'treatment', 'markup') <> 'pass'), 0),
         coalesce(sum(coalesce(nullif(e ->> 'amount', '')::numeric, 0)) filter (where e ->> 'treatment' = 'pass'), 0)
    into mk, pass from jsonb_array_elements(coalesce(payload -> 'costs', '[]'::jsonb)) e;

  if ptype = 'internal' then
    sp := sc; mk := mk + pass; pass := 0; ind := 0;
  else
    ind := case when money and nullif(payload ->> 'indirect_pct', '') is not null then (payload ->> 'indirect_pct')::numeric
                when m.project_id is not null then m.indirect_pct
                else coalesce((select (x.value #>> '{}')::numeric from public.settings x where x.key = 'default_indirect_pct'), 0.10) end;
    if money then adj := coalesce(nullif(payload ->> 'adjustment_pct', '')::numeric, m.adjustment_pct, 0); end if;
  end if;
  base := jsonb_build_object('hours', hrs, 'pro', pro, 'markup', mk, 'pass', pass, 'rates_as_of', asof);
  if not money then return base; end if;

  indirect := (sp + pro + mk) * ind;
  cost := sp + pro + mk + indirect + pass;
  suggested := cost * (1 + adj);
  if ptype = 'internal' then ohs := 0; oho := 0;
  else
    if p.id is not null and p.stage <> 'quote' then
      select v.oh_staff_pct, v.oh_other_pct into ohs, oho from public.budget_versions v
        where v.project_id = pid and v.kind in ('original', 'correction') order by v.created_at desc limit 1;
    end if;
    if ohs is null then ohs := private.setting('overhead_staff_pct', 0.30); oho := private.setting('overhead_other_pct', 0.10); end if;
  end if;
  overhead := sc * ohs + (pro + mk) * oho;
  own := sc + pro + mk + overhead + pass;
  price := case when ptype = 'internal' then 0
                when p.id is not null and p.stage <> 'quote' then coalesce(m.contracted_price, 0)
                else coalesce(nullif(payload ->> 'target_price', '')::numeric, suggested) end;
  return base || jsonb_build_object('staff_price', round(sp, 2), 'staff_cost', round(sc, 2), 'indirect', round(indirect, 2),
    'budget', round(cost, 2), 'suggested', round(suggested, 2), 'price', round(price, 2), 'overhead', round(overhead, 2), 'oh_staff_pct', ohs, 'oh_other_pct', oho, 'own', round(own, 2), 'margin', round(price - own, 2));
end $$;

create or replace function private.summary(pid uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.projects; m public.project_money; cur public.budget_versions; bas public.budget_versions;
  lvl public.access_level := private.level(); money boolean := private.sees_money();
  internal boolean; fin boolean; started boolean; assumed boolean := false; ind numeric; asof date; tper date := private.period_of(current_date);
  b jsonb; bb jsonb; lines jsonb; versions jsonb; o jsonb; health text;
  aH numeric := 0; actSC numeric := 0; aSP numeric := 0; rH numeric := 0; rSC numeric := 0; rSP numeric := 0;
  aPro numeric := 0; aMk numeric := 0; aPass numeric := 0; fPro numeric; fMk numeric; fPass numeric;
  aInd numeric; fInd numeric; aOwn numeric; fOwn numeric; aCost numeric; fStaff numeric; price numeric; elapsed numeric := 0; over numeric := 0;
  watch numeric; risk numeric; ohs numeric; oho numeric; aOH numeric; fOH numeric;
begin
  select * into p from public.projects where id = pid;
  if not found then return null; end if;
  select * into m from public.project_money where project_id = pid;
  select * into cur from public.budget_versions where project_id = pid and is_current;
  select * into bas from public.budget_versions where project_id = pid and is_baseline;
  if cur.id is null then return jsonb_build_object('project_id', pid, 'stage', p.stage, 'empty', true); end if;
  internal := p.type = 'internal'; fin := p.stage = 'completed'; started := p.stage in ('active', 'completed');
  -- quotes and active projects use today's cost rates; completed and lost ones are never recalculated
  asof := case when p.stage in ('quote', 'active') then current_date else cur.rates_as_of end;
  b := private.version_totals(cur.id, asof);
  bb := case when bas.id is not null then private.version_totals(bas.id, bas.rates_as_of) else b end;
  ind := case when internal then 0 else cur.indirect_pct end;
  ohs := case when internal then 0 else cur.oh_staff_pct end; oho := case when internal then 0 else cur.oh_other_pct end;

  if started then
    assumed := not exists (select 1 from public.actual_hours a where a.project_id = pid);
    if assumed then
      -- no time sheet data yet: past half-months are taken to have run to plan
      select coalesce(sum(sp.hours), 0), coalesce(sum(sp.hours * private.line_cost(l.person_id, l.role_id, sp.period_start)), 0), coalesce(sum(sp.hours * private.line_price(l.person_id, l.role_id)), 0)
        into aH, actSC, aSP from public.staff_lines l join public.staff_line_periods sp on sp.line_id = l.id
        where l.version_id = cur.id and (fin or sp.period_start < tper);
    else
      select coalesce(sum(a.hours), 0), coalesce(sum(a.hours * private.cost_rate(a.person_id, a.period_start)), 0), coalesce(sum(a.hours * private.line_price(a.person_id, null)), 0)
        into aH, actSC, aSP from public.actual_hours a where a.project_id = pid;
    end if;
    if not fin then
      select coalesce(sum(sp.hours), 0), coalesce(sum(sp.hours * private.line_cost(l.person_id, l.role_id, current_date)), 0), coalesce(sum(sp.hours * private.line_price(l.person_id, l.role_id)), 0)
        into rH, rSC, rSP from public.staff_lines l join public.staff_line_periods sp on sp.line_id = l.id
        where l.version_id = cur.id and sp.period_start >= tper;
    end if;
    select coalesce(sum(amount) filter (where type = 'pro'), 0), coalesce(sum(amount) filter (where type = 'markup'), 0), coalesce(sum(amount) filter (where type = 'pass'), 0)
      into aPro, aMk, aPass from public.actual_costs where project_id = pid;
    if internal then aSP := actSC; rSP := rSC; aMk := aMk + aPass; aPass := 0; end if;
    elapsed := case when fin then 1 else greatest(0, least(1, (current_date - p.start_date)::numeric / nullif(p.end_date - p.start_date, 0))) end;
  end if;

  fPro := case when not started then (b ->> 'pro')::numeric when fin then aPro else greatest(aPro, (b ->> 'pro')::numeric) end;
  fMk := case when not started then (b ->> 'markup')::numeric when fin then aMk else greatest(aMk, (b ->> 'markup')::numeric) end;
  fPass := case when not started then (b ->> 'pass')::numeric when fin then aPass else greatest(aPass, (b ->> 'pass')::numeric) end;
  fStaff := case when started then actSC + rSC else (b ->> 'staff_cost')::numeric end;
  aInd := (aSP + aPro + aMk) * ind;
  fInd := case when not started then (b ->> 'indirect')::numeric when fin then aInd else (aSP + rSP + fPro + fMk) * ind end;
  -- overhead: the same percentages on budgeted and on actual cost
  aOH := actSC * ohs + (aPro + aMk) * oho;
  fOH := case when not started then (b ->> 'overhead')::numeric else fStaff * ohs + (fPro + fMk) * oho end;
  aOwn := actSC + aPro + aMk + aOH + aPass;
  fOwn := fStaff + fPro + fMk + fOH + fPass;
  aCost := aSP + aPro + aMk + aInd + aPass;
  price := case when internal then 0 when started then coalesce(m.contracted_price, 0) else coalesce(m.target_price, (b ->> 'suggested')::numeric) end;
  if started and (bb ->> 'own')::numeric > 0 then over := fOwn / (bb ->> 'own')::numeric - 1; end if;
  select coalesce((select (value #>> '{}')::numeric from public.settings where key = 'health_watch_pct'), 0.03),
         coalesce((select (value #>> '{}')::numeric from public.settings where key = 'health_risk_pct'), 0.08) into watch, risk;
  health := case when p.stage <> 'active' then null when over > risk then 'risk' when over > watch then 'watch' else 'ok' end;

  select coalesce(jsonb_agg(x.j order by x.sort), '[]'::jsonb) into lines from (
    select l.sort, jsonb_build_object('id', l.id, 'person_id', l.person_id, 'role_id', l.role_id, 'note', l.note, 'hours', l.hours, 'manual', l.manual,
        'actual_hours', case when not started then 0
          when assumed then coalesce((select sum(sp.hours) from public.staff_line_periods sp where sp.line_id = l.id and (fin or sp.period_start < tper)), 0)
          when l.person_id is not null and row_number() over (partition by l.person_id order by l.sort) = 1
            then coalesce((select sum(a.hours) from public.actual_hours a where a.project_id = pid and a.person_id = l.person_id), 0)
          else 0 end,
        'remaining_hours', case when started and not fin then coalesce((select sum(sp.hours) from public.staff_line_periods sp where sp.line_id = l.id and sp.period_start >= tper), 0) when started then 0 else l.hours end)
      || case when lvl in ('admin', 'padmin') and not internal then jsonb_build_object('client_rate', private.line_price(l.person_id, l.role_id)) else '{}'::jsonb end
      || case when lvl = 'admin' then jsonb_build_object('cost_rate', round(private.line_cost(l.person_id, l.role_id, current_date), 2)) else '{}'::jsonb end as j
    from public.staff_lines l where l.version_id = cur.id) x;

  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'note', v.note, 'created_at', v.created_at, 'is_current', v.is_current, 'is_baseline', v.is_baseline,
        'by', (select pe.name from public.people pe where pe.id = v.created_by),
        'hours', (select coalesce(sum(l.hours), 0) from public.staff_lines l where l.version_id = v.id))
      || case when money then coalesce((select jsonb_build_object('budget', vm.budget_client, 'price', vm.price, 'margin', vm.margin) from public.version_money vm where vm.version_id = v.id), '{}'::jsonb) else '{}'::jsonb end
      order by v.created_at), '[]'::jsonb) into versions
  from public.budget_versions v where v.project_id = pid;

  o := jsonb_build_object('project_id', pid, 'stage', p.stage, 'internal', internal, 'started', started, 'hours_assumed', assumed,
    'current_version', cur.id, 'baseline_version', bas.id, 'reforecast', started and bas.id is not null and bas.id <> cur.id,
    'hours', (b ->> 'hours')::numeric, 'actual_hours', aH, 'remaining_hours', rH,
    'pro', jsonb_build_object('budget', (b ->> 'pro')::numeric, 'actual', aPro, 'forecast', fPro),
    'markup', jsonb_build_object('budget', (b ->> 'markup')::numeric, 'actual', aMk, 'forecast', fMk),
    'pass', jsonb_build_object('budget', (b ->> 'pass')::numeric, 'actual', aPass, 'forecast', fPass),
    'elapsed', elapsed, 'consumed', case when (b ->> 'budget')::numeric > 0 then round(aCost / (b ->> 'budget')::numeric, 4) else 0 end,
    'health', health, 'lines', lines, 'versions', versions);
  if not money then return o; end if;
  return o || jsonb_build_object('price', price, 'contracted', m.contracted_price is not null, 'suggested', (b ->> 'suggested')::numeric, 'budget', (b ->> 'budget')::numeric,
    'staff_price', (b ->> 'staff_price')::numeric, 'staff_cost', (b ->> 'staff_cost')::numeric, 'indirect', (b ->> 'indirect')::numeric, 'indirect_pct', ind,
    'own', (b ->> 'own')::numeric, 'overhead', (b ->> 'overhead')::numeric, 'oh_staff_pct', ohs, 'oh_other_pct', oho, 'over', round(over, 4),
    'base', jsonb_build_object('price', price, 'staff_cost', (bb ->> 'staff_cost')::numeric, 'pro', (bb ->> 'pro')::numeric, 'markup', (bb ->> 'markup')::numeric,
      'pass', (bb ->> 'pass')::numeric, 'indirect', (bb ->> 'indirect')::numeric, 'overhead', (bb ->> 'overhead')::numeric, 'own', (bb ->> 'own')::numeric, 'margin', price - (bb ->> 'own')::numeric),
    'actual', jsonb_build_object('staff_cost', round(actSC, 2), 'staff_price', round(aSP, 2), 'indirect', round(aInd, 2), 'overhead', round(aOH, 2), 'own', round(aOwn, 2), 'cost', round(aCost, 2)),
    'forecast', jsonb_build_object('staff_cost', round(fStaff, 2), 'indirect', round(fInd, 2), 'overhead', round(fOH, 2), 'own', round(fOwn, 2), 'margin', round(price - fOwn, 2)));
end $$;

create or replace function private.freeze_money(vid uuid, as_of date) returns void language plpgsql security definer set search_path = '' as $$
declare t jsonb; p public.projects; m public.project_money; price numeric;
begin
  select pr.* into p from public.projects pr join public.budget_versions v on v.project_id = pr.id where v.id = vid;
  select * into m from public.project_money where project_id = p.id;
  t := private.version_totals(vid, as_of);
  price := case when p.type = 'internal' then 0
                when p.stage = 'quote' then coalesce(m.target_price, (t ->> 'suggested')::numeric)
                else coalesce(m.contracted_price, 0) end;
  insert into public.version_money (version_id, price, budget_client, staff_cost, overhead, own_cost, margin)
  values (vid, price, (t ->> 'budget')::numeric, (t ->> 'staff_cost')::numeric, (t ->> 'overhead')::numeric, (t ->> 'own')::numeric, price - (t ->> 'own')::numeric)
  on conflict (version_id) do update set price = excluded.price, budget_client = excluded.budget_client, staff_cost = excluded.staff_cost,
    overhead = excluded.overhead, own_cost = excluded.own_cost, margin = excluded.margin;
end $$;

-- Bring the versions saved so far onto the new rule (keeps each version's price).
update public.version_money vm set
  overhead = (private.version_totals(v.id, v.rates_as_of) ->> 'overhead')::numeric,
  own_cost = (private.version_totals(v.id, v.rates_as_of) ->> 'own')::numeric,
  margin = vm.price - (private.version_totals(v.id, v.rates_as_of) ->> 'own')::numeric
from public.budget_versions v where v.id = vm.version_id;
