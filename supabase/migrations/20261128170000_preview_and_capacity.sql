-- Live totals for the quote editor, and planned hours for capacity.
-- Totals are worked out in the database so that rates never reach the browser of someone who may not see them.

-- Planned hours by person and half-month, from the current budget of every open quote and active project.
create function public.capacity_rows() returns table (project_id uuid, stage public.project_stage, person_id uuid, role_id uuid, period_start date, hours numeric)
language sql stable security definer set search_path = '' as $$
  select l.project_id, p.stage, l.person_id, l.role_id, sp.period_start, sp.hours
  from public.budget_versions v
  join public.projects p on p.id = v.project_id and p.stage in ('quote', 'active')
  join public.staff_lines l on l.version_id = v.id
  join public.staff_line_periods sp on sp.line_id = l.id
  where v.is_current and private.is_member()
$$;

-- Totals of a quote that is being edited and is not saved yet. Returns only what the caller's level may see.
create function public.preview_budget(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := private.me(); money boolean := private.sees_money();
  mode text := coalesce(payload ->> 'mode', 'new'); pid uuid := nullif(payload ->> 'project_id', '')::uuid;
  ptype public.project_type := coalesce(nullif(payload ->> 'type', ''), 'client')::public.project_type;
  p public.projects; m public.project_money; asof date := current_date; s jsonb; h numeric;
  hrs numeric := 0; sc numeric := 0; sp numeric := 0; pro numeric := 0; mk numeric := 0; pass numeric := 0;
  ind numeric; adj numeric := 0; indirect numeric; cost numeric; suggested numeric; price numeric; own numeric; base jsonb;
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
  own := sc + pro + mk + indirect + pass;
  price := case when ptype = 'internal' then 0
                when p.id is not null and p.stage <> 'quote' then coalesce(m.contracted_price, 0)
                else coalesce(nullif(payload ->> 'target_price', '')::numeric, suggested) end;
  return base || jsonb_build_object('staff_price', round(sp, 2), 'staff_cost', round(sc, 2), 'indirect', round(indirect, 2),
    'budget', round(cost, 2), 'suggested', round(suggested, 2), 'price', round(price, 2), 'own', round(own, 2), 'margin', round(price - own, 2));
end $$;

revoke execute on function public.capacity_rows() from anon, public;
revoke execute on function public.preview_budget(jsonb) from anon, public;
grant execute on function public.capacity_rows() to authenticated;
grant execute on function public.preview_budget(jsonb) to authenticated;
