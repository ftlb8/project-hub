// Renders Home against fake data for each access level. No network, no database.
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
const listeners = {};
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); } };
globalThis.window = { addEventListener() {} };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const lastD = iso => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
const period = { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0),
  pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); },
  endP: s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + String(lastD(s)).padStart(2, '0') };
const roles = [{ id: 'r1', name: 'Engineer' }];
const people = [['a', 'Ann Admin', 'admin'], ['p', 'Pia Padmin', 'padmin'], ['o', 'Olu Owner', 'owner'], ['b', 'Bea Novak', 'coord'], ['d', 'Dev Rao', 'coord']].map(([id, name, access_level]) => ({ id, name, role_id: 'r1', access_level, weekly_hours: 40, start_date: '2026-01-01' }));
const proj = (id, name, stage, owner_id, extra) => ({ id, name, type: 'client', client_id: 'k1', stage, owner_id, programme_id: null, ...(extra || {}) });
const projects = [proj('p1', 'Alpha', 'active', 'o'), proj('p2', 'Beta', 'active', 'a', { programme_id: 'g1' }), proj('p3', 'Gamma', 'quote', 'a'), proj('p4', 'Delta', 'completed', 'o'), proj('p5', 'Echo', 'lost', 'o'),
  proj('p6', 'Zulu', 'active', 'a'), proj('p7', 'Internal one', 'quote', 'o', { type: 'internal', client_id: null })];
const health = { p1: 'watch', p2: 'ok' };
const ovr = {}; for (const p of projects) ovr[p.id] = { project_id: p.id, health: health[p.id] || null };
let me = people[0], today = '2026-11-28', logs = [], entries = [], coords = [{ project_id: 'p1', person_id: 'b' }, { project_id: 'p3', person_id: 'b' }];
const log = (person_id, period_start) => ({ person_id, period_start, unit: 'percent', expected_hours: 88, updated_at: '2026-11-17T10:00:00Z' });
const chain = data => { const o = { select: () => o, order: () => o, eq: () => o, then: f => Promise.resolve({ data, error: null }).then(f) }; return o; };
const cats = [{ id: 'c1', name: 'Admin', type: 'general', description: '', active: true, sort: 1 }];
window.Hub = { sb: { from: t => chain(t === 'time_categories' ? cats : t === 'time_logs' ? logs : t === 'time_entries' ? entries : []), rpc: () => Promise.resolve({ error: null }) },
  $: s => document.querySelector(s), esc: s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), dlabel: s => s ? MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + ', ' + s.slice(0, 4) : '–', MON,
  today: () => today, toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message); }, render() {}, reloadAll: async () => {}, go() {}, period, settings: { time_tracking_start: '2026-10-16', time_due_days: 7 },
  data: { projects, coords, clients: [{ id: 'k1', name: 'Acme' }], programmes: [{ id: 'g1', name: 'Northwind Series' }] }, pages: {}, db: { people, roles }, R: id => roles.find(r => r.id === id),
  isAdmin: () => me.access_level === 'admin', seesAll: () => ['admin', 'padmin'].includes(me.access_level), get me() { return me; },
  proj: { ov: () => ovr, pillCls: p => ({ quote: 'bid', active: 'active', completed: 'completed', lost: 'lost' }[p.stage]), stageName: p => ({ quote: p.type === 'internal' ? 'Proposed' : 'Quote', active: 'Active', completed: 'Completed', lost: 'Lost' }[p.stage]) } };
await import('../web/time.js'); await import('../web/teamtime.js'); await import('../web/home.js');
const pg = window.Hub.pages;
let fails = 0; const check = (name, ok) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name); };
const count = (s, re) => (s.match(re) || []).length;
const bad = s => /undefined|NaN|\[object|>null</.test(s);
const everyone = (extra) => { logs = []; for (const x of people) for (const p of ['2026-10-16', '2026-11-01']) logs.push(log(x.id, p)); if (extra) logs.push(...extra); };
const put = async () => { await pg.time.load(); await pg.teamtime.load(); return pg.home.view(); };
const [ann, pia, olu, bea, dev] = people;

// Ann (admin): late with own time, owns a project that is fine and quotes are open
me = ann; logs = []; entries = [];
let html = await put();
check('admin, nothing logged: clean html', !bad(html));
check('admin: own late lines (max 3) then "and N more" not needed for 2 periods', />Your time log for Oct 16–31, 2026 is late</.test(html) && />Your time log for Nov 1–15, 2026 is late</.test(html));
check('admin: people late', />5 people are late with time logs</.test(html));
check('admin: open quotes awaiting a decision (2)', />2 open quotes awaiting a decision</.test(html));
check('admin: Ann owns no unhealthy project, so no attention line', !/need attention|needs attention/.test(html));
check('admin: heading and sub line', /<h1>Hello, Ann<\/h1><p class="sub">Nov 28, 2026 · Nov 16–30, 2026</.test(html));
check('admin: Needs you is the only colour block', count(html, /kblock/g) === 1 && /kblock act/.test(html));
check('admin: exactly one primary button', count(html, /class="primary"/g) === 1);
check('admin: needs-you lines are links', count(html, /<li><a href="#(time|teamtime|quotes|projects)">/g) === 4);

// more than 3 late periods (Oct 16, Nov 1, Nov 16, Dec 1): "and N more"
today = '2026-12-30'; me = ann; html = await put();
check('4 late periods: 3 lines then "and 1 more"', count(html, /Your time log for [^<]+ is late/g) === 3 && />and 1 more</.test(html));
today = '2026-11-28';

// Nothing late, everything logged: only the open quotes line for admin, none for others
everyone(); await pg.time.load(); await pg.teamtime.load(); html = pg.home.view();
check('admin all logged: only the quotes line', count(html, /<li><a /g) === 1 && />2 open quotes/.test(html));
me = olu; html = pg.home.view();
check('owner with a project on watch: attention line only, with link to projects', count(html, /<li><a /g) === 1 && /<a href="#projects">1 of your projects needs attention</.test(html));
check('owner: no admin lines', !/late with time logs|open quote/.test(html));
me = bea; html = pg.home.view();
check('coordinator all logged: nothing needs you, plain panel, no colour block', /Nothing needs you right now\./.test(html) && !/kblock|class="[^"]*\bact\b/.test(html));
check('coordinator: still one primary button', count(html, /class="primary"/g) === 1);
me = pia; html = pg.home.view();
check('project admin: quotes line, no attention line (owns none)', />2 open quotes awaiting a decision</.test(html) && !/attention/.test(html));

// not late yet: "Log your time for ... by ..." line
today = '2026-11-20'; logs = []; for (const x of people) logs.push(log(x.id, '2026-10-16')); await pg.time.load(); await pg.teamtime.load(); me = bea; html = pg.home.view();
check('closed but not due: "Log your time for Nov 1–15, 2026 by Nov 22"', />Log your time for Nov 1–15, 2026 by Nov 22</.test(html) && !/is late/.test(html));
check('time panel: last closed is not logged, due Nov 22; current open', /Nov 1–15, 2026<\/span><span class="pill">Not logged, due Nov 22</.test(html) && /Nov 16–30, 2026<\/span><span class="pill">Open, due Dec 7</.test(html));
today = '2026-11-28';
everyone(); await pg.time.load(); await pg.teamtime.load(); html = pg.home.view();
check('time panel: logged and open lines', /Nov 1–15, 2026<\/span><span class="pill ok">Logged</.test(html) && /Nov 16–30, 2026<\/span><span class="pill">Open, due Dec 7</.test(html) && count(html, /class="h-per"/g) === 2);
me = ann; logs = []; await pg.time.load(); await pg.teamtime.load(); html = pg.home.view();
check('time panel: late line says when it was due', /Nov 1–15, 2026<\/span><span class="pill risk">Late, was due Nov 22</.test(html));

// My projects
everyone(); entries = [{ id: 'e1', person_id: 'b', period_start: '2026-11-01', project_id: 'p6', category_id: null, value: 50, hours: 44 }, { id: 'e2', person_id: 'b', period_start: '2026-04-01', project_id: 'p2', category_id: null, value: 50, hours: 44 }, { id: 'e3', person_id: 'b', period_start: '2026-11-01', project_id: 'p4', category_id: null, value: 50, hours: 44 }];
await pg.time.load(); me = bea; html = pg.home.view();
const rows = [...html.matchAll(/<tr><td class="name">(.*?)<\/td>\s*<td>(.*?)<\/td><td><span class="pill ([a-z]+)">(.*?)<\/span>/gs)].map(m => [m[1].replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\|/, ''), m[2], m[4]]);
console.log(JSON.stringify(rows));
check('coordinator: Alpha (coordinator, active), Zulu (logged time, active), Gamma (coordinator, quote) in that order', rows.length === 3 && rows[0][0].startsWith('Alpha') && rows[0][1] === 'Coordinator' && rows[0][2] === 'Active' && rows[1][0].startsWith('Zulu') && rows[1][1] === 'Logged time' && rows[2][0].startsWith('Gamma') && rows[2][1] === 'Coordinator' && rows[2][2] === 'Quote');
check('coordinator: no completed, lost, or old (April) logged project', !/Delta|Echo|Beta/.test(html));
check('coordinator: client name under the project', /<small>Acme<\/small>/.test(html));
me = ann; html = pg.home.view();
check('admin: owns Beta (programme name shown), Gamma, Zulu; not Alpha', /Beta<\/a><small>Northwind Series<\/small>/.test(html) && />Gamma</.test(html) && />Zulu</.test(html) && !/Alpha/.test(html) && count(html, />Owner</g) === 3);
check('active first, then by name', html.indexOf('Beta') < html.indexOf('Zulu') && html.indexOf('Zulu') < html.indexOf('Gamma'));
me = olu; html = pg.home.view();
check('owner: internal project has no client line and role Owner', /Internal one<\/a><\/td>\s*<td>Owner<\/td><td><span class="pill bid">Proposed/.test(html) && !/Delta|Echo/.test(html));
entries = []; await pg.time.load(); me = dev; html = pg.home.view();
check('person with no projects: one-sentence empty state', /You do not own, coordinate or log time to an open quote or active project yet\./.test(html) && !/<table>/.test(html));

// Shortcuts per access level
const sc = h => (h.match(/<div class="chips">(.*?)<\/div>/s) || [, ''])[1].match(/>([^<]+)<\/a>/g).map(x => x.slice(1, -4)).join(',');
me = bea; check('coordinator shortcuts', sc(pg.home.view()) === 'Log time,Projects,Start a new quote,Schedule,Capacity');
me = olu; check('owner shortcuts', sc(pg.home.view()) === 'Log time,Projects,Start a new quote,Schedule,Capacity');
me = pia; check('project admin shortcuts add Team time and Reports', sc(pg.home.view()) === 'Log time,Projects,Start a new quote,Schedule,Capacity,Team time,Reports');
me = ann; check('admin shortcuts add Team and Settings', sc(pg.home.view()) === 'Log time,Projects,Start a new quote,Schedule,Capacity,Team time,Reports,Team,Settings');
check('"Start a new quote" uses the quote starter', /<a href="#quotes" data-act="q-new">Start a new quote<\/a>/.test(pg.home.view()));

// No money, percentages or hours anywhere, for every level and state
let leak = '';
for (const who of people) for (const t of ['2026-11-20', '2026-11-28', '2026-12-20']) { me = who; today = t; await pg.time.load(); const h = pg.home.view().replace(/<style.*?<\/style>/gs, ''); if (/\$|%|\d\s?h\b|\bhours?\b|class="bar"/i.test(h) || bad(h)) leak += who.access_level + '@' + t + ' '; }
check('no "$", "%", hours figures or bars on any level (' + leak + ')', !leak);
check('one primary and at most one colour block for every level', (() => { for (const who of people) { me = who; const h = pg.home.view(); if (count(h, /class="primary"/g) !== 1 || count(h, /kblock|stat act/g) > 1) return false; } return true; })());

// the Log time button goes to My time
let went = null; window.Hub.go = h => { went = h; };
for (const f of listeners.click) f({ target: { closest: () => ({ dataset: { act: 'h-go', v: 'time' } }) } });
check('Log time button goes to #time', went === 'time');
process.exit(fails ? 1 : 0);
