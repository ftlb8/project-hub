-- The kind (client or internal) and the client of a project can be changed while it is an open quote.
-- Only people who may set the price can do it. A won, completed or lost project keeps both.
-- Client to internal removes the client, target price, adjustment and payment schedule, in every scenario; hours and costs stay.
-- Internal to client needs a client and starts from the default indirect percentage.

create or replace function public.save_budget(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.me(); money boolean := private.sees_money();
  mode text := payload ->> 'mode'; pid uuid := nullif(payload ->> 'project_id', '')::uuid;
  d1 date := (payload ->> 'start_date')::date; d2 date := (payload ->> 'end_date')::date;
  ptype public.project_type := coalesce(nullif(payload ->> 'type', ''), 'client')::public.project_type;
  p public.projects; cid uuid; vid uuid; knd public.version_kind; asof date := current_date;
  cur boolean := true; base boolean := false; ind numeric; ohs numeric; oho numeric;
  was public.project_type; ntype public.project_type; ncid uuid; fo uuid; dflt numeric;
begin
  if me is null or not private.is_member() then raise exception 'You are not signed in, or you have no access'; end if;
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
    -- the kind and the client can change while the project is an open quote, by someone who may set its price; after that they are fixed
    was := p.type; ntype := p.type; ncid := p.client_id;
    if mode = 'revise' and money and payload ? 'type' then
      ntype := ptype;
      if ntype = 'internal' then
        if was = 'client' then ncid := null; end if;
      else
        ncid := coalesce(nullif(payload ->> 'client_id', '')::uuid, case when coalesce(trim(payload ->> 'new_client_name'), '') = '' then p.client_id end);
        if ncid is null then
          if coalesce(trim(payload ->> 'new_client_name'), '') = '' then raise exception 'Choose a client first'; end if;
          insert into public.clients (name, created_by) values (trim(payload ->> 'new_client_name'), me) returning id into ncid;
          insert into public.client_details (client_id) values (ncid);
        end if;
      end if;
    end if;
    fo := case when payload ? 'follow_on_of' then nullif(payload ->> 'follow_on_of', '')::uuid else p.follow_on_of end;
    -- a follow-on belongs to the same client, so the link goes when the client does
    if (ntype, ncid) is distinct from (p.type, p.client_id)
       and (ntype = 'internal' or not exists (select 1 from public.projects x where x.id = fo and x.client_id = ncid)) then fo := null; end if;
    update public.projects set name = trim(payload ->> 'name'), type = ntype, client_id = ncid, start_date = d1, end_date = d2,
      description = coalesce(payload ->> 'description', description),
      owner_id = case when money then coalesce(nullif(payload ->> 'owner_id', '')::uuid, owner_id) else owner_id end,
      follow_on_of = fo
    where id = pid returning * into p;
    if was = 'client' and p.type = 'internal' then
      -- an internal project has no price: the pricing side goes, in the quote and in its other scenarios
      update public.project_money set indirect_pct = 0, adjustment_pct = 0, target_price = null where project_id = pid;
      delete from public.payments where project_id = pid;
      update public.quote_scenario_money set money = jsonb_build_object('indirect_pct', '0', 'adjustment_pct', '0', 'target_price', '', 'payments', '[]'::jsonb)
        where scenario_id in (select s.id from public.quote_scenarios s where s.project_id = pid);
    elsif was = 'internal' and p.type = 'client' then
      -- it had no indirect, so it starts from the default unless the form sends another figure
      dflt := private.setting('default_indirect_pct', 0.10);
      update public.project_money set indirect_pct = dflt where project_id = pid;
      update public.quote_scenario_money sm set money = sm.money || jsonb_build_object('indirect_pct', dflt::text)
        where sm.scenario_id in (select s.id from public.quote_scenarios s where s.project_id = pid);
    end if;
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
