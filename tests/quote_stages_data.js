// Made-up quotes in every stage for tests/team_preview.html, with stand-ins for the database functions of the quote stages.
// It keeps the same rules as the migration, so the screens can be clicked through without a database.
{
  const TD = '2026-12-28', RealDate = Date; // the preview always opens on the same day
  window.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(TD + 'T15:00:00Z'); } static now() { return new RealDate(TD + 'T15:00:00Z').getTime(); } };
  T.clients.push({ id: 'c4', name: 'Alder Bank', type: 'client', created_by: 'a' }, { id: 'c5', name: 'Tidewater Fund', type: 'client', created_by: 'a' });
  Object.assign(T.projects.find(p => p.id === QP), { quote_stage: 'sent', dates_assumed: false });
  const pid = i => 'aaaaaaaa-0000-4000-8000-0000000002' + String(i).padStart(2, '0');
  const Q = [ // code, name, client, stage, quote stage, start, end, assumed, price, hours, closed on, reason, note
    ['P-020', 'Rates Outlook Panel', 'c4', 'quote', 'sent', '2027-02-01', '2027-04-30', true, 34500, [['o', 36], ['b', 84], ['e', 18]]],
    ['P-021', 'Regional Jobs Tracker', 'c5', 'quote', 'draft', '2027-02-01', '2028-01-31', true, 240000, [['o', 480], ['b', 360], ['e', 720]]],
    ['P-022', 'Flood Risk Update', 'c2', 'quote', 'likely', '2027-01-16', '2027-06-30', false, 88000, [['o', 120], ['b', 260]]],
    ['P-023', 'Supplier Stress Test', 'c3', 'quote', 'hold', '2027-03-01', '2027-05-31', false, 52000, [['b', 150], ['e', 90]]],
    ['P-024', 'Question library clean-up', null, 'quote', 'draft', '2027-01-01', '2027-03-31', false, 0, [['e', 100]]],
    ['P-025', 'Harvest Signals', 'c3', 'active', 'likely', '2027-01-01', '2027-06-30', false, 61000, [['o', 90], ['b', 140]], '2026-12-15'],
    ['P-026', 'Transit Demand Study', 'c5', 'lost', 'sent', '2027-01-01', '2027-04-30', false, 47000, [['b', 170]], '2026-12-02', 'funding', 'Asked to be contacted again after their budget is set in April.'],
    ['P-027', 'Credit Cycle Briefing', 'c4', 'lost', 'likely', '2026-10-01', '2026-12-31', false, 39000, [['o', 80]], '2026-10-20', 'price', ''],
    ['P-028', 'Policy Watch Pilot', 'c2', 'lost', 'sent', '2026-09-01', '2026-10-31', false, 18000, [['e', 60]], '2026-08-11', 'price', '']];
  T.quote_events = [{ id: 'ev0', project_id: QP, kind: 'stage', from_stage: 'draft', to_stage: 'sent', reason: '', note: '', changed_by: 'a', changed_at: '2026-12-10T10:00:00Z' }]; let ne = 1;
  const log = (p, kind, a, b, reason, note, at) => T.quote_events.push({ id: 'ev' + (ne++), project_id: p.id, kind, from_stage: a, to_stage: b, reason: reason || '', note: note || '', changed_by: AS, changed_at: at || new Date().toISOString() });
  Q.forEach(([code, name, client_id, stage, quote_stage, start_date, end_date, dates_assumed, price, staff, on, reason, note], i) => {
    const id = pid(i), v = 'qv' + i, p = { id, code, name, type: client_id ? 'client' : 'internal', client_id, stage, quote_stage, dates_assumed, owner_id: 'a', start_date, end_date, description: '', scenario_name: '', won_on: stage === 'active' ? on : null, lost_on: stage === 'lost' ? on : null, created_at: '2026-12-0' + (i % 9 + 1) + 'T00:00:00Z', updated_at: '2026-12-20T00:00:00Z', created_by: 'a', updated_by: 'a' };
    T.projects.push(p); T.budget_versions.push({ id: v, project_id: id, kind: 'quote', is_current: true, is_baseline: false, indirect_pct: .1, created_at: '2026-12-05T10:00:00Z' }); T.version_money.push({ version_id: v, price });
    T.project_money.push({ project_id: id, indirect_pct: .1, adjustment_pct: 0, target_price: price || null, contracted_price: stage === 'active' ? price : null, contract_url: '' });
    staff.forEach(([person_id, hours], j) => T.staff_lines.push({ id: v + 'l' + j, version_id: v, project_id: id, person_id, role_id: null, hours, note: '', manual: false, sort: j, staff_line_periods: [] }));
    if (stage === 'lost') log(p, 'lost', quote_stage, 'lost', reason, note, on + 'T10:00:00Z'); if (stage === 'active') log(p, 'won', quote_stage, 'active', '', '', on + 'T10:00:00Z');
  });
  T.projects.filter(p => p.stage === 'active' && !p.won_on).forEach((p, i) => { p.won_on = i % 2 ? '2026-04-20' : '2026-11-05'; });
  const get = id => T.projects.find(p => p.id === id), stop = m => { throw new Error(m); }, seen = p => T.budget_versions.some(v => v.project_id === p.id);
  const lines = p => { const v = T.budget_versions.find(x => x.project_id === p.id && x.is_current); return v ? T.staff_lines.filter(l => l.version_id === v.id) : []; };
  const per = (a, b) => { const o = []; let y = +a.slice(0, 4), m = +a.slice(5, 7), h = a.slice(8) === '01' ? 0 : 1; for (let i = 0; i < 96; i++) { const s = `${y}-${String(m).padStart(2, '0')}-${h ? '16' : '01'}`; if (s > b) break; o.push(s); if (h) { h = 0; if (++m > 12) { m = 1; y++; } } else h = 1; } return o; };
  const summary = p => { const ls = lines(p), m = T.project_money.find(x => x.project_id === p.id), h = ls.reduce((a, l) => a + +l.hours, 0), int = p.type === 'internal', st = p.stage === 'active' || p.stage === 'completed', price = int ? 0 : +(m.contracted_price ?? m.target_price ?? h * 200), sc = h * 80, oh = int ? 0 : sc * .3, own = sc + oh, bud = h * 187, z = { budget: 0, actual: 0, forecast: 0 };
    return { project_id: p.id, stage: p.stage, internal: int, started: st, hours_assumed: true, current_version: T.budget_versions.find(x => x.project_id === p.id && x.is_current).id, reforecast: false, hours: h, actual_hours: 0, remaining_hours: h, pro: z, markup: z, pass: z, elapsed: 0, consumed: 0, health: null, over: 0,
      lines: ls.map(l => ({ ...l, actual_hours: 0, remaining_hours: l.hours })), versions: T.budget_versions.filter(v => v.project_id === p.id).map(v => ({ ...v, note: v.note || '', by: 'Sample Person', hours: h, budget: bud, price, margin: price - own })),
      price, contracted: st, suggested: bud, budget: int ? sc : bud, staff_price: int ? sc : h * 170, staff_cost: sc, indirect: h * 17, indirect_pct: .1, own, overhead: oh, oh_staff_pct: .3, oh_other_pct: .1,
      base: { price, staff_cost: sc, pro: 0, markup: 0, pass: 0, indirect: 0, overhead: oh, own, margin: price - own }, actual: { staff_cost: 0, staff_price: 0, indirect: 0, overhead: 0, own: 0, cost: 0 }, forecast: { staff_cost: sc, indirect: 0, overhead: oh, own, margin: price - own } }; };
  const first = RPC.projects_overview;
  const change = { // every one is checked the way the database does it
    set_quote_stage: ({ p_project, p_stage }) => { const p = get(p_project), was = T.quote_events.filter(e => e.project_id === p.id).pop(); log(p, 'stage', change.last[p.id] || (was && was.to_stage) || 'draft', p_stage); p.quote_stage = p_stage; change.last[p.id] = p_stage; },
    set_dates_assumed: ({ p_project, p_assumed }) => { get(p_project).dates_assumed = p_assumed; },
    win_quote: a => { const p = get(a.p_project), same = p.start_date === a.p_start && p.end_date === a.p_end; if (p.dates_assumed && same && !a.p_dates_confirmed) stop('The dates of this quote are assumed. Set the real dates before marking it as won');
      log(p, 'won', p.quote_stage, 'active'); Object.assign(p, { start_date: a.p_start, end_date: a.p_end, dates_assumed: false, stage: 'active', won_on: a.p_signed_on || TD }); const m = T.project_money.find(x => x.project_id === p.id); if (p.type === 'client') Object.assign(m, { contracted_price: a.p_signed_price, contract_url: a.p_contract_url || '' }); },
    lose_quote: a => { const p = get(a.p_project); if (!a.p_reason) stop('Choose why the quote was lost'); log(p, 'lost', p.quote_stage, 'lost', a.p_reason, a.p_note); p.stage = 'lost'; p.lost_on = TD; },
    reopen_project: a => { const p = get(a.p_project); if (T.time_entries.some(e => e.project_id === p.id)) stop('Hours are already logged on this project, so it cannot go back to a quote'); log(p, 'reopened', p.stage, p.quote_stage); p.stage = 'quote'; p.won_on = p.lost_on = null; T.project_money.find(x => x.project_id === p.id).contracted_price = null; },
    last: {},
  };
  const base = tot; // totals of the quote in the editor
  Object.assign(RPC, { projects_overview: () => [...first(), ...T.projects.filter(p => p.id !== QP && seen(p)).map(summary).map(cutS)], preview_budget: ({ payload }) => cutT(base(payload)),
    capacity_rows: () => T.projects.filter(p => (p.stage === 'quote' || p.stage === 'active') && seen(p)).flatMap(p => { const pp = per(p.start_date, p.end_date); return lines(p).flatMap(l => pp.map(s => ({ project_id: p.id, stage: p.stage, person_id: l.person_id, role_id: l.role_id, period_start: s, hours: l.hours / pp.length }))); }),
    save_budget: ({ payload: x }) => { const p = get(x.project_id); if (!p) return QP; if (p.start_date !== x.start_date || p.end_date !== x.end_date) p.dates_assumed = false; Object.assign(p, { name: x.name, start_date: x.start_date, end_date: x.end_date, description: x.description }); return p.id; } });
  const make = window.supabase.createClient;
  window.supabase.createClient = () => { const c = make(), rpc = c.rpc; return { ...c, from: n => chain(n), rpc: (n, a) => { if (n === 'last' || !change[n]) return rpc(n, a); try { change[n](a); return Promise.resolve({ data: null, error: null }); } catch (e) { return Promise.resolve({ data: null, error: { message: e.message } }); } } }; };
}
