// Programmes: projects that belong together, such as several runs under one client contract.
// A programme has no budget of its own. Its projects carry the dates, budget, price and margin; this page only adds them up.
const H = window.Hub, { sb, $, esc, money, pct, dlabel, toast, fail } = H;
const { VS, VS_NOTE, vsRates } = H.vs;

let adding = false;
const M = () => H.me.access_level !== 'coord';
const costOf = s => s.forecast ? +(H.seesCost() ? s.forecast.own : s.forecast.cost) || 0 : 0; // what it costs us; for an owner, the forecast at client rates
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const hrs = n => Math.round(+n || 0).toLocaleString('en-US') + ' h';
const mcls = v => v < 0 && H.seesCost() ? 'neg' : ''; // below client rates is a pricing choice, not a loss, so whoever sees no cost sees no red
const dash = '<span class="mut">–</span>';

// Only projects the viewer can see come back from the overview, so hidden ones are never counted.
function rows() {
  const ov = H.proj.ov();
  return (H.data.programmes || []).map(g => {
    const ps = H.data.projects.filter(p => p.programme_id === g.id && ov[p.id]).map(p => ({ p, s: ov[p.id] })).sort((a, b) => (a.p.start_date || '').localeCompare(b.p.start_date || '') || a.p.name.localeCompare(b.p.name));
    const signed = ps.filter(r => r.p.stage === 'active' || r.p.stage === 'completed'); // quotes and lost projects are listed but kept out of the money totals
    const price = sum(signed, r => +r.s.price || 0), cost = sum(signed, r => costOf(r.s));
    return { g, ps, act: ps.filter(r => r.p.stage === 'active').length, hours: sum(ps, r => +r.s.actual_hours || 0), price, cost, margin: price - cost };
  }).filter(r => H.seesAll() || r.ps.length);
}
// Same rule as the client page: admins see every client, others the clients they have a project with.
const clientOf = (g, ps) => {
  const cl = g.client_id && H.data.clients.find(c => c.id === g.client_id); if (!cl) return null;
  const ov = H.proj.ov(), open = H.seesAll() || cl.created_by === H.me.id || H.data.projects.some(p => p.type !== 'internal' && p.client_id === cl.id && ov[p.id]);
  return { cl, open };
};
const mrg = (v, price) => !H.seesCost() ? vsRates(v, price, money) : price ? `${money(v)} <span class="mut">· ${pct(v / price)}</span>` : money(v);

/* ---------- programme page ---------- */
function viewProgramme(id) {
  const r = rows().find(x => x.g.id === id);
  if (!r) return `<div class="panel"><div class="hd"><h2>Not available</h2></div><div class="bd"><p class="sub">This programme does not exist, or you have no project in it.</p><a class="back" href="#projects">← Projects</a></div></div>`;
  const g = r.g, m = M(), X = H.proj, c = clientOf(g, r.ps), cols = m ? 9 : 6;
  const url = m && /^https?:\/\//.test(g.contract_url || '') ? g.contract_url : '';
  const head = [c ? (c.open ? `<a class="lnk" href="#client-${c.cl.id}">${esc(c.cl.name)}</a>` : esc(c.cl.name)) : '', url ? `<a class="lnk" href="${esc(url)}" target="_blank" rel="noopener">Open contract</a>` : ''].filter(Boolean);
  return `<a class="back" href="#projects">← Projects</a>
  <div><h1>${esc(g.name)}</h1>
    ${g.description ? `<p style="margin:8px 0 10px;font-size:16px;line-height:1.45;max-width:70ch;color:var(--ink);border-left:3px solid var(--accent);padding-left:12px">${esc(g.description)}</p>` : ''}
    ${head.length ? `<p class="sub row" style="gap:6px 14px">${head.join(' · ')}</p>` : ''}</div>
  <div class="stats">
    <div class="stat"><span>Projects</span><b>${r.ps.length}</b><small>${r.act} active</small></div>
    <div class="stat"><span>Hours logged</span><b>${hrs(r.hours)}</b><small>across the projects</small></div>
    ${m ? `<div class="stat"><span>Total price</span><b>${money(r.price)}</b><small>signed projects only</small></div>
    <div class="stat ${r.price && H.seesCost() ? (r.margin < 0 ? 'bad' : 'good') : ''}"><span>${H.seesCost() ? 'Margin' : VS}</span><b class="${mcls(r.margin)}">${!r.price ? '–' : H.seesCost() ? pct(r.margin / r.price) : vsRates(r.margin, r.price)}</b><small>${r.price ? money(H.seesCost() ? r.margin : Math.abs(r.margin)) + ', forecast' : 'no price yet'}</small></div>` : ''}</div>
  <div class="panel"><div class="hd"><h2>Projects in this programme</h2></div><div class="scroll"><table class="${m ? 'tc5' : 'tc4'}"><thead><tr><th>Project</th><th>Stage</th><th>Dates</th><th class="n">Hours logged</th>${m ? '<th class="n">Price</th><th class="n">' + (H.seesCost() ? 'Cost' : 'Budget at client rates') + '</th><th class="n">' + (H.seesCost() ? 'Margin' : VS) + '</th>' : ''}<th>Health</th></tr></thead>
    <tbody>${r.ps.map(({ p, s }) => { const h = X.HEALTH[s.health], price = +s.price || 0, cost = costOf(s), mg = price - cost;
      return `<tr class="click" data-act="p-open" data-v="${p.id}" tabindex="0"><td class="name"><a class="lnk" href="#project-${p.id}">${esc(p.name)}</a></td><td><span class="pill ${X.pillCls(p)}">${X.stageName(p)}</span></td><td>${dlabel(p.start_date)} to ${dlabel(p.end_date)}</td><td class="n">${s.started ? hrs(s.actual_hours) : dash}</td>
      ${m ? `<td class="n">${s.internal ? dash : money(price) + (s.contracted ? '' : ' <span class="mut">est.</span>')}</td><td class="n">${s.internal && !H.seesCost() ? dash : money(cost)}</td><td class="n ${mcls(mg)}">${price ? mrg(mg, price) : dash}</td>` : ''}
      <td>${h ? `<span class="pill ${h[0]}">${h[1]}</span>` : dash}</td></tr>`; }).join('') || `<tr><td colspan="${cols}" class="mut">No projects in this programme yet. Add one from its project page.</td></tr>`}
    ${r.ps.length ? `<tr class="total"><td>Total</td><td></td><td></td><td class="n">${hrs(r.hours)}</td>${m ? `<td class="n">${money(r.price)}</td><td class="n">${money(r.cost)}</td><td class="n ${mcls(r.margin)}">${r.price ? mrg(r.margin, r.price) : dash}</td>` : ''}<td></td></tr>` : ''}</tbody></table></div></div>
  ${H.seesAll() ? `<div class="panel"><div class="hd"><h2>Programme details</h2><span class="note">Changes save when you leave a field</span></div><div class="bd stack" style="gap:12px"><div class="fields pg-fields">
    <label class="f">Name<input id="g-name" data-gk="name" data-gid="${g.id}" value="${esc(g.name)}"></label>
    <label class="f">Client<select id="g-client" data-gk="client_id" data-gid="${g.id}"><option value="">No client</option>${H.data.clients.map(x => `<option value="${x.id}" ${g.client_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="f wide">Contract link<input id="g-url" data-gk="contract_url" data-gid="${g.id}" value="${esc(g.contract_url || '')}" placeholder="Paste the link to the contract"></label></div>
    <label class="f">Description<textarea id="g-desc" data-gk="description" data-gid="${g.id}" placeholder="What this programme is, in a sentence or two">${esc(g.description || '')}</textarea></label></div></div>` : ''}`;
}

/* ---------- the panel on the Projects page ---------- */
function panel() {
  const m = M(), list = rows(); if (!list.length && !H.seesAll()) return '';
  const add = H.seesAll() ? (adding ? `<span class="pg-add"><input id="pg-name" placeholder="Programme name" aria-label="Programme name"><button data-act="pg-create">Create</button><button data-act="pg-cancel">Cancel</button></span>`: '<button data-act="pg-new">New programme</button>') : '';
  return `<div class="panel"><div class="hd"><h2>Programmes</h2>${add}</div><div class="scroll"><table><thead><tr><th>Programme</th><th>Client</th><th class="n">Projects</th><th class="n">Hours logged</th>${m ? '<th class="n">Total price</th>' : ''}</tr></thead>
    <tbody>${list.map(r => { const c = clientOf(r.g, r.ps);
      return `<tr class="click" data-act="pg-open" data-v="${r.g.id}" tabindex="0"><td class="name"><a class="lnk" href="#programme-${r.g.id}">${esc(r.g.name)}</a></td><td>${c ? esc(c.cl.name) : dash}</td><td class="n">${r.ps.length}${r.act ? ` <span class="mut">· ${r.act} active</span>` : ''}</td><td class="n">${r.hours ? hrs(r.hours) : dash}</td>${m ? `<td class="n">${r.price ? money(r.price) : dash}</td>` : ''}</tr>`; }).join('') || `<tr><td colspan="${m ? 5 : 4}" class="mut">No programmes yet. A programme groups the projects that belong together, such as several runs for one client.</td></tr>`}</tbody></table></div></div>`;
}

H.programmes = { panel };
H.pages.programme = { view: h => viewProgramme(h.slice(10)) };

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  if (t.tagName === 'TR' && e.target.closest('a,input,select,textarea,button,label')) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'pg-open') H.go('programme-' + v);
  else if (a === 'pg-new') { adding = true; H.render(); const i = $('#pg-name'); if (i) i.focus(); }
  else if (a === 'pg-cancel') { adding = false; H.render(); }
  else if (a === 'pg-create') {
    const name = ($('#pg-name').value || '').trim(); if (!name) { toast('A programme needs a name'); $('#pg-name').focus(); return; }
    const { data, error } = await sb.from('programmes').insert({ name, created_by: H.me.id }).select().single();
    if (error) return fail(/programmes_name_key/.test(error.message) ? 'Another programme already has that name' : 'Could not add the programme', error);
    adding = false; await H.reloadAll(); H.go('programme-' + data.id); toast('Programme added');
  }
});
document.addEventListener('keydown', e => {
  if (e.target.id !== 'pg-name') return;
  if (e.key === 'Enter') { e.preventDefault(); const b = document.querySelector('[data-act="pg-create"]'); if (b) b.click(); }
  else if (e.key === 'Escape') { adding = false; H.render(); }
});
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset.gk, id = t.dataset.gid; if (!k) return;
  let v = t.value.trim();
  if (k === 'name' && !v) { toast('A programme needs a name'); H.render(); return; }
  if (k === 'description') v = t.value; // keep the line breaks the person typed
  if (k === 'client_id' || k === 'contract_url') v = v || null;
  if (k === 'contract_url' && v && !/^https?:\/\//i.test(v)) { toast('The link must start with http:// or https://'); return; }
  const { error } = k === 'contract_url' // kept in its own table, which the database hides from coordinators
    ? await sb.from('programme_contracts').upsert({ programme_id: id, contract_url: v || '', updated_at: new Date().toISOString() })
    : await sb.from('programmes').update({ [k]: v }).eq('id', id);
  if (error) { fail(/programmes_name_key/.test(error.message) ? 'Another programme already has that name' : 'Could not save', error); H.render(); return; }
  toast('Saved'); await H.reloadAll(); H.render();
});
