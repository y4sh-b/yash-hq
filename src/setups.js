// Swing-trade screener (long only). Four rule-based setups that swing screeners and trading research commonly use:
//   Pullback  — uptrend (price above a rising 50-day average, 50-day above 200-day) dipping back to the 20-day average, RSI(14) 38–58
//   Breakout  — uptrend, close above the prior 20-day high on at least 1.5× normal volume, RSI(14) 55–75
//   Squeeze   — uptrend after unusually quiet trading (Bollinger width in the lowest 15% of 6 months), breaking the 10-day high on rising volume
//   RSI-2 dip — Larry Connors' short-term rule: above the 200-day average, below the 5-day, 2-day RSI under 10; exit on a close back above the 5-day
// Every rule is replayed over each stock's last five years the way it would really have been traded: buy at the next day's open,
// stop first if stop and target are hit on the same day, a time limit on every trade. A stock's own record is blended with the same rule's
// record across the whole universe, so a lucky handful of trades can't look like a sure thing. A screen, not a prediction.

const KINDS = ['Pullback', 'Breakout', 'Squeeze', 'RSI-2 dip'];
const RULES = {
  Pullback: { exit: 'target', rr: 2, maxDays: 20, momentum: true },
  Breakout: { exit: 'target', rr: 2, maxDays: 20, momentum: true },
  Squeeze: { exit: 'target', rr: 2, maxDays: 20, momentum: true },
  'RSI-2 dip': { exit: 'ma5', rr: null, maxDays: 10, momentum: false }
};

function rsiSeries(c, n = 14) {
  const out = new Array(c.length).fill(null);
  if (c.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + Math.max(0, d)) / n; l = (l * (n - 1) + Math.max(0, -d)) / n;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}

function atrSeries(b, n = 14) {
  const out = new Array(b.length).fill(null);
  let a = null;
  for (let i = 1; i < b.length; i++) {
    const tr = Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    a = a == null ? tr : (a * (n - 1) + tr) / n;
    if (i >= n) out[i] = a;
  }
  return out;
}

// Rolling mean / standard deviation / extremes, all O(n).
function rollMean(a, n) { const out = new Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) out[i] = s / n; } return out; }
function rollStd(a, n, mean) { const out = new Array(a.length).fill(null); let s2 = 0; for (let i = 0; i < a.length; i++) { s2 += a[i] * a[i]; if (i >= n) s2 -= a[i - n] * a[i - n]; if (i >= n - 1) { const m = mean[i]; out[i] = Math.sqrt(Math.max(0, s2 / n - m * m)); } } return out; }
function rollExt(a, n, fn) {   // fn = Math.max or Math.min; window ends at i inclusive
  const out = new Array(a.length).fill(null); const dq = [];
  const better = fn === Math.max ? (x, y) => x >= y : (x, y) => x <= y;
  for (let i = 0; i < a.length; i++) {
    while (dq.length && better(a[i], a[dq[dq.length - 1]])) dq.pop();
    dq.push(i); if (dq[0] <= i - n) dq.shift();
    out[i] = a[dq[0]];
  }
  return out;
}
const pctRank = (arr, i, n) => { if (i < n) return null; const v = arr[i]; if (v == null) return null; let below = 0, cnt = 0; for (let k = i - n + 1; k <= i; k++) { if (arr[k] == null) continue; cnt++; if (arr[k] <= v) below++; } return cnt ? below / cnt : null; };

// Indicators for every day.
function indicators(bars) {
  const c = bars.map((x) => x.c), h = bars.map((x) => x.h), l = bars.map((x) => x.l), v = bars.map((x) => x.v || 0);
  const rsi = rsiSeries(c), rsi2 = rsiSeries(c, 2), atr = atrSeries(bars);
  const s5 = rollMean(c, 5), s20 = rollMean(c, 20), s50 = rollMean(c, 50), s200 = rollMean(c, 200), v20 = rollMean(v, 20);
  const sd20 = rollStd(c, 20, s20);
  const bbw = c.map((_, i) => (s20[i] && sd20[i] != null ? (4 * sd20[i]) / s20[i] : null));
  const hiN = (n) => rollExt(h, n, Math.max), loN = (n) => rollExt(l, n, Math.min);
  const hi20 = hiN(20), hi10 = hiN(10), lo10 = loN(10), hi252 = hiN(252);
  const bbwRank = bbw.map((_, i) => (i >= 1 ? pctRank(bbw, i - 1, 126) : null));   // how quiet yesterday was vs the last 6 months
  return bars.map((x, i) => ({
    t: x.t, o: x.o != null && isFinite(x.o) && x.o > 0 ? x.o : x.c, c: x.c, h: x.h, l: x.l, v: v[i],
    s5: s5[i], s20: s20[i], s50: s50[i], s200: s200[i], s50ago: i >= 20 ? s50[i - 20] : null,
    rsi: rsi[i], rsi2: rsi2[i], atr: atr[i], v20: i >= 1 ? v20[i - 1] : null,      // volume average up to yesterday
    hi20: i >= 1 ? hi20[i - 1] : null, hi10: i >= 1 ? hi10[i - 1] : null,          // highs before today
    lo10: lo10[i], hi252: hi252[i], bbw: bbw[i], bbwRank: bbwRank[i]
  }));
}

// Which setups fire on day i (a stock can qualify for more than one).
function signalsAt(I, i) {
  const x = I[i]; const out = [];
  if (!x || x.s200 == null || x.rsi == null || x.atr == null || x.s50ago == null || !x.atr) return out;
  const uptrend = x.c > x.s50 && x.s50 > x.s200 && x.s50 > x.s50ago;
  const near20 = x.c / x.s20 - 1;
  if (uptrend && x.c / x.hi252 - 1 >= -0.15) {
    if (near20 >= -0.03 && near20 <= 0.02 && x.rsi >= 38 && x.rsi <= 58) out.push('Pullback');
    if (x.hi20 && x.c > x.hi20 && x.v20 && x.v >= 1.5 * x.v20 && x.rsi >= 55 && x.rsi <= 75 && near20 <= 0.08) out.push('Breakout');
    if (x.bbwRank != null && x.bbwRank <= 0.15 && x.hi10 && x.c > x.hi10 && x.v20 && x.v >= 1.2 * x.v20 && near20 <= 0.06) out.push('Squeeze');
  }
  if (x.rsi2 != null && x.s5 && x.c > x.s200 && x.s50 > x.s200 && x.c < x.s5 && x.rsi2 < 10) out.push('RSI-2 dip');
  return out;
}
const signalAt = (I, i) => signalsAt(I, i)[0] || null;   // kept for older callers

// Entry, stop and target for a signal on day i (entry = that close; the backtest uses the next open).
function plan(I, i, kind = 'Pullback') {
  const x = I[i]; const R = RULES[kind] || RULES.Pullback;
  let stop;
  if (R.exit === 'ma5') stop = x.c - 2.5 * x.atr;                       // wide: the 5-day-average exit does the work
  else { stop = Math.min(x.lo10 - 0.25 * x.atr, x.c - 1 * x.atr); stop = Math.max(stop, x.c - 3 * x.atr); }
  const risk = x.c - stop;
  const target = R.exit === 'ma5' ? Math.max(x.s5, x.c + 0.5 * x.atr) : x.c + R.rr * risk;
  return { entry: x.c, stop, target, riskPct: risk / x.c * 100, rr: R.exit === 'ma5' ? (target - x.c) / risk : R.rr, exit: R.exit, maxDays: R.maxDays };
}

// Replay one signal as it would have been traded. Returns R (profit in units of the risk taken) and days held.
function replay(I, i, kind) {
  if (i + 1 >= I.length) return null;
  const R = RULES[kind]; const p = plan(I, i, kind);
  const entry = I[i + 1].o;
  if (!(entry > p.stop)) return null;                                  // opened below the stop: no trade
  const risk = entry - p.stop;
  const target = R.exit === 'target' ? entry + R.rr * risk : null;
  const last = Math.min(I.length - 1, i + R.maxDays);
  for (let k = i + 1; k <= last; k++) {
    const b = I[k];
    if (b.l <= p.stop) return { r: (Math.min(b.o, p.stop) - entry) / risk, days: k - i, done: true };   // gap through the stop fills at the open
    if (target != null && b.h >= target) return { r: (Math.max(b.o, target) - entry) / risk, days: k - i, done: true };
    if (R.exit === 'ma5' && b.s5 && b.c > b.s5) return { r: (b.c - entry) / risk, days: k - i, done: true };
  }
  return { r: (I[last].c - entry) / risk, days: last - i, done: last === i + R.maxDays };
}

// Every completed trade the rule would have taken on this stock (one at a time, no overlap).
function backtest(I, kind, from = 200) {
  const trades = []; let nextFree = 0;
  for (let i = from; i < I.length - 1; i++) {
    if (i < nextFree) continue;
    if (!signalsAt(I, i).includes(kind)) continue;
    const res = replay(I, i, kind);
    if (!res) continue;
    if (!res.done) break;                                               // still open at the end of the data
    trades.push({ r: res.r, days: res.days, at: I[i].t });
    nextFree = i + res.days + 1;
  }
  return summarise(trades);
}
const quantile = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const pos = (s.length - 1) * q; const lo = Math.floor(pos), hi = Math.ceil(pos); return s[lo] + (s[hi] - s[lo]) * (pos - lo); };
function summarise(trades) {
  const n = trades.length, wins = trades.filter((t) => t.r > 0).length, sumR = trades.reduce((s, t) => s + t.r, 0);
  const days = trades.map((t) => t.days);
  return { signals: n, wins, sumR, winRate: n ? wins / n * 100 : null, avgR: n ? sumR / n : null, medDays: quantile(days, 0.5), p25: quantile(days, 0.25), p75: quantile(days, 0.75), days, rs: trades.map((t) => t.r) };
}

// Analyse one stock: today's signals and every rule's track record (the records also feed the universe-wide base rates).
// bars: [{t,o,h,l,c,v}] daily, oldest first (at least ~230). indexBars: its market's index.
function analyse(bars, indexBars) {
  const clean = (bars || []).filter((b) => b && isFinite(b.c) && isFinite(b.h) && isFinite(b.l) && b.c > 0 && b.h >= b.l);
  if (clean.length < 230) return null;
  const I = indicators(clean);
  const i = I.length - 1; const x = I[i];
  const stats = {}; for (const k of KINDS) stats[k] = backtest(I, k);
  const r3m = clean.length > 63 ? x.c / clean[clean.length - 64].c - 1 : null;
  let rs = null;
  if (indexBars && indexBars.length > 63 && r3m != null) { const ib = indexBars.filter((b) => isFinite(b.c)); rs = (r3m - (ib[ib.length - 1].c / ib[ib.length - 64].c - 1)) * 100; }
  const today = signalsAt(I, i).map((kind) => ({ kind, plan: plan(I, i, kind) }));
  return {
    price: x.c, rsi: x.rsi, rsi2: x.rsi2, atrPct: x.atr / x.c * 100, vsSma50: (x.c / x.s50 - 1) * 100, fromHigh: (x.c / x.hi252 - 1) * 100,
    rs, r3m: r3m == null ? null : r3m * 100, volRatio: x.v20 ? x.v / x.v20 : null, s5: x.s5, s20: x.s20, s50: x.s50, s200: x.s200,
    stats, today, spark: clean.slice(-60).map((b) => Math.round(b.c * 10000) / 10000), at: clean[i].t
  };
}

// Is a market in an uptrend (index above its 200-day average)?
function regime(indexBars) {
  const c = (indexBars || []).map((b) => b.c).filter((v) => isFinite(v));
  if (c.length < 200) return null;
  const s200 = c.slice(-200).reduce((s, v) => s + v, 0) / 200;
  return { up: c[c.length - 1] > s200, vs200: (c[c.length - 1] / s200 - 1) * 100 };
}

// Turn per-stock analyses into ranked ideas. results: [{ sym, name, region, currency, held, ...analyse() }]
// regimes: { region: regime() }. earnings: { sym: timestamp of next earnings } (optional).
function rank(results, { regimes = {}, earnings = {}, now = Date.now(), prior = 10 } = {}) {
  const ok = results.filter(Boolean);
  // Universe-wide base rate for each rule.
  const base = {};
  for (const k of KINDS) {
    const all = ok.flatMap((x) => x.stats[k].rs.map((r, j) => ({ r, days: x.stats[k].days[j] })));
    const s = summarise(all);
    base[k] = { n: s.signals, p: s.signals ? s.wins / s.signals : 0.5, avgR: s.avgR || 0, medDays: s.medDays, p25: s.p25, p75: s.p75 };
  }
  // Relative strength as a percentile across the universe.
  const rsList = ok.map((x) => x.rs).filter((v) => v != null).sort((a, b) => a - b);
  const rsPct = (v) => (v == null || !rsList.length ? null : Math.round(rsList.filter((y) => y <= v).length / rsList.length * 100));
  const ideas = [];
  for (const x of ok) {
    for (const t of x.today) {
      const k = t.kind, s = x.stats[k], b = base[k], R = RULES[k];
      const prob = (s.wins + prior * b.p) / (s.signals + prior);                      // this stock's record, shrunk towards the rule's base rate
      const expR = (s.sumR + prior * b.avgR) / (s.signals + prior);
      const own = s.signals >= 4;
      const hold = { med: Math.round((own ? s.medDays : b.medDays) || R.maxDays / 2), lo: Math.max(1, Math.round((own ? s.p25 : b.p25) || 1)), hi: Math.round((own ? s.p75 : b.p75) || R.maxDays), max: R.maxDays };
      const reg = regimes[x.region]; const regimeUp = reg ? reg.up : null;
      const rsp = rsPct(x.rs);
      const e = earnings[x.sym]; const eDays = e && e > now ? Math.ceil((e - now) / 864e5) : null;
      const earningsSoon = eDays != null && eDays <= hold.hi + 1;
      const flags = [];
      if (earningsSoon) flags.push(`Earnings in ${eDays} day${eDays === 1 ? '' : 's'}`);
      if (R.momentum && regimeUp === false) flags.push('Market below its 200-day average');
      if (t.plan.riskPct > 8) flags.push('Wide stop');
      if (s.signals < 3) flags.push('Little history on this stock');
      let score = prob * 100 + Math.max(-12, Math.min(12, expR * 25));
      if (R.momentum && rsp != null) score += (rsp - 50) / 6;
      if (R.momentum && regimeUp === false) score -= 15;
      if (earningsSoon) score -= 20;
      if (t.plan.riskPct > 8) score -= 6;
      score = Math.max(0, Math.min(99, Math.round(score)));
      const high = prob >= 0.6 && expR >= 0.15 && s.signals >= 3 && !earningsSoon && !(R.momentum && regimeUp === false) && t.plan.riskPct <= 8;
      if (expR <= 0 || (s.signals >= 5 && s.avgR <= 0)) continue;                    // no edge, or the rule has clearly lost money on this stock
      ideas.push({
        sym: x.sym, name: x.name, region: x.region, currency: x.currency, held: !!x.held, setup: k,
        price: x.price, entry: t.plan.entry, stop: t.plan.stop, target: t.plan.target, riskPct: t.plan.riskPct, rr: t.plan.rr, exit: t.plan.exit,
        prob: Math.round(prob * 1000) / 10, expR: Math.round(expR * 100) / 100, hold, tier: high ? 'High' : 'Watch', score, flags,
        earnings: e || null, rs: x.rs, rsPct: rsp, regimeUp, rsi: x.rsi, rsi2: x.rsi2, volRatio: x.volRatio, atrPct: x.atrPct, fromHigh: x.fromHigh,
        backtest: { signals: s.signals, wins: s.wins, winRate: s.winRate, avgR: s.avgR, medDays: s.medDays },
        base: { signals: b.n, winRate: Math.round(b.p * 1000) / 10, avgR: Math.round(b.avgR * 100) / 100, medDays: b.medDays },
        spark: x.spark, at: x.at
      });
    }
  }
  // One idea per stock (its best setup), best first.
  const best = new Map();
  for (const d of ideas.sort((a, b) => b.score - a.score)) if (!best.has(d.sym)) best.set(d.sym, d);
  return { ideas: [...best.values()], base };
}

module.exports = { KINDS, RULES, analyse, rank, regime, indicators, signalsAt, signalAt, plan, replay, backtest, summarise, rsiSeries, atrSeries };
