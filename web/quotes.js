// Quotes: the list of open quotes and the quote editor.
// Totals come from the database (preview_budget), so rates never reach a browser that may not see them.
const H = window.Hub, { sb, $, esc, money, pct, MON, dlabel, usd, parseUS, today, toast, fail, WK } = H;
const { VS, VS_NOTE, vsRates, AVG_NOTE } = H.vs;

/* ---------- state ---------- */
const q = { clients: [], programmes: [], projects: [], coords: [], cap: [], versions: [], vmoney: {}, scenarios: [], smoney: {} };
H.data = q;
H.period = { pi: (...a) => pi(...a), pOf: (...a) => pOf(...a), endP: (...a) => endP(...a), phead: (...a) => phead(...a) };
let draft = null, leave = null, cal = null, totals = null, timer = null, seq = 0, saving = false, stot = null; // stot: totals of every scenario of the quote that is open

const seesMoney = () => H.me.access_level !== 'coord';
const seesCost = () => H.seesCost(); // what the work costs us and the real margin; project admins and owners see how the price compares with client rates
const ownerLevel = p => p.can_own ?? ['admin', 'padmin', 'owner'].includes(p.access_level); // other people's exact level is not sent to non-admins
const mine = p => H.seesAll() || p.owner_id === H.me.id || q.coords.some(c => c.project_id === p.id && c.person_id === H.me.id)
  || !!(H.proj && H.proj.ov()[p.id]); // the database's own answer, which also covers the test user's projects
const clientName = p => p.type === 'internal' ? 'Internal and misc.' : (q.clients.find(c => c.id === p.client_id) || {}).name || 'Client to be confirmed';
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const r1 = n => Math.round(n * 10) / 10;
const hrs = n => Math.round(n).toLocaleString('en-US') + ' h';
const capCls = t => t > 1 ? 'l3' : t > .8 ? 'l2' : t >= .3 ? 'l1' : 'l0';
const CATS = [['prize', 'Prize pool'], ['compute', 'Compute / LLM'], ['travel', 'Events and travel'], ['personnel', 'Other personnel'], ['other', 'Other']];
const IND = 'Indirect is what the quote charges the client for general indirect and overhead costs. It is added to the price.';
const OHX = () => `Overhead is what those general costs are counted as on our side: ${pct(H.settings.overhead_staff_pct ?? .3)} of staff cost and ${pct(H.settings.overhead_other_pct ?? .1)} of pro forecaster and other costs. It reduces the margin, and the same rates are applied to actual costs.`;
const ADJ = 'The pricing adjustment moves the price up or down for this client, decided case by case: for example lower for public-benefit work, higher for a large commercial client. It changes the price only';
const CMAR = VS_NOTE + ' “Above” means we charge more than our client rates, and “below” means the client gets a lower price.';
const BASE = 'Client rates already include a margin over staff cost, so a quote makes a profit even with both at zero, unless overhead runs high.';

/* ---------- half-month periods ---------- */
const pi = iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0);
const pOf = n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); };
const lastD = iso => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
const endP = s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + String(lastD(s)).padStart(2, '0');
const plabel = s => MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + '–' + (+endP(s).slice(8)) + ', ' + s.slice(0, 4);
const phead = s => `<th class="n per" data-p="${s}">${MON[+s.slice(5, 7) - 1]} ${+s.slice(8)}–${+endP(s).slice(8)}<small>${s.slice(0, 4)}</small></th>`;
const snapD = (iso, k) => { const d = +iso.slice(8); return iso.slice(0, 8) + (k === 'start' ? (d < 16 ? '01' : '16') : (d <= 15 ? '15' : String(lastD(iso)))); };
function periods(d) { if (!d.start || !d.end || d.end < d.start) return []; const a = pi(d.start), b = Math.min(pi(d.end), a + 71), o = []; for (let n = a; n <= b; n++) o.push(pOf(n)); return o; }
const planned = (l, per, s) => l.dist ? (+l.dist[s] || 0) : (per.length ? (+l.hours || 0) / per.length : 0);
const outside = (l, per) => l.dist ? sum(Object.keys(l.dist).filter(k => !per.includes(k)), k => +l.dist[k] || 0) : 0;
const lineName = l => l.person_id ? (H.P(l.person_id) || {}).name || 'Unknown' : ((H.R(l.role_id) || {}).name || 'Role') + ' (role)';

/* ---------- data ---------- */
async function load() {
  const res = await Promise.all([
    sb.from('clients').select('id,name,type,created_by').order('name'),
    sb.from('projects').select('*').order('created_at', { ascending: false }),
    sb.from('project_coordinators').select('*'),
    H.readAll(() => sb.rpc('capacity_rows'), ['project_id', 'person_id', 'role_id', 'period_start', 'hours']),
    sb.from('budget_versions').select('id,project_id,kind,created_at').eq('is_current', true),
    sb.from('version_money').select('version_id,price'),
    sb.from('programmes').select('*').order('name'),
    sb.from('programme_contracts').select('programme_id,contract_url'), // the database returns only the links this person may see
    sb.from('quote_scenarios').select('*').order('created_at'),
    sb.from('quote_scenario_money').select('scenario_id,money'), // empty for coordinators
  ]);
  for (const r of res) if (r.error) { fail('Could not load quotes', r.error); return; }
  q.clients = res[0].data; q.projects = res[1].data; q.coords = res[2].data; q.cap = res[3].data || []; q.versions = res[4].data;
  q.vmoney = {}; for (const m of res[5].data) q.vmoney[m.version_id] = +m.price;
  const links = Object.fromEntries((res[7].data || []).map(c => [c.programme_id, c.contract_url]));
  q.programmes = (res[6].data || []).map(g => ({ ...g, contract_url: links[g.id] || '' }));
  q.scenarios = res[8].data || []; q.smoney = Object.fromEntries((res[9].data || []).map(m => [m.scenario_id, m.money || {}]));
}
const blank = type => ({ mode: 'new', project_id: '', name: '', type: type || 'client', client: '', newClient: '', owner: ownerLevel(H.me) ? H.me.id : '',
  coord: H.me.access_level === 'coord' ? [H.me.id] : [], start: '', end: '', desc: '', followOn: '', indirect: H.settings.default_indirect_pct ?? 0.10, adj: 0, target: '', contracted: 0,
  staffing: [], pro: [], expenses: [], payments: [], reason: '', assumed: false, dirty: false });

async function openDraft(p, mode) {
  const vq = sb.from('budget_versions').select('id,indirect_pct').eq('project_id', p.id).eq(mode === 'correct' ? 'is_baseline' : 'is_current', true).maybeSingle();
  const [v, m, pays] = await Promise.all([vq, seesMoney() ? sb.from('project_money').select('*').eq('project_id', p.id).maybeSingle() : { data: null }, seesMoney() ? sb.from('payments').select('*').eq('project_id', p.id).order('sort') : { data: [] }]);
  if (v.error || !v.data) { fail('Could not open the quote', v.error || { message: 'no saved budget found' }); return false; }
  const [sl, pl, cl] = await Promise.all([
    sb.from('staff_lines').select('*, staff_line_periods(period_start,hours)').eq('version_id', v.data.id).order('sort'),
    sb.from('pro_lines').select('*').eq('version_id', v.data.id).order('sort'),
    sb.from('cost_lines').select('*').eq('version_id', v.data.id).order('sort')]);
  for (const r of [sl, pl, cl]) if (r.error) { fail('Could not open the quote', r.error); return false; }
  const mm = m.data || {};
  draft = { mode, project_id: p.id, name: p.name, type: p.type, client: p.client_id || '', newClient: '', owner: p.owner_id, stage: p.stage, wonOn: p.won_on,
    coord: q.coords.filter(c => c.project_id === p.id).map(c => c.person_id), start: p.start_date, end: p.end_date, desc: p.description, followOn: p.follow_on_of || '',
    indirect: mm.indirect_pct != null ? +mm.indirect_pct : +v.data.indirect_pct, adj: +mm.adjustment_pct || 0, target: mm.target_price != null ? +mm.target_price : '', contracted: +mm.contracted_price || 0,
    staffing: sl.data.map(l => ({ person_id: l.person_id, role_id: l.role_id, hours: +l.hours, note: l.note, dist: l.manual ? Object.fromEntries(l.staff_line_periods.map(x => [x.period_start, +x.hours])) : null })),
    pro: pl.data.map(x => ({ label: x.label, n: +x.forecasters, hours: +x.hours_each, rate: +x.rate, note: x.note })),
    expenses: cl.data.map(e => ({ cat: e.category, label: e.label, amount: +e.amount, type: e.treatment, note: e.note })),
    payments: (pays.data || []).map(x => ({ label: x.label, service: +x.service_amount, pass: +x.pass_amount, due: x.due_date || '' })), reason: '', assumed: !!p.dates_assumed, dirty: false };
  return true;
}
/* ---------- scenarios ----------
   A quote can hold several scenarios. The quote itself is the main one (d.scn is null); the others are stored whole
   and count for nothing until one is made the main one. */
const scOf = pid => q.scenarios.filter(x => x.project_id === pid);
const mainName = p => (p && p.scenario_name) || 'Base';
const scName = d => d.scn ? (q.scenarios.find(x => x.id === d.scn) || {}).name || 'Scenario' : mainName(q.projects.find(x => x.id === d.project_id));
function applyScenario(d, s) { // puts a stored scenario onto a draft of its project
  const sc = s.scope || {}, mo = q.smoney[s.id] || {};
  d.scn = s.id; d.start = sc.start_date || d.start; d.end = sc.end_date || d.end; d.desc = sc.description ?? '';
  d.staffing = (sc.staff || []).map(l => ({ person_id: l.person_id || null, role_id: l.role_id || null, hours: +l.hours || 0, note: l.note || '', dist: l.manual && l.periods ? Object.fromEntries(Object.entries(l.periods).map(([k, v]) => [k, +v])) : null }));
  d.pro = (sc.pro || []).map(x => ({ label: x.label, n: +x.forecasters || 0, hours: +x.hours_each || 0, rate: +x.rate || 0, note: x.note || '' }));
  d.expenses = (sc.costs || []).map(e => ({ cat: e.category, label: e.label, amount: +e.amount || 0, type: e.treatment, note: e.note || '' }));
  if (seesMoney()) { if (mo.indirect_pct != null && mo.indirect_pct !== '') d.indirect = +mo.indirect_pct; d.adj = +mo.adjustment_pct || 0; d.target = mo.target_price == null || mo.target_price === '' ? '' : +mo.target_price;
    d.payments = (mo.payments || []).map(x => ({ label: x.label, service: +x.service_amount || 0, pass: +x.pass_amount || 0, due: x.due_date || '' })); }
  d.dirty = false;
}
async function loadScTotals(pid) {
  const { data, error } = await sb.rpc('scenario_totals', { p_project: pid }); if (error) { console.error(error); return; }
  if (!draft || draft.project_id !== pid) return; stot = Object.fromEntries((Array.isArray(data) ? data : []).map(x => [x.id || 'main', x.totals || {}])); paintScn();
}
async function switchTo(v) { // opens the main quote ('main') or one of its scenarios in the editor
  const p = q.projects.find(x => x.id === (draft && draft.project_id)); if (!p) return; const s = v === 'main' ? null : q.scenarios.find(x => x.id === v);
  totals = null; if (!await openDraft(p, 'revise')) return; if (s) applyScenario(draft, s);
  loadScTotals(p.id); if (location.hash === '#quotes') H.render(); else H.go('quotes');
}
// The kind and client as they were last saved, while an open quote is being revised. Null for anything else.
const savedOf = d => d.mode === 'revise' ? q.projects.find(x => x.id === d.project_id) || null : null;
const kindChanged = d => { const p = savedOf(d); return !!p && !d.scn && p.type !== d.type; };
const scnPanel = d => { // the comparison table at the top of the editor; its figures are filled in by paintScn
  const p = q.projects.find(x => x.id === d.project_id), list = scOf(d.project_id), M = seesMoney(), cur = d.scn || 'main';
  const cols = [['main', mainName(p)], ...list.map(x => [x.id, x.name])];
  const head = cols.map(([id, nm]) => `<th class="n ${id === cur ? 'on' : ''}">${id === cur ? `<b>${esc(nm)}</b>` : `<button class="linkb" data-act="scn-open" data-v="${id}">${esc(nm)}</button>`}<small>${id === 'main' ? 'Main' : ''}${id === 'main' && id === cur ? ' · ' : ''}${id === cur ? 'on screen' : ''}</small></th>`).join('');
  if (kindChanged(d)) return `<div class="panel" id="scn"><div class="hd"><h2>Scenarios</h2></div><div class="bd"><p class="note" style="margin:0">You are changing the kind. Save it first, and the scenarios come back with their new figures.</p></div></div>`;
  return `<div class="panel" id="scn"><div class="hd"><h2>Scenarios</h2><button data-act="scn-add">Add scenario</button></div>
    ${list.length ? `<div class="scroll"><table class="scn"><thead><tr><th></th>${head}</tr></thead><tbody id="scn-body"></tbody></table></div>
    <div class="bd row" style="border-top:1px solid var(--line);gap:8px"><span class="note" style="margin-right:auto">Only the main scenario counts for Capacity and Schedule, and it becomes the project when the quote is won.</span>
      <button class="sm" data-act="scn-rename">Rename “${esc(scName(d))}”</button>${d.scn && M ? '<button class="sm" data-act="scn-main">Make it the main one</button><button class="sm" data-act="scn-del">Delete it</button>' : ''}</div>`
    : `<div class="bd"><p class="note" style="margin:0">Try a different scope, team or price beside this quote without changing it. Scenarios are for pricing only: the quote on screen stays the main one, the one that counts for Capacity and becomes the project when it is won.</p></div>`}</div>`;
};
// The rows of the comparison table: one column per id, figures from T(id), dates from dates(id). Also used by the project page.
function scnRows(ids, T, dates, cur, int) {
  const M = seesMoney(), C = seesCost(), n = (t, k) => +t[k] || 0, other = t => n(t, 'pro') + n(t, 'markup') + n(t, 'pass');
  const row = (label, f, cls) => `<tr class="${cls || ''}"><td>${label}</td>${ids.map(id => { const t = T(id); return `<td class="n ${id === cur ? 'on' : ''}">${t ? f(t, id) : '…'}</td>`; }).join('')}</tr>`;
  return `<tr><td>Dates</td>${ids.map(id => { const [a, b] = dates(id); return `<td class="n ${id === cur ? 'on' : ''}">${a && b ? usd(a) + ' to ' + usd(b) : '–'}</td>`; }).join('')}</tr>`
    + row('Staff hours', t => hrs(n(t, 'hours')))
    + (!M || (int && !C) ? row('Pro forecasters', t => money(n(t, 'pro'))) + row('Other costs', t => money(n(t, 'markup') + n(t, 'pass')))
      : int ? row('Staff time at cost', t => money(n(t, 'staff_price'))) + row('Pro forecasters and other costs', t => money(other(t))) + row('Total budget', t => `<b>${money(n(t, 'budget'))}</b>`, 'total')
      : row(C ? (H.avgCost() ? 'Staff at the average cost rate' : 'Our staff cost') : 'Staff time', t => money(n(t, C ? 'staff_cost' : 'staff_price'))) + row('Pro forecasters and other costs', t => money(other(t))) + row(C ? 'Total cost, with overhead' : 'Total budget, with indirect', t => money(n(t, C ? 'own' : 'budget')))
        + row('Price', t => `<b>${money(n(t, 'price'))}</b>`, 'total') + row(C ? 'Margin' : VS, t => { const pr = n(t, 'price'), mg = n(t, 'margin'); if (!C) return pr ? vsRates(mg, pr, money) : '–'; return `<span class="${mg < 0 ? 'neg' : pr && mg / pr >= .25 ? 'pos' : ''}">${pr ? pct(mg / pr) : '–'} · ${money(mg)}</span>`; }));
}
const scDates = id => { const sc = (q.scenarios.find(x => x.id === id) || {}).scope || {}; return [sc.start_date, sc.end_date]; };
function paintScn() {
  const el = $('#scn-body'), d = draft; if (!el || !d) return; const p = q.projects.find(x => x.id === d.project_id), cur = d.scn || 'main';
  el.innerHTML = scnRows(['main', ...scOf(d.project_id).map(x => x.id)], id => id === cur && totals ? totals : (stot || {})[id],
    id => id === cur ? [d.start, d.end] : id === 'main' ? [p.start_date, p.end_date] : scDates(id), cur, d.type === 'internal');
}
H.scn = { of: scOf, mainName, rows: scnRows, dates: scDates };
// Small dialogs for scenarios. They are added on top of the page, so what is typed in the editor stays as it is.
function closeDlg() { const el = $('#scn-dlg'); if (el) el.remove(); }
function dlg(title, body, yes, act) {
  closeDlg(); $('#app').insertAdjacentHTML('beforeend', `<div class="modal" id="scn-dlg"><div class="panel"><div class="hd"><h2>${title}</h2></div><div class="bd stack" style="gap:14px">${body}
    <div class="row"><button class="primary" data-act="${act}">${yes}</button><button data-act="scn-cancel">Cancel</button></div></div></div></div>`);
  const i = $('#scn-name'); if (i) { i.focus(); i.select && i.select(); }
}
async function scnDo(a, v) {
  const d = draft, p = q.projects.find(x => x.id === d.project_id), nm = () => (($('#scn-name') || {}).value || '').trim();
  if (a === 'scn-open') { if (v === (d.scn || 'main')) return; if (d.dirty) { leave = 'scn:' + v; H.render(); } else await switchTo(v); }
  else if (a === 'scn-cancel') closeDlg();
  else if (a === 'scn-add') dlg('Add a scenario', `<label class="f">Name<input id="scn-name" data-role="scn" maxlength="60" placeholder="e.g. Smaller scope"></label>
    <div><span class="note">Start from</span><div class="row" style="gap:6px;margin-top:4px"><button data-act="scn-from" data-v="copy" aria-pressed="true">A copy of what is on screen</button><button data-act="scn-from" data-v="empty" aria-pressed="false">Empty</button></div></div>
    <p class="note" style="margin:0">${d.dirty ? 'The changes on screen that are not saved yet go into the new scenario only. “' + esc(scName(d)) + '” stays as it was last saved.' : 'The new scenario opens right away. It counts for nothing until you make it the main one.'}</p>`, 'Add scenario', 'scn-create');
  else if (a === 'scn-from') document.querySelectorAll('#scn-dlg [data-act="scn-from"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  else if (a === 'scn-create') {
    if (!nm()) { toast('Give the scenario a name'); $('#scn-name').focus(); return; } if (!periods(d).length) { toast('Set a start and an end date first'); return; }
    const empty = ($('#scn-dlg [data-act="scn-from"][aria-pressed="true"]') || {}).dataset.v === 'empty', pl = payloadOf(d); if (empty) { pl.staff = []; pl.pro = []; pl.costs = []; pl.payments = []; pl.target_price = ''; }
    const { data: id, error } = await sb.rpc('scenario_save', { p_project: d.project_id, p_id: null, p_name: nm(), p_payload: pl }); if (error) { fail('Could not add the scenario', error); return; }
    closeDlg(); toast('Scenario added'); await load(); await switchTo(id);
  }
  else if (a === 'scn-rename') dlg('Rename scenario', `<label class="f">Name<input id="scn-name" data-role="scn" maxlength="60" value="${esc(scName(d))}"></label>`, 'Rename', 'scn-rename-go');
  else if (a === 'scn-rename-go') {
    if (!nm()) { toast('Give the scenario a name'); $('#scn-name').focus(); return; } const name = nm();
    const { error } = await sb.rpc('scenario_rename', { p_project: d.project_id, p_id: d.scn || null, p_name: name }); if (error) { fail('Could not rename the scenario', error); return; }
    if (d.scn) q.scenarios.find(x => x.id === d.scn).name = name; else p.scenario_name = name; closeDlg(); toast('Renamed'); H.render();
  }
  else if (a === 'scn-main') { if (d.dirty) { toast('Save or cancel your changes first'); return; }
    dlg('Make “' + esc(scName(d)) + '” the main scenario?', `<ul class="chg"><li>It becomes the quote: its hours feed Capacity and Schedule, and its price and dates show in the lists.</li><li>Its payment schedule replaces the current one.</li><li>“${esc(mainName(p))}” is kept as a scenario, so you can switch back.</li></ul>`, 'Make it the main one', 'scn-main-go'); }
  else if (a === 'scn-main-go') { const { error } = await sb.rpc('scenario_make_main', { p_id: d.scn }); if (error) { fail('Could not change the main scenario', error); return; }
    closeDlg(); toast('Main scenario changed'); draft.dirty = false; await H.reloadAll(); await switchTo('main'); }
  else if (a === 'scn-del') dlg('Delete “' + esc(scName(d)) + '”?', '<p class="sub" style="margin:0">The scenario is removed for good. The quote and its other scenarios are not affected.</p>', 'Delete scenario', 'scn-del-go');
  else if (a === 'scn-del-go') { const { error } = await sb.rpc('scenario_delete', { p_id: d.scn }); if (error) { fail('Could not delete the scenario', error); return; }
    closeDlg(); toast('Scenario deleted'); draft.dirty = false; await load(); await switchTo('main'); }
}
const payloadOf = d => ({ mode: d.mode, project_id: d.project_id, name: d.name, type: d.type, client_id: d.client === '__new' ? '' : d.client, new_client_name: d.client === '__new' ? d.newClient : '',
  owner_id: d.owner, coordinators: d.coord, start_date: d.start, end_date: d.end, description: d.desc, follow_on_of: d.followOn,
  indirect_pct: String(d.indirect), adjustment_pct: String(d.adj), target_price: d.target === '' || d.target == null ? '' : String(d.target), note: d.reason,
  staff: d.staffing.map(l => ({ person_id: l.person_id || '', role_id: l.role_id || '', hours: +l.hours || 0, note: l.note || '', manual: !!l.dist, ...(l.dist ? { periods: l.dist } : {}) })),
  pro: d.pro.map(x => ({ label: (x.label || '').trim() || 'Pro forecasters', forecasters: +x.n || 0, hours_each: +x.hours || 0, rate: +x.rate || 0, note: x.note || '' })),
  costs: d.expenses.map(e => ({ category: e.cat, label: e.label, amount: +e.amount || 0, treatment: e.type, note: e.note || '' })),
  payments: d.payments.map(x => ({ label: x.label, service_amount: +x.service || 0, pass_amount: +x.pass || 0, due_date: x.due || '' })) });

/* ---------- list ---------- */
// The list and the board are drawn by pipeline.js, which holds everything about the stages of a quote.
const viewHome = () => H.quote.home(q.projects.filter(p => p.stage === 'quote' && mine(p)));

/* ---------- editor ---------- */
const CALSVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="3.5" width="12" height="10.5" rx="1.5"/><path d="M2 7h12M5.5 1.5v3M10.5 1.5v3"/></svg>';
const dateField = (id, attrs, val) => `<span class="dt"><input id="${id}" type="text" inputmode="numeric" placeholder="MM/DD/YYYY" maxlength="10" data-date ${attrs} value="${usd(val)}"><button type="button" class="calb" data-act="cal" data-for="${id}" aria-label="Open calendar">${CALSVG}</button></span>`;
function staffOpts(l) {
  const v = l.person_id ? 'p:' + l.person_id : l.role_id ? 'r:' + l.role_id : '', T = today();
  const ppl = H.db.people.filter(x => H.activeOn(x, T) || x.id === l.person_id), tn = x => (H.TM(x.team_id) || {}).name || '', groups = [...new Set(ppl.map(tn))].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
  const opt = x => `<option value="p:${x.id}" ${v === 'p:' + x.id ? 'selected' : ''}>${esc(x.name)}</option>`; // people are grouped by team; a person's role is never shown here
  return `<option value="" ${v ? '' : 'selected'}>Choose…</option>${groups.map(g => `<optgroup label="${esc(g || (groups.length > 1 ? 'No team yet' : 'People'))}">${ppl.filter(x => tn(x) === g).map(opt).join('')}</optgroup>`).join('')}
  <optgroup label="Role only, person decided later">${H.db.roles.filter(r => r.active || r.id === l.role_id).map(r => `<option value="r:${r.id}" ${v === 'r:' + r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</optgroup>`;
}
function viewBuilder() {
  const d = draft, m = d.mode, M = seesMoney(), int = d.type === 'internal', per = periods(d), locked = m === 'reforecast' || m === 'correct', T = today();
  d._drawn = { start: d.start, end: d.end };
  const title = { new: int ? 'Plan an internal or misc. project' : 'Start a new quote', revise: 'Revise quote: ', reforecast: 'Reforecast: ', correct: 'Correct original budget: ' }[m] + (m === 'new' ? '' : esc(d.name));
  const sub = { new: 'Add the people, their hours and the costs, then spread the hours by half-month at the bottom.' + (M ? (seesCost() ? ' The price and margin update as you type.' : ' The price updates as you type.') : ' The owner you name sets the price.'),
    revise: 'The project is still a quote, so the quote and the price are open. Each save is kept as a version.',
    reforecast: 'The signed price and the original budget stay as they are. This saves a new version beside them, at today’s cost rates.',
    correct: 'Use this only when the original budget was wrong on the day the project was won. It replaces the baseline, at the cost rates of ' + dlabel(d.wonOn) + ', and keeps the old one in the history.' }[m];
  const sibs = q.projects.filter(x => x.type !== 'internal' && d.client && x.client_id === d.client && x.id !== d.project_id);
  const owners = H.db.people.filter(x => (H.activeOn(x, T) && ownerLevel(x)) || x.id === d.owner);
  const team = H.db.people.filter(x => (H.activeOn(x, T) && (x.can_coordinate ?? !['none', 'time'].includes(x.access_level))) || d.coord.includes(x.id));
  const KC = m === 'new' || (m === 'revise' && M && !d.scn), KL = KC ? '' : `disabled title="${d.scn ? 'Edited on the main scenario' : m === 'revise' ? 'Changed by the owner or an admin' : 'Fixed once the quote is won'}"`; // kind and client stay open while it is a quote
  const S = !!d.scn, SL = S ? 'disabled title="Edited on the main scenario"' : ''; // a scenario has its own dates, description, lines and pricing; the rest belongs to the project
  return `<a class="back" href="#quotes">← Quotes</a>
  <div class="row spread"><div><h1>${title}${m === 'revise' && scOf(d.project_id).length ? ` <span class="pill">${esc(scName(d))}</span>` : ''}</h1><p class="sub">${S ? 'You are editing a scenario. It is saved beside the quote and changes nothing else until you make it the main one.' : sub}</p></div>
    ${d.project_id ? `<button data-act="q-proj">${m === 'revise' ? (M && !int ? 'Project page: mark as won or lost' : 'Go to the project page') : 'Back to the project page'}</button>` : ''}</div>
  <div class="qjump" role="navigation" aria-label="Sections of this quote">${[['scn', 'Scenarios'], ['qs-project', 'Project'], ['qs-people', 'People and hours'], ['qs-pro', 'Pro forecasters'], ['qs-costs', 'Other costs'], ['qs-pay', 'Payment schedule'], ['qs-hours', 'Hours by half-month']].map(([k, l]) => `<button class="sm" data-act="q-jump" data-v="${k}">${l}</button>`).join('')}</div>
  ${m === 'revise' && d.project_id ? scnPanel(d) : m === 'new' ? `<div class="panel" id="scn"><div class="hd"><h2>Scenarios</h2></div><div class="bd"><p class="note" style="margin:0">Save the ${int ? 'plan' : 'quote'} first. It stays open here, and you can then add scenarios to try a different scope, team or price beside it.</p></div></div>` : ''}
  <div class="cols"><div class="stack">
    <div class="panel" id="qs-project"><div class="hd"><h2>Project</h2></div><div class="bd stack" style="gap:12px"><div class="fields">
      <label class="f wide">Project name<input id="b-name" data-k="name" value="${esc(d.name)}" placeholder="e.g. Port Congestion Outlook" ${SL}></label>
      <label class="f">Kind<select id="b-type" data-k="type" ${KL}><option value="client" ${int ? '' : 'selected'}>Client project</option><option value="internal" ${int ? 'selected' : ''}>Internal and misc. project (no price)</option></select></label>
      ${int ? '' : `<label class="f">Client<select id="b-client" data-k="client" ${KL}><option value="" ${d.client ? '' : 'selected'}>Choose a client…</option>${q.clients.map(x => `<option value="${x.id}" ${d.client === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}${KC ? `<option value="__new" ${d.client === '__new' ? 'selected' : ''}>+ Add a new client…</option>` : ''}</select></label>${d.client === '__new' ? `<label class="f">New client name<input id="b-newclient" data-k="newClient" value="${esc(d.newClient || '')}" placeholder="Client name"></label>` : ''}`}
      <label class="f">Owner<select id="b-owner" data-k="owner" ${(M || m === 'new') && !S ? '' : 'disabled'}><option value="" ${d.owner ? '' : 'selected'}>Choose an owner…</option>${owners.map(x => `<option value="${x.id}" ${d.owner === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="f">Start${dateField('b-start', 'data-k="start"', d.start)}</label>
      <label class="f">End${dateField('b-end', 'data-k="end"', d.end)}</label>
      ${S || locked ? '' : `<label class="lk wide"><input type="checkbox" id="b-assumed" ${d.assumed ? 'checked' : ''}><span>These dates are assumed, not agreed yet</span></label>`}
      ${int ? '' : `<label class="f">Follow-on of<select id="b-follow" data-k="followOn" ${SL}><option value="">Not a follow-on</option>${sibs.map(x => `<option value="${x.id}" ${d.followOn === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`}</div>
      <label class="f">Short description<textarea id="b-desc" data-k="desc" placeholder="What this project is, in a sentence or two">${esc(d.desc)}</textarea></label>
      <div><span class="note">Coordinators</span><div class="row" style="gap:6px;margin-top:4px">
        ${d.coord.map(id => `<button class="chipx" data-act="coord" data-v="${id}" ${S ? 'disabled' : ''} aria-label="Remove ${esc((H.P(id) || {}).name || 'coordinator')}">${esc((H.P(id) || {}).name || 'Unknown')}<span aria-hidden="true">✕</span></button>`).join('')}
        ${S ? '' : (() => { const rest = team.filter(x => !d.coord.includes(x.id)), tn = x => (H.TM(x.team_id) || {}).name || '', gs = [...new Set(rest.map(tn))].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
          return rest.length ? `<select id="b-coord-add" aria-label="Add a coordinator" style="max-width:240px"><option value="">${d.coord.length ? 'Add another…' : 'Add a coordinator…'}</option>${gs.map(g => `<optgroup label="${esc(g || (gs.length > 1 ? 'No team yet' : 'People'))}">${rest.filter(x => tn(x) === g).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select>` : ''; })()}
        ${!d.coord.length && S ? '<span class="mut">None</span>' : ''}</div></div></div></div>
    <div class="panel" id="qs-people"><div class="hd"><h2>People and hours</h2><button data-act="addstaff">Add person or role</button></div><div class="scroll"><table class="tc3">
      <thead><tr><th>Person or role</th><th>Scope of work</th><th class="n">Total hours</th><th></th></tr></thead><tbody>
      ${d.staffing.map((l, i) => `<tr><td style="min-width:240px"><select id="b-who-${i}" data-s="${i}" data-k="who" aria-label="Person or role" style="width:100%">${staffOpts(l)}</select></td>
        <td class="scope"><textarea id="b-n-${i}" data-s="${i}" data-k="note" rows="2" placeholder="What they will do on this project" aria-label="Scope of work">${esc(l.note || '')}</textarea></td>
        <td class="n"><input id="b-h-${i}" type="number" min="0" step="10" data-s="${i}" data-k="hours" aria-label="Total hours" style="width:90px"></td>
        <td><button class="ghost" data-act="delstaff" data-v="${i}" aria-label="Remove line">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="mut">No one added yet.</td></tr>'}
      ${d.staffing.length ? '<tr class="total"><td>Total hours</td><td></td><td class="n" id="b-ht"></td><td></td></tr>' : ''}</tbody></table></div>
      <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">Enter the total hours for each person or role here. They spread evenly across the project dates, and you can change the spread in Hours by half-month at the bottom of the page.</p></div></div>
    <div class="panel" id="qs-pro"><div class="hd"><h2>Pro forecasters</h2><button data-act="addpro">Add line</button></div><div class="bd">
      ${d.pro.length ? '<div class="line pro hdr"><span>Description</span><span>Forecasters</span><span>Hours each</span><span>Rate $/h</span><span class="amt">Cost</span><span></span></div>' : ''}
      ${d.pro.map((x, i) => `<div class="line pro"><label class="f"><span class="ml">Description</span><input id="b-fl-${i}" data-f="${i}" data-k="label" value="${esc(x.label)}" placeholder="e.g. Pro forecasters" autocomplete="off"></label>
        <label class="f"><span class="ml">Forecasters</span><input id="b-fn-${i}" type="number" min="0" step="1" data-f="${i}" data-k="n" value="${x.n}" placeholder="0" autocomplete="off"></label><label class="f"><span class="ml">Hours each</span><input id="b-fh-${i}" type="number" min="0" step="5" data-f="${i}" data-k="hours" value="${x.hours}" placeholder="0" autocomplete="off"></label>
        <label class="f"><span class="ml">Rate $/h</span><input id="b-fr-${i}" type="text" inputmode="decimal" data-money autocomplete="off" data-f="${i}" data-k="rate" value="${H.mval(x.rate)}" placeholder="$0"></label><span class="amt" id="b-fa-${i}"></span><button class="ghost" data-act="delpro" data-v="${i}" aria-label="Remove line">✕</button></div>
        <div class="lnote"><input id="b-fo-${i}" data-f="${i}" data-k="note" value="${esc(x.note || '')}" placeholder="Notes: what these forecasters will do" aria-label="Notes"></div>`).join('') || '<p class="note">No pro forecasters on this project.</p>'}
      <p class="note">For a single block of hours, use 1 forecaster.</p></div></div>
    <div class="panel" id="qs-costs"><div class="hd"><h2>Other costs</h2><button data-act="addexp">Add cost</button></div><div class="bd">
      ${d.expenses.length ? `<div class="line exp hdr"><span>Category</span><span style="text-align:left">Description</span><span>Amount</span><span>${int ? '' : 'Treatment'}</span><span></span></div>` : ''}
      ${d.expenses.map((e, i) => `<div class="line exp"><label class="f"><span class="ml">Category</span><select id="b-ec-${i}" data-e="${i}" data-k="cat">${CATS.map(([k, l]) => `<option value="${k}" ${e.cat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f"><span class="ml">Description</span><input id="b-el-${i}" data-e="${i}" data-k="label" value="${esc(e.label)}" placeholder="Description"></label>
        <label class="f"><span class="ml">Amount</span><input id="b-ea-${i}" type="text" inputmode="decimal" data-money autocomplete="off" data-e="${i}" data-k="amount" value="${H.mval(e.amount)}"></label>
        ${int ? '<span class="note">At cost</span>' : `<label class="f"><span class="ml">Treatment</span><select id="b-et-${i}" data-e="${i}" data-k="type"><option value="markup" ${e.type === 'markup' ? 'selected' : ''}>Marked up</option><option value="pass" ${e.type === 'pass' ? 'selected' : ''}>Pass-through</option></select></label>`}
        <button class="ghost" data-act="delexp" data-v="${i}" aria-label="Remove cost">✕</button></div>
        <div class="lnote"><input id="b-eo-${i}" data-e="${i}" data-k="note" value="${esc(e.note || '')}" placeholder="Notes: what this covers and how it was estimated" aria-label="Notes"></div>`).join('') || '<p class="note">No other costs.</p>'}
      <p class="note">Outside consultants go under Other personnel. Contractors who work like staff are on the Team page. A prize pool starts as pass-through; change the treatment if it is not.</p></div></div>
    ${int || locked || !M ? '' : `<div class="panel" id="qs-pay"><div class="hd"><h2>Payment schedule</h2><div class="row" style="gap:6px"><button data-act="fitdraft">Fit last instalment to price</button><button data-act="addpay">Add instalment</button></div></div><div class="bd">
      ${d.payments.length ? '<div class="line payl hdr"><span>Instalment</span><span>Service</span><span>Pass-through</span><span>Expected invoice date</span><span></span></div>' : ''}
      ${d.payments.map((x, i) => `<div class="line payl"><label class="f"><span class="ml">Instalment</span><input id="b-yl-${i}" data-y="${i}" data-k="label" value="${esc(x.label)}" placeholder="e.g. Stage 1 delivered"></label>
        <label class="f"><span class="ml">Service</span><input id="b-ys-${i}" type="text" inputmode="decimal" data-money autocomplete="off" data-y="${i}" data-k="service" value="${H.mval(x.service)}"></label><label class="f"><span class="ml">Pass-through</span><input id="b-yp-${i}" type="text" inputmode="decimal" data-money autocomplete="off" data-y="${i}" data-k="pass" value="${H.mval(x.pass)}"></label>
        <label class="f"><span class="ml">Expected invoice date</span>${dateField('b-yd-' + i, `data-y="${i}" data-k="due"`, x.due)}</label><button class="ghost" data-act="delpay" data-v="${i}" aria-label="Remove instalment">✕</button></div>`).join('') || '<p class="note">No instalments yet. You can add them now or before the quote is won.</p>'}
      <p class="note" id="b-paysum"></p><p class="note">Put pass-through on its own line when it is invoiced separately, or beside the service amount when it goes on the same invoice.</p></div></div>`}
    <div class="panel" id="qs-hours"><div class="hd"><h2>Hours by half-month</h2><span class="note">When the hours above fall. This feeds the Capacity page</span></div>
      ${d.staffing.some(l => l.ask) ? `<div class="bd asks">${d.staffing.map((l, i) => l.ask ? `<div class="ask"><span><b>${esc(lineName(l))}</b> has hours entered by hand. Now the dates have changed:</span>
        <button class="sm" data-act="linedates" data-v="${i}" data-o="shift">Move with the start date</button><button class="sm" data-act="linedates" data-v="${i}" data-o="even">Spread evenly</button><button class="sm" data-act="linedates" data-v="${i}" data-o="keep">Leave as they are</button></div>` : '').join('')}</div>` : ''}
      ${!per.length ? '<div class="bd"><p class="note">Set a start and an end date at the top. The half-months then appear here.</p></div>' : !d.staffing.length ? '<div class="bd"><p class="note">Add people in People and hours first.</p></div>' : `<div class="scroll"><table class="hrs stick tc2 fold" data-fold="quote"><thead><tr><th>Person or role</th><th class="n">Total hours</th>${per.map(phead).join('')}</tr></thead><tbody>
      ${d.staffing.map((l, i) => `<tr><td><b id="b-w-${i}"></b><div class="note" style="margin-top:3px;white-space:normal"><span id="b-m-${i}"></span> <button class="ghost sm" id="b-r-${i}" data-act="evenline" data-v="${i}">Back to an even spread</button></div></td>
        <td class="n" id="b-t-${i}"></td>
        ${per.map(s => `<td class="hc" id="b-c-${i}-${s}"><input id="b-i-${i}-${s}" type="number" min="0" step="1" data-s="${i}" data-c="${s}" aria-label="Hours in ${plabel(s)}"><small id="b-l-${i}-${s}"></small></td>`).join('')}</tr>`).join('')}
      <tr class="total"><td>Total hours</td><td class="n" id="b-gt"></td>${per.map(s => `<td class="n" id="b-pt-${s}"></td>`).join('')}</tr></tbody></table></div>
      <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0 0 8px">Type in any half-month to set it by hand; the total above follows. If the dates change, each line with hand-entered hours asks what to do. The small figure under each cell is that person’s total load in the period, with signed work and this project, against the hours they have for projects.</p>
      <div class="legend"><span><i style="background:var(--sunk)"></i>Under 30%</span><span><i style="background:var(--good-soft)"></i>30–80%</span><span><i style="background:var(--warn-soft)"></i>80–100%</span><span><i style="background:var(--bad-soft)"></i>Over 100%</span></div></div>`}</div>
  </div>
  <div class="panel sum"><div class="hd"><h2>${!M ? 'Totals' : int ? 'Budget' : 'Price'}</h2></div><div class="bd stack" style="gap:14px">
    ${int || !M ? '' : `<div class="fields"><label class="f">Indirect %<input id="b-ind" type="number" step="1" data-k="indirect" value="${Math.round(d.indirect * 1000) / 10}"></label>
      <label class="f">Pricing adjustment %<input id="b-adj" type="number" step="5" data-k="adj" value="${Math.round(d.adj * 1000) / 10}" ${locked ? 'disabled' : ''}></label></div>
      <details class="note"><summary style="cursor:pointer">What indirect${seesCost() ? ', overhead' : ''} and pricing adjustment are for</summary><p style="margin:8px 0 0"><b>Indirect.</b> ${IND}</p>${seesCost() ? `<p style="margin:8px 0 0"><b>Overhead.</b> ${OHX()}</p>` : ''}<p style="margin:8px 0 0"><b>Pricing adjustment.</b> ${ADJ}${seesCost() ? ', so it goes straight into the margin.' : '.'}</p><p style="margin:8px 0 0">${seesCost() ? BASE : CMAR}</p></details>`}
    <dl class="kv" id="b-sum"></dl>
    ${int || !M ? '' : `<label class="f">${locked ? 'Signed price (fixed)' : 'Price to quote (leave empty to use suggested)'}<input id="b-target" type="text" inputmode="decimal" data-money autocomplete="off" data-k="target" value="${H.mval(locked ? d.contracted : d.target)}" ${locked ? 'disabled' : ''}></label>`}
    <dl class="kv" id="b-mar"></dl>${H.avgCost() ? `<p class="note" style="margin:0">${AVG_NOTE}</p>` : M && !int && !seesCost() ? `<p class="note" style="margin:0">${VS_NOTE}</p>` : ''}
    ${m === 'correct' ? `<label class="f">Reason for the correction<input id="b-reason" data-k="reason" value="${esc(d.reason)}" placeholder="e.g. Travel cost was left out"></label>` : ''}
    <div class="row savebar"><button class="primary" data-act="save">${{ new: int ? 'Save as proposed' : 'Save as quote', revise: S ? 'Save scenario' : 'Save revised quote', reforecast: 'Save reforecast', correct: 'Save correction' }[m]}</button><button data-act="cancel">Cancel</button></div>
  </div></div>`;
}

// Fills in the figures that change as you type, without redrawing the inputs.
function refresh() {
  if (!draft || !$('#b-sum')) return; const d = draft, per = periods(d), ae = document.activeElement, byId = id => document.getElementById(id);
  const total = sum(d.staffing, l => +l.hours || 0);
  if (byId('b-ht')) byId('b-ht').textContent = hrs(total); if (byId('b-gt')) byId('b-gt').textContent = hrs(total);
  per.forEach(s => { const el = byId('b-pt-' + s); if (el) el.textContent = r1(sum(d.staffing, l => planned(l, per, s))) || '–'; });
  d.staffing.forEach((l, i) => {
    const ti = byId('b-h-' + i); if (!ti) return; if (ti !== ae) ti.value = l.hours ? r1(l.hours) : '';
    if (!byId('b-m-' + i)) return; const out = outside(l, per);
    byId('b-w-' + i).textContent = l.person_id || l.role_id ? lineName(l) : 'Not chosen yet'; byId('b-t-' + i).textContent = hrs(l.hours || 0);
    byId('b-m-' + i).innerHTML = l.dist ? 'Entered by hand.' + (out && !l.ask ? ` <span class="neg">${hrs(out)} now fall outside the project dates.</span> <button class="sm" data-act="outmove" data-v="${i}">Move them into the nearest half-month</button> <button class="sm" data-act="outdrop" data-v="${i}">Remove them</button>` : '') : 'Spread evenly';
    byId('b-r-' + i).hidden = !l.dist || !!out || !!l.ask;
    per.forEach(s => { const inp = byId('b-i-' + i + '-' + s), v = planned(l, per, s); if (!inp) return; if (inp !== ae) inp.value = v ? r1(v) : '';
      const cell = byId('b-c-' + i + '-' + s), lab = byId('b-l-' + i + '-' + s), pe = l.person_id && H.P(l.person_id);
      if (pe) { const av = H.avail(pe), others = sum(q.cap.filter(c => c.person_id === pe.id && c.period_start === s && c.stage === 'active' && c.project_id !== d.project_id), c => +c.hours),
          own = sum(d.staffing.filter(x => x.person_id === pe.id), x => planned(x, per, s)), t = av ? (others + own) / av : 0;
        lab.textContent = pct(t); cell.className = 'hc ' + capCls(t); } else { lab.textContent = l.role_id ? 'role' : ''; cell.className = 'hc'; } });
  });
  d.pro.forEach((x, i) => { const el = byId('b-fa-' + i); if (el) el.textContent = money((+x.n || 0) * (+x.hours || 0) * (+x.rate || 0)); });
  paint(); if (H.foldSync) H.foldSync(); clearTimeout(timer); timer = setTimeout(preview, 300);
}
async function preview() {
  if (!draft) return; const n = ++seq, { data, error } = await sb.rpc('preview_budget', { payload: payloadOf(draft) });
  if (n !== seq || !draft) return; if (error) { $('#b-sum').innerHTML = `<dt class="neg">Could not work out the totals</dt><dd></dd>`; console.error(error); return; }
  totals = data; paint(); paintScn();
}
function paint() {
  const t = totals, d = draft; if (!d || !$('#b-sum')) return; const M = seesMoney(), C = seesCost(), int = d.type === 'internal';
  if (!t) { $('#b-sum').innerHTML = '<dt class="mut">Working out the totals…</dt><dd></dd>'; return; }
  const n = k => +t[k] || 0;
  $('#b-sum').innerHTML = !M || (int && !C) ? `<dt>Total staff hours</dt><dd><b>${hrs(n('hours'))}</b></dd><dt>Pro forecasters</dt><dd>${money(n('pro'))}</dd><dt>Other costs</dt><dd>${money(n('markup'))}</dd>${int ? '' : `<dt>Pass-through</dt><dd>${money(n('pass'))}</dd>`}`
    : int ? `<dt>Total staff hours</dt><dd><b>${hrs(n('hours'))}</b></dd><dt>Staff time at cost</dt><dd>${money(n('staff_price'))}</dd><dt>Pro forecasters</dt><dd>${money(n('pro'))}</dd><dt>Other costs</dt><dd>${money(n('markup'))}</dd><hr><dt>Total budget</dt><dd class="big">${money(n('budget'))}</dd>`
    : `<dt>Total staff hours</dt><dd><b>${hrs(n('hours'))}</b></dd><dt>Staff time</dt><dd>${money(n('staff_price'))}</dd><dt>Pro forecasters</dt><dd>${money(n('pro'))}</dd><dt>Other costs</dt><dd>${money(n('markup'))}</dd><dt>Indirect</dt><dd>${money(n('indirect'))}</dd><dt>Pass-through</dt><dd>${money(n('pass'))}</dd><hr><dt>Total budget</dt><dd><b>${money(n('budget'))}</b></dd><dt>Adjustment</dt><dd>${money(n('suggested') - n('budget'))}</dd><div class="kblock hi"><span>Suggested price</span><b>${money(n('suggested'))}</b></div>`;
  const price = n('price'), mg = n('margin');
  $('#b-mar').innerHTML = !M ? '<dt>Price and margin</dt><dd>Set by the owner</dd>' : int ? (C && !H.avgCost() ? `<dt>Cost rates as of</dt><dd>${dlabel(t.rates_as_of)}</dd>` : '')
    : `<dt>At a price of</dt><dd><b>${money(price)}</b></dd>${C ? `<dt>Margin</dt><dd class="${mg < 0 ? 'neg' : price && mg / price >= .25 ? 'pos' : ''}">${price ? pct(mg / price) : '–'} · ${money(mg)}</dd>` : `<dt>${VS}</dt><dd>${price ? vsRates(mg, price, money) : '–'}</dd>`}${C ? `<dt>${H.avgCost() ? 'Staff at the average cost rate' : 'Our staff cost'}</dt><dd>${money(n('staff_cost'))}</dd><dt>Overhead on our costs</dt><dd>${money(n('overhead'))}</dd>${H.avgCost() ? '' : `<dt>Cost rates as of</dt><dd>${dlabel(t.rates_as_of)}</dd>`}` : ''}`;
  const ps = $('#b-paysum'); if (ps && M) { const tt = sum(d.payments, x => (+x.service || 0) + (+x.pass || 0)), df = price - tt;
    ps.innerHTML = d.payments.length ? `Schedule adds up to <b>${money(tt)}</b> of a price of ${money(price)}. ${Math.abs(df) < 1 ? 'It matches.' : `<span class="neg">${money(Math.abs(df))} ${df > 0 ? 'still to schedule' : 'too much'}.</span>`}` : ''; }
}
// Changing the kind of a saved quote asks first, and says what is removed for good.
function askKind(d) {
  const p = savedOf(d), n = scOf(d.project_id).length, all = n ? ' This applies to its ' + (n + 1) + ' scenarios.' : '', li = [];
  if (d.type === 'internal') {
    li.push(`The client, ${esc(clientName(p))}, is removed from it.`, `The target price, pricing adjustment and indirect are removed.${all}`);
    if (d.payments.length) li.push(`The payment schedule is removed (${d.payments.length} instalment${d.payments.length === 1 ? '' : 's'}).`);
    if (p.follow_on_of) li.push('It is no longer marked as a follow-on.');
    li.push('The people, hours and costs stay. The budget is worked out at cost, with no price.');
  } else li.push(`It becomes a quote for ${esc(d.client === '__new' ? d.newClient.trim() : (q.clients.find(c => c.id === d.client) || {}).name || 'the client')}.`,
    `The price is worked out from client rates, with ${pct(d.indirect)} indirect.${n ? ' The other scenarios start from the default indirect.' : ''}`, 'The people, hours and costs stay.');
  dlg(d.type === 'internal' ? 'Change this quote to an internal project?' : 'Change this plan to a client project?', `<ul class="chg">${li.map(x => `<li>${x}</li>`).join('')}</ul>
    <p style="margin:0"><b>${d.type === 'internal' ? 'This is definitive: what is removed does not come back.' : 'Once the quote is won, the kind and the client are definitive.'}</b> ${d.type === 'internal' ? 'You can change the kind back while it is still open, but you would have to enter the client, price and payments again.' : 'Until then you can still change them here.'}</p>`, d.type === 'internal' ? 'Change to internal' : 'Change to client project', 'kind-go');
}
async function save(sure) {
  const d = draft, m = d.mode, per = periods(d); if (saving) return;
  if (!d.name.trim()) { toast('Give the project a name first'); $('#b-name').focus(); return; }
  if (d.type !== 'internal' && (m === 'new' || m === 'revise')) { if (d.client === '__new' ? !(d.newClient || '').trim() : !d.client) { toast(d.client === '__new' ? 'Type the new client’s name' : 'Choose a client first'); $(d.client === '__new' ? '#b-newclient' : '#b-client').focus(); return; } }
  if (!d.owner) { toast('Choose an owner'); $('#b-owner').focus(); return; }
  if (!per.length) { toast('Set a start and an end date'); $('#b-start').focus(); return; }
  if (d.staffing.some(l => (+l.hours || 0) > 0 && !l.person_id && !l.role_id)) { toast('Choose a person or a role for every line with hours'); return; }
  if (d.staffing.some(l => l.ask || outside(l, per) > 0)) { toast('Some hours fall outside the project dates. Sort them out in Hours by half-month first'); return; }
  if (m === 'correct' && !d.reason.trim()) { toast('Add a short reason for the correction'); $('#b-reason').focus(); return; }
  if (kindChanged(d) && sure !== true) { askKind(d); return; }
  saving = true; const { data: newId, error } = d.scn ? await sb.rpc('scenario_save', { p_project: d.project_id, p_id: d.scn, p_name: scName(d), p_payload: payloadOf(d) }) : await sb.rpc('save_budget', { payload: payloadOf(d) }); saving = false;
  if (error) { fail('Could not save', error); return; }
  if (!d.scn && (m === 'new' || m === 'revise')) { // new dates count as real dates in the database, unless the box says otherwise
    const p = m === 'new' ? null : q.projects.find(x => x.id === d.project_id), has = !!(p && p.dates_assumed && p.start_date === d.start && p.end_date === d.end);
    if (has !== d.assumed) { const r = await sb.rpc('set_dates_assumed', { p_project: newId, p_assumed: d.assumed }); if (r.error) fail('The quote is saved, but not whether its dates are assumed', r.error); }
  }
  const to = leave, stay = (m === 'new' && !to) || (m === 'revise' && (d.scn || scOf(d.project_id).length) && (!to || to.startsWith('scn:'))); leave = null; // a new quote, and a quote with scenarios, stays open in the editor: to add scenarios, or to go on comparing
  toast(d.scn ? 'Scenario saved' : { new: 'Saved', revise: 'Revised quote saved', reforecast: 'Reforecast saved', correct: 'Original budget corrected' }[m]);
  if (stay) { d.dirty = false; if (m === 'new') d.project_id = newId; await H.reloadAll(); await switchTo(to ? to.slice(4) : d.scn || 'main'); return; }
  draft = null; totals = null; stot = null;
  await H.reloadAll(); H.go(to || 'project-' + newId);
}

/* ---------- calendar ---------- */
function closeCal() { const c = $('#cal'); if (c) c.hidden = true; cal = null; }
function drawCal() {
  const c = $('#cal'), { y, m, sel } = cal, first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), T = today();
  const lim = cal.id === 'b-start' || cal.id === 'qw-start' ? [1, 16] : cal.id === 'b-end' || cal.id === 'qw-end' ? [15, n] : null; let cells = '';
  for (let i = 0; i < first; i++) cells += '<span></span>';
  for (let dd = 1; dd <= n; dd++) { const iso = y + '-' + String(m).padStart(2, '0') + '-' + String(dd).padStart(2, '0'); cells += `<button type="button" class="${iso === sel ? 'on' : ''} ${iso === T ? 'today' : ''}" data-act="calday" data-v="${iso}" ${lim && !lim.includes(dd) ? 'disabled' : ''}>${dd}</button>`; }
  c.innerHTML = `<div class="calh"><button type="button" data-act="calnav" data-v="-1" aria-label="Previous month">‹</button><b>${MON[m - 1]} ${y}</b><button type="button" data-act="calnav" data-v="1" aria-label="Next month">›</button></div><div class="calg">${'SMTWTFS'.split('').map(x => `<i>${x}</i>`).join('')}${cells}</div>${lim ? `<p class="note" style="margin:8px 0 0">${lim[0] === 1 ? 'Projects start on the 1st or the 16th.' : 'Projects end on the 15th or the last day of the month.'}</p>` : ''}`;
  c.hidden = false;
}
function openCal(id) {
  const inp = document.getElementById(id); if (!inp) return; let c = $('#cal'); if (!c) { c = document.createElement('div'); c.id = 'cal'; c.hidden = true; document.body.appendChild(c); }
  const sel = parseUS(inp.value), iso = sel || today(); cal = { id, y: +iso.slice(0, 4), m: +iso.slice(5, 7), sel }; drawCal();
  const r = inp.getBoundingClientRect(); c.style.top = (r.bottom + window.scrollY + 4) + 'px'; c.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + window.innerWidth - 266)) + 'px';
}

/* ---------- page hooks ---------- */
/* The side panel stays in view while the form scrolls. When it is taller than the screen it sticks by its foot instead,
   so the price, the margin and Save stay visible and only the settings at its top scroll away. */
let sumRO = null;
function fitSum() {
  const el = document.querySelector && document.querySelector('.sum'); if (!el || typeof innerHeight !== 'number') return;
  const set = () => { if (!el.isConnected) return; if (innerWidth < 901) { el.style.top = ''; return; }
    const ch = $('.chrome'), base = (ch ? ch.offsetHeight : 100) + ($('.qjump') ? 56 : 12);
    el.style.top = Math.min(base, innerHeight - el.offsetHeight - 16) + 'px'; };
  set(); if (typeof ResizeObserver === 'function') { if (sumRO) sumRO.disconnect(); sumRO = new ResizeObserver(set); sumRO.observe(el); }
}
if (typeof addEventListener === 'function') addEventListener('resize', () => fitSum());
H.pages.quotes = {
  load,
  _draft: (p, mode, scn) => { // used by tests and by the project page; scn opens one of the quote's scenarios
    if (!p) { draft = blank(mode); return true; } totals = null; stot = null;
    return openDraft(p, mode).then(ok => { if (!ok) return false; const sc = scn && q.scenarios.find(x => x.id === scn); if (sc) applyScenario(draft, sc); if (mode === 'revise') loadScTotals(p.id); return true; }); },
  view: () => draft ? viewBuilder() : viewHome(),
  after: () => {
    if (!draft) return; refresh(); paintScn();
    if (document.querySelectorAll) { document.querySelectorAll('.qjump [data-v]').forEach(b => { b.hidden = !document.getElementById(b.dataset.v); }); // only sections this quote has
      const ch = $('.chrome'); if (ch && ch.offsetHeight) document.documentElement.style.setProperty('--chrome-h', ch.offsetHeight + 'px'); } // the links sit right under the header, whatever its height
    fitSum();
    if (leave) $('#app').insertAdjacentHTML('beforeend', `<div class="modal"><div class="panel"><div class="hd"><h2>You have unsaved changes</h2></div><div class="bd stack" style="gap:14px"><p class="sub">${draft.name ? '“' + esc(draft.name) + '” has' : 'This quote has'} changes that are not saved yet. Save them, or discard them, before you ${leave.startsWith('scn:') ? 'switch scenario' : 'leave this page'}.</p>
      <div class="row"><button class="primary" data-act="leave" data-v="save">Save</button><button data-act="leave" data-v="discard">Discard changes</button><button data-act="leave" data-v="stay">Keep editing</button></div></div></div></div>`);
  },
};
// Stops a change of page while a quote has unsaved changes.
H.guard = h => { closeCal(); if (draft && h !== 'quotes') { if (draft.dirty) { leave = h; location.hash = 'quotes'; return true; } draft = null; totals = null; } return false; };
window.addEventListener('beforeunload', e => { if (draft && draft.dirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- events ---------- */
const DIRTY = ['coord', 'addstaff', 'delstaff', 'evenline', 'linedates', 'outmove', 'outdrop', 'addpro', 'delpro', 'addexp', 'delexp', 'addpay', 'delpay', 'fitdraft'];
// Back to the list of quotes from the editor. The page address is the same for both, so the link (and Quotes in the menu) is handled here.
function toList() { if (draft.dirty) { leave = 'quotes'; H.render(); } else { draft = null; totals = null; stot = null; H.render(); window.scrollTo(0, 0); } }
document.addEventListener('click', async e => {
  if (draft && location.hash === '#quotes' && e.target.closest('a[href="#quotes"]')) { e.preventDefault(); closeCal(); toList(); return; }
  const t = e.target.closest('[data-act]');
  if (!e.target.closest('#cal') && !(t && t.dataset.act === 'cal')) closeCal();
  if (!t || t.tagName === 'SELECT') return; const a = t.dataset.act, v = t.dataset.v, d = draft;
  if (d && DIRTY.includes(a)) d.dirty = true;
  if (a === 'cal') { e.preventDefault(); if (cal && cal.id === t.dataset.for) closeCal(); else openCal(t.dataset.for); }
  else if (a === 'calnav') { cal.m += +v; if (cal.m < 1) { cal.m = 12; cal.y--; } if (cal.m > 12) { cal.m = 1; cal.y++; } drawCal(); }
  else if (a === 'calday') { const inp = document.getElementById(cal.id); closeCal(); if (inp) { inp.value = usd(v); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); } }
  else if (a === 'q-new') { draft = blank(t.dataset.t); if (v) draft.client = v; totals = null; H.go('quotes'); }
  else if (a === 'q-edit') { const p = q.projects.find(x => x.id === v); totals = null; stot = null; if (p && await openDraft(p, t.dataset.m || 'revise')) { const sc = t.dataset.scn && q.scenarios.find(x => x.id === t.dataset.scn); if (sc) applyScenario(draft, sc); if (draft.mode === 'revise') loadScTotals(p.id); H.go('quotes'); } }
  else if (!d) return;
  else if (a === 'leave') { const to = leave; if (v === 'discard' && to.startsWith('scn:')) { leave = null; d.dirty = false; await switchTo(to.slice(4)); } else if (v === 'discard') { leave = null; draft = null; totals = null; H.go(to); } else if (v === 'save') { H.render(); await save(); } else { leave = null; H.render(); } }
  else if (a === 'q-jump') { const el = document.getElementById(v), bar = $('.qjump'); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (bar ? bar.getBoundingClientRect().bottom : 0) - 10, behavior: 'smooth' }); }
  else if (a === 'q-proj') location.hash = 'project-' + d.project_id; // the unsaved-changes prompt still applies
  else if (a.startsWith('scn-')) await scnDo(a, v);
  else if (a === 'coord') { const i = d.coord.indexOf(v); i < 0 ? d.coord.push(v) : d.coord.splice(i, 1); H.render(); }
  else if (a === 'addstaff') { d.staffing.push({ person_id: null, role_id: null, hours: 0, note: '', dist: null }); H.render(); }
  else if (a === 'delstaff') { d.staffing.splice(+v, 1); H.render(); }
  else if (a === 'evenline') { d.staffing[+v].dist = null; refresh(); }
  else if (a === 'linedates') { const l = d.staffing[+v], o = t.dataset.o, n = pi(d.start) - pi(l.ask.start);
    if (o === 'even') l.dist = null; else if (o === 'shift' && n) { const mm = {}; for (const k in l.dist) mm[pOf(pi(k) + n)] = l.dist[k]; l.dist = mm; } delete l.ask; H.render(); }
  else if (a === 'outmove' || a === 'outdrop') { const l = d.staffing[+v], per = periods(d); if (!per.length) return;
    for (const k of Object.keys(l.dist)) if (!per.includes(k)) { if (a === 'outmove') { const to = k < per[0] ? per[0] : per[per.length - 1]; l.dist[to] = (+l.dist[to] || 0) + (+l.dist[k] || 0); } delete l.dist[k]; }
    l.hours = sum(Object.values(l.dist), x => +x || 0); refresh(); }
  else if (a === 'addpro') { d.pro.push({ label: '', n: '', hours: '', rate: '', note: '' }); H.render(); }
  else if (a === 'delpro') { d.pro.splice(+v, 1); H.render(); }
  else if (a === 'addexp') { d.expenses.push({ cat: 'other', label: '', amount: '', type: 'markup', note: '' }); H.render(); }
  else if (a === 'delexp') { d.expenses.splice(+v, 1); H.render(); }
  else if (a === 'addpay') { d.payments.push({ label: '', service: 0, pass: 0, due: d.end || '' }); H.render(); }
  else if (a === 'delpay') { d.payments.splice(+v, 1); H.render(); }
  else if (a === 'fitdraft') { if (!totals) return; if (!d.payments.length) d.payments.push({ label: 'On delivery', service: 0, pass: 0, due: d.end || '' });
    const l = d.payments[d.payments.length - 1], rest = sum(d.payments, x => (+x.service || 0) + (+x.pass || 0)) - (+l.service || 0); l.service = Math.max(0, Math.round((+totals.price || 0) - rest)); H.render(); }
  else if (a === 'save') await save();
  else if (a === 'kind-go') { closeDlg(); await save(true); }
  else if (a === 'cancel') { const back = d.project_id ? 'project-' + d.project_id : 'quotes'; draft = null; totals = null; leave = null; H.go(back); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && cal) closeCal(); });
document.addEventListener('change', e => {
  if (draft && e.target.id === 'b-coord-add') { if (e.target.value && !draft.coord.includes(e.target.value)) { draft.coord.push(e.target.value); draft.dirty = true; } H.render(); return; }
  if (draft && e.target.id === 'b-assumed') { draft.assumed = e.target.checked; draft.dirty = true; return; }
  const t = e.target, d = draft, k = t.dataset.k; if (!d || !k || t.dataset.role) return;
  if ((k === 'start' || k === 'end') && t.dataset.y === undefined) {
    const typed = parseUS(t.value); if (typed && typed !== d[k]) { t.value = usd(d[k]); toast(k === 'start' ? 'Start moved to ' + dlabel(d[k]) + '. Projects start on the 1st or the 16th' : 'End moved to ' + dlabel(d[k]) + '. Projects end on the 15th or the last day of the month'); }
    if (d._drawn && (d._drawn.start !== d.start || d._drawn.end !== d.end)) { d.staffing.forEach(l => { if (l.dist && !l.ask && d._drawn.start) l.ask = { start: d._drawn.start }; }); d.assumed = false; H.render(); }
  }
  else if (k === 'type' || k === 'client' || k === 'cat' || k === 'who') {
    if (k === 'type' && d.type === 'client' && kindChanged(d)) d.indirect = H.settings.default_indirect_pct ?? 0.10; // an internal plan has none
    if (k === 'type' || k === 'client') { const fo = d.followOn && q.projects.find(x => x.id === d.followOn); if (fo && d.type === 'client' && fo.client_id !== d.client) d.followOn = ''; } // a follow-on belongs to the same client
    H.render();
  }
});
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k, d = draft; if (!d || t.dataset.role || !(k || t.dataset.c)) return; let V = t.value;
  if (t.dataset.date !== undefined) { const iso = parseUS(V), empty = !V.trim(); t.classList.toggle('bad', !iso && !empty); if (!iso && !empty) return; V = iso || '';
    if (V && (k === 'start' || k === 'end') && t.dataset.y === undefined) V = snapD(V, k); }
  d.dirty = true;
  if (t.dataset.c) { const l = d.staffing[+t.dataset.s], per = periods(d); if (!l.dist) { l.dist = {}; per.forEach(s => l.dist[s] = r1((+l.hours || 0) / per.length)); }
    l.dist[t.dataset.c] = Math.max(0, +t.value || 0); l.hours = sum(Object.values(l.dist), x => +x || 0); refresh(); return; }
  if (t.dataset.s !== undefined) { const l = d.staffing[+t.dataset.s];
    if (k === 'hours') { l.hours = Math.max(0, +t.value || 0); l.dist = null; } else if (k === 'note') { l.note = t.value; return; }
    else { const [ty, id] = t.value.split(':'); l.person_id = ty === 'p' ? id : null; l.role_id = ty === 'r' ? id : null; } }
  else if (t.dataset.e !== undefined) { const x = d.expenses[+t.dataset.e]; x[k] = k === 'amount' ? H.num(t.value) : t.value; if (k === 'cat' && t.value === 'prize') x.type = 'pass'; }
  else if (t.dataset.f !== undefined) { const x = d.pro[+t.dataset.f]; x[k] = (k === 'label' || k === 'note') ? t.value : k === 'rate' ? H.num(t.value) : (+t.value || 0); }
  else if (t.dataset.y !== undefined) { const x = d.payments[+t.dataset.y]; x[k] = (k === 'service' || k === 'pass') ? H.num(t.value) : V; }
  else if (k === 'indirect' || k === 'adj') d[k] = (+t.value || 0) / 100;
  else if (k === 'target') d.target = t.value.trim() === '' ? '' : H.num(t.value);
  else d[k] = V;
  if (k === 'start' || k === 'end' || k === 'name' || k === 'desc' || k === 'newClient' || k === 'label' || k === 'reason') return;
  refresh();
});
