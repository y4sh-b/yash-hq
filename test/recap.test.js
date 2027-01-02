// Recap: period changes from daily closes, the session story, drivers, and crypto parsing. Run: npm test
const assert = require('assert');
const R = require('../src/recap');
const C = require('../src/connectors/crypto');
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}: ${a} vs ${b}`);
const day = (y, m, d) => Date.UTC(y, m - 1, d, 21);
// Weekday closes from 1 Dec 2026 to 31 Dec 2026, then a new year starting 4 Jan 2027.
const bars = []; let c = 100;
for (let t = day(2026, 11, 2); t <= day(2027, 1, 5); t += 864e5) { const wd = new Date(t).getUTCDay(); if (wd === 0 || wd === 6 || new Date(t).toISOString().startsWith('2027-01-01') || new Date(t).toISOString().startsWith('2026-12-25')) continue; c *= 1.002; bars.push({ t, c }); }
const last = bars[bars.length - 1], prev = bars[bars.length - 2];
const ch = R.changes(bars, day(2027, 1, 6));
near(ch.d1, (last.c / prev.c - 1) * 100, 1e-9, 'day');
near(ch.w1, (last.c / bars[bars.length - 6].c - 1) * 100, 1e-9, 'week = 5 sessions');
const dec31 = bars.find((b) => new Date(b.t).toISOString().startsWith('2026-12-31'));
near(ch.ytd, (last.c / dec31.c - 1) * 100, 1e-9, 'YTD from the last close of last year');
near(ch.mtd, ch.ytd, 1e-9, 'in January, month to date = year to date');
assert.strictEqual(R.changes([{ t: 1, c: 5 }]), null);

// Story and drivers.
const mk = (d1, extra = {}) => ({ t: last.t, close: 100, prevClose: 100, d1, d1abs: 0, w1: 1, mtd: 1, ytd: 1, ...extra });
const data = { '^GSPC': mk(-1.2), '^IXIC': mk(-2.1), '^DJI': mk(-0.4), '^FTSE': mk(0.3), '^FTMC': mk(0.1), '^STOXX50E': mk(-0.5),
  XLK: mk(-2.5), XLY: mk(-1.5), XLF: mk(-0.8), XLI: mk(-0.6), XLU: mk(0.9), XLP: mk(0.7), XLV: mk(0.4), XLE: mk(1.8), XLB: mk(0), XLC: mk(-1.9), XLRE: mk(-0.2),
  '^TNX': mk(1.5, { close: 4.42, d1abs: 0.07 }), '^VIX': mk(12, { close: 19.4 }), 'BZ=F': mk(2.4, { close: 81.2 }), 'GBPUSD=X': mk(-0.3, { close: 1.27 }), 'DX-Y.NYB': mk(0.5, { close: 104 }) };
const events = [{ t: last.t - 6 * 3600e3, title: 'US CPI inflation', ccy: 'USD', kind: 'data', impact: 'High', forecast: '0.3%' }, { t: last.t + 3 * 864e5, title: 'BoE interest rate decision', ccy: 'GBP', kind: 'central', impact: 'High' }];
const movers = [{ sym: 'A', name: 'Alpha', changePct: 6 }, { sym: 'B', name: 'Beta', changePct: -4 }, { sym: 'C', name: 'Gamma', changePct: 1 }];
const out = R.build({ data, movers, events, now: last.t + 3600e3 });
assert.strictEqual(out.mood, 'Mixed day', 'US down, UK up');
assert.ok(/US shares fell: S&P 500 −1\.20%, Nasdaq −2\.10%/.test(out.lines[0]), out.lines[0]);
assert.ok(/FTSE 100 gained \+0\.30%/.test(out.lines[1]), out.lines[1]);
assert.ok(out.lines.some((l) => /Energy \+1\.8%/.test(l) && /Technology −2\.5%/.test(l)), 'sector leaders and laggards');
const txt = out.drivers.map((d) => d.text).join(' | ');
assert.ok(/risk-off/.test(txt), 'defensives beat cyclicals');
assert.ok(/10-year yield rose \+7bp to 4\.42%/.test(txt) && /tech moving the other way/.test(txt), txt);
assert.ok(/Brent crude \+2\.4%/.test(txt) && /energy shares \+1\.8%/.test(txt));
assert.ok(/VIX 19\.4.*elevated/.test(txt));
assert.ok(/US CPI inflation \(forecast 0\.3%\) was released/.test(txt));
assert.strictEqual(out.gainers[0].name, 'Alpha'); assert.strictEqual(out.losers[0].name, 'Beta');
assert.ok(out.next.some((e) => /BoE/.test(e.title)));
assert.strictEqual(out.sectors[0].sym, 'XLE');

// Crypto market parsing.
const m = C.parseMarkets([{ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', current_price: 95000, market_cap: 1.9e12, market_cap_rank: 1, total_volume: 3e10, price_change_percentage_24h_in_currency: 1.2, price_change_percentage_7d_in_currency: -3.4, price_change_percentage_30d_in_currency: 8.1, ath: 110000, ath_change_percentage: -13.6, sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => 90000 + i) } }, { id: 'x', current_price: 0 }]);
assert.strictEqual(m.length, 1); assert.strictEqual(m[0].symbol, 'BTC'); assert.strictEqual(m[0].w1, -3.4); assert.strictEqual(m[0].m1, 8.1); assert.ok(m[0].spark.length < 40);
assert.strictEqual(C.SYM_TO_ID.ETH, 'ethereum');
// "Today" on a bank holiday or weekend = the last trading session (not a flat 0).
const perf = require('../src/perf');
const sat = new Date(2027, 0, 2, 11).getTime();
const st = perf.periodStarts(sat, { AAPL: { marketTime: new Date(2026, 11, 31, 21).getTime() }, 'BTC-USD': { marketTime: sat } });
assert.strictEqual(new Date(st.d1).getDate(), 31, 'Saturday 2 Jan after the 1 Jan holiday → Thursday 31 Dec');
assert.strictEqual(new Date(perf.periodStarts(new Date(2027, 0, 6, 15).getTime(), { AAPL: { marketTime: new Date(2027, 0, 6, 15).getTime() } }).d1).getDate(), 6, 'a normal weekday is today');
assert.strictEqual(new Date(st.ytd).getFullYear(), 2027);
console.log('recap tests passed');
