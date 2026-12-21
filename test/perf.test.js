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
console.log('All gains tests passed');
