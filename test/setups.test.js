// Checks the swing screener on made-up price paths. Run: npm test
const assert = require('assert');
const { analyse, rsiSeries } = require('../src/setups');
const D = 864e5;
const mk = (closes, vol = () => 1e6) => closes.map((c, i) => ({ t: i * D, o: c, h: c * 1.01, l: c * 0.99, c, v: vol(i) }));

assert.strictEqual(rsiSeries(Array.from({ length: 30 }, (_, i) => 100 + i))[29], 100, 'RSI of a straight rise is 100');

// Steady uptrend, then a gentle 5-day dip back towards the 20-day average → pullback setup.
const up = Array.from({ length: 300 }, (_, i) => 100 * Math.pow(1.002, i) * (1 + 0.012 * Math.sin(i / 3)));
const dip = [...up]; for (let k = 1; k <= 6; k++) dip[dip.length - k] = dip[dip.length - 7] * (1 - 0.004 * (7 - k));
const a = analyse(mk(dip), null);
assert.ok(a, 'pullback found'); assert.strictEqual(a.setup, 'Pullback');
assert.ok(a.stop < a.entry && a.target > a.entry, 'stop below, target above');
assert.ok(Math.abs((a.target - a.entry) - 2 * (a.entry - a.stop)) < 1e-9, 'target is twice the risk');
assert.ok(a.backtest.signals >= 0 && a.score >= 0 && a.score <= 99, 'track record and score present');

// Downtrend → nothing.
assert.strictEqual(analyse(mk(Array.from({ length: 300 }, (_, i) => 200 * Math.pow(0.998, i))), null), null, 'no setups in a downtrend');
// Breakout: flat base, then a close above the 20-day high on 2× volume.
const base = Array.from({ length: 299 }, (_, i) => 100 * Math.pow(1.0015, Math.min(i, 270)) + (i > 250 ? Math.sin(i * 1.7) * 2.2 : 0));
base.push(Math.max(...base.slice(-20)) * 1.01 * 1.03);
const b = analyse(mk(base, (i) => (i === 299 ? 2.2e6 : 1e6)), null);
assert.ok(b && b.setup === 'Breakout', 'breakout found: ' + JSON.stringify(b && b.setup));
console.log('All screener tests passed');
