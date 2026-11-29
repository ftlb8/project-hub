// Home: what needs you, where your time log stands, the projects you are on, and shortcuts.
// It repeats nothing from the other pages (no money, hours or bars): every line links to where the detail is.
const H = window.Hub, { esc, today } = H;

const sd = iso => H.MON[+iso.slice(5, 7) - 1] + ' ' + (+iso.slice(8)); // "Dec 7"
const plural = (n, one, many) => n === 1 ? one : many;
const OPEN = new Set(['quote', 'active']);

function needs() { // [href, text] lines; empty when nothing applies
  const out = [], st = H.pages.time.status && H.pages.time.status(), lvl = H.me.access_level, ov = H.proj ? H.proj.ov() : {};
  if (st) {
    if (st.late.length) { st.late.slice(0, 3).forEach(p => out.push(['time', 'Your time log for ' + p.label + ' is late'])); if (st.late.length > 3) out.push(['time', 'and ' + (st.late.length - 3) + ' more']); }
    else if (st.toLog.length) out.push(['time', 'Log your time for ' + st.toLog[0].label + ' by ' + sd(st.toLog[0].due)]);
  }
  if (lvl !== 'coord') {
    const n = (H.data.projects || []).filter(p => p.owner_id === H.me.id && OPEN.has(p.stage) && ov[p.id] && (ov[p.id].health === 'watch' || ov[p.id].health === 'risk')).length;
    if (n) out.push(['projects', n + ' of your projects ' + plural(n, 'needs', 'need') + ' attention']);
  }
  if (H.seesAll()) {
    const late = H.pages.teamtime && H.pages.teamtime.lateCount ? H.pages.teamtime.lateCount() : 0, q = (H.data.projects || []).filter(p => p.stage === 'quote').length;
    if (late) out.push(['teamtime', late + ' ' + plural(late, 'person is', 'people are') + ' late with time logs']);
    if (q) out.push(['quotes', q + ' open ' + plural(q, 'quote', 'quotes') + ' awaiting a decision']);
  }
  return out;
}

function timeLine(x, open) { // one line for one period: its label and where it stands
  const st = x.logged ? '<span class="pill ok">Logged</span>' : x.late ? `<span class="pill risk">Late, was due ${sd(x.due)}</span>` : `<span class="pill">${open ? 'Open' : 'Not logged'}, due ${sd(x.due)}</span>`;
  return `<li><span class="h-per">${esc(x.label)}</span>${st}</li>`;
}

function mine() { // projects the person owns, coordinates or logged time to lately, open ones only
  const me = H.me, D = H.data, ov = H.proj ? H.proj.ov() : {}, st = H.pages.time.status && H.pages.time.status(), recent = st ? st.recentProjects : new Set();
  const role = p => p.owner_id === me.id ? 'Owner' : (D.coords || []).some(c => c.project_id === p.id && c.person_id === me.id) ? 'Coordinator' : recent.has(p.id) ? 'Logged time' : null;
  return (D.projects || []).filter(p => OPEN.has(p.stage)).map(p => ({ p, role: role(p) })).filter(r => r.role)
    .sort((a, b) => (a.p.stage === 'active' ? 0 : 1) - (b.p.stage === 'active' ? 0 : 1) || a.p.name.localeCompare(b.p.name))
    .map(r => { const g = (D.programmes || []).find(x => x.id === r.p.programme_id), c = (D.clients || []).find(x => x.id === r.p.client_id);
      return { ...r, sub: g ? g.name : r.p.type !== 'internal' && c ? c.name : '', link: !!ov[r.p.id] }; });
}

function shortcuts() {
  const s = [['#time', 'Log time'], ['#projects', 'Projects'], ['#quotes', 'Start a new quote', 'q-new'], ['#schedule', 'Schedule'], ['#capacity', 'Capacity']];
  if (H.seesAll()) s.push(['#teamtime', 'Team time'], ['#reports', 'Reports']);
  if (H.isAdmin()) s.push(['#team', 'Team'], ['#settings', 'Settings']);
  return s.map(([h, l, act]) => `<a href="${h}"${act ? ` data-act="${act}"` : ''}>${l}</a>`).join('');
}

function view() {
  const me = H.me, st = H.pages.time.status && H.pages.time.status(), n = needs(), ps = mine(), first = (me.name || '').trim().split(/\s+/)[0] || 'there';
  const block = n.length ? `<div class="kblock act"><span>Needs you</span><ul class="h-list">${n.map(([h, t]) => `<li><a href="#${h}">${esc(t)}</a></li>`).join('')}</ul></div>`
    : `<div class="panel"><div class="bd"><p class="sub" style="margin:0">Nothing needs you right now.</p></div></div>`;
  const time = !st ? '<p class="sub" style="margin:0">Time tracking has not started for you yet.</p>'
    : `<ul class="h-lines">${st.last ? timeLine(st.last, false) : ''}${timeLine(st.current, true)}</ul>`;
  return `<div><h1>Hello, ${esc(first)}</h1><p class="sub">${esc(H.dlabel(today()))}${st ? ' · ' + esc(st.current.label) : ''}</p></div>
  ${block}
  <div class="panel"><div class="hd"><h2>Time</h2><button class="primary" data-act="h-go" data-v="time">Log time</button></div><div class="bd">${time}</div></div>
  <div class="panel"><div class="hd"><h2>My projects</h2></div>${ps.length ? `<div class="scroll"><table class="h-proj"><thead><tr><th>Project</th><th>Role</th><th>Stage</th></tr></thead><tbody>
    ${ps.map(({ p, role, sub, link }) => `<tr><td class="name">${link ? `<a class="lnk" href="#project-${esc(p.id)}">${esc(p.name)}</a>` : `<b>${esc(p.name)}</b>`}${sub ? `<small>${esc(sub)}</small>` : ''}</td>
      <td>${role}</td><td><span class="pill ${H.proj.pillCls(p)}">${esc(H.proj.stageName(p))}</span></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="bd"><p class="sub" style="margin:0">You do not own, coordinate or log time to an open quote or active project yet.</p></div>'}</div>
  <div class="panel"><div class="hd"><h2>Shortcuts</h2></div><div class="bd"><div class="chips">${shortcuts()}</div></div></div>`;
}

H.pages.home = { view };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act="h-go"]'); if (t && H.me) H.go(t.dataset.v);
});
