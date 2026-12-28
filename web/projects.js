// Projects: the list of projects and the project page.
// All figures come from the database (projects_overview / project_summary), already cut to the signed-in person's level.
const H = window.Hub, { sb, $, esc, money, pct, dlabel, today, toast, fail, usd, parseUS } = H;
const { VS, VS_NOTE, vsRates, EST_NOTE } = H.vs;
const CALSVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="3.5" width="12" height="10.5" rx="1.5"/><path d="M2 7h12M5.5 1.5v3M10.5 1.5v3"/></svg>';
// A date box with the calendar button (the picker itself lives in quotes.js and works for any box that has a calendar button). `shown` is the text in the box, MM/DD/YYYY.
const dateField = (id, attrs, shown) => `<span class="dt"><input id="${id}" type="text" inputmode="numeric" placeholder="MM/DD/YYYY" maxlength="10" data-date ${attrs || ''} value="${esc(shown || '')}"><button type="button" class="calb" data-act="cal" data-for="${id}" aria-label="Open calendar">${CALSVG}</button></span>`;
// Editing the invoice schedule of an active project. Instalments already invoiced or paid are shown but not editable: undo them first.
const payDraft = id => ({ id, rows: pays.filter(x => x.project_id === id).map(x => ({ id: x.id, label: x.label || '', service: +x.service_amount || 0, pass: +x.pass_amount || 0, due: x.due_date || '', status: x.status || 'planned' })) });
function payRead() { // keep what has been typed when the form is drawn again
  if (!payEdit) return;
  payEdit.rows.forEach((r, i) => { const l = $('#ye-l-' + i); if (!l) return; r.label = l.value.trim(); r.service = H.num($('#ye-s-' + i).value); r.pass = H.num($('#ye-p-' + i).value); const dv = $('#ye-d-' + i).value.trim(); r.dueRaw = dv; r.due = parseUS(dv) || ''; });
}
function payForm(id, price) {
  const rows = payEdit.rows, tot = sum(rows, r => (+r.service || 0) + (+r.pass || 0)), off = Math.abs(tot - price) > 1;
  return `<div class="bd">${rows.length ? '<div class="line payl hdr"><span>Instalment</span><span>Service</span><span>Pass-through</span><span>Expected invoice date</span><span></span></div>' : '<p class="note">No instalments yet.</p>'}
    ${rows.map((r, i) => r.status !== 'planned'
      ? `<div class="line payl"><span>${esc(r.label)}</span><span>${+r.service ? money(r.service) : '–'}</span><span>${+r.pass ? money(r.pass) : '–'}</span><span>${dlabel(r.due)}</span><span></span><small class="note" style="grid-column:1/-1;margin:0">${r.status === 'paid' ? 'Paid' : 'Invoiced'}. To change it, cancel and undo that first.</small></div>`
      : `<div class="line payl"><label class="f"><span class="ml">Instalment</span><input id="ye-l-${i}" value="${esc(r.label)}" placeholder="e.g. Stage 1 delivered" aria-label="Instalment name"></label>
        <label class="f"><span class="ml">Service</span><input id="ye-s-${i}" type="text" inputmode="decimal" data-money autocomplete="off" value="${H.mval(r.service)}" aria-label="Service amount"></label>
        <label class="f"><span class="ml">Pass-through</span><input id="ye-p-${i}" type="text" inputmode="decimal" data-money autocomplete="off" value="${H.mval(r.pass)}" aria-label="Pass-through amount"></label>
        <label class="f"><span class="ml">Expected invoice date</span>${dateField('ye-d-' + i, 'aria-label="Expected invoice date"', r.due ? usd(r.due) : (r.dueRaw || ''))}</label><button class="ghost" data-act="p-yd" data-v="${i}" aria-label="Remove instalment">✕</button></div>`).join('')}
    <p class="note" style="margin:10px 0 0">Schedule total ${money(tot)}. ${off ? `<span class="neg">That is ${money(Math.abs(tot - price))} ${tot > price ? 'above' : 'below'} the signed price of ${money(price)}.</span>` : 'Matches the signed price.'} The total is worked out again when you add, remove or save.</p>
    <div class="row" style="margin-top:12px"><button class="primary" data-act="p-ys" data-v="${id}">Save schedule</button><button data-act="p-ya">Add instalment</button><button data-act="p-yx">Cancel</button></div></div>`;
}

let payEdit = null, ctEdit = null, pcEdit = null, ptab = 'overview', ptabId = null, hdEdit = null, ov = {}, pays = [], det = { id: null }, filter = 'all', kind = 'all', busy = false; // filter: stage or Mine; kind: all, client, internal or product
const D = () => H.data;
const M = () => H.me.access_level !== 'coord';
const C = () => H.seesCost(); // sees what the work costs us and the real margin. Project admins and owners see how the price compares with the budget at client rates instead
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const hrs = n => Math.round(+n || 0).toLocaleString('en-US') + ' h';
const mcls = v => v < 0 && H.seesCost() ? 'neg' : ''; // below client rates is a pricing choice, not a loss, so whoever sees no cost sees no red
const mshow = (v, price) => H.seesCost() ? pct(v / price) : vsRates(v, price);
const low = t => t.replace('At client', 'at client');
// status tone for a tile or panel: red below zero, amber under the budgeted margin, green otherwise
const mtone = (mg, budget) => mg < 0 ? 'bad' : budget != null && mg < budget - 0.5 ? 'warn' : 'good';
const htone = h => h === 'risk' ? 'bad' : h === 'watch' ? 'warn' : h === 'ok' ? 'good' : '';
const spentTone = s => !s.started || noBudget(s) ? '' : s.consumed > 1 ? 'bad' : s.consumed > +s.elapsed + 0.1 ? 'warn' : 'good';
const dash = '<span class="mut">–</span>';
// No budget yet: nothing to measure spending against, so the bar would read 0% however much is spent.
const noBudget = s => s.budget != null ? !(+s.budget) : !(+s.hours) && !(+s.pro.budget + +s.markup.budget + +s.pass.budget);
const gname = id => (D().programmes || []).find(g => g.id === id);
const pname = id => (H.P(id) || {}).name || '–';
const cname = p => p.type === 'internal' ? 'Internal and misc.' : (D().clients.find(c => c.id === p.client_id) || {}).name || 'Client to be confirmed';
const stageName = p => ({ quote: (p.type === 'internal' ? 'Proposed · ' : 'Quote · ') + H.quote.label(p), active: 'Active', completed: 'Completed', lost: p.type === 'internal' ? 'Dropped' : 'Lost' }[p.stage]);
const pillCls = p => p.stage === 'completed' ? 'completed' : 'stg ' + H.quote.cls(p);
const HEALTH = { ok: ['ok', 'On track'], watch: ['watch', 'Watch'], risk: ['risk', 'At risk'] };
const CATS = { prize: 'Prize pool', compute: 'Compute / LLM', travel: 'Events and travel', personnel: 'Other personnel', other: 'Other' };
const KIND = { quote: 'Quote', original: 'Original budget', reforecast: 'Reforecast', correction: 'Original budget (corrected)' };
const tlabel = ts => { if (!ts) return '–'; const d = new Date(ts); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' at ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
const days = (a, b) => (new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5;
const mrg = (v, price) => !C() ? vsRates(v, price, money) : price ? `${money(v)} <span class="mut">· ${pct(v / price)}</span>` : money(v);

function payTotals(list) {
  const z = { svc: 0, pas: 0, invS: 0, invP: 0, paidS: 0, paidP: 0 };
  for (const x of list) { const s = +x.service_amount || 0, q = +x.pass_amount || 0; z.svc += s; z.pas += q; if (x.status !== 'planned') { z.invS += s; z.invP += q; } if (x.status === 'paid') { z.paidS += s; z.paidP += q; } }
  z.sched = z.svc + z.pas; z.inv = z.invS + z.invP; z.paid = z.paidS + z.paidP; return z;
}
function payStatus(x) {
  const T = today();
  if (x.status === 'paid') return ['ok', 'Paid ' + dlabel(x.paid_on)];
  if (x.status === 'invoiced') return x.invoiced_on && days(x.invoiced_on, T) > 30 ? ['risk', 'Invoiced ' + dlabel(x.invoiced_on) + ', payment late'] : ['watch', 'Invoiced ' + dlabel(x.invoiced_on)];
  if (x.due_date && x.due_date < T) return ['risk', 'Overdue to invoice']; return ['', 'Planned'];
}

/* ---------- data ---------- */
async function load() {
  const [o, p] = await Promise.all([sb.rpc('projects_overview'), M() ? sb.from('payments').select('*').order('sort') : { data: [] }]);
  if (o.error) { fail('Could not load projects', o.error); return; }
  ov = {}; for (const s of o.data || []) ov[s.project_id] = s;
  pays = p.data || []; det = { id: null };
}
// Totals of the project's scenarios, for the comparison table. Live while it is a quote, frozen afterwards.
async function scTotals(id) {
  if (!H.scn || !H.scn.of(id).length) return null; const { data, error } = await sb.rpc('scenario_totals', { p_project: id });
  if (error) { console.error(error); return null; } return Object.fromEntries((Array.isArray(data) ? data : []).map(x => [x.id || 'main', x.totals || {}]));
}
async function loadDetail(id) {
  const scn = await scTotals(id); await loadDetail2(id); det.scn = scn;
}
async function loadDetail2(id) {
  const s = ov[id], keep = det.id === id ? det.extra : []; if (!s || !s.current_version) { det = { id, pro: [], costs: [], actual: [], money: {}, pc: [], hours: [], plan: {}, extra: [], typed: {} }; return; }
  const [pl, cl, ac, mo, pc, ...hx] = await Promise.all([
    sb.from('pro_lines').select('*').eq('version_id', s.current_version).order('sort'),
    sb.from('cost_lines').select('*').eq('version_id', s.current_version).order('sort'),
    sb.from('actual_costs').select('*').eq('project_id', id).order('cost_date'),
    M() ? sb.from('project_money').select('*').eq('project_id', id).maybeSingle() : { data: {} },
    M() ? sb.from('price_changes').select('*').eq('project_id', id).order('changed_at') : { data: [] },
    sb.from('actual_hours').select('*').eq('project_id', id),
    sb.from('staff_lines').select('person_id, staff_line_periods(period_start,hours)').eq('version_id', s.current_version),
    sb.rpc('project_hours', { p_project: id })]);
  const ah = hx[0], sl = hx[1], ph = hx[2] || {};
  if (ph.error) fail('Could not load the logged hours', ph.error);
  for (const r of [pl, cl, ac, mo, pc, ah, sl]) if (r.error) { fail('Could not load the project', r.error); break; }
  const planAll = {}; for (const l of sl.data || []) for (const x of l.staff_line_periods) planAll[x.period_start] = (planAll[x.period_start] || 0) + +x.hours; // every line, role-only ones too
  const plan = {}; for (const l of sl.data || []) if (l.person_id) for (const x of l.staff_line_periods) { plan[l.person_id] = plan[l.person_id] || {}; plan[l.person_id][x.period_start] = (plan[l.person_id][x.period_start] || 0) + +x.hours; }
  det = { id, pro: pl.data || [], costs: cl.data || [], actual: ac.data || [], money: mo.data || {}, pc: pc.data || [], hours: ah.data || [], ph: (Array.isArray(ph.data) ? ph.data : []).filter(x => x && x.source), plan, planAll, extra: keep || [], typed: {} };
}
async function refresh(id) { await H.reloadAll(); if (id) await loadDetail(id); H.render(); }

/* ---------- super admin: change any field of any project ---------- */
// Only the super admin sees this. It writes straight to the project: budgets, prices and payment schedules are not recalculated.
const STAGES = [['quote', 'Quote or proposed'], ['active', 'Active'], ['completed', 'Completed'], ['lost', 'Lost or dropped']];
function superEdit(p) {
  const owners = (H.db.people || []).filter(x => ['admin', 'padmin', 'owner'].includes(x.access_level) || x.id === p.owner_id).sort((a, b) => a.name.localeCompare(b.name));
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  return `<div class="stack" id="p-super" style="gap:10px;border-top:1px solid var(--line);padding-top:12px"><h3 style="margin:0">Super admin: change anything</h3>
    <div class="row" style="gap:12px;align-items:flex-end;flex-wrap:wrap">
      <label class="f" style="flex:1 1 260px">Name<input id="sa-name" type="text" autocomplete="off" value="${esc(p.name)}"></label>
      <label class="f">Kind<select id="sa-type">${opt('client', 'Client project', p.type)}${opt('internal', 'Internal and misc. project', p.type)}</select></label>
      <label class="f">Client<select id="sa-client"><option value="">None</option>${D().clients.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => opt(c.id, c.name, p.client_id)).join('')}</select></label>
      <label class="f">Stage<select id="sa-stage">${STAGES.map(([k, l]) => opt(k, l, p.stage)).join('')}</select></label>
      <label class="f">Owner<select id="sa-owner">${owners.map(x => opt(x.id, x.name, p.owner_id)).join('')}</select></label>
      <label class="f">Start${dateField('sa-start', '', usd(p.start_date))}</label><label class="f">End${dateField('sa-end', '', usd(p.end_date))}</label></div>
    <label class="f">Description<textarea id="sa-desc" rows="2">${esc(p.description || '')}</textarea></label>
    <div class="row" style="gap:8px;align-items:center"><button class="primary" data-act="sa-save" data-v="${p.id}">Save changes</button><span class="note">Saved straight to the project. Budgets, prices and payment schedules are not recalculated.</span></div></div>`;
}

/* ---------- list ---------- */
function viewList() {
  const m = M(), rows = D().projects.filter(p => ov[p.id]).map(p => ({ p, s: ov[p.id], y: payTotals(pays.filter(x => x.project_id === p.id)) }));
  const cl = rows.filter(r => !r.s.internal), act = cl.filter(r => r.p.stage === 'active'), quotes = cl.filter(r => r.p.stage === 'quote');
  const att = rows.filter(r => r.s.health && r.s.health !== 'ok').length;
  const signed = sum(act, r => +r.s.price || 0), fm = sum(act, r => r.s.forecast ? +r.s.forecast.margin : 0), bm = sum(act, r => r.s.base ? +r.s.base.margin : 0);
  const won = cl.filter(r => r.s.started), owed = sum(won, r => r.y.inv - r.y.paid);
  const due = []; won.forEach(r => pays.filter(x => x.project_id === r.p.id && x.status !== 'paid').forEach(x => due.push({ p: r.p, x }))); due.sort((a, b) => (a.x.due_date || '').localeCompare(b.x.due_date || ''));
  const open = r => r.p.stage === 'quote' || r.p.stage === 'active', mine = r => open(r) && (r.p.owner_id === H.me.id || H.testMine(r.p.id) || D().coords.some(c => c.project_id === r.p.id && c.person_id === H.me.id));
  const isKind = r => kind === 'all' || (kind === 'product' ? !!r.p.is_product : kind === 'internal' ? !!r.s.internal : !r.s.internal);
  const shown = rows.filter(r => (filter === 'all' ? open(r) : filter === 'mine' ? mine(r) : r.p.stage === filter) && isKind(r))
    .sort((a, b) => (a.s.internal ? 1 : 0) - (b.s.internal ? 1 : 0) || (a.p.name || '').localeCompare(b.p.name || '', 'en', { sensitivity: 'base', numeric: true })); // client work first, internal after, each in alphabetical order
  const split = shown.some(r => r.s.internal) && shown.some(r => !r.s.internal); // both kinds on screen: label each group on a band
  const cols = m ? 8 : 5, band = t => { if (!m) return `<tr class="grp"><td colspan="${cols}">${t}</td></tr>`; // group label with its subtotals: price, and the margin on that price
    const g = shown.filter(r => !!r.s.internal === (t === 'Internal and misc. projects') && !r.s.internal), pr = sum(g, r => +r.s.price || 0), mg = sum(g.filter(r => +r.s.price), r => r.s.forecast ? +r.s.forecast.margin : 0);
    if (g.length < 2) return `<tr class="grp"><td>${t}</td>${'<td></td>'.repeat(cols - 1)}</tr>`; // one project: its own row already says it
    return `<tr class="grp"><td>${t}</td><td></td><td></td><td></td><td class="n ${mcls(mg)}">${pr ? mshow(mg, pr) : dash}</td><td></td><td></td><td class="n">${money(pr)}</td></tr>`; };
  const chips = [['all', 'All open'], ['mine', 'Mine'], ['quote', 'Quotes'], ['active', 'Active'], ['completed', 'Completed'], ['lost', 'Lost']].map(([k, l]) => `<button data-act="p-filter" data-v="${k}" aria-pressed="${filter === k}">${l}</button>`).join('');
  const kinds = [['all', 'All kinds'], ['client', 'Client'], ['internal', 'Internal and misc.'], ['product', 'Products']].map(([k, l]) => `<button data-act="p-kind" data-v="${k}" aria-pressed="${kind === k}">${l}</button>`).join('');
  return `<div class="row spread"><div><h1>Projects</h1><p class="sub">${m ? (C() ? 'Every quote and project, from first price to final margin.' : 'Every quote and project' + (H.seesAll() ? '' : ' of yours') + ', from first price to final invoice.') : 'The quotes and projects you coordinate.'} As of ${dlabel(today())}.</p></div>
    <button class="primary" data-act="q-new">Start a new quote</button></div>
  ${m ? `<div class="stats">
    <div class="stat"><span>Signed, in delivery</span><b>${money(signed)}</b><small>${act.length} active client project${act.length === 1 ? '' : 's'}</small></div>
    <div class="stat"><span>Open quotes</span><b>${money(sum(quotes, r => +r.s.price || 0))}</b><small>${quotes.length} awaiting a decision</small></div>
    <div class="stat ${!signed ? '' : C() ? mtone(fm, bm) : fm < bm - 0.5 ? 'warn' : 'good'}"><span>${C() ? 'Margin, forecast' : VS}</span><b>${signed ? mshow(fm, signed) : '–'}</b><small>${signed ? (C() ? 'budgeted ' : 'forecast, budgeted ') + low(mshow(bm, signed)) : 'no active projects'}</small></div>
    <div class="stat"><span>Invoiced, not yet paid</span><b>${money(owed)}</b><small>across signed projects</small></div>
    <div class="stat ${att ? 'act' : 'good'}"><span>Need attention</span><b>${att}</b><small>forecast cost above budget</small></div></div>`
  : `<div class="stats"><div class="stat"><span>Active projects</span><b>${rows.filter(r => r.p.stage === 'active').length}</b><small>that you coordinate</small></div><div class="stat"><span>Open quotes</span><b>${rows.filter(r => r.p.stage === 'quote').length}</b><small>awaiting a decision</small></div><div class="stat ${att ? 'act' : 'good'}"><span>Need attention</span><b>${att}</b><small>forecast above budget</small></div></div>`}
  <div class="panel"><div class="hd"><div class="row" style="gap:6px" role="group" aria-label="Stage">${chips}</div><div class="row" style="gap:6px" role="group" aria-label="Kind of project">${kinds}</div></div><div class="scroll"><table class="plist ${m ? 'tcl' : ''}">
    <thead><tr><th>Project</th><th>Stage</th><th>Owner</th><th>Spent vs elapsed</th>${m ? '<th class="n">' + (C() ? 'Margin' : VS) + '</th><th class="n">Invoiced</th>' : ''}<th>Health</th>${m ? '<th class="n">Price</th>' : ''}</tr></thead>
    <tbody>${shown.map(({ p, s, y }, i) => { const h = HEALTH[s.health], price = +s.price || 0, mg = s.forecast ? +s.forecast.margin : 0, bmg = s.base ? +s.base.margin : 0;
      return `${split && (i === 0 || (s.internal && !shown[i - 1].s.internal)) ? band(s.internal ? 'Internal and misc. projects' : 'Client projects') : ''}<tr class="click" data-act="p-open" data-v="${p.id}" tabindex="0"><td class="name"><b>${esc(p.name)}${p.is_product ? ' <span class="pill">Product</span>' : ''}</b><small>${p.code ? esc(p.code) + ' · ' : ''}${esc(cname(p))}</small>${gname(p.programme_id) ? `<small>Programme: <a class="lnk" href="#programme-${p.programme_id}">${esc(gname(p.programme_id).name)}</a></small>` : ''}</td>
      <td><span class="pill ${pillCls(p)}">${stageName(p)}</span></td><td>${esc(pname(p.owner_id))}</td>
      <td>${!s.started ? '<span class="mut">Not started</span>' : noBudget(s) ? '<span class="mut">No budget</span>' : `<div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar ${s.consumed > 1 ? 'over' : ''}" style="flex:1"><i style="width:${Math.min(100, s.consumed * 100)}%"></i><u style="left:${Math.min(99, s.elapsed * 100)}%"></u></div><span>${pct(+s.consumed)}</span></div>`}</td>
      ${m ? `<td class="n ${mcls(mg)}">${s.internal || !price ? dash : mshow(mg, price) + (s.started && p.stage === 'active' ? `<small>budget ${low(mshow(bmg, price))}</small>` : '')}</td>
      <td class="n">${s.started && !s.internal && price ? pct(y.inv / price) : dash}</td>` : ''}
      <td>${h ? `<span class="pill ${h[0]}">${h[1]}</span>` : dash}</td>${m ? `<td class="n">${s.internal ? dash : money(price) + (s.contracted ? '' : '<small>estimate</small>')}</td>` : ''}</tr>`; }).join('') || `<tr><td colspan="${cols}" class="mut">${kind === 'all' && filter === 'all' ? 'No projects here yet. Start with a quote.' : 'No projects match these filters.'}</td></tr>`}</tbody></table></div></div>
  <p class="note">The bar shows budget spent and the dark tick shows how much of the schedule has passed.${m ? (C() ? ' Margins on quotes are budgeted, on active projects they are the forecast at completion, and on completed projects they are final.' + (H.estCost() ? ' ' + EST_NOTE : '') : ' The comparison with client rates is budgeted on quotes, the forecast at completion on active projects, and final on completed ones. ' + VS_NOTE + ' Internal projects are measured in hours.') : ''}</p>
  ${H.programmes ? H.programmes.panel() : ''}
  ${m ? `<div class="panel"><div class="hd"><h2>Invoices to raise and payments to collect</h2><span class="note">Signed projects, earliest first</span></div><div class="scroll"><table>
    <thead><tr><th>Expected invoice date</th><th>Project</th><th>Instalment</th><th class="n">Service</th><th class="n">Pass-through</th><th>Status</th></tr></thead>
    <tbody>${due.slice(0, 8).map(({ p, x }) => { const st = payStatus(x); return `<tr class="click" data-act="p-open" data-v="${p.id}" tabindex="0"><td>${dlabel(x.due_date)}</td><td class="name"><b>${esc(p.name)}</b><small>${esc(cname(p))}</small></td><td>${esc(x.label)}</td><td class="n">${+x.service_amount ? money(x.service_amount) : '–'}</td><td class="n">${+x.pass_amount ? money(x.pass_amount) : '–'}</td><td><span class="pill ${st[0]}">${st[1]}</span></td></tr>`; }).join('') || '<tr><td colspan="6" class="mut">Nothing outstanding.</td></tr>'}</tbody></table></div></div>` : ''}`;
}

/* ---------- project page ---------- */
/* ---------- Overview charts ----------
   Two at most. Hours: what was planned against what was logged, running total by half-month (before the start: the plan per half-month).
   Price: how the price splits into our costs and the margin. One accent for the thing to watch, neutral greys for the rest. */
function charts(p, s, m, int) {
  const P = H.period, MON = H.MON, per = []; if (p.start_date && p.end_date && p.end_date >= p.start_date) for (let n = P.pi(p.start_date); n <= P.pi(p.end_date) && per.length < 72; n++) per.push(P.pOf(n));
  const plab = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}–${+P.endP(d).slice(8)}, ${d.slice(0, 4)}`;
  let hours = '';
  if (s.started && per.length && sum(per, d => det.planAll[d] || 0) > 0) {
    const st = true, T = today(), W = 560, Ht = 210, L = 46, R = st ? 96 : 12, Tp = 12, B = 26, pw = W - L - R, ph = Ht - Tp - B;
    const ids = [...new Set([...det.hours.map(r => r.person_id), ...det.ph.map(r => r.person_id)])];
    const eff = (pid, d) => { const l = det.ph.find(x => x.person_id === pid && x.period_start === d && x.source === 'log'); if (l) return +l.hours; const g = det.hours.find(x => x.person_id === pid && x.period_start === d); if (g) return +g.hours || 0; const e = det.ph.find(x => x.person_id === pid && x.period_start === d && x.source === 'estimate'); return e ? +e.hours : 0; };
    const plan = per.map(d => det.planAll[d] || 0), done = per.filter(d => d <= T), act = done.map(d => sum(ids, pid => eff(pid, d)));
    const cum = a => { let t = 0; return a.map(v => (t += v)); }, cp = cum(plan), ca = cum(act);
    const max = st ? Math.max(cp[cp.length - 1], ca.length ? ca[ca.length - 1] : 0, 1) : Math.max(...plan, 1), step = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000].find(x => max / x <= 4) || 10000, top = Math.ceil(max / step) * step;
    const x = i => L + (per.length === 1 ? pw / 2 : st ? pw * i / (per.length - 1) : pw * (i + .5) / per.length), y = v => Tp + ph - ph * v / top;
    const grid = []; for (let v = 0; v <= top; v += step) grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="cg"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="ct">${v.toLocaleString('en-US')}</text>`);
    const every = Math.ceil(per.length / 8), xl = per.map((d, i) => i % every ? '' : `<text x="${x(i)}" y="${Ht - 8}" text-anchor="middle" class="ct">${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}</text>`).join('');
    const path = a => a.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
    let marks;
    if (st) { const ey = y(cp[cp.length - 1]), ay = ca.length ? y(ca[ca.length - 1]) : null, near = ay != null && done.length === per.length && Math.abs(ey - ay) < 14;
      marks = `<path d="${path(cp)}" class="cl plan"/>${ca.length ? `<path d="${path(ca)}" class="cl act"/>` : ''}
        ${per.map((d, i) => `<circle cx="${x(i)}" cy="${y(cp[i])}" r="7" class="chit"><title>${plab(d)}: ${hrs(cp[i])} planned by then${i < ca.length ? ', ' + hrs(ca[i]) + ' logged' : ''}</title></circle>`).join('')}
        ${ca.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" class="cdot"><title>${plab(per[i])}: ${hrs(v)} logged by then, ${hrs(cp[i])} planned</title></circle>`).join('')}
        <text x="${W - R + 8}" y="${ey + (near ? -6 : 4)}" class="cv">${hrs(cp[cp.length - 1])}</text>
        ${ca.length ? `<text x="${Math.min(x(ca.length - 1) + 8, W - R + 8)}" y="${ay + (near ? 14 : ay > ey ? 14 : -6)}" class="cv a">${hrs(ca[ca.length - 1])}</text>` : ''}`;
    }
    const diff = st && ca.length ? ca[ca.length - 1] - cp[ca.length - 1] : 0;
    hours = `<div class="panel chart"><div class="hd"><h2>${st ? 'Hours: planned against logged' : 'Planned hours by half-month'}</h2><span class="note">${st ? (ca.length ? (Math.abs(diff) < 1 ? 'On plan so far' : hrs(Math.abs(diff)) + (diff > 0 ? ' more' : ' fewer') + ' than planned so far') : 'Nothing logged yet') : hrs(sum(plan, v => v)) + ' in total'}</span></div>
      <div class="bd">${st ? '<div class="cleg"><span><i class="plan"></i>Planned, running total</span><span><i class="act"></i>Logged, running total</span></div>' : ''}
      <svg viewBox="0 0 ${W} ${Ht}" role="img" aria-label="${st ? 'Running total of planned and logged staff hours by half-month' : 'Planned staff hours in each half-month'}">${grid.join('')}${xl}${marks}</svg></div></div>`;
  }
  if (!s.started) { // before the start: who carries the work, largest first
    const who = l => l.person_id ? pname(l.person_id) : ((H.R(l.role_id) || {}).name || 'Role') + ' (role)', by = {};
    for (const l of s.lines) if (+l.hours > 0) by[who(l)] = (by[who(l)] || 0) + +l.hours;
    const all = Object.entries(by).sort((a, b) => b[1] - a[1]), tot = sum(all, x => x[1]), rows = all.length > 8 ? [...all.slice(0, 7), [`${all.length - 7} others`, sum(all.slice(7), x => x[1])]] : all, max = Math.max(...rows.map(x => x[1]), 1);
    if (tot > 0) hours = `<div class="panel chart"><div class="hd"><h2>Who does the work</h2><span class="note">${hrs(tot)} of staff time, ${all.length} ${all.length === 1 ? 'person or role' : 'people or roles'}</span></div>
      <div class="bd"><table class="hbar" role="img" aria-label="Planned staff hours for each person or role"><tbody>${rows.map(([n, v]) => `<tr title="${esc(n)}: ${hrs(v)}, ${pct(v / tot)} of the staff hours"><td>${esc(n)}</td><td class="b"><i style="width:${Math.max(1, v / max * 100)}%"></i></td><td class="n">${hrs(v)}</td><td class="n mut">${pct(v / tot)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  let split = '';
  if (m && !int && +s.price > 0) {
    const f = s.started ? s.forecast : s.base, price = +s.price, c = C(), staff = +(c ? f.staff_cost : f.staff_price) || 0, oh = +(c ? f.overhead : f.indirect) || 0, other = Math.max(0, (+(c ? f.own : f.cost) || 0) - staff - oh), mg = +f.margin || 0, whole = Math.max(price, staff + other + oh);
    const seg = [[c ? (H.estCost() ? 'Staff cost, estimated' : 'Our staff cost') : 'Staff time at client rates', staff, 's1'], ['Pro forecasters and other costs', other, 's2'], [c ? 'Overhead on our costs' : 'Indirect', oh, 's3'], [mg >= 0 ? (c ? 'Margin' : 'Above client rates') : c ? 'Over the price' : 'Below client rates', Math.abs(mg), mg >= 0 ? 'mg' : 'neg']].filter(x => x[1] > 0);
    split = `<div class="panel chart"><div class="hd"><h2>Where the price goes</h2><span class="note">${s.started ? (p.stage === 'completed' ? 'Final figures' : 'Forecast at completion') : 'As budgeted'} · price ${money(price)}</span></div>
      <div class="bd stack" style="gap:14px"><div class="sbar" role="img" aria-label="${c ? 'Split of the price into costs and margin' : 'Split of the price at client rates'}">${seg.map(([l, v, c]) => `<i class="${c}" style="flex:${v / whole}" title="${l}: ${money(v)}, ${pct(v / price)} of the price"></i>`).join('')}</div>
      <table class="sleg"><tbody>${seg.map(([l, v, c]) => `<tr><td><i class="${c}"></i>${l}</td><td class="n">${money(v)}</td><td class="n">${pct(v / price)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  return hours || split ? `<div class="pcharts">${hours}${split}</div>` : '';
}
// Scenarios of a quote, side by side. On an open quote each one opens in the editor; afterwards they are a record of what was considered.
function scenariosPanel(p, int) {
  const X = H.scn, list = X ? X.of(p.id) : []; if (!list.length) return '';
  const open = p.stage === 'quote', ids = [...(open ? ['main'] : []), ...list.map(x => x.id)], nm = id => id === 'main' ? X.mainName(p) : list.find(x => x.id === id).name;
  const head = ids.map(id => `<th class="n ${id === 'main' ? 'on' : ''}">${open ? `<button class="linkb" data-act="p-edit" data-m="revise" data-v="${p.id}" data-scn="${id === 'main' ? '' : id}">${esc(nm(id))}</button>` : `<b>${esc(nm(id))}</b>`}<small>${id === 'main' ? 'Main' : ''}</small></th>`).join('');
  const who = l => l.person_id ? pname(l.person_id) : ((H.R(l.role_id) || {}).name || 'Role') + ' (role)';
  const lines = x => { const sc = x.scope || {}, st = (sc.staff || []).filter(l => +l.hours > 0), pro = sc.pro || [], co = sc.costs || [];
    return `<details class="note" style="padding:0 16px 12px"><summary style="cursor:pointer">What “${esc(x.name)}” contained</summary><table style="margin-top:8px"><tbody>
      ${st.map(l => `<tr><td>${esc(who(l))}</td><td class="wrapc">${esc(l.note || '')}</td><td class="n">${hrs(+l.hours)}</td></tr>`).join('')}
      ${pro.map(f => `<tr><td>${esc(f.label || 'Pro forecasters')}</td><td class="wrapc">${+f.forecasters} × ${+f.hours_each} h at ${money(f.rate)}/h</td><td class="n">${money(f.forecasters * f.hours_each * f.rate)}</td></tr>`).join('')}
      ${co.map(e => `<tr><td>${esc(e.label || CATS[e.category])}</td><td class="wrapc">${esc(e.note || '')}</td><td class="n">${money(e.amount)}</td></tr>`).join('')}
      ${st.length + pro.length + co.length ? '' : '<tr><td class="mut">Nothing in it.</td></tr>'}</tbody></table></details>`; };
  return `<div class="panel" id="scn"><div class="hd"><h2>Scenarios</h2><span class="note">${open ? 'Only the main one counts for Capacity and Schedule, and becomes the project when the quote is won'
    : (p.stage === 'lost' ? 'The quote was lost' : 'The project was won') + ' with “' + esc(X.mainName(p)) + '”. These are the other scenarios, as they stood that day'}</span></div>
    <div class="scroll"><table class="scn"><thead><tr><th></th>${head}</tr></thead><tbody>${X.rows(ids, id => (det.scn || {})[id], id => id === 'main' ? [p.start_date, p.end_date] : X.dates(id), 'main', int)}</tbody></table></div>
    ${open ? '' : list.map(lines).join('')}</div>`;
}
// The signed price, and changing it when the contract is amended: admins and project admins, active projects only, with a reason and a date.
function priceBlock(p, s, price, fin) {
  const can = H.seesAll() && p.stage === 'active', ed = (pcEdit === p.id || (pcEdit && pcEdit.id === p.id)) && can, hist = det.pc || [];
  const top = `<div class="bd row spread" style="border-top:1px solid var(--line);align-items:center;gap:12px"><dl class="kv" style="margin:0"><dt>Signed price</dt><dd><b>${money(price)}</b>${hist.length ? ` <span class="note">changed ${hist.length === 1 ? 'once' : hist.length + ' times'} since signing</span>` : ''}</dd></dl>
    ${can && !ed ? `<button class="sm" data-act="p-pc-edit" data-v="${p.id}">Change signed price</button>` : ''}</div>`;
  const form = ed ? `<div class="bd stack" style="gap:12px;border-top:1px solid var(--line)"><p class="note" style="margin:0">Use this when the contract itself changes, for example an amendment or added scope. Budget changes go through Reforecast instead.</p>
    <div class="row" style="align-items:flex-end;gap:12px;flex-wrap:wrap"><label class="f">New signed price<input id="pc-price" type="text" inputmode="decimal" data-money autocomplete="off" value="${H.mval(price)}"></label>
      <label class="f">Applies from${dateField('pc-on', '', usd(today()))}</label>
      <label class="f" style="flex:1 1 260px;min-width:220px">Reason<input id="pc-reason" type="text" maxlength="300" autocomplete="off" placeholder="e.g. Amendment 1 adds a third run"></label></div>
    <div class="row"><button class="primary" data-act="p-pc-save" data-v="${p.id}">Save new price</button><button data-act="p-pc-cancel">Cancel</button></div></div>` : '';
  const list = hist.length ? `<div class="scroll" style="border-top:1px solid var(--line)"><table><thead><tr><th>Applies from</th><th class="n">From</th><th class="n">To</th><th>Reason</th><th>Changed by</th></tr></thead><tbody>
    ${hist.slice().reverse().map(x => `<tr><td>${dlabel(x.effective_on)}</td><td class="n">${x.old_price == null ? '–' : money(x.old_price)}</td><td class="n">${money(x.new_price)}</td><td class="wrapc">${esc(x.reason)}</td><td>${esc(pname(x.changed_by))} <span class="note">${tlabel(x.changed_at)}</span></td></tr>`).join('')}</tbody></table></div>` : '';
  return top + form + list;
}
function closePc() { const el = $('#pc-dlg'); if (el) el.remove(); }
function viewProject(id) {
  const p = D().projects.find(x => x.id === id), s = ov[id];
  if (!p || !s) return `<div class="panel"><div class="hd"><h2>Not available</h2></div><div class="bd"><p class="sub">This project does not exist, or it is not one you own or coordinate.</p><a class="back" href="#projects">← Projects</a></div></div>`;
  if (det.id !== id) { if (!busy) { busy = true; loadDetail(id).then(() => { busy = false; H.render(); }); } return '<p class="sub">Loading the project…</p>'; }
  const m = M(), int = s.internal, cost = C(), hOnly = !m || (int && !cost), st = s.started, fin = p.stage === 'completed', h = HEALTH[s.health], price = +s.price || 0;
  const list = pays.filter(x => x.project_id === id), y = payTotals(list), a = s.actual || {}, f = s.forecast || {}, base = s.base || {};
  const parent = p.follow_on_of && D().projects.find(x => x.id === p.follow_on_of), kids = D().projects.filter(x => x.follow_on_of === id);
  const coords = D().coords.filter(c => c.project_id === id).map(c => pname(c.person_id));
  // What can be done with the project sits apart from what it is: buttons by the title, and for an open quote a panel of its own for the decision.
  const clean = !det.ph.some(x => x.source === 'log') && !det.hours.length && !det.actual.length && !det.pc.length && !list.some(x => x.status !== 'planned') && !(H.deliv && H.deliv.forProject(id).length); // nothing recorded yet, so it can still go back to a quote
  let actions = '';
  if (p.stage === 'quote') actions = `${H.quote.projectActions(p)}<button ${m ? '' : 'class="primary"'} data-act="p-edit" data-m="revise" data-v="${id}">${!m ? 'Revise hours and costs' : int ? 'Revise plan' : 'Revise quote'}</button>`;
  if (p.stage === 'active') actions = `<button class="primary" data-act="p-edit" data-m="reforecast" data-v="${id}">Reforecast</button>${m ? `<button data-act="p-edit" data-m="correct" data-v="${id}">Correct original budget</button><button data-act="p-stage" data-o="completed" data-v="${id}">Mark as completed</button>` : ''}${H.quote.reopenButton(p, clean)}`;
  if (p.stage === 'lost') actions = H.quote.reopenButton(p);
  const prog = gname(p.programme_id), ed = hdEdit === id && H.seesAll(), fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const details = `<div class="panel" id="p-details"><div class="hd"><h2>Details</h2>${H.seesAll() ? `<button class="sm" data-act="p-hd" data-v="${ed ? '' : id}">${ed ? 'Done' : 'Edit'}</button>` : ''}</div>
    <div class="bd stack" style="gap:14px"><dl class="facts">
      ${fact(int ? 'Kind' : 'Client', int ? 'Internal and misc. project' : p.client_id ? `<a class="lnk" href="#client-${p.client_id}">${esc(cname(p))}</a>` : esc(cname(p)))}${fact('Dates', dlabel(p.start_date) + ' to ' + dlabel(p.end_date))}${fact('Owner', esc(pname(p.owner_id)))}${fact('Coordinators', coords.length ? coords.map(esc).join(', ') : '–')}
      ${fact('Programme', ed ? `<select id="p-prog" data-proj="${id}" aria-label="Part of programme"><option value="">None</option>${(D().programmes || []).map(g => `<option value="${g.id}" ${p.programme_id === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` : prog ? `<a class="lnk" href="#programme-${p.programme_id}">${esc(prog.name)}</a>` : '–')}
      ${ed && H.isAdmin() ? fact('Product', `<label class="row" style="gap:8px"><input type="checkbox" id="p-product" data-proj="${id}" ${p.is_product ? 'checked' : ''}><span>This is also a product</span></label>`) : ''}
      ${parent ? fact('Follow-on of', `<a class="lnk" href="#project-${parent.id}">${esc(parent.name)}</a>`) : ''}${kids.length ? fact('Follow-on projects', kids.map(k => `<a class="lnk" href="#project-${k.id}">${esc(k.name)}</a>`).join(', ')) : ''}</dl>
      ${ed && H.me.is_super ? superEdit(p) : ''}
      <p class="note" style="margin:0">${ed ? 'Programme' + (H.isAdmin() ? ' and product' : '') + ' are saved as soon as you change them.' + (H.me.is_super ? '' : (p.stage === 'quote' ? ' Kind, client, dates' : ' Dates') + ', owner and coordinators are changed with “' + (p.stage === 'quote' ? 'Revise quote' : 'Reforecast') + '”.') : `Created by ${esc(pname(p.created_by))} on ${tlabel(p.created_at)} · Last changed by ${esc(pname(p.updated_by))} on ${tlabel(p.updated_at)}`}</p></div></div>`;
  const stage = fin ? '(final)' : st ? '(forecast)' : '(budget)';
  const stats = hOnly ? `
    <div class="stat"><span>Staff hours budgeted</span><b>${hrs(s.hours)}</b><small>${s.lines.length} people or roles</small></div>
    <div class="stat"><span>Hours logged</span><b>${st ? hrs(s.actual_hours) : '–'}</b><small>${st ? pct(+s.elapsed) + ' of the schedule has passed' : 'not started'}</small></div>
    <div class="stat"><span>Forecast hours</span><b>${st ? hrs(+s.actual_hours + +s.remaining_hours) : hrs(s.hours)}</b><small>logged plus still planned</small></div>
    <div class="stat"><span>Pro forecaster and other costs</span><b>${money(+s.pro.budget + +s.markup.budget + +s.pass.budget)}</b><small>${st ? money(+s.pro.actual + +s.markup.actual + +s.pass.actual) + ' recorded so far' : 'budgeted'}</small></div>`
  : int ? `
    <div class="stat"><span>Budget at cost</span><b>${money(st ? base.own : s.own)}</b><small>${hrs(s.hours)} planned</small></div>
    <div class="stat ${spentTone(s)}"><span>Spent to date</span><b>${st ? money(a.own) : '–'}</b><small>${st ? (noBudget(s) ? 'no budget set, ' : pct(+s.consumed) + ' of budget, ') + pct(+s.elapsed) + ' of schedule' : 'not started'}</small></div>
    <div class="stat"><span>Forecast at completion</span><b>${money(f.own)}</b><small>${st ? (s.over >= 0 ? '+' : '−') + pct(Math.abs(s.over)) + ' against the original budget' : 'at today’s cost rates'}</small></div>
    <div class="stat"><span>Hours logged</span><b>${st ? hrs(s.actual_hours) : '–'}</b><small>${s.hours_assumed ? 'assumed to plan' : +s.hours_estimated ? 'includes ' + hrs(s.hours_estimated) + ' estimated' : 'from time logs'}</small></div>` : `
    <div class="stat"><span>${s.contracted ? 'Signed price' : 'Quoted price'}</span><b>${money(price)}</b><small>${st ? 'of which pass-through ' + money(s.pass.budget) : 'suggested ' + money(s.suggested)}</small></div>
    <div class="stat"><span>Budget at client rates</span><b>${money(s.budget)}</b><small>${hrs(s.hours)} of staff time</small></div>
    <div class="stat ${spentTone(s)}"><span>Spent to date</span><b>${st ? money(a.cost) : '–'}</b><small>${st ? (noBudget(s) ? 'no budget set, ' : pct(+s.consumed) + ' of budget, ') + pct(+s.elapsed) + ' of schedule' : 'not started'}</small></div>
    <div class="stat ${!price ? '' : cost ? (f.margin < 0 ? 'bad' : htone(s.health) || mtone(+f.margin)) : st && f.margin < base.margin - 0.5 ? 'warn' : ''}"><span>${cost ? 'Margin' : VS} ${stage}</span><b class="${mcls(f.margin)}">${price ? mshow(f.margin, price) : '–'}</b><small>${money(cost ? f.margin : Math.abs(f.margin))}${st && price ? ' · budget ' + low(mshow(base.margin, price)) : ''}</small></div>
    <div class="stat"><span>Invoiced</span><b>${st ? money(y.inv) : '–'}</b><small>${st ? money(y.paid) + ' paid' : (list.length + ' instalment' + (list.length === 1 ? '' : 's') + ' planned')}</small></div>`;
  const dv = (bud, fc, costRow) => { const d = fc - bud, bad = costRow ? d > 0.5 : d < -0.5; return `<td class="n ${bad ? 'neg' : Math.abs(d) > 0.5 ? 'pos' : ''}">${Math.abs(d) < 0.5 ? '–' : (d > 0 ? '+' : '−') + money(Math.abs(d))}</td>`; };
  const crow = (l, bud, act, fc) => `<tr><td>${l}</td><td class="n">${money(bud)}</td><td class="n">${money(act)}</td><td class="n">${money(fc)}</td>${dv(+bud, +fc, true)}</tr>`;
  const margin = m && st && !int ? `<div class="panel"><div class="hd"><h2>${cost ? 'Margin' : VS}: budget against actual</h2><span class="note${cost && !H.estCost() ? '' : ' keep'}">${H.estCost() ? EST_NOTE : cost ? 'At what it costs us.' : VS_NOTE} ${fin ? 'Final figures.' : 'Forecast = actual to date plus the remaining plan' + (cost && !H.estCost() ? ' at today’s cost rates.' : '.')}</span></div><div class="scroll"><table class="tc4">
    <thead><tr><th></th><th class="n">Original budget</th><th class="n">Actual to date</th><th class="n">${fin ? 'Final' : 'Forecast at completion'}</th><th class="n">Difference</th></tr></thead><tbody>
    <tr><td>Price</td><td class="n">${money(price)}</td><td class="n mut">–</td><td class="n">${money(price)}</td><td class="n">–</td></tr>
    ${cost ? crow(H.estCost() ? 'Staff cost, estimated' : 'Staff cost', base.staff_cost, a.staff_cost, f.staff_cost) : crow('Staff time', base.staff_price, a.staff_price, f.staff_price)}${crow('Pro forecasters', base.pro, s.pro.actual, s.pro.forecast)}${crow('Other costs', base.markup, s.markup.actual, s.markup.forecast)}${crow('Pass-through', base.pass, s.pass.actual, s.pass.forecast)}${cost ? crow('Overhead (' + pct(+s.oh_staff_pct) + ' of staff, ' + pct(+s.oh_other_pct) + ' of other costs)', base.overhead, a.overhead, f.overhead) : crow('Indirect (' + pct(+s.indirect_pct) + ')', base.indirect, a.indirect, f.indirect)}
    <tr class="total"><td>${cost ? 'Margin' : VS}</td><td class="n">${mrg(+base.margin, price)}</td><td class="n mut">–</td><td class="n ${mcls(f.margin)}">${mrg(+f.margin, price)}</td>${dv(+base.margin, +f.margin, false)}</tr></tbody></table></div></div>` : '';
  const paidOut = +s.pass.actual || 0, toDate = (+(cost ? a.own : a.cost) || 0) - paidOut, dels = H.deliv ? H.deliv.forProject(id) : [];
  const pe = payEdit && payEdit.id === id && p.stage === 'active';
  const payments = int || !m ? '' : `<div class="panel" id="p-pays"><div class="hd"><h2>Invoices and payments</h2>${pe ? '<span class="note">Editing the schedule</span>' : p.stage === 'active' ? `<button class="sm" data-act="p-ye" data-v="${id}">Edit schedule</button>` : `<span class="note">${st ? 'Amounts are fixed by the contract' : 'Draft schedule. Edit it with Revise quote'}</span>`}</div>
    ${pe ? payForm(id, price) : list.length ? `<div class="scroll"><table class="tc2"><thead><tr><th>Instalment</th><th class="n">Service</th><th class="n">Pass-through</th><th>Expected invoice date</th>${st ? '<th>Raised when</th>' : ''}<th>Status</th><th></th></tr></thead><tbody>
    ${list.map(x => { const ps = st ? payStatus(x) : ['', 'Planned']; return `<tr><td>${esc(x.label)}</td><td class="n">${+x.service_amount ? money(x.service_amount) : '–'}</td><td class="n">${+x.pass_amount ? money(x.pass_amount) : '–'}</td><td>${dlabel(x.due_date)}</td>${st ? `<td><select data-paydel="${x.id}" aria-label="Raised when" style="max-width:240px"><option value="">On a date</option>${dels.map(d => `<option value="${d.id}" ${x.deliverable_id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></td>` : ''}<td><span class="pill ${ps[0]}">${ps[1]}</span>${st && H.deliv && H.deliv.isReady(x) ? ' <span class="pill watch">Ready to invoice</span>' : ''}</td>
      <td>${!st ? '' : (x.status === 'paid' ? '' : `<button class="sm" data-act="p-pay" data-o="${x.status === 'planned' ? 'invoiced' : 'paid'}" data-v="${x.id}">${x.status === 'planned' ? 'Mark invoiced' : 'Mark paid'}</button> `) + (x.status === 'planned' ? '' : `<button class="sm" data-act="p-pay" data-o="undo" data-v="${x.id}">${x.status === 'paid' ? 'Undo paid' : 'Undo invoiced'}</button>`)}</td></tr>`; }).join('')}
    <tr class="total"><td>Total</td><td class="n">${money(y.svc)}</td><td class="n">${money(y.pas)}</td><td colspan="${st ? 4 : 3}">${Math.abs(y.sched - price) > 1 ? `<span class="neg">Schedule is ${money(Math.abs(y.sched - price))} ${y.sched > price ? 'above' : 'below'} the price of ${money(price)}</span> ${st ? `<button class="sm" data-act="p-fit" data-v="${id}">Fit last instalment</button>` : ''}` : 'Matches the price'}</td></tr></tbody></table></div>` : `<div class="bd"><p class="note">No payment schedule yet.${st ? '' : ' Add one with Revise quote.'}</p></div>`}
    ${st ? `<div class="bd two" style="border-top:1px solid var(--line);gap:14px 48px"><dl class="kv"><dt class="cap-h">Service</dt><dt>Service invoiced</dt><dd>${money(y.invS)} of ${money(y.svc)}</dd><dt>Service paid</dt><dd>${money(y.paidS)}</dd><dt>${cost ? 'Our cost to date' : 'Spent to date at client rates'}, without pass-through</dt><dd>${money(toDate)}</dd><dt>Service invoiced minus ${cost ? 'cost' : 'spent'} to date</dt><dd class="${y.invS < toDate ? 'neg' : ''}">${money(y.invS - toDate)}</dd></dl>
      <dl class="kv"><dt class="cap-h">Pass-through</dt><dt>Pass-through invoiced</dt><dd>${money(y.invP)} of ${money(y.pas)}</dd><dt>Pass-through collected</dt><dd>${money(y.paidP)}</dd><dt>Pass-through paid out by us</dt><dd>${money(paidOut)}</dd><dt>Paid out but not yet collected</dt><dd class="${paidOut - y.paidP > 0 ? 'neg' : ''}">${money(Math.max(0, paidOut - y.paidP))}</dd></dl></div>` : ''}</div>`;
  const cat = hOnly ? [['Pro forecasters', s.pro.budget, s.pro.actual], ['Other costs', s.markup.budget, s.markup.actual]].concat(int ? [] : [['Pass-through', s.pass.budget, s.pass.actual]])
    : int ? [['Staff time at cost', s.staff_price, a.staff_price], ['Pro forecasters', s.pro.budget, s.pro.actual], ['Other costs', s.markup.budget, s.markup.actual]]
    : [['Staff time', s.staff_price, a.staff_price], ['Pro forecasters', s.pro.budget, s.pro.actual], ['Other costs', s.markup.budget, s.markup.actual], ['Indirect (' + pct(+s.indirect_pct) + ')', s.indirect, a.indirect], ['Pass-through', s.pass.budget, s.pass.actual]];
  const bva = (bud, act) => { bud = +bud || 0; act = +act || 0; return `<td class="n">${money(bud)}</td>${st ? `<td class="n">${money(act)}</td><td><div class="bar ${act > bud ? 'over' : ''}"><i style="width:${bud ? Math.min(100, act / bud * 100) : 0}%"></i></div></td><td class="n ${act > bud ? 'neg' : ''}">${money(bud - act)}</td>` : ''}`; };
  const totB = !hOnly ? s.budget : +s.pro.budget + +s.markup.budget + +s.pass.budget, totA = !hOnly ? a.cost : +s.pro.actual + +s.markup.actual + +s.pass.actual;
  const hasCR = s.lines.some(l => l.client_rate != null), hasCost = s.lines.some(l => l.cost_rate != null);
  const team = s.lines.map(l => { const pe = l.person_id && H.P(l.person_id), role = pe ? H.TM(pe.team_id) : H.R(l.role_id), fc = +l.actual_hours + +l.remaining_hours;
    return `<tr><td>${pe ? esc(pe.name) : '<span class="mut">Person not decided</span>'}${l.note ? `<div class="note" style="white-space:normal;max-width:260px">${esc(l.note)}</div>` : ''}</td><td>${role ? esc(role.name) + (pe ? '' : ' (role)') : '–'}</td><td>${l.manual ? 'By hand' : 'Even'}</td>
      ${hasCR ? `<td class="n">${money(l.client_rate)}/h</td>` : ''}${hasCost ? `<td class="n">${money(l.cost_rate)}/h</td>` : ''}<td class="n">${hrs(l.hours)}</td>
      ${st ? `<td class="n">${hrs(l.actual_hours)}</td><td><div class="bar ${+l.actual_hours > +l.hours ? 'over' : ''}"><i style="width:${+l.hours ? Math.min(100, l.actual_hours / l.hours * 100) : 0}%"></i></div></td><td class="n">${hrs(l.remaining_hours)}</td><td class="n ${fc > +l.hours + .5 ? 'neg' : ''}">${hrs(fc)}</td>` : ''}</tr>`; }).join('');
  const tname = { pro: 'Pro forecaster payment', markup: 'Other cost', pass: 'Pass-through paid out' };
  const costs = st ? `<div class="panel"><div class="hd"><h2>Costs recorded</h2><span class="note">Entered by hand for now. Ramp and QuickBooks can feed this later</span></div><div class="scroll"><table>
    <thead><tr><th>Date</th><th>Description</th><th>Type</th><th class="n">Amount</th></tr></thead><tbody>
    ${det.actual.map(e => `<tr><td>${dlabel(e.cost_date)}</td><td>${esc(e.label)}</td><td>${tname[e.type]}</td><td class="n">${money(e.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">Nothing recorded yet.</td></tr>'}
    ${p.stage === 'active' ? `<tr><td>${dlabel(today())}</td><td><input id="act-l" placeholder="Description" aria-label="Description" style="width:100%"></td><td><select id="act-t" aria-label="Type">${Object.entries(tname).filter(([k]) => !int || k !== 'pass').map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></td><td class="n"><input id="act-a" type="text" inputmode="decimal" data-money autocomplete="off" placeholder="0" aria-label="Amount" style="width:110px"> <button class="sm" data-act="p-cost" data-v="${id}">Record</button></td></tr>` : ''}</tbody></table></div></div>` : '';
  if (ptabId !== id) { ptabId = id; ptab = 'overview'; } // another project opens on Overview
  // The page is split into tabs. Money only exists for people who see money, on client projects.
  const delivery = `${H.deliv ? H.deliv.panel(id, { contract: det.money.contract_url, internal: int }) : ''}${hoursPanel(p, s)}${costs}`;
  const cu = det.money.contract_url || '', cte = ctEdit === id || !cu;
  const contract = m && st && !int ? `<div class="panel" id="p-contract"><div class="hd"><h2>Signed contract</h2>${cu && !cte ? `<button class="sm" data-act="p-ct-edit" data-v="${id}">Edit</button>` : ''}</div>
    <div class="bd row" style="align-items:flex-end;gap:12px">${cte ? `<label class="f" style="flex:1;min-width:220px">Link to the signed contract<input id="contract" type="text" inputmode="url" autocomplete="off" value="${esc(cu)}" placeholder="Paste the Drive or Dropbox link"></label>
      <button class="primary" data-act="p-ct-save" data-v="${id}">${cu ? 'Save link' : 'Add link'}</button>${cu ? '<button data-act="p-ct-cancel">Cancel</button>' : ''}`
      : `<a class="lnk" href="${esc(cu)}" target="_blank" rel="noopener">Open the signed contract</a><span class="note" style="overflow-wrap:anywhere">${esc(cu)}</span>`}</div>${priceBlock(p, s, price, fin)}</div>` : '';
  const tabs = [['overview', 'Overview'], ['budget', 'Budget'], ['delivery', 'Delivery'], ...(margin || payments ? [['money', 'Money']] : [])], tab = tabs.some(t => t[0] === ptab) ? ptab : 'overview';
  return `<a class="back" href="#projects">← Projects</a>
  <div class="row spread" style="align-items:flex-start"><div class="row"><h1>${esc(p.name)}</h1>${p.code ? `<button class="sm pid" data-act="p-copy" data-v="${esc(p.code)}" title="Copy a link to this project" aria-label="Project ${esc(p.code)}, copy a link to it">${esc(p.code)}</button>` : ''}<span class="pill ${pillCls(p)}">${stageName(p)}</span>${p.is_product ? '<span class="pill">Product</span>' : ''}${h ? `<span class="pill ${h[0]}">${h[1]}</span>` : ''}</div>
    <div class="row">${actions}</div></div>
  ${p.description ? `<p style="margin:0;font-size:16px;line-height:1.45;max-width:70ch;color:var(--ink);border-left:3px solid var(--accent);padding-left:12px">${esc(p.description)}</p>` : ''}
  ${H.quote.projectPanels(p)}
  ${details}
  ${tabs.length > 1 ? `<div class="row ptabs" role="tablist" aria-label="Sections of this project">${tabs.map(([k, l]) => `<button role="tab" data-act="p-tab" data-v="${k}" aria-selected="${k === tab}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div>` : ''}
  ${tab === 'overview' ? `<div class="stats">${stats}</div>${charts(p, s, m, int)}${contract}${H.quote.history(p)}`
  : tab === 'money' ? `${margin}${payments}`
  : tab === 'delivery' ? (delivery || '<div class="panel"><div class="bd"><p class="sub" style="margin:0">Nothing here yet. Deliverables, hours worked and recorded costs appear once the project has them.</p></div></div>')
  : `  <div class="panel"><div class="hd"><h2>Budget ${st ? 'against actual ' : ''}by category</h2><span class="note">${hOnly ? 'Staff time is shown in hours, below' : int ? 'At cost rates' : 'At client rates'}${s.reforecast ? ' · latest reforecast' : ''}</span></div><div class="scroll"><table class="tcl">
    <thead><tr><th>Category</th><th class="n">Budget</th>${st ? '<th class="n">Actual</th><th>Used</th><th class="n">Remaining</th>' : ''}</tr></thead>
    <tbody>${cat.map(r => `<tr><td>${r[0]}</td>${bva(r[1], r[2])}</tr>`).join('')}<tr class="total"><td>Total</td>${bva(totB, totA)}</tr></tbody></table></div></div>
  <div class="panel"><div class="hd"><h2>Team and hours</h2><span class="note">${st && s.hours_assumed ? 'No time sheet data yet, so past half-months are shown as run to plan' : 'Actual hours come from time logs'}</span></div><div class="scroll"><table class="tcl">
    <thead><tr><th>Person</th><th>Team</th><th>Spread</th>${hasCR ? '<th class="n">Client rate</th>' : ''}${hasCost ? '<th class="n">Cost rate today</th>' : ''}<th class="n">Budget</th>${st ? '<th class="n">Actual</th><th>Used</th><th class="n">Still planned</th><th class="n">Forecast</th>' : ''}</tr></thead>
    <tbody>${team || '<tr><td colspan="9" class="mut">No one on this project yet.</td></tr>'}<tr class="total"><td colspan="${3 + (hasCR ? 1 : 0) + (hasCost ? 1 : 0)}">Total</td><td class="n">${hrs(s.hours)}</td>${st ? `<td class="n">${hrs(s.actual_hours)}</td><td></td><td class="n">${hrs(s.remaining_hours)}</td><td class="n">${hrs(+s.actual_hours + +s.remaining_hours)}</td>` : ''}</tr></tbody></table></div></div>
  ${det.pro.length || det.costs.length ? `<div class="panel"><div class="hd"><h2>Pro forecasters and other costs</h2><span class="note">Budgeted lines</span></div><div class="scroll"><table>
    <thead><tr><th>Line</th><th>Category</th><th>Notes</th><th>Treatment</th><th class="n">Budget</th></tr></thead><tbody>
    ${det.pro.map(x => `<tr><td>${esc(x.label || 'Pro forecasters')}</td><td>Pro forecasters</td><td class="wrapc">${+x.forecasters} × ${+x.hours_each} h at ${money(x.rate)}/h${x.note ? '. ' + esc(x.note) : ''}</td><td>${int ? 'At cost' : 'Marked up'}</td><td class="n">${money(x.forecasters * x.hours_each * x.rate)}</td></tr>`).join('')}
    ${det.costs.map(e => `<tr><td>${esc(e.label || CATS[e.category])}</td><td>${CATS[e.category]}</td><td class="wrapc">${esc(e.note || '')}</td><td>${int ? 'At cost' : e.treatment === 'pass' ? 'Pass-through' : 'Marked up'}</td><td class="n">${money(e.amount)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
  ${scenariosPanel(p, int)}
  <div class="panel"><div class="hd"><h2>Budget history</h2><span class="note">${st ? 'The original budget is the baseline. Reforecasts sit beside it' : 'Every saved quote is kept'}</span></div><div class="scroll"><table>
    <thead><tr><th>Version</th><th>Saved</th><th class="n">Hours</th>${!hOnly ? `<th class="n">Budget</th><th class="n">Price</th>${int ? '' : `<th class="n">${cost ? 'Margin' : VS}</th>`}` : ''}<th>Saved by</th><th>Note</th></tr></thead>
    <tbody>${s.versions.map((v, i) => `<tr><td>${v.kind === 'quote' && i > 0 ? 'Revised quote' : v.kind === 'original' && !v.is_baseline ? 'Original budget (replaced)' : KIND[v.kind]}${v.is_current && s.versions.length > 1 ? ' <span class="mut">· current</span>' : ''}</td><td>${tlabel(v.created_at)}</td><td class="n">${hrs(v.hours)}</td>
      ${!hOnly ? `<td class="n">${v.budget != null ? money(v.budget) : '–'}</td><td class="n">${int || v.price == null ? '–' : money(v.price)}</td>${int ? '' : `<td class="n">${+v.price && v.margin != null ? mshow(v.margin, v.price) : '–'}</td>`}` : ''}<td>${esc(v.by || '–')}</td><td class="wrapc">${esc(v.note)}</td></tr>`).join('')}</tbody></table></div></div>`}`;
}

/* ---------- hours worked (admins and project admins) ---------- */
const r1 = n => Math.round(n * 10) / 10;
function hoursPanel(p, s) {
  if (!H.seesAll() || !s.started) return '';
  const P = H.period, T = today(), last = p.stage === 'completed' || p.end_date < T ? p.end_date : T;
  let per = []; if (p.start_date <= last) for (let n = P.pi(p.start_date); n <= P.pi(last) && per.length < 72; n++) per.push(P.pOf(n));
  for (const r of [...det.hours, ...det.ph]) if (!per.includes(r.period_start)) per.push(r.period_start); per.sort();
  const ids = [...new Set([...s.lines.filter(l => l.person_id).map(l => l.person_id), ...det.hours.map(r => r.person_id), ...det.ph.map(r => r.person_id), ...det.extra])];
  const got = (pid, d) => { const k = pid + '|' + d; if (k in det.typed) return det.typed[k]; const r = det.hours.find(x => x.person_id === pid && x.period_start === d); return r ? String(r1(+r.hours)) : ''; };
  const src = (pid, d, k) => det.ph.find(x => x.person_id === pid && x.period_start === d && x.source === k);
  const eff = (pid, d) => { const l = src(pid, d, 'log'); if (l) return +l.hours; const g = got(pid, d); if (g !== '') return +g || 0; const e = src(pid, d, 'estimate'); return e ? +e.hours : 0; };
  const estH = sum(det.ph.filter(x => x.source === 'estimate'), x => +x.hours), anyLog = det.ph.some(x => x.source === 'log');
  const others = H.db.people.filter(x => !ids.includes(x.id));
  return `<div class="panel" id="hours-panel"><div class="hd"><h2>Hours worked</h2><span class="note">${anyLog ? 'Hours come from each person’s time log' + (estH ? '. ' + hrs(estH) + ' estimated for half-months not logged yet' : '') : det.hours.length ? 'Entered hours are used for actual cost' : 'Nothing logged yet, so past half-months count as run to plan'}</span></div>
    ${!per.length ? '<div class="bd"><p class="note">The project has not started yet.</p></div>' : `<div class="scroll"><table class="hrs stick fold" data-fold="project-hours"><thead><tr><th>Person</th><th class="n">Total</th>${per.map(P.phead).join('')}</tr></thead><tbody>
    ${ids.map(pid => { const pl = det.plan[pid] || {}, tot = sum(per, d => eff(pid, d));
      return `<tr><td><b>${esc(pname(pid))}</b></td><td class="n">${hrs(tot)}</td>${per.map(d => { const l = src(pid, d, 'log'), e = src(pid, d, 'estimate'); return l ? `<td class="hc"><b>${r1(+l.hours)}</b><small>logged</small></td>`
        : `<td class="hc"><input type="number" min="0" step="0.5" data-ah data-p="${pid}" data-s="${d}" value="${esc(got(pid, d))}" placeholder="${e ? r1(+e.hours) : ''}" aria-label="Hours worked by ${esc(pname(pid))} from ${d}"><small>${e && got(pid, d) === '' ? 'estimated' : pl[d] ? 'plan ' + r1(pl[d]) : ''}</small></td>`; }).join('')}</tr>`; }).join('') || `<tr><td colspan="${per.length + 2}" class="mut">No people on this project yet.</td></tr>`}
    </tbody></table></div>
    <div class="bd row" style="border-top:1px solid var(--line)"><button class="primary" data-act="p-hours" data-v="${p.id}">Save hours</button>
      <select id="ah-add" aria-label="Add a person"><option value="">Add a person who is not in the budget…</option>${others.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>
      <span class="note">Hours marked “logged” come from the person’s time log and are changed there. Where someone has not logged a closed half-month, the Hub estimates it from their previous log and shows it in grey; type a number to replace the estimate. Empty cells count as zero. Cost uses each person’s cost rate in that period.</span></div>`}</div>`;
}
const keepTyped = () => { document.querySelectorAll('[data-ah]').forEach(i => { det.typed[i.dataset.p + '|' + i.dataset.s] = i.value; }); };
async function saveHours(id) {
  keepTyped(); const up = [], del = [];
  for (const [k, v] of Object.entries(det.typed)) { const [person_id, period_start] = k.split('|'), had = det.hours.find(x => x.person_id === person_id && x.period_start === period_start);
    if (v === '' || v == null) { if (had) del.push({ person_id, period_start }); }
    else if (!had || +had.hours !== +v) up.push({ project_id: id, person_id, period_start, hours: Math.max(0, +v || 0), source: 'manual' }); }
  if (!up.length && !del.length) { toast('Nothing to save'); return; }
  if (up.length) { const { error } = await sb.from('actual_hours').upsert(up, { onConflict: 'project_id,person_id,period_start' }); if (error) return fail('Could not save the hours', error); }
  for (const d of del) { const { error } = await sb.from('actual_hours').delete().eq('project_id', id).eq('person_id', d.person_id).eq('period_start', d.period_start); if (error) return fail('Could not remove hours', error); }
  toast('Hours saved'); await refresh(id);
}

/* ---------- page hooks ---------- */
H.proj = { ov: () => ov, pays: () => pays, dateField, refresh, payTotals: id => payTotals(pays.filter(x => x.project_id === id)), HEALTH, stageName, pillCls, setFilter: k => { filter = k; }, setTab: k => { ptab = k; } }; // setFilter: Home's "See my projects" link opens the list on Mine
H.pages.projects = { load, view: viewList };
H.pages.project = { view: h => viewProject(h.slice(8)) };

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'TR' && e.target.closest('a,input,select,textarea,button,label')) return;
  const a = t.dataset.act, v = t.dataset.v, o = t.dataset.o;
  if (a === 'p-copy') { // the short link, for pasting into Slack; whoever opens it sees the project with their own access
    const url = location.origin + location.pathname + '#' + v;
    try { await navigator.clipboard.writeText(url); toast('Link copied: ' + url); } catch (err) { toast('Copy this link: ' + url); }
    return;
  }
  if (a === 'p-hd') { hdEdit = v || null; H.render(); }
  else if (a === 'sa-save') {
    if (!H.me.is_super) return; const p = D().projects.find(x => x.id === v); if (!p) return;
    const name = $('#sa-name').value.trim(), type = $('#sa-type').value, client = $('#sa-client').value || null, sd = parseUS($('#sa-start').value), ed = parseUS($('#sa-end').value);
    const stop = (id, msg) => { toast(msg); const el = $('#' + id); if (el) { el.classList.add('bad'); el.focus(); } };
    if (!name) return stop('sa-name', 'A project needs a name');
    if (type === 'client' && !client) return stop('sa-client', 'A client project needs a client');
    if (!sd) return stop('sa-start', 'Enter the start date as MM/DD/YYYY'); if (!ed) return stop('sa-end', 'Enter the end date as MM/DD/YYYY');
    if (ed <= sd) return stop('sa-end', 'The end date is before the start date');
    if (!['01', '16'].includes(sd.slice(8))) return stop('sa-start', 'Projects start on the 1st or the 16th of a month');
    const last = new Date(Date.UTC(+ed.slice(0, 4), +ed.slice(5, 7), 0)).getUTCDate(); if (+ed.slice(8) !== 15 && +ed.slice(8) !== last) return stop('sa-end', 'Projects end on the 15th or the last day of a month');
    const row = { name, type, client_id: client, stage: $('#sa-stage').value, owner_id: $('#sa-owner').value, start_date: sd, end_date: ed, description: $('#sa-desc').value.trim() };
    const changed = Object.keys(row).filter(k => (row[k] ?? null) !== (p[k] ?? null)); if (!changed.length) { toast('Nothing changed'); return; }
    if ((changed.includes('type') || changed.includes('stage')) && !confirm('Change the ' + changed.filter(k => k === 'type' || k === 'stage').map(k => k === 'type' ? 'kind' : 'stage').join(' and ') + ' of ' + p.name + '? Budgets, prices and payment schedules are not recalculated.')) return;
    const { error } = await sb.from('projects').update(row).eq('id', v); if (error) return fail('Could not save the project', error);
    toast('Project saved'); await refresh(v);
  }
  else if (a === 'p-tab') { ptab = v; H.render(); }
  else if (a === 'p-ct-edit') { ctEdit = v; H.render(); const i = $('#contract'); if (i) i.focus(); }
  else if (a === 'p-ct-cancel') { ctEdit = null; H.render(); }
  else if (a === 'p-ct-save') { const url = ($('#contract').value || '').trim();
    if (url && !/^https?:\/\/\S+$/i.test(url)) { toast('Paste the full link, starting with https://'); $('#contract').focus(); return; }
    const { error } = await sb.from('project_money').update({ contract_url: url }).eq('project_id', v); if (error) return fail('Could not save the contract link', error);
    toast(url ? 'Contract link saved' : 'Contract link removed'); det.money.contract_url = url; ctEdit = null; H.render(); }
  else if (a === 'p-pc-edit') { pcEdit = v; H.render(); const i = $('#pc-reason'); if (i) i.focus(); }
  else if (a === 'p-pc-cancel') { pcEdit = null; closePc(); H.render(); }
  else if (a === 'p-pc-x') { if (pcEdit && pcEdit.id) pcEdit = pcEdit.id; closePc(); }
  else if (a === 'p-pc-save') { // check here, then ask before changing: the price is what the contract says
    const s = ov[v], old = +(s && s.price) || 0, np = H.num($('#pc-price').value), on = parseUS($('#pc-on').value), why = ($('#pc-reason').value || '').trim();
    const stop = (el, msg) => { toast(msg); const i = $('#' + el); if (i) { i.classList.add('bad'); i.focus(); } };
    if (!(np >= 0) || $('#pc-price').value.trim() === '') return stop('pc-price', 'Enter the new signed price');
    if (Math.abs(np - old) < 0.005) return stop('pc-price', 'The new price is the same as the current one');
    if (!on) return stop('pc-on', 'Enter the date as MM/DD/YYYY');
    if (on > today()) return stop('pc-on', 'The date cannot be in the future');
    if (!why) return stop('pc-reason', 'Add the reason, for example the contract amendment');
    pcEdit = { id: v, np, on, why }; const y = payTotals(pays.filter(x => x.project_id === v));
    closePc(); $('#app').insertAdjacentHTML('beforeend', `<div class="modal" id="pc-dlg"><div class="panel"><div class="hd"><h2>Change the signed price?</h2></div><div class="bd stack" style="gap:14px">
      <p style="margin:0">${money(old)} → <b>${money(np)}</b> (${np > old ? '+' : '−'}${money(Math.abs(np - old))}), from ${dlabel(on)}.</p>
      <ul class="chg"><li>Margin and the price shown everywhere use the new price.</li><li>The change, its reason and who made it are kept in the price history.</li>${Math.abs(y.sched - np) > 1 ? `<li>The invoice schedule adds up to ${money(y.sched)}, not the new price. Adjust it afterwards with Fit last instalment.</li>` : ''}</ul>
      <div class="row"><button class="primary" data-act="p-pc-go" data-v="${v}">Change price</button><button data-act="p-pc-x">Cancel</button></div></div></div></div>`); }
  else if (a === 'p-pc-go') { const c = pcEdit; if (!c || c.id !== v) return closePc();
    const { error } = await sb.rpc('change_signed_price', { p_project: v, p_price: c.np, p_reason: c.why, p_effective_on: c.on }); if (error) return fail('Could not change the signed price', error);
    closePc(); pcEdit = null; toast('Signed price changed'); await refresh(v); }
  else if (a === 'p-filter') { filter = v; H.render(); }
  else if (a === 'p-kind') { kind = v; H.render(); }
  else if (a === 'p-open') H.go('project-' + v);
  else if (a === 'p-edit') { const p = D().projects.find(x => x.id === v); if (p && await H.pages.quotes._draft(p, t.dataset.m, t.dataset.scn)) H.go('quotes'); }
  else if (a === 'p-stage') { // completing; winning, losing and reopening are in pipeline.js
    const { error } = await sb.rpc('set_stage', { p_project: v, p_action: o }); if (error) return fail('Could not change the stage', error);
    toast('Marked as completed'); await refresh(v);
  }
  else if (a === 'p-pay') {
    const x = pays.find(z => z.id === v); if (!x) return; const T = today();
    const row = o === 'invoiced' ? { status: 'invoiced', invoiced_on: T } : o === 'paid' ? { status: 'paid', paid_on: T } : x.status === 'paid' ? { status: 'invoiced', paid_on: null } : { status: 'planned', invoiced_on: null };
    const { error } = await sb.from('payments').update(row).eq('id', v); if (error) return fail('Could not update the instalment', error);
    toast(o === 'invoiced' ? 'Marked as invoiced' : o === 'paid' ? 'Marked as paid' : 'Undone'); await refresh(x.project_id);
  }
  else if (a === 'p-ye') { payEdit = payDraft(v); H.render(); }
  else if (a === 'p-yx') { payEdit = null; H.render(); }
  else if (a === 'p-ya') { payRead(); const pr = D().projects.find(x => x.id === payEdit.id) || {}; payEdit.rows.push({ id: null, label: '', service: 0, pass: 0, due: pr.end_date || '', status: 'planned' }); H.render(); const i = $('#ye-l-' + (payEdit.rows.length - 1)); if (i) i.focus(); }
  else if (a === 'p-yd') { payRead(); payEdit.rows.splice(+v, 1); H.render(); }
  else if (a === 'p-ys') {
    if (busy || !payEdit) return; payRead(); const rows = payEdit.rows, pid = payEdit.id;
    const stop = (el, msg) => { toast(msg); const i = $('#' + el); if (i) { i.classList.add('bad'); i.focus(); } };
    for (let i = 0; i < rows.length; i++) { const r = rows[i]; if (r.status !== 'planned') continue;
      if (!r.label) return stop('ye-l-' + i, 'Give each instalment a name');
      if (!(r.service >= 0) || !(r.pass >= 0) || r.service + r.pass <= 0) return stop('ye-s-' + i, 'Each instalment needs an amount');
      if (!r.due) return stop('ye-d-' + i, 'Enter the date as MM/DD/YYYY'); }
    const before = pays.filter(x => x.project_id === pid), gone = before.filter(x => (x.status || 'planned') === 'planned' && !rows.some(r => r.id === x.id)).map(x => x.id);
    busy = true;
    try {
      for (const gid of gone) { const { error } = await sb.from('payments').delete().eq('id', gid); if (error) return fail('Could not remove an instalment', error); }
      for (let i = 0; i < rows.length; i++) { const r = rows[i], row = { label: r.label, service_amount: r.service, pass_amount: r.pass, due_date: r.due, sort: i };
        const q = r.status !== 'planned' ? sb.from('payments').update({ sort: i }).eq('id', r.id) : r.id ? sb.from('payments').update(row).eq('id', r.id) : sb.from('payments').insert({ project_id: pid, status: 'planned', ...row });
        const { error } = await q; if (error) return fail('Could not save the schedule. Some instalments may have been saved; check the list', error); }
      payEdit = null; toast('Schedule saved');
    } finally { busy = false; await refresh(pid); }
  }
  else if (a === 'p-fit') {
    const list = pays.filter(x => x.project_id === v), l = list[list.length - 1], s = ov[v]; if (!l || !s) return;
    const rest = sum(list, x => (+x.service_amount || 0) + (+x.pass_amount || 0)) - (+l.service_amount || 0);
    const { error } = await sb.from('payments').update({ service_amount: Math.max(0, Math.round((+s.price || 0) - rest)) }).eq('id', l.id); if (error) return fail('Could not update the instalment', error);
    await refresh(v);
  }
  else if (a === 'p-hours') await saveHours(v);
  else if (a === 'p-cost') {
    const amt = H.num($('#act-a').value), lab = $('#act-l').value.trim(); if (!amt || !lab) { toast('Add a description and an amount'); return; }
    const { error } = await sb.from('actual_costs').insert({ project_id: v, label: lab, amount: amt, type: $('#act-t').value, created_by: H.me.id }); if (error) return fail('Could not record the cost', error);
    toast('Cost recorded'); await refresh(v);
  }
});
document.addEventListener('change', async e => {
  const t = e.target; if (t.id === 'ah-add' && t.value) { keepTyped(); det.extra.push(t.value); H.render(); return; }
  if (t.id === 'p-product') {
    const { error } = await sb.from('projects').update({ is_product: !!t.checked }).eq('id', t.dataset.proj); if (error) return fail('Could not save the product label', error);
    toast(t.checked ? 'Marked as a product' : 'No longer marked as a product'); await refresh(t.dataset.proj); return;
  }
  if (t.id === 'p-prog') {
    const { error } = await sb.from('projects').update({ programme_id: t.value || null }).eq('id', t.dataset.proj); if (error) return fail('Could not save the programme', error);
    toast(t.value ? 'Added to the programme' : 'Removed from the programme'); await refresh(t.dataset.proj); return;
  }
  if (t.dataset.paydel) {
    const x = pays.find(z => z.id === t.dataset.paydel); if (!x) return;
    const { error } = await sb.from('payments').update({ deliverable_id: t.value || null }).eq('id', x.id); if (error) return fail('Could not save when the instalment is raised', error);
    toast(t.value ? 'Instalment will be raised when it is delivered' : 'Instalment will be raised on its date'); await refresh(x.project_id); return;
  }

});
