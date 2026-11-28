// Settings: the percentages behind every calculation. Admin only (the database enforces it).
const H = window.Hub, { sb, $, esc, toast, fail } = H;
H.settings = {};
const FIELDS = [
  ['default_indirect_pct', 'Indirect charged to the client', 'Added to the price of a new quote, on staff time at client rates, pro forecasters and marked-up costs. Can be changed on each quote.'],
  ['overhead_staff_pct', 'Overhead on staff cost', 'Counted as a cost in the margin: this share of what staff hours cost us. Covers time not spent on projects, management, tools and other general costs.'],
  ['overhead_other_pct', 'Overhead on pro forecaster and other costs', 'Counted as a cost in the margin: this share of pro forecaster payments and marked-up costs. Pass-through carries none.'],
  ['health_watch_pct', 'Health: Watch', 'A project shows Watch when its forecast cost is this far above the original budget.'],
  ['health_risk_pct', 'Health: At risk', 'A project shows At risk when its forecast cost is this far above the original budget.']];
async function load() {
  const { data, error } = await sb.from('settings').select('*'); if (error) { fail('Could not load settings', error); return; }
  H.settings = {}; for (const r of data) H.settings[r.key] = typeof r.value === 'string' && isNaN(+r.value) ? r.value : +r.value;
}
const view = () => `<div><h1>Settings</h1><p class="sub">The percentages behind every calculation. Admin only.</p></div>
  <div class="panel"><div class="hd"><h2>Pricing and margin</h2></div><div class="scroll"><table><thead><tr><th>Setting</th><th class="n">Percent</th><th>What it does</th></tr></thead><tbody>
  ${FIELDS.map(([k, l, d]) => `<tr><td><b>${l}</b></td><td class="n"><input type="number" min="0" step="1" data-set="${k}" value="${Math.round((H.settings[k] ?? 0) * 1000) / 10}" aria-label="${esc(l)}" style="width:90px"></td><td class="wrapc">${d}</td></tr>`).join('')}</tbody></table></div>
  <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">Changes save when you leave the field. New rates apply to open quotes the next time they are saved, and to projects won from then on. Projects already signed keep the overhead rates they were won with, and completed projects are never recalculated.</p></div></div>
  <div class="panel"><div class="hd"><h2>How the margin is worked out</h2></div><div class="bd"><dl class="kv">
    <dt>Price</dt><dd>Staff time at client rates + pro forecasters + other costs + indirect + pass-through, then the pricing adjustment</dd>
    <dt>Our cost</dt><dd>Staff hours at cost rates + pro forecasters + other costs + overhead + pass-through</dd>
    <dt>Margin</dt><dd>Price − our cost</dd>
    <dt>Actual overhead</dt><dd>The same two overhead rates, on actual costs</dd></dl></div></div>`;
H.pages.settings = { load, view };
document.addEventListener('change', async e => {
  const t = e.target, k = t.dataset.set; if (!k) return;
  const v = Math.max(0, +t.value || 0) / 100, { error } = await sb.from('settings').upsert({ key: k, value: v, updated_at: new Date().toISOString() }); if (error) return fail('Could not save the setting', error);
  H.settings[k] = v; toast('Saved'); await H.reloadAll(); H.render();
});
