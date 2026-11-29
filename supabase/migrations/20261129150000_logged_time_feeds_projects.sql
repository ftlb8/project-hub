-- Logged time feeds the hours worked on a project. For each person and half-month, in this order:
--   1. the person's time log, when they logged that half-month (even if they put nothing on this project);
--   2. hours typed by hand on the project page;
--   3. an estimate for a closed half-month with no log: the person's previous log, same share of their time.
-- Estimates only cover half-months from the tracking start, inside the project's dates, for people who have logged to the project before.
create function private.project_hours(pid uuid) returns table (person_id uuid, period_start date, hours numeric, source text)
language sql stable security definer set search_path = '' as $$
  with pr as (select p.start_date, p.end_date, p.stage from public.projects p where p.id = pid),
  ts as (select private.period_of((s.value #>> '{}')::date) as d from public.settings s where s.key = 'time_tracking_start'),
  logged as (select e.person_id, e.period_start, e.hours from public.time_entries e where e.project_id = pid and e.hours > 0),
  manual as (select a.person_id, a.period_start, a.hours from public.actual_hours a where a.project_id = pid
    and not exists (select 1 from public.time_logs t where t.person_id = a.person_id and t.period_start = a.period_start)),
  pers as (select x as period_start from pr, ts, lateral private.periods(greatest(ts.d, private.period_of(pr.start_date)), least(private.period_of(current_date) - 1, pr.end_date)) x
    where pr.stage in ('active', 'completed')),
  miss as (select p.person_id, s.period_start from (select distinct l.person_id from logged l) p cross join pers s
    where not exists (select 1 from public.time_logs t where t.person_id = p.person_id and t.period_start = s.period_start)
      and not exists (select 1 from manual m where m.person_id = p.person_id and m.period_start = s.period_start)),
  est as (select m.person_id, m.period_start, round(e.hours / nullif(l.tot, 0) * private.period_hours(m.person_id, m.period_start), 2) as hours
    from miss m
    cross join lateral (select t.period_start, (select sum(x.hours) from public.time_entries x where x.person_id = t.person_id and x.period_start = t.period_start) as tot
      from public.time_logs t where t.person_id = m.person_id and t.period_start < m.period_start order by t.period_start desc limit 1) l
    join public.time_entries e on e.person_id = m.person_id and e.period_start = l.period_start and e.project_id = pid and e.hours > 0)
  select l.person_id, l.period_start, l.hours, 'log' from logged l
  union all select m.person_id, m.period_start, m.hours, 'manual' from manual m
  union all select e.person_id, e.period_start, e.hours, 'estimate' from est e where e.hours > 0
$$;
revoke execute on function private.project_hours(uuid) from anon, public;

-- The same rows for the project page, for anyone who can see the project.
create function public.project_hours(p_project uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when private.can_see_project(p_project) then coalesce((select jsonb_agg(jsonb_build_object('person_id', h.person_id, 'period_start', h.period_start, 'hours', h.hours, 'source', h.source))
    from private.project_hours(p_project) h), '[]'::jsonb) else '[]'::jsonb end
$$;
revoke execute on function public.project_hours(uuid) from anon, public;
grant execute on function public.project_hours(uuid) to authenticated;

-- The project summary now reads hours from there instead of only the hand-typed table.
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
            then coalesce((select sum(a.hours) from private.project_hours(pid) a where a.person_id = l.person_id), 0)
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
    'hours', (b ->> 'hours')::numeric, 'hours_estimated', (select coalesce(sum(a.hours), 0) from private.project_hours(pid) a where a.source = 'estimate'), 'actual_hours', aH, 'remaining_hours', rH,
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
