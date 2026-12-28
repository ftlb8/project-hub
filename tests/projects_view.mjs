// Renders the Projects list and project page against fake data for each access level.
import './owner_cut.js';
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener() {} };
globalThis.window = { addEventListener() {} };
const people = [{ id: 'a', name: 'Ann', role_id: 'r1', access_level: 'admin' }, { id: 'o', name: 'Olu', role_id: 'r1', access_level: 'owner' }, { id: 'q', name: 'Pat', role_id: 'r1', access_level: 'padmin' }, { id: 'b', name: 'Bob', role_id: 'r1', access_level: 'coord' }];
const roles = [{ id: 'r1', name: 'Engineer' }]; let me = people[0], rendered = 0;
const base = (stage, internal) => ({ stage, internal, started: stage === 'active' || stage === 'completed', hours_assumed: true, current_version: 'v', baseline_version: 'v', reforecast: false, hours: 160, actual_hours: 60, remaining_hours: 100,
  pro: { budget: 1000, actual: 400, forecast: 1000 }, markup: { budget: 1000, actual: 0, forecast: 1000 }, pass: { budget: 2000, actual: 0, forecast: 2000 }, elapsed: .47, consumed: .33, health: stage === 'active' ? 'watch' : null,
  lines: [{ id: 'l', person_id: 'b', role_id: null, note: 'does things', hours: 160, manual: false, actual_hours: 60, remaining_hours: 100 }, { id: 'l2', person_id: null, role_id: 'r1', note: '', hours: 10, manual: true, actual_hours: 0, remaining_hours: 10 }],
  versions: [{ id: 'v0', kind: 'quote', note: '', created_at: '2026-11-28T10:00:00Z', is_current: false, is_baseline: false, by: 'Ann', hours: 160 }, { id: 'v', kind: 'original', note: 'n', created_at: '2026-11-28T11:00:00Z', is_current: true, is_baseline: true, by: 'Ann', hours: 160 }] });
const moneyPart = { price: 40000, contracted: true, suggested: 26200, budget: 26200, staff_price: 20000, staff_cost: 9560, indirect: 2200, indirect_pct: .1, own: 15760, overhead: 3068, oh_staff_pct: .3, oh_other_pct: .1, over: .04,
  base: { price: 40000, staff_cost: 9560, pro: 1000, markup: 1000, pass: 2000, indirect: 2200, overhead: 3068, own: 15760, margin: 24240 }, actual: { staff_cost: 3585, staff_price: 7500, indirect: 790, overhead: 1115, own: 4775, cost: 8690 }, forecast: { staff_cost: 9560, indirect: 2200, overhead: 3068, own: 15760, margin: 24240 } };
const projects = ['quote', 'active', 'completed', 'lost'].map((st, i) => ({ id: 'p' + i, name: 'P ' + st, type: i === 3 ? 'internal' : 'client', client_id: 'c1', stage: st, owner_id: 'o', start_date: '2026-10-01', end_date: '2027-01-31', description: 'desc', created_by: 'a', created_at: '2026-11-28T10:00:00Z', updated_by: 'o', updated_at: '2026-11-28T11:00:00Z' }));
const cut = s => ['owner', 'padmin'].includes(me.access_level) ? ownerSummary(s) : s;
const overview = () => projects.map(p => cut({ project_id: p.id, ...base(p.stage, p.type === 'internal'), ...(me.access_level === 'coord' ? {} : moneyPart), lines: base(p.stage).lines.map(l => ({ ...l, ...(me.access_level === 'admin' ? { client_rate: 150, cost_rate: 60 } : {}) })) }));
const OURS = /Our staff cost|Overhead|Our cost to date|Budget at cost|cost rates|\$(9560|3068|15760|24240|3585|1115|4775)\b/; // our cost and the real margin, in words or in the figures above
const chain = data => { const o = { select: () => o, order: () => o, range: () => o, eq: () => o, maybeSingle: () => o, then: f => Promise.resolve({ data, error: null }).then(f) }; return o; };
const tables = { payments: [{ id: 'y1', project_id: 'p1', label: 'On signing', service_amount: 20000, pass_amount: 0, due_date: '2026-10-05', status: 'invoiced', invoiced_on: '2026-10-06' }, { id: 'y2', project_id: 'p1', label: 'Final', service_amount: 18000, pass_amount: 2000, due_date: '2027-02-05', status: 'planned' }],
  actual_hours: [{ project_id: 'p1', person_id: 'b', period_start: '2026-10-01', hours: 22.5 }], staff_lines: [{ person_id: 'b', staff_line_periods: [{ period_start: '2026-10-01', hours: 20 }, { period_start: '2026-10-16', hours: 20 }] }],
  pro_lines: [{ label: 'Pros', forecasters: 1, hours_each: 10, rate: 100, note: 'n' }], cost_lines: [{ category: 'prize', label: '', amount: 2000, treatment: 'pass', note: 'x' }], actual_costs: [{ cost_date: '2026-11-01', label: 'x', amount: 400, type: 'pro' }], project_money: { contract_url: 'https://example.com/c' } };
window.Hub = { sb: { from: t => chain(tables[t] || []), rpc: n => Promise.resolve({ data: n === 'project_hours' ? [] : overview(), error: null }) }, $: s => document.querySelector(s), esc: s => String(s ?? ''), money: n => '$' + Math.round(n), pct: n => Math.round(n * 100) + '%',
  usd: s => s ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '', parseUS: () => null, dlabel: s => s || '–', today: () => '2026-11-28', toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message); }, TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => roles.find(r => r.id === id), P: id => people.find(p => p.id === id), render() { rendered++; }, go() {}, reloadAll: async () => {},
  seesAll: () => ['admin', 'padmin'].includes(me.access_level), isAdmin: () => me.access_level === 'admin', db: { people },
  period: { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0), pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); }, phead: s => '<th>' + s + '</th>' },
  get me() { return me; }, pages: { quotes: {} }, data: { clients: [{ id: 'c1', name: 'Acme' }], projects, coords: [{ project_id: 'p1', person_id: 'b' }] } };
window.Hub.MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
window.Hub.period.endP = s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + '28';
window.Hub.avail = () => 69; window.Hub.activeOn = () => true;
window.Hub.data.clients = [{ id: 'c1', name: 'Acme', type: 'Commercial', created_by: 'a' }, { id: 'c2', name: 'Other Co', type: 'Commercial', created_by: 'a' }];
window.Hub.data.cap = [{ project_id: 'p1', stage: 'active', person_id: 'b', role_id: null, period_start: '2026-11-16', hours: 40 }, { project_id: 'p0', stage: 'quote', person_id: 'b', role_id: null, period_start: '2026-11-16', hours: 50 }, { project_id: 'p0', stage: 'quote', person_id: null, role_id: 'r1', period_start: '2026-12-01', hours: 12 }];
people.forEach(p => { p.weekly_hours = 40; p.project_share = .8; });
tables.client_details = [{ client_id: 'c1', contact: 'Jo', notes: 'n' }];
await import('../web/vsrates.js'); await import('../web/rows.js'); await import('../web/pipeline.js'); await import('../web/projects.js'); await import('../web/clients.js'); await import('../web/planning.js');
let leaks = 0; const leak = s => { leaks++; return ' OUR COST ' + s.match(OURS)[0]; };
const pg = window.Hub.pages, bad = s => /undefined|NaN|\[object|null/.test(s) ? 'BAD ' + s.match(/.{70}(undefined|NaN|\[object|null).{40}/)[0] : 'ok';
for (const who of people) { me = who; await pg.projects.load(); const out = [who.access_level, 'list:' + bad(pg.projects.view())];
  for (const p of projects) { pg.project.view('project-' + p.id); await new Promise(r => setTimeout(r, 20)); const html = ['overview', 'budget', 'delivery', 'money'].map(k => { window.Hub.proj.setTab(k); return pg.project.view('project-' + p.id); }).join('\n'); // every tab of the page
    out.push(p.stage + ':' + bad(html) + (who.access_level === 'coord' && /Margin|Signed price|Invoices and payments|Contract link|\$40000/.test(html) ? ' MONEY' : '') + (who.access_level !== 'admin' && /Cost rate today/.test(html) ? ' RATE' : '') + (['owner', 'padmin'].includes(who.access_level) && OURS.test(html) ? leak(html) : '') + (/Hours worked/.test(html) ? ' [hours grid]' : '') + (/value="22.5"/.test(html) && /plan 20/.test(html) ? ' [filled]' : '')); }
  await pg.clients.load(); await pg.schedule.load(); const cl = pg.clients.view(), c1 = pg.client.view('client-c1'), c2 = pg.client.view('client-c2'), sc = pg.schedule.view(), ca = pg.capacity.view();
  out.push('clients:' + bad(cl) + (/Other Co/.test(cl) ? ' [sees other client]' : '') + (who.access_level === 'coord' && /Contracted|Margin/.test(cl + c1) ? ' MONEY' : ''), 'client:' + bad(c1), 'c2:' + (/Not available/.test(c2) ? 'hidden' : 'shown'), 'schedule:' + bad(sc) + (/\$/.test(sc) ? ' MONEY' : ''), 'capacity:' + bad(ca) + (/\$/.test(ca) ? ' MONEY' : '') + (/130%/.test(ca) ? ' [130% load]' : ''));
  if (['owner', 'padmin'].includes(who.access_level)) { const s = pg.projects.view() + cl + c1; if (OURS.test(s)) out.push(leak(s)); if (!/Price vs client rates/.test(s) || /Margin/.test(s)) { leaks++; out.push('FAIL margin label'); } }
  console.log(out.join(' | ')); }
if (leaks) { console.log('FAIL an owner sees our cost'); process.exit(1); }
// List order: client work first, internal after, each alphabetical (the data has 'P quote' before 'P active').
me = people[0]; await pg.projects.load(); { const v = pg.projects.view(), a = v.indexOf('>P active<'), q = v.indexOf('>P quote<');
  if (!(a > 0 && q > a)) { console.log('FAIL list order: P active should come before P quote', a, q); process.exit(1); } console.log('ok list order is alphabetical'); }
process.exit(0);
