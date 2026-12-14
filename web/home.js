// Home: what is late, where your time log stands, what is coming up, the projects you are on (one line), where your own time went (shares only), and shortcuts.
// It repeats nothing from the other pages (no money, no hours figures): every line links to where the detail is.
const H = window.Hub, { esc, today } = H;

const sd = iso => H.MON[+iso.slice(5, 7) - 1] + ' ' + (+iso.slice(8)); // "Dec 7"
const plural = (n, one, many) => n === 1 ? one : many;
const OPEN = new Set(['quote', 'active']);

function late() { // the Late panel: overdue deliverables (mine by name, the rest as a count) and, for admins, people behind on time logs. Always shown, so the page keeps its shape
  const D = H.deliv, me = H.me, ps = H.data.projects || [], out = [];
  if (D) {
    const all = D.list().filter(d => D.isLate(d) && ps.some(p => p.id === d.project_id)).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));
    const mine = all.filter(d => d.responsible_id === me.id);
    mine.slice(0, 3).forEach(d => out.push(['project-' + d.project_id, d.name + ' · ' + ps.find(p => p.id === d.project_id).name + ' · was due ' + sd(d.due_date)]));
    if (mine.length > 3) out.push(['deliveries', 'and ' + (mine.length - 3) + ' more', 'mine']);
    // everyone's late items for owners (their own projects) and admins, without repeating the ones listed above
    const n = all.filter(d => d.responsible_id !== me.id && (H.seesAll() || (ps.find(p => p.id === d.project_id) || {}).owner_id === me.id)).length;
    if (n) out.push(['deliveries', n + ' ' + (mine.length ? 'other ' : '') + plural(n, 'deliverable is', 'deliverables are') + ' late', 'late']);
  }
  if (H.seesAll()) { const n = H.pages.teamtime && H.pages.teamtime.lateCount ? H.pages.teamtime.lateCount() : 0; if (n) out.push(['teamtime', n + ' ' + plural(n, 'person is', 'people are') + ' late with time logs']); }
  const body = out.length ? `<ul class="h-lines">${out.map(([h, t, f]) => `<li><a class="lnk" href="#${h}"${f ? ` data-act="h-deliv" data-v="${f}"` : ''}>${esc(t)}</a></li>`).join('')}</ul>` : '<p class="sub" style="margin:0">Nothing is late.</p>';
  return `<div class="panel ${out.length ? 'bad' : 'good'}" id="h-late"><div class="hd"><h2>Late</h2></div><div class="bd">${body}</div></div>`;
}

function attention() { // how many of the projects I own are on watch or at risk (money viewers only)
  if (H.me.access_level === 'coord') return 0; const ov = H.proj ? H.proj.ov() : {};
  return (H.data.projects || []).filter(p => p.owner_id === H.me.id && OPEN.has(p.stage) && ov[p.id] && (ov[p.id].health === 'watch' || ov[p.id].health === 'risk')).length;
}

function timeLine(x, open) { // one line for one period: its label and where it stands
  const st = x.logged ? '<span class="pill ok">Logged</span>' : x.late ? `<span class="pill risk">Late, was due ${sd(x.due)}</span>` : `<span class="pill">${open ? 'Open' : 'Not logged'}, due ${sd(x.due)}</span>`;
  return `<li><span class="h-per">${esc(x.label)}</span>${st}</li>`;
}

function mine() { // open projects the person owns, coordinates or logged time to lately
  const me = H.me, D = H.data, st = H.pages.time.status && H.pages.time.status(), recent = st ? st.recentProjects : new Set();
  const role = p => p.owner_id === me.id ? 'Owner' : (D.coords || []).some(c => c.project_id === p.id && c.person_id === me.id) || H.testMine(p.id) ? 'Coordinator' : recent.has(p.id) ? 'Logged time' : null;
  return (D.projects || []).filter(p => OPEN.has(p.stage)).map(p => ({ p, role: role(p) })).filter(r => r.role);
}

function coming() { // the next 4 undelivered deliverables with a date that are mine, or on a project I own or coordinate
  const me = H.me, D = H.data, T = today(), ps = D.projects || [];
  const items = !H.deliv ? [] : H.deliv.list().filter(d => !d.delivered_on && d.due_date && d.due_date >= T).map(d => ({ d, p: ps.find(x => x.id === d.project_id) }))
    .filter(({ d, p }) => p && (d.responsible_id === me.id || p.owner_id === me.id || H.testMine(p.id) || (D.coords || []).some(c => c.project_id === p.id && c.person_id === me.id)))
    .sort((a, b) => a.d.due_date.localeCompare(b.d.due_date) || a.d.name.localeCompare(b.d.name)).slice(0, 4);
  const r = H.deliv && me.access_level !== 'coord' ? H.deliv.readyCount() : 0; // instalments whose deliverable is delivered and that are not invoiced yet
  const ready = r ? `<li><a class="lnk" href="#deliveries" data-act="h-deliv" data-v="ready">${r} ${plural(r, 'instalment is', 'instalments are')} ready to invoice</a></li>` : '';
  return `<div class="panel ${items.length || r ? 'warn' : 'good'}" id="h-coming"><div class="hd"><h2>Coming up</h2></div><div class="bd stack" style="gap:10px">${!items.length && !r ? '<p class="sub" style="margin:0">Nothing due soon.</p>' : ''}<ul class="h-lines">${ready}${items.map(({ d, p }) => `<li><a class="lnk" href="#project-${p.id}">${esc(d.name)} · ${esc(p.name)} · due ${sd(d.due_date)}</a></li>`).join('')}</ul>
    <a class="lnk" href="#deliveries" data-act="h-deliv" data-v="open">See all deliveries</a></div></div>`;
}

function summary(ps) { // one sentence: how many active projects, in which roles, plus open quotes
  const act = ps.filter(r => r.p.stage === 'active'), q = ps.length - act.length, n = role => act.filter(r => r.role === role).length;
  const parts = [[n('Owner'), 'owner of '], [n('Coordinator'), 'coordinator of '], [n('Logged time'), 'logging time to ']].filter(x => x[0]).map(x => x[1] + x[0]);
  const quotes = q ? `Plus ${q} open ${plural(q, 'quote', 'quotes')}.` : '';
  if (!act.length && !q) return 'You are not on any open project.';
  if (!act.length) return `You are not on any active project. ${quotes}`;
  return `You are on <b>${act.length} active ${plural(act.length, 'project', 'projects')}</b>: ${parts.join(', ')}.${quotes ? ' ' + quotes : ''}`;
}

/* ---------- where my time went: own logged time, last 12 closed half-months ---------- */
const W = { cats: [], entries: [] };
const range = () => { const c = H.period.pi(today()); return [H.period.pOf(c - 12), H.period.pOf(c)]; }; // from (inclusive) to (exclusive: the open period)
async function load() {
  if (!H.me) return;
  const res = await Promise.all([
    H.sb.from('time_categories').select('*'),
    H.sb.from('time_entries').select('project_id,category_id,period_start,hours').eq('person_id', H.me.id).gte('period_start', range()[0])]);
  for (const r of res) if (r.error) { H.fail('Could not load your time', r.error); return; }
  W.cats = res[0].data || []; W.entries = res[1].data || [];
}
const SEGS = [['client', 'Client work', 'var(--accent)'], ['internal', 'Internal and misc. projects', 'var(--good)'], ['general', 'General work', 'var(--warn)'], ['off', 'Time off', 'var(--muted)']]; // the My time page's palette, in its order
const pc = x => { const r = Math.round(x * 100); return x > 0 && !r ? '<1%' : r + '%'; };
function clientOf(p) { // who the client is for the viewer: a readable client, else the programme, else the project
  const D = H.data, g = p.programme_id && (D.programmes || []).find(x => x.id === p.programme_id);
  for (const id of g ? [g.client_id, p.client_id] : [p.client_id]) { const c = id && (D.clients || []).find(x => x.id === id); if (c) return { key: 'c:' + c.id, name: c.name }; }
  return g ? { key: 'g:' + g.id, name: g.name } : { key: 'p:' + p.id, name: p.name };
}
function went() {
  const [from, to] = range(), D = H.data, tot = { client: 0, internal: 0, general: 0, off: 0 }, cl = new Map(); let stray = 0;
  for (const e of W.entries) {
    const h = +e.hours || 0; if (h <= 0 || e.period_start < from || e.period_start >= to) continue;
    if (e.project_id) {
      const p = (D.projects || []).find(x => x.id === e.project_id);
      if (p && p.type === 'internal') tot.internal += h;
      else { tot.client += h; if (!p) stray += h; else { const c = clientOf(p), x = cl.get(c.key) || { name: c.name, h: 0 }; x.h += h; cl.set(c.key, x); } }
    } else { const c = W.cats.find(x => x.id === e.category_id); tot[c && c.type === 'time_off' ? 'off' : 'general'] += h; }
  }
  const all = tot.client + tot.internal + tot.general + tot.off;
  const hd = '<div class="hd"><h2>Where my time went</h2><span class="note">Last 6 months, from your time logs</span></div>';
  if (!all) return `<div class="panel" id="h-went">${hd}<div class="bd"><p class="sub" style="margin:0">Nothing logged in the last 6 months yet.</p></div></div>`;
  const segs = SEGS.filter(([k]) => tot[k] > 0);
  const rows = [...cl.values()].sort((a, b) => b.h - a.h || a.name.localeCompare(b.name)), top = rows.slice(0, 5), rest = rows.slice(5).reduce((x, y) => x + y.h, 0) + stray;
  if (rest > 0) top.push({ name: 'Other clients', h: rest });
  return `<div class="panel" id="h-went">${hd}<div class="bd stack" style="gap:14px">
    <div class="t-bar" role="img" aria-label="${esc(segs.map(([k, l]) => l + ' ' + pc(tot[k] / all)).join(', '))}">${segs.map(([k, l, col]) => `<i class="t-seg" style="width:${tot[k] / all * 100}%;background:${col}" title="${esc(l + ': ' + pc(tot[k] / all))}"></i>`).join('')}</div>
    <div class="legend">${segs.map(([k, l, col]) => `<span><i style="background:${col}"></i>${esc(l)} ${esc(pc(tot[k] / all))}</span>`).join('')}</div>
    ${top.length ? `<div class="stack" style="gap:8px"><div class="h-sub">Client work by client</div>${top.map(x => `<div class="t-brow h-cl"><span class="h-cn" title="${esc(x.name)}">${esc(x.name)}</span><div class="t-bar"><i class="t-seg" style="width:${x.h / all * 100}%;background:${SEGS[0][2]}"></i></div><span class="note">${esc(pc(x.h / all))}</span></div>`).join('')}</div>` : ''}
  </div></div>`;
}

function shortcuts() {
  const s = [['#time', 'Log time'], ['#projects', 'Projects'], ['#deliveries', 'Deliveries'], ['#quotes', 'Start a new quote', 'q-new'], ['#schedule', 'Schedule'], ['#capacity', 'Capacity']];
  if (H.seesAll()) s.push(['#teamtime', 'Team time'], ['#reports', 'Reports']);
  if (H.isAdmin()) s.push(['#team', 'Team'], ['#settings', 'Settings']);
  return s.map(([h, l, act]) => `<a href="${h}"${act ? ` data-act="${act}"` : ''}>${l}</a>`).join('');
}

function view() {
  const me = H.me, st = H.pages.time.status && H.pages.time.status(), ps = mine(), first = (me.name || '').trim().split(/\s+/)[0] || 'there', att = attention();
  const time = !st ? '<p class="sub" style="margin:0">Time tracking has not started for you yet.</p>'
    : `<ul class="h-lines">${st.toLog.length ? st.toLog.slice(0, 5).map(x => timeLine(x, false)).join('') + (st.toLog.length > 5 ? `<li><a class="lnk" href="#time">and ${st.toLog.length - 5} more to log</a></li>` : '')
        : st.last ? timeLine(st.last, false) : ''}${timeLine(st.current, true)}</ul>`; // every closed period still to log (oldest first), else the last one as logged, then the open one
  return `<div><h1>Hello, ${esc(first)}</h1><p class="sub">${esc(H.dlabel(today()))}${st ? ' · ' + esc(st.current.label) : ''}</p></div>
  <div class="h-cols">
  ${coming()}
  ${late()}
  <div class="panel ${!st ? '' : st.late.length ? 'bad' : st.toLog.length ? 'warn' : 'good'}"><div class="hd"><h2>Time</h2><button class="primary sm" data-act="h-go" data-v="time">Log time</button></div><div class="bd">${time}</div></div>
  ${went()}
  <div class="panel"><div class="hd"><h2>Shortcuts</h2></div><div class="bd"><div class="chips">${shortcuts()}</div></div></div>
  <div class="panel ${att ? 'warn' : ''}"><div class="hd"><h2>My projects</h2></div><div class="bd stack" style="gap:8px"><p style="margin:0">${summary(ps)}${att ? ` <b>${att}</b> ${plural(att, 'needs', 'need')} attention.` : ''}</p><a class="lnk" href="#projects" data-act="h-mine">See my projects</a></div></div>
  </div>`;
}

H.pages.home = { load, view };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act^="h-"]'); if (!t || !H.me) return;
  if (t.dataset.act === 'h-go') H.go(t.dataset.v);
  else if (t.dataset.act === 'h-mine') H.proj.setFilter('mine'); // the link itself then opens #projects
  else if (t.dataset.act === 'h-deliv') H.deliv.setFilter(t.dataset.v); // the link itself then opens #deliveries on that filter
});
