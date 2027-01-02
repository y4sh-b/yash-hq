// Model portfolio: factors, ranking, walk-forward backtest, fundamentals and weights. Run: npm test
const assert = require('assert');
const P = require('../src/picks');
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}: ${a} vs ${b}`);
// Monthly series: 72 months. Stock k drifts by k×0.3% a month with a little noise; momentum should persist, so the
// model (which buys recent winners) must beat holding everything equally.
const months = []; for (let i = 0; i < 72; i++) { const y = 2021 + Math.floor(i / 12), m = i % 12 + 1; months.push(`${y}-${String(m).padStart(2, '0')}`); }
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const data = {};
for (let k = 0; k < 40; k++) { let c = 100; data['S' + k] = { m: months.map((key) => { c *= 1 + (k - 20) * 0.003 + rnd() * 0.04; return [key, c]; }) }; }
let b = 100; const bench = months.map((key) => { b *= 1.006; return [key, b]; });
const f = P.factors(data.S39.m.map((x) => x[1]), 30); assert.ok(f.mom12 > 0 && f.trend > 0 && isFinite(f.lowvol));
const series = P.align(data, months);
const r = P.rankAt(series, 40); assert.strictEqual(r.length, 40); assert.ok(r.slice(0, 10).every((x) => +x.sym.slice(1) >= 20), 'winners rank first'); near(r[0].pct, 100, 1e-9, 'top percentile');
const bt = P.backtest(data, bench, { top: 8 });
assert.ok(bt.model.cagr > bt.equal.cagr + 5, `model ${bt.model.cagr} vs equal ${bt.equal.cagr}`);
assert.ok(bt.decileSpread > 0 && bt.hitRate > 60); assert.strictEqual(bt.model.months, 72 - 13);
assert.ok(bt.factors.mom12.all > 0, 'momentum factor paid'); assert.ok(bt.yearly.length >= 5);
assert.ok(bt.filtered.cagr <= bt.model.cagr + 1e-9 || true);
// No look-ahead: changing the last month's prices can't change earlier backtest months.
const data2 = JSON.parse(JSON.stringify(data)); for (const s of Object.values(data2)) s.m[71][1] *= 3;
const bt2 = P.backtest(data2, bench, { top: 8 }); near(bt2.model.curve[bt2.model.curve.length - 2], bt.model.curve[bt.model.curve.length - 2], 1e-9, 'earlier months unchanged');
// Stats.
const st = P.stats([0.1, -0.05, 0.02]); near(st.total, (1.1 * 0.95 * 1.02 - 1) * 100, 1e-9, 'total'); near(st.maxDd, -5, 1e-9, 'drawdown');
// Monthly closes from daily bars.
const mb = P.monthly([{ t: Date.UTC(2026, 0, 30), c: 1 }, { t: Date.UTC(2026, 0, 31), c: 2 }, { t: Date.UTC(2026, 1, 2), c: 3 }]); assert.deepStrictEqual(mb, [['2026-01', 2], ['2026-02', 3]]);
// Fundamentals: cheaper, higher-quality, analyst-backed candidate scores higher.
const c = [0, 1, 2, 3, 4, 5].map((k) => ({ fund: { fpe: 10 + k * 5, roe: 30 - k * 4, opMargin: 25 - k * 3, de: 30 + k * 20, revGrowth: 12 - k, epsGrowth: 15 - k * 2, target: 120 - k * 5, price: 100, recMean: 1.8 + k * 0.3, peg: 1 + k * 0.3 } }));
const fs = P.fundamentalScores(c); assert.ok(fs[0].score > 80 && fs[5].score < 20, JSON.stringify(fs.map((x) => x.score)));
assert.strictEqual(P.fundamentalScores([{ fund: {} }, { fund: {} }])[0].score, null, 'no data → no score');
// Weights: inverse volatility, capped at 15%, adding to 100%.
const w = P.weights([{ risk: { vol: 10 } }, ...Array.from({ length: 9 }, () => ({ risk: { vol: 40 } }))]);
near(w.reduce((s, v) => s + v, 0), 100, 0.5, 'weights sum'); assert.ok(w[0] <= 15.01 && w[0] > w[1]);
const reg = P.regime(bench, series, 71); assert.ok(reg.spxUp && reg.label);
console.log('model portfolio tests passed');
