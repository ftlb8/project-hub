// Deliverables: status and ready-to-invoice rules, the project panel, the Deliveries page, signing with a contract, and the Home lines. Fake data, no network.
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() { this.focused = true; }, classList: { add() {}, remove() {}, toggle() {} } });
const listeners = {};
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); } };
globalThis.window = { addEventListener() {} };
globalThis.confirm = () => { throw new Error('browser confirm used'); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const period = { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0), pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); }, phead: s => '<th>' + s + '</th>', endP: s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + '28' };
const people = [['a', 'Ann Admin', 'admin'], ['p', 'Pia Padmin', 'padmin'], ['o', 'Olu Owner', 'owner'], ['b', 'Bea Novak', 'coord'], ['d', 'Dev Rao', 'coord']].map(([id, name, access_level]) => ({ id, name, role_id: 'r1', access_level, weekly_hours: 40, project_share: .8, start_date: '2026-01-01' }));
const roles = [{ id: 'r1', name: 'Engineer' }];
const [ann, pia, olu, bea, dev] = people;
let me = ann, today = '2026-11-28', rendered = 0, toasts = [], fails = [], writes = [], rpcs = [], errs = {};

const proj = (id, name, stage, owner_id, extra) => ({ id, name, type: 'client', client_id: 'k1', stage, owner_id, programme_id: null, start_date: '2026-10-01', end_date: '2027-03-31', description: '', won_on: stage === 'quote' ? null : '2026-10-02', created_by: 'a', created_at: '2026-11-01T10:00:00Z', updated_by: 'o', updated_at: '2026-11-02T10:00:00Z', ...(extra || {}) });
const projects = [proj('p1', 'Alpha', 'active', 'o'), proj('p2', 'Beta', 'active', 'a', { programme_id: 'g1' }), proj('p3', 'Gamma', 'quote', 'o'), proj('p4', 'Delta plan', 'quote', 'o', { type: 'internal', client_id: null }),
  proj('p5', 'Echo', 'completed', 'o'), proj('p6', 'Radiant', 'active', 'o', { type: 'internal', client_id: null })];
const coords = [{ project_id: 'p1', person_id: 'b' }];
const base = (stage, internal) => ({ stage, internal, started: stage === 'active' || stage === 'completed', hours_assumed: true, current_version: 'v', baseline_version: 'v', reforecast: false, hours: 160, actual_hours: 60, remaining_hours: 100,
  pro: { budget: 1000, actual: 400, forecast: 1000 }, markup: { budget: 1000, actual: 0, forecast: 1000 }, pass: { budget: 2000, actual: 0, forecast: 2000 }, elapsed: .47, consumed: .33, health: null,
  lines: [{ id: 'l', person_id: 'b', role_id: null, note: '', hours: 160, manual: false, actual_hours: 60, remaining_hours: 100 }], versions: [{ id: 'v', kind: 'original', note: '', created_at: '2026-11-01T11:00:00Z', is_current: true, is_baseline: true, by: 'Ann', hours: 160 }] });
const moneyPart = { price: 40000, contracted: true, suggested: 26200, budget: 26200, staff_price: 20000, staff_cost: 9560, indirect: 2200, indirect_pct: .1, own: 15760, overhead: 3068, oh_staff_pct: .3, oh_other_pct: .1, over: .04,
  base: { price: 40000, staff_cost: 9560, pro: 1000, markup: 1000, pass: 2000, indirect: 2200, overhead: 3068, own: 15760, margin: 24240 }, actual: { staff_cost: 3585, staff_price: 7500, indirect: 790, overhead: 1115, own: 4775, cost: 8690 }, forecast: { staff_cost: 9560, indirect: 2200, overhead: 3068, own: 15760, margin: 24240 } };
const overview = () => projects.map(p => ({ project_id: p.id, ...base(p.stage, p.type === 'internal'), ...(me.access_level === 'coord' ? {} : moneyPart) }));

const dv = (id, project_id, name, due_date, responsible_id, delivered_on, extra) => ({ id, project_id, name, due_date, responsible_id, delivered_on: delivered_on || null, link: '', note: '', sort: 0, ...(extra || {}) });
const baseDeliverables = () => [dv('v1', 'p1', 'Report 1', '2026-11-10', 'o', '2026-11-12', { link: 'https://example.com/r1' }), dv('v2', 'p1', 'Report 2', '2026-11-20', 'b', null, { note: 'Needs the data room' }), dv('v3', 'p1', 'Report 3', '2026-12-05', 'b'),
  dv('v4', 'p1', 'Report 4', '2026-12-30', null), dv('v5', 'p1', 'Report 5', null, null), dv('v6', 'p2', 'Beta rules', '2026-11-25', 'a'), dv('v7', 'p2', 'Beta old', '2026-07-01', 'a', '2026-08-01'),
  dv('v8', 'p2', 'Beta list', '2026-11-18', 'a', '2026-11-20'), dv('v9', 'p5', 'Echo wrap', '2026-11-27', 'o'), dv('v10', 'p2', 'Beta launch', '2026-12-03', 'b')];
const basePayments = () => [{ id: 'y1', project_id: 'p1', label: 'On report 1', service_amount: 20000, pass_amount: 0, due_date: '2026-10-05', status: 'planned', sort: 1, deliverable_id: 'v1' },
  { id: 'y2', project_id: 'p1', label: 'On report 4', service_amount: 20000, pass_amount: 0, due_date: '2027-02-05', status: 'planned', sort: 2, deliverable_id: 'v4' },
  { id: 'y3', project_id: 'p1', label: 'Paid one', service_amount: 0, pass_amount: 0, due_date: '2026-10-05', status: 'invoiced', invoiced_on: '2026-10-06', sort: 3, deliverable_id: 'v1' },
  { id: 'y4', project_id: 'p2', label: 'On a date', service_amount: 0, pass_amount: 0, due_date: '2026-12-05', status: 'planned', sort: 1, deliverable_id: null }];
const tables = { deliverables: baseDeliverables(), payments: basePayments(), project_money: { contract_url: 'https://example.com/c' }, actual_hours: [], staff_lines: [], pro_lines: [], cost_lines: [], actual_costs: [], client_details: [] };

const chain = t => { const f = { op: null, w: null }; const o = {};
  for (const m of ['select', 'order', 'gte', 'lte', 'maybeSingle', 'single']) o[m] = () => o;
  o.eq = (c, v) => { if (f.w) f.w.eq = [c, v]; return o; };
  for (const op of ['insert', 'update', 'delete', 'upsert']) o[op] = row => { f.op = op; f.w = { t, op, row }; writes.push(f.w); return o; };
  o.then = g => Promise.resolve(f.op ? { data: null, error: errs[t + '.' + f.op] || null } : { data: tables[t] || [], error: null }).then(g); return o; };
const rpc = (n, args) => { rpcs.push({ n, args }); return Promise.resolve({ data: n === 'projects_overview' ? overview() : n === 'project_hours' ? [] : null, error: errs['rpc.' + n] || null }); };
window.Hub = { sb: { from: chain, rpc }, $: s => document.querySelector(s), esc: s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), money: n => '$' + Math.round(n), pct: n => Math.round(n * 100) + '%', MON,
  dlabel: s => s ? MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + ', ' + s.slice(0, 4) : '–', usd: s => s && s.length === 10 ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '',
  parseUS: v => { const m = /^\s*(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\s*$/.exec(v || ''); if (!m) return null; const mo = +m[1], da = +m[2], y = +m[3]; if (mo < 1 || mo > 12 || da < 1 || da > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null; return y + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0'); },
  today: () => today, toast: m => toasts.push(m), fail(w, e) { fails.push(w + ': ' + (e && e.message)); window.Hub.toast(w + ': ' + (e && e.message)); }, render() { rendered++; }, reloadAll: async () => { for (const p of Object.values(window.Hub.pages)) if (p.load) await p.load(); }, go() {}, period, settings: {},
  data: { projects, coords, clients: [{ id: 'k1', name: 'Acme' }], programmes: [{ id: 'g1', name: 'Northwind Series', client_id: 'k1' }] }, pages: { time: {} }, db: { people, roles }, TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => roles.find(r => r.id === id), P: id => people.find(p => p.id === id), activeOn: () => true,
  isAdmin: () => me.access_level === 'admin', seesAll: () => ['admin', 'padmin'].includes(me.access_level), get me() { return me; } };
await import('../web/projects.js'); await import('../web/deliveries.js'); await import('../web/home.js');
const pg = window.Hub.pages, H = window.Hub;
let fl = 0; const check = (name, ok) => { if (!ok) fl++; console.log(ok ? 'ok  ' : 'FAIL', name); };
const count = (s, re) => (s.match(re) || []).length;
const bad = s => /undefined|NaN|\[object|>null</.test(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const as = async who => { me = who; await pg.projects.load(); await pg.deliveries.load(); await pg.home.load(); };
// The project page is split into tabs; the checks read all of them, one after the other.
const page = async id => { pg.project.view('project-' + id); await sleep(10); return ['overview', 'budget', 'delivery', 'money'].map(k => { window.Hub.proj.setTab(k); return pg.project.view('project-' + id); }).join('\n'); };
const panelOf = h => (h.match(/<div class="panel" id="deliverables-panel">.*?(?=<div class="panel"|$)/s) || [''])[0];
const click = async (act, v, extra) => { const el = { tagName: 'BUTTON', dataset: { act, v, ...(extra || {}) } }; for (const f of listeners.click) await f({ target: { closest: s => (s === '[data-act]' || s.startsWith('[data-act^=')) ? el : null } }); };
const fire = async (type, el) => { for (const f of listeners[type] || []) await f({ target: el }); };
const reset = () => { writes = []; rpcs = []; toasts = []; fails = []; errs = {}; };
const calls = () => rpcs.filter(r => r.n !== 'projects_overview' && r.n !== 'project_hours'); // the reloads after a change also call the overview
const colourBlocks = h => count(h, /kblock|stat act|class="[^"]*\bhi\b/g), primaries = h => count(h, /class="primary[ "]/g);

/* ---------- status and ready to invoice ---------- */
await as(ann); const D = H.deliv, L = id => D.list().find(d => d.id === id);
check('status: delivered is ok with the date', JSON.stringify(D.status(L('v1'))) === '["ok","Delivered Nov 12, 2026"]');
check('status: not delivered and past due is late (risk)', JSON.stringify(D.status(L('v2'))) === '["risk","Late"]' && D.isLate(L('v2')));
check('status: due later is neutral "Due <date>"', JSON.stringify(D.status(L('v3'))) === '["","Due Dec 5, 2026"]' && !D.isLate(L('v3')));
check('status: no date is neutral "No date" and never late', JSON.stringify(D.status(L('v5'))) === '["","No date"]' && !D.isLate(L('v5')));
check('status: delivered after the due date is Delivered, not late', D.status(dv('x', 'p1', 'x', '2026-11-01', null, '2026-11-05'))[0] === 'ok');
check('status: due today is not late yet', !D.isLate(dv('x', 'p1', 'x', '2026-11-28', null)));
const pay = id => tables.payments.find(x => x.id === id);
check('ready: planned + delivered deliverable is ready', D.isReady(pay('y1')));
check('ready: planned but the deliverable is not delivered is not ready', !D.isReady(pay('y2')));
check('ready: invoiced is not ready, even when delivered', !D.isReady(pay('y3')));
check('ready: an instalment on a date (no deliverable) is not ready', !D.isReady(pay('y4')));
check('ready count for a money viewer is 1', D.readyCount() === 1);
await as(bea); check('ready count for a coordinator is 0 (instalments are not readable)', D.readyCount() === 0);

/* ---------- project page: panel, order, money rules ---------- */
await as(ann); let html = await page('p1'), pn = panelOf(html);
check('panel: present on an active project, before the invoices and payments panel', /Milestones and deliverables/.test(html) && html.indexOf('Milestones and deliverables') < html.indexOf('Invoices and payments') && !bad(html));
check('panel: first row is Contract signed with the signing date, status Done and an Open contract link', /Contract signed<\/b><\/td><td>Oct 2, 2026<\/td><td><span class="mut">–<\/span><\/td><td><span class="pill ok">Done<\/span><\/td>/.test(pn) && /<a class="lnk" href="https:\/\/example.com\/c"[^>]*>Open contract</.test(pn));
const order = ['Report 1', 'Report 2', 'Report 3', 'Report 4', 'Report 5'].map(n => pn.indexOf('<b>' + n + '</b>'));
check('panel: deliverables by due date, no date last', order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])) && order[0] > pn.indexOf('Contract signed'));
check('panel: status pills (delivered ok, late risk, due neutral, no date neutral)', /pill ok">Delivered Nov 12, 2026</.test(pn) && /pill risk">Late</.test(pn) && /pill ">Due Dec 5, 2026</.test(pn) && /pill ">No date</.test(pn));
check('panel: responsible, "–" when nobody, note as small text, Open link only when set', /Bea Novak/.test(pn) && /<small title="Needs the data room">Needs the data room<\/small>/.test(pn) && count(pn, />Open</g) === 1 && /href="https:\/\/example.com\/r1"/.test(pn));
check('panel: actions per row (Mark delivered for open, Undo for delivered, Edit, Remove)', count(pn, /data-act="dl-done"/g) === 4 && count(pn, /data-act="dl-undo"/g) === 1 && count(pn, /data-act="dl-edit"/g) === 5 && count(pn, /data-act="dl-remove"|data-act="dl-del"/g) === 5);
check('panel (money): instalment label shown, "Ready to invoice" watch pill only on the delivered one with a planned instalment', /On report 1, Paid one <span class="pill watch">Ready to invoice<\/span>/.test(pn) && /On report 4(?! <span)/.test(pn) && count(pn, /Ready to invoice/g) === 1);
check('panel: Add deliverable is an outlined button (not primary)', /<button data-act="dl-add"[^>]*>Add deliverable<\/button>/.test(pn) && !/primary|aria-pressed/.test(pn)); // aria-pressed would paint it as the filled chip
const pay_html = html.slice(html.indexOf('Invoices and payments'));
check('payments panel: "Raised when" select per instalment with every deliverable and "On a date"', count(pay_html, /data-paydel=/g) === 3 && /<option value="">On a date<\/option><option value="v1" >Report 1/.test(pay_html) && /data-paydel="y2"[^>]*><option value="">On a date<\/option>.*?<option value="v4" selected>Report 4/s.test(pay_html) && /Raised when/.test(pay_html));
check('payments panel: Ready to invoice pill next to the status of the ready instalment only', count(pay_html, /Ready to invoice/g) === 1 && /pill[^>]*>Overdue to invoice<\/span> <span class="pill watch">Ready to invoice/.test(pay_html));
check('project page (active, admin): no primary button added by the panel; one colour block at most', !/primary/.test(pn) && colourBlocks(html) <= 1);
check('contract panel on Overview: saved link with Edit, or a field with Add link', !/No contract linked yet/.test(html) && /id="p-contract"/.test(html) && (/data-act="p-ct-edit"/.test(html) || /data-act="p-ct-save"/.test(html)));

html = await page('p5'); check('completed project also has the panel, with its late deliverable', /Milestones and deliverables/.test(html) && /Echo wrap/.test(panelOf(html)) && /pill risk">Late</.test(panelOf(html)));
html = await page('p3'); check('quote (not signed): no panel', !/Milestones and deliverables/.test(html));
html = await page('p6'); pn = panelOf(html); check('internal project: "Project approved" row, no contract link text', /Project approved/.test(pn) && !/Open contract|No contract link/.test(pn));
tables.project_money = {}; await as(ann); html = await page('p1'); pn = panelOf(html);
check('no contract link (imported project): muted "No contract link"', /<span class="mut">No contract link<\/span>/.test(pn) && !/Open contract/.test(pn));
tables.project_money = { contract_url: 'https://example.com/c' };

for (const who of [bea, dev]) { await as(who); html = await page('p1'); pn = panelOf(html);
  check(`${who.access_level} ${who.name}: panel without instalments, money, contract or ready pills`, /Milestones and deliverables/.test(pn) && !/\$|On report|Ready to invoice|Open contract|No contract link/.test(pn) && !/On report|Ready to invoice|Instalment|Open contract|No contract link|Raised when/.test(html) && !bad(html));
  check(`${who.name}: can still add, deliver, edit and remove`, /data-act="dl-add"/.test(pn) && /data-act="dl-done"/.test(pn) && /data-act="dl-edit"/.test(pn) && /data-act="dl-del"/.test(pn)); }
await as(olu); html = await page('p1'); check('project owner (money viewer) sees instalments and the pill', /Ready to invoice/.test(panelOf(html)) && /On report 1/.test(panelOf(html)));

/* ---------- Deliveries page ---------- */
const view = () => pg.deliveries.view('deliveries'), setF = k => H.deliv.setFilter(k);
const rowsOf = h => [...h.matchAll(/<tr><td class="name"><b>([^<]*)<\/b>/g)].map(m => m[1]), bands = h => [...h.matchAll(/<tr class="grp[^"]*"><td colspan="\d">([^<]*)</g)].map(m => m[1]);
await as(ann); setF('open'); html = view();
check('deliveries: heading and sub line', /<h1>Deliveries<\/h1><p class="sub">What each project has to hand over, and what is ready to invoice\.<\/p>/.test(html) && !bad(html));
check('deliveries: filter row Open (default), Mine, Late, Delivered, Ready to invoice', JSON.stringify([...html.matchAll(/data-act="dl-filter" data-v="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map(m => [m[1], m[2], m[3]])) === JSON.stringify([['open', 'true', 'Open'], ['mine', 'false', 'Mine'], ['late', 'false', 'Late'], ['delivered', 'false', 'Delivered'], ['ready', 'false', 'Ready to invoice']]));
check('open: bands in order Late, Due in the next 14 days, Later, No date', JSON.stringify(bands(html)) === JSON.stringify(['Late', 'Due in the next 14 days', 'Later', 'No date']));
check('open: rows land in the right band and order (late by date, then soon, later, no date); delivered ones are left out', JSON.stringify(rowsOf(html)) === JSON.stringify(['Report 2', 'Beta rules', 'Echo wrap', 'Beta launch', 'Report 3', 'Report 4', 'Report 5']));
check('deliveries: project is a link with the programme name as small text', /<a class="lnk" href="#project-p2">Beta<\/a><small>Northwind Series<\/small>/.test(html) && /<a class="lnk" href="#project-p1">Alpha<\/a><\/td>/.test(html));
check('deliveries: Mark delivered on each open row, none on delivered rows', count(html, /data-act="dl-done"/g) === 7);
check('deliveries (money): instalment column and Ready to invoice pill', /<th>Instalment<\/th>/.test(html) && count(html, /Ready to invoice<\/span>/g) === 0 && /On report 4/.test(html));
setF('mine'); html = view(); check('mine: only mine (Ann is responsible for Beta rules), in bands', JSON.stringify(rowsOf(html)) === JSON.stringify(['Beta rules']) && JSON.stringify(bands(html)) === JSON.stringify(['Late']));
setF('late'); html = view(); check('late: all late, oldest first, no bands', JSON.stringify(rowsOf(html)) === JSON.stringify(['Report 2', 'Beta rules', 'Echo wrap']) && !bands(html).length);
setF('delivered'); html = view(); check('delivered: last 60 days only, newest first', JSON.stringify(rowsOf(html)) === JSON.stringify(['Beta list', 'Report 1']) && !/dl-done/.test(html) && /Delivered Nov 20, 2026/.test(html));
setF('ready'); html = view(); check('ready to invoice: the delivered deliverable with a planned instalment, with its label and pill', JSON.stringify(rowsOf(html)) === JSON.stringify(['Report 1']) && /On report 1, Paid one <span class="pill watch">Ready to invoice<\/span>/.test(html));
check('deliveries page: at most one primary, no colour block', primaries(html) <= 1 && colourBlocks(html) === 0);
setF('open'); await as(bea); html = view();
check('coordinator: no instalment column, no Ready to invoice filter or pill, no "$", no instalment labels', !/Instalment|Ready to invoice|\$|On report/.test(html) && count(html, /data-act="dl-filter"/g) === 4);
setF('ready'); html = view(); check('coordinator on the ready filter falls back to Open', /aria-pressed="true">Open</.test(html)); setF('open');
await as(ann);
const keepD = tables.deliverables; tables.deliverables = []; await as(ann);
const sentences = { open: 'Nothing is waiting to be delivered.', mine: 'Nothing is waiting on you.', late: 'Nothing is late.', delivered: 'Nothing has been delivered in the last 60 days.', ready: 'Nothing is ready to invoice.' };
for (const [k, s] of Object.entries(sentences)) { setF(k); html = view(); check('empty ' + k + ': one sentence', html.includes('class="mut">' + s + '</td>') && !bad(html)); }
setF('open'); tables.deliverables = keepD; await as(ann);
reset(); await click('dl-done', 'v2'); check('deliveries: Mark delivered sets delivered_on to today on that row, no link offer on the list', writes.length === 1 && writes[0].t === 'deliverables' && writes[0].op === 'update' && JSON.stringify(writes[0].row) === '{"delivered_on":"2026-11-28"}' && writes[0].eq.join() === 'id,v2' && /delivered/.test(toasts[0]));

/* ---------- panel actions: deliver, link, undo, add, edit, remove, errors ---------- */
await page('p1');
reset(); await click('dl-done', 'v3', { o: 'panel' });
check('panel: Mark delivered updates, then offers a link inline (optional)', writes[0] && writes[0].row.delivered_on === '2026-11-28' && /Add a link to it\?/.test(panelOf(await page('p1'))) && /id="dl-link"/.test(panelOf(await page('p1'))));
reset(); els['#dl-link'] = { ...mk(), value: 'javascript:alert(1)' }; await click('dl-linksave', 'v3');
check('link: a non-web link is refused', !writes.length && /http/.test(toasts[0]));
els['#dl-link'].value = 'https://drive.example.com/x'; await click('dl-linksave', 'v3');
check('link: a web link is saved on the deliverable', writes.length === 1 && JSON.stringify(writes[0].row) === '{"link":"https://drive.example.com/x"}' && !/Add a link to it\?/.test(panelOf(await page('p1'))));
await click('dl-done', 'v2', { o: 'panel' }); reset(); await click('dl-linkskip'); check('link: Skip closes the offer without writing', !writes.length && !/Add a link to it\?/.test(panelOf(await page('p1'))));
reset(); await click('dl-undo', 'v1'); check('Undo clears delivered_on', writes.length === 1 && JSON.stringify(writes[0].row) === '{"delivered_on":null}' && writes[0].eq.join() === 'id,v1');

reset(); await click('dl-add'); html = panelOf(await page('p1'));
check('add form opens inline: name, due date with calendar, responsible select of people, note', /id="dl-name"/.test(html) && /id="dl-due"[^>]*placeholder="MM\/DD\/YYYY"/.test(html) && /data-act="cal" data-for="dl-due"/.test(html) && /<select id="dl-resp"[^>]*><option value="">Not assigned<\/option>.*Ann Admin.*Dev Rao/s.test(html) && /id="dl-note"/.test(html));
await click('dl-save'); check('add: a name is required', !writes.length && /name/.test(toasts[0]));
await fire('input', { dataset: { dl: 'name' }, value: 'Kickoff deck', classList: { remove() {} } }); await fire('input', { dataset: { dl: 'due' }, value: '13/45/2026', classList: { remove() {} } });
reset(); await click('dl-save'); check('add: an invalid date is refused', !writes.length && /MM\/DD\/YYYY/.test(toasts[0]));
await fire('input', { dataset: { dl: 'due' }, value: '12/15/2026', classList: { remove() {} } }); await fire('change', { dataset: { dl: 'resp' }, value: 'b', classList: { remove() {} } }); await fire('input', { dataset: { dl: 'note' }, value: ' first look ', classList: { remove() {} } });
reset(); await click('dl-save');
check('add: inserts name, due date, responsible, note on this project', writes.length === 1 && writes[0].t === 'deliverables' && writes[0].op === 'insert' && JSON.stringify(writes[0].row) === JSON.stringify({ name: 'Kickoff deck', due_date: '2026-12-15', responsible_id: 'b', note: 'first look', project_id: 'p1', sort: 10, created_by: 'a' }));
await click('dl-add'); await fire('input', { dataset: { dl: 'name' }, value: 'Too early', classList: { remove() {} } }); reset(); errs['deliverables.insert'] = { message: 'Deliverables are added once the contract is signed' }; await click('dl-save');
check('add: a database error is shown to the person', fails.length === 1 && /Deliverables are added once the contract is signed/.test(toasts[0])); await click('dl-cancel'); reset();
await click('dl-edit', 'v2'); html = panelOf(await page('p1')); check('edit: the form opens with the current values and a Save changes button', /value="Report 2"/.test(html) && /value="11\/20\/2026"/.test(html) && /value="Needs the data room"/.test(html) && /<option value="b" selected>Bea Novak/.test(html) && />Save changes</.test(html));
await fire('input', { dataset: { dl: 'due' }, value: '', classList: { remove() {} } }); reset(); await click('dl-save');
check('edit: updates the row; an empty due date means no date', writes.length === 1 && writes[0].op === 'update' && writes[0].row.due_date === null && writes[0].row.name === 'Report 2' && writes[0].eq.join() === 'id,v2');
reset(); await click('dl-del', 'v2'); html = panelOf(await page('p1'));
check('remove: asks inline first (no browser confirm), nothing deleted yet', !writes.length && /Remove “Report 2”\?/.test(html) && /data-act="dl-delyes" data-v="v2"/.test(html) && /data-act="dl-delno"/.test(html));
check('remove: says the tied instalment goes back to its date for a deliverable with one', /Remove “Report 4”/.test((await click('dl-delno'), await click('dl-del', 'v4'), panelOf(await page('p1')))) && /goes back to its date/.test(panelOf(await page('p1'))));
await click('dl-delno'); await click('dl-del', 'v2'); reset(); await click('dl-delyes', 'v2'); check('remove: confirming deletes that row', writes.length === 1 && writes[0].op === 'delete' && writes[0].eq.join() === 'id,v2' && !/dl-delyes/.test(panelOf(await page('p1'))));
reset(); await fire('change', { dataset: { paydel: 'y2' }, value: 'v3' }); check('payments: "Raised when" saves on change to deliverable_id', writes.length === 1 && writes[0].t === 'payments' && JSON.stringify(writes[0].row) === '{"deliverable_id":"v3"}' && writes[0].eq.join() === 'id,y2');
reset(); await fire('change', { dataset: { paydel: 'y2' }, value: '' }); check('payments: "On a date" clears deliverable_id', JSON.stringify(writes[0].row) === '{"deliverable_id":null}');

/* ---------- signing ---------- */
await as(ann); html = await page('p3');
check('sign: client quote shows the contract link field (optional, placeholder) and Signed on with today, next to Signed price', /Signed price/.test(html) && /Link to the signed contract \(optional\)<input id="sign-url"[^>]*placeholder="Paste the Drive or Dropbox link, or add it later" value="https:\/\/example.com\/c"/.test(html) && !/id="sign-url"[^>]*required/.test(html) && /Signed on<span class="dt"><input id="sign-on"[^>]*value="11\/28\/2026"/.test(html) && /data-for="sign-on"/.test(html));
check('sign: the signed price comes before the link and the date, the won button after', html.indexOf('signed-price') < html.indexOf('sign-url') && html.indexOf('sign-url') < html.indexOf('sign-on') && html.indexOf('sign-on') < html.indexOf('data-o="won"'));
check('sign: quote page has one primary button and at most one colour block', primaries(html) === 1 && colourBlocks(html) <= 1);
tables.project_money = {}; await as(ann); html = await page('p3'); check('sign: no stored link means an empty field', /id="sign-url"[^>]*value=""/.test(html)); tables.project_money = { contract_url: 'https://example.com/c' }; await as(ann); await page('p3');
const won = async (url, on, price) => { reset(); els['#sign-url'] = { ...mk(), value: url }; els['#sign-on'] = { ...mk(), value: on }; els['#signed-price'] = { ...mk(), value: price == null ? '' : String(price) }; await click('p-stage', 'p3', { o: 'won' }); };
await won('', '11/20/2026', 42000); check('sign: no link is allowed and sends null', calls().length === 1 && calls()[0].n === 'sign_project' && calls()[0].args.p_contract_url === null && calls()[0].args.p_signed_on === '2026-11-20' && /Marked as won/.test(toasts[0]));
await won('   ', '11/20/2026'); check('sign: a blank link counts as no link', calls().length === 1 && calls()[0].args.p_contract_url === null);
await won('dropbox.com/x', '11/20/2026'); check('sign: link without http:// or https:// is blocked', !calls().length && /http:\/\/ or https:\/\//.test(toasts[0]) && els['#sign-url'].focused);
await won('https://x.example/c', 'soon'); check('sign: a bad date is blocked and focused', !calls().length && /MM\/DD\/YYYY/.test(toasts[0]) && els['#sign-on'].focused);
await won('https://x.example/c', '12/01/2026'); check('sign: a future date is blocked', !calls().length && /future/.test(toasts[0]));
await won('  https://x.example/c  ', '11/20/2026', 42000);
check('sign: sign_project called with price, trimmed link and date (set_stage not used)', calls().length === 1 && calls()[0].n === 'sign_project' && JSON.stringify(calls()[0].args) === JSON.stringify({ p_project: 'p3', p_signed_price: 42000, p_contract_url: 'https://x.example/c', p_signed_on: '2026-11-20' }) && /Marked as won/.test(toasts[0]));
await won('http://x.example/c', '11/28/2026'); check('sign: no price typed sends null, http:// accepted, today accepted', calls()[0].args.p_signed_price === null && calls()[0].args.p_contract_url === 'http://x.example/c' && calls()[0].args.p_signed_on === '2026-11-28');
await won('https://x.example/c', '11/20/2026'); reset(); errs['rpc.sign_project'] = { message: 'Add the link to the signed contract before marking this project as won' }; await click('p-stage', 'p3', { o: 'won' });
check('sign: a database refusal is shown', fails.length === 1 && /before marking this project as won/.test(toasts[0]));
html = await page('p4'); check('sign: internal project has no link or date field and keeps the price-free flow', !/sign-url|Signed on|Link to the signed contract/.test(html) && /Approve and start/.test(html));
reset(); els['#sign-url'] = { ...mk(), value: 'should not be read' }; await click('p-stage', 'p4', { o: 'won' }); check('sign: internal project calls sign_project without a link or date', calls().length === 1 && calls()[0].n === 'sign_project' && JSON.stringify(calls()[0].args) === JSON.stringify({ p_project: 'p4', p_signed_price: null, p_contract_url: null, p_signed_on: null }));
reset(); await click('p-stage', 'p3', { o: 'lost' }); await click('p-stage', 'p1', { o: 'completed' });
check('sign: lost and completed still use set_stage', calls().length === 2 && calls().every(r => r.n === 'set_stage') && calls()[0].args.p_action === 'lost' && calls()[1].args.p_action === 'completed' && !('p_signed_price' in calls()[0].args));
await as(bea); html = await page('p3'); check('sign: coordinators do not see signing fields', !/sign-url|Signed on|Signed price/.test(html));
/* ---------- super admin: change any field ---------- */
globalThis.confirm = () => true;
await as(ann); await click('p-hd', 'p4'); html = await page('p4'); check('super: a plain admin does not get the change-anything block', !/id="p-super"/.test(html) && /id="p-prog"/.test(html));
ann.is_super = true; html = await page('p4');
check('super: the super admin gets name, kind, client, stage, owner, dates and description', ['sa-name', 'sa-type', 'sa-client', 'sa-stage', 'sa-owner', 'sa-start', 'sa-end', 'sa-desc'].every(k => html.includes(`id="${k}"`)) && /Internal and misc\. project/.test(html));
const sa = async (o) => { reset(); const v = { name: 'Delta plan', type: 'internal', client: '', stage: 'quote', owner: 'o', start: '10/01/2026', end: '01/31/2027', desc: '', ...o };
  for (const k of Object.keys(v)) els['#sa-' + k] = { ...mk(), value: v[k] }; await click('sa-save', 'p4'); };
await sa({ type: 'client' }); check('super: client kind without a client is blocked', !writes.length && /needs a client/.test(toasts[0]));
await sa({ end: '09/01/2026' }); check('super: end before start is blocked', !writes.length && /before the start/.test(toasts[0]));
await sa({ start: '10/05/2026' }); check('super: a start off the half-month is blocked', !writes.length && /1st or the 16th/.test(toasts[0]));
await sa({ end: '01/20/2027' }); check('super: an end off the half-month is blocked', !writes.length && /15th or the last day/.test(toasts[0]));
await sa({ type: 'client', client: 'k1', name: '  Delta  ' }); check('super: internal to client saves kind, client and trimmed name in one update', writes.length === 1 && writes[0].t === 'projects' && writes[0].op === 'update' && writes[0].row.type === 'client' && writes[0].row.client_id === 'k1' && writes[0].row.name === 'Delta' && writes[0].eq.join() === 'id,p4' && /saved/.test(toasts[0]));
check('super: a blank description is saved as empty, not as missing', writes[0].row.description === '');
ann.is_super = false; await sa({ type: 'client', client: 'k1' }); check('super: a plain admin cannot save through this button', !writes.length);
await click('p-hd', ''); reset();
await as(olu); html = await page('p1'); check('active project page (owner): one primary, one colour block at most', html.split('<a class="back"').slice(1).every(t => primaries(t) === 1 && colourBlocks(t) <= 1)); // true on every tab

/* ---------- Home ---------- */
const home = async who => { await as(who); return pg.home.view(); };
const lines = h => [...h.matchAll(/<li><a(?: class="lnk")? href="#([^"]+)"([^>]*)>([^<]+)<\/a><\/li>/g)].map(m => [m[1], m[3], (m[2].match(/data-v="(\w+)"/) || [])[1]]);
const dlines = h => lines(h).filter(l => /deliverable|was due|instalment|more$/.test(l[1]) && !/time/.test(l[0]));
html = await home(ann);
check('home admin: own late item links to the project page', JSON.stringify(lines(html).filter(l => /Beta rules/.test(l[1]))) === JSON.stringify([['project-p2', 'Beta rules · Beta · was due Nov 25', undefined]]));
check('home admin: others\' late items are one line, not counted twice, with the Late filter', JSON.stringify(lines(html).filter(l => /late$/.test(l[1]) && /deliver/.test(l[1]))) === JSON.stringify([['deliveries', '2 other deliverables are late', 'late']]));
check('home admin: ready to invoice line with its filter', JSON.stringify(lines(html).filter(l => /ready/.test(l[1]))) === JSON.stringify([['deliveries', '1 instalment is ready to invoice', 'ready']]));
check('home admin: no colour block, one primary, no bad text', colourBlocks(html) === 0 && primaries(html) === 1 && !bad(html));
html = await home(bea);
check('home coordinator: own late item only, no instalment line, no count line', JSON.stringify(dlines(html).map(l => l[1])) === JSON.stringify(['Report 2 · Alpha · was due Nov 20']));
html = await home(olu);
check('home owner: own late item, plus others on projects they own (Report 2 on Alpha), not other people\'s projects (Beta)', JSON.stringify(dlines(html).map(l => l[1])) === JSON.stringify(['1 instalment is ready to invoice', 'Echo wrap · Echo · was due Nov 27', '1 other deliverable is late']));
html = await home(pia); check('home project admin: sees every late item (3), none of them hers', JSON.stringify(dlines(html).map(l => l[1])) === JSON.stringify(['1 instalment is ready to invoice', '3 deliverables are late']));
html = await home(dev); check('home unrelated coordinator: nothing about deliveries', !dlines(html).length);
// every late item belongs to the person: per-item lines are enough
const hold = tables.deliverables; tables.deliverables = baseDeliverables().map(d => d.id === 'v2' || d.id === 'v6' ? { ...d, responsible_id: 'o' } : d);
html = await home(olu); check('home: when all late items are mine, the per-item lines only (no count line)', JSON.stringify(dlines(html).map(l => l[1]).filter(t => /was due|late/.test(t))) === JSON.stringify(['Report 2 · Alpha · was due Nov 20', 'Beta rules · Beta · was due Nov 25', 'Echo wrap · Echo · was due Nov 27']));
tables.deliverables.push(dv('v11', 'p1', 'Report 11', '2026-11-26', 'o')); html = await home(olu);
check('home: more than 3 own late items: 3 lines then "and 1 more" to my deliveries', JSON.stringify(dlines(html).map(l => l[1]).filter(t => /was due|late|more/.test(t))) === JSON.stringify(['Report 2 · Alpha · was due Nov 20', 'Beta rules · Beta · was due Nov 25', 'Report 11 · Alpha · was due Nov 26', 'and 1 more']) && JSON.stringify(lines(html).find(l => l[1] === 'and 1 more')) === JSON.stringify(['deliveries', 'and 1 more', 'mine']));
tables.deliverables = hold;

html = await home(ann); let cu = html.match(/<div class="panel[^"]*" id="h-coming">.*?(?=<div class="panel)/s);
check('coming up: first panel, before Late; "<name> · <project> · due <date>" linking the project; See all deliveries', cu && html.indexOf('<h2>Coming up</h2>') < html.indexOf('<h2>Late</h2>') && html.indexOf('<h2>Late</h2>') < html.indexOf('<h2>Time</h2>') && />Beta launch · Beta · due Dec 3</.test(cu[0]) && /href="#project-p2"/.test(cu[0]) && /<a class="lnk" href="#deliveries" data-act="h-deliv" data-v="open">See all deliveries<\/a>/.test(cu[0]));
check('coming up (admin): only mine / owned / coordinated, undelivered, not late', count(cu[0], /<li><a class="lnk" href="#project-/g) === 1 && /^[^]*?<ul class="h-lines"><li><a class="lnk" href="#deliveries" data-act="h-deliv" data-v="ready">/.test(cu[0]));
html = await home(olu); cu = html.match(/<div class="panel[^"]*" id="h-coming">.*?(?=<div class="panel)/s);
check('coming up (owner): own projects in date order, no late, no delivered, no undated', JSON.stringify([...cu[0].matchAll(/>([^<]* · [^<]*)</g)].map(m => m[1])) === JSON.stringify(['Report 3 · Alpha · due Dec 5', 'Report 4 · Alpha · due Dec 30']));
html = await home(bea); cu = html.match(/<div class="panel[^"]*" id="h-coming">.*?(?=<div class="panel)/s);
check('coming up (coordinator): the coordinated project, and what she is responsible for elsewhere', JSON.stringify([...cu[0].matchAll(/>([^<]* · [^<]*)</g)].map(m => m[1])) === JSON.stringify(['Beta launch · Beta · due Dec 3', 'Report 3 · Alpha · due Dec 5', 'Report 4 · Alpha · due Dec 30']));
html = await home(dev); check('coming up: says nothing is due soon when there is none', /id="h-coming">.*?Nothing due soon\./s.test(html) && !/href="#project-/.test(html.split('id="h-coming"')[1].split('id="h-late"')[0]));
tables.deliverables = baseDeliverables().concat([dv('v12', 'p1', 'R12', '2026-12-06', 'o'), dv('v13', 'p1', 'R13', '2026-12-07', 'o'), dv('v14', 'p1', 'R14', '2026-12-08', 'o')]); html = await home(olu);
check('coming up: at most 4', count(html.match(/<div class="panel[^"]*" id="h-coming">.*?(?=<div class="panel)/s)[0], /<li><a class="lnk" href="#project-/g) === 4 && !/Report 4 · Alpha/.test(html)); tables.deliverables = hold;
check('home: "Deliveries" shortcut for every level', people.every(p => { me = p; return /<a href="#deliveries">Deliveries<\/a>/.test(pg.home.view()); }));
check('home: one primary and at most one colour block for every level', people.every(p => { me = p; const h = pg.home.view(); return primaries(h) === 1 && colourBlocks(h) <= 1; }));
await as(ann); for (const f of listeners.click) await f({ target: { closest: () => ({ dataset: { act: 'h-deliv', v: 'late' } }) } });
check('home link sets the Deliveries filter', H.deliv.filter() === 'late'); H.deliv.setFilter('open');

process.exit(fl ? 1 : 0);
