// Reports: logged time across half-months, by project, by person or over time, with charts and a CSV download.
// Filters: a range of half-months, the people and the projects or categories to include, and what the bars are split by.
// Read-only. Estimates are not included: this page only reads what people logged.
const H = window.Hub, { sb, esc, fail } = H;

/* ---------- state ---------- */
const PAGE = 1000; // the API returns at most 1000 rows a call
const D = { cats: [], logs: [], entries: [], from: null, to: null }; // D.from/D.to: the range D.logs and D.entries hold
const S = { from: null, to: null, view: 'project', split: 'group', people: null, targets: null, open: null, q: { people: '', targets: '' }, token: 0 };
// S.people / S.targets: null means everyone / everything; otherwise the Set of person ids / target keys picked.
const NARROW = '<span class="mut">–</span>';
const ORDER = ['Client projects', 'Internal and misc. projects', 'General work', 'Time off'];

/* ---------- helpers ---------- */
const fmt = n => String(Math.round((+n || 0) * 10) / 10);
const hrs = n => (+n || 0) > 0 ? fmt(n) : NARROW; // table cells: zero is a dash
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const pe = () => H.period;
const plabel = s => H.MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + '–' + (+pe().endP(s).slice(8)) + ', ' + s.slice(0, 4);
const isClosed = start => pe().endP(start) < H.today();
const curPeriod = () => pe().pOf(pe().pi(H.today()));
const projOf = id => (H.data.projects || []).find(p => p.id === id);
const catOf = id => D.cats.find(c => c.id === id);
const keyOf = e => e.project_id ? 'p:' + e.project_id : 'c:' + e.category_id;
const percent = n => H.pct ? H.pct(n) : isFinite(n) ? Math.round(n * 100) + '%' : '–';
const allowed = () => !!H.me && H.seesAll();

function startPeriod() {
  const ts = typeof H.settings.time_tracking_start === 'string' ? H.settings.time_tracking_start : '';
  const from = [ts, S.first].filter(Boolean).sort()[0]; // history brought over from the old tracker starts before the tracking start
  return pe().pOf(pe().pi(from || H.today()));
}
function periodList() { // oldest first, from the earliest log or the tracking start to the current period
  const a = pe().pi(startPeriod()), b = pe().pi(curPeriod()), o = [];
  for (let n = a; n <= b; n++) o.push(pe().pOf(n));
  return o;
}
function ensure() { // default: the last 6 periods up to the most recent closed one (fewer if fewer exist)
  const l = periodList(); if (!l.length) { S.from = S.to = null; return l; }
  if (!S.from || !S.to || !l.includes(S.from) || !l.includes(S.to)) {
    const closed = l.filter(isClosed), last = closed.length ? closed[closed.length - 1] : l[l.length - 1], i = l.indexOf(last);
    S.from = l[Math.max(0, i - 5)]; S.to = last;
  }
  if (S.from > S.to) [S.from, S.to] = [S.to, S.from];
  return l;
}
const rangeList = () => periodList().filter(p => p >= S.from && p <= S.to);

/* ---------- target grouping (same rules as Team time) ---------- */
function groupOf(key) {
  if (key[0] === 'p') { const p = projOf(key.slice(2)); return p ? (p.type === 'internal' ? 'Internal and misc. projects' : 'Client projects') : 'General work'; }
  const c = catOf(key.slice(2)); return c && c.type === 'time_off' ? 'Time off' : 'General work';
}
function nameOf(key) { const x = key[0] === 'p' ? projOf(key.slice(2)) : catOf(key.slice(2)); return x ? x.name : 'Removed target'; }
const personName = id => { const x = H.db.people.find(q => q.id === id); return x ? x.name : 'Former team member'; };

/* ---------- data ---------- */
async function pull(table, cols, order, from, to) {
  const out = [];
  for (let at = 0; ; at += PAGE) {
    let q = sb.from(table).select(cols).gte('period_start', from).lte('period_start', to);
    for (const c of order) q = q.order(c);
    const { data, error } = await q.range(at, at + PAGE - 1);
    if (error) return { error };
    out.push(...(data || [])); if ((data || []).length < PAGE) return { data: out };
  }
}
async function fetchRange() {
  if (!S.from) { D.logs = []; D.entries = []; D.from = D.to = null; return true; }
  const from = S.from, to = S.to, token = ++S.token;
  const res = await Promise.all([sb.from('time_categories').select('id,name,type').order('sort'),
    pull('time_logs', 'person_id,period_start', ['person_id', 'period_start'], from, to),
    pull('time_entries', 'person_id,period_start,project_id,category_id,hours', ['id'], from, to)]);
  if (token !== S.token) return false; // a newer range was asked for meanwhile
  for (const r of res) if (r.error) { fail('Could not load the report', r.error); return false; }
  D.cats = res[0].data || []; D.logs = res[1].data || []; D.entries = res[2].data || []; D.from = from; D.to = to;
  return true;
}
async function load() {
  if (!allowed()) return;
  const q = sb.from('time_logs').select('period_start').order('period_start'), f = await (q.limit ? q.limit(1) : q);
  S.first = !f.error && f.data && f.data.length ? f.data.map(x => x.period_start).sort()[0] : null;
  ensure(); await fetchRange();
}

/* ---------- numbers ---------- */
const picked = (set, k) => !set || set.has(k);
const filtered = () => !!(S.people || S.targets);
function model() {
  const list = rangeList(), ents = D.entries.filter(e => (+e.hours || 0) > 0 && e.period_start >= S.from && e.period_start <= S.to && picked(S.people, e.person_id) && picked(S.targets, keyOf(e)));
  const logs = D.logs.filter(l => l.period_start >= S.from && l.period_start <= S.to && picked(S.people, l.person_id));
  const total = sum(ents, e => +e.hours), timeOff = sum(ents.filter(e => groupOf(keyOf(e)) === 'Time off'), e => +e.hours);
  const client = sum(ents.filter(e => groupOf(keyOf(e)) === 'Client projects'), e => +e.hours);
  return { list, ents, logs, total, timeOff, client, worked: total - timeOff, people: new Set(logs.map(l => l.person_id)) };
}
function byProject(m) {
  const by = {};
  for (const e of m.ents) { const k = keyOf(e), t = by[k] || (by[k] = { key: k, name: nameOf(k), group: groupOf(k), per: {}, total: 0 }); t.per[e.period_start] = (t.per[e.period_start] || 0) + +e.hours; t.total += +e.hours; }
  const groups = ORDER.map(g => [g, Object.values(by).filter(t => t.group === g).sort((a, b) => (b.total - a.total) || a.name.localeCompare(b.name))]).filter(g => g[1].length);
  const colTotals = {}; for (const e of m.ents) colTotals[e.period_start] = (colTotals[e.period_start] || 0) + +e.hours;
  return { groups, colTotals };
}
function byPerson(m) {
  const by = {}, get = id => by[id] || (by[id] = { id, name: personName(id), g: {}, total: 0, logged: new Set() });
  for (const e of m.ents) { const t = get(e.person_id), g = groupOf(keyOf(e)); t.g[g] = (t.g[g] || 0) + +e.hours; t.total += +e.hours; }
  for (const l of m.logs) get(l.person_id).logged.add(l.period_start);
  const rows = Object.values(by).filter(t => t.total > 0 || (t.logged.size && !S.targets)).sort((a, b) => a.name.localeCompare(b.name));
  for (const t of rows) { // periods the person was expected in, plus any they logged outside that
    const x = H.db.people.find(q => q.id === t.id), exp = new Set(m.list.filter(p => !x || ((!x.start_date || x.start_date <= pe().endP(p)) && (!x.end_date || x.end_date >= p))));
    for (const p of t.logged) exp.add(p); t.expected = exp.size;
  }
  return rows;
}
const clientShare = (client, worked) => worked > 0 ? client / worked : NaN;

/* ---------- filters: people and projects ---------- */
const KIND = { people: { all: 'All people', some: n => n + ' people', none: 'No one' }, targets: { all: 'All projects', some: n => n + ' picked', none: 'Nothing' } };
function inRange() { return D.entries.filter(e => (+e.hours || 0) > 0 && e.period_start >= S.from && e.period_start <= S.to); }
function options(kind) { // what each list offers: whoever or whatever has hours in the range, plus anything already picked
  const hrsBy = {}, ents = inRange(), key = kind === 'people' ? (e => e.person_id) : keyOf;
  for (const e of ents) hrsBy[key(e)] = (hrsBy[key(e)] || 0) + +e.hours;
  const keys = new Set(Object.keys(hrsBy)); if (S[kind]) for (const k of S[kind]) keys.add(k);
  if (kind === 'people') {
    const team = id => { const x = H.db.people.find(q => q.id === id), t = x && x.team_id && H.TM ? H.TM(x.team_id) : null; return t ? t.name : 'No team'; };
    return [...keys].map(k => ({ key: k, name: personName(k), group: team(k), h: hrsBy[k] || 0 })).sort((a, b) => (a.group === 'No team') - (b.group === 'No team') || a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  }
  return [...keys].map(k => ({ key: k, name: nameOf(k), group: groupOf(k), h: hrsBy[k] || 0 })).sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.name.localeCompare(b.name));
}
function pickLabel(kind, opts) {
  const set = S[kind]; if (!set) return KIND[kind].all;
  const on = opts.filter(o => set.has(o.key));
  return !on.length ? KIND[kind].none : on.length === opts.length ? KIND[kind].all : on.length === 1 ? on[0].name : KIND[kind].some(on.length);
}
function picker(kind, title) {
  const opts = options(kind), set = S[kind], open = S.open === kind, q = (S.q[kind] || '').toLowerCase(), hit = o => !q || o.name.toLowerCase().includes(q);
  const groups = [...new Set(opts.map(o => o.group))].map(g => [g, opts.filter(o => o.group === g)]);
  const box = (attrs, on, mixed) => `<input type="checkbox" ${attrs}${on ? ' checked' : ''}${mixed ? ' data-mixed' : ''}>`;
  const list = groups.map(([g, os]) => { const n = os.filter(o => picked(set, o.key)).length;
    return `<div class="rp-g"${os.some(hit) ? '' : ' hidden'}><label>${box(`data-rp-grp="${kind}" data-v="${esc(g)}"`, n === os.length, n > 0 && n < os.length)}<span>${esc(g)}</span></label></div>`
      + os.map(o => `<div class="rp-i" data-name="${esc(o.name.toLowerCase())}"${hit(o) ? '' : ' hidden'}><label>${box(`data-rp-item="${kind}" value="${esc(o.key)}"`, picked(set, o.key))}<span>${esc(o.name)}</span><small>${o.h ? fmt(o.h) + ' h' : ''}</small></label><button class="rp-only" data-act="rp-only" data-v="${kind}" data-k="${esc(o.key)}">Only</button></div>`).join(''); }).join('');
  return `<div class="f rp-pick"><span id="rp-${kind}-l">${title}</span><button class="rp-btn${set ? ' on' : ''}" data-act="rp-open" data-v="${kind}" aria-expanded="${open}" aria-labelledby="rp-${kind}-l rp-${kind}-v"><span id="rp-${kind}-v">${esc(pickLabel(kind, opts))}</span></button>
    ${open ? `<div class="rp-pop" data-pop="${kind}"><input type="search" data-rp-q="${kind}" placeholder="Search" aria-label="Search ${title.toLowerCase()}" value="${esc(S.q[kind] || '')}" autocomplete="off">
      <div class="rp-acts"><button class="sm" data-act="rp-all" data-v="${kind}">Select all</button><button class="sm" data-act="rp-none" data-v="${kind}">Clear</button></div>
      <div class="rp-list">${list || '<p class="note">Nothing logged in this range.</p>'}</div></div>` : ''}</div>`;
}
function setKeys(kind, keys, on, only) {
  const all = options(kind).map(o => o.key), s = only ? new Set() : new Set(S[kind] || all);
  for (const k of keys) on ? s.add(k) : s.delete(k);
  S[kind] = all.every(k => s.has(k)) ? null : s;
}

/* ---------- charts ---------- */
const BAR = { project: 'project', person: 'person', time: 'period' }; // what each bar is, per view
const SPLITS = { project: ['group', 'person'], person: ['group', 'project'], time: ['group', 'project', 'person'] };
const SPLIT_NAME = { group: 'Type of work', project: 'Project', person: 'Person' };
const GCOL = ['var(--accent)', 'var(--good)', 'var(--warn)', 'var(--muted)']; // the group colours of Home and My time, in ORDER
const CCOL = [1, 2, 3, 4, 5, 6].map(i => `var(--ch${i})`), OTHER = 'var(--ch0)', TOP = 6; // a validated categorical palette; the rest fold into Other
const DIM = { project: keyOf, person: e => e.person_id, period: e => e.period_start, group: e => groupOf(keyOf(e)) };
const dimName = (d, k) => d === 'project' ? nameOf(k) : d === 'person' ? personName(k) : d === 'period' ? plabel(k) : k;
const split = () => SPLITS[S.view].includes(S.split) ? S.split : 'group';
function series(m) { // the colours: one per type of work, or the 6 largest projects or people plus Other
  const d = split(), tot = {};
  for (const e of m.ents) tot[DIM[d](e)] = (tot[DIM[d](e)] || 0) + +e.hours;
  if (d === 'group') return { d, of: DIM.group, tot, list: ORDER.filter(g => tot[g]).map(g => ({ key: g, name: g, color: GCOL[ORDER.indexOf(g)], h: tot[g] })) };
  const keys = Object.keys(tot).sort((a, b) => tot[b] - tot[a] || dimName(d, a).localeCompare(dimName(d, b))), top = keys.length > TOP + 1 ? keys.slice(0, TOP) : keys.slice(0, TOP + 1);
  const list = top.map((k, i) => ({ key: k, name: dimName(d, k), color: CCOL[i] || OTHER, h: tot[k] })), rest = keys.slice(top.length);
  if (rest.length) list.push({ key: '~other', name: `Other (${rest.length} more)`, color: OTHER, h: sum(rest, k => tot[k]) });
  const inTop = new Set(top); return { d, tot, list, of: e => inTop.has(DIM[d](e)) ? DIM[d](e) : '~other' };
}
function bars(m, sr) {
  const bd = BAR[S.view], by = new Map(), get = k => by.get(k) || (by.set(k, { key: k, name: dimName(bd, k), total: 0, seg: {} }), by.get(k));
  for (const e of m.ents) { const b = get(DIM[bd](e)), s = sr.of(e); b.seg[s] = (b.seg[s] || 0) + +e.hours; b.total += +e.hours; }
  if (bd === 'period') return m.list.map(get);
  return [...by.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
const tipOf = (b, s, h) => `${b.name}\n${s.name}: ${fmt(h)} h · ${percent(h / b.total)}`;
const segs = (b, sr) => sr.list.filter(s => b.seg[s.key] > 0).map(s => `<i style="flex-grow:${Math.round(b.seg[s.key] * 100) / 100};background:${s.color}" data-tip="${esc(tipOf(b, s, b.seg[s.key]))}"></i>`).join('');
const LIMIT = 15;
function hchart(m, sr) { // one bar per project or person, longest first
  const bs = bars(m, sr), max = Math.max(...bs.map(b => b.total)) || 1, shown = bs.slice(0, LIMIT);
  return `<div class="rc-h">${shown.map(b => `<div class="rc-row"><span class="rc-name" title="${esc(b.name)}">${esc(b.name)}</span><div class="rc-track"><div class="rc-bar" style="width:${Math.round(b.total / max * 10000) / 100}%">${segs(b, sr)}</div></div><span class="rc-val">${fmt(b.total)} h<small>${percent(b.total / m.total)}</small></span></div>`).join('')}</div>
    ${bs.length > LIMIT ? `<p class="note keep rc-more">The ${LIMIT} largest of ${bs.length}. The table below has them all.</p>` : ''}`;
}
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
function vchart(m, sr) { // one column per half-month, oldest on the left
  const bs = bars(m, sr), hi = Math.max(...bs.map(b => b.total)) || 1, step = niceStep(hi / 4), top = Math.ceil(hi / step) * step, n = Math.round(top / step);
  const every = bs.length > 28 ? 4 : bs.length > 14 ? 2 : 1, pc = v => Math.round(v / top * 10000) / 100;
  const ticks = Array.from({ length: n + 1 }, (_, i) => `<span class="rc-tick" style="bottom:${pc(i * step)}%"><b>${fmt(i * step)}</b></span>`).join('');
  const lab = (p, i) => i % every ? '' : `${H.MON[+p.slice(5, 7) - 1]} ${+p.slice(8)}${i === 0 || p.slice(5) === '01-01' ? `<small>${p.slice(0, 4)}</small>` : ''}`;
  return `<div class="rc-v${bs.length > 8 ? ' rc-many' : ''}"><div class="rc-plot">${ticks}<div class="rc-cols">${bs.map(b => `<div class="rc-col">${b.total ? `<span class="rc-tot" style="bottom:${pc(b.total)}%">${fmt(b.total)}</span>` : ''}<div class="rc-stack" style="height:${pc(b.total)}%">${segs(b, sr)}</div></div>`).join('')}</div></div>
    <div class="rc-x">${bs.map((b, i) => `<span${i % (every * 2) ? ' class="rc-alt"' : ''}>${lab(b.key, i)}</span>`).join('')}</div></div><p class="note keep rc-unit">Hours logged per half-month</p>`;
}
function legend(sr) { return `<div class="legend rc-leg">${sr.list.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)} <b>${fmt(s.h)} h</b></span>`).join('')}</div>`; }
function chart(m) {
  const sr = series(m), segBtns = SPLITS[S.view].map(k => `<button data-act="rp-split" data-v="${k}" aria-pressed="${split() === k}">${SPLIT_NAME[k]}</button>`).join('');
  return `<div class="rc-top">${legend(sr)}<div class="f rc-split"><span id="rp-split-l">Colour by</span><div class="seg" role="group" aria-labelledby="rp-split-l">${segBtns}</div></div></div>
    ${S.view === 'time' ? vchart(m, sr) : hchart(m, sr)}`;
}

/* ---------- tables ---------- */
function tableMatrix(m, rows, first) { // rows: [{name, per:{period:h}, total}], one column per half-month
  const head = `<tr><th>${first}</th>${m.list.map(p => pe().phead ? pe().phead(p) : `<th class="n">${plabel(p)}</th>`).join('')}<th class="n">Total</th><th class="n">Share</th></tr>`;
  const body = rows.map(t => `<tr><td>${esc(t.name)}</td>${m.list.map(p => `<td class="n">${hrs(t.per[p])}</td>`).join('')}<td class="n"><b>${fmt(t.total)}</b></td><td class="n">${percent(t.total / m.total)}</td></tr>`).join('');
  const foot = `<tr class="total"><td>Total</td>${m.list.map(p => `<td class="n">${hrs(sum(rows, t => t.per[p] || 0))}</td>`).join('')}<td class="n">${fmt(m.total)}</td><td class="n">100%</td></tr>`;
  return `<table class="stick tc${m.list.length + 2}"><thead>${head}</thead><tbody>${body}${foot}</tbody></table>`;
}
function timeRows(m) { // the rows of the Over time table when it is not the project table
  const d = split(), by = {};
  for (const e of m.ents) { const k = DIM[d](e), t = by[k] || (by[k] = { key: k, name: dimName(d, k), per: {}, total: 0 }); t.per[e.period_start] = (t.per[e.period_start] || 0) + +e.hours; t.total += +e.hours; }
  return d === 'group' ? ORDER.filter(g => by[g]).map(g => by[g]) : Object.values(by).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- views ---------- */
function tableProject(m) {
  const { groups, colTotals } = byProject(m), cols = m.list.length + 3;
  const head = `<tr><th>Project or category</th>${m.list.map(p => pe().phead ? pe().phead(p) : `<th class="n">${plabel(p)}</th>`).join('')}<th class="n">Total</th><th class="n">Share</th></tr>`;
  const body = groups.map(([g, rows]) => { const gt = sum(rows, t => t.total);
    return (rows.length < 2 ? `<tr class="grp"><td>${g}</td>${'<td></td>'.repeat(cols - 1)}</tr>` : `<tr class="grp"><td>${g}</td>${m.list.map(p => `<td class="n">${hrs(sum(rows, t => t.per[p] || 0))}</td>`).join('')}<td class="n">${fmt(gt)}</td><td class="n">${percent(gt / m.total)}</td></tr>`) + rows.map(t => `<tr><td>${esc(t.name)}</td>${m.list.map(p => `<td class="n">${hrs(t.per[p])}</td>`).join('')}<td class="n"><b>${fmt(t.total)}</b></td><td class="n">${percent(t.total / m.total)}</td></tr>`).join(''); }).join('');
  const foot = `<tr class="total"><td>Total</td>${m.list.map(p => `<td class="n">${hrs(colTotals[p])}</td>`).join('')}<td class="n">${fmt(m.total)}</td><td class="n">100%</td></tr>`;
  return `<table class="stick tc${m.list.length + 2}"><thead>${head}</thead><tbody>${body}${foot}</tbody></table>`;
}
function tablePerson(m) {
  const rows = byPerson(m), n = m.list.length, g = (t, k) => t.g[k] || 0;
  const head = '<tr><th>Person</th><th class="n">Client projects</th><th class="n">Internal and misc. projects</th><th class="n">General work</th><th class="n">Time off</th><th class="n">Total</th><th class="n">On client projects</th><th class="n">Periods logged</th></tr>';
  const body = rows.map(t => `<tr><td>${esc(t.name)}</td>${ORDER.map(k => `<td class="n">${hrs(g(t, k))}</td>`).join('')}<td class="n"><b>${fmt(t.total)}</b></td><td class="n">${percent(clientShare(g(t, 'Client projects'), t.total - g(t, 'Time off')))}</td><td class="n">${t.logged.size} of ${t.expected}</td></tr>`).join('');
  const foot = `<tr class="total"><td>Total</td>${ORDER.map(k => `<td class="n">${hrs(sum(rows, t => g(t, k)))}</td>`).join('')}<td class="n">${fmt(m.total)}</td><td class="n">${percent(clientShare(m.client, m.worked))}</td><td class="n">${m.logs.length} ${m.logs.length === 1 ? 'log' : 'logs'}</td></tr>`;
  return `<table class="stick tc6"><thead>${head}</thead><tbody>${body}${foot}</tbody></table>`;
}
function stats(m) {
  const n = m.people.size, who = new Set(m.ents.map(e => e.person_id)).size;
  const third = S.targets ? `<div class="stat"><span>People</span><b>${who}</b><small>with hours on what is picked</small></div>`
    : `<div class="stat"><span>Logs</span><b>${m.logs.length}</b><small>from ${n} ${n === 1 ? 'person' : 'people'}</small></div>`;
  return `<div class="stats">
    <div class="stat"><span>Hours logged</span><b>${fmt(m.total)} h</b><small>${m.list.length} ${m.list.length === 1 ? 'half-month' : 'half-months'}</small></div>
    <div class="stat"><span>On client projects</span><b>${percent(clientShare(m.client, m.worked))}</b><small>of time worked</small></div>
    ${third}</div>`;
}
const rangeText = () => S.from === S.to ? plabel(S.from) : plabel(S.from) + ' to ' + plabel(S.to);
function scope() { // the filters in words, for the panel titles
  const out = [rangeText()];
  for (const k of ['people', 'targets']) if (S[k]) out.push(pickLabel(k, options(k)));
  return out.join(' · ');
}
const TABLES = { project: 'By project and half-month', person: 'By person and type of work', time: 'By half-month' };
const TITLES = { project: 'Hours by project', person: 'Hours by person', time: 'Hours over time' };
function table(m) {
  if (S.view === 'person') return tablePerson(m);
  if (S.view === 'time' && split() !== 'project') return tableMatrix(m, timeRows(m), SPLIT_NAME[split()]);
  return tableProject(m);
}
function view() {
  const head = '<div><h1>Reports</h1><p class="sub">Logged time across half-months. Estimates are not included.</p></div>';
  if (!allowed()) return head + '<div class="panel"><div class="bd"><p class="sub">Reports are open to admins and project admins.</p></div></div>';
  const l = ensure();
  if (!l.length) return head + '<div class="panel"><div class="bd"><p class="sub">There are no periods to show yet.</p></div></div>';
  const opts = v => l.slice().reverse().map(x => `<option value="${x}" ${x === v ? 'selected' : ''}>${plabel(x)}</option>`).join('');
  const m = model(), empty = !m.ents.length, v = S.view;
  const ctl = `<div class="t-ctl"><label class="f">From<select data-rp-from>${opts(S.from)}</select></label><label class="f">To<select data-rp-to>${opts(S.to)}</select></label>
    ${picker('people', 'People')}${picker('targets', 'Projects and categories')}${filtered() ? '<button class="ghost rp-reset" data-act="rp-reset">Show everything</button>' : ''}
    <button class="r-dl" data-act="rp-csv" ${empty ? 'disabled' : ''}>Download CSV</button></div>
    <div class="t-ctl"><div class="f"><span id="rp-view-l">View</span><div class="seg" role="group" aria-labelledby="rp-view-l"><button data-act="rp-view" data-v="project" aria-pressed="${v === 'project'}">By project</button><button data-act="rp-view" data-v="person" aria-pressed="${v === 'person'}">By person</button><button data-act="rp-view" data-v="time" aria-pressed="${v === 'time'}">Over time</button></div></div></div>`;
  if (empty) return `${head}${ctl}<div class="panel"><div class="bd"><p class="sub">${filtered() && inRange().length ? 'Nothing logged matches the people and projects picked in ' + rangeText() + '.' : `Nothing is logged ${S.from === S.to ? 'in' : 'from'} ${plabel(S.from)}${S.from === S.to ? '' : ' to ' + plabel(S.to)}.`}</p></div></div>`;
  return `${head}${ctl}${stats(m)}<div class="panel rc"><div class="hd"><h2>${TITLES[v]}</h2><span class="note keep">${esc(scope())}</span></div><div class="bd">${chart(m)}</div></div>
    <div class="panel"><div class="hd"><h2>${TABLES[v]}</h2></div>
    <div class="scroll">${table(m)}</div></div>`;
}
function after() { // reopened list: keep its scroll, focus and half-ticked group boxes
  const pop = document.querySelector('.rp-pop'); if (!pop || !pop.querySelectorAll) return;
  for (const b of pop.querySelectorAll('input[data-mixed]')) b.indeterminate = true;
  const list = pop.querySelector('.rp-list'); if (list && S.scroll) list.scrollTop = S.scroll;
  const f = S.focus ? pop.querySelector(S.focus) : null; if (f) f.focus(); S.focus = null;
}
H.pages.reports = { load, view, after };

/* ---------- CSV ---------- */
const cell = (x, text) => { let s = String(x ?? ''); if (text && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const num = n => String(Math.round((+n || 0) * 100) / 100);
const pct1 = n => isFinite(n) ? String(Math.round(n * 1000) / 10) : '';
function csvRows() { // the table currently shown, as arrays of [value, isText]
  const m = model(), t = (...a) => a.map(x => [x, true]), n = (...a) => a.map(x => [x, false]);
  if (S.view === 'time' && split() !== 'project') {
    const rows = timeRows(m), out = [[...t(SPLIT_NAME[split()]), ...t(...m.list.map(plabel)), ...t('Total', 'Share of all hours (%)')]];
    for (const r of rows) out.push([...t(r.name), ...n(...m.list.map(p => num(r.per[p])), num(r.total), pct1(r.total / m.total))]);
    out.push([...t('Total'), ...n(...m.list.map(p => num(sum(rows, r => r.per[p] || 0))), num(m.total), '100')]);
    return out;
  }
  if (S.view !== 'person') {
    const { groups, colTotals } = byProject(m), out = [[...t('Group', 'Project or category'), ...t(...m.list.map(plabel)), ...t('Total', 'Share of all hours (%)')]];
    for (const [g, rows] of groups) for (const r of rows) out.push([...t(g, r.name), ...n(...m.list.map(p => num(r.per[p]))), ...n(num(r.total), pct1(r.total / m.total))]);
    out.push([...t('Total', ''), ...n(...m.list.map(p => num(colTotals[p]))), ...n(num(m.total), '100')]);
    return out;
  }
  const rows = byPerson(m), g = (r, k) => r.g[k] || 0;
  const out = [t('Person', 'Client projects', 'Internal and misc. projects', 'General work', 'Time off', 'Total', 'On client projects (%)', 'Periods logged', 'Periods expected')];
  for (const r of rows) out.push([...t(r.name), ...n(...ORDER.map(k => num(g(r, k))), num(r.total), pct1(clientShare(g(r, 'Client projects'), r.total - g(r, 'Time off'))), r.logged.size, r.expected)]);
  out.push([...t('Total'), ...n(...ORDER.map(k => num(sum(rows, r => g(r, k)))), num(m.total), pct1(clientShare(m.client, m.worked)), m.logs.length, '')]);
  return out;
}
const csvText = () => csvRows().map(r => r.map(([x, text]) => cell(x, text)).join(',')).join('\r\n') + '\r\n';
const csvName = () => `hub-time-${S.view === 'time' ? 'over-time-by-' + split() : 'by-' + S.view}-${S.from}-to-${S.to}${filtered() ? '-filtered' : ''}.csv`;
function download() {
  if (!model().ents.length) return;
  const url = URL.createObjectURL(new Blob(['﻿' + csvText()], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
  a.href = url; a.download = csvName(); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- events ---------- */
async function setRange(from, to) {
  if (from > to) [from, to] = [to, from];
  const same = from === D.from && to === D.to; S.from = from; S.to = to;
  if (!same && !(await fetchRange()) && D.from && (D.from !== S.from || D.to !== S.to)) { S.from = D.from; S.to = D.to; } // keep showing what is loaded
  H.render();
}
function redraw(focus) { // re-render with the open list kept where it was
  const list = document.querySelector && document.querySelector('.rp-pop .rp-list'); S.scroll = list ? list.scrollTop : 0; S.focus = focus || null; H.render();
}
const sel = v => `[value="${String(v).replace(/["\\]/g, '\\$&')}"]`;
document.addEventListener('click', e => {
  if (!H.me) return;
  const t = e.target.closest && e.target.closest('[data-act]');
  if (S.open && !(e.target.closest && e.target.closest('.rp-pick'))) { S.open = null; if (!t || !/^rp-/.test(t.dataset.act)) { H.render(); return; } } // a click outside closes the list
  if (!t || !/^rp-/.test(t.dataset.act)) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'rp-view') { if (S.view !== v) { S.view = v; S.open = null; H.render(); } }
  else if (a === 'rp-split') { if (S.split !== v) { S.split = v; H.render(); } }
  else if (a === 'rp-csv') download();
  else if (a === 'rp-open') { S.open = S.open === v ? null : v; S.scroll = 0; S.focus = S.open ? 'input[type=search]' : null; H.render(); }
  else if (a === 'rp-all') { S[v] = null; redraw(); }
  else if (a === 'rp-none') { S[v] = new Set(); redraw(); }
  else if (a === 'rp-only') { setKeys(v, [t.dataset.k], true, true); redraw(); }
  else if (a === 'rp-reset') { S.people = S.targets = null; S.open = null; H.render(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) { const k = S.open; S.open = null; H.render(); const b = document.querySelector(`[data-act="rp-open"][data-v="${k}"]`); if (b && b.focus) b.focus(); } });
document.addEventListener('input', e => { // search a list: hide what does not match, without redrawing
  const t = e.target, k = t.dataset && t.dataset.rpQ; if (!k) return;
  S.q[k] = t.value; const q = t.value.trim().toLowerCase(), pop = t.closest('.rp-pop'); if (!pop) return;
  let g = null, any = false; const close = () => { if (g) g.hidden = !any; };
  for (const el of pop.querySelectorAll('.rp-g,.rp-i')) {
    if (el.classList.contains('rp-g')) { close(); g = el; any = false; continue; }
    const hit = !q || el.dataset.name.includes(q); el.hidden = !hit; any = any || hit;
  }
  close();
});
document.addEventListener('change', async e => {
  const t = e.target; if (!H.me || !t.dataset) return;
  if (t.dataset.rpItem) { setKeys(t.dataset.rpItem, [t.value], t.checked); redraw(`input[data-rp-item]${sel(t.value)}`); return; }
  if (t.dataset.rpGrp) { const k = t.dataset.rpGrp, keys = options(k).filter(o => o.group === t.dataset.v).map(o => o.key); setKeys(k, keys, t.checked); redraw(`input[data-rp-grp][data-v="${String(t.dataset.v).replace(/["\\]/g, '\\$&')}"]`); return; }
  if (t.dataset.rpFrom === undefined && t.dataset.rpTo === undefined) return;
  await setRange(t.dataset.rpFrom !== undefined ? t.value : S.from, t.dataset.rpTo !== undefined ? t.value : S.to);
});

/* ---------- hover: what a bar segment holds ---------- */
let tip = null;
function showTip(el, x, y) {
  if (!tip) { tip = document.createElement('div'); tip.id = 'rc-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
  tip.textContent = el.dataset.tip; tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - w - 8)) + 'px'; tip.style.top = (y - h - 12 < 8 ? y + 18 : y - h - 12) + 'px';
}
document.addEventListener('pointermove', e => {
  const el = e.target.closest && e.target.closest('.rc [data-tip]');
  if (el) showTip(el, e.clientX, e.clientY); else if (tip && !tip.hidden) tip.hidden = true;
});
window.addEventListener('scroll', () => { if (tip) tip.hidden = true; }, true);
