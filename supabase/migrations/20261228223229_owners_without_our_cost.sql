-- Project owners and project admins no longer see what the work costs us. They keep the price, the pricing adjustment and a margin on the
-- projects they can see, but that margin is now the price minus the budget at client rates. Our staff cost, overhead, total cost and
-- the real margin are for admins only, and are cut here, in the database.
-- Internal projects have no client rates (their budget is our cost), so they are shown in hours and non-staff costs.
-- Coordinators and admins get exactly what they got before.

create function private.sees_cost() returns boolean language sql stable security definer set search_path = '' as $$
  select private.level() = 'admin'
$$;
revoke execute on function private.sees_cost() from public, anon;
grant execute on function private.sees_cost() to authenticated, service_role;

-- A project admin picked in Settings sees a total cost and a margin worked out from an estimate: staff cost is taken as one
-- fixed share of client rates. Client rates go by role, so senior work costs more than junior work, but the figure says
-- nothing about what any one person costs. The share is typed in by an admin and never follows the pay records by itself:
-- if it did, its moves could give a person's pay away. Not picked, or no share set: no cost at all.
create function private.cost_share() returns numeric language sql stable security definer set search_path = '' as $$
  select case when private.level() = 'padmin'
    and exists (select 1 from public.settings v where v.key = 'estimated_cost_viewer' and v.value #>> '{}' = private.me()::text)
    then (select nullif((r.value #>> '{}')::numeric, 0) from public.settings r where r.key = 'estimated_cost_share') end
$$;
revoke execute on function private.cost_share() from public, anon, authenticated;
-- Totals of a quote with everything that shows our cost taken out.
create function private.without_cost(t jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when not t ? 'budget' then t
    when coalesce((t ->> 'internal')::boolean, false) then t - array['at_rates','staff_price','staff_cost','indirect','budget','suggested','price','overhead','oh_staff_pct','oh_other_pct','own','margin']
    else (t - array['at_rates','staff_cost','overhead','oh_staff_pct','oh_other_pct','own'])
      || jsonb_build_object('margin', (t ->> 'price')::numeric - (t ->> 'budget')::numeric) end
$$;
revoke execute on function private.without_cost(jsonb) from public, anon, authenticated;
-- The totals of a quote or a saved budget again, with staff cost as that share of the hours at client rates. An internal
-- project's staff_price is its real cost, so its value at client rates travels inside the database as at_rates.
create function private.at_cost_share(t jsonb, share numeric, internal boolean, ohs numeric, oho numeric) returns jsonb language sql immutable set search_path = '' as $$
  select case when not t ? 'budget' then t when x.sc is null then private.without_cost(t) else (t - 'at_rates') || jsonb_build_object('staff_cost', round(x.sc, 2), 'overhead', round(x.oh, 2), 'own', round(x.sc + x.oth + x.oh + x.pass, 2))
      || case when internal then jsonb_build_object('staff_price', round(x.sc, 2), 'budget', round(x.sc + x.oth + x.pass, 2), 'suggested', round(x.sc + x.oth + x.pass, 2)) else '{}'::jsonb end
      || case when t ? 'price' then jsonb_build_object('margin', round((t ->> 'price')::numeric - (x.sc + x.oth + x.oh + x.pass), 2), 'estimated_cost', true) else '{}'::jsonb end end
  from (select y.*, case when internal then 0 else y.sc * coalesce(ohs, 0) + y.oth * coalesce(oho, 0) end as oh from (
    select coalesce((t ->> 'at_rates')::numeric, case when not internal then (t ->> 'staff_price')::numeric end) * share as sc, (t ->> 'pro')::numeric + (t ->> 'markup')::numeric as oth, (t ->> 'pass')::numeric as pass) y) x
$$;
revoke execute on function private.at_cost_share(jsonb, numeric, boolean, numeric, numeric) from public, anon, authenticated;

-- What the caller may see of the full totals of a quote: all of it, the estimate, or no cost.
create function private.cut_totals(t jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when private.sees_cost() then t - 'at_rates'
    when private.cost_share() is not null then private.at_cost_share(t, private.cost_share(), coalesce((t ->> 'internal')::boolean, false), (t ->> 'oh_staff_pct')::numeric, (t ->> 'oh_other_pct')::numeric)
    else private.without_cost(t) end
$$;
revoke execute on function private.cut_totals(jsonb) from public, anon, authenticated;

-- The hours of a saved budget at client rates, also for an internal project.
create function private.at_rates(vid uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('at_rates', coalesce(sum(l.hours * private.line_price(l.person_id, l.role_id)), 0)) from public.staff_lines l where l.version_id = vid
$$;
revoke execute on function private.at_rates(uuid) from public, anon, authenticated;

-- 1. The quote editor. The full totals stay inside the database; what is sent out is cut to the caller's level.
create function private.budget_preview(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.me(); money boolean := private.sees_money();
  mode text := coalesce(payload ->> 'mode', 'new'); pid uuid := nullif(payload ->> 'project_id', '')::uuid;
  ptype public.project_type := coalesce(nullif(payload ->> 'type', ''), 'client')::public.project_type;
  p public.projects; m public.project_money; asof date := current_date; s jsonb; h numeric;
  hrs numeric := 0; sc numeric := 0; sp numeric := 0; spr numeric; pro numeric := 0; mk numeric := 0; pass numeric := 0;
  ind numeric; adj numeric := 0; indirect numeric; cost numeric; suggested numeric; price numeric; own numeric; base jsonb; ohs numeric; oho numeric; overhead numeric;
begin
  if me is null then raise exception 'You are not signed in, or you have no access'; end if;
  if pid is not null then
    select * into p from public.projects where id = pid;
    if not found or not private.can_see_project(pid) then raise exception 'Project not found'; end if;
    select * into m from public.project_money where project_id = pid;
    -- a kind that is being changed on an open quote shows in the totals before it is saved
    if not (mode = 'revise' and p.stage = 'quote' and money and payload ? 'type') then ptype := p.type; end if;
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

  spr := sp;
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
  return base || jsonb_build_object('internal', ptype = 'internal', 'at_rates', round(spr, 2), 'staff_price', round(sp, 2), 'staff_cost', round(sc, 2), 'indirect', round(indirect, 2),
    'budget', round(cost, 2), 'suggested', round(suggested, 2), 'price', round(price, 2), 'overhead', round(overhead, 2), 'oh_staff_pct', ohs, 'oh_other_pct', oho, 'own', round(own, 2), 'margin', round(price - own, 2));
end $$;
revoke execute on function private.budget_preview(jsonb) from public, anon, authenticated;
create or replace function public.preview_budget(payload jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select private.cut_totals(private.budget_preview(payload))
$$;

-- 2. Scenarios. The frozen totals are always saved whole, whoever wins or loses the quote.
create or replace function private.freeze_scenarios() returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; t jsonb;
begin
  if private.me() is null or not private.sees_money() then return new; end if;   -- nothing to work the totals out with
  for s in select q.id, q.scope, m.money from public.quote_scenarios q join public.quote_scenario_money m on m.scenario_id = q.id where q.project_id = old.id loop
    t := private.budget_preview(s.scope || s.money || jsonb_build_object('mode', 'revise', 'project_id', old.id));
    update public.quote_scenario_money set frozen = t where scenario_id = s.id;
  end loop;
  return new;
end $$;
create or replace function public.scenario_totals(p_project uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      when private.sees_cost() then coalesce(s.frozen, '{}'::jsonb) - 'at_rates'
      when money then private.cut_totals(coalesce(s.frozen, '{}'::jsonb) || jsonb_build_object('internal', p.type = 'internal'))
      else coalesce(s.frozen, '{}'::jsonb) - array['at_rates','staff_price','staff_cost','indirect','budget','suggested','price','overhead','oh_staff_pct','oh_other_pct','own','margin'] end);
  end loop;
  return out;
end $$;

-- 3. The project page, the lists, and the client and programme pages.
create or replace function private.summary(pid uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.projects; m public.project_money; cur public.budget_versions; bas public.budget_versions;
  lvl public.access_level := private.level(); money boolean := private.sees_money(); costs boolean := private.sees_cost(); av numeric := private.cost_share();
  internal boolean; fin boolean; started boolean; assumed boolean := false; ind numeric; asof date; tper date := private.period_of(current_date);
  b jsonb; bb jsonb; lines jsonb; versions jsonb; o jsonb; health text;
  aH numeric := 0; actSC numeric := 0; aSP numeric := 0; rH numeric := 0; rSC numeric := 0; rSP numeric := 0;
  aPro numeric := 0; aMk numeric := 0; aPass numeric := 0; fPro numeric; fMk numeric; fPass numeric;
  aInd numeric; fInd numeric; aOwn numeric; fOwn numeric; aCost numeric; fStaff numeric; price numeric; elapsed numeric := 0; over numeric := 0;
  watch numeric; risk numeric; ohs numeric; oho numeric; aOH numeric; fOH numeric; fSP numeric; fCost numeric; used numeric;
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

  if av is not null then b := private.at_cost_share(b || private.at_rates(cur.id), av, internal, ohs, oho); bb := private.at_cost_share(bb || private.at_rates(coalesce(bas.id, cur.id)), av, internal, case when internal then 0 else coalesce(bas.oh_staff_pct, ohs) end, case when internal then 0 else coalesce(bas.oh_other_pct, oho) end); end if;

  if started then
    assumed := not exists (select 1 from private.project_hours(pid) a);
    if assumed then
      -- no time sheet data yet: past half-months are taken to have run to plan
      select coalesce(sum(sp.hours), 0), coalesce(sum(sp.hours * private.line_cost(l.person_id, l.role_id, sp.period_start)), 0), coalesce(sum(sp.hours * private.line_price(l.person_id, l.role_id)), 0)
        into aH, actSC, aSP from public.staff_lines l join public.staff_line_periods sp on sp.line_id = l.id
        where l.version_id = cur.id and (fin or sp.period_start < tper);
    else
      select coalesce(sum(a.hours), 0), coalesce(sum(a.hours * private.cost_rate(a.person_id, a.period_start)), 0), coalesce(sum(a.hours * private.line_price(a.person_id, null)), 0)
        into aH, actSC, aSP from private.project_hours(pid) a;
    end if;
    if not fin then
      select coalesce(sum(sp.hours), 0), coalesce(sum(sp.hours * private.line_cost(l.person_id, l.role_id, current_date)), 0), coalesce(sum(sp.hours * private.line_price(l.person_id, l.role_id)), 0)
        into rH, rSC, rSP from public.staff_lines l join public.staff_line_periods sp on sp.line_id = l.id
        where l.version_id = cur.id and sp.period_start >= tper;
    end if;
    select coalesce(sum(amount) filter (where type = 'pro'), 0), coalesce(sum(amount) filter (where type = 'markup'), 0), coalesce(sum(amount) filter (where type = 'pass'), 0)
      into aPro, aMk, aPass from public.actual_costs where project_id = pid;
    if av is not null then actSC := aSP * av; rSC := rSP * av; end if;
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
  used := case when (b ->> 'budget')::numeric > 0 then round(aCost / (b ->> 'budget')::numeric, 4) else 0 end;
  fSP := case when started then aSP + rSP else (b ->> 'staff_price')::numeric end;
  fCost := fSP + fPro + fMk + fInd + fPass;
  if money and not costs and av is null then
    -- progress and health must not follow what the work costs us, or that cost could be worked out from them:
    -- client projects are measured at client rates, internal ones by hours
    over := 0;
    if internal then
      used := case when (b ->> 'hours')::numeric > 0 then round(aH / (b ->> 'hours')::numeric, 4) else 0 end;
      if started and (bb ->> 'hours')::numeric > 0 then over := (aH + rH) / (bb ->> 'hours')::numeric - 1; end if;
    elsif started and (bb ->> 'budget')::numeric > 0 then over := fCost / (bb ->> 'budget')::numeric - 1; end if;
  end if;
  select coalesce((select (value #>> '{}')::numeric from public.settings where key = 'health_watch_pct'), 0.03),
         coalesce((select (value #>> '{}')::numeric from public.settings where key = 'health_risk_pct'), 0.08) into watch, risk;
  health := case when p.stage <> 'active' then null when over > risk then 'risk' when over > watch then 'watch' else 'ok' end;

  select coalesce(jsonb_agg(x.j order by x.sort), '[]'::jsonb) into lines from (
    select l.sort, jsonb_build_object('id', l.id, 'person_id', l.person_id, 'role_id', l.role_id, 'note', l.note, 'hours', l.hours, 'manual', l.manual,
        'actual_hours', case when not started then 0
          when assumed then coalesce((select sum(sp.hours) from public.staff_line_periods sp where sp.line_id = l.id and (fin or sp.period_start < tper)), 0)
          when l.person_id is not null and row_number() over (partition by l.person_id order by l.sort) = 1
            then coalesce((select sum(a.hours) from private.project_hours(pid) a where a.person_id = l.person_id), 0)
          else 0 end,
        'remaining_hours', case when started and not fin then coalesce((select sum(sp.hours) from public.staff_line_periods sp where sp.line_id = l.id and sp.period_start >= tper), 0) when started then 0 else l.hours end)
      || case when private.sees_rates() and not internal then jsonb_build_object('client_rate', private.line_price(l.person_id, l.role_id)) else '{}'::jsonb end
      || case when lvl = 'admin' then jsonb_build_object('cost_rate', round(private.line_cost(l.person_id, l.role_id, current_date), 2)) else '{}'::jsonb end as j
    from public.staff_lines l where l.version_id = cur.id) x;

  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'note', v.note, 'created_at', v.created_at, 'is_current', v.is_current, 'is_baseline', v.is_baseline,
        'by', (select pe.name from public.people pe where pe.id = v.created_by),
        'hours', (select coalesce(sum(l.hours), 0) from public.staff_lines l where l.version_id = v.id))
      || case when av is not null then (select jsonb_build_object('budget', (z.t ->> 'budget')::numeric, 'price', vm.price, 'margin', vm.price - (z.t ->> 'own')::numeric)
             from public.version_money vm, lateral (select private.at_cost_share(private.version_totals(v.id, v.rates_as_of) || private.at_rates(v.id), av, internal, v.oh_staff_pct, v.oh_other_pct) as t) z where vm.version_id = v.id)
           when costs then coalesce((select jsonb_build_object('budget', vm.budget_client, 'price', vm.price, 'margin', vm.margin) from public.version_money vm where vm.version_id = v.id), '{}'::jsonb)
           -- a version saved while the project was internal holds its budget at our cost, also after it became a client project
           when money and not internal then coalesce((select jsonb_build_object('budget', vm.budget_client, 'price', vm.price, 'margin', vm.price - vm.budget_client)
             from public.version_money vm where vm.version_id = v.id and not (vm.staff_cost > 0 and vm.budget_client = vm.own_cost)), '{}'::jsonb)
           else '{}'::jsonb end
      order by v.created_at), '[]'::jsonb) into versions
  from public.budget_versions v where v.project_id = pid;

  o := jsonb_build_object('project_id', pid, 'stage', p.stage, 'internal', internal, 'started', started, 'hours_assumed', assumed,
    'current_version', cur.id, 'baseline_version', bas.id, 'reforecast', started and bas.id is not null and bas.id <> cur.id,
    'hours', (b ->> 'hours')::numeric, 'hours_estimated', (select coalesce(sum(a.hours), 0) from private.project_hours(pid) a where a.source = 'estimate'), 'actual_hours', aH, 'remaining_hours', rH,
    'pro', jsonb_build_object('budget', (b ->> 'pro')::numeric, 'actual', aPro, 'forecast', fPro),
    'markup', jsonb_build_object('budget', (b ->> 'markup')::numeric, 'actual', aMk, 'forecast', fMk),
    'pass', jsonb_build_object('budget', (b ->> 'pass')::numeric, 'actual', aPass, 'forecast', fPass),
    'elapsed', elapsed, 'consumed', used,
    'health', health, 'lines', lines, 'versions', versions);
  if not money then return o; end if;
  if not costs and av is null then
    if internal then return o || jsonb_build_object('price', 0, 'contracted', false, 'over', round(over, 4)); end if;   -- its budget is our cost: hours only
    return o || jsonb_build_object('price', price, 'contracted', m.contracted_price is not null, 'suggested', (b ->> 'suggested')::numeric, 'budget', (b ->> 'budget')::numeric,
      'staff_price', (b ->> 'staff_price')::numeric, 'indirect', (b ->> 'indirect')::numeric, 'indirect_pct', ind, 'over', round(over, 4),
      'base', jsonb_build_object('price', price, 'staff_price', (bb ->> 'staff_price')::numeric, 'pro', (bb ->> 'pro')::numeric, 'markup', (bb ->> 'markup')::numeric,
        'pass', (bb ->> 'pass')::numeric, 'indirect', (bb ->> 'indirect')::numeric, 'cost', (bb ->> 'budget')::numeric, 'margin', price - (bb ->> 'budget')::numeric),
      'actual', jsonb_build_object('staff_price', round(aSP, 2), 'indirect', round(aInd, 2), 'cost', round(aCost, 2)),
      'forecast', jsonb_build_object('staff_price', round(fSP, 2), 'indirect', round(fInd, 2), 'cost', round(fCost, 2), 'margin', round(price - fCost, 2)));
  end if;
  return o || case when av is not null then '{"estimated_cost": true}'::jsonb else '{}'::jsonb end || jsonb_build_object('price', price, 'contracted', m.contracted_price is not null, 'suggested', (b ->> 'suggested')::numeric, 'budget', (b ->> 'budget')::numeric,
    'staff_price', (b ->> 'staff_price')::numeric, 'staff_cost', (b ->> 'staff_cost')::numeric, 'indirect', (b ->> 'indirect')::numeric, 'indirect_pct', ind,
    'own', (b ->> 'own')::numeric, 'overhead', (b ->> 'overhead')::numeric, 'oh_staff_pct', ohs, 'oh_other_pct', oho, 'over', round(over, 4),
    'base', jsonb_build_object('price', price, 'staff_cost', (bb ->> 'staff_cost')::numeric, 'pro', (bb ->> 'pro')::numeric, 'markup', (bb ->> 'markup')::numeric,
      'pass', (bb ->> 'pass')::numeric, 'indirect', (bb ->> 'indirect')::numeric, 'overhead', (bb ->> 'overhead')::numeric, 'own', (bb ->> 'own')::numeric, 'margin', price - (bb ->> 'own')::numeric),
    'actual', jsonb_build_object('staff_cost', round(actSC, 2), 'staff_price', round(aSP, 2), 'indirect', round(aInd, 2), 'overhead', round(aOH, 2), 'own', round(aOwn, 2), 'cost', round(aCost, 2)),
    'forecast', jsonb_build_object('staff_cost', round(fStaff, 2), 'indirect', round(fInd, 2), 'overhead', round(fOH, 2), 'own', round(fOwn, 2), 'margin', round(price - fOwn, 2)));
end $$;

-- 4. The tables behind them. Row rules cannot hide a column, so the cost columns are closed to every signed-in account;
--    admins get them through the functions above. The app reads only the columns granted here.
revoke select on public.version_money, public.quote_scenario_money from authenticated;
grant select (version_id, price) on public.version_money to authenticated;
grant select (scenario_id, money) on public.quote_scenario_money to authenticated;

-- 5. The app: the picked person's own row says so, and an admin gets a figure to start the share from.
create or replace function public.people_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
      (to_jsonb(p) - 'access_level' - 'is_super')
      || jsonb_build_object('has_access', p.access_level <> 'none', 'can_own', p.access_level in ('admin', 'padmin', 'owner'),
                            'can_coordinate', p.access_level in ('admin', 'padmin', 'owner', 'coord'))
      || case when private.is_admin() or p.id = private.me() then jsonb_build_object('access_level', p.access_level) else '{}'::jsonb end
      || case when private.is_admin() then jsonb_build_object('is_super', p.is_super) else '{}'::jsonb end
      || case when p.id = private.me() and private.cost_share() is not null then jsonb_build_object('estimated_cost', true) else '{}'::jsonb end
      order by p.name), '[]'::jsonb)
  from public.people p
  where (private.is_member() and (not p.is_test or private.is_admin() or p.id = private.me()))
     or (private.can_log() and p.id = private.me())
$$;
-- The real cost of the hours planned on open quotes and signed client projects, as a share of client rates. Admins only.
create function public.cost_share_now() returns numeric language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Only an admin can see this'; end if;
  return (select round(sum(l.hours * private.line_cost(l.person_id, l.role_id, current_date)) / nullif(sum(l.hours * private.line_price(l.person_id, l.role_id)), 0), 4)
    from public.projects p join public.budget_versions v on v.project_id = p.id and v.is_current join public.staff_lines l on l.version_id = v.id
    where p.type = 'client' and p.stage in ('quote', 'active', 'completed'));
end $$;
revoke execute on function public.cost_share_now() from public, anon;
grant execute on function public.cost_share_now() to authenticated;
