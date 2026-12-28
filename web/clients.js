// Clients: who we work for, what is open with each of them and what they have paid.
// Owners and coordinators only see the clients they have a project with.
const H = window.Hub, { sb, $, esc, money, pct, dlabel, toast, fail } = H;
const { VS, VS_NOTE, vsRates } = H.vs;

let details = {}, cEdit = null; // cEdit: the client whose details are open for editing
const M = () => H.me.access_level !== 'coord';
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const mcls = v => v < 0 && H.seesCost() ? 'neg' : ''; // below client rates is a pricing choice, not a loss, so whoever sees no cost sees no red
const mshow = (v, price) => H.seesCost() ? pct(v / price) : vsRates(v, price);
const dash = '<span class="mut">–</span>';
const TYPES = ['Commercial', 'Foundation', 'Government', 'Non-profit', 'Other'];

async function load() {
  const { data, error } = await sb.from('client_details').select('*'); if (error) { fail('Could not load clients', error); return; }
  details = {}; for (const d of data) details[d.client_id] = d;
}
function rows() {
  const X = H.proj, ov = X.ov();
  return H.data.clients.map(cl => {
    const ps = H.data.projects.filter(p => p.type !== 'internal' && p.client_id === cl.id && ov[p.id]).map(p => ({ p, s: ov[p.id], y: X.payTotals(p.id) }));
    const by = st => ps.filter(r => r.p.stage === st), won = ps.filter(r => r.s.started);
    return { cl, ps, quotes: by('quote'), act: by('active'), done: by('completed'), won, contracted: sum(won, r => +r.s.price || 0), inv: sum(won, r => r.y.inv), paid: sum(won, r => r.y.paid),
      margin: sum(won, r => r.s.forecast ? +r.s.forecast.margin : 0) };
  }).filter(r => H.seesAll() || r.ps.length || r.cl.created_by === H.me.id);
}
function viewList() {
  const m = M(), list = rows();
  return `<div class="row spread"><div><h1>Clients</h1><p class="sub">${H.seesAll() ? 'Who we work for, what is open with each of them, and what they have paid.' : 'The clients you have a quote or project with.'}</p></div><button data-act="c-add">Add client</button></div>
  <div class="panel"><div class="scroll"><table><thead><tr><th>Client</th><th>Type</th><th class="n">Open quotes</th><th class="n">Active projects</th><th class="n">Completed</th>${m ? '<th class="n">Contracted</th><th class="n">Invoiced</th><th class="n">Paid</th><th class="n">' + (H.seesCost() ? 'Margin' : VS) + '</th>' : ''}</tr></thead>
  <tbody>${list.map(r => `<tr class="click" data-act="c-open" data-v="${r.cl.id}" tabindex="0"><td class="name"><b>${esc(r.cl.name)}</b><small>${esc((details[r.cl.id] || {}).contact || 'No contact yet')}</small></td><td>${esc(r.cl.type)}</td>
    <td class="n">${r.quotes.length ? r.quotes.length + (m ? ' · ' + money(sum(r.quotes, x => +x.s.price || 0)) : '') : dash}</td><td class="n">${r.act.length ? r.act.length + (m ? ' · ' + money(sum(r.act, x => +x.s.price || 0)) : '') : dash}</td><td class="n">${r.done.length || dash}</td>
    ${m ? `<td class="n">${r.contracted ? money(r.contracted) : dash}</td><td class="n">${r.contracted ? money(r.inv) : dash}</td><td class="n">${r.contracted ? money(r.paid) : dash}</td><td class="n ${mcls(r.margin)}">${r.contracted ? mshow(r.margin, r.contracted) : dash}</td>` : ''}</tr>`).join('') || `<tr><td colspan="9" class="mut">No clients yet. A client is added when you save a quote for a new one, or with Add client.</td></tr>`}</tbody></table></div></div>
  ${m ? '<p class="note">Contracted, invoiced, paid and ' + (H.seesCost() ? 'margin' : 'the comparison with client rates') + ' cover signed projects only (active and completed).' + (H.seesCost() ? '' : ' ' + VS_NOTE) + '</p>' : ''}`;
}
function viewClient(id) {
  const r = rows().find(x => x.cl.id === id);
  if (!r) return `<div class="panel"><div class="hd"><h2>Not available</h2></div><div class="bd"><p class="sub">This client does not exist, or you have no project with them.</p><a class="back" href="#clients">← Clients</a></div></div>`;
  const cl = r.cl, m = M(), X = H.proj, d = details[cl.id] || {}, order = ['active', 'quote', 'completed', 'lost'], list = r.ps.slice().sort((a, b) => order.indexOf(a.p.stage) - order.indexOf(b.p.stage));
  return `<a class="back" href="#clients">← Clients</a>
  <div class="row spread"><div><h1>${esc(cl.name)}</h1><p class="sub">${esc(cl.type)} client · ${r.ps.length} project${r.ps.length === 1 ? '' : 's'}${H.seesAll() ? ' in total' : ' you can see'}</p></div><button class="primary" data-act="q-new" data-v="${cl.id}">Start a new quote for this client</button></div>
  ${m ? `<div class="stats">
    <div class="stat"><span>Open quotes</span><b>${money(sum(r.quotes, x => +x.s.price || 0))}</b><small>${r.quotes.length} awaiting a decision</small></div>
    <div class="stat"><span>Active projects</span><b>${money(sum(r.act, x => +x.s.price || 0))}</b><small>${r.act.length} in delivery</small></div>
    <div class="stat"><span>Contracted to date</span><b>${money(r.contracted)}</b><small>active and completed</small></div>
    <div class="stat"><span>Invoiced</span><b>${money(r.inv)}</b><small>${money(r.contracted - r.inv)} still to invoice</small></div>
    <div class="stat"><span>Paid</span><b>${money(r.paid)}</b><small>${money(r.inv - r.paid)} awaiting payment</small></div>
    <div class="stat ${r.contracted && H.seesCost() ? (r.margin < 0 ? 'bad' : 'good') : ''}"><span>${H.seesCost() ? 'Margin' : VS}</span><b class="${mcls(r.margin)}">${r.contracted ? mshow(r.margin, r.contracted) : '–'}</b><small>forecast and final, signed work</small></div></div>` : ''}
  <div class="panel"><div class="hd"><h2>Projects</h2></div><div class="scroll"><table><thead><tr><th>Project</th><th>Stage</th><th>Dates</th><th>Owner</th>${m ? '<th class="n">Price</th><th class="n">' + (H.seesCost() ? 'Margin' : VS) + '</th><th class="n">Invoiced</th><th class="n">Paid</th>' : ''}<th>Health</th></tr></thead>
    <tbody>${list.map(({ p, s, y }) => { const h = X.HEALTH[s.health], price = +s.price || 0, parent = p.follow_on_of && H.data.projects.find(x => x.id === p.follow_on_of);
      return `<tr class="click" data-act="p-open" data-v="${p.id}" tabindex="0"><td class="name"><b>${esc(p.name)}</b><small>${parent ? 'Follow-on of ' + esc(parent.name) : esc(p.description)}</small></td>
      <td><span class="pill ${X.pillCls(p)}">${X.stageName(p)}</span></td><td>${dlabel(p.start_date)} to ${dlabel(p.end_date)}</td><td>${esc((H.P(p.owner_id) || {}).name || '–')}</td>
      ${m ? `<td class="n">${money(price)}${s.contracted ? '' : ' <span class="mut">est.</span>'}</td><td class="n ${mcls(s.forecast.margin)}">${price ? mshow(s.forecast.margin, price) : '–'}</td><td class="n">${s.started ? money(y.inv) : '–'}</td><td class="n">${s.started ? money(y.paid) : '–'}</td>` : ''}
      <td>${h ? `<span class="pill ${h[0]}">${h[1]}</span>` : dash}</td></tr>`; }).join('') || '<tr><td colspan="9" class="mut">No projects yet.</td></tr>'}</tbody></table></div></div>
  ${cEdit === cl.id ? `<div class="panel" id="c-details"><div class="hd"><h2>Client details</h2></div><div class="bd stack" style="gap:12px"><div class="fields">
    <label class="f">Name<input id="c-name" value="${esc(cl.name)}"></label>
    <label class="f">Type<select id="c-type">${TYPES.map(t => `<option ${cl.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="f">Main contact<input id="c-contact" value="${esc(d.contact || '')}"></label></div>
    <label class="f">Notes<textarea id="c-notes">${esc(d.notes || '')}</textarea></label>
    <div class="row"><button class="primary" data-act="c-save" data-v="${cl.id}">Save</button><button data-act="c-cancel">Cancel</button></div></div></div>`
  : `<div class="panel" id="c-details"><div class="hd"><h2>Client details</h2><button class="sm" data-act="c-edit" data-v="${cl.id}">Edit</button></div><div class="bd stack" style="gap:14px"><dl class="facts">
    <div><dt>Name</dt><dd>${esc(cl.name)}</dd></div><div><dt>Type</dt><dd>${esc(cl.type)}</dd></div><div><dt>Main contact</dt><dd>${esc(d.contact || '–')}</dd></div></dl>
    <dl class="facts" style="grid-template-columns:1fr"><div><dt>Notes</dt><dd style="white-space:pre-wrap">${esc(d.notes || '–')}</dd></div></dl></div></div>`}`;
}

H.pages.clients = { load, view: viewList };
H.pages.client = { view: h => viewClient(h.slice(7)) };

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'TR' && e.target.closest('a,input,select,textarea,button,label')) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'c-open') H.go('client-' + v);
  else if (a === 'c-add') {
    const { data, error } = await sb.from('clients').insert({ name: 'New client', created_by: H.me.id }).select().single(); if (error) return fail('Could not add the client', error);
    await sb.from('client_details').insert({ client_id: data.id }); cEdit = data.id; await H.reloadAll(); H.go('client-' + data.id); toast('Client added. Give it a name');
  }
  else if (a === 'c-edit') { cEdit = v; H.render(); const i = $('#c-name'); if (i) i.focus(); }
  else if (a === 'c-cancel') { cEdit = null; H.render(); }
  else if (a === 'c-save') {
    const name = ($('#c-name').value || '').trim(); if (!name) { toast('A client needs a name'); $('#c-name').focus(); return; }
    const r1 = await sb.from('clients').update({ name, type: $('#c-type').value }).eq('id', v); if (r1.error) return fail('Could not save', r1.error);
    const r2 = await sb.from('client_details').upsert({ client_id: v, contact: $('#c-contact').value.trim(), notes: $('#c-notes').value }); if (r2.error) return fail('Could not save', r2.error);
    cEdit = null; toast('Client details saved'); await H.reloadAll(); H.render();
  }
});

