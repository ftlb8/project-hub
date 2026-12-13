// Deliveries: what each project has to hand over, by when and who is responsible. The database only returns deliverables of projects the viewer can see.
// Instalments (money viewers only) can be raised when a deliverable is delivered: delivered and still planned means "Ready to invoice".
// This file holds the "Milestones and deliverables" panel of the project page and the Deliveries page.
const H = window.Hub, { sb, $, esc, dlabel, today, toast, fail } = H;

let dl = [], filter = 'open', ui = { pid: null };
const M = () => H.me.access_level !== 'coord'; // sees money: the only people who can read instalments
const dash = '<span class="mut">–</span>';
const pays = () => (M() && H.proj && H.proj.pays ? H.proj.pays() : []);
const proj = id => (H.data.projects || []).find(p => p.id === id);
const pname = id => (H.P(id) || {}).name || '–';
const okLink = u => /^https?:\/\//i.test(u || ''); // only web links are ever turned into a link
const link = (u, text) => okLink(u) ? `<a class="lnk" href="${esc(u)}" target="_blank" rel="noopener">${text}</a>` : '';
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const byDue = (a, b) => (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31') || a.name.localeCompare(b.name);

/* ---------- rules ---------- */
const isLate = d => !d.delivered_on && !!d.due_date && d.due_date < today();
function status(d) { // [pill class, label]: delivered, late, or still planned
  if (d.delivered_on) return ['ok', 'Delivered ' + dlabel(d.delivered_on)];
  if (isLate(d)) return ['risk', 'Late'];
  return ['', d.due_date ? 'Due ' + dlabel(d.due_date) : 'No date'];
}
const tied = d => pays().filter(x => x.deliverable_id === d.id);
// An instalment is ready to invoice when it is still planned and the deliverable it waits for has been delivered.
const isReady = x => x.status === 'planned' && !!x.deliverable_id && dl.some(d => d.id === x.deliverable_id && !!d.delivered_on);
const readyFor = d => !!d.delivered_on && tied(d).some(x => x.status === 'planned');
const readyCount = () => pays().filter(isReady).length;
const instCell = d => { const t = tied(d); return t.length ? esc(t.map(x => x.label).join(', ')) + (readyFor(d) ? ' <span class="pill watch">Ready to invoice</span>' : '') : dash; };

/* ---------- data ---------- */
async function load() {
  const { data, error } = await sb.from('deliverables').select('*').order('due_date'); if (error) { fail('Could not load deliveries', error); return; }
  dl = data || [];
}
async function reload() { await load(); H.render(); }

/* ---------- project page panel ---------- */
function panel(id, o) {
  const p = proj(id); if (!p || (p.stage !== 'active' && p.stage !== 'completed')) return ''; // deliverables are added once the contract is signed
  if (ui.pid !== id) ui = { pid: id, adding: false, edit: null, link: null, del: null, form: {} };
  o = o || {}; const m = M(), cols = m ? 7 : 6, list = dl.filter(d => d.project_id === id).sort(byDue), f = ui.form || {};
  const people = (H.db.people || []).filter(x => H.activeOn(x, today()) || x.id === f.resp);
  const contract = `<tr><td class="name"><b>${o.internal ? 'Project approved' : 'Contract signed'}</b></td><td>${dlabel(p.won_on)}</td><td>${dash}</td><td><span class="pill ok">Done</span></td>${m ? `<td>${dash}</td>` : ''}
    <td>${m && !o.internal ? (link(o.contract, 'Open contract') || '<span class="mut">No contract link</span>') : ''}</td><td></td></tr>`;
  const sub = (cells) => `<tr class="subrow"><td colspan="${cols}"><div class="row dl-inline">${cells}</div></td></tr>`;
  const row = d => { const st = status(d), done = !!d.delivered_on;
    return `<tr><td class="name"><b>${esc(d.name)}</b>${d.note ? `<small title="${esc(d.note)}">${esc(d.note)}</small>` : ''}</td><td>${dlabel(d.due_date)}</td><td>${d.responsible_id ? esc(pname(d.responsible_id)) : dash}</td>
      <td><span class="pill ${st[0]}">${esc(st[1])}</span></td>${m ? `<td>${instCell(d)}</td>` : ''}<td>${link(d.link, 'Open') || dash}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap">${done ? `<button class="sm" data-act="dl-undo" data-v="${d.id}">Undo</button>` : `<button class="sm" data-act="dl-done" data-v="${d.id}" data-o="panel">Mark delivered</button>`}<button class="sm more" data-act="dl-more" aria-haspopup="menu" aria-expanded="false" aria-label="More actions for ${esc(d.name)}">&#8943;</button><div class="amenu" role="menu" hidden><button role="menuitem" data-act="dl-edit" data-v="${d.id}">Edit</button><button role="menuitem" data-act="dl-del" data-v="${d.id}">Remove</button></div></div></td></tr>`
      + (ui.link === d.id ? sub(`<span>Delivered. Add a link to it?</span><input id="dl-link" placeholder="Paste the link (optional)" aria-label="Link to the delivered work"><button class="sm" data-act="dl-linksave" data-v="${d.id}">Save link</button><button class="sm" data-act="dl-linkskip">Skip</button>`) : '')
      + (ui.del === d.id ? sub(`<span>Remove “${esc(d.name)}”?${m && tied(d).length ? ' The instalment tied to it goes back to its date.' : ''}</span><button class="sm" data-act="dl-delyes" data-v="${d.id}">Remove</button><button class="sm" data-act="dl-delno">Keep</button>`) : ''); };
  const form = ui.adding || ui.edit ? `<div class="bd dl-form" style="border-bottom:1px solid var(--line)"><div class="stack" style="gap:12px"><div class="fields">
      <label class="f wide">Deliverable<input id="dl-name" data-dl="name" value="${esc(f.name)}" placeholder="What has to be handed over" autocomplete="off"></label>
      <label class="f">Due date${H.proj.dateField('dl-due', 'data-dl="due"', f.due)}</label>
      <label class="f">Responsible<select id="dl-resp" data-dl="resp"><option value="">Not assigned</option>${people.map(x => `<option value="${x.id}" ${f.resp === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="f wide">Note<input id="dl-note" data-dl="note" value="${esc(f.note)}" placeholder="Optional" autocomplete="off"></label></div>
    <div class="row"><button data-act="dl-save">${ui.edit ? 'Save changes' : 'Add'}</button><button class="ghost" data-act="dl-cancel">Cancel</button></div></div></div>` : '';
  return `<div class="panel" id="deliverables-panel"><div class="hd"><h2>Milestones and deliverables</h2><button data-act="dl-add" aria-expanded="${!!ui.adding}">Add deliverable</button></div>${form}
    <div class="scroll"><table><thead><tr><th>Milestone</th><th>Due</th><th>Responsible</th><th>Status</th>${m ? '<th>Instalment</th>' : ''}<th>Link</th><th></th></tr></thead>
    <tbody>${contract}${list.map(row).join('') || `<tr><td colspan="${cols}" class="mut">No deliverables yet. Add what this project has to hand over.</td></tr>`}</tbody></table></div></div>`;
}

/* ---------- Deliveries page ---------- */
const FILTERS = [['open', 'Open'], ['mine', 'Mine'], ['late', 'Late'], ['delivered', 'Delivered'], ['ready', 'Ready to invoice']];
const EMPTY = { open: 'Nothing is waiting to be delivered.', mine: 'Nothing is waiting on you.', late: 'Nothing is late.', delivered: 'Nothing has been delivered in the last 60 days.', ready: 'Nothing is ready to invoice.' };
function viewList() {
  const m = M(), T = today(), soon = addDays(T, 14), since = addDays(T, -60);
  if (filter === 'ready' && !m) filter = 'open';
  const rows = dl.map(d => ({ d, p: proj(d.project_id) })).filter(r => r.p);
  const pick = { open: r => !r.d.delivered_on, mine: r => !r.d.delivered_on && r.d.responsible_id === H.me.id, late: r => isLate(r.d), delivered: r => !!r.d.delivered_on && r.d.delivered_on >= since, ready: r => readyFor(r.d) }[filter];
  const shown = rows.filter(pick), cols = m ? 7 : 6;
  const gname = id => ((H.data.programmes || []).find(g => g.id === id) || {}).name;
  const row = ({ d, p }) => { const st = status(d);
    return `<tr><td class="name"><b>${esc(d.name)}</b>${d.note ? `<small title="${esc(d.note)}">${esc(d.note)}</small>` : ''}</td>
      <td class="name"><a class="lnk" href="#project-${p.id}">${esc(p.name)}</a>${gname(p.programme_id) ? `<small>${esc(gname(p.programme_id))}</small>` : ''}</td>
      <td>${dlabel(d.due_date)}</td><td>${d.responsible_id ? esc(pname(d.responsible_id)) : dash}</td><td><span class="pill ${st[0]}">${esc(st[1])}</span></td>${m ? `<td>${instCell(d)}</td>` : ''}
      <td>${d.delivered_on ? '' : `<button class="sm" data-act="dl-done" data-v="${d.id}">Mark delivered</button>`}</td></tr>`; };
  let body;
  if (!shown.length) body = `<tr><td colspan="${cols}" class="mut">${EMPTY[filter]}</td></tr>`;
  else if (filter === 'open' || filter === 'mine') {
    const bands = [['Late', r => r.d.due_date && r.d.due_date < T], ['Due in the next 14 days', r => r.d.due_date && r.d.due_date >= T && r.d.due_date <= soon], ['Later', r => r.d.due_date && r.d.due_date > soon], ['No date', r => !r.d.due_date]];
    body = bands.map(([label, f]) => { const g = shown.filter(f).sort((a, b) => byDue(a.d, b.d)); return g.length ? `<tr class="grp ${label === 'Late' ? 'bad' : ''}"><td colspan="${cols}">${label}</td></tr>` + g.map(row).join('') : ''; }).join('');
  } else {
    const key = r => filter === 'late' ? r.d.due_date : r.d.delivered_on, dir = filter === 'delivered' ? -1 : 1;
    body = shown.slice().sort((a, b) => dir * key(a).localeCompare(key(b)) || a.d.name.localeCompare(b.d.name)).map(row).join('');
  }
  const chips = FILTERS.filter(([k]) => k !== 'ready' || m).map(([k, l]) => `<button data-act="dl-filter" data-v="${k}" aria-pressed="${filter === k}">${l}</button>`).join('');
  return `<div><h1>Deliveries</h1><p class="sub">What each project has to hand over, and what is ready to invoice.</p></div>
  <div class="row"><div class="seg dl-seg" role="group" aria-label="Show">${chips}</div></div>
  <div class="panel"><div class="scroll"><table><thead><tr><th>Deliverable</th><th>Project</th><th>Due</th><th>Responsible</th><th>Status</th>${m ? '<th>Instalment</th>' : ''}<th></th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}

/* ---------- hooks ---------- */
H.deliv = { list: () => dl, status, isLate, isReady, readyCount, panel, forProject: id => dl.filter(d => d.project_id === id).sort(byDue), setFilter: k => { filter = k; }, filter: () => filter };
H.pages.deliveries = { load, view: viewList };

/* ---------- events ---------- */
const focus = id => { const el = $('#' + id); if (el) { if (el.classList) el.classList.add('bad'); el.focus(); } };
async function save() {
  const f = ui.form, name = (f.name || '').trim(), raw = (f.due || '').trim(), due = raw ? H.parseUS(raw) : null;
  if (!name) { toast('Give the deliverable a name'); focus('dl-name'); return; }
  if (raw && !due) { toast('Enter the due date as MM/DD/YYYY, or leave it empty'); focus('dl-due'); return; }
  const row = { name, due_date: due, responsible_id: f.resp || null, note: (f.note || '').trim() }; let error;
  if (ui.edit) ({ error } = await sb.from('deliverables').update(row).eq('id', ui.edit));
  else ({ error } = await sb.from('deliverables').insert({ ...row, project_id: ui.pid, sort: dl.filter(d => d.project_id === ui.pid).reduce((a, d) => Math.max(a, +d.sort || 0), 0) + 10, created_by: H.me.id }));
  if (error) return fail(ui.edit ? 'Could not save the deliverable' : 'Could not add the deliverable', error);
  toast(ui.edit ? 'Deliverable saved' : 'Deliverable added'); ui.adding = false; ui.edit = null; ui.form = {}; await reload();
}
const patch = async (id, row, what) => { const { error } = await sb.from('deliverables').update(row).eq('id', id); if (error) { fail(what, error); return false; } return true; };
// The small "more" menu on each row. It is fixed to the window so the table's sideways scroll cannot cut it off.
let menu = null;
const shut = back => { if (!menu) return; menu.m.hidden = true; menu.b.setAttribute('aria-expanded', 'false'); if (back) menu.b.focus(); menu = null; };
const open = b => {
  const m = b.nextElementSibling; if (!m) return; m.hidden = false; b.setAttribute('aria-expanded', 'true');
  const r = b.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  menu = { b, m }; const first = m.querySelector('button'); if (first) first.focus();
};
document.addEventListener('keydown', e => {
  if (!menu) return;
  if (e.key === 'Escape') { e.preventDefault(); shut(true); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = [...menu.m.querySelectorAll('button')], i = bs.indexOf(document.activeElement); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
  else if (e.key === 'Tab') shut(false);
});
if (typeof addEventListener === 'function') { addEventListener('scroll', () => shut(false), true); addEventListener('resize', () => shut(false)); }
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'), was = menu && menu.b; shut(false);
  if (!t || !(t.dataset.act || '').startsWith('dl-')) return;
  const a = t.dataset.act, v = t.dataset.v, d = dl.find(x => x.id === v);
  if (a === 'dl-more') { if (was !== t) open(t); return; }
  if (a === 'dl-filter') { filter = v; H.render(); }
  else if (a === 'dl-add') { ui.adding = !ui.adding; ui.edit = null; ui.form = { name: '', due: '', resp: '', note: '' }; H.render(); }
  else if (a === 'dl-edit' && d) { ui.adding = false; ui.edit = v; ui.form = { name: d.name, due: H.usd(d.due_date), resp: d.responsible_id || '', note: d.note || '' }; H.render(); if ($('#dl-name') && $('#dl-name').focus) $('#dl-name').focus(); }
  else if (a === 'dl-cancel') { ui.adding = false; ui.edit = null; ui.form = {}; H.render(); }
  else if (a === 'dl-save') await save();
  else if (a === 'dl-done' && d) { if (!await patch(v, { delivered_on: today() }, 'Could not mark it delivered')) return; toast('Marked as delivered'); if (t.dataset.o === 'panel') ui.link = v; await reload(); }
  else if (a === 'dl-undo' && d) { if (!await patch(v, { delivered_on: null }, 'Could not undo')) return; toast('Back to not delivered'); await reload(); }
  else if (a === 'dl-linksave' && d) {
    const u = ($('#dl-link').value || '').trim();
    if (u && !okLink(u)) { toast('The link must start with http:// or https://'); focus('dl-link'); return; }
    if (u && !await patch(v, { link: u }, 'Could not save the link')) return; ui.link = null; if (u) toast('Link saved'); await reload();
  }
  else if (a === 'dl-linkskip') { ui.link = null; H.render(); }
  else if (a === 'dl-del' && d) { ui.del = v; H.render(); }
  else if (a === 'dl-delno') { ui.del = null; H.render(); }
  else if (a === 'dl-delyes' && d) { const { error } = await sb.from('deliverables').delete().eq('id', v); if (error) return fail('Could not remove the deliverable', error); ui.del = null; toast('Deliverable removed'); await reload(); }
});
const keep = e => { const t = e.target; if (t && t.dataset && t.dataset.dl && ui.form) { ui.form[t.dataset.dl] = t.value; if (t.classList) t.classList.remove('bad'); } }; // so a redraw does not lose what was typed
document.addEventListener('input', keep); document.addEventListener('change', keep);
