// Checks the gains maths against hand-worked examples. Run: npm test
const assert = require('assert');
const { compute, periodStarts } = require('../src/perf');
const D = 864e5, now = new Date(2026, 11, 18, 15, 0).getTime(); // a Friday afternoon
const path = Array.from({ length: 401 }, (_, i) => { const t = now - (400 - i) * D; const d = (now - t) / D; return { t, c: d >= 30 ? 100 : 100 + 10 * (30 - d) / 30 }; });
const prices = { AAA: { currency: 'GBP', bars: path } };
const spx = path.map((b) => ({ t: b.t, c: b.c * 50 }));
const none = () => null;
const near = (a, b, name) => assert.ok(Math.abs(a - b) < 0.02, `${name}: got ${a}, want ${b}`);
const run = (acct, extra = {}) => compute({ accounts: [{ id: 'a', ...acct }], prices, fxFor: none, spx, now, ...extra });

let r = run({ positions: [{ ticker: 'A', ysym: 'AAA', qty: 10, value: 1100 }] });
near(r.groups.all.m1.abs, 100, 'hold: 1-month gain'); near(r.groups.all.m1.pct, 10, 'hold: 1-month %'); near(r.spx.m1, 10, 'S&P 1-month');

const p10 = 100 + 10 * 20 / 30;
r = run({ positions: [{ ticker: 'A', ysym: 'AAA', qty: 15, value: 1650 }], fills: [{ ticker: 'A', ysym: 'AAA', side: 'BUY', qty: 5, net: 5 * p10, at: now - 10 * D }] });
near(r.groups.all.m1.abs, 100 + 5 * (110 - p10), 'buying more is not a gain');

const p5 = 100 + 10 * 25 / 30;
r = run({ positions: [{ ticker: 'A', ysym: 'AAA', qty: 6, value: 660 }], fills: [{ ticker: 'A', ysym: 'AAA', side: 'SELL', qty: 4, net: 4 * p5, at: now - 5 * D }], dividends: [{ amount: 20, at: now - 3 * D }] });
near(r.groups.all.m1.abs, 4 * (p5 - 100) + 60 + 20, 'selling + dividend');

const fxBars = path.map((b) => { const d = (now - b.t) / D; return { t: b.t, c: d >= 30 ? 1.25 : 1.25 + 0.05 * (30 - d) / 30 }; });
r = compute({ accounts: [{ id: 'a', positions: [{ ticker: 'U', ysym: 'U', qty: 10, value: 1000 / 1.3 }] }], prices: { U: { currency: 'USD', bars: path.map((b) => ({ t: b.t, c: 100 })) } }, fxFor: (c) => (c === 'USD' ? fxBars : null), spx, now });
near(r.groups.all.m1.abs, 1000 / 1.3 - 1000 / 1.25, 'US share when the pound strengthens');

r = run({ totalValue: 1300, positions: [{ ticker: 'A', ysym: 'AAA', qty: 10, value: 1100 }], deposits: [{ amt: 1000, at: now - 200 * D }, { amt: 200, at: now - 100 * D }] });
near(r.groups.all.all.abs, 100, 'all time = value − net deposits'); near(r.groups.all.all.pct, 100 / 12, 'all time %');

r = compute({ accounts: [{ id: 'a', positions: [{ ticker: 'L', ysym: 'L', qty: 10, value: 110 }] }], prices: { L: { currency: 'GBp', bars: path } }, fxFor: none, spx, now });
near(r.groups.all.m1.abs, 10, 'pence-priced London share');

assert.strictEqual(new Date(periodStarts(now + D).d1).getDay(), 5, 'Saturday “today” measures Friday');

// Stock split: 2-for-1 twenty days ago. Prices from Yahoo are split-adjusted (flat 50 here), so no gain.
const flat50 = { S: { currency: 'GBP', bars: path.map((b) => ({ t: b.t, c: 50 })) } };
r = compute({ accounts: [{ id: 'a', positions: [{ ticker: 'S', ysym: 'S', qty: 20, value: 1000 }], fills: [
  { id: 1, ticker: 'S', ysym: 'S', side: 'BUY', qty: 10, net: 1000, at: now - 200 * D, kind: 'TRADE' },
  { id: 2, ticker: 'S', ysym: 'S', side: 'BUY', qty: 10, net: 0, at: now - 20 * D, kind: 'STOCK_SPLIT' }] }], prices: flat50, fxFor: none, spx, now });
near(r.groups.all.m1.abs, 0, 'stock split is not a gain'); near(r.groups.all.y1.abs, 0, 'stock split over a year');
assert.deepStrictEqual(r.checks.a.incomplete, [], 'split history is complete');

// Shares transferred in (ISA transfer, no cash) ten days ago: not a gain, and counts as paid in for all time.
r = run({ totalValue: 1650, positions: [{ ticker: 'A', ysym: 'AAA', qty: 15, value: 1650 }], fills: [{ id: 3, ticker: 'A', ysym: 'AAA', side: 'BUY', qty: 5, net: 0, at: now - 10 * D, kind: 'FOP' }], deposits: [{ amt: 1000, at: now - 100 * D }] });
near(r.groups.all.m1.abs, 100 + 5 * (110 - p10), 'transfer-in valued at market');
near(r.groups.all.all.abs, 1650 - 1000 - 5 * p10, 'all time counts transferred shares as paid in');

// Interest on cash counts as income.
r = run({ positions: [{ ticker: 'A', ysym: 'AAA', qty: 10, value: 1100 }], interest: [{ amt: 3.5, at: now - 2 * D }] });
near(r.groups.all.m1.abs, 103.5, 'cash interest is income');

// Sold everything during the month: a gain, but no meaningless %.
r = run({ positions: [], fills: [{ id: 4, ticker: 'A', ysym: 'AAA', side: 'SELL', qty: 10, net: 10 * p5, at: now - 5 * D }] });
near(r.groups.all.m1.abs, 10 * (p5 - 100), 'gain on a holding sold this month');
assert.ok(r.contrib['a|A'] && Math.abs(r.contrib['a|A'].per.m1.abs - 10 * (p5 - 100)) < 0.02, 'sold holding still shows its contribution');

// Missing trades are detected.
r = run({ positions: [{ ticker: 'A', ysym: 'AAA', qty: 2, value: 220 }], fills: [{ id: 5, ticker: 'A', ysym: 'AAA', side: 'BUY', qty: 10, net: 1000, at: now - 40 * D }] });
assert.deepStrictEqual(r.checks.a.incomplete, ['A'], 'a missing sell is flagged');

// Benchmark in pounds: index +10% in dollars while the pound rose from 1.25 to 1.30.
r = run({ positions: [{ ticker: 'A', ysym: 'AAA', qty: 10, value: 1100 }] }, { benchmarks: { X: { name: 'X', bars: path, fx: fxBars } } });
near(r.bench.X.m1, (1.1 * 1.25 / 1.30 - 1) * 100, 'benchmark converted to pounds');

// ---- "Today" = previous close to now, as brokers show it ----
const mid = new Date(2026, 11, 18).getTime();
const Q = (price, prev, traded) => ({ price, prev, marketTime: traded ? now - 3600e3 : mid - 6 * 3600e3, at: now });
const day = (quote, acct = {}) => compute({ accounts: [{ id: 'a', positions: [{ ticker: 'A', ysym: 'AAA', qty: 10, value: 1100 }], ...acct }], prices, fxFor: none, spx, now, quotes: { AAA: quote } });
r = day(Q(110, 100, true)); near(r.groups.all.d1.abs, 100, 'today: up from 100 to 110'); near(r.holdings['a|A'].d1.pct, 10, 'today % per holding');
r = day(Q(110, 110, false)); near(r.groups.all.d1.abs, 0, 'today: market not open yet → no change');
r = day(Q(1.10, 100, true)); near(r.groups.all.d1.abs, 100, 'today: quote in pounds, previous close in pence');
r = day(Q(110, 11, true)); near(r.groups.all.d1.abs, 0, 'today: impossible move ignored'); assert.deepStrictEqual(r.suspect, ['A'], 'impossible move is flagged');
r = day(Q(110, 100, true), { fills: [{ id: 9, ticker: 'A', ysym: 'AAA', side: 'BUY', qty: 5, net: 540, at: now - 2 * 3600e3, kind: 'TRADE' }] });
near(r.groups.all.d1.abs, 60, 'today: shares bought this morning count from their price');
// Crypto bars start at midnight UTC: "today" must use yesterday's close, not today's half-finished bar.
const cbars = path.map((b, i) => ({ t: new Date(2026, 11, 18).getTime() - (400 - i) * D, c: i === 400 ? 120 : 100 }));
r = compute({ accounts: [{ id: 'a', positions: [{ ticker: 'B', ysym: 'BTC-USD', kind: 'crypto', qty: 1, value: 120 }] }], prices: { 'BTC-USD': { currency: 'GBP', bars: cbars } }, fxFor: none, spx, now });
near(r.groups.all.d1.abs, 20, 'crypto today uses yesterday’s close');

console.log('All gains tests passed');
