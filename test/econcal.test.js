// Economic calendar: official 2027 dates, time zones, merging with the live weekly calendar. Run: npm test
const assert = require('assert');
const E = require('../src/econcal');
const uk = (t) => new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const F = E.fixedEvents();
const find = (re, month) => F.find((e) => re.test(e.title) && new Date(e.t).getUTCMonth() === month - 1);
// Bank of England: 8 decisions at 12:00 UK time, summer or winter.
assert.strictEqual(F.filter((e) => /^BoE/.test(e.title)).length, 8);
assert.strictEqual(uk(find(/^BoE/, 2).t), '4 Feb, 12:00'); assert.strictEqual(uk(find(/^BoE/, 4).t), '29 Apr, 12:00'); assert.strictEqual(uk(find(/^BoE/, 12).t), '16 Dec, 12:00');
// Fed: 7 decisions (the October meeting has none); 2pm New York = 19:00 UK, but 18:00 in the weeks US clocks change first.
assert.strictEqual(F.filter((e) => /^Fed \(FOMC\)/.test(e.title)).length, 7);
assert.strictEqual(uk(find(/^Fed \(FOMC\)/, 1).t), '27 Jan, 19:00');
assert.strictEqual(uk(find(/^Fed \(FOMC\)/, 3).t), '17 Mar, 18:00');
assert.strictEqual(uk(find(/^Fed \(FOMC\)/, 11).t), '17 Nov, 19:00');
assert.ok(F.some((e) => /no rate decision/.test(e.title)));
// ECB: 14:15 Frankfurt = 13:15 UK all year.
assert.strictEqual(uk(find(/^ECB/, 2).t), '4 Feb, 13:15'); assert.strictEqual(uk(find(/^ECB/, 7).t), '22 Jul, 13:15');
// US data 8:30 New York.
assert.strictEqual(uk(find(/US CPI/, 1).t), '13 Jan, 13:30'); assert.strictEqual(uk(find(/US jobs/, 1).t), '8 Jan, 13:30');
assert.strictEqual(F.filter((e) => /US CPI/.test(e.title)).length, 12); assert.strictEqual(F.filter((e) => /US jobs/.test(e.title)).length, 12);
// Merge: the live entry wins (it has forecasts); official dates fill the gaps; a quiet holiday week is never empty.
const now = Date.UTC(2027, 0, 1, 12);
const live = [{ t: E.zoned(2027, 1, 13, 8, 30, 'America/New_York'), title: 'CPI y/y', ccy: 'USD', impact: 'High', forecast: '2.8%', previous: '2.9%' }];
const M = E.merge(live, F, now, 40);
assert.strictEqual(M.filter((e) => e.ccy === 'USD' && /CPI/.test(e.title) && e.t < now + 20 * 864e5).length, 1, 'no duplicate CPI');
assert.ok(M.find((e) => /CPI/.test(e.title) && e.forecast === '2.8%'));
assert.ok(M.find((e) => /^Fed/.test(e.title)) && M.find((e) => /UK CPI/.test(e.title)));
assert.ok(E.merge([], F, now, 14).length >= 2, 'official dates alone fill the first fortnight');
const nd = E.nextDecisions(M, now); assert.ok(nd.BoE && nd.Fed && nd.ECB);
assert.strictEqual(E.kindOf('BoE Official Bank Rate'), 'central'); assert.strictEqual(E.kindOf('Non-Farm Employment Change'), 'data');
console.log('economic calendar tests passed');
