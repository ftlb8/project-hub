// My time: log time per half-month, see what is due, and look back at where it went.
// The database converts and checks everything on save (save_time); this page only shows and collects.
const H = window.Hub, { sb, $, esc, dlabel, toast, fail } = H;

/* ---------- state ---------- */
const T = { cats: [], logs: [], entries: [] };
const S = { pastAll: false, period: null, unit: 'percent', vals: {}, dirty: false, confirm: null, scroll: false, saving: false };
const NARROW = '<span class="mut">–</span>';

/* ---------- helpers ---------- */
const fmt = n => String(Math.round((+n || 0) * 10) / 10);
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const pe = () => H.period;
const plabel = s => H.MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + '–' + (+pe().endP(s).slice(8)) + ', ' + s.slice(0, 4);
const utc = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const isoOf = ms => { const d = new Date(ms); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
const addDays = (iso, n) => isoOf(utc(iso) + n * 86400000);
const expectedFor = (start, weekly) => H.workdays(start) * (+weekly || 0) / 5;
const offNote = p => { const l = H.holidaysIn(p); return l.length ? `<br>${l.map(h => `${esc(h.name)} (${H.MON[+h.day.slice(5, 7) - 1]} ${+h.day.slice(8)})`).join(', ')} ${l.length === 1 ? 'is' : 'are'} already taken out` : ''; }; // so nobody logs a holiday as time off as well
const expected = start => expectedFor(start, H.me.weekly_hours);
const dueDays = () => typeof H.settings.time_due_days === 'number' ? H.settings.time_due_days : 7;
const dueBy = start => addDays(pe().endP(start), dueDays());
const isClosed = start => pe().endP(start) < H.today();
const isLate = start => H.today() > dueBy(start);
const logOf = p => T.logs.find(l => l.period_start === p);
const entriesOf = p => T.entries.filter(e => e.period_start === p);
const keyOf = e => e.project_id ? 'p:' + e.project_id : 'c:' + e.category_id;
const hoursOf = p => sum(entriesOf(p), e => +e.hours || 0);
const timeOnly = () => H.me && H.me.access_level === 'time'; // gets a short list of projects made for the time sheet, not the project tables
const projs = () => timeOnly() ? (T.tproj || []) : (H.data.projects || []);
const projOf = id => projs().find(p => p.id === id);
const catOf = id => T.cats.find(c => c.id === id);
const nameOf = key => { const x = key[0] === 'p' ? projOf(key.slice(2)) : catOf(key.slice(2)); return x ? x.name : 'Removed target'; };
const unitText = (u, v) => u === 'percent' ? fmt(v) + '%' : fmt(v) + ' h';

function startPeriod() {
  const ts = typeof H.settings.time_tracking_start === 'string' ? H.settings.time_tracking_start : '', sd = H.me.start_date || '';
  const first = [ts, sd].filter(Boolean).sort().pop() || H.today();
  return pe().pOf(pe().pi(first));
}
const curPeriod = () => pe().pOf(pe().pi(H.today()));
function periodList() { // oldest first, from the start through the current period
  const a = pe().pi(startPeriod()), b = pe().pi(curPeriod()), o = [];
  for (let n = a; n <= b; n++) o.push(pe().pOf(n));
  return o;
}
const unlogged = () => periodList().filter(p => isClosed(p) && !logOf(p));
const prevLog = p => T.logs.filter(l => l.period_start < p).sort((a, b) => b.period_start.localeCompare(a.period_start))[0];

function pick(p) {
  const log = logOf(p), prev = prevLog(p);
  S.period = p; S.dirty = false; S.confirm = null; S.unit = log ? log.unit : prev ? prev.unit : 'percent'; S.vals = {};
  if (log) for (const e of entriesOf(p)) S.vals[keyOf(e)] = String(+e.value);
}
function ensure() { const l = periodList(); if (!l.length) { S.period = null; return; } if (!S.period || !l.includes(S.period)) pick(unlogged()[0] || curPeriod()); }
const hasVals = () => Object.values(S.vals).some(v => v !== '' && (parseFloat(v) || 0) > 0);

/* ---------- data ---------- */
async function load() {
  if (!H.me) return;
  const res = await Promise.all([
    sb.from('time_categories').select('*').order('sort'),
    sb.from('time_logs').select('*').eq('person_id', H.me.id),
    sb.from('time_entries').select('*').eq('person_id', H.me.id),
    timeOnly() ? sb.rpc('time_projects') : { data: null }]);
  for (const r of res) if (r.error) { fail('Could not load your time', r.error); return; }
  T.cats = res[0].data || []; T.logs = res[1].data || []; T.entries = res[2].data || []; T.tproj = res[3].data || [];
}

/* ---------- calculation ---------- */
function calc() {
  const exp = expected(S.period); let tv = 0, th = 0; const h = {};
  for (const [k, v] of Object.entries(S.vals)) { const n = Math.max(0, parseFloat(v) || 0); if (!n) continue; const x = S.unit === 'percent' ? n * exp / 100 : n; h[k] = x; tv += n; th += x; }
  return { exp, tv, th, h };
}
function totalHtml(c) {
  if (S.unit === 'hours') return `Total ${fmt(c.th)} h of ${fmt(c.exp)} h expected`;
  if (Math.abs(c.tv - 100) < 0.01) return 'Total <span class="pill ok">100%</span>';
  return `<span class="neg">Total ${fmt(c.tv)}% · ${c.tv < 100 ? fmt(100 - c.tv) + '% left' : fmt(c.tv - 100) + '% over'}</span>`;
}
// a group's subtotals: what was entered (percent or hours) and the hours it makes
function grpSums(items, c) {
  const v = items.reduce((a, x) => a + Math.max(0, parseFloat(S.vals[x.key]) || 0), 0), h = items.reduce((a, x) => a + (c.h[x.key] || 0), 0);
  return [S.unit === 'percent' ? fmt(v) + '%' : fmt(v) + ' h', S.unit === 'percent' ? fmt(h) + ' h' : ''];
}
function grpCells(items, c, i) { if (items.length < 2) return '<td></td><td></td>'; const [v, h] = grpSums(items, c); return `<td class="n" data-t-gv="${i}">${v}</td><td class="n" data-t-gh="${i}">${h}</td>`; }
function refresh() {
  if (!S.period || !$('#t-total')) return; const c = calc();
  $('#t-total').innerHTML = totalHtml(c);
  if (document.querySelectorAll) groups().forEach(([, items], i) => { const [v, h] = grpSums(items, c), a = $(`[data-t-gv="${i}"]`), b = $(`[data-t-gh="${i}"]`); if (a) a.textContent = v; if (b) b.textContent = h; });
  if (document.querySelectorAll) document.querySelectorAll('[data-t-h]').forEach(el => { el.textContent = '= ' + fmt(c.h[el.dataset.tH] || 0) + ' h'; });
}

/* ---------- targets ---------- */
function groups() {
  const used = new Set(entriesOf(S.period).map(keyOf)); for (const [k, v] of Object.entries(S.vals)) if (v !== '') used.add(k);
  const byName = (a, b) => a.name.localeCompare(b.name), projects = projs(), clients = (H.data && H.data.clients) || [];
  const proj = ty => projects.filter(p => p.type === ty && (p.stage === 'active' || used.has('p:' + p.id))).sort(byName)
    .map(p => ({ key: 'p:' + p.id, name: p.name, sub: ty === 'client' ? (p.client || (clients.find(c => c.id === p.client_id) || {}).name || '') : '' }));
  const cat = ty => T.cats.filter(c => c.type === ty && (c.active || used.has('c:' + c.id))).sort((a, b) => (a.sort - b.sort) || byName(a, b))
    .map(c => ({ key: 'c:' + c.id, name: c.name, sub: c.description || '' }));
  return [['Client projects', proj('client')], ['Internal and misc. projects', proj('internal')], ['General work', cat('general')], ['Time off', cat('time_off')]].filter(g => g[1].length);
}

/* ---------- views ---------- */
function viewStrip() {
  const cur = curPeriod(), un = unlogged(), late = un.filter(isLate).length, last6 = T.logs.slice().sort((a, b) => b.period_start.localeCompare(a.period_start)).slice(0, 6);
  const stats = `<div class="stats">
    <div class="stat ${logOf(cur) ? 'good' : ''}"><span>Current period</span><b>${plabel(cur)}</b><small>${logOf(cur) ? 'logged' : 'not logged yet'}</small></div>
    <div class="stat ${late ? 'act' : un.length ? 'warn' : 'good'}"><span>${late ? 'Needs logging' : 'Periods to log'}</span><b>${un.length}</b><small>${late ? late + ' late' : un.length ? 'none late' : 'all caught up'}</small></div>
    <div class="stat"><span>Hours logged, last 6 periods</span><b>${fmt(sum(last6, l => hoursOf(l.period_start)))} h</b><small>${last6.length} logged ${last6.length === 1 ? 'period' : 'periods'}</small></div></div>`;
  if (!un.length) return stats;
  return stats + `<div class="panel ${late ? 'bad' : ''}"><div class="hd"><h2>Periods to log</h2><span class="cnt">${un.length}</span></div><div class="scroll"><table><tbody>${un.map(p => `<tr><td>${plabel(p)}</td>
    <td>${isLate(p) ? '<span class="pill risk">Late</span>' : `<span class="pill">Due by ${dlabel(dueBy(p))}</span>`}</td>
    <td class="n"><button class="sm" data-act="t-log" data-v="${p}">Log this period</button></td></tr>`).join('')}</tbody></table></div></div>`;
}

function viewLog() {
  const list = periodList();
  if (!list.length) return `<div class="panel"><div class="hd"><h2>Log time</h2></div><div class="bd"><p class="sub">Time tracking starts ${dlabel(typeof H.settings.time_tracking_start === 'string' ? H.settings.time_tracking_start : H.me.start_date)}. Nothing to log yet.</p></div></div>`;
  if (!unlogged().length && !S.open) { // up to date: no form. A past period is changed with Edit under Past periods, the open one can be logged early from here
    const cur = curPeriod(), end = pe().endP(cur);
    return `<div class="panel" id="t-log"><div class="hd"><h2>Log time</h2>${logOf(cur) ? '' : `<button class="sm" data-act="t-log" data-v="${cur}">Log ${plabel(cur)} early</button>`}</div>
      <div class="bd"><p style="margin:0"><b>You are up to date.</b> <span class="mut">${logOf(cur) ? `${plabel(cur)} is already logged.` : `${plabel(cur)} closes on ${dlabel(end)} and can be logged after that.`} To change a past period, use Edit under Past periods.</span></p></div></div>`;
  }
  const p = S.period, c = calc(), log = logOf(p), prev = prevLog(p), prevVals = prev ? Object.fromEntries(entriesOf(prev.period_start).map(e => [keyOf(e), +e.value])) : {};
  const opts = list.slice().reverse().map(x => `<option value="${x}" ${x === p ? 'selected' : ''}>${plabel(x)}${logOf(x) ? ' · logged' : ''}</option>`).join('');
  let ask = '';
  if (S.confirm && S.confirm.kind === 'unit') ask = `<div class="notice"><span>Clear the values and switch to ${S.confirm.to === 'hours' ? 'hours' : 'percentages'}?</span><button class="sm" data-act="t-unit-yes">Switch</button><button class="sm" data-act="t-unit-no">Keep</button></div>`;
  else if (S.confirm && S.confirm.kind === 'period') ask = `<div class="notice"><span>You have unsaved values for this period.</span><button class="sm" data-act="t-per-yes">Discard and switch</button><button class="sm" data-act="t-per-no">Stay</button></div>`;
  const rows = groups().map(([title, items], gi) => `<tr class="grp"><td>${title}</td>${grpCells(items, c, gi)}<td class="t-last"></td></tr>` + items.map(x => `<tr>
    <td class="name"><b>${esc(x.name)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</td>
    <td class="n"><input type="number" min="0" step="any" inputmode="decimal" data-t-in="${x.key}" value="${esc(S.vals[x.key] ?? '')}" aria-label="${esc(x.name)}, ${S.unit === 'percent' ? 'percent' : 'hours'}" style="width:90px"></td>
    <td class="n mut" data-t-h="${x.key}">= ${fmt(c.h[x.key] || 0)} h</td>
    <td class="n mut t-last">${prevVals[x.key] != null ? unitText(prev.unit, prevVals[x.key]) : NARROW}</td></tr>`).join('')).join('');
  return `<div class="panel" id="t-log"><div class="hd"><h2>Log time</h2><span class="note keep">${log ? 'Saved ' + dlabel(log.updated_at.slice(0, 10)) : 'Not logged yet'}</span></div>
    <div class="bd stack" style="gap:14px">
      <div class="t-ctl"><label class="f">Period<select id="t-period" data-t-per>${opts}</select></label>
        <div class="f"><span id="t-unit-l">Log in</span><div class="seg" role="group" aria-labelledby="t-unit-l"><button data-act="t-unit" data-v="percent" aria-pressed="${S.unit === 'percent'}">Percentages</button><button data-act="t-unit" data-v="hours" aria-pressed="${S.unit === 'hours'}">Hours</button></div></div>
        <div class="t-exp"><b>${fmt(c.exp)} h</b>expected this period · ${H.workdays(p)} working days at ${fmt(H.me.weekly_hours)} h a week${offNote(p)}</div></div>
      ${ask}
      <div class="scroll"><table class="${S.unit === 'percent' ? 'tc3' : 'tc2'}"><thead><tr><th>Project or category</th><th class="n">${S.unit === 'percent' ? 'Percent' : 'Hours'}</th><th class="n">${S.unit === 'percent' ? 'In hours' : ''}</th><th class="n t-last">Last period</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4" class="mut">There is nothing to log time against yet.</td></tr>'}<tr class="total"><td colspan="4" id="t-total">${totalHtml(c)}</td></tr></tbody></table></div>
      <div class="row"><button class="primary" data-act="t-save">Save time</button><button data-act="t-copy">Copy last period</button><button class="ghost" data-act="t-clear">Clear</button>${unlogged().length ? '' : '<button class="ghost" data-act="t-close">Close</button>'}</div>
    </div></div>`;
}

const COLORS = ['var(--accent)', 'var(--good)', 'var(--warn)', 'var(--bad)', 'var(--muted)', 'var(--accent-soft)', 'var(--good-soft)', 'var(--warn-soft)', 'var(--bad-soft)'];
function viewHistory() {
  const logs = T.logs.slice().sort((a, b) => b.period_start.localeCompare(a.period_start)), last6 = logs.slice(0, 6);
  const per = last6.map(l => { const m = {}; for (const e of entriesOf(l.period_start)) m[keyOf(e)] = (m[keyOf(e)] || 0) + (+e.hours || 0); return { p: l.period_start, m, total: sum(Object.values(m), x => x) }; });
  const all = {}; for (const x of per) for (const [k, v] of Object.entries(x.m)) all[k] = (all[k] || 0) + v;
  const order = Object.keys(all).sort((a, b) => all[b] - all[a]), color = k => COLORS[order.indexOf(k) % COLORS.length], grand = sum(order, k => all[k]);
  const dash = !per.length ? '<div class="bd"><p class="sub">Nothing logged yet. Once you save a period it shows up here.</p></div>' : `<div class="bd stack" style="gap:14px">
    ${per.map(x => `<div class="t-brow"><span class="note">${plabel(x.p)}</span><div class="t-bar">${order.filter(k => x.m[k] > 0).map(k => `<i class="t-seg" style="width:${x.m[k] / x.total * 100}%;background:${color(k)}" title="${esc(nameOf(k))}: ${fmt(x.m[k])} h"></i>`).join('')}</div><span class="note">${fmt(x.total)} h</span></div>`).join('')}
    <div class="legend">${order.map(k => `<span><i style="background:${color(k)}"></i>${esc(nameOf(k))}</span>`).join('')}</div></div>
    <div class="scroll"><table class="tcl"><thead><tr><th>Totals</th><th class="n">Hours</th><th class="n">Share</th></tr></thead><tbody>${order.map(k => `<tr><td>${esc(nameOf(k))}</td><td class="n">${fmt(all[k])} h</td><td class="n">${grand ? Math.round(all[k] / grand * 100) : 0}%</td></tr>`).join('')}</tbody></table></div>`;
  const past = !logs.length ? '<div class="bd"><p class="sub">No periods logged yet.</p></div>' : `<div class="scroll"><table><thead><tr><th>Period</th><th>Unit</th><th class="n">Hours</th><th>Last saved</th><th></th></tr></thead><tbody>
    ${(S.pastAll ? logs : logs.slice(0, 4)).map(l => `<tr><td>${plabel(l.period_start)}</td><td>${l.unit === 'percent' ? 'Percentages' : 'Hours'}</td><td class="n">${fmt(hoursOf(l.period_start))} h of ${fmt(l.expected_hours != null ? l.expected_hours : expected(l.period_start))} h</td><td>${dlabel((l.updated_at || '').slice(0, 10))}</td>
      <td class="n"><button class="sm" data-act="t-edit" data-v="${l.period_start}">Edit</button></td></tr>`).join('')}</tbody></table></div>${logs.length > 4 ? `<div class="bd" style="border-top:1px solid var(--line);padding-block:10px"><button class="sm" data-act="t-pastall" aria-expanded="${S.pastAll}">${S.pastAll ? 'Show the last 4 only' : 'Show all ' + logs.length + ' periods'}</button></div>` : ''}`;
  return `<div class="panel"><div class="hd"><h2>Where my time went</h2><span class="note">Last ${last6.length || 6} logged periods</span></div>${dash}</div>
    <div class="panel"><div class="hd"><h2>Past periods</h2><span class="cnt">${logs.length}</span></div>${past}</div>`;
}

function view() {
  ensure();
  return `<div><h1>My time</h1><p class="sub">Log how your time was split over the half-month. Percentages must add up to 100.</p></div>${viewStrip()}${viewLog()}${viewHistory()}${viewDone()}`;
}
function viewDone() { // the window shown right after a save: says it worked and offers where to go next
  const d = S.done; if (!d) return '';
  return `<div class="modal" id="t-done" role="dialog" aria-modal="true" aria-labelledby="t-done-h"><div class="panel"><div class="hd"><h2 id="t-done-h">Time saved</h2></div><div class="bd stack" style="gap:14px">
    <p style="margin:0">Your time for <b>${esc(plabel(d.saved))}</b> is logged.${d.next ? ` ${esc(plabel(d.next))} is still to log.` : ' You are up to date.'}</p>
    <div class="row">${timeOnly() ? (d.next ? `<button class="primary" data-act="t-done-next">Log ${esc(plabel(d.next))}</button><button data-act="t-done-close">Done</button>` : `<button class="primary" data-act="t-done-close">Done</button>`)
      : (d.next ? `<button class="primary" data-act="t-done-next">Log ${esc(plabel(d.next))}</button><button data-act="t-done-home">Back to Home</button>` : `<button class="primary" data-act="t-done-home">Back to Home</button>`) + '<button class="ghost" data-act="t-done-close">Stay here</button>'}</div></div></div></div>`;
}
function after() {
  if (S.done) { const b = document.querySelector('#t-done button'); if (b && b.focus) b.focus(); return; }
  if (!S.scroll) return; S.scroll = false;
  const el = document.getElementById('t-log'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
}
H.pages.time = { load, view, after, expectedFor };

/* ---------- actions ---------- */
function select(p) {
  S.scroll = true; S.open = true;
  if (p !== S.period && S.dirty && hasVals()) S.confirm = { kind: 'period', to: p }; else if (p !== S.period) pick(p);
  H.render();
}
async function save() {
  if (S.saving) return; const c = calc();
  const entries = Object.entries(S.vals).map(([k, v]) => [k, parseFloat(v) || 0]).filter(([, n]) => n > 0).map(([k, n]) => k[0] === 'p' ? { project_id: k.slice(2), value: n } : { category_id: k.slice(2), value: n });
  if (!entries.length || c.tv <= 0) { toast('Enter your time first'); return; }
  if (S.unit === 'percent' && Math.abs(c.tv - 100) >= 0.01) { toast('Percentages must add up to 100. Now ' + fmt(c.tv) + '%'); return; }
  S.saving = true;
  const { error } = await sb.rpc('save_time', { p_period: S.period, p_unit: S.unit, p_entries: entries });
  S.saving = false; if (error) return fail('Could not save your time', error);
  const saved = S.period; await H.reloadAll();
  pick(saved); S.open = false; S.done = { saved, next: unlogged().find(p => p !== saved) || null }; S.scroll = false; H.render();
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t || !/^t-/.test(t.dataset.act) || !H.me) return; const a = t.dataset.act, v = t.dataset.v;
  if (a === 't-pastall') { S.pastAll = !S.pastAll; H.render(); return; }
  if (a === 't-log' || a === 't-edit') select(v);
  else if (a === 't-unit') { if (v === S.unit) return; if (hasVals()) { S.confirm = { kind: 'unit', to: v }; } else { S.unit = v; S.vals = {}; S.dirty = false; } H.render(); }
  else if (a === 't-unit-yes') { S.unit = S.confirm.to; S.vals = {}; S.dirty = false; S.confirm = null; H.render(); }
  else if (a === 't-unit-no' || a === 't-per-no') { S.confirm = null; H.render(); }
  else if (a === 't-per-yes') { pick(S.confirm.to); H.render(); }
  else if (a === 't-clear') { S.vals = {}; S.dirty = false; S.confirm = null; H.render(); }
  else if (a === 't-copy') {
    const prev = prevLog(S.period); if (!prev) return toast('There is no earlier period to copy');
    if (prev.unit !== S.unit) return toast('Your last period (' + plabel(prev.period_start) + ') was logged in ' + (prev.unit === 'percent' ? 'percentages' : 'hours') + '. Switch units to copy it');
    S.vals = {}; for (const x of entriesOf(prev.period_start)) S.vals[keyOf(x)] = String(+x.value); S.dirty = true; S.confirm = null; H.render();
  }
  else if (a === 't-save') await save();
  else if (a === 't-close') { S.open = false; pick(S.period); S.confirm = null; H.render(); }
  else if (a === 't-done-next') { const to = S.done.next; S.done = null; S.scroll = true; pick(to); H.render(); }
  else if (a === 't-done-home') { S.done = null; H.go('home'); }
  else if (a === 't-done-close') { S.done = null; H.render(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.done && H.me) { S.done = null; H.render(); } });
document.addEventListener('change', e => {
  const t = e.target; if (t.dataset.tPer === undefined || !H.me) return;
  const to = t.value; if (to === S.period) return;
  S.open = true;
  if (S.dirty && hasVals()) { t.value = S.period; S.confirm = { kind: 'period', to }; H.render(); } else { pick(to); H.render(); }
});
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset.tIn; if (k === undefined || !H.me) return;
  S.vals[k] = t.value; S.dirty = true; refresh();
});
// Read by Home: where the signed-in person stands with their own time log. No hours, only periods.
H.pages.time.status = () => {
  const l = periodList(); if (!l.length) return null;
  const cur = curPeriod(), closed = l.filter(isClosed), last = closed[closed.length - 1] || null, c0 = pe().pi(cur), recent = new Set();
  for (const e of T.entries) if (e.project_id && pe().pi(e.period_start) > c0 - 6) recent.add(e.project_id); // the last 6 half-months, this one included
  const info = p => p && { period: p, label: plabel(p), logged: !!logOf(p), late: !logOf(p) && isClosed(p) && isLate(p), due: dueBy(p) };
  const un = unlogged();
  return { current: info(cur), last: info(last), toLog: un.map(info), late: un.filter(isLate).map(info), recentProjects: recent };
};
