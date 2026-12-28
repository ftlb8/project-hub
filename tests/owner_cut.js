// What the database leaves out for a Project owner or a Project admin, for the tests and the preview: the same cut as private.summary and
// private.without_cost in 20261228220000_owners_without_our_cost.sql. Fake data only; the real cut happens in the database.
(function (g) {
  const drop = (o, ks) => Object.fromEntries(Object.entries(o).filter(([k]) => !ks.includes(k)));
  const OURS = ['staff_cost', 'overhead', 'oh_staff_pct', 'oh_other_pct', 'own'], MONEY = [...OURS, 'staff_price', 'indirect', 'indirect_pct', 'budget', 'suggested', 'margin', 'base', 'actual', 'forecast'];
  g.ownerTotals = t => t.internal ? drop(t, [...MONEY, 'price']) : { ...drop(t, OURS), margin: t.price - t.budget }; // totals of a quote or a scenario
  g.ownerSummary = s => { // totals of a project
    if (s.internal) return { ...drop(s, MONEY), price: 0, contracted: false, consumed: s.hours ? s.actual_hours / s.hours : 0, health: s.health && 'ok', versions: s.versions.map(v => drop(v, ['budget', 'price', 'margin'])) };
    const rate = s.hours ? s.staff_price / s.hours : 0, sp = s.started ? rate * (+s.actual_hours + +s.remaining_hours) : s.staff_price, own = s.pro.forecast + s.markup.forecast, ind = (sp + own) * s.indirect_pct, cost = sp + own + ind + s.pass.forecast, over = s.started && s.budget ? cost / s.budget - 1 : 0;
    return { ...drop(s, OURS), over, health: s.health && (over > .08 ? 'risk' : over > .03 ? 'watch' : 'ok'), versions: s.versions.map(v => v.price == null ? v : { ...v, margin: v.price - v.budget }),
      base: { ...drop(s.base, OURS), staff_price: s.staff_price, cost: s.budget, margin: s.price - s.budget }, actual: drop(s.actual, OURS), forecast: { staff_price: sp, indirect: ind, cost, margin: s.price - cost } };
  };
})(globalThis);
