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

const LEVELS = { admin: 'Admin', padmin: 'Project admin', owner: 'Project owner', coord: 'Coordinator', time: 'Time only', none: 'No access' };
const KINDS = ['Employee', 'Contractor'];
const WK = 52 / 24; // weeks in a half-month

/* ---------- state ---------- */
let session = null, me = null;
let db = { roles: [], rates: {}, people: [], comp: [], teams: [], test: null, testProjects: [] };
let ui = { person: null, mode: 'view', cost: false }; // Team page: which person is open, as saved text or as a form, and whether the cost-line row is open

const R = id => db.roles.find(r => r.id === id);
const TM = id => db.teams.find(t => t.id === id); // a person's team: what everyone sees in place of their role
// Roles and client rates: saved rows that read as text. One row at a time opens for editing; roles are never deleted, only deactivated.
// Test user: a sign-in the admin controls, to see what each access level sees. Hidden from every list.
let tu = null; // what is being edited in the panel: { level, projects: Set } (and email before it exists)
const TLEVELS = Object.entries(LEVELS).filter(([k]) => k !== 'admin');
function testPanel() {
  const t = db.test, ps = ((Hub.data && Hub.data.projects) || []).filter(p => p.stage === 'quote' || p.stage === 'active').sort((a, b) => (a.code || '').localeCompare(b.code || ''));
  if (!tu || tu.id !== (t ? t.id : null)) tu = { id: t ? t.id : null, level: t ? t.access_level : 'coord', projects: new Set(db.testProjects) };
  const lv = `<label class="f" style="max-width:240px">Access level<select id="tu-level">${TLEVELS.map(([k, l]) => `<option value="${k}" ${tu.level === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const note = `<p class="note" style="margin:0">Use this to see what each access level sees. Sign in as it in a second browser window, with \u201cUse another Google account\u201d on the sign-in screen. It appears in no list and gets no reminders, and it cannot be an admin. Anything saved while signed in as it is real data.</p>`;
  if (!t) return `<div class="panel" id="test-panel"><div class="hd"><h2>Test user</h2></div><div class="bd stack" style="gap:14px">${note}
    <div class="row" style="align-items:flex-end"><label class="f" style="flex:1;min-width:240px;max-width:360px">Google account it signs in with<input id="tu-email" type="email" placeholder="a Google address you control"></label>${lv}<button data-act="tu-create">Create test user</button></div></div></div>`;
  const dirty = tu.level !== t.access_level || tu.projects.size !== db.testProjects.length || db.testProjects.some(id => !tu.projects.has(id));
  return `<div class="panel" id="test-panel"><div class="hd"><h2>Test user</h2><span class="note keep">${esc(t.email || '')}</span><button class="sm" data-act="tu-remove">Remove</button></div><div class="bd stack" style="gap:14px">${note}
    ${lv}
    <div><span class="note">Projects it is on. A coordinator or owner sees only these; what it sees inside them depends on the level above.</span>
      <div class="row" style="gap:6px;margin-top:8px">${ps.map(p => `<button class="sm" data-act="tu-proj" data-v="${p.id}" aria-pressed="${tu.projects.has(p.id)}">${esc((p.code ? p.code + ' ' : '') + p.name)}</button>`).join('') || '<span class="mut">No open projects.</span>'}</div></div>
    <div class="row"><button ${dirty ? 'class="primary"' : 'disabled'} data-act="tu-save">Save</button>${dirty ? '<span class="note">Not saved yet. The test user sees the change on its next page load.</span>' : ''}</div></div></div>`;
}
async function saveTest() {
  const t = db.test; if (!t) return;
  const { error } = await sb.from('people').update({ access_level: tu.level }).eq('id', t.id); if (error) return fail('Could not save the test user', error);
  const del = await sb.from('test_projects').delete().eq('person_id', t.id); if (del.error) return fail('Could not update its projects', del.error);
  if (tu.projects.size) { const ins = await sb.from('test_projects').insert([...tu.projects].map(project_id => ({ person_id: t.id, project_id }))); if (ins.error) return fail('Could not update its projects', ins.error); }
  toast('Test user saved: ' + LEVELS[tu.level] + ', on ' + tu.projects.size + (tu.projects.size === 1 ? ' project' : ' projects')); tu = null; await loadTeam(); render();
}
// Teams: what everyone sees next to a person's name. Same saved-rows pattern as roles.
let teamEdit = null; // a team id, 'new', or null
function teamsPanel() {
  const n = t => db.people.filter(p => p.team_id === t.id).length, pill = t => t.active ? '<span class="pill ok">Active</span>' : '<span class="pill">Inactive</span>';
  const act = `<td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm primary" data-act="team-save">Save</button><button class="sm" data-act="team-cancel">Cancel</button></div></td>`;
  const form = t => `<tr><td><input id="team-name" value="${esc(t ? t.name : '')}" placeholder="Team name" aria-label="Team name" style="width:100%;min-width:200px"></td><td class="n">${t ? n(t) : '–'}</td><td>${t ? pill(t) : ''}</td>${act}</tr>`;
  const row = t => teamEdit === t.id ? form(t) : `<tr${t.active ? '' : ' class="mut"'}><td class="name"><b>${esc(t.name)}</b></td><td class="n">${n(t)}</td><td>${pill(t)}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm" data-act="team-edit" data-v="${t.id}">Edit</button><button class="sm" data-act="team-active" data-v="${t.id}">${t.active ? 'Deactivate' : 'Reactivate'}</button></div></td></tr>`;
  const list = db.teams.slice().sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.name.localeCompare(b.name));
  return `<div class="panel" id="teams-panel"><div class="hd"><h2>Teams</h2><button data-act="team-add" aria-expanded="${teamEdit === 'new'}">Add team</button></div><div class="scroll"><table>
    <thead><tr><th>Team</th><th class="n">People</th><th>Status</th><th></th></tr></thead><tbody>
    ${teamEdit === 'new' ? form(null) : ''}${list.map(row).join('') || (teamEdit === 'new' ? '' : '<tr><td colspan="4" class="mut">No teams yet. Add the first one, then set each person\u2019s team.</td></tr>')}</tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">A person\u2019s team is shown next to their name across the app. Their role is not: only admins see it, here on the Team page. A team cannot be deleted while people point to it: deactivate it and it stops being offered.</p></div></div>`;
}
async function saveTeam() {
  const name = ($('#team-name').value || '').trim(); if (!name) { toast('A team needs a name'); $('#team-name').focus(); return; }
  const { error } = teamEdit === 'new' ? await sb.from('teams').insert({ name }) : await sb.from('teams').update({ name }).eq('id', teamEdit);
  if (error) return fail(/teams_name_key/.test(error.message) ? 'Another team already has that name' : 'Could not save the team', error);
  toast(teamEdit === 'new' ? 'Team added' : 'Team saved'); teamEdit = null; await loadTeam(); render();
}
let roleEdit = null; // a role id, 'new', or null
function rolesPanel() {
  const form = r => `<tr><td><input id="role-name" value="${esc(r ? r.name : '')}" placeholder="Role name" aria-label="Role name" style="width:100%;min-width:200px"></td>
      <td class="n"><input id="role-rate" type="text" inputmode="decimal" data-money autocomplete="off" value="${r ? mval(db.rates[r.id] ?? '') : ''}" placeholder="0" aria-label="Client rate, dollars per hour" style="width:110px"></td>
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
/* ---------- theme: follows the device unless the person picks light or dark; kept in this browser ---------- */
const THEMES = ['system', 'light', 'dark'], TNAME = { system: 'System', light: 'Light', dark: 'Dark' };
const theme = () => { let t = null; try { t = localStorage.getItem('theme'); } catch (e) {} return THEMES.includes(t) ? t : 'system'; };
function setTheme(t) {
  try { t === 'system' ? localStorage.removeItem('theme') : localStorage.setItem('theme', t); } catch (e) {}
  if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
}
const themeBtn = () => { const t = theme(), n = TNAME[THEMES[(THEMES.indexOf(t) + 1) % THEMES.length]]; return `<button class="sm" data-act="theme" title="Theme: ${TNAME[t]}. Click for ${n}." aria-label="Theme: ${TNAME[t]}. Change to ${n}.">${TNAME[t]}</button>`; };
const timeOnly = () => !!me && me.access_level === 'time'; // logs their own hours and sees nothing else
const isAdmin = () => me && me.access_level === 'admin';
const seesAll = () => me && (me.access_level === 'admin' || me.access_level === 'padmin');
const compOf = id => db.comp.filter(c => c.person_id === id).sort((a, b) => a.effective_from.localeCompare(b.effective_from));
const compAt = (id, d) => { const list = compOf(id); let c = list[0]; for (const x of list) if (x.effective_from <= d) c = x; return c; };
const tot = c => c ? (+c.salary) + (+c.benefits) + (+c.other) : 0;
const costRate = (pe, d) => pe.weekly_hours > 0 ? tot(compAt(pe.id, d)) / (pe.weekly_hours * 52) : 0;
const avail = (pe, start) => pe.weekly_hours * pe.project_share * (WK - (start ? Hub.holidaysIn(start).length / 5 : 0)); // hours for projects in a usual half-month, or in the one that starts on that date, without its holidays
const activeOn = (pe, d) => (!pe.end_date || pe.end_date >= d) && (!pe.start_date || pe.start_date <= d);

/* ---------- data ---------- */
async function loadTeam() {
  // Who has which role is kept in its own table that only admins can read; for them it is merged onto each person as role_id.
  const q = { roles: sb.from('roles').select('*').order('name'), people: sb.rpc('people_list'), teams: sb.from('teams').select('*').order('name') };
  if (seesAll()) q.rates = sb.from('role_rates').select('*');
  if (isAdmin()) { q.comp = sb.from('comp_history').select('*'); q.proles = sb.from('person_roles').select('id,role_id'); }
  q.tproj = sb.from('test_projects').select('person_id,project_id'); // admins get every row, the test user its own, everyone else none
  const keys = Object.keys(q), res = await Promise.all(keys.map(k => q[k])), r = {};
  for (let i = 0; i < keys.length; i++) { if (res[i].error) { fail('Could not load the team', res[i].error); return; } r[keys[i]] = res[i].data || []; }
  const roleOf = Object.fromEntries((r.proles || []).map(x => [x.id, x.role_id]));
  db.roles = r.roles; db.teams = r.teams; 
  // The test user is kept out of db.people, so it appears in no list, picker or count. Signed in as the test user, you do see yourself.
  db.test = r.people.find(p => p.is_test) || null; db.testProjects = (r.tproj || []).filter(x => db.test && x.person_id === db.test.id).map(x => x.project_id);
  db.tproj = r.tproj || [];
  db.people = r.people.filter(p => !p.is_test || (me && p.id === me.id)).map(p => ({ ...p, role_id: roleOf[p.id] || null }));
  db.rates = {}; for (const x of r.rates || []) db.rates[x.role_id] = +x.client_rate;
  db.comp = r.comp || [];
}

/* ---------- sign-in ---------- */
function viewSignIn(msg) {
  $('#nav').innerHTML = ''; $('#subnav').innerHTML = ''; $('#who').innerHTML = '';
  $('#app').innerHTML = `<div class="signin panel"><div class="bd stack" style="gap:14px">
    <div class="brand big" aria-label="Meticulus">Me<b>tic</b>ulus</div>
    <p class="sub">Time, quotes, project budgets and capacity for Metaculus.</p>
    ${msg ? `<p class="err">${esc(msg)}</p>` : ''}
    <div><button class="primary" data-act="signin">Sign in with Google</button></div>
    <p class="note">Use your Metaculus Google account. Access is given by an admin.</p>
    <p class="note" style="margin:0"><button class="linkb" data-act="signin" data-v="any">Use another Google account</button></p></div></div>`;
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
  const { data: list, error } = await sb.rpc('people_list'), em = (session.user.email || '').toLowerCase(), rows = (list || []).filter(x => (x.email || '').toLowerCase() === em); // access levels are not readable from the table itself
  if (error) { viewSignIn('Could not check your access: ' + error.message); return; }
  me = rows && rows[0] && rows[0].access_level !== 'none' ? rows[0] : null;
  $('#who').innerHTML = `<span>${esc(me ? me.name : session.user.email)}${me ? ' · ' + LEVELS[me.access_level] : ''}</span>${themeBtn()}<button class="sm" data-act="signout">Sign out</button>`;
  if (!me) { viewNoAccess(); return; }
  let back = ''; try { back = sessionStorage.getItem('after-signin') || ''; sessionStorage.removeItem('after-signin'); } catch (e) { /* storage blocked */ }
  if (!/^#[A-Za-z0-9-]+$/.test(back)) back = ''; // only a plain page link is restored
  if (location.hash.includes('access_token') || !location.hash) history.replaceState(null, '', location.pathname + (back || '#home')); // back to the link they opened before signing in
  await loadTeam();
  await Hub.reloadAll();
  render();
}

/* ---------- shell ---------- */
const GROUPS = [['Home', [['home', 'Home']]], ['Time', [['time', 'My time'], ['teamtime', 'Team time'], ['reports', 'Reports']]], ['Projects', [['projects', 'Projects'], ['quotes', 'Quotes'], ['closed', 'Won and lost'], ['clients', 'Clients'], ['deliveries', 'Deliveries']]], ['Planning', [['schedule', 'Schedule'], ['capacity', 'Capacity']]], ['Admin', [['team', 'Team'], ['settings', 'Settings']]]];
const TABS = GROUPS.flatMap(g => g[1]);
function render() {
  if (!me) return;
  let h = (location.hash || '#home').slice(1);
  if (/^p-\d+$/i.test(h)) { // a short project link such as #P-014
    const pr = ((Hub.data && Hub.data.projects) || []).find(x => (x.code || '').toLowerCase() === h.toLowerCase());
    h = pr ? 'project-' + pr.id : 'projects'; history.replaceState(null, '', location.pathname + '#' + h);
  }
  if (!TABS.some(t => t[0] === h) && !/^(project|client|programme)-/.test(h)) h = 'home'; // unknown or empty hash opens Home
  if (timeOnly() && h !== 'time') { h = 'time'; history.replaceState(null, '', location.pathname + '#time'); } // the only page they have
  if (Hub.guard && Hub.guard(h)) return;
  const kind = /^(project|client|programme)-/.test(h) ? h.split('-')[0] : h, cur = { project: 'projects', client: 'clients', programme: 'projects' }[kind] || h, page = Hub.pages[kind], tabs = TABS.filter(t => timeOnly() ? t[0] === 'time' : t[0] === 'team' || t[0] === 'settings' ? isAdmin() : t[0] === 'teamtime' || t[0] === 'reports' ? seesAll() : t[0] === 'closed' ? me.access_level !== 'coord' : true);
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
  fold();
}
/* Past half-months in a grid (table.fold) fold into one "Earlier" column that shows their total.
   The choice is kept per grid (data-fold) in this browser; folded is the default. */
const FOLD_KEY = k => 'hub.fold.' + k;
function foldVal(td) { // the hours a cell holds: data-h, else its input (or the estimate shown in it), else the number in its text
  if (td.dataset.h != null) return +td.dataset.h || 0;
  const i = td.querySelector('input'); if (i) return parseFloat(i.value !== '' ? i.value : i.placeholder) || 0;
  const t = (td.querySelector('b') || td).textContent; return parseFloat(t.replace(/[^0-9.\-]/g, '')) || 0;
}
function foldSync(root) { // recomputes the Earlier totals, after figures change without a redraw
  (root || document).querySelectorAll('table.fold.folded').forEach(tb => {
    const idx = JSON.parse(tb.dataset.past || '[]');
    tb.querySelectorAll('tbody tr').forEach(tr => { const e = tr.querySelector('td.earlier'); if (!e) return;
      const v = idx.reduce((a, i) => a + (tr.children[i] && !tr.children[i].classList.contains('earlier') ? foldVal(tr.children[i]) : 0), 0);
      e.textContent = v ? (Math.round(v * 10) / 10).toLocaleString('en-US') + ' h' : '–'; });
  });
}
function fold() {
  const T = today(), endP = Hub.period && Hub.period.endP; if (!endP) return;
  document.querySelectorAll('table.fold').forEach(tb => {
    const hr = tb.querySelector('thead tr'); if (!hr || hr.querySelector('th.earlier')) return;
    const ths = [...hr.children], past = ths.map((th, i) => th.dataset.p && endP(th.dataset.p) < T ? i : -1).filter(i => i >= 0);
    if (!past.length) return;
    const key = tb.dataset.fold || 'grid', folded = localStorage.getItem(FOLD_KEY(key)) !== 'open', at = past[0], n = past.length;
    tb.dataset.past = JSON.stringify(past.map(i => i + 1)); // positions once the Earlier column is in
    tb.classList.toggle('folded', folded);
    const th = document.createElement('th'); th.className = 'n earlier';
    th.innerHTML = `<button class="sm ghost" data-fold="${key}" aria-expanded="${!folded}" title="${folded ? 'Show' : 'Fold'} the ${n} past half-month${n === 1 ? '' : 's'}">${folded ? '▸ Earlier' : '◂ Fold'}</button>${folded ? `<small>${n} half-month${n === 1 ? '' : 's'}</small>` : ''}`;
    hr.insertBefore(th, ths[at]);
    tb.querySelectorAll('tbody tr').forEach(tr => { if (tr.children.length !== ths.length) return; // rows that span the grid keep their shape
      const td = document.createElement('td'); td.className = 'n earlier'; tr.insertBefore(td, tr.children[at]); });
    if (folded) tb.querySelectorAll('tr').forEach(tr => { if (!tr.querySelector('.earlier')) return; past.forEach(i => { const c = tr.children[i + 1]; if (c) c.classList.add('pastcol'); }); });
  });
  foldSync();
}
document.addEventListener('click', e => { const b = e.target.closest('button[data-fold]'); if (!b) return; e.stopPropagation();
  const k = b.dataset.fold, open = b.getAttribute('aria-expanded') !== 'true'; localStorage.setItem(FOLD_KEY(k), open ? 'open' : 'folded'); render(); }, true);
document.addEventListener('input', e => { const tb = e.target.closest && e.target.closest('table.fold.folded'); if (tb) foldSync(tb.parentNode); });
const soon = name => `<div><h1>${name}</h1><p class="sub">This page is being built. Projects, Quotes, Team and Settings are ready.</p></div>`;
const notYours = m => `<div class="panel"><div class="hd"><h2>Not available at your access level</h2></div><div class="bd"><p class="sub">${m}</p></div></div>`;

/* ---------- Team ---------- */
// One person on the Team page. It opens as saved text; Edit turns it into a form, and every change is confirmed
// in a window that lists what will change and what that affects, because these values feed capacity and costs.
const yn = v => v == null || v === '' ? '–' : v;
const PF = [ // field, label, how to show a stored value
  ['name', 'Name', v => yn(v)], ['email', 'Email', v => yn(v)], ['role_id', 'Role', v => v && R(v) ? R(v).name : 'No role yet'], ['team_id', 'Team', v => v && TM(v) ? TM(v).name : 'No team yet'], ['kind', 'Kind', v => yn(v)],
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
      <label class="f">Team<select id="p-team"><option value="">No team yet</option>${db.teams.filter(t => t.active || t.id === pe.team_id).map(t => `<option value="${t.id}" ${pe.team_id === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
      <label class="f">Kind<select id="p-kind">${KINDS.map(k => `<option ${pe.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="f">Hours per week<input id="p-hrs" type="number" min="0" max="80" step="1" value="${+pe.weekly_hours}"></label>
      <label class="f">Time for projects %<input id="p-share" type="number" min="0" max="100" step="5" value="${Math.round(pe.project_share * 100)}"></label>
      <label class="f">Start date<input id="p-start" placeholder="MM/DD/YYYY" maxlength="10" value="${usd(pe.start_date)}"></label>
      <label class="f">End date<input id="p-end" placeholder="MM/DD/YYYY" maxlength="10" value="${usd(pe.end_date)}"></label>
      <label class="f">Access level${pe.is_super && pe.id !== me.id ? ' <span class="note">(super admin: only they can change it)</span>' : ''}<select id="p-access" ${pe.is_super && pe.id !== me.id ? 'disabled' : ''}>${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}" ${pe.access_level === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <p class="note" style="margin:0">Only admins see a person\u2019s role; everyone else sees their team. Email is the Google account they sign in with. Leave the end date empty while the person is active. The start date can stay empty; if you set one, they are not asked for time before it.${isNew ? ' Add the person first, then enter what they cost.' : ''}</p>
      <div class="row"><button class="primary" data-act="saveperson">${isNew ? 'Add person' : 'Save changes'}</button><button data-act="${isNew ? 'person' : 'person-cancel'}" data-v="">Cancel</button></div>
    </div></div>`;
  const costForm = ui.cost ? `<tr><td><input id="cc-from" placeholder="MM/DD/YYYY" maxlength="10" value="${usd(comps.length ? T : pe.start_date || T)}" aria-label="In effect from" style="width:120px"></td>
        <td class="n"><input id="cc-sal" type="text" inputmode="decimal" data-money autocomplete="off" placeholder="0" aria-label="Salary per year" style="width:110px"></td>
        <td class="n"><input id="cc-ben" type="text" inputmode="decimal" data-money autocomplete="off" placeholder="0" aria-label="Benefits per year" style="width:100px"></td>
        <td class="n"><input id="cc-oth" type="text" inputmode="decimal" data-money autocomplete="off" placeholder="0" aria-label="Other costs per year" style="width:100px"></td>
        <td colspan="3"><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm primary" data-act="addcomp" data-v="${pe.id}">Save line</button><button class="sm" data-act="cost-cancel">Cancel</button></div></td></tr>` : '';
  return `<div class="panel" id="person-edit"><div class="hd"><h2>${esc(pe.name)}</h2><div class="row" style="gap:6px"><button data-act="person-edit">Edit</button>${activeOn(pe, T) && !(pe.is_super && pe.id !== me.id) ? `<button data-act="deact" data-v="${pe.id}">Deactivate from today</button>` : ''}${close}</div></div>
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
  const T = today(), pe = ui.person && (ui.person === 'new' ? { id: 'new', name: '', email: '', role_id: '', team_id: '', kind: 'Employee', weekly_hours: 40, project_share: 0.8, start_date: T, end_date: null, access_level: 'none' } : P(ui.person));
  const left = x => !!x.end_date && x.end_date < T, current = db.people.filter(x => !left(x)), gone = db.people.filter(left).sort((a, b) => b.end_date.localeCompare(a.end_date)); // people who left get their own section, latest first
  const row = x => {
    const c = compAt(x.id, T), on = activeOn(x, T), r = R(x.role_id);
    return `<tr class="click" data-act="person" data-v="${x.id}" tabindex="0"><td class="name"><b>${esc(x.name)}</b><small>${esc([x.kind, (TM(x.team_id) || {}).name].filter(Boolean).join(' · '))}</small></td>
      <td class="wrapc">${r ? esc(r.name) : '<span class="mut">No role</span>'}</td>
      <td class="n stk">${+x.weekly_hours} h<small>${pct(x.project_share)} for projects</small></td><td class="n">${Math.round(avail(x))} h</td>
      <td class="n stk">${c ? money(tot(c)) + `<small>${money(costRate(x, T))}/h</small>` : '<span class="mut">–</span>'}</td>
      <td class="n">${r && db.rates[r.id] != null ? money(db.rates[r.id]) + '/h' : '<span class="mut">–</span>'}</td><td>${LEVELS[x.access_level]}${x.is_super ? ' <span class="pill">Super admin</span>' : ''}</td>
      <td><span class="pill ${on ? 'active' : ''}">${on ? 'Active' : x.end_date && x.end_date < T ? 'Left ' + dlabel(x.end_date) : 'Starts ' + dlabel(x.start_date)}</span></td></tr>`;
  };
  const edit = pe ? personPanel(pe, T) : '';
  return `<div class="row spread"><div><h1>Team</h1><p class="sub">People, the hours they have for projects, what they cost and who can sign in. Admin only.</p></div><button class="primary" data-act="person" data-v="new">Add person</button></div>
  <div class="panel"><div class="scroll"><table class="team"><thead><tr><th>Person</th><th>Role</th><th class="n">Hours / week</th><th class="n">Per half-month</th><th class="n">Cost per year</th><th class="n">Client rate</th><th>Access</th><th>Status</th></tr></thead>
    <tbody>${current.map(row).join('') || '<tr><td colspan="8" class="mut">No one yet.</td></tr>'}</tbody></table></div></div>
  <p class="note" style="margin:0">Under the hours is the share of time kept for projects, and under the yearly cost is the cost per hour. Click a person for their email, dates and cost history.</p>
  ${edit}
  ${teamsPanel()}
  ${gone.length ? `<div class="panel" id="inactive-staff"><div class="hd"><h2>Inactive staff</h2><span class="note keep">${gone.length} ${gone.length === 1 ? 'person' : 'people'} who left</span><button class="sm" data-act="team-gone" aria-expanded="${!!ui.gone}">${ui.gone ? 'Hide' : 'Show'}</button></div>
    ${ui.gone ? `<div class="scroll"><table class="team"><thead><tr><th>Person</th><th>Role</th><th>Left on</th><th>Started</th><th class="n">Hours / week</th></tr></thead>
    <tbody>${gone.map(x => `<tr class="click" data-act="person" data-v="${x.id}" tabindex="0"><td class="name"><b>${esc(x.name)}</b><small>${esc(x.kind || '')}</small></td>
      <td class="wrapc">${R(x.role_id) ? esc(R(x.role_id).name) : '<span class="mut">No role</span>'}</td><td>${dlabel(x.end_date)}</td><td>${x.start_date ? dlabel(x.start_date) : '<span class="mut">–</span>'}</td><td class="n">${+x.weekly_hours} h</td></tr>`).join('')}</tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">They cannot sign in and do not count for capacity. Their time logs and costs stay in past figures. Click a person to see or change their details; clearing the end date brings them back.</p></div>` : ''}</div>` : ''}
  ${rolesPanel()}
  ${testPanel()}`;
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
  const row = { name, email: email || null, role_id: $('#p-role').value || null, team_id: $('#p-team').value || null, kind: $('#p-kind').value, weekly_hours: +$('#p-hrs').value || 0,
    project_share: Math.max(0, Math.min(1, (+$('#p-share').value || 0) / 100)), start_date: start, end_date: end, access_level: access };
  const isNew = ui.person === 'new', old = isNew ? null : P(ui.person);
  const same = (k, a, b) => k === 'weekly_hours' || k === 'project_share' ? Math.abs((+a || 0) - (+b || 0)) < 1e-9 : (a ?? '') === (b ?? '');
  const changed = PF.filter(([k]) => isNew || !same(k, old[k], row[k]));
  if (!changed.length) { toast('Nothing was changed'); ui.mode = 'view'; render(); return; }
  const has = k => changed.some(c => c[0] === k), fx = [];
  if (!isNew) {
    if (has('weekly_hours') || has('project_share')) fx.push('Capacity, the hours expected in each half-month and the cost per hour are recalculated.');
    if (has('start_date') || has('end_date')) fx.push('This changes which half-months they are asked to log and when they count for capacity.');
    if (has('team_id')) fx.push('Their team is what other people see next to their name.');
    if (has('role_id')) fx.push('New quotes price this person at the new role\u2019s client rate. Signed quotes keep their price.');
    if (has('access_level')) fx.push('This changes what they can see and do the next time they load the app.');
    if (has('email')) fx.push('They must sign in with this Google account from now on.');
  } else fx.push(access === 'none' ? 'They will not be able to sign in.' : 'They will be able to sign in with this Google account as ' + LEVELS[access] + '.');
  const lines = changed.map(([k, l, f]) => isNew ? `<span>${l}</span><b>${esc(f(row[k]))}</b>` : `<span>${l}</span><s>${esc(f(old[k]))}</s><b>${esc(f(row[k]))}</b>`);
  ask(isNew ? 'Add ' + esc(name) + '?' : 'Save these changes to ' + esc(old.name) + '?', lines, fx.join(' '), isNew ? 'Yes, add' : 'Yes, save', async () => {
    const { role_id, ...prow } = row; // the role is saved apart, in the admin-only table
    const q = isNew ? sb.from('people').insert(prow).select('id').single() : sb.from('people').update(prow).eq('id', ui.person).select('id').single();
    const { data, error } = await q;
    if (error) { fail(/people_email_key/.test(error.message) ? 'That email is already on the list' : 'Could not save', error); return; }
    if (isNew ? role_id : has('role_id')) {
      const rq = role_id ? sb.from('person_roles').upsert({ id: data.id, role_id, updated_at: new Date().toISOString() }) : sb.from('person_roles').delete().eq('id', data.id);
      const rr = await rq; if (rr.error) { fail('The person was saved, but not their role', rr.error); }
    }
    ui.person = data.id; ui.mode = 'view'; toast(isNew ? 'Person added' : 'Changes saved'); await loadTeam(); render();
  });
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'TR' && e.target.closest('a,input,select,textarea,button,label')) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'signin') {
    try { if (location.hash && !location.hash.includes('access_token')) sessionStorage.setItem('after-signin', location.hash); } catch (e) { /* storage blocked: they land on Home */ }
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: v === 'any' ? { prompt: 'select_account' } : { hd: 'metaculus.com', prompt: 'select_account' } } }); // 'any' is for the test user; the database still only lets in addresses on the Team page
    if (error) fail('Could not start sign-in', error);
  }
  else if (a === 'theme') { setTheme(THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length]); const b = document.querySelector('[data-act="theme"]'); if (b) b.outerHTML = themeBtn(); }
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
    const row = { person_id: v, effective_from: from, salary: num($('#cc-sal').value), benefits: num($('#cc-ben').value), other: num($('#cc-oth').value) };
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
  else if (a === 'tu-proj') { if (tu.projects.has(v)) tu.projects.delete(v); else tu.projects.add(v); tu.level = $('#tu-level').value; render(); }
  else if (a === 'tu-save') { tu.level = $('#tu-level').value; await saveTest(); }
  else if (a === 'tu-create') {
    const email = ($('#tu-email').value || '').trim().toLowerCase(), level = $('#tu-level').value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Enter the Google address it will sign in with'); $('#tu-email').focus(); return; }
    if (db.people.some(p => (p.email || '').toLowerCase() === email)) { toast('That address already belongs to someone on the team'); return; }
    const { error } = await sb.from('people').insert({ name: 'Test user', email, kind: 'Employee', weekly_hours: 40, project_share: 0.8, access_level: level, is_test: true });
    if (error) return fail(/people_email_key/.test(error.message) ? 'That email is already on the list' : 'Could not create the test user', error);
    toast('Test user created'); tu = null; await loadTeam(); render();
  }
  else if (a === 'tu-remove') {
    ask('Remove the test user?', [`<span>Sign-in</span><b>${esc(db.test.email || '')}</b>`], 'It can no longer sign in. If it has saved time logs or other records, it is switched to No access instead, and those records stay.', 'Yes, remove', async () => {
      const { error } = await sb.from('people').delete().eq('id', db.test.id);
      if (error) { const off = await sb.from('people').update({ access_level: 'none' }).eq('id', db.test.id); if (off.error) return fail('Could not remove the test user', off.error); toast('It has records, so it was switched to No access'); }
      else toast('Test user removed');
      tu = null; await loadTeam(); render(); });
  }
  else if (a === 'team-add') { teamEdit = teamEdit === 'new' ? null : 'new'; render(); const f = $('#team-name'); if (f && f.focus) f.focus(); }
  else if (a === 'team-edit') { teamEdit = v; render(); const f = $('#team-name'); if (f && f.focus) f.focus(); }
  else if (a === 'team-cancel') { teamEdit = null; render(); }
  else if (a === 'team-save') await saveTeam();
  else if (a === 'team-active') {
    const t = TM(v); if (!t) return; const was = t.active, n = db.people.filter(p => p.team_id === v).length;
    const { error } = await sb.from('teams').update({ active: !was }).eq('id', v); if (error) return fail('Could not change the team', error);
    toast(was ? 'Team deactivated' + (n ? '. The ' + n + (n === 1 ? ' person' : ' people') + ' in it keep it' : '') : 'Team reactivated'); await loadTeam(); render();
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
  const name = ($('#role-name').value || '').trim(), raw = $('#role-rate').value, rate = Math.max(0, num(raw));
  if (!name) { toast('A role needs a name'); $('#role-name').focus(); return; }
  const dup = e => fail(/roles_name_key/.test(e.message) ? 'Another role already has that name' : 'Could not save the role', e);
  let id = roleEdit;
  if (id === 'new') { const { data, error } = await sb.from('roles').insert({ name }).select('id').single(); if (error) return dup(error); id = data.id; }
  else { const { error } = await sb.from('roles').update({ name }).eq('id', id); if (error) return dup(error); }
  if (raw !== '' || db.rates[id] != null) { const { error } = await sb.from('role_rates').upsert({ role_id: id, client_rate: rate, updated_at: new Date().toISOString() }); if (error) return fail('The role was saved, but not its rate', error); }
  toast(roleEdit === 'new' ? 'Role added' : 'Role saved'); roleEdit = null; await loadTeam(); render();
}
document.addEventListener('keydown', e => { if (!teamEdit || !e.target.closest || !e.target.closest('#teams-panel')) return; if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveTeam(); } else if (e.key === 'Escape') { teamEdit = null; render(); } });
document.addEventListener('keydown', e => { if (!roleEdit || !e.target.closest || !e.target.closest('#roles-panel')) return; if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveRole(); } else if (e.key === 'Escape') { roleEdit = null; render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('tr.click')) e.target.click(); });
document.addEventListener('change', e => { if (e.target.id === 'tu-level' && tu && db.test) { tu.level = e.target.value; render(); } }); // so Save lights up as soon as the level differs
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#ask')) { e.stopPropagation(); closeAsk(); } }, true);
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { session = null; me = null; } });

// Shared with the page modules (quotes.js and the ones that follow).
// A project ticked for the test user counts as the test user's own, as if it coordinated it.
const testMine = id => !!me && (db.tproj || []).some(x => x.person_id === me.id && x.project_id === id);
// Money fields: typed as plain text, shown as currency ($12,500) once you leave the field. num() reads them back, with or without the formatting.
const num = v => { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; };
const mval = v => v === '' || v == null || isNaN(+v) ? '' : '$' + (+v).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(+v) ? 0 : 2, maximumFractionDigits: 2 });
// a money field shows plain digits while it is being typed in, and currency once you leave it
document.addEventListener('focusin', e => { const t = e.target; if (t && t.dataset && t.dataset.money !== undefined && !t.disabled && t.value.trim() !== '') { const n = num(t.value); t.value = n ? String(n) : ''; t.select(); } });
document.addEventListener('focusout', e => { const t = e.target; if (t && t.dataset && t.dataset.money !== undefined && t.value.trim() !== '') t.value = mval(Math.max(0, num(t.value))); });
const Hub = window.Hub = { num, mval, fold, foldSync, testMine, sb, $, esc, money, pct, MON, dlabel, usd, parseUS, today, toast, fail, WK, LEVELS, db, R, TM, P, ask, avail, activeOn, isAdmin, seesAll, timeOnly, render,
  get me() { return me; }, pages: {}, guard: null, data: null,
  reloadAll: async () => { // settings first (other pages read them while loading), then every other page at the same time instead of one after another
    const P = Hub.pages; if (P.settings && P.settings.load) await P.settings.load();
    await Promise.all(Object.entries(P).filter(([k, p]) => k !== 'settings' && p.load && (!timeOnly() || k === 'time')).map(([, p]) => p.load())); }, go: h => { if (location.hash === '#' + h) render(); else location.hash = h; } };
import('./vsrates.js').then(() => import('./rows.js')).then(() => import('./holidays.js')).then(() => import('./settings.js')).then(() => import('./quotes.js')).then(() => import('./pipeline.js')).then(() => import('./projects.js')).then(() => import('./deliveries.js')).then(() => import('./clients.js')).then(() => import('./programmes.js')).then(() => import('./planning.js')).then(() => import('./time.js')).then(() => import('./teamtime.js')).then(() => import('./reports.js')).then(() => import('./home.js')).then(start).catch(e => { console.error(e); $('#app').innerHTML = '<p class="err">The app could not start. Reload the page.</p>'; });
