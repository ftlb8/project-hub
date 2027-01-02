// Settings: the percentages behind every calculation. Admin only (the database enforces it).
const H = window.Hub, { sb, $, esc, toast, fail } = H;
H.settings = {};
let measured = null, lastRun = null, shareNow = null;
const FIELDS = [
  ['default_indirect_pct', 'Indirect charged to the client', 'Added to the price of a new quote, on staff time at client rates, pro forecasters and marked-up costs. Can be changed on each quote.'],
  ['overhead_staff_pct', 'Overhead on staff cost', 'Counted as a cost in the margin: this share of what staff hours cost us. Covers time not spent on projects, management, tools and other general costs.'],
  ['overhead_other_pct', 'Overhead on pro forecaster and other costs', 'Counted as a cost in the margin: this share of pro forecaster payments and marked-up costs. Pass-through carries none.'],
  ['health_watch_pct', 'Health: Watch', 'A project shows Watch when its forecast cost is this far above the original budget.'],
  ['health_risk_pct', 'Health: At risk', 'A project shows At risk when its forecast cost is this far above the original budget.']];
async function load() {
  const [{ data, error }, hol] = await Promise.all([sb.from('settings').select('*'), sb.from('holidays').select('id,day,name').order('day')]); if (error) { fail('Could not load settings', error); return; }
  if (hol.error) fail('Could not load the company holidays', hol.error); else H.holidays = hol.data;
  H.settings = {}; for (const r of data) H.settings[r.key] = Array.isArray(r.value) || (typeof r.value === 'string' && isNaN(+r.value)) ? r.value : +r.value;
  measured = null;
  if (H.isAdmin()) Promise.all([sb.rpc('overhead_measured'), sb.from('time_reminder_runs').select('*').order('ran_at', { ascending: false }).limit(1), sb.rpc('cost_share_now')]).then(([m, lr, av]) => { // only the Settings page shows these, so nothing else waits for them
    measured = m.error ? { failed: true } : m.data; shareNow = av && !av.error && +av.data || null; lastRun = lr.error || !lr.data ? null : lr.data[0] || null; if (location.hash === '#settings') H.render(); });
}
/* ---------- Slack reminders: off until an admin turns them on, with a one-person trial first ---------- */
function remindersPanel() {
  const on = !!H.settings.time_reminders_on, chan = typeof H.settings.time_reminders_channel === 'string' ? H.settings.time_reminders_channel : '', test = typeof H.settings.time_reminders_test_email === 'string' ? H.settings.time_reminders_test_email : '';
  const probs = lastRun && Array.isArray(lastRun.problems) ? lastRun.problems : [];
  const state = test ? 'Trial: only ' + esc(test) + ' gets reminders' : on ? 'On for everyone' : 'Off';
  return `<div class="panel"><div class="hd"><h2>Slack reminders</h2><span class="note keep">${state}</span></div><div class="bd stack" style="gap:12px"><div class="fields">
    <label class="f">Reminders<select data-rem="time_reminders_on"><option value="false" ${on ? '' : 'selected'}>Off</option><option value="true" ${on ? 'selected' : ''}>On for everyone</option></select></label>
    <label class="f wide">Try on one person first (their email)<input type="email" data-rem="time_reminders_test_email" value="${esc(test)}" placeholder="name@metaculus.com"></label>
    <label class="f">Channel ID for the "logging is open" post<input data-rem="time_reminders_channel" value="${esc(chan)}" placeholder="C0123456789"></label></div>
    <p class="note" style="margin:0">When a half-month opens for logging (the 1st and the 16th, or the next weekday), the Meticulus app posts in the channel above that logging is open and when it is due. Add the app to that channel in Slack first. On Tuesdays at 15:00 UTC, each person with a late half-month (past its due date, not logged) gets one direct message listing them. People who are up to date get no direct message. While a trial email is filled in, only that person gets messages, and the channel post goes to them as a preview instead of the channel, whatever the switch says. Clear it to use the switch.</p>
    <div class="row"><button data-act="rem-test">Send a test</button><span class="note">Sends you a sample late reminder, and posts a sample "logging is open" message in the channel above, both marked as a test</span></div>
    <p class="note" style="margin:0">${lastRun ? 'Last run or test: ' + new Date(lastRun.ran_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) + ', ' + (+lastRun.sent) + ' sent' + (probs.length ? '. Problems: ' + probs.map(x => esc((x.name ? x.name + ': ' : '') + (x.problem || ''))).join('; ') : '') : 'Nothing has been sent yet.'}</p></div></div>`;
}
/* ---------- company holidays: days off for everyone ---------- */
let hol = null; // what is typed in the "add" row, or null when it is closed
const weekday = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
function holidaysPanel() {
  const T = H.today(), next = H.holidays.find(h => h.day >= T);
  const form = hol ? `<tr><td><input id="hol-day" value="${esc(hol.day)}" placeholder="MM/DD/YYYY" aria-label="Date" style="width:130px"></td><td></td><td><input id="hol-name" value="${esc(hol.name)}" placeholder="Holiday name" aria-label="Holiday name" style="width:100%;min-width:200px"></td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="sm primary" data-act="hol-save">Save</button><button class="sm" data-act="hol-cancel">Cancel</button></div></td></tr>` : '';
  return `<div class="panel" id="hol-panel"><div class="hd"><h2>Company holidays</h2><span class="note keep" style="margin-left:auto">${next ? 'Next: ' + esc(next.name) + ', ' + H.usd(next.day) : 'None coming up'}</span><button data-act="hol-add" aria-expanded="${!!hol}">Add holiday</button></div><div class="scroll"><table>
    <thead><tr><th>Date</th><th>Day</th><th>Holiday</th><th></th></tr></thead><tbody>${form}${H.holidays.map(h => `<tr><td>${H.usd(h.day)}</td><td>${weekday(h.day)}</td><td><b>${esc(h.name)}</b></td><td class="n"><button class="sm" data-act="hol-remove" data-v="${h.id}" aria-label="Remove ${esc(h.name)}, ${H.usd(h.day)}">Remove</button></td></tr>`).join('') || (hol ? '' : '<tr><td colspan="4" class="mut">No holidays yet.</td></tr>')}</tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">Days off for everyone. Each one takes a working day out of its half-month, in the hours expected on My time and Team time and in Capacity, so people do not log it as time off. Add each year’s dates: when a holiday falls on a weekend, add the weekday people take instead. Time already logged keeps its hours until it is saved again.</p></div></div>`;
}
function holSave() {
  hol = { day: $('#hol-day').value.trim(), name: $('#hol-name').value.trim() }; const day = H.parseUS(hol.day);
  if (!day) { toast('Enter the date as MM/DD/YYYY'); $('#hol-day').focus(); return; }
  if (/^S/.test(weekday(day))) { toast('That is a ' + weekday(day) + ', which is off already. Add the weekday people take instead'); $('#hol-day').focus(); return; }
  if (H.holidays.some(h => h.day === day)) { toast('That day is already on the list'); $('#hol-day').focus(); return; }
  if (!hol.name) { toast('A holiday needs a name'); $('#hol-name').focus(); return; }
  H.ask('Add this holiday for everyone?', [`<span>${H.usd(day)}, ${weekday(day)}</span><b>${esc(hol.name)}</b>`], 'Everyone is expected to log one working day less in that half-month. Time already logged for it keeps its hours until it is saved again.', 'Yes, add', async () => {
    const { error } = await sb.from('holidays').insert({ day, name: hol.name }); if (error) return fail('Could not add the holiday', error);
    hol = null; toast('Holiday added'); await H.reloadAll(); H.render(); });
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t || !/^hol-/.test(t.dataset.act)) return; const a = t.dataset.act;
  if (a === 'hol-add') { hol = hol ? null : { day: '', name: '' }; H.render(); const f = $('#hol-day'); if (f && f.focus) f.focus(); }
  else if (a === 'hol-cancel') { hol = null; H.render(); }
  else if (a === 'hol-save') holSave();
  else if (a === 'hol-remove') {
    const h = H.holidays.find(x => x.id === t.dataset.v); if (!h) return;
    H.ask('Remove this holiday?', [`<span>${H.usd(h.day)}, ${weekday(h.day)}</span><b>${esc(h.name)}</b>`], 'It becomes a working day again for everyone. Time already logged for that half-month keeps its hours until it is saved again.', 'Yes, remove', async () => {
      const { error } = await sb.from('holidays').delete().eq('id', h.id); if (error) return fail('Could not remove the holiday', error);
      toast('Holiday removed'); await H.reloadAll(); H.render(); });
  }
});
/* ---------- measured overhead: what the time logs say, next to the rate in use ---------- */
const KINDS = [['client', 'Client projects'], ['internal', 'Internal and misc. projects'], ['general', 'General work'], ['time_off', 'Time off']];
const h1 = n => (Math.round(n * 10) / 10).toLocaleString('en-US') + ' h';
function measuredPanel() {
  const head = '<div class="panel"><div class="hd"><h2>Measured overhead from time logs</h2><span class="note">For comparison only. Nothing changes automatically</span></div>';
  if (!measured || measured.failed) return head + `<div class="bd"><p class="note" style="margin:0">${measured ? 'Could not load the time logs.' : 'Not available.'}</p></div></div>`;
  const g = measured.groups || {}, c = k => +(g[k] || {}).cost || 0, hh = k => +(g[k] || {}).hours || 0;
  if (!+measured.logs) return head + '<div class="bd"><p class="note" style="margin:0">No time has been logged yet. Once people log their half-months, this shows how much staff cost goes to work that is not on a project.</p></div></div>';
  const tot = KINDS.reduce((a, [k]) => a + c(k), 0), totH = KINDS.reduce((a, [k]) => a + hh(k), 0), proj = c('client') + c('internal'), non = c('general') + c('time_off');
  const rate = proj > 0 ? non / proj : null, set = +H.settings.overhead_staff_pct || 0, p1 = v => H.pct(v);
  return head + `<div class="scroll"><table class="tc3"><thead><tr><th>Kind of work</th><th class="n">Hours</th><th class="n">Staff cost</th><th class="n">Share of cost</th></tr></thead><tbody>
    ${KINDS.map(([k, l]) => `<tr><td>${l}</td><td class="n">${hh(k) ? h1(hh(k)) : '–'}</td><td class="n">${c(k) ? H.money(c(k)) : '–'}</td><td class="n">${tot && c(k) ? p1(c(k) / tot) : '–'}</td></tr>`).join('')}
    <tr class="total"><td>Total logged</td><td class="n">${h1(totH)}</td><td class="n">${H.money(tot)}</td><td class="n">${tot ? '100%' : '–'}</td></tr></tbody></table></div>
    <div class="bd" style="border-top:1px solid var(--line)"><dl class="kv">
      <dt>Time not on projects, as a share of project staff cost</dt><dd><b>${rate == null ? 'No project time logged yet' : p1(rate)}</b></dd>
      ${rate == null ? '' : `<dt>of which general work</dt><dd>${p1(c('general') / proj)}</dd><dt>of which time off</dt><dd>${p1(c('time_off') / proj)}</dd>`}
      <dt>Overhead on staff cost, the rate in use</dt><dd>${p1(set)}</dd></dl>
      <p class="note" style="margin:12px 0 0">From ${+measured.logs} time log${+measured.logs === 1 ? '' : 's'} by ${+measured.people} ${+measured.people === 1 ? 'person' : 'people'}, half-months starting ${H.dlabel(measured.from)} to ${H.dlabel(measured.to)}. Logged time only, at each person’s cost rate. This measures time alone: the rate in use also has to cover tools, management and other general costs, so expect it to sit above the measured figure.</p></div></div>`;
}
/* ---------- the project admins and project owners ticked here can see a total cost and a margin, worked out from an estimate ---------- */
const EST_LV = { padmin: 'Project admin', owner: 'Project owner' };
function estimatePanel() {
  const r = +H.settings.estimated_cost_share || 0, who = [].concat(H.settings.estimated_cost_viewer || []).filter(Boolean), ps = [...(H.db.people || []), H.db.test].filter(p => p && (EST_LV[p.access_level] || who.includes(p.id)));
  const n = ps.filter(p => who.includes(p.id) && EST_LV[p.access_level]).length, on = r > 0 && n > 0;
  return `<div class="panel"><div class="hd"><h2>Estimated cost and margin</h2><span class="note keep">${on ? `On for ${n} ${n === 1 ? 'person' : 'people'}` : 'Off'}</span></div><div class="bd stack" style="gap:12px"><div class="fields">
    <div role="group" aria-label="Who sees it" style="display:flex;flex-direction:column;gap:6px"><span style="font-size:12px;color:var(--muted);font-weight:500">Who sees it</span>${ps.length ? ps.map(p => `<label class="row" style="gap:8px"><input type="checkbox" data-est="estimated_cost_viewer" value="${p.id}" ${who.includes(p.id) ? 'checked' : ''}><span>${esc(p.name)} <span class="mut">· ${EST_LV[p.access_level] || 'their access level never shows costs, so this has no effect'}</span></span></label>`).join('') : '<span class="note">There are no project admins or project owners yet. Set access levels on the Team page.</span>'}</div>
    <label class="f">Staff cost as a share of client rates, %<input type="number" min="0" max="100" step="1" data-est="estimated_cost_share" value="${r ? Math.round(r * 1000) / 10 : ''}" placeholder="Not set"></label></div>
    <p class="note" style="margin:0">Project admins and project owners do not see what staff time costs us. The ones ticked here see a total cost and a margin on the projects they can open, with staff cost estimated as this share of client rates. Senior roles have higher client rates, so they also cost more in the estimate, but nobody’s own cost can be worked out from it.${shareNow ? ` The real share on current client quotes and projects is <b>${Math.round(shareNow * 1000) / 10}%</b>.` : ''} Use a round number and change it rarely, for example once a year: small changes that follow a hire or a raise could give that person’s pay away.</p></div></div>`;
}
const view = () => `<div><h1>Settings</h1><p class="sub">The percentages behind every calculation. Admin only.</p></div>
  <div class="panel"><div class="hd"><h2>Pricing and margin</h2></div><div class="scroll"><table><thead><tr><th>Setting</th><th class="n">Percent</th><th>What it does</th></tr></thead><tbody>
  ${FIELDS.map(([k, l, d]) => `<tr><td><b>${l}</b></td><td class="n"><input type="number" min="0" step="1" data-set="${k}" value="${Math.round((H.settings[k] ?? 0) * 1000) / 10}" aria-label="${esc(l)}" style="width:90px"></td><td class="wrapc">${d}</td></tr>`).join('')}</tbody></table></div>
  <div class="bd" style="border-top:1px solid var(--line)"><p class="note" style="margin:0">Changes save when you leave the field. New rates apply to open quotes the next time they are saved, and to projects won from then on. Projects already signed keep the overhead rates they were won with, and completed projects are never recalculated.</p></div></div>
  ${holidaysPanel()}
  ${estimatePanel()}
  ${remindersPanel()}
  ${measuredPanel()}
  <div class="panel"><div class="hd"><h2>How the margin is worked out</h2></div><div class="bd"><dl class="kv">
    <dt>Price</dt><dd>Staff time at client rates + pro forecasters + other costs + indirect + pass-through, then the pricing adjustment</dd>
    <dt>Our cost</dt><dd>Staff hours at cost rates + pro forecasters + other costs + overhead + pass-through</dd>
    <dt>Margin</dt><dd>Price − our cost</dd>
    <dt>Actual overhead</dt><dd>The same two overhead rates, on actual costs</dd></dl></div></div>`;
H.pages.settings = { load, view };
document.addEventListener('change', async e => {
  const t = e.target, rk = t.dataset.rem;
  if (rk) {
    const v = rk === 'time_reminders_on' ? t.value === 'true' : rk === 'time_reminders_test_email' ? t.value.trim().toLowerCase() : t.value.trim();
    if (rk === 'time_reminders_on' && v && !H.settings.time_reminders_test_email && !confirm('Turn reminders on for everyone? The channel gets a post when each half-month opens, and on Tuesdays each person with a late log gets a Slack message.')) { H.render(); return; }
    const { error } = await sb.from('settings').upsert({ key: rk, value: v, updated_at: new Date().toISOString() }); if (error) return fail('Could not save the setting', error);
    toast('Saved'); await H.reloadAll(); H.render(); return;
  }
  const ak = t.dataset.est;
  if (ak) {
    const v = ak === 'estimated_cost_share' ? Math.max(0, Math.min(100, +t.value || 0)) / 100 : [...document.querySelectorAll('[data-est="estimated_cost_viewer"]:checked')].map(x => x.value), { error } = await sb.from('settings').upsert({ key: ak, value: v, updated_at: new Date().toISOString() }); if (error) return fail('Could not save the setting', error);
    toast('Saved'); await H.reloadAll(); H.render(); return;
  }
  const k = t.dataset.set; if (!k) return;
  const v = Math.max(0, +t.value || 0) / 100, { error } = await sb.from('settings').upsert({ key: k, value: v, updated_at: new Date().toISOString() }); if (error) return fail('Could not save the setting', error);
  H.settings[k] = v; toast('Saved'); await H.reloadAll(); H.render();
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act="rem-test"]'); if (!t) return;
  t.disabled = true; const { error } = await sb.rpc('send_test_reminder'); if (error) { t.disabled = false; return fail('Could not send the test', error); }
  toast('Test requested. Check Slack in a few seconds'); setTimeout(async () => { await H.reloadAll(); H.render(); }, 6000);
});
