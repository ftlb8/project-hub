// Reports: logged time across half-months, by project or by person, with a CSV download.
// Read-only. Estimates are not included: this page only reads what people logged.
const H = window.Hub, { sb, esc, fail } = H;

/* ---------- state ---------- */
const PAGE = 1000; // the API returns at most 1000 rows a call
const D = { cats: [], logs: [], entries: [], from: null, to: null }; // D.from/D.to: the range D.logs and D.entries hold
const S = { from: null, to: null, view: 'project', token: 0 };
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
function model() {
  const list = rangeList(), ents = D.entries.filter(e => (+e.hours || 0) > 0 && e.period_start >= S.from && e.period_start <= S.to);
  const logs = D.logs.filter(l => l.period_start >= S.from && l.period_start <= S.to);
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
  const rows = Object.values(by).filter(t => t.total > 0 || t.logged.size).sort((a, b) => a.name.localeCompare(b.name));
  for (const t of rows) { // periods the person was expected in, plus any they logged outside that
    const x = H.db.people.find(q => q.id === t.id), exp = new Set(m.list.filter(p => !x || ((!x.start_date || x.start_date <= pe().endP(p)) && (!x.end_date || x.end_date >= p))));
    for (const p of t.logged) exp.add(p); t.expected = exp.size;
  }
  return rows;
}
const clientShare = (client, worked) => worked > 0 ? client / worked : NaN;

/* ---------- views ---------- */
function stats(m) {
  const n = m.people.size;
  return `<div class="stats">
    <div class="stat"><span>Hours logged</span><b>${fmt(m.total)} h</b><small>${m.list.length} ${m.list.length === 1 ? 'half-month' : 'half-months'}</small></div>
    <div class="stat"><span>On client projects</span><b>${percent(clientShare(m.client, m.worked))}</b><small>of time worked</small></div>
    <div class="stat"><span>Logs</span><b>${m.logs.length}</b><small>from ${n} ${n === 1 ? 'person' : 'people'}</small></div></div>`;
}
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
function view() {
  const head = '<div><h1>Reports</h1><p class="sub">Logged time across half-months. Estimates are not included.</p></div>';
  if (!allowed()) return head + '<div class="panel"><div class="bd"><p class="sub">Reports are open to admins and project admins.</p></div></div>';
  const l = ensure();
  if (!l.length) return head + '<div class="panel"><div class="bd"><p class="sub">There are no periods to show yet.</p></div></div>';
  const opts = v => l.slice().reverse().map(x => `<option value="${x}" ${x === v ? 'selected' : ''}>${plabel(x)}</option>`).join('');
  const m = model(), empty = !m.ents.length, v = S.view;
  const ctl = `<div class="t-ctl"><label class="f">From<select data-rp-from>${opts(S.from)}</select></label><label class="f">To<select data-rp-to>${opts(S.to)}</select></label>
    <div class="f"><span id="rp-view-l">View</span><div class="seg" role="group" aria-labelledby="rp-view-l"><button data-act="rp-view" data-v="project" aria-pressed="${v === 'project'}">By project</button><button data-act="rp-view" data-v="person" aria-pressed="${v === 'person'}">By person</button></div></div>
    <button class="r-dl" data-act="rp-csv" ${empty ? 'disabled' : ''}>Download CSV</button></div>`;
  if (empty) return `${head}${ctl}<div class="panel"><div class="bd"><p class="sub">Nothing is logged ${S.from === S.to ? 'in' : 'from'} ${plabel(S.from)}${S.from === S.to ? '' : ' to ' + plabel(S.to)}.</p></div></div>`;
  return `${head}${ctl}${stats(m)}<div class="panel"><div class="hd"><h2>${v === 'project' ? 'Hours by project' : 'Hours by person'}</h2><span class="note keep">${S.from === S.to ? plabel(S.from) : plabel(S.from) + ' to ' + plabel(S.to)}</span></div>
    <div class="scroll">${v === 'project' ? tableProject(m) : tablePerson(m)}</div></div>`;
}
function after() {}
H.pages.reports = { load, view, after };

/* ---------- CSV ---------- */
const cell = (x, text) => { let s = String(x ?? ''); if (text && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const num = n => String(Math.round((+n || 0) * 100) / 100);
const pct1 = n => isFinite(n) ? String(Math.round(n * 1000) / 10) : '';
function csvRows() { // the table currently shown, as arrays of [value, isText]
  const m = model(), t = (...a) => a.map(x => [x, true]), n = (...a) => a.map(x => [x, false]);
  if (S.view === 'project') {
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
const csvName = () => `hub-time-by-${S.view}-${S.from}-to-${S.to}.csv`;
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
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-act]'); if (!t || !/^rp-/.test(t.dataset.act) || !H.me) return;
  if (t.dataset.act === 'rp-view') { if (S.view !== t.dataset.v) { S.view = t.dataset.v; H.render(); } }
  else if (t.dataset.act === 'rp-csv') download();
});
document.addEventListener('change', async e => {
  const t = e.target; if (!H.me || !t.dataset || (t.dataset.rpFrom === undefined && t.dataset.rpTo === undefined)) return;
  await setRange(t.dataset.rpFrom !== undefined ? t.value : S.from, t.dataset.rpTo !== undefined ? t.value : S.to);
});
