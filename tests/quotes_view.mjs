// Renders the quote screens against fake data to catch broken templates. No network, no database.
import './owner_cut.js';
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', className: '', dataset: {}, style: {}, focus() {}, insertAdjacentHTML() {}, classList: { toggle() {} } });
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener() {}, activeElement: null, body: { appendChild() {} }, createElement: mk };
globalThis.window = { addEventListener() {}, scrollY: 0, scrollX: 0, innerWidth: 1000 }; globalThis.location = { hash: '#quotes' };
const people = [{ id: 'q', name: 'Pat Padmin', role_id: 'r1', access_level: 'padmin', weekly_hours: 40, project_share: .8 }, { id: 'a', name: 'Ann Owner', role_id: 'r1', access_level: 'owner', weekly_hours: 40, project_share: .8 }, { id: 'b', name: 'Bob Coord', role_id: 'r1', access_level: 'coord', weekly_hours: 40, project_share: .8 }];
const roles = [{ id: 'r1', name: 'Engineer', active: true }];
let me = people[0];
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const rpcs = []; let bads = 0;
const chain = data => { const o = { select: () => o, order: () => o, range: () => o, eq: () => o, maybeSingle: () => o, then: (f) => Promise.resolve({ data, error: null }).then(f) }; return o; };
const tables = { clients: [{ id: 'c1', name: 'Acme', type: 'Commercial' }], projects: [{ id: 'p1', name: 'Old quote', type: 'client', client_id: 'c1', stage: 'quote', owner_id: 'a', start_date: '2027-01-01', end_date: '2027-02-28', description: 'd' }],
  project_coordinators: [{ project_id: 'p1', person_id: 'b' }], budget_versions: [{ id: 'v1', project_id: 'p1', kind: 'quote', created_at: '2026-11-28T10:00:00Z', indirect_pct: .1 }], version_money: [{ version_id: 'v1', price: 5000 }] };
globalThis.window.Hub = { sb: { from: t => chain(tables[t] || []), rpc: (n, a) => { rpcs.push(n); if (n === 'capacity_rows') return chain([]); const t = { internal: ((a || {}).payload || {}).type === 'internal', hours: 80, pro: 0, markup: 0, pass: 0, staff_price: 12000, staff_cost: 4000, indirect: 1200, overhead: 1200, budget: 13200, suggested: 13200, price: 14200, own: 5200, margin: 9000, rates_as_of: '2026-11-28' }; return Promise.resolve({ data: ['owner', 'padmin'].includes(me.access_level) ? ownerTotals(t) : t, error: null }); } },
  $: s => document.querySelector(s), esc: s => String(s ?? ''), money: n => '$' + Math.round(n), pct: n => Math.round(n * 100) + '%', MON, dlabel: s => s || '–', usd: s => s || '', parseUS: () => null, today: () => '2026-11-28', toast() {}, fail(w, e) { console.log('FAIL', w, e.message); }, WK: 52 / 24,
  db: { people, roles }, TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => roles.find(r => r.id === id), P: id => people.find(p => p.id === id), avail: p => p.weekly_hours * p.project_share * 52 / 24, activeOn: () => true, isAdmin: () => false, seesAll: () => false, render() {},
  settings: { default_indirect_pct: .1, overhead_staff_pct: .3, overhead_other_pct: .1 }, get me() { return me; }, pages: {}, guard: null, go() {} };
await import('../web/vsrates.js'); await import('../web/rows.js'); await import('../web/quotes.js'); await import('../web/pipeline.js');
const pg = window.Hub.pages.quotes, bad = s => /undefined|NaN|\[object/.test(s) ? 'BAD ' + s.match(/.{60}(undefined|NaN|\[object).{40}/)[0] : 'ok';
await pg.load();
for (const who of people) { me = who; console.log(who.access_level, 'home', bad(pg.view()), /Price/.test(pg.view()) ? 'price shown' : 'no price'); }
console.log('rpcs', rpcs.join(','));
tables.staff_lines = [{ id: 'l1', person_id: 'a', role_id: null, hours: 80, note: 'lead', manual: true, staff_line_periods: [{ period_start: '2027-01-01', hours: 50 }, { period_start: '2027-03-01', hours: 30 }] }, { id: 'l2', person_id: null, role_id: 'r1', hours: 40, note: '', manual: false, staff_line_periods: [] }];
tables.pro_lines = [{ label: 'Pros', forecasters: 2, hours_each: 10, rate: 60, note: 'n' }]; tables.cost_lines = [{ category: 'prize', label: 'Prizes', amount: 500, treatment: 'pass', note: '' }];
tables.payments = [{ label: 'On signing', service_amount: 100, pass_amount: 0, due_date: '2027-01-10' }]; tables.project_money = { indirect_pct: .1, adjustment_pct: .2, target_price: 5000 };
const chain2 = window.Hub.sb.from; window.Hub.sb.from = t => t === 'project_money' ? chain(tables.project_money) : t === 'budget_versions' ? chain(tables.budget_versions[0]) : chain2(t);
for (const who of people) { me = who;
  for (const mode of [null, 'internal', 'revise']) {
    if (mode === 'revise') await pg._draft(tables.projects[0], 'revise'); else pg._draft(null, mode || undefined);
    const html = pg.view(); pg.after(); await new Promise(r => setTimeout(r, 400));
    const sumHtml = els['#b-sum'].innerHTML + els['#b-mar'].innerHTML;
    console.log(who.access_level, mode || 'new', bad(html), bad(sumHtml), who.access_level === 'coord' && /Suggested price|Margin<|Indirect %|Payment schedule|Price to quote/.test(html + sumHtml) ? 'MONEY LEAK' : '', mode === 'revise' ? (/outside the project dates/.test(els['#b-m-0'].innerHTML) ? 'outside-hours flagged' : 'NO outside flag') : '');
    // an owner sees the price against client rates (14,200 against 13,200), nothing called a margin, never our cost
    if (['owner', 'padmin'].includes(who.access_level)) { const s = html + sumHtml, okk = !/Our staff cost|Overhead|Staff time at cost|\$(4000|5200|9000)\b/.test(s) && (mode === 'internal' || (/Price vs client rates<\/dt><dd>8% above · \$1000/.test(s) && !/Margin/.test(s))); if (!okk) bads++; console.log(okk ? 'ok' : 'FAIL', 'owner sees no cost of ours', mode || 'new'); }
  } }
// Kind and client: open while it is a quote for people who set the price, locked for coordinators and once won.
const lock = h => ['b-type', 'b-client'].map(k => /disabled/.test(h.match(new RegExp(`<select id="${k}"[^>]*>`))[0]) ? 'locked' : 'open').join('/');
const want = [['a', 'revise', 'open/open'], ['b', 'revise', 'locked/locked'], ['a', 'reforecast', 'locked/locked'], ['a', 'correct', 'locked/locked']];
for (const [id, mode, exp] of want) { me = people.find(p => p.id === id); await pg._draft(tables.projects[0], mode); const got = lock(pg.view()); if (got !== exp) bads++; console.log(got === exp ? 'ok' : 'FAIL', 'kind/client', me.access_level, mode, got); }
console.log('rpcs', [...new Set(rpcs)].join(','));
{ const { vsRates } = window.Hub.vs, m = n => '$' + n; const got = [vsRates(0, 100, m), vsRates(10, 110, m), vsRates(-20, 80), vsRates(1, 1001), vsRates(50, 50, m)].join('|'), okk = got === 'At client rates|10% above · $10|20% below|under 1% above|above · $50'; if (!okk) bads++; console.log(okk ? 'ok' : 'FAIL', 'price vs client rates wording', okk ? '' : got); }
process.exit(bads ? 1 : 0);
