-- Admin corrections to someone else's time keep the value the person entered.
-- Every change to a time entry is also written to the change log.

create or replace function public.save_time(p_period date, p_unit public.time_unit, p_entries jsonb, p_person uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); who uuid := coalesce(p_person, me); expected numeric; tot numeric; e jsonb; v numeric; pj uuid; ct uuid;
  correcting boolean; old jsonb; prev jsonb; orig numeric; old_unit public.time_unit;
begin
  if me is null then raise exception 'You are not signed in, or you have no access'; end if;
  if who <> me and not private.is_admin() then raise exception 'Only an admin can change someone else''s time'; end if;
  if p_period is null or extract(day from p_period) not in (1, 16) then raise exception 'A period starts on the 1st or the 16th'; end if;
  if p_period > private.period_of(current_date) then raise exception 'That period has not started yet'; end if;
  select coalesce(sum((x ->> 'value')::numeric), 0) into tot from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) x where coalesce(nullif(x ->> 'value', '')::numeric, 0) > 0;
  if tot <= 0 then raise exception 'Enter the time before saving'; end if;
  if p_unit = 'percent' and abs(tot - 100) > 0.01 then raise exception 'Percentages must add up to 100. They add up to %', tot; end if;
  if p_unit = 'hours' and tot > 300 then raise exception '% hours is more than a half-month can hold', tot; end if;
  correcting := who <> me;
  select unit into old_unit from public.time_logs where person_id = who and period_start = p_period;
  if correcting and old_unit is not null and old_unit <> p_unit then raise exception 'A correction must use the unit the person logged in'; end if;
  -- what was there before, by target: the value, and the original value if it was already corrected
  select coalesce(jsonb_object_agg(coalesce(t.project_id, t.category_id)::text, jsonb_build_object('v', t.value, 'o', t.original_value, 'c', t.corrected_by is not null)), '{}'::jsonb)
    into old from public.time_entries t where t.person_id = who and t.period_start = p_period;
  expected := private.period_hours(who, p_period);
  insert into public.time_logs (person_id, period_start, unit, expected_hours, updated_by) values (who, p_period, p_unit, expected, me)
    on conflict (person_id, period_start) do update set unit = excluded.unit, expected_hours = excluded.expected_hours, updated_at = now(), updated_by = me;
  delete from public.time_entries where person_id = who and period_start = p_period;
  for e in select * from jsonb_array_elements(p_entries) loop
    v := coalesce(nullif(e ->> 'value', '')::numeric, 0);
    pj := nullif(e ->> 'project_id', '')::uuid; ct := nullif(e ->> 'category_id', '')::uuid;
    if (pj is null) = (ct is null) then if v <= 0 then continue; end if; raise exception 'Each line needs a project or a category'; end if;
    prev := old -> (coalesce(pj, ct)::text);
    -- the value the person themselves entered: kept through repeated corrections; 0 when the admin adds a line
    orig := case when not correcting then null when prev is null then 0 when (prev ->> 'c')::boolean then (prev ->> 'o')::numeric else (prev ->> 'v')::numeric end;
    if v <= 0 and not (correcting and coalesce(orig, 0) > 0) then continue; end if;
    if correcting and orig is not distinct from v then orig := null; end if;   -- back to what the person entered: no longer a correction
    insert into public.time_entries (person_id, period_start, project_id, category_id, value, hours, original_value, corrected_by, corrected_at)
    values (who, p_period, pj, ct, v, case when p_unit = 'percent' then round(v / 100 * expected, 2) else v end,
            orig, case when orig is not null then me end, case when orig is not null then now() end);
  end loop;
  -- a line the person had that the admin left out stays as a zero line, so the original is not lost
  if correcting then
    insert into public.time_entries (person_id, period_start, project_id, category_id, value, hours, original_value, corrected_by, corrected_at)
    select who, p_period, case when exists (select 1 from public.projects p where p.id = k.key::uuid) then k.key::uuid end,
           case when exists (select 1 from public.time_categories c where c.id = k.key::uuid) then k.key::uuid end,
           0, 0, case when (k.value ->> 'c')::boolean then (k.value ->> 'o')::numeric else (k.value ->> 'v')::numeric end, me, now()
    from jsonb_each(old) k
    where not exists (select 1 from public.time_entries t where t.person_id = who and t.period_start = p_period and coalesce(t.project_id, t.category_id) = k.key::uuid)
      and coalesce(case when (k.value ->> 'c')::boolean then (k.value ->> 'o')::numeric else (k.value ->> 'v')::numeric end, 0) > 0;
  end if;
end $$;

-- zero lines exist only as the trace of a correction
alter table public.time_entries drop constraint time_entries_value_check;
alter table public.time_entries add constraint time_entries_value_check check (value > 0 or (value = 0 and original_value is not null));

create trigger audit after insert or update or delete on public.time_entries for each row execute function private.audit();
