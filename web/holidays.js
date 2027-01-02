// Company holidays: days off for everyone, kept by admins in Settings. They are not working days, so they lower the hours expected in
// their half-month (My time, Team time) and the hours people have for projects then (Capacity, the quote editor).
// The database counts the same way when a log is saved (private.period_hours).
const H = window.Hub;
const DAY = 86400000, utc = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
H.holidays = []; // { id, day, name }, oldest first
H.holidaysIn = start => H.holidays.filter(h => h.day >= start && h.day <= H.period.endP(start));
H.workdays = start => { // weekdays in the half-month, without the holidays
  let n = 0; for (let t = utc(start), e = utc(H.period.endP(start)); t <= e; t += DAY) { const w = new Date(t).getUTCDay(); if (w && w < 6) n++; }
  return n - H.holidaysIn(start).length; // a holiday is always a weekday: the database refuses the others
};
