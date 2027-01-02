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
const projects = [proj('p1', 'Alpha', 'active', 'o', { client_id: 'k1' }), proj('p2', 'Beta', 'active', 'a', { programme_id: 'g1' }), proj('p3', 'Gamma', 'quote', 'a'), proj('p4', 'Delta', 'completed', 'o'), proj('p5', 'Echo', 'lost', 'o'),
  proj('p6', 'Zulu', 'active', 'a'), proj('p7', 'Internal one', 'quote', 'o', { type: 'internal', client_id: null }),
  // completed client projects, only here to give the time panel clients to group (none is open, so no other test sees them)
  proj('p10', 'Bluefin job', 'completed', 'o', { client_id: 'k3' }), proj('p11', 'Cedar job', 'completed', 'o', { client_id: 'k4' }), proj('p12', 'Dune job', 'completed', 'o', { client_id: 'k5' }),
  proj('p13', 'Ember job', 'completed', 'o', { client_id: 'k6' }), proj('p14', 'Fjord job', 'completed', 'o', { client_id: 'k7' }),
  proj('p15', 'Halden round 1', 'completed', 'o', { client_id: null, programme_id: 'g2' }), proj('p16', 'Secret Job', 'completed', 'o', { client_id: 'k9' }), proj('p17', 'Alpha follow-on', 'completed', 'o', { client_id: 'k1' })];
const health = { p1: 'watch', p2: 'ok' };
const ovr = {}; for (const p of projects) ovr[p.id] = { project_id: p.id, health: health[p.id] || null };
let filterSet = null, me = people[0], today = '2026-11-28', logs = [], entries = [], coords = [{ project_id: 'p1', person_id: 'b' }, { project_id: 'p3', person_id: 'b' }];
const log = (person_id, period_start) => ({ person_id, period_start, unit: 'percent', expected_hours: 88, updated_at: '2026-11-17T10:00:00Z' });
const chain = data => { const fl = []; const o = { select: () => o, order: () => o, range: () => o, eq: (c, v) => { fl.push([c, v]); return o; }, gte: () => o, then: f => Promise.resolve({ data: Array.isArray(data) ? data.filter(r => fl.every(([c, v]) => r[c] === undefined || r[c] === v)) : data, error: null }).then(f) }; return o; };
const cats = [{ id: 'c1', name: 'Admin', type: 'general', description: '', active: true, sort: 1 }, { id: 'c2', name: 'Time Off', type: 'time_off', description: '', active: true, sort: 9 }];
window.Hub = { sb: { from: t => chain(t === 'time_categories' ? cats : t === 'time_logs' ? logs : t === 'time_entries' ? entries : []), rpc: () => Promise.resolve({ error: null }) },
  $: s => document.querySelector(s), esc: s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), dlabel: s => s ? MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + ', ' + s.slice(0, 4) : '–', MON,
  today: () => today, toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message); }, render() {}, reloadAll: async () => {}, go() {}, period, settings: { time_tracking_start: '2026-10-16', time_due_days: 7 },
  data: { projects, coords, clients: [['k1', 'Acme'], ['k2', 'Northwind Energy'], ['k3', 'Bluefin'], ['k4', 'Cedar'], ['k5', 'Dune'], ['k6', 'Ember'], ['k7', 'Fjord']].map(([id, name]) => ({ id, name })),
    programmes: [{ id: 'g1', name: 'Northwind Series', client_id: 'k2' }, { id: 'g2', name: 'Halden Runs', client_id: 'k9' }] } /* k9, the client of Halden Runs and of Secret Job, is not readable to this viewer */, pages: {}, db: { people, roles }, TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => roles.find(r => r.id === id),
  isAdmin: () => me.access_level === 'admin', seesAll: () => ['admin', 'padmin'].includes(me.access_level), get me() { return me; },
  proj: { ov: () => ovr, pillCls: p => ({ quote: 'bid', active: 'active', completed: 'completed', lost: 'lost' }[p.stage]), stageName: p => ({ quote: p.type === 'internal' ? 'Proposed' : 'Quote', active: 'Active', completed: 'Completed', lost: 'Lost' }[p.stage]), setFilter: k => { filterSet = k; } } };
await import('../web/rows.js'); await import('../web/holidays.js'); await import('../web/time.js'); await import('../web/teamtime.js'); await import('../web/home.js');
const pg = window.Hub.pages;
let fails = 0; const check = (name, ok) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name); };
const count = (s, re) => (s.match(re) || []).length;
const bad = s => /undefined|NaN|\[object|>null</.test(s);
const everyone = (extra) => { logs = []; for (const x of people) for (const p of ['2026-10-16', '2026-11-01']) logs.push(log(x.id, p)); if (extra) logs.push(...extra); };
const put = async () => { await pg.time.load(); await pg.teamtime.load(); await pg.home.load(); return pg.home.view(); };
const [ann, pia, olu, bea, dev] = people;

// Ann (admin): late with own time, owns a project that is fine and quotes are open
me = ann; logs = []; entries = [];
let html = await put();
check('admin, nothing logged: clean html', !bad(html));
check('admin: own late time log is not repeated outside the Time panel', !/Your time log for/.test(html) && /pill risk">Late, was due/.test(html));
check('admin: Late panel lists people late with time logs', /<div class="panel[^"]*" id="h-late"><div class="hd"><h2>Late<\/h2>/.test(html) && /<a class="lnk" href="#teamtime">5 people are late with time logs</.test(html));
check('admin: no open-quotes line (it lives on Quotes)', !/awaiting a decision/.test(html));
check('admin: Ann owns no unhealthy project, so no attention line', !/need attention|needs attention/.test(html));
check('admin: heading and sub line', /<h1>Hello, Ann<\/h1><p class="sub">Nov 28, 2026 · Nov 16–30, 2026</.test(html));
check('admin: no Needs you block and no colour block', !/Needs you|kblock/.test(html));
check('admin: exactly one primary button', count(html, /class="primary[ "]/g) === 1);
check('admin: Coming up then Late are the first row', /<div class="h-cols">\s*<div class="panel[^"]*" id="h-coming">/.test(html) && html.indexOf('id="h-coming"') < html.indexOf('id="h-late"') && html.indexOf('id="h-late"') < html.indexOf('<h2>Time</h2>'));

// more than 3 late periods (Oct 16, Nov 1, Nov 16, Dec 1): "and N more"
today = '2026-12-30'; me = ann; html = await put();
check('many late periods: still nothing about own time outside the Time panel', !/Your time log for/.test(html));
check('many late periods: the Time panel lists every one of them, oldest first, then the open period', count(html, /<span class="pill risk">Late, was due/g) === 4 && html.indexOf('Oct 16–31, 2026</span>') < html.indexOf('Nov 1–15, 2026</span>') && /<span class="pill">Open, due/.test(html));
today = '2026-11-28';

// Nothing late, everything logged: only the open quotes line for admin, none for others
everyone(); await pg.time.load(); await pg.teamtime.load(); html = pg.home.view();
check('admin all logged: Late panel says nothing is late', /id="h-late">.*?<p class="sub" style="margin:0">Nothing is late\.</s.test(html) && !/href="#teamtime">\d/.test(html));
me = olu; html = pg.home.view();
check('owner with a project on watch: said in My projects, nothing in Late', /<b>1<\/b> needs attention\./.test(html.split('<h2>My projects</h2>')[1].split('</div></div>')[0]) && /Nothing is late\./.test(html));
check('owner: no admin lines', !/late with time logs|open quotes? awaiting/.test(html));
me = bea; html = pg.home.view();
check('coordinator all logged: nothing late, no colour block', /Nothing is late\./.test(html) && !/Nothing needs you/.test(html) && !/kblock|class="[^"]*\bact\b/.test(html));
check('coordinator: still one primary button', count(html, /class="primary[ "]/g) === 1);
me = pia; html = pg.home.view();
check('project admin: no quotes line, no attention (owns none)', !/awaiting a decision|attention/.test(html));

// not late yet: "Log your time for ... by ..." line
today = '2026-11-20'; logs = []; for (const x of people) logs.push(log(x.id, '2026-10-16')); await pg.time.load(); await pg.teamtime.load(); me = bea; html = pg.home.view();
check('closed but not due: no reminder line outside the Time panel', !/Log your time for/.test(html) && /Nothing is late\./.test(html));
check('time panel: last closed is not logged, due Nov 22; current open', /Nov 1–15, 2026<\/span><span class="pill">Not logged, due Nov 22</.test(html) && /Nov 16–30, 2026<\/span><span class="pill">Open, due Dec 7</.test(html));
today = '2026-11-28';
everyone(); await pg.time.load(); await pg.teamtime.load(); html = pg.home.view();
check('time panel: logged and open lines', /Nov 1–15, 2026<\/span><span class="pill ok">Logged</.test(html) && /Nov 16–30, 2026<\/span><span class="pill">Open, due Dec 7</.test(html) && count(html, /class="h-per"/g) === 2);
me = ann; logs = []; await pg.time.load(); await pg.teamtime.load(); html = pg.home.view();
check('time panel: late line says when it was due', /Nov 1–15, 2026<\/span><span class="pill risk">Late, was due Nov 22</.test(html));

// My projects: one summary line
const lo = async () => { await pg.time.load(); await pg.home.load(); }, as = async who => { me = who; await lo(); return pg.home.view(); };
const sumOf = h => ((h.match(/<h2>My projects<\/h2><\/div><div class="bd[^"]*"[^>]*><p style="margin:0">(.*?)<\/p>/s) || [, null])[1]);
const bold = s => s && s.replace(/<\/?b>/g, '**');
everyone(); entries = [{ id: 'e1', person_id: 'b', period_start: '2026-11-01', project_id: 'p6', category_id: null, value: 50, hours: 44 }, { id: 'e2', person_id: 'b', period_start: '2026-04-01', project_id: 'p2', category_id: null, value: 50, hours: 44 }, { id: 'e3', person_id: 'b', period_start: '2026-11-01', project_id: 'p4', category_id: null, value: 50, hours: 44 }];
html = await as(bea);
check('no projects table on Home', !/<table|h-proj|<th>/.test(html));
check('coordinator: coordinator of 1, logging time to 1 (old, completed and other-programme logs ignored), plus 1 quote', bold(sumOf(html)) === 'You are on **2 active projects**: coordinator of 1, logging time to 1. Plus 1 open quote.');
html = await as(ann);
check('admin: owner of 2 (Beta, Zulu), plus 1 quote (Gamma)', bold(sumOf(html)) === 'You are on **2 active projects**: owner of 2. Plus 1 open quote.');
html = await as(olu);
check('owner: singular "1 active project", "owner of 1", plus the proposed internal one', bold(sumOf(html)) === 'You are on **1 active project**: owner of 1. Plus 1 open quote. **1** needs attention.');
html = await as(dev);
check('nobody: not on any open project', sumOf(html) === 'You are not on any open project.');
// all three roles at once, two quotes
projects[1].owner_id = 'b'; projects[6].owner_id = 'b'; html = await as(bea);
check('Owner > Coordinator > Logged time, 3 projects, plural quotes', bold(sumOf(html)) === 'You are on **3 active projects**: owner of 1, coordinator of 1, logging time to 1. Plus 2 open quotes.');
// a coordinator who also logged time to a project they coordinate counts once, as Coordinator
entries.push({ id: 'e4', person_id: 'b', period_start: '2026-11-01', project_id: 'p1', category_id: null, value: 10, hours: 9 }); html = await as(bea);
check('logged time on a project already coordinated does not count twice', bold(sumOf(html)) === 'You are on **3 active projects**: owner of 1, coordinator of 1, logging time to 1. Plus 2 open quotes.');
entries.pop(); projects[1].owner_id = 'a'; projects[6].owner_id = 'o';
// only a quote
projects[2].owner_id = 'd'; html = await as(dev);
check('only an open quote: no active project, plus 1 open quote', sumOf(html) === 'You are not on any active project. Plus 1 open quote.');
projects[2].owner_id = 'a';
check('"See my projects" link goes to #projects and is marked for the Mine filter', /<a class="lnk" href="#projects" data-act="h-mine">See my projects<\/a>/.test(pg.home.view()));
check('summary has no table, no project names', !/Alpha|Zulu|Gamma/.test(pg.home.view().split('Where my time went')[0].split('<h2>My projects</h2>')[1]));

// Where my time went
const went = h => (h.match(/<div class="panel" id="h-went">.*?(?=<div class="panel[^"]*"><div class="hd"><h2>Shortcuts)/s) || [''])[0];
const E = (project_id, category_id, hours, period_start = '2026-11-01') => ({ id: 'x' + Math.random(), person_id: 'd', period_start, project_id, category_id, value: 1, hours });
entries = [E('p1', null, 100), E('p17', null, 0), E('p2', null, 60), E('p15', null, 45), E('p10', null, 40), E('p16', null, 35), E('p11', null, 30), E('p12', null, 20, '2026-05-16'), E('p13', null, 10, '2026-07-01'), E('p14', null, 5, '2026-10-01'),
  E('p7', null, 50), E(null, 'c1', 40, '2026-09-16'), E(null, 'c2', 20),
  E('p1', null, 999, '2026-05-01'), E('p1', null, 500, '2026-11-16')]; // before the range and in the still-open period: both left out
await lo(); me = dev; html = pg.home.view(); const w = went(html);
console.log(w.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|'));
check('time panel present, titled, with the note', /<h2>Where my time went<\/h2><span class="note">Last 6 months, from your time logs<\/span>/.test(w) && !bad(w));
const leg = [...w.matchAll(/<span><i style="background:[^"]+"><\/i>([^<]+?) (\d+)%<\/span>/g)].map(m => [m[1], +m[2]]);
check('legend: four segments in order Client work, Internal and misc. projects, General work, Time off', JSON.stringify(leg.map(x => x[0])) === JSON.stringify(['Client work', 'Internal and misc. projects', 'General work', 'Time off']));
check('legend shares are 76, 11, 9, 4 and add up to 100', JSON.stringify(leg.map(x => x[1])) === '[76,11,9,4]' && Math.abs(leg.reduce((a, x) => a + x[1], 0) - 100) <= 2);
const bar = w.match(/<div class="t-bar" role="img".*?<\/div>/s)[0], widths = [...bar.matchAll(/style="width:([\d.]+)%;background:([^"]+)"/g)];
check('stacked bar: four t-seg segments, widths add to 100, palette from My time page in order', widths.length === 4 && Math.abs(widths.reduce((a, m) => a + +m[1], 0) - 100) < 0.001 && widths.map(m => m[2]).join() === 'var(--accent),var(--good),var(--warn),var(--muted)' && count(bar, /class="t-seg"/g) === 4);
const rowsW = [...w.matchAll(/<span class="h-cn" title="([^"]*)">[^<]*<\/span><div class="t-bar"><i class="t-seg" style="width:([\d.]+)%;background:var\(--accent\)"><\/i><\/div><span class="note">(\d+)%<\/span>/g)].map(m => [m[1], +m[3]]);
console.log(JSON.stringify(rowsW));
check('client rows: five largest then "Other clients", largest first; hidden client -> programme name, then project name', JSON.stringify(rowsW) === JSON.stringify([['Acme', 22], ['Northwind Energy', 13], ['Halden Runs', 10], ['Bluefin', 9], ['Secret Job', 8], ['Other clients', 14]]));
check('programme client used for a programme project (Beta -> Northwind Energy, not Beta or Northwind Series)', /title="Northwind Energy"/.test(w) && !/Northwind Series|Beta/.test(w));
check('internal projects and general/time-off are not in the client list', !/Internal one|Admin|Time Off/.test(w.split('Client work by client')[1]));
check('only the last 12 closed half-months count (999 h in April and 500 h in the open period left out)', rowsW[0][1] === 22);
check('"Client work by client" heading', />Client work by client</.test(w));
check('time panel: no hours figures or "$"', !/\$|\d\s?h\b|\bhours?\b/i.test(w));
// fewer than six clients: no "Other clients" row; a client with only internal work: no client section
entries = [E('p1', null, 30), E('p2', null, 10), E(null, 'c1', 60)]; await lo(); html = pg.home.view(); const w2 = went(html);
check('two clients: two rows, no "Other clients"; segments Client work and General work only, 40% and 60%', count(w2, /class="t-brow h-cl"/g) === 2 && !/Other clients/.test(w2) && />Client work 40%</.test(w2) && />General work 60%</.test(w2) && count(w2, /class="t-seg"/g) === 4);
entries = [E('p7', null, 10), E(null, 'c2', 10)]; await lo(); const w3 = went(pg.home.view());
check('no client work: no client list, zero segments left out', !/Client work/.test(w3) && count(w3, /class="t-brow h-cl"/g) === 0 && />Internal and misc. projects 50%</.test(w3) && />Time off 50%</.test(w3));
entries = [E('p1', null, 1), E(null, 'c1', 400)]; await lo(); const w4 = went(pg.home.view());
check('a tiny share shows as "<1%", not 0%', /Client work &lt;1%</.test(w4));
entries = [E('p1', null, 0, '2026-11-01'), E('p1', null, 50, '2026-04-01')]; await lo(); const w5 = went(pg.home.view());
check('nothing logged in the range: one sentence, no bar, no legend', />Nothing logged in the last 6 months yet\.</.test(w5) && !/t-bar|legend|t-seg/.test(w5));
entries = []; await lo(); check('no entries at all: same empty state', />Nothing logged in the last 6 months yet\.</.test(went(pg.home.view())));
// a project the viewer cannot read falls into "Other clients" rather than breaking
entries = [E('p1', null, 50), E('zz', null, 50)]; await lo(); const w6 = went(pg.home.view());
check('unreadable project is counted as client work under "Other clients"', /title="Other clients"/.test(w6) && />Client work 100%</.test(w6) && !bad(w6));

// Shortcuts per access level
const sc = h => (h.match(/<div class="chips">(.*?)<\/div>/s) || [, ''])[1].match(/>([^<]+)<\/a>/g).map(x => x.slice(1, -4)).join(',');
me = bea; check('coordinator shortcuts', sc(pg.home.view()) === 'Log time,Projects,Deliveries,Start a new quote,Schedule,Capacity');
me = olu; check('owner shortcuts', sc(pg.home.view()) === 'Log time,Projects,Deliveries,Start a new quote,Schedule,Capacity');
me = pia; check('project admin shortcuts add Team time and Reports', sc(pg.home.view()) === 'Log time,Projects,Deliveries,Start a new quote,Schedule,Capacity,Team time,Reports');
me = ann; check('admin shortcuts add Team and Settings', sc(pg.home.view()) === 'Log time,Projects,Deliveries,Start a new quote,Schedule,Capacity,Team time,Reports,Team,Settings');
check('"Start a new quote" uses the quote starter', /<a href="#quotes" data-act="q-new">Start a new quote<\/a>/.test(pg.home.view()));

// No money or hours figures anywhere, and no percentages outside the time panel, for every level and state
entries = [E('p1', null, 100), E('p2', null, 60), E('p7', null, 50), E(null, 'c1', 40), E(null, 'c2', 20)].map(({ person_id, ...x }) => x); // no person: shown to everyone
let leak = '';
for (const who of people) for (const t of ['2026-11-20', '2026-11-28', '2026-12-20']) { me = who; today = t; await lo(); const h = pg.home.view().replace(/<style.*?<\/style>/gs, ''), w = went(h), out = h.replace(w, '');
  if (/\$|\d\s?h\b|\bhours?\b|class="bar"/i.test(h) || /%/.test(out) || bad(h)) leak += who.access_level + '@' + t + ' '; }
check('no "$" or hours figures anywhere, no "%" outside the time panel, on any level (' + leak + ')', !leak);
check('percentages do appear in the time panel', /%/.test(went(pg.home.view())));
check('one primary and at most one colour block for every level', (() => { for (const who of people) { me = who; const h = pg.home.view(); if (count(h, /class="primary[ "]/g) !== 1 || count(h, /kblock|stat act/g) > 1) return false; } return true; })());

// the Log time button goes to My time
let wentTo = null; window.Hub.go = h => { wentTo = h; };
for (const f of listeners.click) f({ target: { closest: () => ({ dataset: { act: 'h-go', v: 'time' } }) } });
check('Log time button goes to #time', wentTo === 'time' && filterSet === null);
for (const f of listeners.click) f({ target: { closest: () => ({ dataset: { act: 'h-mine' } }) } });
check('"See my projects" sets the Mine filter', filterSet === 'mine');
process.exit(fails ? 1 : 0);
