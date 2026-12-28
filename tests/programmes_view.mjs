// Programme screens against fake data: totals, who sees money, who can edit, hidden projects, and the saves. No network, no database.
import './owner_cut.js';
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
const listeners = { click: [], change: [], keydown: [] };
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener: (k, f) => (listeners[k] = listeners[k] || []).push(f) };
globalThis.window = { addEventListener() {} };
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const people = [{ id: 'a', name: 'Ann', role_id: 'r1', access_level: 'admin' }, { id: 'q', name: 'Pat', role_id: 'r1', access_level: 'padmin' }, { id: 'o', name: 'Olu', role_id: 'r1', access_level: 'owner' }, { id: 'b', name: 'Bob', role_id: 'r1', access_level: 'coord' }];
let me = people[0], rendered = 0; const went = [], toasts = [], writes = [];
const base = (stage, internal) => ({ stage, internal, started: stage === 'active' || stage === 'completed', hours_assumed: false, current_version: 'v', baseline_version: 'v', reforecast: false, hours: 160, actual_hours: 60, remaining_hours: 100,
  pro: { budget: 1000, actual: 400, forecast: 1000 }, markup: { budget: 1000, actual: 0, forecast: 1000 }, pass: { budget: 2000, actual: 0, forecast: 2000 }, elapsed: .47, consumed: .33, health: stage === 'active' ? 'watch' : null, lines: [], versions: [] });
const moneyPart = (price, own) => ({ price, contracted: true, suggested: price, budget: price, staff_price: 0, staff_cost: 0, indirect: 0, indirect_pct: .1, own, overhead: 0, oh_staff_pct: .3, oh_other_pct: .1, over: 0,
  base: { price, staff_cost: 0, pro: 0, markup: 0, pass: 0, indirect: 0, overhead: 0, own, margin: price - own }, actual: { staff_cost: 0, staff_price: 0, indirect: 0, overhead: 0, own: 0, cost: 0 }, forecast: { staff_cost: 0, indirect: 0, overhead: 0, own, margin: price - own } });
// pa, pb, pc are in programme g1; pd alone in g2; pe in none. A coordinator cannot see pc or pd.
const mkp = (id, name, stage, programme_id, start, price, own, hours) => ({ p: { id, name, type: 'client', client_id: 'c1', stage, owner_id: 'o', start_date: start, end_date: '2027-03-31', description: 'd', created_by: 'a', created_at: '2026-11-28T10:00:00Z', updated_by: 'o', updated_at: '2026-11-28T11:00:00Z', programme_id }, price, own, hours });
const defs = [mkp('pb', 'Run 2', 'completed', 'g1', '2026-01-01', 20000, 12000, 100), mkp('pa', 'Run 1', 'active', 'g1', '2026-10-01', 40000, 15000, 60), mkp('pc', 'Run 3', 'active', 'g1', '2026-11-01', 10000, 4000, 30), mkp('pd', 'Other run', 'active', 'g2', '2026-09-01', 5000, 1000, 5), mkp('pe', 'Loose', 'quote', null, '2026-12-01', 3000, 1000, 0)];
const projects = defs.map(d => d.p), hidden = ['pc', 'pd'];
const visible = () => defs.filter(d => me.access_level !== 'coord' || !hidden.includes(d.p.id));
const overview = () => visible().map(d => (['owner', 'padmin'].includes(me.access_level) ? ownerSummary : x => x)({ project_id: d.p.id, ...base(d.p.stage, false), actual_hours: d.hours, ...(me.access_level === 'coord' ? {} : moneyPart(d.price, d.own)) }));
const programmes = [{ id: 'g1', name: 'Butler', description: 'Three runs under one contract.', client_id: 'c1', contract_url: 'https://example.com/c', created_by: 'a' }, { id: 'g2', name: 'Solo', description: '', client_id: null, contract_url: null, created_by: 'a' }, { id: 'g3', name: 'Empty', description: '', client_id: null, contract_url: null, created_by: 'a' }];
const chain = (t, data) => { let mine = null; const o = { select: () => o, order: () => o, eq: (c, v) => { if (mine) mine.eq = [c, v]; return o; }, maybeSingle: () => o, single: () => o,
  update: v => { writes.push(mine = { op: 'update', t, v }); return o; }, insert: v => { writes.push(mine = { op: 'insert', t, v }); return o; }, upsert: v => { writes.push(mine = { op: 'upsert', t, v }); return o; },
  then: f => Promise.resolve({ data: writes.length && writes[writes.length - 1].op === 'insert' ? { id: 'gnew' } : data, error: null }).then(f) }; return o; };
window.Hub = { sb: { from: t => chain(t, []), rpc: () => Promise.resolve({ data: overview(), error: null }) }, $: s => document.querySelector(s), esc: s => String(s ?? ''), money: n => '$' + Math.round(n), pct: n => Math.round(n * 100) + '%',
  usd: s => s ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '', parseUS: () => null, dlabel: s => s || '–', today: () => '2026-11-28', toast(m) { toasts.push(m); }, fail(w, e) { console.log('FAIL fail()', w, e && e.message); fails++; }, TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => ({ id, name: 'Engineer' }), P: id => people.find(p => p.id === id), render() { rendered++; }, go(h) { went.push(h); }, reloadAll: async () => {},
  period: { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0), pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); }, phead: s => '<th>' + s + '</th>' },
  seesAll: () => ['admin', 'padmin'].includes(me.access_level), isAdmin: () => me.access_level === 'admin', db: { people }, get me() { return me; }, pages: { quotes: {} },
  data: { programmes, clients: [{ id: 'c1', name: 'Acme', type: 'Commercial', created_by: 'a' }], projects, coords: [] } };
await import('../web/vsrates.js'); await import('../web/pipeline.js'); await import('../web/projects.js'); await import('../web/programmes.js');
const H = window.Hub, pg = H.pages, wait = () => new Promise(r => setTimeout(r, 20));
const fire = async (kind, e) => { for (const f of listeners[kind]) await f(e); };
const click = (act, v) => { const t = { tagName: 'BUTTON', dataset: { act, v } }; return fire('click', { target: { closest: s => s.startsWith('[data-act]') ? t : null } }); };
const tableText = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

for (const who of people) {
  me = who; await pg.projects.load(); const lvl = who.access_level, admin = lvl === 'admin' || lvl === 'padmin', coord = lvl === 'coord';
  const html = pg.programme.view('programme-g1'), txt = tableText(html), tag = lvl + ': ';
  ok(!/undefined|NaN|\[object|null/.test(html), tag + 'bad text in programme page');
  ok(/<h1>Butler<\/h1>/.test(html) && /Three runs under one contract/.test(html), tag + 'name and description');
  ok(/href="#client-c1"/.test(html) && /Open contract/.test(html) === !coord, tag + 'client link, and contract link only for people who see money');
  ok(/href="#projects">← Projects/.test(html), tag + 'back link');
  // Projects sorted by start date: Run 2 (Jan), Run 1 (Oct), Run 3 (Nov).
  const order = [...html.matchAll(/href=\"#project-\w+\">(Run \d)<\/a>/g)].map(m => m[1]);
  ok(order.join() === (coord ? 'Run 2,Run 1' : 'Run 2,Run 1,Run 3'), tag + 'sorted by start date, got ' + order.join());
  ok(/<span>Projects<\/span><b>\d<\/b><small>\d active<\/small>/.test(html), tag + 'projects tile');
  if (coord) {
    ok(/<span>Projects<\/span><b>2<\/b><small>1 active/.test(html), tag + 'hidden project not counted, got ' + html.match(/<span>Projects<\/span>.{0,60}/)[0]);
    ok(/<span>Hours logged<\/span><b>160 h/.test(html), tag + 'hours 160');
    ok(!/\$|Margin|Price|Cost|Total price/.test(html.replace(/Hours logged/g, '')), tag + 'money leaked: ' + (html.match(/.{20}(\$|Margin|Price|Cost).{20}/) || [''])[0]);
  } else {
    ok(/<span>Projects<\/span><b>3<\/b><small>2 active/.test(html), tag + 'projects 3, 2 active');
    ok(/<span>Hours logged<\/span><b>190 h/.test(html), tag + 'hours 190');
    ok(/<span>Total price<\/span><b>\$70000/.test(html), tag + 'total price 70000');
    if (lvl === 'owner' || lvl === 'padmin') { // each run costs 4,200 at client rates in this data: 2,000 of costs, 10% indirect, 2,000 pass-through
      ok(/<span>Price vs client rates<\/span><b class="">456% above<\/b><small>\$57400, forecast/.test(html), tag + 'price vs client rates, got ' + (html.match(/<span>Price vs.{0,100}/) || [''])[0]);
      ok(/<tr class="total"><td>Total<\/td>.*190 h.*\$70000.*\$12600.*\$57400/.test(html), tag + 'total row');
      ok(!/\$(31000|39000|15000|25000)\b|>Cost<|Margin/.test(html), tag + 'our cost or a margin shown');
    } else {
    ok(/<span>Margin<\/span><b class="">56%<\/b><small>\$39000/.test(html), tag + 'margin 56% / 39000, got ' + (html.match(/<span>Margin<\/span>.{0,80}/) || [''])[0]);
    ok(/<tr class="total"><td>Total<\/td>.*190 h.*\$70000.*\$31000.*\$39000/.test(html), tag + 'total row');
    ok(/Run 1<\/a><\/td>[\s\S]*?\$40000[\s\S]*?\$15000[\s\S]*?\$25000/.test(html), tag + 'row price, cost and margin');
    }
  }
  ok(/Programme details/.test(html) === admin, tag + 'details panel only for admins and project admins');
  ok(/id="g-name"/.test(html) === admin && /id="g-desc"/.test(html) === admin && /id="g-client"/.test(html) === admin && /id="g-url"/.test(html) === admin, tag + 'all four edit fields');
  // Not found, and a programme whose only project is hidden.
  ok(/Not available/.test(pg.programme.view('programme-nope')), tag + 'unknown programme -> not available');
  ok(/Not available/.test(pg.programme.view('programme-g2')) === coord, tag + 'programme with only hidden projects -> ' + (coord ? 'not available' : 'visible'));
  ok(/Not available/.test(pg.programme.view('programme-g3')) === !admin, tag + 'empty programme visible only to admins');
  ok(!/undefined|NaN/.test(pg.programme.view('programme-g3')), tag + 'empty programme page renders');
  ok(/<span>Margin<\/span><b class="">–<\/b>/.test(pg.programme.view('programme-g3')) === (lvl === 'admin'), tag + 'margin dash when price is 0');

  // Projects list: programme link under the project, and the Programmes panel.
  const list = pg.projects.view();
  ok(/Programme: <a class="lnk" href="#programme-g1">Butler<\/a>/.test(list), tag + 'programme link in the project table');
  ok(!/Programme: <a class="lnk" href="#programme-g1">Butler<\/a>.*Programme: <a class="lnk" href="#programme-g1">Butler<\/a>.*Programme: <a class="lnk" href="#programme-g1">Butler<\/a>.*Programme: <a class="lnk" href="#programme-g1">Butler<\/a>/.test(list), tag + 'no programme link on more rows than there are');
  const panel = list.slice(list.indexOf('<h2>Programmes</h2>'));
  ok(list.includes('<h2>Programmes</h2>'), tag + 'Programmes panel present');
  ok(/href="#programme-g1"/.test(panel), tag + 'panel lists Butler');
  ok(/href="#programme-g2"/.test(panel) === !coord, tag + 'panel lists Solo only if a project is visible');
  ok(/href="#programme-g3"/.test(panel) === admin, tag + 'empty programme in the panel only for admins');
  ok(/New programme/.test(list) === admin, tag + 'New programme button only for admins');
  ok(/Total price/.test(panel) === !coord, tag + 'panel price column only with money');
  ok(coord ? /<td class="n">2 <span class="mut">· 1 active<\/span><\/td><td class="n">160 h<\/td>/.test(panel) : /<td class="n">3 <span class="mut">· 2 active<\/span><\/td><td class="n">190 h<\/td><td class="n">\$70000/.test(panel), tag + 'panel counts, hours and price');
  ok((list.match(/class="primary"/g) || []).length === 1, tag + 'one primary button on the projects list');
  ok((html.match(/class="primary"/g) || []).length === 0, tag + 'no primary button on the programme page');

  // Project page.
  const page = async id => { pg.project.view('project-' + id); await wait(); return pg.project.view('project-' + id); }; const pa = await page('pa'), pe = await page('pe');
  // The Details panel shows the programme as a link to everyone; the select appears only after Edit, which only seesAll gets.
  ok(!/id="p-prog"/.test(pa) && /<dt>Programme<\/dt><dd><a class="lnk" href="#programme-g1">Butler<\/a><\/dd>/.test(pa), tag + 'programme shown as a link in Details');
  ok(/<dt>Programme<\/dt><dd>–<\/dd>/.test(pe), tag + 'no programme shows a dash');
  ok(/data-act="p-hd"/.test(pa) === admin, tag + 'Edit on Details only for seesAll');
  if (admin) { await click('p-hd', 'pa'); const ea = await page('pa'); await click('p-hd', 'pe'); const ee = await page('pe'); await click('p-hd', '');
    ok(/id="p-prog"/.test(ea) && /<option value="">None<\/option>/.test(ea) && /<option value="g1" selected>Butler/.test(ea) && !/value="g[23]" selected/.test(ea), tag + 'select has None and selects g1'); ok(!/selected>Butler/.test(ee), tag + 'no programme selected on a loose project'); }
  ok(!/undefined|NaN|\[object/.test(pa), tag + 'bad text in project page');
}

// Saves.
me = people[0]; await pg.projects.load();
let t = { dataset: { gk: 'name', gid: 'g1' }, value: '   ' }; writes.length = 0; toasts.length = 0; await fire('change', { target: t });
ok(!writes.length && /needs a name/.test(toasts.join()), 'empty name is refused and nothing is written');
t = { dataset: { gk: 'name', gid: 'g1' }, value: ' Butler 2 ' }; writes.length = 0; await fire('change', { target: t });
ok(writes[0] && writes[0].t === 'programmes' && writes[0].v.name === 'Butler 2' && writes[0].eq[1] === 'g1', 'name saved trimmed');
t = { dataset: { gk: 'client_id', gid: 'g1' }, value: '' }; writes.length = 0; await fire('change', { target: t });
ok(writes[0] && writes[0].v.client_id === null, 'blank client saves null');
t = { dataset: { gk: 'contract_url', gid: 'g1' }, value: ' https://x.test/c ' }; writes.length = 0; await fire('change', { target: t });
ok(writes[0] && writes[0].op === 'upsert' && writes[0].t === 'programme_contracts' && writes[0].v.programme_id === 'g1' && writes[0].v.contract_url === 'https://x.test/c', 'contract link saved to its own table, not to programmes');
t = { dataset: { gk: 'contract_url', gid: 'g1' }, value: 'javascript:alert(1)' }; writes.length = 0; await fire('change', { target: t });
ok(!writes.length, 'a link that is not http or https is refused before saving');
t = { dataset: { gk: 'description', gid: 'g1' }, value: 'Line one\nLine two' }; writes.length = 0; await fire('change', { target: t });
ok(writes[0] && writes[0].v.description === 'Line one\nLine two', 'description keeps line breaks');
t = { id: 'p-prog', dataset: { proj: 'pe' }, value: 'g2' }; writes.length = 0; await fire('change', { target: t });
ok(writes[0] && writes[0].t === 'projects' && writes[0].v.programme_id === 'g2' && writes[0].eq[1] === 'pe', 'project programme saved');
t = { id: 'p-prog', dataset: { proj: 'pe' }, value: '' }; writes.length = 0; await fire('change', { target: t });
ok(writes[0] && writes[0].v.programme_id === null, 'None saves null');
// New programme: inline form, then create and open.
writes.length = 0; went.length = 0; await click('pg-new'); ok(rendered > 0, 'New programme re-renders');
els['#pg-name'] = { value: '  ', focus() {} }; await click('pg-create'); ok(!writes.length, 'blank programme name is refused');
els['#pg-name'] = { value: '  Fresh run  ', focus() {} }; await click('pg-create');
ok(writes[0] && writes[0].op === 'insert' && writes[0].t === 'programmes' && writes[0].v.name === 'Fresh run' && writes[0].v.created_by === 'a' && went.includes('programme-gnew'), 'programme created and opened');
await click('pg-open', 'g1'); ok(went.includes('programme-g1'), 'programme row opens its page');
await click('pg-new'); ok(/id="pg-name"/.test(pg.projects.view()), 'inline name form shown (no browser prompt)'); await click('pg-cancel'); ok(!/id="pg-name"/.test(pg.projects.view()), 'cancel hides the form');

console.log(fails ? fails + ' FAILED' : 'programmes_view: all passed');
process.exit(fails ? 1 : 0);
