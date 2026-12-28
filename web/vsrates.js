// How a price compares with the budget at client rates, for people who do not see what the work costs us (Project admins and Project owners).
// Never called a margin: a quote with no pricing adjustment would then read as 0%, as if the work made no money.
const VS = 'Price vs client rates';
const VS_NOTE = 'Client rates already include our margin, so “at client rates” does not mean zero profit.';
// diff = price minus budget. The percentage is of the budget, the way the pricing adjustment is.
const vsRates = (diff, price, money) => {
  diff = +diff || 0; const base = (+price || 0) - diff;
  if (Math.abs(diff) < 0.5) return 'At client rates';
  const p = Math.round(Math.abs(diff) / base * 100);
  return (base > 0 ? (p < 1 ? 'under 1' : p) + '% ' : '') + (diff > 0 ? 'above' : 'below') + (money ? ' · ' + money(Math.abs(diff)) : '');
};
// Who sees a cost and a margin: admins the real ones, and the project admin picked in Settings at one average rate for everybody.
// The database decides and sends only that; these two pick the matching labels.
window.Hub.avgCost = () => !!window.Hub.me && !!window.Hub.me.average_cost;
window.Hub.seesCost = () => !!window.Hub.me && (window.Hub.me.access_level === 'admin' || window.Hub.avgCost());
const AVG_NOTE = 'Staff hours are counted at one average cost rate, so each margin is close to the real one, not exact.';
window.Hub.vs = { VS, VS_NOTE, vsRates, AVG_NOTE };
