// The "Mine" filter on the Projects list: open projects the viewer owns or coordinates. No network, no database.
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
const listeners = {};
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener(n, f) { (listeners[n] = listeners[n] || []).push(f); } };
globalThis.window = { addEventListener() {} };
const people = [{ id: 'a', name: 'Ann', role_id: 'r1', access_level: 'admin' }, { id: 'o', name: 'Olu', role_id: 'r1', access_level: 'owner' }, { id: 'b', name: 'Bea', role_id: 'r1', access_level: 'coord' }, { id: 'z', name: 'Zed', role_id: 'r1', access_level: 'coord' }];
let me = people[0], rendered = 0;
const mkp = (id, name, stage, owner_id, type = 'client') => ({ id, name, type, client_id: 'c1', stage, owner_id, programme_id: null });
const projects = [mkp('p1', 'Owned active', 'active', 'a'), mkp('p2', 'Owned quote', 'quote', 'a'), mkp('p3', 'Owned completed', 'completed', 'a'), mkp('p4', 'Owned lost', 'lost', 'a'),
  mkp('p5', 'Coordinated active', 'active', 'o'), mkp('p6', 'Coordinated quote', 'quote', 'o'), mkp('p7', 'Coordinated completed', 'completed', 'o'), mkp('p8', 'Someone elses', 'active', 'o'), mkp('p9', 'Own internal', 'quote', 'a', 'internal')];
const coords = [['p5', 'a'], ['p6', 'a'], ['p7', 'a'], ['p5', 'b'], ['p8', 'z']].map(([project_id, person_id]) => ({ project_id, person_id }));
const ov = p => ({ project_id: p.id, stage: p.stage, internal: p.type === 'internal', started: p.stage === 'active', health: null, price: 1000, lines: [], versions: [] });
const chain = data => { const o = { select: () => o, order: () => o, eq: () => o, maybeSingle: () => o, then: f => Promise.resolve({ data, error: null }).then(f) }; return o; };
window.Hub = { sb: { from: () => chain([]), rpc: n => Promise.resolve({ data: n === 'projects_overview' ? projects.filter(p => me.access_level !== 'coord' || coords.some(c => c.project_id === p.id && c.person_id === me.id)).map(ov) : [], error: null }) },
  $: s => document.querySelector(s), esc: s => String(s ?? ''), money: n => '$' + Math.round(n), pct: n => Math.round(n * 100) + '%', usd: s => s ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4) : '', parseUS: () => null, dlabel: s => s || '–', today: () => '2026-11-28', toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message), fails++; },
  TM: id => null, testMine: id => false, num: v => parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')) || 0, mval: v => v === '' || v == null ? '' : '$' + (+v).toLocaleString('en-US'), R: id => ({ id, name: 'Engineer' }), P: id => people.find(p => p.id === id), render() { rendered++; }, go() {}, reloadAll: async () => {}, seesAll: () => ['admin', 'padmin'].includes(me.access_level), db: { people },
  get me() { return me; }, pages: { quotes: {} }, data: { clients: [{ id: 'c1', name: 'Acme' }], projects, coords, programmes: [] } };
let fails = 0; const check = (name, ok) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name); };
await import('../web/vsrates.js'); await import('../web/pipeline.js'); await import('../web/projects.js');
const Hub = window.Hub, pg = Hub.pages;
const names = h => [...h.matchAll(/<tr class="click" data-act="p-open" data-v="(p\d+)"[^>]*><td class="name"><b>/g)].map(m => m[1]);
const chips = h => [...h.matchAll(/<button data-act="p-filter" data-v="(\w+)" aria-pressed="(true|false)">([^<]+)</g)].map(m => [m[1], m[2], m[3]]);
const click = async v => { const t = { tagName: 'BUTTON', dataset: { act: 'p-filter', v } }; for (const f of listeners.click) await f({ target: { closest: () => t } }); };
for (const who of people) { me = who; await pg.projects.load(); pg.projects.view(); }

me = people[0]; await pg.projects.load(); let h = pg.projects.view();
check('chips: Mine is right after All open, before Quotes', JSON.stringify(chips(h).map(c => c[2])) === JSON.stringify(['All open', 'Mine', 'Quotes', 'Active', 'Completed', 'Lost']));
check('default filter is All open (Mine not pressed)', chips(h).find(c => c[0] === 'all')[1] === 'true' && chips(h).find(c => c[0] === 'mine')[1] === 'false');
check('All open lists the six open projects, including ones only owned by someone else', JSON.stringify(names(h)) === JSON.stringify(['p1', 'p2', 'p5', 'p6', 'p8', 'p9']));
await click('mine'); h = pg.projects.view();
check('clicking Mine re-renders and presses Mine', rendered > 0 && chips(h).find(c => c[0] === 'mine')[1] === 'true');
check('admin Mine: owned or coordinated, quote or active only, in list order (internal one included)', JSON.stringify(names(h)) === JSON.stringify(['p1', 'p2', 'p5', 'p6', 'p9']));
check('admin Mine: not completed, lost, or projects only owned by someone else', !/Owned completed|Owned lost|Coordinated completed|Someone elses/.test(h));
await click('all'); h = pg.projects.view();
check('back to All open lists more than Mine did', names(h).length === 6 && chips(h).find(c => c[0] === 'mine')[1] === 'false');
me = people[1]; await pg.projects.load(); await click('mine'); h = pg.projects.view();
check('owner Mine: Coordinated active, Coordinated quote (owns), Someone elses (owns); not those owned by Ann', JSON.stringify(names(h)) === JSON.stringify(['p5', 'p6', 'p8']));
me = people[2]; await pg.projects.load(); h = pg.projects.view();
check('coordinator Mine: only the one project they coordinate (Bea owns nothing)', JSON.stringify(names(h)) === JSON.stringify(['p5']));
me = people[3]; await pg.projects.load(); h = pg.projects.view();
check('coordinator of a different project sees theirs, not Bea\'s', JSON.stringify(names(h)) === JSON.stringify(['p8']));
// kind of project: its own group of chips, client work listed before internal, each under a band when both show
const kinds = h => [...h.matchAll(/<button data-act="p-kind" data-v="(\w+)" aria-pressed="(true|false)">([^<]+)</g)].map(m => [m[1], m[2], m[3]]);
const kclick = async v => { const t = { tagName: 'BUTTON', dataset: { act: 'p-kind', v } }; for (const f of listeners.click) await f({ target: { closest: () => t } }); };
me = people[0]; await pg.projects.load(); await click('all'); h = pg.projects.view();
const bands = h => [...h.matchAll(/<tr class="grp"><td colspan="\d">([^<]*)</g)].map(m => m[1]);
check('kind chips: All kinds (pressed), Client, Internal and misc., Products', JSON.stringify(kinds(h)) === JSON.stringify([['all', 'true', 'All kinds'], ['client', 'false', 'Client'], ['internal', 'false', 'Internal and misc.'], ['product', 'false', 'Products']]));
check('all kinds: client projects first under their band, internal last under its band', JSON.stringify(bands(h)) === JSON.stringify(['Client projects', 'Internal and misc. projects']) && names(h).at(-1) === 'p9' && h.indexOf('Internal and misc. projects') > h.indexOf('data-v="p8"'));
await kclick('internal'); h = pg.projects.view();
check('Internal: only the internal project, no bands', JSON.stringify(names(h)) === JSON.stringify(['p9']) && !bands(h).length && kinds(h).find(c => c[0] === 'internal')[1] === 'true');
await kclick('client'); h = pg.projects.view();
check('Client: internal one left out, no bands', JSON.stringify(names(h)) === JSON.stringify(['p1', 'p2', 'p5', 'p6', 'p8']) && !bands(h).length);
await kclick('product'); h = pg.projects.view();
check('Products with none marked: says nothing matches', !names(h).length && /No projects match these filters\./.test(h));
projects.find(p => p.id === 'p2').is_product = true; projects.find(p => p.id === 'p9').is_product = true; h = pg.projects.view();
check('Products: marked ones of either kind, client first, each with a Product pill', JSON.stringify(names(h)) === JSON.stringify(['p2', 'p9']) && (h.match(/<span class="pill">Product<\/span>/g) || []).length === 2 && bands(h).length === 2);
await kclick('all'); h = pg.projects.view();
// the Home link sets the filter before it navigates
await click('all'); Hub.proj.setFilter('mine'); me = people[2]; await pg.projects.load(); h = pg.projects.view();
check('Hub.proj.setFilter("mine") (used by Home\'s link) selects Mine', chips(h).find(c => c[0] === 'mine')[1] === 'true' && names(h).length === 1);
Hub.proj.setFilter('all'); check('setFilter("all") restores All open', chips(pg.projects.view()).find(c => c[0] === 'all')[1] === 'true');
process.exit(fails ? 1 : 0);
