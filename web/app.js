// Meticulus: app shell, sign-in and the Team page.
// Access is enforced by the database. What this file hides is only for convenience.
const sb = window.supabase.createClient(window.CONFIG.url, window.CONFIG.key);

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = n => (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
const pct = n => isFinite(n) ? Math.round(n * 100) + '%' : '–';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dlabel = iso => { if (!iso) return '–'; const [y, m, d] = iso.split('-'); return MON[+m - 1] + ' ' + (+d) + ', ' + y; };
const usd = iso => iso && iso.length === 10 ? iso.slice(5, 7) + '/' + iso.slice(8, 10) + '/' + iso.slice(0, 4) : '';
function parseUS(v) {
  const m = /^\s*(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\s*$/.exec(v || ''); if (!m) return null;
  const mo = +m[1], da = +m[2], y = +m[3];
  if (mo < 1 || mo > 12 || da < 1 || y < 2000 || y > 2100 || da > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0');
}
const today = () => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); };
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3200); }
const fail = (what, error) => { console.error(what, error); toast(what + ': ' + (error.message || 'something went wrong')); };

const LEVELS = { admin: 'Admin', padmin: 'Project admin', owner: 'Project owner', coord: 'Coordinator', none: 'No access' };
const KINDS = ['Employee', 'Contractor'];
const WK = 52 / 24; // weeks in a half-month

/* ---------- state ---------- */
let session = null, me = null;
let db = { roles: [], rates: {}, people: [], comp: [] };
let ui = { person: null, mode: 'view', cost: false }; // Team page: which person is open, as saved text or as a form, and whether the cost-line row is open

const R = id => db.roles.find(r => r.id === id);
// Roles and client rates: saved rows that read as text. One row at a time opens for editing; roles are never deleted, only deactivated.
let roleEdit = null; // a role id, 'new', or null
function rolesPanel() {
  const form = r => `<tr><td><input id="role-name" value="${esc(r ? r.name : '')}" placeholder="Role name" aria-label="Role name" style="width:100%;min-width:200px"></td>
      <td class="n"><input id="role-rate" type="number" min="0" step="5" value="${r ? db.rates[r.id] ?? '' : ''}" placeholder="0" aria-label="Client rate, dollars per hour" style="width:110px"></td>
      <td class="n">${r ? db.people.filter(p => p.role_id === r.id).length : '–'}</td><td>${r ? (r.active ? '<span class="pill ok">Active</span>' : '<span class="pill">Inactive</span>') : ''}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm primary" data-act="role-save">Save</button><button class="sm" data-act="role-cancel">Cancel</button></div></td></tr>`;
  const row = r => roleEdit === r.id ? form(r) : `<tr${r.active ? '' : ' class="mut"'}><td class="name"><b>${esc(r.name)}</b></td>
      <td class="n">${db.rates[r.id] != null ? money(db.rates[r.id]) : '–'}</td><td class="n">${db.people.filter(p => p.role_id === r.id).length}</td>
      <td>${r.active ? '<span class="pill ok">Active</span>' : '<span class="pill">Inactive</span>'}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm" data-act="role-edit" data-v="${r.id}">Edit</button><button class="sm" data-act="role-active" data-v="${r.id}">${r.active ? 'Deactivate' : 'Reactivate'}</button></div></td></tr>`;
  const list = db.roles.slice().sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.name.localeCompare(b.name)); // active first, inactive at the end
  return `<div class="panel" id="roles-panel"><div class="hd"><h2>Roles and client rates</h2><button data-act="role-add" aria-expanded="${roleEdit === 'new'}">Add role</button></div><div class="scroll"><table>
    <thead><tr><th>Role</th><th class="n">Client rate $/h</th><th class="n">People</th><th>Status</th><th></th></tr></thead><tbody>
    ${roleEdit === 'new' ? form(null) : ''}${list.map(row).join('') || (roleEdit === 'new' ? '' : '<tr><td colspan="5" class="mut">No roles yet. Add the first one.</td></tr>')}</tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">The client rate is what a quote charges per hour for that role. Quotes that are already signed keep their price. A role cannot be deleted, because people and past quotes point to it: deactivate it and it stops being offered for new people and quotes.</p></div></div>`;
}
const P = id => db.people.find(p => p.id === id);
const isAdmin = () => me && me.access_level === 'admin';
const seesAll = () => me && (me.access_level === 'admin' || me.access_level === 'padmin');
const compOf = id => db.comp.filter(c => c.person_id === id).sort((a, b) => a.effective_from.localeCompare(b.effective_from));
const compAt = (id, d) => { const list = compOf(id); let c = list[0]; for (const x of list) if (x.effective_from <= d) c = x; return c; };
const tot = c => c ? (+c.salary) + (+c.benefits) + (+c.other) : 0;
const costRate = (pe, d) => pe.weekly_hours > 0 ? tot(compAt(pe.id, d)) / (pe.weekly_hours * 52) : 0;
const avail = pe => pe.weekly_hours * pe.project_share * WK;
const activeOn = (pe, d) => (!pe.end_date || pe.end_date >= d) && (!pe.start_date || pe.start_date <= d);

/* ---------- data ---------- */
async function loadTeam() {
  const q = [sb.from('roles').select('*').order('name'), sb.from('people').select('*').order('name')];
  if (seesAll()) q.push(sb.from('role_rates').select('*'));
  if (isAdmin()) q.push(sb.from('comp_history').select('*'));
  const res = await Promise.all(q);
  for (const r of res) if (r.error) { fail('Could not load the team', r.error); return; }
  db.roles = res[0].data; db.people = res[1].data;
  db.rates = {}; if (seesAll()) for (const r of res[2].data) db.rates[r.role_id] = +r.client_rate;
  db.comp = isAdmin() ? res[seesAll() ? 3 : 2].data : [];
}

/* ---------- sign-in ---------- */
function viewSignIn(msg) {
  $('#nav').innerHTML = ''; $('#subnav').innerHTML = ''; $('#who').innerHTML = '';
  $('#app').innerHTML = `<div class="signin panel"><div class="bd stack" style="gap:14px">
    <div class="brand big" aria-label="Meticulus">Me<b>tic</b>ulus</div>
    <p class="sub">Time, quotes, project budgets and capacity for Metaculus.</p>
    ${msg ? `<p class="err">${esc(msg)}</p>` : ''}
    <div><button class="primary" data-act="signin">Sign in with Google</button></div>
    <p class="note">Use your Metaculus Google account. Access is given by an admin.</p></div></div>`;
}
function viewNoAccess() {
  $('#nav').innerHTML = ''; $('#subnav').innerHTML = '';
  $('#app').innerHTML = `<div class="signin panel"><div class="bd stack" style="gap:14px">
    <h1>No access yet</h1>
    <p class="sub">You are signed in as ${esc(session.user.email)}, but this address has not been given access to Meticulus. Ask an admin to add you on the Team page.</p>
    <div><button data-act="signout">Sign out</button></div></div></div>`;
}
async function start() {
  const { data } = await sb.auth.getSession(); session = data.session;
  if (!session) { viewSignIn(new URLSearchParams(location.hash.slice(1)).get('error_description')); return; }
  // The database only returns people rows to someone who is on the list with an access level.
  const { data: rows, error } = await sb.from('people').select('*').ilike('email', session.user.email);
  if (error) { viewSignIn('Could not check your access: ' + error.message); return; }
  me = rows && rows[0] && rows[0].access_level !== 'none' ? rows[0] : null;
  $('#who').innerHTML = `<span>${esc(me ? me.name : session.user.email)}${me ? ' · ' + LEVELS[me.access_level] : ''}</span><button class="sm" data-act="signout">Sign out</button>`;
  if (!me) { viewNoAccess(); return; }
  if (location.hash.includes('access_token') || !location.hash) history.replaceState(null, '', location.pathname + '#home');
  await loadTeam();
  await Hub.reloadAll();
  render();
}

/* ---------- shell ---------- */
const GROUPS = [['Home', [['home', 'Home']]], ['Time', [['time', 'My time'], ['teamtime', 'Team time'], ['reports', 'Reports']]], ['Projects', [['projects', 'Projects'], ['quotes', 'Quotes'], ['clients', 'Clients'], ['deliveries', 'Deliveries']]], ['Planning', [['schedule', 'Schedule'], ['capacity', 'Capacity']]], ['Admin', [['team', 'Team'], ['settings', 'Settings']]]];
const TABS = GROUPS.flatMap(g => g[1]);
function render() {
  if (!me) return;
  let h = (location.hash || '#home').slice(1);
  if (!TABS.some(t => t[0] === h) && !/^(project|client|programme)-/.test(h)) h = 'home'; // unknown or empty hash opens Home
  if (Hub.guard && Hub.guard(h)) return;
  const kind = /^(project|client|programme)-/.test(h) ? h.split('-')[0] : h, cur = { project: 'projects', client: 'clients', programme: 'projects' }[kind] || h, page = Hub.pages[kind], tabs = TABS.filter(t => t[0] === 'team' || t[0] === 'settings' ? isAdmin() : t[0] === 'teamtime' || t[0] === 'reports' ? seesAll() : true);
  const ok = new Set(tabs.map(t => t[0]));
  const groups = GROUPS.map(([g, items]) => [g, items.filter(t => ok.has(t[0]))]).filter(g => g[1].length), curG = groups.find(g => g[1].some(t => t[0] === cur)) || groups[0];
  // Two levels: the groups on the dark bar, the pages of the current group on the row below (left empty, and so hidden, for a group with one page).
  $('#nav').innerHTML = groups.map(([g, its]) => `<a href="#${its[0][0]}" ${g === curG[0] ? 'aria-current="true"' : ''}>${g}</a>`).join('');
  $('#subnav').innerHTML = curG[1].length < 2 ? '' : curG[1].map(([k, l]) => `<a href="#${k}" ${cur === k ? 'aria-current="page"' : ''}>${l}</a>`).join('');
  $('#app').innerHTML = h === 'team' ? (isAdmin() ? viewTeam() : notYours('The Team page holds salaries and rates, so only admins can open it.'))
    : h === 'settings' ? (isAdmin() ? (page ? page.view(h) : soon('Settings')) : notYours('Only admins can open Settings.'))
    : h === 'teamtime' ? (seesAll() ? (page ? page.view(h) : soon('Team time')) : notYours('Team time is open to admins and project admins.'))
    : h === 'reports' ? (seesAll() ? (page ? page.view(h) : soon('Reports')) : notYours('Reports are open to admins and project admins.'))
    : page ? page.view(h) : soon((TABS.find(t => t[0] === h) || TABS[0])[1]);
  if (page && page.after) page.after();
}
const soon = name => `<div><h1>${name}</h1><p class="sub">This page is being built. Projects, Quotes, Team and Settings are ready.</p></div>`;
const notYours = m => `<div class="panel"><div class="hd"><h2>Not available at your access level</h2></div><div class="bd"><p class="sub">${m}</p></div></div>`;

/* ---------- Team ---------- */
// One person on the Team page. It opens as saved text; Edit turns it into a form, and every change is confirmed
// in a window that lists what will change and what that affects, because these values feed capacity and costs.
const yn = v => v == null || v === '' ? '–' : v;
const PF = [ // field, label, how to show a stored value
  ['name', 'Name', v => yn(v)], ['email', 'Email', v => yn(v)], ['role_id', 'Role', v => v && R(v) ? R(v).name : 'No role yet'], ['kind', 'Kind', v => yn(v)],
  ['weekly_hours', 'Hours per week', v => String(+v)], ['project_share', 'Time for projects', v => pct(+v)],
  ['start_date', 'Start date', v => v ? dlabel(v) : 'Not set'], ['end_date', 'End date', v => v ? dlabel(v) : 'None (active)'], ['access_level', 'Access level', v => LEVELS[v] || yn(v)]];
function personPanel(pe, T) {
  const isNew = pe.id === 'new', editing = isNew || ui.mode === 'edit', comps = isNew ? [] : compOf(pe.id);
  const close = `<button class="ghost" data-act="person" data-v="">Close</button>`;
  if (editing) return `<div class="panel" id="person-edit"><div class="hd"><h2>${isNew ? 'New person' : 'Edit ' + esc(pe.name)}</h2>${close}</div>
    <div class="bd stack" style="gap:14px"><div class="fields pf">
      <label class="f">Name<input id="p-name" value="${esc(pe.name)}"></label>
      <label class="f">Email<input id="p-email" type="email" value="${esc(pe.email || '')}" placeholder="name@metaculus.com"></label>
      <label class="f">Role<select id="p-role"><option value="">No role yet</option>${db.roles.filter(r => r.active || r.id === pe.role_id).map(r => `<option value="${r.id}" ${pe.role_id === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <label class="f">Kind<select id="p-kind">${KINDS.map(k => `<option ${pe.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="f">Hours per week<input id="p-hrs" type="number" min="0" max="80" step="1" value="${+pe.weekly_hours}"></label>
      <label class="f">Time for projects %<input id="p-share" type="number" min="0" max="100" step="5" value="${Math.round(pe.project_share * 100)}"></label>
      <label class="f">Start date<input id="p-start" placeholder="MM/DD/YYYY" maxlength="10" value="${usd(pe.start_date)}"></label>
      <label class="f">End date<input id="p-end" placeholder="MM/DD/YYYY" maxlength="10" value="${usd(pe.end_date)}"></label>
      <label class="f">Access level<select id="p-access">${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}" ${pe.access_level === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <p class="note" style="margin:0">Email is the Google account they sign in with. Leave the end date empty while the person is active. The start date can stay empty; if you set one, they are not asked for time before it.${isNew ? ' Add the person first, then enter what they cost.' : ''}</p>
      <div class="row"><button class="primary" data-act="saveperson">${isNew ? 'Add person' : 'Save changes'}</button><button data-act="${isNew ? 'person' : 'person-cancel'}" data-v="">Cancel</button></div>
    </div></div>`;
  const costForm = ui.cost ? `<tr><td><input id="cc-from" placeholder="MM/DD/YYYY" maxlength="10" value="${usd(comps.length ? T : pe.start_date || T)}" aria-label="In effect from" style="width:120px"></td>
        <td class="n"><input id="cc-sal" type="number" min="0" step="1000" placeholder="0" aria-label="Salary per year" style="width:110px"></td>
        <td class="n"><input id="cc-ben" type="number" min="0" step="500" placeholder="0" aria-label="Benefits per year" style="width:100px"></td>
        <td class="n"><input id="cc-oth" type="number" min="0" step="500" placeholder="0" aria-label="Other costs per year" style="width:100px"></td>
        <td colspan="3"><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm primary" data-act="addcomp" data-v="${pe.id}">Save line</button><button class="sm" data-act="cost-cancel">Cancel</button></div></td></tr>` : '';
  return `<div class="panel" id="person-edit"><div class="hd"><h2>${esc(pe.name)}</h2><div class="row" style="gap:6px"><button data-act="person-edit">Edit</button>${activeOn(pe, T) ? `<button data-act="deact" data-v="${pe.id}">Deactivate from today</button>` : ''}${close}</div></div>
    <div class="bd stack" style="gap:18px"><dl class="facts">${PF.map(([k, l, f]) => `<div><dt>${l}</dt><dd>${esc(f(pe[k]))}</dd></div>`).join('')}</dl>
      <div><div class="row spread" style="margin-bottom:6px"><h2 style="margin:0">Cost history</h2>${ui.cost ? '' : '<button class="sm" data-act="cost-add">Add cost line</button>'}</div>
      <p class="note">Salary, benefits and other costs per year. Add a new line when any of them changes; earlier lines stay, so past work keeps the rate it had.</p>
      <div class="scroll"><table><thead><tr><th>In effect from</th><th class="n">Salary</th><th class="n">Benefits</th><th class="n">Other</th><th class="n">Total per year</th><th class="n">Cost per hour</th><th></th></tr></thead><tbody>
      ${comps.map(c => `<tr><td>${dlabel(c.effective_from)}</td><td class="n">${money(c.salary)}</td><td class="n">${money(c.benefits)}</td><td class="n">${money(c.other)}</td><td class="n">${money(tot(c))}</td><td class="n">${money(pe.weekly_hours > 0 ? tot(c) / (pe.weekly_hours * 52) : 0)}/h</td>
        <td class="n">${comps.length > 1 ? `<button class="sm" data-act="delcomp" data-v="${c.id}">Remove</button>` : '<span class="note">Only entry</span>'}</td></tr>`).join('') || (ui.cost ? '' : '<tr><td colspan="7" class="mut">No cost entered yet.</td></tr>')}
      ${costForm}</tbody></table></div></div>
    </div></div>`;
}
// A confirmation window laid over the page without redrawing it, so what was typed in the form stays.
let asking = null;
function ask(title, lines, effect, yes, run) {
  closeAsk(); asking = run;
  $('#app').insertAdjacentHTML('beforeend', `<div class="modal" id="ask" role="dialog" aria-modal="true" aria-labelledby="ask-h"><div class="panel"><div class="hd"><h2 id="ask-h">${title}</h2></div>
    <div class="bd stack" style="gap:14px"><ul class="chg">${lines.map(l => `<li>${l}</li>`).join('')}</ul>${effect ? `<p class="note" style="margin:0">${effect}</p>` : ''}
    <div class="row"><button class="primary" data-act="ask-yes">${yes}</button><button data-act="ask-no">Go back</button></div></div></div></div>`);
  const b = $('#ask [data-act="ask-no"]'); if (b && b.focus) b.focus(); // the safe choice has the focus
}
function closeAsk() { const el = $('#ask'); if (el) el.remove(); asking = null; }

function viewTeam() {
  const T = today(), pe = ui.person && (ui.person === 'new' ? { id: 'new', name: '', email: '', role_id: '', kind: 'Employee', weekly_hours: 40, project_share: 0.8, start_date: T, end_date: null, access_level: 'none' } : P(ui.person));
  const left = x => !!x.end_date && x.end_date < T, current = db.people.filter(x => !left(x)), gone = db.people.filter(left).sort((a, b) => b.end_date.localeCompare(a.end_date)); // people who left get their own section, latest first
  const row = x => {
    const c = compAt(x.id, T), on = activeOn(x, T), r = R(x.role_id);
    return `<tr class="click" data-act="person" data-v="${x.id}" tabindex="0"><td class="name"><b>${esc(x.name)}</b><small>${esc(x.kind || '')}</small></td>
      <td class="wrapc">${r ? esc(r.name) : '<span class="mut">No role</span>'}</td>
      <td class="n stk">${+x.weekly_hours} h<small>${pct(x.project_share)} for projects</small></td><td class="n">${Math.round(avail(x))} h</td>
      <td class="n stk">${c ? money(tot(c)) + `<small>${money(costRate(x, T))}/h</small>` : '<span class="mut">–</span>'}</td>
      <td class="n">${r && db.rates[r.id] != null ? money(db.rates[r.id]) + '/h' : '<span class="mut">–</span>'}</td><td>${LEVELS[x.access_level]}</td>
      <td><span class="pill ${on ? 'active' : ''}">${on ? 'Active' : x.end_date && x.end_date < T ? 'Left ' + dlabel(x.end_date) : 'Starts ' + dlabel(x.start_date)}</span></td></tr>`;
  };
  const edit = pe ? personPanel(pe, T) : '';
  return `<div class="row spread"><div><h1>Team</h1><p class="sub">People, the hours they have for projects, what they cost and who can sign in. Admin only.</p></div><button class="primary" data-act="person" data-v="new">Add person</button></div>
  <div class="panel"><div class="scroll"><table class="team"><thead><tr><th>Person</th><th>Role</th><th class="n">Hours / week</th><th class="n">Per half-month</th><th class="n">Cost per year</th><th class="n">Client rate</th><th>Access</th><th>Status</th></tr></thead>
    <tbody>${current.map(row).join('') || '<tr><td colspan="8" class="mut">No one yet.</td></tr>'}</tbody></table></div></div>
  <p class="note" style="margin:0">Under the hours is the share of time kept for projects, and under the yearly cost is the cost per hour. Click a person for their email, dates and cost history.</p>
  ${edit}
  ${gone.length ? `<div class="panel" id="inactive-staff"><div class="hd"><h2>Inactive staff</h2><span class="note">${gone.length} ${gone.length === 1 ? 'person' : 'people'} who left</span><button class="sm" data-act="team-gone" aria-expanded="${!!ui.gone}">${ui.gone ? 'Hide' : 'Show'}</button></div>
    ${ui.gone ? `<div class="scroll"><table class="team"><thead><tr><th>Person</th><th>Role</th><th>Left on</th><th>Started</th><th class="n">Hours / week</th></tr></thead>
    <tbody>${gone.map(x => `<tr class="click" data-act="person" data-v="${x.id}" tabindex="0"><td class="name"><b>${esc(x.name)}</b><small>${esc(x.kind || '')}</small></td>
      <td class="wrapc">${R(x.role_id) ? esc(R(x.role_id).name) : '<span class="mut">No role</span>'}</td><td>${dlabel(x.end_date)}</td><td>${x.start_date ? dlabel(x.start_date) : '<span class="mut">–</span>'}</td><td class="n">${+x.weekly_hours} h</td></tr>`).join('')}</tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">They cannot sign in and do not count for capacity. Their time logs and costs stay in past figures. Click a person to see or change their details; clearing the end date brings them back.</p></div>` : ''}</div>` : ''}
  ${rolesPanel()}`;
}

async function savePerson() {
  const startRaw = $('#p-start').value.trim(), start = startRaw ? parseUS(startRaw) : null, endRaw = $('#p-end').value.trim(), end = endRaw ? parseUS(endRaw) : null;
  const name = $('#p-name').value.trim(), email = $('#p-email').value.trim().toLowerCase();
  if (!name) { toast('Enter a name'); $('#p-name').focus(); return; }
  if (startRaw && !start) { toast('Enter the start date as MM/DD/YYYY, or leave it empty'); $('#p-start').focus(); return; } // empty is allowed: most people have none, and a made-up date hides their older periods
  if (endRaw && !end) { toast('Enter the end date as MM/DD/YYYY, or leave it empty'); $('#p-end').focus(); return; }
  const access = $('#p-access').value;
  if (access !== 'none' && !email) { toast('An email is needed for someone who can sign in'); $('#p-email').focus(); return; }
  if (ui.person === me.id && access !== 'admin') { toast('You cannot remove your own admin access'); return; }
  const row = { name, email: email || null, role_id: $('#p-role').value || null, kind: $('#p-kind').value, weekly_hours: +$('#p-hrs').value || 0,
    project_share: Math.max(0, Math.min(1, (+$('#p-share').value || 0) / 100)), start_date: start, end_date: end, access_level: access };
  const isNew = ui.person === 'new', old = isNew ? null : P(ui.person);
  const same = (k, a, b) => k === 'weekly_hours' || k === 'project_share' ? Math.abs((+a || 0) - (+b || 0)) < 1e-9 : (a ?? '') === (b ?? '');
  const changed = PF.filter(([k]) => isNew || !same(k, old[k], row[k]));
  if (!changed.length) { toast('Nothing was changed'); ui.mode = 'view'; render(); return; }
  const has = k => changed.some(c => c[0] === k), fx = [];
  if (!isNew) {
    if (has('weekly_hours') || has('project_share')) fx.push('Capacity, the hours expected in each half-month and the cost per hour are recalculated.');
    if (has('start_date') || has('end_date')) fx.push('This changes which half-months they are asked to log and when they count for capacity.');
    if (has('role_id')) fx.push('New quotes price this person at the new role\u2019s client rate. Signed quotes keep their price.');
    if (has('access_level')) fx.push('This changes what they can see and do the next time they load the app.');
    if (has('email')) fx.push('They must sign in with this Google account from now on.');
  } else fx.push(access === 'none' ? 'They will not be able to sign in.' : 'They will be able to sign in with this Google account as ' + LEVELS[access] + '.');
  const lines = changed.map(([k, l, f]) => isNew ? `<span>${l}</span><b>${esc(f(row[k]))}</b>` : `<span>${l}</span><s>${esc(f(old[k]))}</s><b>${esc(f(row[k]))}</b>`);
  ask(isNew ? 'Add ' + esc(name) + '?' : 'Save these changes to ' + esc(old.name) + '?', lines, fx.join(' '), isNew ? 'Yes, add' : 'Yes, save', async () => {
    const q = isNew ? sb.from('people').insert(row).select().single() : sb.from('people').update(row).eq('id', ui.person).select().single();
    const { data, error } = await q;
    if (error) { fail(/people_email_key/.test(error.message) ? 'That email is already on the list' : 'Could not save', error); return; }
    ui.person = data.id; ui.mode = 'view'; toast(isNew ? 'Person added' : 'Changes saved'); await loadTeam(); render();
  });
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'TR' && e.target.closest('a,input,select,textarea,button,label')) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'signin') {
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { hd: 'metaculus.com', prompt: 'select_account' } } });
    if (error) fail('Could not start sign-in', error);
  }
  else if (a === 'signout') { await sb.auth.signOut(); session = null; me = null; history.replaceState(null, '', location.pathname); viewSignIn(); }
  else if (a === 'person') { ui.person = v || null; ui.mode = 'view'; ui.cost = false; render(); if (v) { const el = $('#person-edit'); if (el) el.scrollIntoView({ block: 'start' }); if (v === 'new' && $('#p-name')) $('#p-name').focus({ preventScroll: true }); } }
  else if (a === 'team-gone') { ui.gone = !ui.gone; render(); }
  else if (a === 'person-edit') { ui.mode = 'edit'; ui.cost = false; render(); if ($('#p-name')) $('#p-name').focus({ preventScroll: true }); }
  else if (a === 'person-cancel') { ui.mode = 'view'; render(); }
  else if (a === 'cost-add') { ui.cost = true; render(); if ($('#cc-sal')) $('#cc-sal').focus({ preventScroll: true }); }
  else if (a === 'cost-cancel') { ui.cost = false; render(); }
  else if (a === 'ask-no') closeAsk();
  else if (a === 'ask-yes') { const run = asking; closeAsk(); if (run) await run(); }
  else if (a === 'saveperson') await savePerson();
  else if (a === 'deact') {
    const pe = P(v); if (!pe) return;
    ask('Deactivate ' + esc(pe.name) + ' from today?', [`<span>End date</span><s>${esc(pe.end_date ? dlabel(pe.end_date) : 'None (active)')}</s><b>${dlabel(today())}</b>`],
      'After today they can no longer sign in, stop counting for capacity and are no longer asked to log time. Their history stays.', 'Yes, deactivate', async () => {
        const { error } = await sb.from('people').update({ end_date: today() }).eq('id', v); if (error) return fail('Could not deactivate', error);
        toast('Deactivated. Their history stays'); await loadTeam(); render(); });
  }
  else if (a === 'addcomp') {
    const from = parseUS($('#cc-from').value); if (!from) { toast('Enter the date as MM/DD/YYYY'); $('#cc-from').focus(); return; }
    const row = { person_id: v, effective_from: from, salary: +$('#cc-sal').value || 0, benefits: +$('#cc-ben').value || 0, other: +$('#cc-oth').value || 0 };
    if (!tot(row)) { toast('Enter the yearly cost'); $('#cc-sal').focus(); return; }
    const pe = P(v), repl = compOf(v).find(c => c.effective_from === from), wh = pe && pe.weekly_hours > 0 ? tot(row) / (pe.weekly_hours * 52) : 0;
    ask((repl ? 'Replace the cost line from ' : 'Add a cost line from ') + dlabel(from) + '?', [`<span>Salary</span><b>${money(row.salary)}</b>`, `<span>Benefits</span><b>${money(row.benefits)}</b>`, `<span>Other</span><b>${money(row.other)}</b>`,
      `<span>Total per year</span>${repl ? `<s>${money(tot(repl))}</s>` : ''}<b>${money(tot(row))}</b>`, `<span>Cost per hour</span><b>${money(wh)}/h</b>`],
      'Work before ' + dlabel(from) + ' keeps the rate it had. From that date on, project costs and margins use this one.', repl ? 'Yes, replace' : 'Yes, add', async () => {
        const { error } = await sb.from('comp_history').upsert(row, { onConflict: 'person_id,effective_from' }); if (error) return fail('Could not add the cost line', error);
        ui.cost = false; toast('Cost line saved from ' + dlabel(from)); await loadTeam(); render(); });
  }
  else if (a === 'delcomp') {
    const c = db.comp.find(x => x.id === v); if (!c) return;
    ask('Remove the cost line from ' + dlabel(c.effective_from) + '?', [`<span>Total per year</span><b>${money(tot(c))}</b>`],
      'Work that used this line falls back to the nearest remaining one, and project costs and margins are recalculated.', 'Yes, remove', async () => {
        const { error } = await sb.from('comp_history').delete().eq('id', v); if (error) return fail('Could not remove it', error); toast('Cost line removed'); await loadTeam(); render(); });
  }
  else if (a === 'role-add') { roleEdit = roleEdit === 'new' ? null : 'new'; render(); const f = $('#role-name'); if (f && f.focus) f.focus(); }
  else if (a === 'role-edit') { roleEdit = v; render(); const f = $('#role-name'); if (f && f.focus) f.focus(); }
  else if (a === 'role-cancel') { roleEdit = null; render(); }
  else if (a === 'role-save') await saveRole();
  else if (a === 'role-active') {
    const r = R(v); if (!r) return; const n = db.people.filter(p => p.role_id === v).length, was = r.active;
    const { error } = await sb.from('roles').update({ active: !was }).eq('id', v); if (error) return fail('Could not change the role', error);
    toast(was ? 'Role deactivated' + (n ? '. The ' + n + (n === 1 ? ' person' : ' people') + ' with it keep it' : '') : 'Role reactivated'); await loadTeam(); render();
  }
});
async function saveRole() {
  const name = ($('#role-name').value || '').trim(), raw = $('#role-rate').value, rate = Math.max(0, +raw || 0);
  if (!name) { toast('A role needs a name'); $('#role-name').focus(); return; }
  const dup = e => fail(/roles_name_key/.test(e.message) ? 'Another role already has that name' : 'Could not save the role', e);
  let id = roleEdit;
  if (id === 'new') { const { data, error } = await sb.from('roles').insert({ name }).select('id').single(); if (error) return dup(error); id = data.id; }
  else { const { error } = await sb.from('roles').update({ name }).eq('id', id); if (error) return dup(error); }
  if (raw !== '' || db.rates[id] != null) { const { error } = await sb.from('role_rates').upsert({ role_id: id, client_rate: rate, updated_at: new Date().toISOString() }); if (error) return fail('The role was saved, but not its rate', error); }
  toast(roleEdit === 'new' ? 'Role added' : 'Role saved'); roleEdit = null; await loadTeam(); render();
}
document.addEventListener('keydown', e => { if (!roleEdit || !e.target.closest || !e.target.closest('#roles-panel')) return; if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveRole(); } else if (e.key === 'Escape') { roleEdit = null; render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('tr.click')) e.target.click(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ask')) { e.stopPropagation(); closeAsk(); } }, true);
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { session = null; me = null; } });

// Shared with the page modules (quotes.js and the ones that follow).
const Hub = window.Hub = { sb, $, esc, money, pct, MON, dlabel, usd, parseUS, today, toast, fail, WK, LEVELS, db, R, P, avail, activeOn, isAdmin, seesAll, render,
  get me() { return me; }, pages: {}, guard: null, data: null,
  reloadAll: async () => { // settings first (other pages read them while loading), then every other page at the same time instead of one after another
    const P = Hub.pages; if (P.settings && P.settings.load) await P.settings.load();
    await Promise.all(Object.entries(P).filter(([k, p]) => k !== 'settings' && p.load).map(([, p]) => p.load())); }, go: h => { if (location.hash === '#' + h) render(); else location.hash = h; } };
import('./settings.js').then(() => import('./quotes.js')).then(() => import('./projects.js')).then(() => import('./deliveries.js')).then(() => import('./clients.js')).then(() => import('./programmes.js')).then(() => import('./planning.js')).then(() => import('./time.js')).then(() => import('./teamtime.js')).then(() => import('./reports.js')).then(() => import('./home.js')).then(start).catch(e => { console.error(e); $('#app').innerHTML = '<p class="err">The app could not start. Reload the page.</p>'; });
