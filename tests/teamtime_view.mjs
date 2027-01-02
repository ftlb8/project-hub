// Renders Team time against fake data. No network, no database.
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
const listeners = {};
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener(n, f) { listeners[n] = f; } };
globalThis.window = { addEventListener() {} };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const lastD = iso => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
const period = { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0),
  pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); },
  endP: s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + String(lastD(s)).padStart(2, '0') };
const roles = [{ id: 'r1', name: 'Engineer' }];
const people = [['a', 'Ann Admin', 'admin'], ['b', 'Bea Novak', 'coord'], ['c', 'Chen Wu', 'coord'], ['d', 'Dev Rao', 'coord'], ['z', 'Zed Gone', 'none']].map(([id, name, access_level]) => ({ id, name, role_id: 'r1', access_level, weekly_hours: 40, start_date: '2026-01-01' }));
const cats = [{ id: 'c1', name: 'Admin', type: 'general', description: 'Meetings', active: true, sort: 1 }, { id: 'c2', name: 'Vacation', type: 'time_off', description: '', active: true, sort: 2 }];
const projects = [{ id: 'p1', name: 'Alpha', type: 'client', client_id: 'k1', stage: 'active' }, { id: 'p2', name: 'Hub', type: 'internal', client_id: null, stage: 'active' }];
const P = '2026-11-01', CB = { corrected_by: 'a', corrected_at: '2026-11-20T10:00:00Z' };
let logs, entries, today = '2026-11-28', me = people[0], admin = true;
const reset = () => {
  logs = [{ person_id: 'a', period_start: P, unit: 'percent', expected_hours: 88, updated_at: '2026-11-17T10:00:00Z' }, { person_id: 'b', period_start: P, unit: 'hours', expected_hours: 88, updated_at: '2026-11-18T10:00:00Z' }, { person_id: 'c', period_start: P, unit: 'percent', expected_hours: 88, updated_at: '2026-11-19T10:00:00Z' }];
  entries = [['a', 'p1', null, 60, 52.8], ['a', null, 'c1', 40, 35.2], ['b', 'p1', null, 50, 50], ['b', 'p2', null, 38, 38],
    ['c', 'p1', null, 55, 48.4, { ...CB, original_value: 70 }], ['c', null, 'c1', 25, 22, { ...CB, original_value: 0 }], ['c', null, 'c2', 20, 17.6], ['c', 'p2', null, 0, 0, { ...CB, original_value: 10 }]]
    .map(([person_id, project_id, category_id, value, hours, x], i) => ({ id: 'e' + i, person_id, period_start: P, project_id, category_id, value, hours, ...(x || {}) }));
};
reset();
// like the real database: at most 1000 rows a call, whatever is asked for
const chain = data => { let r = [0, 1e9], by = []; const o = { select: () => o, order: c => (by.push(c), o), eq: () => o, range: (a, b) => (r = [a, b], o),
  then: f => Promise.resolve({ data: data.slice().sort((x, y) => { for (const c of by) if (x[c] !== y[c]) return x[c] < y[c] ? -1 : 1; return 0; }).slice(r[0], Math.min(r[1] + 1, r[0] + 1000)), error: null }).then(f) }; return o; };
window.Hub = { sb: { from: t => chain(t === 'time_categories' ? cats : t === 'time_logs' ? logs : t === 'time_entries' ? entries : []), rpc: () => Promise.resolve({ error: null }) },
  $: s => document.querySelector(s), esc: s => String(s ?? ''), dlabel: s => s ? MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + ', ' + s.slice(0, 4) : '–', MON, today: () => today, toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message); },
  render() {}, reloadAll: async () => {}, period, settings: { time_tracking_start: '2026-10-16', time_due_days: 7 }, data: { projects, clients: [{ id: 'k1', name: 'Acme' }] }, pages: {},
  db: { people, roles }, TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => roles.find(r => r.id === id), isAdmin: () => admin, seesAll: () => true, get me() { return me; } };
await import('../web/rows.js'); await import('../web/holidays.js'); await import('../web/teamtime.js');
const pg = window.Hub.pages.teamtime, bad = s => /undefined|NaN|\[object|>null</.test(s) ? 'BAD ' + (s.match(/.{0,70}(undefined|NaN|\[object|>null<).{0,40}/) || [''])[0] : 'ok';
let fails = 0; const check = (name, ok) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name); };
const count = (s, re) => (s.match(re) || []).length;
const hasAct = h => /class="[^"]*\bact\b/.test(h), onClick = listeners.click;
const clickOn = (act, v) => onClick({ target: { closest: () => ({ dataset: { act, v } }) } });

today = '2026-11-20';
await pg.load(); let html = pg.view(); pg.after();
check('default period is the latest closed one (Nov 1-15)', /<option value="2026-11-01" selected>/.test(html));
check('clean html (' + bad(html) + ')', bad(html) === 'ok');
check('3 of 4 logged (person with access none left out)', />3 of 4<\/b>logged/.test(html) && !/Zed Gone/.test(html));
check('nobody late: no act class anywhere', !hasAct(html));
check('corrected pill and logged pill', /pill">Corrected/.test(html) && /pill ok">Logged/.test(html));

today = '2026-11-28';
// Dev has not logged and it is after the due date: late
today = '2026-11-28'; html = pg.view();
check('Dev late: one Late pill', count(html, /pill risk">Late/g) === 1);
check('late person: exactly one stat act', count(html, /class="stat act"/g) === 1 && /1 late/.test(html));
check('late person sorted first', html.indexOf('Dev Rao') < html.indexOf('Ann Admin'));

// Not late yet: nobody act
today = '2026-11-20'; html = pg.view();
check('before the due date: no act, due-by text', !hasAct(html) && /due by Nov 22, 2026/.test(html));
today = '2026-11-28';

// where the time went: total equals the sum of entries
const sumE = Math.round(entries.reduce((x, e) => x + e.hours, 0) * 10) / 10;
const m = html.match(/<tr class="total"><td>Total<\/td><td class="n">(\d+)<\/td><td class="n">([\d.]+) h<\/td>/);
check('where the time went: total = sum of entries (' + (m && m[2]) + ' vs ' + sumE + ')', m && +m[2] === sumE && +m[1] === 3);
check('where the time went: general and time off line', /General work and time off: \d+% of logged hours/.test(html));
check('no editor when nobody is open', !/<input type="number"/.test(html) && count(html, /class="primary"/g) === 0);
check('time categories panel', /Time categories/.test(html) && /Add category/.test(html) && /Active projects are loggable automatically/.test(html));
check('time categories: saved rows, nothing open for editing, each with Edit and Deactivate or Reactivate', !/id="cat-name"|data-tt-cat=/.test(html) && (html.match(/data-act="tt-cat-edit"/g) || []).length === cats.length && (html.match(/data-act="tt-cat-active"/g) || []).length === cats.length);

// drive the real click handler: open Chen (corrected) as admin
await clickOn('tt-open', 'c');
html = pg.view();
check('admin editor: clean html (' + bad(html) + ')', bad(html) === 'ok');
check('admin editor: was / added by admin / removed', /was 70%/.test(html) && /added by admin/.test(html) && /removed, was 10%/.test(html));
check('admin editor: inputs, one primary, total pill 100%', count(html, /<input type="number"/g) >= 4 && count(html, /class="primary"/g) === 1 && /pill ok">100%/.test(html) && /Save correction/.test(html));
check('admin editor: fixed unit (no seg)', !/class="seg"/.test(html) && /The unit cannot change/.test(html));
await clickOn('tt-open', 'd');
html = pg.view();
check('admin editor for someone with no log: unit choice', /class="seg"/.test(html) && /Total 0% · 100% left/.test(html));

// project admin
admin = false; await clickOn('tt-open', 'd'); await clickOn('tt-open', 'c'); html = pg.view();
check('project admin: View button, no inputs, no primary', />View<\/button>/.test(html) && !/View or correct/.test(html) && !/<input type="number"/.test(html) && count(html, /class="primary"/g) === 0);
html = pg.view();
check('project admin: read-only detail shows was / added / removed', /was 70%/.test(html) && /added by admin/.test(html) && /removed, was 10%/.test(html) && bad(html) === 'ok');

// more entries than the database returns in one call: the newest period still counts in full (was 0 h for everyone past row 1000)
entries = [...Array.from({ length: 1100 }, (_, i) => ({ id: 'a' + String(i).padStart(5, '0'), person_id: 'z', period_start: '2026-10-16', project_id: 'p1', category_id: null, value: 1, hours: 1 })), ...entries];
await pg.load(); html = pg.view();
check('over 1000 entries: hours logged and Ann’s percentages still show', html.includes('<b>' + sumE + ' h</b>') && /Ann Admin[\s\S]*?88 h of 88 h/.test(html));
process.exit(fails ? 1 : 0);
