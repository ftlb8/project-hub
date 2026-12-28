// The stages of a quote: the list and the board, the check before a quote is won, the reason when it is lost,
// reopening one, and the Won and lost page. The rules themselves are in the database; the screens only ask first.
const H = window.Hub, { sb, $, esc, money, pct, dlabel, usd, parseUS, today, toast, fail } = H;

const STAGE = { draft: ['Draft', 'Still being written'], sent: ['Sent', 'The client has it'], likely: ['Likely', 'We expect to win it'], hold: ['On hold', 'Paused by us or the client'] };
const KEYS = Object.keys(STAGE);
const COUNTED = ['sent', 'likely']; // these count in Capacity unless someone chooses otherwise there
const REASONS = { price: 'Price', timing: 'Timing', funding: 'No funding', no_reply: 'No reply', scope: 'Scope', competitor: 'Chose another provider', other: 'Other' };
const VIEW_KEY = 'hub.quotes.view';

let events = [], span = '12', drag = null, busy = false;
const D = () => H.data;
const M = () => H.me.access_level !== 'coord';
const sum = (a, f) => a.reduce((x, y) => x + (f(y) || 0), 0);
const hrs = n => Math.round(+n || 0).toLocaleString('en-US') + ' h';
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const find = id => D().projects.find(p => p.id === id);
const ovOf = p => (H.proj && H.proj.ov()[p.id]) || {};
const int = p => p.type === 'internal';
const cname = p => int(p) ? 'Internal and misc.' : (D().clients.find(c => c.id === p.client_id) || {}).name || 'Client to be confirmed';
const stageOf = p => p.quote_stage || 'draft';
const label = p => p.stage === 'quote' ? STAGE[stageOf(p)][0] : { active: 'Won', completed: 'Won', lost: int(p) ? 'Dropped' : 'Lost' }[p.stage];
const cls = p => 's-' + (p.stage === 'quote' ? stageOf(p) : p.stage === 'lost' ? 'lost' : 'active');
const priceOf = p => { if (int(p)) return null; const s = ovOf(p); if (s.price != null) return +s.price; const v = D().versions.find(x => x.project_id === p.id); return v && D().vmoney[v.id] != null ? +D().vmoney[v.id] : null; };
const hoursOf = p => { const s = ovOf(p); return s.hours != null ? +s.hours : sum(D().cap.filter(c => c.project_id === p.id), c => +c.hours); };
const nPer = (a, b) => a && b && b >= a ? H.period.pi(b) - H.period.pi(a) + 1 : 0;
const shown = p => p == null ? '–' : money(p);
const eventsOf = id => events.filter(e => e.project_id === id);
const lostEvent = id => eventsOf(id).filter(e => e.kind === 'lost').pop() || null;
const lostStage = id => { const e = lostEvent(id); return e && STAGE[e.from_stage] ? e.from_stage : null; };
const view = () => { try { return localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'list'; } catch (e) { return 'list'; } };

/* ---------- data ---------- */
async function load() {
  if (!M()) { events = []; return; } // the database would return nothing anyway
  const { data, error } = await sb.from('quote_events').select('*').order('changed_at');
  if (error) { fail('Could not load the history of the quotes', error); return; } events = data || [];
}
async function moveTo(p, st) { // the screen changes at once and goes back if the database refuses
  const was = stageOf(p); if (was === st) return;
  p.quote_stage = st; H.render();
  const { error } = await sb.rpc('set_quote_stage', { p_project: p.id, p_stage: st });
  if (error) { p.quote_stage = was; H.render(); return fail('Could not change the stage', error); }
  toast(`${p.name} is now ${STAGE[st][0]}`); await load(); H.render();
}
const go = (p, st) => st === 'won' ? askWon(p) : st === 'lost' ? askLost(p) : moveTo(p, st);

/* ---------- pieces ---------- */
const pill = p => `<span class="pill stg ${cls(p)}">${label(p)}</span>`;
const assumed = p => p.stage === 'quote' && p.dates_assumed ? ' <span class="pill watch">Dates assumed</span>' : '';
const menu = (p, close) => !M() ? pill(p) : `<select class="stg ${cls(p)}" data-qstage="${p.id}" aria-label="Stage of ${esc(p.name)}">${KEYS.map(k => `<option value="${k}" ${stageOf(p) === k ? 'selected' : ''}>${STAGE[k][0]}</option>`).join('')}${close ? `<option value="won">${int(p) ? 'Approve…' : 'Won…'}</option><option value="lost">${int(p) ? 'Drop…' : 'Lost…'}</option>` : ''}</select>`;
const stat = (l, v, s, c) => `<div class="stat ${c || ''}"><span>${l}</span><b>${v}</b><small>${s}</small></div>`;
const openLink = (p, inner) => `<a class="lnk" href="#project-${p.id}" draggable="false">${inner || esc(p.name)}</a>`;

/* ---------- Quotes: list and board ---------- */
function home(list) {
  const m = M(), v = view(), byStage = k => list.filter(p => stageOf(p) === k), cap = list.filter(p => COUNTED.includes(stageOf(p))), lk = byStage('likely'), n = list.filter(p => p.dates_assumed).length;
  const seg = `<div class="seg big" role="group" aria-label="View">${[['list', 'List'], ['board', 'Board']].map(([k, l]) => `<button data-act="qw-view" data-v="${k}" aria-pressed="${v === k}">${l}</button>`).join('')}</div>`;
  return `<div class="row spread"><div><h1>Quotes</h1><p class="sub">${!m ? 'The open quotes you coordinate.' : v === 'board' ? 'Drag a quote to change its stage. Dropping it on Won or Lost asks for the details first.' : 'Change a stage here, or open a quote to revise it.'}</p></div>
    <div class="row" style="gap:6px">${seg}<button data-act="q-new" data-t="internal">Plan an internal or misc. project</button><button class="primary" data-act="q-new">Start a new quote</button></div></div>
  <div class="stats">${stat('Open quotes', list.length, m ? money(sum(list, priceOf)) + ' in total' : 'not decided yet')}${stat('Likely', lk.length, m ? money(sum(lk, priceOf)) : 'we expect to win')}${stat('Count in Capacity', hrs(sum(cap, hoursOf)), `${cap.length} of ${list.length} quotes, Sent and Likely`)}${stat('Dates to confirm', n, 'needed before a quote can be won', n ? 'warn' : '')}</div>
  ${v === 'board' ? board(list) : table(list)}`;
}
function table(list) {
  const m = M(), D0 = '<td></td>', cols = m ? 7 : 6, X = H.scn;
  const row = p => { const k = X ? X.of(p.id).length : 0;
    return `<tr><td class="name"><button class="linkb qname" data-act="q-edit" data-v="${p.id}"><b>${esc(p.name)}</b></button><small>${p.code ? esc(p.code) + ' · ' : ''}${esc(cname(p))}${k ? ' · ' + (k + 1) + ' scenarios' : ''}</small></td><td>${menu(p, true)}</td>
      <td>${dlabel(p.start_date)} to ${dlabel(p.end_date)}${assumed(p)}</td><td>${esc((H.P(p.owner_id) || {}).name || '–')}</td>
      <td>${openLink(p, 'Project page')}</td><td class="n">${hrs(hoursOf(p))}</td>${m ? `<td class="n">${shown(priceOf(p))}</td>` : ''}</tr>`; };
  return `<div class="panel"><div class="hd"><h2>Open quotes</h2><span class="cnt">${list.length}</span></div><div class="scroll"><table class="tcl">
    <thead><tr><th>Quote</th><th>Stage</th><th>Dates</th><th>Owner</th><th></th><th class="n">Hours</th>${m ? '<th class="n">Price</th>' : ''}</tr></thead><tbody>
    ${KEYS.map(k => { const g = list.filter(p => stageOf(p) === k); if (!g.length) return '';
      return `<tr class="grp"><td class="s-${k}"><i class="dot"></i><span class="gn">${STAGE[k][0]}</span></td>${D0.repeat(4)}<td class="n">${g.length > 1 ? hrs(sum(g, hoursOf)) : ''}</td>${m ? `<td class="n">${g.length > 1 ? money(sum(g, priceOf)) : ''}</td>` : ''}</tr>${g.map(row).join('')}`; }).join('') || `<tr><td colspan="${cols}" class="mut">No open quotes.</td></tr>`}
    ${list.length > 1 ? `<tr class="total"><td>Total</td>${D0.repeat(4)}<td class="n">${hrs(sum(list, hoursOf))}</td>${m ? `<td class="n">${money(sum(list, priceOf))}</td>` : ''}</tr>` : ''}</tbody></table></div></div>`;
}
const RECENT = 90;
const ago = d => d ? Math.round((new Date(today() + 'T00:00:00Z') - new Date(d + 'T00:00:00Z')) / 864e5) : Infinity;
function board(list) {
  const m = M(), closed = D().projects.filter(p => H.proj && H.proj.ov()[p.id]);
  const card = p => { const o = p.stage === 'quote', ev = p.stage === 'lost' ? lostEvent(p.id) : null;
    return `<div class="kc" ${o && m ? `draggable="true" data-card="${p.id}"` : ''}>${openLink(p)}<span>${p.code ? esc(p.code) + ' · ' : ''}${esc(cname(p))}</span><div class="kf"><strong>${m && !int(p) ? shown(priceOf(p)) : hrs(hoursOf(p))}</strong>${m && !int(p) ? `<span>${hrs(hoursOf(p))}</span>` : ''}</div>
      ${o ? `<span>${usd(p.start_date)} to ${usd(p.end_date)}</span>${assumed(p)}${menu(p, true)}` : `<span>${p.stage === 'lost' ? (ev && ev.reason ? REASONS[ev.reason] + ', ' : '') + dlabel(p.lost_on) : 'Signed ' + dlabel(p.won_on)}</span>`}</div>`; };
  const col = (k, name, g, foot) => `<section class="col s-${k}" data-col="${k === 'active' ? 'won' : k}" aria-label="${name}"><header><b><i class="dot"></i>${name}<span>${g.length}</span></b>${m ? money(sum(g, priceOf)) : hrs(sum(g, hoursOf))}${foot}</header>${k === 'active' || k === 'lost' ? (m ? `<div class="kdrop">Drop here to mark as ${k === 'active' ? 'won' : 'lost'}</div>` : '') : ''}${g.map(card).join('') || (KEYS.includes(k) ? '<div class="kdrop">No quotes here</div>' : '')}</section>`;
  const won = closed.filter(p => (p.stage === 'active' || p.stage === 'completed') && !int(p) && ago(p.won_on) <= RECENT).sort((a, b) => (b.won_on || '').localeCompare(a.won_on || '')), lost = closed.filter(p => p.stage === 'lost' && ago(p.lost_on) <= RECENT).sort((a, b) => (b.lost_on || '').localeCompare(a.lost_on || ''));
  return `<div class="board">${KEYS.map(k => col(k, STAGE[k][0], list.filter(p => stageOf(p) === k), COUNTED.includes(k) ? ' · in Capacity' : ' · not in Capacity')).join('')}${col('active', 'Won', won, '')}${col('lost', 'Lost', lost, '')}</div>
  <p class="note">Won and Lost show the last ${RECENT} days.${m ? ' The older ones are on the <a class="lnk" href="#closed">Won and lost</a> page. Without a mouse, use the stage menu on each card.' : ''}</p>`;
}

/* ---------- Won and lost ---------- */
const recorded = p => { const s = ovOf(p), y = (H.proj.pays() || []).filter(x => x.project_id === p.id && x.status !== 'planned').length, c = sum([s.pro, s.markup, s.pass], x => x && +x.actual);
  return [!s.hours_assumed && +s.actual_hours > 0 && hrs(s.actual_hours) + ' logged', y && plural(y, 'invoice'), c > 0 && money(c) + ' of costs'].filter(Boolean).join(', '); };
function closedPage() {
  if (!M()) return '<div class="panel"><div class="hd"><h2>Not available at your access level</h2></div><div class="bd"><p class="sub">Won and lost shows prices, so it is open to owners, project admins and admins.</p></div></div>';
  const T = today(), from = span === 'year' ? T.slice(0, 4) + '-01-01' : span === '12' ? (+T.slice(0, 4) - 1) + T.slice(4) : '', when = p => p.stage === 'lost' ? p.lost_on : p.won_on;
  const all = D().projects.filter(p => p.stage !== 'quote' && !int(p) && H.proj.ov()[p.id] && (!from || (when(p) || '') >= from)).sort((a, b) => (when(b) || '').localeCompare(when(a) || ''));
  const w = all.filter(p => p.stage !== 'lost'), l = all.filter(p => p.stage === 'lost'), n = all.length, admin = H.isAdmin();
  const why = p => (lostEvent(p.id) || {}).reason || '', by = [...Object.entries(REASONS), ['', 'No reason saved']].map(([k, r]) => [r, l.filter(p => why(p) === k).length]).filter(r => r[1]).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...by.map(r => r[1]));
  const nm = p => `<td class="name">${openLink(p)}<small>${p.code ? esc(p.code) + ' · ' : ''}${esc(cname(p))}</small></td>`;
  const back = p => `<td class="n">${admin && (p.stage === 'lost' || (p.stage === 'active' && !recorded(p))) ? `<button class="sm" data-act="qw-reopen" data-v="${p.id}">Reopen</button>` : ''}</td>`;
  const tb = (t, list, heads, f) => `<div class="panel"><div class="hd"><h2>${t}</h2><span class="cnt">${list.length}</span></div><div class="scroll"><table class="tcl"><thead><tr><th>Quote</th><th>${heads[0]}</th><th>${heads[1]}</th><th></th><th class="n">${heads[2]}</th></tr></thead><tbody>${list.map(p => `<tr>${nm(p)}${f(p)}${back(p)}<td class="n">${shown(priceOf(p))}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">None in this period.</td></tr>'}</tbody></table></div></div>`;
  return `<div class="row spread"><div><h1>Won and lost</h1><p class="sub">What became of past quotes, and why the lost ones were lost. Client quotes only.</p></div>
    <div class="seg big" role="group" aria-label="Period">${[['year', 'This year'], ['12', 'Last 12 months'], ['all', 'All']].map(([k, t]) => `<button data-act="qw-span" data-v="${k}" aria-pressed="${span === k}">${t}</button>`).join('')}</div></div>
  <div class="stats">${stat('Win rate', n ? pct(w.length / n) : '–', `${w.length} won of ${n} decided`)}${stat('Won', money(sum(w, priceOf)), 'signed price')}${stat('Lost', money(sum(l, priceOf)), 'quoted price')}</div>
  ${l.length ? `<div class="panel"><div class="hd"><h2>Why quotes were lost</h2></div><div class="bd">${by.map(r => `<div class="rs"><span>${r[0]}</span><div class="bar"><i style="width:${r[1] / mx * 100}%"></i></div><span>${r[1]}</span></div>`).join('')}</div></div>` : ''}
  ${tb('Lost', l, ['Lost on', 'Reason', 'Quoted price'], p => { const e = lostEvent(p.id) || {}; return `<td>${dlabel(p.lost_on)}</td><td class="wrapc"><b>${REASONS[e.reason] || 'No reason saved'}</b>${e.note ? '<br>' + esc(e.note) : ''}</td>`; })}
  ${tb('Won', w, ['Signed on', 'Recorded so far', 'Signed price'], p => `<td>${dlabel(p.won_on)}</td><td>${p.stage === 'completed' ? 'Completed' : recorded(p) || 'Nothing yet'}</td>`)}`;
}

/* ---------- on the project page ---------- */
function projectPanels(p) { // what sits under the title: the stage of an open quote, or why it was lost
  if (p.stage === 'lost') { if (!M()) return ''; const e = lostEvent(p.id) || {}; return `<div class="panel bad"><div class="hd"><h2>${int(p) ? 'Dropped' : 'Lost'} on ${dlabel(p.lost_on)}: ${REASONS[e.reason] || 'no reason saved'}</h2></div><div class="bd">${e.note ? esc(e.note) : '<span class="mut">No note was added.</span>'}</div></div>`; }
  if (p.stage !== 'quote') return '';
  const st = stageOf(p), inCap = COUNTED.includes(st);
  return `<div class="panel" id="p-qstage"><div class="hd"><h2>Stage</h2></div><div class="bd steps">${M() ? `<div class="seg big" role="group" aria-label="Stage">${KEYS.map(k => `<button class="stg s-${k}" data-act="qw-stage" data-v="${p.id}" data-o="${k}" aria-pressed="${st === k}">${STAGE[k][0]}</button>`).join('')}</div>` : pill(p)}<span>${STAGE[st][1]}. ${inCap ? `Its ${hrs(hoursOf(p))} count in Capacity.` : 'Its hours do not count in Capacity unless you include all open quotes there.'}</span></div></div>
  ${p.dates_assumed ? `<div class="notice"><span><b>Dates assumed.</b> Nobody has confirmed when this work runs. You can leave them for now, but the quote can’t be won until they are real.</span></div>` : ''}`;
}
const projectActions = p => !M() || p.stage !== 'quote' ? '' : `<button class="primary" data-act="qw-won" data-v="${p.id}">${int(p) ? 'Approve and start' : 'Mark as won'}</button><button data-act="qw-lost" data-v="${p.id}">${int(p) ? 'Drop' : 'Mark as lost'}</button>`;
const reopenButton = (p, clean) => H.isAdmin() && (p.stage === 'lost' || (p.stage === 'active' && clean)) ? `<button data-act="qw-reopen" data-v="${p.id}">Reopen as a quote</button>` : '';
function history(p) {
  const list = eventsOf(p.id).slice().reverse(); if (!M() || !list.length) return '';
  const nm = k => (STAGE[k] || [{ active: 'Active', completed: 'Completed', lost: int(p) ? 'Dropped' : 'Lost' }[k] || k])[0];
  const text = e => ({ stage: `Moved from ${nm(e.from_stage)} to ${nm(e.to_stage)}`, won: int(p) ? 'Approved' : 'Marked as won', lost: `${int(p) ? 'Dropped' : 'Marked as lost'}${e.reason ? ': ' + REASONS[e.reason] : ''}`, completed: 'Marked as completed', reopened: `Reopened as a quote, back to ${nm(e.to_stage)}` }[e.kind]);
  return `<div class="panel"><div class="hd"><h2>Stage history</h2></div><div class="scroll"><table><thead><tr><th>Date</th><th>Change</th><th>By</th></tr></thead><tbody>${list.map(e => `<tr><td>${dlabel(String(e.changed_at).slice(0, 10))}</td><td class="wrapc">${text(e)}${e.note ? '<br><span class="mut">' + esc(e.note) + '</span>' : ''}</td><td>${esc((H.P(e.changed_by) || {}).name || '–')}</td></tr>`).join('')}</tbody></table></div></div>`;
}

/* ---------- dialogs ---------- */
let from = null;
function closeDlg() { const el = $('#qw-dlg'); if (el) el.remove(); if (from && document.contains(from)) from.focus(); from = null; }
function dlg(title, body, yes, act, id) {
  closeDlg(); from = document.activeElement;
  $('#app').insertAdjacentHTML('beforeend', `<div class="modal" id="qw-dlg" role="dialog" aria-modal="true" aria-labelledby="qw-h"><div class="panel wide"><div class="hd"><h2 id="qw-h">${title}</h2></div><div class="bd stack" style="gap:14px">${body}
    <p class="err" id="qw-err" role="alert" style="margin:0" hidden></p><div class="row"><button class="primary" id="qw-yes" data-act="${act}" data-v="${id}">${yes}</button><button data-act="qw-x">Cancel</button></div></div></div></div>`);
  const f = document.querySelector('#qw-dlg input,#qw-dlg select') || $('#qw-dlg [data-act="qw-x"]'); if (f && f.focus) f.focus();
}
const say = (msg, el) => { const e = $('#qw-err'); if (e) { e.textContent = msg; e.hidden = !msg; } const i = el && $('#' + el); if (i) { i.classList.add('bad'); i.focus(); } };
function askWon(p) {
  const s = ovOf(p), X = H.scn, k = X ? X.of(p.id).length : 0, quoted = priceOf(p), lines = (s.lines || []).filter(l => +l.hours > 0).length, i = int(p);
  const row = (ok, l, v, id) => `<div class="ck"><i class="${ok ? 'ok' : 'no'}" ${id ? `id="${id}"` : ''}>${ok ? '✓' : '!'}</i><b>${l}</b><div>${v}</div></div>`;
  dlg(i ? 'Check before approving' : 'Check before marking as won', `<p class="sub" style="margin:0">${esc(p.name)} becomes an active project. These figures become its original budget, and later changes are compared with them.</p><div>
    ${row(!p.dates_assumed, 'Dates', `<div class="in"><label class="f">Start${H.proj.dateField('qw-start', '', usd(p.start_date))}</label><label class="f">End${H.proj.dateField('qw-end', '', usd(p.end_date))}</label></div><p class="note" id="qw-per" style="margin:6px 0"></p>${p.dates_assumed ? `<label class="lk"><input type="checkbox" id="qw-ok"><span>These dates were assumed. I have set the ${i ? 'real dates' : 'dates agreed with the client'}.</span></label>` : ''}`, 'qw-di')}
    ${row(hoursOf(p) > 0, 'Hours', hoursOf(p) > 0 ? hrs(hoursOf(p)) + (lines ? ` for ${plural(lines, 'person or role', 'people or roles')}` : '') : 'No staff hours in this quote')}
    ${k ? row(true, 'Scenario', `${esc(X.mainName(p))}, the main one of ${k + 1}`) : ''}
    ${i ? '' : row(true, 'Signed price', `<div class="in"><input type="text" id="qw-price" inputmode="decimal" data-money autocomplete="off" aria-label="Signed price" value="${H.mval(quoted == null ? '' : Math.round(quoted))}"></div><p class="note" style="margin:6px 0 0">Quoted at ${shown(quoted)}</p>`)
      + row(true, 'Signed on', `<div class="in">${H.proj.dateField('qw-on', 'aria-label="Signed on"', usd(today()))}</div>`)
      + `<div class="ck"><i></i><b>Contract link</b><div><input type="text" id="qw-url" inputmode="url" autocomplete="off" aria-label="Link to the signed contract" placeholder="Optional, can be added later" style="width:100%"></div></div>`}</div>`,
  i ? 'Approve and start' : 'Mark as won', 'qw-won-go', p.id);
  checkDates();
}
function wonDates() { // the half-month rule, in words
  const s = parseUS($('#qw-start').value), e = parseUS($('#qw-end').value), last = e && new Date(Date.UTC(+e.slice(0, 4), +e.slice(5, 7), 0)).getUTCDate();
  if (!s) return { el: 'qw-start', msg: 'Enter the start as MM/DD/YYYY' }; if (!e) return { el: 'qw-end', msg: 'Enter the end as MM/DD/YYYY' };
  if (!['01', '16'].includes(s.slice(8))) return { el: 'qw-start', msg: 'Projects start on the 1st or the 16th' };
  if (+e.slice(8) !== 15 && +e.slice(8) !== last) return { el: 'qw-end', msg: 'Projects end on the 15th or the last day of a month' };
  if (e <= s) return { el: 'qw-end', msg: 'The end must be after the start' }; return { s, e };
}
function checkDates() {
  const y = $('#qw-yes'), p = y && find(y.dataset.v), note = $('#qw-per'); if (!p || !note) return;
  const d = wonDates(), n = d.s ? nPer(d.s, d.e) : 0, ok = !!d.s && (!$('#qw-ok') || $('#qw-ok').checked), h = hoursOf(p), i = $('#qw-di');
  note.textContent = d.msg ? d.msg + '.' : `${hrs(h)} over ${plural(n, 'half-month')}, about ${hrs(h / n)} each`; note.classList.toggle('neg', !!d.msg);
  i.textContent = ok ? '✓' : '!'; i.className = ok ? 'ok' : 'no'; y.disabled = !ok;
}
function askLost(p) {
  const c = COUNTED.includes(stageOf(p)), i = int(p);
  dlg(i ? 'Drop this plan?' : 'Mark this quote as lost?', `<p class="sub" style="margin:0">${esc(p.name)} is closed${i ? '' : ' and moves to Won and lost'}. Its budget is kept, and an admin can reopen it. ${c ? `This frees ${hrs(hoursOf(p))} in Capacity.` : 'Its hours were not counted in Capacity.'}</p>
    <label class="f">${i ? 'Why was it dropped?' : 'Why was it lost?'}<select id="qw-why"><option value="">Choose a reason</option>${Object.entries(REASONS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label class="f">Note (optional)<textarea id="qw-note" rows="3" maxlength="500" placeholder="For example, who to contact and when to try again"></textarea></label>`, i ? 'Drop' : 'Mark as lost', 'qw-lost-go', p.id);
}
function askReopen(p) {
  const st = p.stage === 'lost' ? lostStage(p.id) || stageOf(p) : stageOf(p);
  dlg('Reopen this quote?', `<p class="sub" style="margin:0">${esc(p.name)} goes back to an open quote, at the stage ${STAGE[st][0]}.</p><ul class="chg">${p.stage === 'lost' ? '<li>Its hours, costs and price come back as they were.</li><li>The reason it was lost stays in the history.</li>'
    : `<li>${int(p) ? 'It stops being an active project.' : 'The signed price is removed, and the quoted price applies again.'}</li><li>The original budget stays in the budget history, but no longer counts.</li><li>This only works while no hours, invoices, costs or deliverables are recorded on it.</li>`}</ul>`, 'Reopen quote', 'qw-reopen-go', p.id);
}
async function run(what, args, done, id) {
  if (busy) return; busy = true; const y = $('#qw-yes'); if (y) y.disabled = true;
  const { error } = await sb.rpc(what, args); busy = false;
  if (error) { if (y) y.disabled = false; say(error.message || 'That did not work. Nothing was changed.'); return; }
  closeDlg(); toast(done); const here = location.hash === '#project-' + id; await H.proj.refresh(here ? id : null);
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  if (e.target.id === 'qw-dlg') return closeDlg();
  const t = e.target.closest('[data-act]'); if (!t || !t.dataset.act.startsWith('qw-')) return;
  const a = t.dataset.act.slice(3), v = t.dataset.v, p = v && find(v);
  if (a === 'view') { try { localStorage.setItem(VIEW_KEY, v); } catch (err) { /* storage blocked: the list shows next time */ } H.render(); }
  else if (a === 'span') { span = v; H.render(); }
  else if (a === 'x') closeDlg();
  else if (!p) return;
  else if (a === 'stage') await moveTo(p, t.dataset.o);
  else if (a === 'won') askWon(p);
  else if (a === 'lost') askLost(p);
  else if (a === 'reopen') askReopen(p);
  else if (a === 'won-go') {
    const d = wonDates(); if (d.msg) return say(d.msg, d.el);
    const i = int(p), price = i ? null : H.num($('#qw-price').value), on = i ? null : parseUS($('#qw-on').value), url = i ? '' : $('#qw-url').value.trim();
    if (!i) {
      if (!$('#qw-price').value.trim() || !(price >= 0)) return say('Enter the signed price', 'qw-price');
      if (!on) return say('Enter the signing date as MM/DD/YYYY', 'qw-on'); if (on > today()) return say('The signing date cannot be in the future', 'qw-on');
      if (url && !/^https?:\/\/\S+$/i.test(url)) return say('The contract link must start with http:// or https://', 'qw-url');
    }
    await run('win_quote', { p_project: v, p_start: d.s, p_end: d.e, p_dates_confirmed: !$('#qw-ok') || $('#qw-ok').checked, p_signed_price: price, p_contract_url: url || null, p_signed_on: on }, i ? 'Approved. The original budget is fixed' : 'Marked as won. The budget and price are now fixed', v);
  }
  else if (a === 'lost-go') { const why = $('#qw-why').value; if (!why) return say('Choose a reason first', 'qw-why'); await run('lose_quote', { p_project: v, p_reason: why, p_note: $('#qw-note').value.trim() }, int(p) ? 'Dropped' : 'Marked as lost', v); }
  else if (a === 'reopen-go') await run('reopen_project', { p_project: v }, 'Reopened as a quote', v);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.qstage) { const p = find(t.dataset.qstage), st = t.value; if (!p) return; if (st === 'won' || st === 'lost') t.value = stageOf(p); go(p, st); }
  else if (t.id === 'qw-ok') checkDates();
});
document.addEventListener('input', e => { const id = e.target.id; if (!/^qw-/.test(id || '')) return; e.target.classList.remove('bad'); say(''); if (id === 'qw-start' || id === 'qw-end') checkDates(); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !document.querySelector('#qw-dlg')) return; const c = $('#cal'), m = $('#smenu'); if ((c && !c.hidden) || (m && !m.hidden)) return; closeDlg(); }, true); // an open calendar or menu closes first
const over = c => document.querySelectorAll('.col').forEach(x => x.classList.toggle('over', x === c));
document.addEventListener('dragstart', e => { const c = e.target.closest && e.target.closest('[data-card]'); if (!c) return; drag = c.dataset.card; e.dataTransfer.setData('text/plain', drag); e.dataTransfer.effectAllowed = 'move'; c.classList.add('drag'); });
document.addEventListener('dragover', e => { if (!drag) return; const c = e.target.closest('.col'); if (c) e.preventDefault(); over(c); });
document.addEventListener('drop', e => { const c = drag && e.target.closest('.col'); if (!c) return; e.preventDefault(); const p = find(drag); drag = null; over(null); if (p) go(p, c.dataset.col); });
document.addEventListener('dragend', () => { drag = null; over(null); document.querySelectorAll('.kc.drag').forEach(x => x.classList.remove('drag')); });

H.quote = { STAGE, KEYS, COUNTED, stageOf, label, cls, pill, menu, assumed, home, projectPanels, projectActions, reopenButton, history, hoursOf };
H.pages.closed = { load, view: closedPage };
