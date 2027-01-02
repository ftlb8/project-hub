// Schedule and Capacity. Everyone on the people list sees every project's dates and hours here, with no money.
const H = window.Hub, { sb, $, esc, pct, MON, dlabel, today, fail } = H;

let act = {}, incQuotes = true, capMode = 'sent', capStart = null, open = {};
const P = () => H.period;
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const capCls = t => t > 1 ? 'l3' : t > .8 ? 'l2' : t >= .3 ? 'l1' : 'l0';
const nowP = () => P().pOf(P().pi(today()));
const span = (from, n) => { const o = []; for (let i = 0; i < n; i++) o.push(P().pOf(from + i)); return o; };
const periodsOf = p => { const a = P().pi(p.start_date), b = P().pi(p.end_date), o = []; for (let n = a; n <= b && o.length < 240; n++) o.push(P().pOf(n)); return o; };
const mine = p => !!H.proj.ov()[p.id];
const cname = p => p.type === 'internal' ? 'Internal and misc.' : (H.data.clients.find(c => c.id === p.client_id) || {}).name || 'Client to be confirmed';
const live = () => H.data.projects.filter(p => p.stage === 'active' || (incQuotes && p.stage === 'quote'));

async function load() {
  const { data, error } = await H.readAll(() => sb.from('actual_hours').select('person_id,period_start,hours'), ['project_id', 'person_id', 'period_start']); if (error) { fail('Could not load hours worked', error); return; }
  act = {}; for (const r of data) { const k = r.person_id + '|' + r.period_start; act[k] = (act[k] || 0) + +r.hours; }
}

/* ---------- Schedule ---------- */
function viewSchedule() {
  const X = H.proj, now = nowP(), a0 = P().pi(today()) - 4, per = span(a0 - (((a0 % 2) + 2) % 2), 30);
  const list = live().filter(p => { const pp = periodsOf(p); return pp.length && pp[pp.length - 1] >= per[0] && pp[0] <= per[per.length - 1]; });
  const groups = [...H.data.clients.map(c => ({ id: c.id, name: c.name, ps: list.filter(p => p.type !== 'internal' && p.client_id === c.id) })), { id: '', name: 'Internal and misc.', ps: list.filter(p => p.type === 'internal') }].filter(g => g.ps.length);
  const cc = s => (s.slice(8) === '01' ? 'm1 ' : '') + (s === now ? 'now' : '');
  const months = per.filter(s => s.slice(8) === '01').map(s => `<th class="mo ${s.slice(0, 7) === now.slice(0, 7) ? 'now' : ''}" colspan="2">${MON[+s.slice(5, 7) - 1]} '${s.slice(2, 4)}</th>`).join('');
  const row = p => { const pp = periodsOf(p), k = p.type === 'internal' ? 'internal' : p.stage === 'quote' ? 'bid' : 'active';
    return `<tr ${mine(p) ? `class="click" data-act="p-open" data-v="${p.id}" tabindex="0"` : ''}><td class="name"><b>${esc(p.name)}</b><small>${X.stageName(p)} · ${dlabel(p.start_date)} to ${dlabel(p.end_date)}</small></td>${per.map(s => `<td class="g ${cc(s)}">${pp.includes(s) ? `<i class="${k} ${s === pp[0] ? 'first' : ''} ${s === pp[pp.length - 1] ? 'last' : ''}"></i>` : ''}</td>`).join('')}</tr>`; };
  const count = f => per.map(s => list.filter(p => f(p) && periodsOf(p).includes(s)).length), nA = count(p => p.stage === 'active'), nB = count(() => true), mx = Math.max(1, ...nB);
  const crow = (l, arr) => `<tr class="total"><td>${l}</td>${arr.map((n, i) => `<td class="g ${cc(per[i])} ${n >= mx && n > 2 ? 'l2' : ''}"><b>${n || '<span class="mut">·</span>'}</b></td>`).join('')}</tr>`;
  return `<div class="row spread"><div><h1>Schedule</h1><p class="sub">When each project runs, grouped by client. Use it to spot crowded and quiet periods before committing to a new quote.</p></div>
    <button data-act="pl-quotes" aria-pressed="${incQuotes}">Include open quotes</button></div>
  <div class="panel"><div class="hd"><div class="legend"><span><i style="background:var(--accent)"></i>Active</span><span><i style="background:var(--accent-soft);border-block:2px dashed var(--accent)"></i>Open quote</span><span><i style="background:var(--muted)"></i>Internal and misc.</span><span><i style="background:var(--sunk);border:1px solid var(--line)"></i>Current half-month</span></div></div>
    <div class="scroll"><table class="gantt stick"><thead><tr><th>Project</th>${months}</tr></thead><tbody>
    ${groups.map(g => `<tr class="grp"><td colspan="${per.length + 1}">${g.id && g.ps.some(mine) ? `<a class="lnk" href="#client-${g.id}">${esc(g.name)}</a>` : esc(g.name)}</td></tr>${g.ps.map(row).join('')}`).join('') || `<tr><td colspan="${per.length + 1}" class="mut">No active projects${incQuotes ? ' or open quotes' : ''} in this window.</td></tr>`}
    ${list.length ? crow('Active projects', nA) + (incQuotes ? crow('With open quotes', nB) : '') : ''}</tbody></table></div></div>
  <p class="note">Each column is a half-month: the 1st to the 15th, then the 16th to the end of the month. Completed and lost projects are left out because this view is for planning. ${H.seesAll() ? '' : 'You can open the projects you own or coordinate; the others are shown for planning only.'}</p>`;
}

/* ---------- Capacity ---------- */
const MODES = [['none', 'Active only', []], ['likely', '+ Likely', ['likely']], ['sent', '+ Sent and Likely', ['sent', 'likely']], ['all', 'All open quotes', ['sent', 'likely', 'draft', 'hold']]];
function openQuotes(inc) { // which open quotes are in the table above, and which are left out
  const Q = H.quote, list = H.data.projects.filter(p => p.stage === 'quote').sort((a, b) => Q.KEYS.indexOf(Q.stageOf(a)) - Q.KEYS.indexOf(Q.stageOf(b)) || a.name.localeCompare(b.name)), n = list.filter(p => inc.includes(Q.stageOf(p))).length;
  return `<div class="panel"><div class="hd"><h2>Open quotes</h2><span class="cnt">${n} of ${list.length} counted</span></div><div class="scroll"><table class="tcl"><thead><tr><th>Quote</th><th>Stage</th><th>Dates</th><th>In the table above</th><th class="n">Hours</th></tr></thead><tbody>
    ${list.map(p => `<tr><td class="name">${mine(p) ? `<a class="lnk" href="#project-${p.id}">${esc(p.name)}</a>` : `<b>${esc(p.name)}</b>`}<small>${esc(cname(p))}</small></td><td>${mine(p) ? Q.menu(p) : Q.pill(p)}</td><td>${dlabel(p.start_date)} to ${dlabel(p.end_date)}${Q.assumed(p)}</td><td>${inc.includes(Q.stageOf(p)) ? '<b>Counted</b>' : '<span class="mut">Left out</span>'}</td><td class="n">${Math.round(Q.hoursOf(p)).toLocaleString('en-US')} h</td></tr>`).join('') || '<tr><td colspan="5" class="mut">No open quotes.</td></tr>'}</tbody></table></div></div>`;
}
function viewCapacity() {
  const X = H.proj, T = today(); if (capStart == null) capStart = P().pi(T) - 2;
  const per = span(capStart, 12), inc = MODES.find(x => x[0] === capMode)[2], qs = Object.fromEntries(H.data.projects.filter(p => p.stage === 'quote').map(p => [p.id, H.quote.stageOf(p)])),
    cap = H.data.cap.filter(c => c.stage === 'active' || (c.stage === 'quote' && inc.includes(qs[c.project_id])));
  const hoursOf = (pid, d, stage) => sum(cap.filter(c => c.person_id === pid && c.period_start === d && (!stage || c.stage === stage)), c => +c.hours);
  const people = H.db.people.filter(pe => (!pe.end_date || pe.end_date >= per[0]) && (!pe.start_date || pe.start_date <= P().endP(per[11])) && (pe.project_share > 0 || cap.some(c => c.person_id === pe.id)));
  const sub = pe => { const ids = [...new Set(cap.filter(c => c.person_id === pe.id && per.includes(c.period_start)).map(c => c.project_id))];
    return ids.map(id => { const p = H.data.projects.find(x => x.id === id); if (!p) return '';
      return `<tr class="subrow"><td class="name" style="padding-left:34px">${mine(p) ? `<a class="lnk" href="#project-${p.id}">${esc(p.name)}</a>` : `<b>${esc(p.name)}</b>`}<small>${X.stageName(p)} · ${esc(cname(p))}</small></td>${per.map(d => { const v = sum(cap.filter(c => c.person_id === pe.id && c.project_id === id && c.period_start === d), c => +c.hours); return `<td class="cap l0">${v ? Math.round(v) + ' h' : '–'}</td>`; }).join('')}</tr>`; }).join('')
      || `<tr class="subrow"><td colspan="${per.length + 1}" class="mut" style="padding-left:34px">No project hours in these periods.</td></tr>`; };
  const rows = people.map(pe => { const role = H.TM(pe.team_id), av = H.avail(pe); // the team, not the role: roles are for admins only
    return `<tr class="click" data-act="pl-open" data-v="${pe.id}" tabindex="0" aria-expanded="${!!open[pe.id]}"><td class="name"><b>${open[pe.id] ? '▾' : '▸'} ${esc(pe.name)}</b><small>${role ? esc(role.name) + ' · ' : ''}${+pe.weekly_hours} h/week, ${pct(pe.project_share)} for projects = ${Math.round(av)} h per half-month</small></td>${per.map(d => {
      if (!H.activeOn(pe, d) && !H.activeOn(pe, P().endP(d))) return '<td class="cap l0"><b>–</b></td>';
      const s = hoursOf(pe.id, d, 'active'), b = inc.length ? hoursOf(pe.id, d, 'quote') : 0, av = H.avail(pe, d), t = av ? (s + b) / av : 0, closed = P().endP(d) < T, worked = act[pe.id + '|' + d];
      return `<td class="cap ${capCls(t)} ${b > 0 ? 'hasbid' : ''}" data-h="${s + b}"><b>${av ? pct(t) : '–'}</b><small>${Math.round(s + b)} h${closed && worked != null ? ' · worked ' + Math.round(worked) : ''}</small></td>`; }).join('')}</tr>${open[pe.id] ? sub(pe) : ''}`; }).join('');
  const need = {}; cap.filter(c => !c.person_id && c.role_id).forEach(c => { need[c.role_id] = need[c.role_id] || {}; need[c.role_id][c.period_start] = (need[c.role_id][c.period_start] || 0) + +c.hours; });
  const un = Object.keys(need).filter(r => per.some(d => need[r][d])).map(r => `<tr><td class="name"><b>${esc((H.R(r) || {}).name || 'Role')}</b><small>No person decided yet</small></td>${per.map(d => `<td class="cap l0"><b>${need[r][d] ? Math.round(need[r][d]) + ' h' : '–'}</b></td>`).join('')}</tr>`).join('');
  const allOpen = people.length && people.every(pe => open[pe.id]);
  return `<div class="row spread"><div><h1>Capacity</h1><p class="sub">Hours planned on projects against the hours each person has for projects, by half-month.</p></div>
    <div class="row" style="gap:6px"><button data-act="pl-all" data-v="${allOpen ? '0' : '1'}">${allOpen ? 'Collapse all' : 'Expand all'}</button><button data-act="pl-move" data-v="-4">← Earlier</button><button data-act="pl-move" data-v="4">Later →</button></div></div>
  <div class="row"><span class="note">Quotes to include</span><div class="seg big" role="group" aria-label="Quotes to include">${MODES.map(x => `<button data-act="pl-mode" data-v="${x[0]}" aria-pressed="${capMode === x[0]}">${x[1]}</button>`).join('')}</div></div>
  <div class="panel"><div class="hd"><div class="legend"><span><i style="background:var(--sunk)"></i>Under 30%</span><span><i style="background:var(--good-soft)"></i>30–80%</span><span><i style="background:var(--warn-soft)"></i>80–100%</span><span><i style="background:var(--bad-soft)"></i>Over 100%</span><span><i style="box-shadow:inset 0 0 0 2px var(--accent)"></i>Includes a quote</span></div></div>
    <div class="scroll"><table class="stick fold" data-fold="capacity"><thead><tr><th>Person</th>${per.map(P().phead).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${per.length + 1}" class="mut">No one on the Team page yet.</td></tr>`}${un ? `<tr class="grp"><td colspan="${per.length + 1}">Work not yet assigned to a person</td></tr>${un}` : ''}</tbody></table></div></div>
  ${openQuotes(inc)}
  <p class="note">Select a person to see their hours project by project. The percentage is planned hours divided by the hours the person has for projects (weekly hours × their project share, less company holidays). Planned hours come from each project’s hours by half-month, including internal and misc. projects. Past half-months also show the hours worked, where they have been entered.</p>`;
}

H.pages.schedule = { load, view: viewSchedule };
H.pages.capacity = { view: viewCapacity };

document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'TR' && e.target.closest('a,input,select,textarea,button,label')) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'pl-quotes') { incQuotes = !incQuotes; H.render(); }
  else if (a === 'pl-mode') { capMode = v; H.render(); }
  else if (a === 'pl-move') { capStart += +v; H.render(); }
  else if (a === 'pl-open') { open[v] = !open[v]; H.render(); }
  else if (a === 'pl-all') { open = {}; if (v === '1') H.db.people.forEach(x => open[x.id] = true); H.render(); }
});
