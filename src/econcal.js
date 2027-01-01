'use strict';
// The economic calendar: official, pre-announced dates (central banks and the biggest data releases), merged with
// the live weekly calendar (which adds forecasts and previous values) and company results dates for what you hold.
// Sources for the fixed dates (checked 1 Jan 2027):
//   Bank of England — "Monetary Policy Committee dates for 2027" (confirmed Sept 2026). Decisions at 12:00 UK time.
//   Federal Reserve — revised 2027 FOMC schedule (12 Nov 2026); statement 2:00 pm New York time. The 26–27 Oct
//     meeting is a strategy discussion with no rate decision. Projections (dot plot) in Mar, Jun, Sep, Nov.
//   ECB — Governing Council monetary policy meetings 2027; decision 14:15 Frankfurt time.
//   US Bureau of Labor Statistics 2027 schedule — CPI and Employment Situation (payrolls), 8:30 am New York time.
//   ONS — UK CPI dates announced so far for 2027, 7:00 am UK time.
// Dates can move; the live weekly calendar takes priority when both list the same event.

// UTC ms for a wall-clock time in a time zone (handles daylight saving on each side).
function zoned(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const asShown = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour % 24, +g.minute);
  return guess - (asShown - guess);
}
const D = (s) => s.split(' ').map((x) => x.split('-').map(Number));   // "2-4 3-18" → [[2,4],[3,18]]

const FIXED_2027 = [
  ...D('2-4 3-18 4-29 6-17 7-29 9-16 11-4 12-16').map(([m, d]) => ({ y: 2027, m, d, hh: 12, mm: 0, tz: 'Europe/London', ccy: 'GBP', kind: 'central', title: 'BoE interest rate decision' + ([2, 4, 7, 11].includes(m) ? ' + Monetary Policy Report' : ''), source: 'Bank of England' })),
  ...D('1-27 3-17 4-28 6-9 7-28 9-15 11-17').map(([m, d]) => ({ y: 2027, m, d, hh: 14, mm: 0, tz: 'America/New_York', ccy: 'USD', kind: 'central', title: 'Fed (FOMC) interest rate decision' + ([3, 6, 9, 11].includes(m) ? ' + projections' : ''), source: 'Federal Reserve' })),
  { y: 2027, m: 10, d: 27, hh: 14, mm: 0, tz: 'America/New_York', ccy: 'USD', kind: 'central', impact: 'Medium', title: 'Fed meeting — policy strategy review (no rate decision)', source: 'Federal Reserve' },
  ...D('2-4 3-18 4-29 6-10 7-22 9-9 10-28 12-16').map(([m, d]) => ({ y: 2027, m, d, hh: 14, mm: 15, tz: 'Europe/Berlin', ccy: 'EUR', kind: 'central', title: 'ECB interest rate decision', source: 'European Central Bank' })),
  ...D('1-13 2-11 3-10 4-13 5-12 6-10 7-14 8-11 9-14 10-14 11-10 12-10').map(([m, d]) => ({ y: 2027, m, d, hh: 8, mm: 30, tz: 'America/New_York', ccy: 'USD', kind: 'data', title: 'US CPI inflation', source: 'US Bureau of Labor Statistics' })),
  ...D('1-8 2-5 3-5 4-2 5-7 6-4 7-2 8-6 9-3 10-8 11-5 12-3').map(([m, d]) => ({ y: 2027, m, d, hh: 8, mm: 30, tz: 'America/New_York', ccy: 'USD', kind: 'data', title: 'US jobs report (non-farm payrolls, unemployment)', source: 'US Bureau of Labor Statistics' })),
  ...D('1-20 5-19').map(([m, d]) => ({ y: 2027, m, d, hh: 7, mm: 0, tz: 'Europe/London', ccy: 'GBP', kind: 'data', title: 'UK CPI inflation', source: 'Office for National Statistics' }))
];
function fixedEvents() {
  return FIXED_2027.map((e) => ({ t: zoned(e.y, e.m, e.d, e.hh, e.mm, e.tz), title: e.title, ccy: e.ccy, impact: e.impact || 'High', kind: e.kind, source: e.source, official: true, forecast: '', previous: '' }));
}

const CENTRAL = /rate decision|interest rate|bank rate|cash rate|monetary policy|fomc|mpc|ecb|fed chair|powell|bailey|lagarde|press conference|minutes|official bank rate|main refinancing|federal funds/i;
function kindOf(title) { return CENTRAL.test(title) ? 'central' : 'data'; }

// live: ForexFactory-style [{t,title,ccy,impact,forecast,previous}]; official: fixedEvents(). The live entry wins
// when both describe the same event (same currency and kind, within 3 hours); official dates fill everything else.
function merge(live, official, now = Date.now(), days = 60) {
  const L = (live || []).map((e) => ({ ...e, kind: e.kind || kindOf(e.title), source: e.source || 'Live calendar' }));
  const out = [...L];
  for (const o of official || []) {
    if (o.t < now - 864e5 || o.t > now + days * 864e5) continue;
    const dup = L.some((e) => e.ccy === o.ccy && Math.abs(e.t - o.t) < 3 * 36e5 && (e.kind === o.kind || (o.kind === 'data' && /cpi|inflation|payroll|employment/i.test(e.title) && /cpi|inflation|payroll|jobs/i.test(o.title))));
    if (!dup) out.push(o);
  }
  return out.filter((e) => isFinite(e.t)).sort((a, b) => a.t - b.t);
}
// Next decision per central bank, always available even when the weekly calendar is empty (holidays).
function nextDecisions(events, now = Date.now()) {
  const out = {};
  for (const [ccy, name] of [['GBP', 'BoE'], ['USD', 'Fed'], ['EUR', 'ECB']]) {
    const e = events.filter((x) => x.ccy === ccy && x.kind === 'central' && /decision/i.test(x.title) && !/no rate decision/i.test(x.title) && x.t > now - 2 * 36e5).sort((a, b) => a.t - b.t)[0];
    if (e) out[name] = e;
  }
  return out;
}

module.exports = { zoned, fixedEvents, merge, kindOf, nextDecisions, FIXED_2027 };
