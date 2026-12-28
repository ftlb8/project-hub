// Team time: who has logged each half-month, where the team's time went, and corrections by admins.
// The database checks every correction (save_time); this page only shows and collects.
const H = window.Hub, { sb, $, esc, dlabel, toast, fail } = H;

/* ---------- state ---------- */
const D = { cats: [], logs: [], entries: [] };
const S = { period: null, open: null, ed: null, saving: false };
const NARROW = '<span class="mut">–</span>';

/* ---------- helpers ---------- */
const fmt = n => String(Math.round((+n || 0) * 10) / 10);
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const pe = () => H.period;
const plabel = s => H.MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + '–' + (+pe().endP(s).slice(8)) + ', ' + s.slice(0, 4);
const utc = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const isoOf = ms => { const d = new Date(ms); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
const addDays = (iso, n) => isoOf(utc(iso) + n * 86400000);
function weekdays(start) { let n = 0; for (let t = utc(start), e = utc(pe().endP(start)); t <= e; t += 86400000) { const w = new Date(t).getUTCDay(); if (w && w < 6) n++; } return n; }
const expectedFor = (start, weekly) => weekdays(start) * (+weekly || 0) / 5;
const dueDays = () => typeof H.settings.time_due_days === 'number' ? H.settings.time_due_days : 7;
const dueBy = start => addDays(pe().endP(start), dueDays());
const isClosed = start => pe().endP(start) < H.today();
const isLate = start => H.today() > dueBy(start);
const curPeriod = () => pe().pOf(pe().pi(H.today()));
const keyOf = e => e.project_id ? 'p:' + e.project_id : 'c:' + e.category_id;
const projOf = id => (H.data.projects || []).find(p => p.id === id);
const catOf = id => D.cats.find(c => c.id === id);
const unitText = (u, v) => u === 'percent' ? fmt(v) + '%' : fmt(v) + ' h';
const unitName = u => u === 'percent' ? 'Percentages' : u === 'hours' ? 'Hours' : '';
const logOf = (pid, p) => D.logs.find(l => l.person_id === pid && l.period_start === p);
const entriesOf = (pid, p) => D.entries.filter(e => e.person_id === pid && e.period_start === p);
const canEdit = () => H.isAdmin();

function startPeriod() {
  const ts = typeof H.settings.time_tracking_start === 'string' ? H.settings.time_tracking_start : '';
  return pe().pOf(pe().pi(ts || H.today()));
}
function periodList() { // oldest first
  const a = pe().pi(startPeriod()), b = pe().pi(curPeriod()), o = [];
  for (let n = a; n <= b; n++) o.push(pe().pOf(n));
  return o;
}
function ensure() {
  const l = periodList(); if (!l.length) { S.period = null; return; }
  if (!S.period || !l.includes(S.period)) { const closed = l.filter(isClosed); S.period = closed.length ? closed[closed.length - 1] : curPeriod(); S.open = null; S.ed = null; }
}
function expectedPeople(p) {
  const end = pe().endP(p);
  return H.db.people.filter(x => (x.has_access ?? x.access_level !== 'none') && (!x.start_date || x.start_date <= end) && (!x.end_date || x.end_date >= p));
}
const expOf = (x, p) => { const l = logOf(x.id, p); return l && l.expected_hours != null ? +l.expected_hours : expectedFor(p, x.weekly_hours); };
const hoursOf = (pid, p) => sum(entriesOf(pid, p), e => +e.hours || 0);
function noteOf(e, unit) { // what the admin changed on a line
  if (!e.corrected_by) return '';
  const was = +e.original_value || 0;
  if (!(+e.value > 0)) return 'removed, was ' + unitText(unit, was);
  return was === 0 ? 'added by admin' : 'was ' + unitText(unit, was);
}

/* ---------- data ---------- */
async function load() {
  if (!H.me || !H.seesAll()) return;
  const res = await Promise.all([sb.from('time_categories').select('*').order('sort'),
    H.readAll(() => sb.from('time_logs').select('*'), ['person_id', 'period_start']), H.readAll(() => sb.from('time_entries').select('*'), ['id'])]);
  for (const r of res) if (r.error) { fail('Could not load the team’s time', r.error); return; }
  D.cats = res[0].data || []; D.logs = res[1].data || []; D.entries = res[2].data || [];
}

/* ---------- targets ---------- */
function groupOf(key) {
  if (key[0] === 'p') { const p = projOf(key.slice(2)); return p ? (p.type === 'internal' ? 'Internal and misc. projects' : 'Client projects') : 'General work'; }
  const c = catOf(key.slice(2)); return c && c.type === 'time_off' ? 'Time off' : 'General work';
}
function nameOf(key) { const x = key[0] === 'p' ? projOf(key.slice(2)) : catOf(key.slice(2)); return x ? x.name : 'Removed target'; }
const ORDER = ['Client projects', 'Internal and misc. projects', 'General work', 'Time off'];
function editTargets(used) { // keys the editor offers: active projects, active categories, and anything already in the log
  const projects = H.data.projects || [], clients = H.data.clients || [], out = [];
  for (const p of projects) if (p.stage === 'active' || used.has('p:' + p.id)) out.push({ key: 'p:' + p.id, name: p.name, sub: p.type === 'client' ? ((clients.find(c => c.id === p.client_id) || {}).name || '') : '' });
  for (const c of D.cats) if (c.active || used.has('c:' + c.id)) out.push({ key: 'c:' + c.id, name: c.name, sub: c.description || '' });
  const seen = new Set(out.map(x => x.key));
  for (const k of used) if (!seen.has(k)) out.push({ key: k, name: nameOf(k), sub: '' });
  return ORDER.map(g => [g, out.filter(x => groupOf(x.key) === g).sort((a, b) => a.name.localeCompare(b.name))]).filter(g => g[1].length);
}

/* ---------- editor state (admins) ---------- */
function ensureEditor() {
  if (!S.open || !canEdit()) { S.ed = null; return; }
  const k = S.open + '|' + S.period; if (S.ed && S.ed.k === k) return;
  const log = logOf(S.open, S.period), vals = {};
  if (log) for (const e of entriesOf(S.open, S.period)) if (+e.value > 0) vals[keyOf(e)] = String(+e.value);
  S.ed = { k, unit: log ? log.unit : 'percent', vals, hasLog: !!log };
}
function calc() {
  const x = H.db.people.find(q => q.id === S.open), exp = x ? expOf(x, S.period) : 0; let tv = 0, th = 0; const h = {};
  for (const [k, v] of Object.entries(S.ed.vals)) { const n = Math.max(0, parseFloat(v) || 0); if (!n) continue; const y = S.ed.unit === 'percent' ? n * exp / 100 : n; h[k] = y; tv += n; th += y; }
  return { exp, tv, th, h };
}
function totalHtml(c) {
  if (S.ed.unit === 'hours') return `Total ${fmt(c.th)} h of ${fmt(c.exp)} h expected`;
  if (Math.abs(c.tv - 100) < 0.01) return 'Total <span class="pill ok">100%</span>';
  return `<span class="neg">Total ${fmt(c.tv)}% · ${c.tv < 100 ? fmt(100 - c.tv) + '% left' : fmt(c.tv - 100) + '% over'}</span>`;
}
// a group's subtotals in the correction form: what was entered and the hours it makes
function grpSums(keys, c) {
  const v = keys.reduce((a, k) => a + Math.max(0, parseFloat(S.ed.vals[k]) || 0), 0), h = keys.reduce((a, k) => a + (c.h[k] || 0), 0);
  return [S.ed.unit === 'percent' ? fmt(v) + '%' : fmt(v) + ' h', fmt(h) + ' h'];
}
function refresh() {
  if (!S.ed || !document.getElementById || !document.getElementById('tt-total')) return; const c = calc();
  document.getElementById('tt-total').innerHTML = totalHtml(c);
  if (document.querySelectorAll) document.querySelectorAll('[data-tt-gk]').forEach(el => { const [v, h] = grpSums(el.dataset.ttGk.split('|'), c); el.children[1].textContent = v; el.children[2].textContent = h; });
  if (document.querySelectorAll) document.querySelectorAll('[data-tt-h]').forEach(el => { el.textContent = '= ' + fmt(c.h[el.dataset.ttH] || 0) + ' h'; });
}

/* ---------- views ---------- */
function rowsFor(p) {
  return expectedPeople(p).map(x => {
    const log = logOf(x.id, p), ents = entriesOf(x.id, p), late = !log && isLate(p);
    return { x, log, late, corrected: !!log && ents.some(e => e.corrected_by), rank: log ? 2 : late ? 0 : 1, exp: expOf(x, p), hours: hoursOf(x.id, p) };
  }).sort((a, b) => (a.rank - b.rank) || a.x.name.localeCompare(b.x.name));
}
function viewStats(rows, p) {
  const logged = rows.filter(r => r.log).length, notLogged = rows.length - logged, late = rows.filter(r => r.late).length;
  const sub = !notLogged ? 'everyone has logged' : late ? late + ' late' : 'due by ' + dlabel(dueBy(p));
  return `<div class="stats">
    <div class="stat"><span>Logged</span><b>${logged}</b><small>of ${rows.length} ${rows.length === 1 ? 'person' : 'people'}</small></div>
    <div class="stat ${late ? 'act' : ''}"><span>Not logged</span><b>${notLogged}</b><small>${sub}</small></div>
    <div class="stat"><span>Hours logged</span><b>${fmt(sum(rows, r => r.hours))} h</b><small>of ${fmt(sum(rows, r => r.exp))} h expected</small></div></div>`;
}
function statusPill(r) {
  if (r.corrected) return '<span class="pill">Corrected</span>';
  if (r.log) return '<span class="pill ok">Logged</span>';
  return r.late ? '<span class="pill risk">Late</span>' : '<span class="mut">Not logged</span>';
}
function detailReadOnly(r, p) {
  const ents = entriesOf(r.x.id, p).filter(e => +e.value > 0 || e.corrected_by);
  if (!r.log) return '<p class="note" style="margin:0">Nothing logged for this period.</p>';
  const unit = r.log.unit;
  const body = ORDER.map(g => [g, ents.filter(e => groupOf(keyOf(e)) === g).sort((a, b) => nameOf(keyOf(a)).localeCompare(nameOf(keyOf(b))))]).filter(g => g[1].length)
    .map(([g, list]) => (list.length < 2 ? `<tr class="grp"><td>${g}</td><td></td><td></td><td></td></tr>` : `<tr class="grp"><td>${g}</td><td class="n">${unitText(unit, sum(list, e => +e.value || 0))}</td><td class="n">${fmt(sum(list, e => +e.hours || 0))} h</td><td></td></tr>`) + list.map(e => `<tr><td>${esc(nameOf(keyOf(e)))}</td>
      <td class="n">${+e.value > 0 ? unitText(unit, e.value) : NARROW}</td><td class="n">${+e.value > 0 ? fmt(e.hours) + ' h' : NARROW}</td><td class="mut">${esc(noteOf(e, unit))}</td></tr>`).join('')).join('');
  return `<div class="scroll"><table class="tc3"><thead><tr><th>Project or category</th><th class="n">${unit === 'percent' ? 'Percent' : 'Hours'}</th><th class="n">In hours</th><th></th></tr></thead><tbody>${body || '<tr><td colspan="4" class="mut">No lines.</td></tr>'}</tbody></table></div>`;
}
function detailEditor(r, p) {
  const ed = S.ed, c = calc(), ents = entriesOf(r.x.id, p), byKey = Object.fromEntries(ents.map(e => [keyOf(e), e]));
  const used = new Set(ents.map(keyOf)); for (const [k, v] of Object.entries(ed.vals)) if (v !== '') used.add(k);
  const unitUi = ed.hasLog ? `<span class="note">Logged in ${ed.unit === 'percent' ? 'percentages' : 'hours'}. The unit cannot change.</span>`
    : `<div class="t-ctl"><div class="f"><span id="tt-unit-l">Log in</span><div class="seg" role="group" aria-labelledby="tt-unit-l"><button data-act="tt-unit" data-v="percent" aria-pressed="${ed.unit === 'percent'}">Percentages</button><button data-act="tt-unit" data-v="hours" aria-pressed="${ed.unit === 'hours'}">Hours</button></div></div></div>`;
  const rows = editTargets(used).map(([g, items]) => { const ks = items.map(x => x.key), [gv, gh] = grpSums(ks, c);
    return (ks.length < 2 ? `<tr class="grp"><td>${g}</td><td></td><td></td><td></td></tr>` : `<tr class="grp" data-tt-gk="${esc(ks.join('|'))}"><td>${g}</td><td class="n">${gv}</td><td class="n">${gh}</td><td></td></tr>`) + items.map(x => {
    const e = byKey[x.key];
    return `<tr><td class="name"><b>${esc(x.name)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</td>
      <td class="n"><input type="number" min="0" step="any" inputmode="decimal" data-tt-in="${x.key}" value="${esc(ed.vals[x.key] ?? '')}" aria-label="${esc(x.name)}, ${ed.unit === 'percent' ? 'percent' : 'hours'}" style="width:90px"></td>
      <td class="n mut" data-tt-h="${x.key}">= ${fmt(c.h[x.key] || 0)} h</td><td class="mut">${e ? esc(noteOf(e, ed.hasLog ? ed.unit : 'percent')) : ''}</td></tr>`;
  }).join(''); }).join('');
  return `<div class="stack" style="gap:12px">${unitUi}
    <div class="scroll"><table class="tc3"><thead><tr><th>Project or category</th><th class="n">${ed.unit === 'percent' ? 'Percent' : 'Hours'}</th><th class="n">In hours</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4" class="mut">There is nothing to log time against yet.</td></tr>'}<tr class="total"><td colspan="4" id="tt-total">${totalHtml(c)}</td></tr></tbody></table></div>
    <div class="row"><button class="primary" data-act="tt-save">Save correction</button><button data-act="tt-cancel">Cancel</button></div></div>`;
}
function viewWho(rows, p) {
  const body = rows.map(r => {
    const open = S.open === r.x.id, role = H.TM(r.x.team_id);
    const tr = `<tr><td class="name"><b>${esc(r.x.name)}</b>${role ? `<small>${esc(role.name)}</small>` : ''}</td><td>${statusPill(r)}</td><td>${r.log ? unitName(r.log.unit) : NARROW}</td>
      <td class="n">${r.log ? fmt(r.hours) + ' h of ' + fmt(r.exp) + ' h' : `<span class="mut">– of ${fmt(r.exp)} h</span>`}</td><td>${r.log ? dlabel((r.log.updated_at || '').slice(0, 10)) : NARROW}</td>
      <td class="n"><button class="sm" data-act="tt-open" data-v="${r.x.id}" aria-expanded="${open}">${open ? 'Close' : canEdit() ? 'View or correct' : 'View'}</button></td></tr>`;
    return tr + (open ? `<tr class="tt-detail"><td colspan="6"><div class="tt-in">${canEdit() ? detailEditor(r, p) : detailReadOnly(r, p)}</div></td></tr>` : '');
  }).join('');
  return `<div class="panel"><div class="hd"><h2>Who has logged</h2><span class="note keep">${plabel(p)}</span></div><div class="scroll"><table><thead><tr><th>Person</th><th>Status</th><th>Unit</th><th class="n">Hours</th><th>Last saved</th><th></th></tr></thead>
    <tbody>${body || '<tr><td colspan="6" class="mut">No one is expected to log in this period.</td></tr>'}</tbody></table></div></div>`;
}
function viewWent(p) {
  const by = {};
  for (const e of D.entries) if (e.period_start === p && (+e.hours || 0) > 0) { const k = keyOf(e), t = by[k] || (by[k] = { hours: 0, people: new Set() }); t.hours += +e.hours; t.people.add(e.person_id); }
  const keys = Object.keys(by), total = sum(keys, k => by[k].hours), people = new Set(keys.flatMap(k => [...by[k].people]));
  const share = h => total ? Math.round(h / total * 100) + '%' : '0%';
  const rows = ORDER.map(g => [g, keys.filter(k => groupOf(k) === g).sort((a, b) => by[b].hours - by[a].hours)]).filter(g => g[1].length)
    .map(([g, list]) => { const gh = sum(list, k => by[k].hours), gp = new Set(list.flatMap(k => [...by[k].people])).size;
      return (list.length < 2 ? `<tr class="grp"><td>${g}</td><td></td><td></td><td></td></tr>` : `<tr class="grp"><td>${g}</td><td class="n">${gp}</td><td class="n">${fmt(gh)} h</td><td class="n">${share(gh)}</td></tr>`) + list.map(k => `<tr><td>${esc(nameOf(k))}</td><td class="n">${by[k].people.size}</td><td class="n">${fmt(by[k].hours)} h</td><td class="n">${share(by[k].hours)}</td></tr>`).join(''); }).join('');
  const gen = sum(keys.filter(k => groupOf(k) === 'General work' || groupOf(k) === 'Time off'), k => by[k].hours);
  const inner = !keys.length ? '<div class="bd"><p class="sub">Nothing logged for this period yet.</p></div>'
    : `<div class="scroll"><table class="tc3"><thead><tr><th>Project or category</th><th class="n">People</th><th class="n">Hours</th><th class="n">Share of logged hours</th></tr></thead><tbody>${rows}
      <tr class="total"><td>Total</td><td class="n">${people.size}</td><td class="n">${fmt(total)} h</td><td class="n">100%</td></tr></tbody></table></div>
      <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">General work and time off: ${share(gen)} of logged hours</p></div>`;
  return `<div class="panel"><div class="hd"><h2>Where the time went</h2><span class="note keep">${plabel(p)}</span></div>${inner}</div>`;
}
// Time categories: saved rows that read as text. One row at a time opens for editing; a category is never deleted
// (past logs point to it), only deactivated.
let catEdit = null; // a category id, 'new', or null
const TYPES = { general: 'General work', time_off: 'Time off' };
function viewCats() {
  const pill = c => c.active ? '<span class="pill ok">Active</span>' : '<span class="pill">Inactive</span>';
  const form = c => `<tr><td><input id="cat-name" value="${esc(c ? c.name : '')}" placeholder="Category name" aria-label="Category name" style="width:100%;min-width:200px"></td>
    <td><select id="cat-type" aria-label="Type">${Object.entries(TYPES).map(([k, l]) => `<option value="${k}" ${(c ? c.type : 'general') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
    <td><input id="cat-desc" value="${esc(c ? c.description || '' : '')}" placeholder="What belongs here (optional)" aria-label="Description" style="width:100%;min-width:260px"></td>
    <td>${c ? pill(c) : ''}</td>
    <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm primary" data-act="tt-cat-save">Save</button><button class="sm" data-act="tt-cat-cancel">Cancel</button></div></td></tr>`;
  const row = c => catEdit === c.id ? form(c) : `<tr${c.active ? '' : ' class="mut"'}><td class="name"><b>${esc(c.name)}</b></td><td>${TYPES[c.type] || esc(c.type)}</td>
    <td>${c.description ? esc(c.description) : '<span class="mut">–</span>'}</td><td>${pill(c)}</td>
    <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm" data-act="tt-cat-edit" data-v="${c.id}">Edit</button><button class="sm" data-act="tt-cat-active" data-v="${c.id}">${c.active ? 'Deactivate' : 'Reactivate'}</button></div></td></tr>`;
  const list = D.cats.slice().sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || (a.sort - b.sort) || a.name.localeCompare(b.name)); // active first, inactive at the end
  return `<div class="panel" id="cats-panel"><div class="hd"><h2>Time categories</h2><button class="sm" data-act="tt-cat-add" aria-expanded="${catEdit === 'new'}">Add category</button></div>
    <div class="scroll"><table><thead><tr><th>Name</th><th>Type</th><th>Description</th><th>Status</th><th></th></tr></thead><tbody>${catEdit === 'new' ? form(null) : ''}${list.map(row).join('') || (catEdit === 'new' ? '' : '<tr><td colspan="5" class="mut">No categories yet.</td></tr>')}</tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">Active projects are loggable automatically. A category cannot be deleted, because past logs point to it: deactivate it and it leaves everyone's time form but stays in past logs.</p></div></div>`;
}
function view() {
  ensure(); ensureEditor();
  const head = '<div><h1>Team time</h1><p class="sub">Who has logged each half-month, and what the team’s time went to.</p></div>';
  if (!S.period) return head + '<div class="panel"><div class="bd"><p class="sub">There are no periods to show yet.</p></div></div>' + viewCats();
  const p = S.period, rows = rowsFor(p), opts = periodList().slice().reverse().map(x => `<option value="${x}" ${x === p ? 'selected' : ''}>${plabel(x)}</option>`).join('');
  return `${head}
    <div class="t-ctl"><label class="f">Period<select data-tt-per>${opts}</select></label><div class="t-exp"><b>${rows.filter(r => r.log).length} of ${rows.length}</b>logged</div></div>
    ${viewStats(rows, p)}${viewWho(rows, p)}${viewWent(p)}${viewCats()}`;
}
function after() {}
// Read by Home: how many people are late with a closed half-month, counted once each.
const lateCount = () => {
  if (!H.me || !H.seesAll()) return 0; const ids = new Set();
  for (const p of periodList().filter(isClosed)) if (isLate(p)) for (const x of expectedPeople(p)) if (!logOf(x.id, p)) ids.add(x.id);
  return ids.size;
};
H.pages.teamtime = { load, view, after, lateCount };

/* ---------- actions ---------- */
async function save() {
  if (S.saving || !S.ed) return; const c = calc(), ed = S.ed;
  const entries = Object.entries(ed.vals).map(([k, v]) => [k, parseFloat(v) || 0]).filter(([, n]) => n > 0).map(([k, n]) => k[0] === 'p' ? { project_id: k.slice(2), value: n } : { category_id: k.slice(2), value: n });
  if (!entries.length) { toast('Enter the time first'); return; }
  if (ed.unit === 'percent' && Math.abs(c.tv - 100) >= 0.01) { toast('Percentages must add up to 100. Now ' + fmt(c.tv) + '%'); return; }
  S.saving = true;
  const { error } = await sb.rpc('save_time', { p_period: S.period, p_unit: ed.unit, p_entries: entries, p_person: S.open });
  S.saving = false; if (error) return fail('Could not save the correction', error);
  toast('Correction saved'); S.ed = null; await H.reloadAll(); H.render();
}
async function saveCat() {
  const name = ($('#cat-name').value || '').trim(), row = { name, type: $('#cat-type').value, description: ($('#cat-desc').value || '').trim() };
  if (!name) { toast('A category needs a name'); $('#cat-name').focus(); return; }
  const { error } = catEdit === 'new'
    ? await sb.from('time_categories').insert({ ...row, active: true, sort: Math.max(0, ...D.cats.map(c => +c.sort || 0)) + 10 })
    : await sb.from('time_categories').update(row).eq('id', catEdit);
  if (error) return fail(/unique|duplicate/.test(error.message || '') ? 'Another category already has that name' : 'Could not save the category', error);
  toast(catEdit === 'new' ? 'Category added' : 'Category saved'); catEdit = null; await H.reloadAll(); H.render();
}
document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-act]'); if (!t || !/^tt-/.test(t.dataset.act) || !H.me) return; const a = t.dataset.act, v = t.dataset.v;
  if (a === 'tt-open') { S.open = S.open === v ? null : v; S.ed = null; H.render(); }
  else if (a === 'tt-cancel') { S.open = null; S.ed = null; H.render(); }
  else if (a === 'tt-unit') { if (S.ed && !S.ed.hasLog && v !== S.ed.unit) { S.ed.unit = v; S.ed.vals = {}; H.render(); } }
  else if (a === 'tt-save') await save();
  else if (a === 'tt-cat-add') { catEdit = catEdit === 'new' ? null : 'new'; H.render(); const f = $('#cat-name'); if (f && f.focus) f.focus(); }
  else if (a === 'tt-cat-edit') { catEdit = v; H.render(); const f = $('#cat-name'); if (f && f.focus) f.focus(); }
  else if (a === 'tt-cat-cancel') { catEdit = null; H.render(); }
  else if (a === 'tt-cat-save') await saveCat();
  else if (a === 'tt-cat-active') {
    const c = D.cats.find(x => x.id === v); if (!c) return; const was = c.active;
    const { error } = await sb.from('time_categories').update({ active: !was }).eq('id', v); if (error) return fail('Could not change the category', error);
    toast(was ? 'Category deactivated. It stays in past logs' : 'Category reactivated'); await H.reloadAll(); H.render();
  }
});
document.addEventListener('change', async e => {
  const t = e.target; if (!H.me) return;
  if (t.dataset.ttPer !== undefined) { if (t.value !== S.period) { S.period = t.value; S.open = null; S.ed = null; H.render(); } }
});
document.addEventListener('keydown', e => { if (!catEdit || !H.me || !e.target.closest || !e.target.closest('#cats-panel')) return; if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveCat(); } else if (e.key === 'Escape') { catEdit = null; H.render(); } });
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset && t.dataset.ttIn; if (k === undefined || !H.me || !S.ed) return;
  S.ed.vals[k] = t.value; refresh();
});
