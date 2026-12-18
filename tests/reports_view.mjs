// Renders Reports against fake data. No network, no database.
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
const listeners = {}, clicked = [];
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener(n, f) { listeners[n] = f; },
  body: { appendChild() {} }, createElement: () => ({ click() { clicked.push(this); }, remove() {} }) };
globalThis.window = { addEventListener() {} };
let blobParts = null; const RealBlob = Blob; globalThis.Blob = class extends RealBlob { constructor(p, o) { super(p, o); blobParts = p; } };
URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const lastD = iso => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
const period = { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0),
  pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); },
  endP: s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + String(lastD(s)).padStart(2, '0') };
period.phead = s => `<th class="n per">${MON[+s.slice(5, 7) - 1]} ${+s.slice(8)}–${+period.endP(s).slice(8)}<small>${s.slice(0, 4)}</small></th>`;
const roles = [{ id: 'r1', name: 'Engineer' }];
const people = [['a', 'Ann Admin', 'admin'], ['b', 'Bea "B" Novak, Jr.', 'coord'], ['c', 'Chen Wu', 'coord'], ['d', 'Dev Rao', 'coord']].map(([id, name, access_level]) => ({ id, name, role_id: 'r1', access_level, weekly_hours: 40, start_date: '2026-01-01' }));
const cats = [{ id: 'c1', name: 'Admin', type: 'general', active: true, sort: 1 }, { id: 'c2', name: 'Vacation', type: 'time_off', active: true, sort: 2 }];
const projects = [{ id: 'p1', name: 'Alpha', type: 'client', client_id: 'k1', stage: 'active' }, { id: 'p2', name: 'Hub', type: 'internal', client_id: null, stage: 'active' }, { id: 'p3', name: 'Unused', type: 'client', client_id: 'k1', stage: 'active' }];
const P1 = '2026-10-16', P2 = '2026-11-01', P3 = '2026-11-16';
const logs = [['a', P1], ['b', P1], ['a', P2], ['b', P2], ['c', P2], ['a', P3]].map(([person_id, period_start]) => ({ person_id, period_start }));
const entries = [['a', P1, 'p1', null, 40], ['a', P1, null, 'c1', 10], ['b', P1, 'p2', null, 20], ['b', P1, null, 'c2', 10],
  ['a', P2, 'p1', null, 30], ['a', P2, 'p2', null, 10], ['b', P2, 'p1', null, 20], ['b', P2, null, 'c2', 8], ['c', P2, 'p1', null, 12], ['c', P2, null, 'c1', 6], ['a', P2, 'p3', null, 0],
  ['a', P3, 'p1', null, 5]].map(([person_id, period_start, project_id, category_id, hours], i) => ({ id: 'e' + i, person_id, period_start, project_id, category_id, hours }));
let today = '2026-11-28', me = people[0], sees = true, rendered = 0; const calls = [];
const chain = (table, data) => { const f = []; const o = { select: () => o, order: () => o, gte: (c, v) => (f.push(r => r[c] >= v), o), lte: (c, v) => (f.push(r => r[c] <= v), o), range: (a, b) => (o.r = [a, b], o),
  then: g => { if (table !== 'time_categories') calls.push(table); let d = data.filter(r => f.every(x => x(r))); if (o.r) d = d.slice(o.r[0], o.r[1] + 1); return Promise.resolve({ data: d, error: null }).then(g); } }; return o; };
window.Hub = { sb: { from: t => chain(t, t === 'time_categories' ? cats : t === 'time_logs' ? logs : t === 'time_entries' ? entries : []) },
  $: s => document.querySelector(s), esc: s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), pct: n => isFinite(n) ? Math.round(n * 100) + '%' : '–', MON, today: () => today, toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message); },
  render() { rendered++; }, period, settings: { time_tracking_start: '2026-10-16' }, data: { projects }, pages: {}, db: { people, roles },
  isAdmin: () => true, seesAll: () => sees, get me() { return me; } };
await import('../web/reports.js');
const pg = window.Hub.pages.reports, bad = s => /undefined|NaN|\[object|>null</.test(s) ? 'BAD ' + (s.match(/.{0,70}(undefined|NaN|\[object|>null<).{0,40}/) || [''])[0] : 'ok';
let fails = 0; const check = (name, ok) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name); };
const count = (s, re) => (s.match(re) || []).length;
const rows = s => [...s.matchAll(/<tr( class="(\w+)")?>(.*?)<\/tr>/g)].map(m => ({ cls: m[2] || '', cells: [...m[3].matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map(c => c[1].replace(/<[^>]+>/g, '')) }));
const onClick = listeners.click, onChange = listeners.change;
const clickOn = (act, v) => onClick({ target: { closest: () => ({ dataset: { act, v } }) } });
const pick = (k, value) => onChange({ target: { dataset: { [k]: '' }, value } });

await pg.load(); let html = pg.view(); pg.after();
check('default range: last closed (Nov 1) back to the tracking start (Oct 16): 2 periods', /<option value="2026-10-16" selected>/.test(html) && /<option value="2026-11-01" selected>/.test(html) && count(html, /class="n per"/g) === 2);
check('clean html (' + bad(html) + ')', bad(html) === 'ok');
check('h1 and sub', /<h1>Reports<\/h1>/.test(html) && /Logged time across half-months\. Estimates are not included\./.test(html));
const tiles = [...html.matchAll(/<div class="stat"><span>(.*?)<\/span><b>(.*?)<\/b><small>(.*?)<\/small>/g)].map(m => m.slice(1));
check('tiles: hours logged 166 h', tiles[0] && tiles[0][0] === 'Hours logged' && tiles[0][1] === '166 h');
check('tiles: on client projects 69% of time worked (102 / (166 - 18))', tiles[1] && tiles[1][1] === '69%' && tiles[1][2] === 'of time worked');
check('tiles: logs 5 from 3 people', tiles[2] && tiles[2][1] === '5' && tiles[2][2] === 'from 3 people');
check('controls: from/to, seg with By project pressed, Download CSV', /data-rp-from/.test(html) && /data-rp-to/.test(html) && /aria-pressed="true">By project/.test(html) && /aria-pressed="false">By person/.test(html) && /Download CSV/.test(html) && !/disabled/.test(html));

let t = rows(html);
check('by project: group bands in order', JSON.stringify(t.filter(r => r.cls === 'grp').map(r => r.cells[0])) === JSON.stringify(['Client projects', 'Internal and misc. projects', 'General work', 'Time off']));
const alpha = t.find(r => r.cells[0] === 'Alpha');
check('by project: Alpha per period, total and share', alpha && alpha.cells.join('|') === 'Alpha|40|62|102|61%');
check('by project: header has the periods, Total and Share', t[0].cells.join('|') === 'Project or category|Oct 16–312026|Nov 1–152026|Total|Share');
check('by project: zero hours shown as a dash, zero-hour entry gives no row', t.find(r => r.cells[0] === 'Hub').cells.join('|') === 'Hub|20|10|30|18%' && !t.some(r => r.cells[0] === 'Unused') && t.find(r => r.cells[0] === 'Admin').cells.join('|') === 'Admin|10|6|16|10%');
check('by project: Vacation row', t.find(r => r.cells[0] === 'Vacation').cells.join('|') === 'Vacation|10|8|18|11%');
check('by project: total row', t[t.length - 1].cls === 'total' && t[t.length - 1].cells.join('|') === 'Total|80|86|166|100%');
check('by project: a group of one item has no subtotals (its row says it)', /<tr class="grp"><td>Client projects<\/td>(<td><\/td>){4}<\/tr>/.test(html));
check('by project: table is sticky, has its Total column marked and is in .scroll', /<div class="scroll"><table class="stick tc4">/.test(html));

await clickOn('rp-view', 'person'); html = pg.view(); t = rows(html);
check('view switch re-rendered without a fetch', rendered === 1 && calls.length === 3 && /aria-pressed="true">By person/.test(html));
check('by person: header', t[0].cells.join('|') === 'Person|Client projects|Internal and misc. projects|General work|Time off|Total|On client projects|Periods logged');
check('by person: sorted by name, person without data left out', t.slice(1, -1).map(r => r.cells[0]).join('|') === 'Ann Admin|Bea &quot;B&quot; Novak, Jr.|Chen Wu');
check('by person: Ann row and 78% utilisation, 2 of 2', t[1].cells.join('|') === 'Ann Admin|70|10|10|–|90|78%|2 of 2');
check('by person: Bea 50% (time off excluded from the base)', t[2].cells.slice(1).join('|') === '20|20|–|18|58|50%|2 of 2');
check('by person: Chen 1 of 2 periods', t[3].cells.slice(1).join('|') === '12|–|6|–|18|67%|1 of 2');
check('by person: total row', t[4].cls === 'total' && t[4].cells.join('|') === 'Total|102|30|16|18|166|69%|5 logs');
check('by person: clean html (' + bad(html) + ')', bad(html) === 'ok');

// CSV for this view, then the by-project one
const csvOf = async () => { clicked.length = 0; blobParts = null; await clickOn('rp-csv'); return blobParts && blobParts[0]; };
let csv = await csvOf();
check('csv person: file name', clicked.length === 1 && clicked[0].download === 'hub-time-by-person-2026-10-16-to-2026-11-01.csv');
check('csv person: BOM, header, quoted name with comma and quotes, CRLF', csv && csv.startsWith('﻿Person,Client projects,') && csv.includes('"Bea ""B"" Novak, Jr.",20,20,0,18,58,50,2,2\r\n') && csv.includes('Ann Admin,70,10,10,0,90,77.8,2,2\r\n') && csv.endsWith('Total,102,30,16,18,166,68.9,5,\r\n'));
await clickOn('rp-view', 'project'); csv = await csvOf();
check('csv project: file name', clicked[0].download === 'hub-time-by-project-2026-10-16-to-2026-11-01.csv');
check('csv project: text', csv === '﻿' + ['Group,Project or category,"Oct 16–31, 2026","Nov 1–15, 2026",Total,Share of all hours (%)', 'Client projects,Alpha,40,62,102,61.4', 'Internal and misc. projects,Hub,20,10,30,18.1', 'General work,Admin,10,6,16,9.6', 'Time off,Vacation,10,8,18,10.8', 'Total,,80,86,166,100'].join('\r\n') + '\r\n');

// charts and filters
const onChangeAll = ev => onChange(ev);
const tick = (attr, value, checked) => onChangeAll({ target: { dataset: attr, value, checked } });
html = pg.view();
check('project chart: a bar per project, longest first, coloured by type of work', /<div class="panel rc">/.test(html) && /class="rc-name" title="Alpha">Alpha</.test(html) && html.indexOf('title="Alpha"') < html.indexOf('title="Hub"') && /data-tip="Alpha\nClient projects: 102 h · 100%"/.test(html) && /Client projects <b>102 h<\/b>/.test(html));
check('pickers: All people, All projects, no reset', />All people</.test(html) && />All projects</.test(html) && !/rp-reset/.test(html));
await clickOn('rp-open', 'people'); html = pg.view();
check('people list: open, one row per person with hours, Only buttons', /class="rp-pop" data-pop="people"/.test(html) && count(html, /data-rp-item="people"/g) === 3 && count(html, /data-act="rp-only"/g) === 3);
tick({ rpItem: 'people' }, 'b', false); html = pg.view();
check('untick Bea: 2 people, totals without her (166 - 58 = 108)', />2 people</.test(html) && /<b>108 h<\/b>/.test(html) && /rp-reset/.test(html) && /from 2 people/.test(html));
const onlyBtn = { dataset: { act: 'rp-only', v: 'people', k: 'c' } }; onClick({ target: { closest: s => s === '.rp-pick' ? {} : onlyBtn } }); html = pg.view();
check('Only Chen: named in the picker, 18 h', />Chen Wu</.test(html) && /<b>18 h<\/b>/.test(html));
await clickOn('rp-all', 'people'); await clickOn('rp-open', 'targets'); html = pg.view();
check('Select all people again; projects list grouped', />All people</.test(html) && /data-rp-grp="targets" data-v="Client projects"/.test(html) && /data-rp-grp="targets" data-v="Time off"/.test(html));
tick({ rpGrp: 'targets', v: 'Time off' }, undefined, false); html = pg.view();
check('untick the Time off group: 148 h, People tile', /<b>148 h<\/b>/.test(html) && /<span>People<\/span><b>3<\/b>/.test(html) && !/title="Vacation"/.test(html));
await clickOn('rp-none', 'targets'); html = pg.view();
check('Clear projects: says nothing matches, no table', /Nothing logged matches the people and projects picked/.test(html) && !/<table/.test(html));
await clickOn('rp-reset'); await clickOn('rp-view', 'time'); html = pg.view(); t = rows(html);
check('over time: a column per half-month, table by type of work', count(html, /class="rc-col"/g) === 2 && t[0].cells[0] === 'Type of work' && t.find(r => r.cells[0] === 'Client projects').cells.join('|') === 'Client projects|40|62|102|61%');
await clickOn('rp-split', 'person'); html = pg.view(); t = rows(html);
check('over time by person: rows are people', t.slice(1, -1).map(r => r.cells[0]).join('|') === 'Ann Admin|Bea &quot;B&quot; Novak, Jr.|Chen Wu' && t[1].cells.join('|') === 'Ann Admin|50|40|90|54%');
csv = await csvOf();
check('csv over time by person', clicked[0].download === 'hub-time-over-time-by-person-2026-10-16-to-2026-11-01.csv' && csv.includes('Ann Admin,50,40,90,54.2\r\n') && csv.endsWith('Total,80,86,166,100\r\n'));
await clickOn('rp-split', 'project'); html = pg.view();
check('over time by project: the project table', /Project or category/.test(html) && /Alpha/.test(html));
await clickOn('rp-view', 'project'); html = pg.view();
check('back to by project: split falls back to type of work', /data-v="group" aria-pressed="true"/.test(html) && bad(html) === 'ok');

// range changes: same range does not refetch, a new one does
calls.length = 0; rendered = 0;
await pick('rpTo', '2026-11-01'); check('same range: no fetch, re-render', calls.length === 0 && rendered === 1);
await pick('rpTo', '2026-11-16'); html = pg.view();
check('new range: refetch (logs + entries), 3 periods, totals 171 h', calls.length === 2 && count(html, /class="n per"/g) === 3 && rows(html).pop().cells.join('|') === 'Total|80|86|5|171|100%');
await pick('rpFrom', '2026-11-16'); await pick('rpTo', '2026-10-16'); html = pg.view();
check('From after To is swapped (Oct 16 to Nov 16)', /<option value="2026-10-16" selected>/.test(html) && /<option value="2026-11-16" selected>/.test(html) && count(html, /class="n per"/g) === 3);
await pick('rpFrom', '2026-11-16'); await pick('rpTo', '2026-11-16'); html = pg.view();
check('single period: tiles from range', /<b>5 h<\/b>/.test(html) && /from 1 person/.test(html));

// empty state
today = '2026-11-28'; logs.length = 0; entries.length = 0; await pick('rpFrom', '2026-10-16'); await pick('rpTo', '2026-11-01'); html = pg.view();
check('empty: sentence, no table, no tiles, download disabled', /Nothing is logged from Oct 16–31, 2026 to Nov 1–15, 2026\./.test(html) && !/<table/.test(html) && !/class="stat"/.test(html) && /<button class="r-dl" data-act="rp-csv" disabled>/.test(html) && bad(html) === 'ok');
clicked.length = 0; await clickOn('rp-csv'); check('empty: no download', clicked.length === 0);

// a coordinator cannot see the page or load its data
sees = false; me = people[1]; calls.length = 0; await pg.load(); html = pg.view();
check('coordinator: nothing loaded, page shows the access message', calls.length === 0 && /open to admins and project admins/.test(html) && !/<table/.test(html) && !/data-rp-from/.test(html));
process.exit(fails ? 1 : 0);
