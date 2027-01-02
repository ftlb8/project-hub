// Renders My time against fake data. No network, no database.
const els = {}; const mk = () => ({ innerHTML: '', textContent: '', hidden: false, value: '', dataset: {}, style: {}, focus() {} });
globalThis.document = { getElementById: s => els['#' + s] || (els['#' + s] = mk()), querySelector: s => els[s] || (els[s] = mk()), addEventListener() {} };
globalThis.window = { addEventListener() {} };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const lastD = iso => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
const period = { pi: iso => (+iso.slice(0, 4)) * 24 + (+iso.slice(5, 7) - 1) * 2 + (+iso.slice(8, 10) > 15 ? 1 : 0),
  pOf: n => { const y = Math.floor(n / 24), r = n % 24; return y + '-' + String(Math.floor(r / 2) + 1).padStart(2, '0') + '-' + (r % 2 ? '16' : '01'); },
  endP: s => s.slice(8) === '01' ? s.slice(0, 8) + '15' : s.slice(0, 8) + String(lastD(s)).padStart(2, '0') };
const me = { id: 'm', name: 'Me', weekly_hours: 40, start_date: '2026-10-01', access_level: 'coord' };
let logs = [], entries = [];
const cats = [{ id: 'c1', name: 'Admin', type: 'general', description: 'Meetings and email', active: true, sort: 1 }, { id: 'c2', name: 'Vacation', type: 'time_off', description: '', active: true, sort: 2 }];
const projects = [{ id: 'p1', name: 'Alpha', type: 'client', client_id: 'k1', stage: 'active' }, { id: 'p2', name: 'Hub', type: 'internal', client_id: null, stage: 'active' }, { id: 'p3', name: 'Old', type: 'client', client_id: 'k1', stage: 'completed' }];
const chain = data => { const o = { select: () => o, order: () => o, eq: () => o, then: f => Promise.resolve({ data, error: null }).then(f) }; return o; };
window.Hub = { sb: { from: t => chain(t === 'time_categories' ? cats : t === 'time_logs' ? logs : t === 'time_entries' ? entries : []), rpc: () => Promise.resolve({ error: null }) },
  $: s => document.querySelector(s), esc: s => String(s ?? ''), dlabel: s => s ? MON[+s.slice(5, 7) - 1] + ' ' + (+s.slice(8)) + ', ' + s.slice(0, 4) : '–', MON, today: () => '2026-12-20', toast() {}, fail(w, e) { console.log('FAIL', w, e && e.message); },
  render() {}, reloadAll: async () => {}, period, settings: { time_tracking_start: '2026-11-01', time_due_days: 7 }, data: { projects, clients: [{ id: 'k1', name: 'Acme' }] }, pages: {}, get me() { return me; } };
await import('../web/holidays.js'); await import('../web/time.js');
const pg = window.Hub.pages.time, bad = s => /undefined|NaN|\[object|null/.test(s) ? 'BAD ' + s.match(/.{70}(undefined|NaN|\[object|null).{40}/)[0] : 'ok';
let fails = 0; const check = (name, ok) => { if (!ok) fails++; console.log(ok ? 'ok  ' : 'FAIL', name); };
check('expected Nov 16-30, 2026 at 40 h = 88', pg.expectedFor('2026-11-16', 40) === 88);
check('expected Feb 16-28, 2026 at 40 h = 80', pg.expectedFor('2026-02-16', 40) === 80);
check('expected Dec 16-31, 2026 with no holidays = 96', pg.expectedFor('2026-12-16', 40) === 96);
window.Hub.holidays = [{ id: 'h1', day: '2026-12-25', name: 'Christmas Day' }, { id: 'h2', day: '2027-01-01', name: 'New Year’s Day' }];
check('with Christmas off, Dec 16-31 = 88, and New Year’s Day counts in Jan 1-15 only (80)', pg.expectedFor('2026-12-16', 40) === 88 && pg.expectedFor('2027-01-01', 40) === 80);
check('the half-month before is untouched (88), and a part-time week is scaled (20 h: 44)', pg.expectedFor('2026-12-01', 40) === 88 && pg.expectedFor('2026-12-16', 20) === 44);

await pg.load(); let html = pg.view(); pg.after();
check('no logs: clean html (' + bad(html) + ')', bad(html) === 'ok');
check('no logs: defaults to oldest unlogged period (Nov 1-15, 80 h)', /<option value="2026-11-01" selected>/.test(html) && /<div class="t-exp"><b>80 h<\/b>expected this period/.test(html));
check('no logs: Late pill', /pill risk">Late/.test(html));
check('no logs: due-by pill for Dec 1-15', /Due by Dec 22, 2026/.test(html));
check('no logs: 3 periods to log', /class="stat act"><span>Needs logging<\/span><b>3</.test(html));
check('no logs: groups present', /Client projects/.test(html) && /Internal and misc. projects/.test(html) && /General work/.test(html) && /Time off/.test(html) && /Acme/.test(html) && !/>Old</.test(html));

logs = [{ person_id: 'm', period_start: '2026-11-01', unit: 'percent', expected_hours: 88, updated_at: '2026-11-17T10:00:00Z' }, { person_id: 'm', period_start: '2026-11-16', unit: 'hours', expected_hours: 88, updated_at: '2026-12-02T10:00:00Z' }];
entries = [{ id: 'e1', person_id: 'm', period_start: '2026-11-01', project_id: 'p1', category_id: null, value: 60, hours: 48 }, { id: 'e2', person_id: 'm', period_start: '2026-11-01', project_id: null, category_id: 'c1', value: 40, hours: 32 },
  { id: 'e3', person_id: 'm', period_start: '2026-11-16', project_id: 'p3', category_id: null, value: 70, hours: 70 }, { id: 'e4', person_id: 'm', period_start: '2026-11-16', project_id: null, category_id: 'c2', value: 8, hours: 8 }];
await pg.load(); html = pg.view(); pg.after();
check('two logs: clean html (' + bad(html) + ')', bad(html) === 'ok');
check('two logs: one period to log, not late', /Periods to log<\/span><b>1</.test(html) && !/>Late</.test(html));
check('two logs: history and past periods', /Where my time went/.test(html) && /Past periods/.test(html) && /title="Alpha: 48 h"/.test(html) && /78 h of 88 h/.test(html));
check('two logs: selection stays on Nov 1-15, now logged (not reloaded)', /<option value="2026-11-01" selected>Nov 1–15, 2026 · logged/.test(html));
check('two logs: last period column shows 60%', /60%/.test(html));
// up to date: every closed period is logged, so the form is replaced by one line
logs.push({ person_id: 'm', period_start: '2026-12-01', unit: 'percent', expected_hours: 88, updated_at: '2026-12-16T10:00:00Z' });
await pg.load(); html = pg.view();
const upToDate = /Periods to log<\/span><b>0</.test(html);
check('up to date: no form, no project list, no Save button', !upToDate || (/<b>You are up to date\.<\/b>/.test(html) && !/data-t-in=|data-act="t-save"|id="t-period"/.test(html)));
check('up to date: points to Edit under Past periods, which is still shown', !upToDate || (/use Edit under Past periods/.test(html) && /Past periods/.test(html) && /data-act="t-edit"/.test(html)));
check('up to date state was reached in this test', upToDate);
check('no holiday named in a half-month that has none', !/already taken out/.test(html));
// Past periods: the last 4 show, the rest behind a "Show all" button
logs = ['2026-09-01', '2026-09-16', '2026-10-01', '2026-10-16', '2026-11-01', '2026-11-16'].map((d, i) => ({ person_id: 'm', period_start: d, unit: 'hours', expected_hours: 88, updated_at: '2026-12-0' + (i + 1) + 'T10:00:00Z' }));
await pg.load(); html = pg.view();
const pastRows = h => (h.split('Past periods')[1] || '').split('data-act="t-edit"').length - 1;
check('six logs: past periods show the last 4', pastRows(html) === 4 && /Show all 6 periods/.test(html) && !/data-v="2026-09-01">Edit/.test(html));
process.exit(fails ? 1 : 0);
