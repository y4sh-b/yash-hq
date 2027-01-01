// Sector signals: each stance from made-up price paths. Run: npm test
const assert = require('assert');
const S = require('../src/sectors');
const path = (drift, n = 520, wob = 0.004, tail = null) => { let p = 100; const c = Array.from({ length: n }, (_, i) => (p *= 1 + drift + wob * Math.sin(i / 6))); if (tail) for (let k = 0; k < tail.length; k++) c[n - tail.length + k] = c[n - tail.length - 1] * tail[k]; return c; };
const spy = S.measures(path(0.0004));
const sig = (c, o) => S.signal(S.measures(c), spy, o);
assert.strictEqual(sig(path(0.0012)).stance, 'Favour', 'leading and trending up');
const hot = path(0.0012, 520, 0.002, Array.from({ length: 15 }, (_, k) => 1 + 0.012 * (k + 1)));
assert.strictEqual(sig(hot).stance, 'Hold', 'leading but stretched: ' + JSON.stringify(S.measures(hot).z50));
assert.strictEqual(sig(path(-0.0008, 520, 0.002)).stance, 'Avoid', 'lagging in a downtrend');
const turning = path(-0.0009, 520, 0.002); for (let k = 0; k < 63; k++) turning[turning.length - 63 + k] = turning[turning.length - 64] * (1 + 0.0016 * (k + 1));
const t = sig(turning); assert.ok(['Watch', 'Neutral', 'Favour'].includes(t.stance) && t.rs3 > 0, 'a beaten-down sector beating the market lately is flagged: ' + t.stance);
assert.strictEqual(sig(path(0.0004, 520, 0.002)).stance, 'Neutral', 'in line with the market');
// Measures
const m = S.measures(Array.from({ length: 300 }, (_, i) => 100 + i));
assert.ok(Math.abs(m.m12x1 - ((378 / 147 - 1) * 100)) < 1e-9, '12-1 month return skips the latest month');
assert.ok(m.vs200 > 0 && m.rsi === 100);
// Valuation: own history first, otherwise vs the market
assert.strictEqual(S.percentile([1, 2, 3], 2), null, 'needs 60 days of history');
const hist = Array.from({ length: 100 }, (_, i) => 15 + i / 10);
assert.strictEqual(S.percentile(hist, 24.5), 96);
assert.strictEqual(sig(path(0.0012), { pe: 30, spyPe: 20, pePct: 90 }).val, 'Expensive');
assert.strictEqual(sig(path(0.0012), { pe: 14, spyPe: 20 }).val, 'Discount');
assert.strictEqual(sig(path(0.0012), { pe: 21, spyPe: 20 }).val, 'In line');
// Names
assert.strictEqual(S.keyOfProfileSector('Consumer Cyclical'), 'consumer_cyclical');
assert.strictEqual(S.keyOfProfileSector('Communication Services'), 'communication_services');
assert.strictEqual(S.keyOfProfileSector('Financial Services'), 'financial_services');
assert.strictEqual(S.keyOfProfileSector(''), null);
console.log('All sector tests passed');
{ // strong over 12 months but lagging over 3 → not "Favour"
  const S2 = require('../src/sectors'); const spyM = S2.measures(Array.from({ length: 520 }, (_, i) => 100 * Math.pow(1.0004, i)));
  const fading = Array.from({ length: 520 }, (_, i) => 100 * Math.pow(1.0012, Math.min(i, 440)));
  const g = S2.signal(S2.measures(fading), spyM); if (!(g.rs12 > 0 && g.rs3 < -2 && g.stance === 'Neutral' && /fading/.test(g.why))) throw new Error('fading leadership: ' + JSON.stringify(g));
  console.log('fading-leader test passed');
}
