// Checks the swing screener on made-up price paths. Run: npm test
const assert = require('assert');
const S = require('../src/setups');
const { analyse, rsiSeries, indicators, replay, rank, regime, summarise } = S;
const D = 864e5;
const mk = (closes, vol = () => 1e6, wick = 0.01) => closes.map((c, i) => ({ t: i * D, o: i ? closes[i - 1] : c, h: Math.max(c, i ? closes[i - 1] : c) * (1 + wick), l: Math.min(c, i ? closes[i - 1] : c) * (1 - wick), c, v: vol(i) }));
const near = (a, b, e = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} vs ${b}`);

assert.strictEqual(rsiSeries(Array.from({ length: 30 }, (_, i) => 100 + i))[29], 100, 'RSI of a straight rise is 100');

// --- No look-ahead: indicators for day k use only data up to day k.
{
  const closes = Array.from({ length: 400 }, (_, i) => 100 + i * 0.2 + 5 * Math.sin(i / 4));
  const full = indicators(mk(closes)), cut = indicators(mk(closes.slice(0, 300)));
  for (const f of ['s5', 's20', 's50', 's200', 'rsi', 'rsi2', 'atr', 'hi20', 'hi10', 'lo10', 'bbwRank', 'v20']) near(full[299][f], cut[299][f], 1e-9, 'no look-ahead in ' + f);
}

// --- Pullback: steady uptrend, then a gentle dip back towards the 20-day average.
const up = Array.from({ length: 300 }, (_, i) => 100 * Math.pow(1.002, i) * (1 + 0.012 * Math.sin(i / 3)));
const dip = [...up]; for (let k = 1; k <= 6; k++) dip[dip.length - k] = dip[dip.length - 7] * (1 - 0.004 * (7 - k));
const a = analyse(mk(dip), null);
assert.ok(a && a.today.some((t) => t.kind === 'Pullback'), 'pullback found: ' + JSON.stringify(a && a.today.map((t) => t.kind)));
const pb = a.today.find((t) => t.kind === 'Pullback').plan;
assert.ok(pb.stop < pb.entry && pb.target > pb.entry, 'stop below, target above');
near(pb.target - pb.entry, 2 * (pb.entry - pb.stop), 1e-9, 'target is twice the risk');
assert.ok(a.stats.Pullback && a.stats['RSI-2 dip'] && a.stats.Squeeze && a.stats.Breakout, 'every rule has a track record');

// --- Downtrend: no ideas at all.
const down = analyse(mk(Array.from({ length: 300 }, (_, i) => 200 * Math.pow(0.998, i))), null);
assert.strictEqual(down.today.length, 0, 'no setups in a downtrend');

// --- Breakout: rising base, then a close above the 20-day high on 2× volume.
const base = Array.from({ length: 299 }, (_, i) => 100 * Math.pow(1.0015, Math.min(i, 270)) + (i > 250 ? Math.sin(i * 1.7) * 2.2 : 0));
base.push(Math.max(...base.slice(-20)) * 1.01 * 1.03);
const b = analyse(mk(base, (i) => (i === 299 ? 2.2e6 : 1e6)), null);
assert.ok(b.today.some((t) => t.kind === 'Breakout'), 'breakout found: ' + JSON.stringify(b.today.map((t) => t.kind)));

// --- RSI-2 dip: long uptrend, then three sharp down days (still above the 200-day average).
const r2 = Array.from({ length: 300 }, (_, i) => 100 * Math.pow(1.003, i) * (1 + 0.006 * Math.sin(i / 2)));
for (let k = 3; k >= 1; k--) r2[r2.length - k] = r2[r2.length - k - 1] * 0.975;
const c2 = analyse(mk(r2), null);
const dipIdea = c2.today.find((t) => t.kind === 'RSI-2 dip');
assert.ok(dipIdea, 'RSI-2 dip found: ' + JSON.stringify(c2.today.map((t) => t.kind)) + ' rsi2=' + c2.rsi2);
assert.strictEqual(dipIdea.plan.exit, 'ma5'); assert.strictEqual(dipIdea.plan.maxDays, 10);
assert.ok(c2.rsi2 < 10 && c2.price < c2.s5 && c2.price > c2.s200, 'RSI-2 rule conditions hold');

// --- Replay: buy at the next open; stop first when both are touched; gaps fill at the open.
{
  const ind = indicators(mk(up));
  const i = 250; const p = S.plan(ind, i, 'Pullback');
  const I = ind.slice(0, i + 1).map((x) => ({ ...x }));
  const risk0 = p.entry - p.stop;
  const bar = (o, h, l, c) => ({ ...I[i], o, h, l, c, s5: 1e9 });
  // 1) opens at entry, next day hits the target: +2R exactly.
  let J = [...I, bar(p.entry, p.entry * 1.001, p.entry * 0.999, p.entry), bar(p.entry, p.entry + 2 * risk0 + 0.01, p.entry, p.entry + risk0)];
  let r = replay(J, i, 'Pullback'); near(r.r, 2, 1e-9, 'target = +2R'); assert.strictEqual(r.days, 2);
  // 2) one bar touching both stop and target: counted as the stop (−1R).
  J = [...I, bar(p.entry, p.entry + 3 * risk0, p.stop - 0.01, p.entry)];
  r = replay(J, i, 'Pullback'); near(r.r, -1, 1e-9, 'stop first');
  // 3) gap down through the stop: filled at the (worse) open.
  J = [...I, bar(p.entry, p.entry, p.entry * 0.999, p.entry), bar(p.stop - risk0, p.stop - risk0, p.stop - risk0 * 1.5, p.stop - risk0)];
  r = replay(J, i, 'Pullback'); near(r.r, -2, 1e-9, 'gap through stop = −2R');
  // 4) opens below the stop: no trade.
  J = [...I, bar(p.stop - 0.01, p.stop, p.stop - 1, p.stop - 0.5)];
  assert.strictEqual(replay(J, i, 'Pullback'), null, 'no trade when it opens below the stop');
  // 5) RSI-2 dip exits on the first close above the 5-day average.
  const q = S.plan(ind, i, 'RSI-2 dip'); const rk = q.entry - q.stop;
  J = [...I, { ...I[i], o: q.entry, h: q.entry, l: q.entry * 0.999, c: q.entry * 0.999, s5: q.entry * 1.05 }, { ...I[i], o: q.entry, h: q.entry * 1.02, l: q.entry, c: q.entry * 1.01, s5: q.entry * 1.005 }];
  r = replay(J, i, 'RSI-2 dip'); near(r.r, (q.entry * 1.01 - q.entry) / rk, 1e-9, '5-day exit'); assert.strictEqual(r.days, 2);
}

// --- Ranking: records are blended with the rule's base rate, and flags lower the tier.
{
  const stats = (rs, days) => { const s = summarise(rs.map((r, k) => ({ r, days: days[k] || 5 }))); return s; };
  const empty = () => Object.fromEntries(S.KINDS.map((k) => [k, stats([], [])]));
  const mkRes = (sym, region, kind, rs, extra = {}) => ({ sym, name: sym, region, currency: 'USD', price: 100, rs: 5, spark: [], at: 0, today: [{ kind, plan: { entry: 100, stop: 95, target: 110, riskPct: 5, rr: 2, exit: 'target', maxDays: 20 } }], stats: { ...empty(), [kind]: stats(rs, rs.map(() => 6)) }, ...extra });
  // 40 background stocks give the Pullback rule a 50% base rate at +0.5R.
  const bg = Array.from({ length: 40 }, (_, k) => ({ sym: 'B' + k, name: 'B', region: 'us', price: 1, rs: k - 20, spark: [], at: 0, today: [], stats: { ...empty(), Pullback: stats([2, -1], [8, 4]) } }));
  const lucky = mkRes('LUCKY', 'us', 'Pullback', [2]);                    // one trade, one win
  const solid = mkRes('SOLID', 'us', 'Pullback', [2, 2, 2, -1, 2, 2, -1, 2]);   // 6 of 8
  const loser = mkRes('LOSER', 'us', 'Pullback', [-1, -1, -1, -1, -1, 2]);
  const { ideas, base } = rank([...bg, lucky, solid, loser], { regimes: { us: { up: true } } });
  near(base.Pullback.p, (40 + 1 + 6 + 1) / (80 + 1 + 8 + 6), 1e-9, 'base rate pools every stock');
  const L = ideas.find((x) => x.sym === 'LUCKY'), So = ideas.find((x) => x.sym === 'SOLID');
  assert.ok(L.prob < 60, 'one lucky win is not a 100% idea: ' + L.prob);
  assert.ok(So.prob > L.prob, 'a longer good record ranks higher');
  assert.ok(!ideas.find((x) => x.sym === 'LOSER'), 'a rule that loses money on a stock is dropped');
  assert.strictEqual(So.tier, 'High', 'solid record, market up → High: ' + JSON.stringify(So.flags) + ' prob=' + So.prob);
  assert.strictEqual(L.hold.med, 6, 'little history → holding period from the rule across all stocks');
  // Earnings inside the holding window and a falling market both demote it.
  const now = 1e12;
  const r2 = rank([...bg, solid], { regimes: { us: { up: false } }, earnings: { SOLID: now + 3 * D }, now });
  const s2 = r2.ideas.find((x) => x.sym === 'SOLID');
  assert.strictEqual(s2.tier, 'Watch'); assert.ok(s2.flags.some((f) => /Earnings in 3 days/.test(f)) && s2.flags.some((f) => /200-day/.test(f)));
  assert.ok(s2.score < So.score, 'flags lower the score');
  assert.deepStrictEqual(regime(Array.from({ length: 250 }, (_, k) => ({ c: 100 + k }))).up, true);
}
console.log('All screener tests passed');
