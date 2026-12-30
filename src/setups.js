// Swing-trade screener. Rule-based, using the criteria most swing screeners share:
//   trend   — price above a rising 50-day average, 50-day above 200-day
//   setup   — "Pullback": back near the 20-day average with RSI cooled to 38–58
//             "Breakout": close above the prior 20-day high on at least 1.5× normal volume
//   plan    — stop under the recent swing low (1–3 ATR away), target at 2× the risk
// Each rule is also replayed over that stock's own last two years, so every idea carries its track record:
// how often the same signal reached its target before its stop. This is a screen, not a prediction.

const sma = (a, n, i) => { if (i < n - 1) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += a[k]; return s / n; };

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

// Indicators for every day.
function indicators(bars) {
  const c = bars.map((x) => x.c), v = bars.map((x) => x.v || 0);
  const rsi = rsiSeries(c), atr = atrSeries(bars);
  return bars.map((x, i) => ({
    c: x.c, h: x.h, l: x.l, v: v[i],
    s20: sma(c, 20, i), s50: sma(c, 50, i), s200: sma(c, 200, i), s50ago: i >= 20 ? sma(c, 50, i - 20) : null,
    rsi: rsi[i], atr: atr[i], v20: i >= 20 ? sma(v, 20, i - 1) : null,
    hi20: i >= 20 ? Math.max(...bars.slice(i - 20, i).map((y) => y.h)) : null,
    lo10: i >= 10 ? Math.min(...bars.slice(i - 9, i + 1).map((y) => y.l)) : null,
    hi252: Math.max(...bars.slice(Math.max(0, i - 251), i + 1).map((y) => y.h))
  }));
}

// Which setup (if any) fires on day i.
function signalAt(I, i) {
  const x = I[i];
  if (!x || x.s200 == null || x.rsi == null || x.atr == null || x.s50ago == null) return null;
  const uptrend = x.c > x.s50 && x.s50 > x.s200 && x.s50 > x.s50ago;
  if (!uptrend) return null;
  const fromHigh = x.c / x.hi252 - 1;
  if (fromHigh < -0.15) return null;
  const near20 = x.c / x.s20 - 1;
  if (near20 >= -0.03 && near20 <= 0.02 && x.rsi >= 38 && x.rsi <= 58) return 'Pullback';
  if (x.hi20 && x.c > x.hi20 && x.v20 && x.v >= 1.5 * x.v20 && x.rsi >= 55 && x.rsi <= 75 && near20 <= 0.08) return 'Breakout';
  return null;
}

// Entry, stop and target for a signal on day i.
function plan(I, i) {
  const x = I[i];
  let stop = x.lo10 - 0.25 * x.atr;
  stop = Math.min(stop, x.c - 1 * x.atr);
  stop = Math.max(stop, x.c - 3 * x.atr);
  const risk = x.c - stop;
  return { entry: x.c, stop, target: x.c + 2 * risk, riskPct: risk / x.c * 100 };
}

// Replay a signal: +2R if the target is hit first, −1R if the stop is (or both in one day), else the 20-day exit.
function replay(I, i, p, hold = 20) {
  const risk = p.entry - p.stop;
  for (let k = i + 1; k <= Math.min(I.length - 1, i + hold); k++) {
    if (I[k].l <= p.stop) return { r: -1, days: k - i, done: true };
    if (I[k].h >= p.target) return { r: 2, days: k - i, done: true };
  }
  const end = Math.min(I.length - 1, i + hold);
  return { r: (I[end].c - p.entry) / risk, days: end - i, done: end === i + hold };
}

function backtest(I, kind) {
  let n = 0, wins = 0, sumR = 0, nextFree = 0;
  for (let i = 200; i < I.length - 1; i++) {
    if (i < nextFree) continue;
    const s = signalAt(I, i);
    if (s !== kind) continue;
    const res = replay(I, i, plan(I, i));
    if (!res.done) continue;
    n++; sumR += res.r; if (res.r > 0) wins++;
    nextFree = i + res.days + 1;
  }
  return { signals: n, wins, winRate: n ? wins / n * 100 : null, avgR: n ? sumR / n : null };
}

// Analyse one stock. bars: [{t,o,h,l,c,v}] daily, oldest first (at least ~260). indexBars: its market's index.
function analyse(bars, indexBars) {
  const clean = (bars || []).filter((b) => b && isFinite(b.c) && isFinite(b.h) && isFinite(b.l) && b.c > 0);
  if (clean.length < 230) return null;
  const I = indicators(clean);
  const i = I.length - 1;
  const kind = signalAt(I, i);
  if (!kind) return null;
  const p = plan(I, i);
  const bt = backtest(I, kind);
  const x = I[i];
  const r3m = clean.length > 63 ? x.c / clean[clean.length - 64].c - 1 : null;
  let rs = null;
  if (indexBars && indexBars.length > 63 && r3m != null) { const ib = indexBars.filter((b) => isFinite(b.c)); rs = (r3m - (ib[ib.length - 1].c / ib[ib.length - 64].c - 1)) * 100; }
  // Score: the track record of this rule on this stock, momentum against its market, and room to the high.
  const exp = bt.avgR == null ? 0 : Math.max(-1, Math.min(1.5, bt.avgR));
  const conf = Math.min(1, bt.signals / 6);
  const score = Math.round(50 + 30 * exp * conf + (rs != null ? Math.max(-10, Math.min(10, rs / 2)) : 0) + (kind === 'Breakout' ? 3 : 0) - (p.riskPct > 8 ? 8 : 0));
  return {
    setup: kind, price: x.c, entry: p.entry, stop: p.stop, target: p.target, riskPct: p.riskPct, rr: 2,
    rsi: x.rsi, vsSma50: (x.c / x.s50 - 1) * 100, fromHigh: (x.c / x.hi252 - 1) * 100, rs, r3m: r3m == null ? null : r3m * 100,
    volRatio: x.v20 ? x.v / x.v20 : null, backtest: bt, score: Math.max(0, Math.min(99, score)),
    spark: clean.slice(-60).map((b) => Math.round(b.c * 10000) / 10000), at: clean[i].t
  };
}

module.exports = { analyse, indicators, signalAt, plan, backtest, rsiSeries, atrSeries };
