'use strict';
// Model portfolio: a transparent, rules-based stock ranking with its own walk-forward backtest.
//
// 1. Price model (backtested): every month, each stock in the UK, European and US universe gets a score from five
//    well-documented factors, computed from month-end closes only:
//      momentum 12-1 (the last year excluding the latest month)  35%
//      momentum 6 months                                         20%
//      trend (price vs its 10-month average)                     20%
//      low volatility (steadier monthly returns)                 20%
//      short-term reversal (last month's loser bounces)           5%
//    Factor values are turned into cross-sectional z-scores (capped at ±3) so no single stock dominates.
// 2. Backtest: each month buy the top N equally weighted, hold one month, pay 0.2% on everything traded, repeat.
//    Compared with holding every stock in the universe equally and with the S&P 500. A second version also moves to
//    cash when the S&P 500 is below its 10-month average (a classic trend filter).
// 3. Today's picks: the price model's current ranking, then for the leaders a fundamental check (valuation, quality,
//    growth, analyst targets and forecast revisions, big-investor and director buying). Fundamentals can't be
//    backtested here (no history of them), so they are shown separately and weigh 40%.
// Limits: the universe is today's large companies, so the backtest has survivorship bias (firms that collapsed
// aren't in it) and will flatter results; returns are in each stock's own currency; past results don't repeat reliably.

const W = { mom12: 0.35, mom6: 0.2, trend: 0.2, lowvol: 0.2, rev1: 0.05 };
const COST = 0.002;

const mkey = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
// Last close of each calendar month (the current month's latest close stands for "now").
function monthly(bars) {
  const out = []; for (const b of bars || []) { if (!(b && b.c > 0)) continue; const k = mkey(b.t); if (out.length && out[out.length - 1][0] === k) out[out.length - 1] = [k, b.c]; else out.push([k, b.c]); }
  return out;
}
const sd = (a) => { if (a.length < 2) return null; const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
// Compact record kept per stock: 6 years of month-end closes plus a few daily statistics for risk.
function compact(bars) {
  const b = (bars || []).filter((x) => x && x.c > 0); if (b.length < 260) return null;
  const c = b.map((x) => x.c), n = c.length, last = c[n - 1];
  const rets = []; for (let i = n - 252; i < n; i++) rets.push(Math.log(c[i] / c[i - 1]));
  let peak = 0, dd = 0; for (const v of c.slice(-252)) { peak = Math.max(peak, v); dd = Math.min(dd, v / peak - 1); }
  const sma200 = c.slice(-200).reduce((s, v) => s + v, 0) / 200;
  return { m: monthly(b).slice(-73), price: last, vol: sd(rets) * Math.sqrt(252) * 100, maxDd1y: dd * 100, above200: last > sma200, sma200, r1m: (last / c[n - 22] - 1) * 100, r12m: (last / c[n - 253] - 1) * 100 };
}

// Factor values for one stock at month index i of its own close series (needs 13 months before i).
function factors(cl, i) {
  if (i < 12 || !(cl[i] > 0) || !(cl[i - 12] > 0) || !(cl[i - 1] > 0)) return null;
  const mr = []; for (let j = i - 11; j <= i; j++) if (cl[j] > 0 && cl[j - 1] > 0) mr.push(cl[j] / cl[j - 1] - 1);
  if (mr.length < 10) return null;
  const sma10 = cl.slice(i - 9, i + 1).reduce((s, v) => s + v, 0) / 10;
  return { mom12: cl[i - 1] / cl[i - 12] - 1, mom6: cl[i] / cl[i - 6] - 1, trend: cl[i] / sma10 - 1, lowvol: -sd(mr), rev1: -(cl[i] / cl[i - 1] - 1), sma10 };
}
function zscores(rows, key) {
  const v = rows.map((r) => r.f[key]); const m = v.reduce((s, x) => s + x, 0) / v.length; const s = sd(v) || 1;
  rows.forEach((r, k) => { r.z[key] = Math.max(-3, Math.min(3, (v[k] - m) / s)); });
}
// Rank all stocks at a month (key), each stock's close series aligned to the shared month axis.
function rankAt(series, t) {
  const rows = [];
  for (const [sym, cl] of Object.entries(series)) { const f = factors(cl, t); if (f && Object.values(f).every((x) => isFinite(x))) rows.push({ sym, f, z: {} }); }
  if (rows.length < 8) return [];
  for (const k of Object.keys(W)) zscores(rows, k);
  for (const r of rows) r.score = Object.entries(W).reduce((s, [k, w]) => s + w * r.z[k], 0);
  rows.sort((a, b) => b.score - a.score);
  rows.forEach((r, k) => { r.rank = k + 1; r.pct = 100 * (1 - k / (rows.length - 1 || 1)); });
  return rows;
}
// Put every stock's month-end closes on one month axis.
function align(data, months) {
  const series = {};
  for (const [sym, d] of Object.entries(data)) { const map = new Map(d.m); series[sym] = months.map((k) => map.get(k) || null); }
  return series;
}
function stats(rets, perYear = 12) {
  if (!rets.length) return null;
  let eq = 1, peak = 1, dd = 0; const curve = [1];
  for (const r of rets) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); curve.push(eq); }
  const yrs = rets.length / perYear; const m = rets.reduce((s, v) => s + v, 0) / rets.length; const v = sd(rets) || 0;
  return { cagr: (Math.pow(eq, 1 / yrs) - 1) * 100, total: (eq - 1) * 100, vol: v * Math.sqrt(perYear) * 100, sharpe: v ? (m * perYear - 0.03) / (v * Math.sqrt(perYear)) : null, maxDd: dd * 100, months: rets.length, curve, best: Math.max(...rets) * 100, worst: Math.min(...rets) * 100 };
}
// Walk-forward backtest. data: {sym: {m:[[key,close]]}}, bench: [[key, close]] (S&P 500).
function backtest(data, bench, { top = 10 } = {}) {
  const months = (bench || []).map((x) => x[0]);
  if (months.length < 26) return null;
  const series = align(data, months); const bc = months.map((k) => (new Map(bench)).get(k));
  const model = [], filtered = [], equal = [], spx = [], decile = [], hits = []; let held = new Set(); const factorRet = Object.fromEntries(Object.keys(W).map((k) => [k, []]));
  const keys = [];
  for (let t = 12; t < months.length - 1; t++) {
    const rows = rankAt(series, t).filter((r) => series[r.sym][t + 1] > 0);
    if (rows.length < Math.max(12, top * 2)) continue;
    const next = (r) => series[r.sym][t + 1] / series[r.sym][t] - 1;
    const pick = rows.slice(0, top);
    const turnover = pick.filter((r) => !held.has(r.sym)).length / top; held = new Set(pick.map((r) => r.sym));
    const rm = pick.reduce((s, r) => s + next(r), 0) / pick.length - turnover * COST * 2;
    const ew = rows.reduce((s, r) => s + next(r), 0) / rows.length;
    const sp = bc[t] && bc[t + 1] ? bc[t + 1] / bc[t] - 1 : ew;
    const sma = bc.slice(t - 9, t + 1).filter(Boolean); const riskOn = !bc[t] || sma.length < 10 || bc[t] >= sma.reduce((s, v) => s + v, 0) / sma.length;
    model.push(rm); equal.push(ew); spx.push(sp); filtered.push(riskOn ? rm : 0.0025); hits.push(rm > ew ? 1 : 0); keys.push(months[t + 1]);
    const d = Math.max(1, Math.floor(rows.length / 10));
    decile.push(rows.slice(0, d).reduce((s, r) => s + next(r), 0) / d - rows.slice(-d).reduce((s, r) => s + next(r), 0) / d);
    // Each factor on its own: top fifth minus bottom fifth.
    for (const k of Object.keys(W)) { const srt = rows.slice().sort((a, b) => b.z[k] - a.z[k]); const q = Math.max(1, Math.floor(srt.length / 5)); factorRet[k].push(srt.slice(0, q).reduce((s, r) => s + next(r), 0) / q - srt.slice(-q).reduce((s, r) => s + next(r), 0) / q); }
  }
  if (model.length < 12) return null;
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const factorsLast = Object.fromEntries(Object.entries(factorRet).map(([k, a]) => [k, { m3: sum(a.slice(-3)) * 100, m12: sum(a.slice(-12)) * 100, all: sum(a) / (a.length / 12) * 100 }]));
  const yearly = {}; keys.forEach((k, i) => { const y = k.slice(0, 4); (yearly[y] = yearly[y] || { model: 1, equal: 1, spx: 1 }); yearly[y].model *= 1 + model[i]; yearly[y].equal *= 1 + equal[i]; yearly[y].spx *= 1 + spx[i]; });
  return {
    from: keys[0], to: keys[keys.length - 1], top, keys,
    model: stats(model), filtered: stats(filtered), equal: stats(equal), spx: stats(spx),
    hitRate: sum(hits) / hits.length * 100, decileSpread: sum(decile) / decile.length * 100,
    factors: factorsLast, yearly: Object.entries(yearly).map(([y, v]) => ({ y, model: (v.model - 1) * 100, equal: (v.equal - 1) * 100, spx: (v.spx - 1) * 100 }))
  };
}

// Fundamental check for candidates, each part scored 0–100 as a percentile within the candidates.
function pctRank(vals, v, higherBetter = true) { const a = vals.filter((x) => x != null && isFinite(x)); if (v == null || !isFinite(v) || a.length < 4) return null; const below = a.filter((x) => (higherBetter ? x < v : x > v)).length; return Math.round(below / (a.length - 1) * 100); }
function fundamentalScores(cands) {
  const F = cands.map((c) => c.fund || {});
  const get = (k) => F.map((f) => f[k]);
  const fcfY = F.map((f) => require('./sectordeep').fcfYield(f));
  const up = F.map((f) => (f.target && f.price ? (f.target / f.price - 1) * 100 : null));
  const rev = cands.map((c) => { const s = c.street; if (!s) return null; const u = (s.estimates || []).reduce((a, e) => a + (e.up30 || 0), 0), d = (s.estimates || []).reduce((a, e) => a + (e.down30 || 0), 0); return u + d ? (u - d) / (u + d) : 0; });
  const own = cands.map((c) => { const s = c.street; if (!s) return null; const n = s.insiderNet || {}; return (s.holdersAdding - s.holdersCutting) / Math.max(1, s.holdersAdding + s.holdersCutting) + ((n.buys || 0) > (n.sells || 0) / 3 ? 0.3 : 0); });
  return cands.map((c, i) => {
    const f = F[i]; const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null; };
    const pe = f.fpe != null && f.fpe > 0 ? f.fpe : f.pe != null && f.pe > 0 ? f.pe : null;
    const parts = {
      value: avg([pctRank(get('fpe').map((x, k) => (x > 0 ? x : (F[k].pe > 0 ? F[k].pe : null))), pe, false), pctRank(fcfY, fcfY[i]), pctRank(get('peg').map((x) => (x > 0 ? x : null)), f.peg > 0 ? f.peg : null, false)]),
      quality: avg([pctRank(get('roe'), f.roe), pctRank(get('opMargin'), f.opMargin), pctRank(get('de'), f.de, false)]),
      growth: avg([pctRank(get('revGrowth'), f.revGrowth), pctRank(get('epsGrowth'), f.epsGrowth)]),
      analysts: avg([pctRank(up, up[i]), pctRank(get('recMean'), f.recMean, false), pctRank(rev, rev[i])]),
      owners: pctRank(own, own[i])
    };
    const have = Object.values(parts).filter((v) => v != null);
    return { parts, score: have.length >= 2 ? Math.round(have.reduce((s, v) => s + v, 0) / have.length) : null, upside: up[i], fcfYield: fcfY[i], pe };
  });
}
// Plain-English reasons for one pick.
function reasons(p) {
  const out = []; const z = p.z || {}; const f = p.f || {};
  if (z.mom12 > 0.8) out.push(`strong 12-month momentum (${f.mom12 >= 0 ? '+' : ''}${(f.mom12 * 100).toFixed(0)}% excluding the last month)`);
  if (z.trend > 0.5) out.push(`trading ${(f.trend * 100).toFixed(0)}% above its 10-month average`);
  if (z.lowvol > 0.8) out.push('steadier than most of the universe');
  if (p.fundCheck) {
    const P = p.fundCheck.parts;
    if (P.value != null && P.value >= 65) out.push(`good value against the other candidates${p.fundCheck.pe ? ` (P/E ${p.fundCheck.pe.toFixed(1)})` : ''}`);
    if (P.quality != null && P.quality >= 65) out.push('high-quality business (returns and margins)');
    if (P.growth != null && P.growth >= 65) out.push('faster sales and earnings growth');
    if (P.analysts != null && P.analysts >= 65) out.push(`analysts positive${p.fundCheck.upside != null ? ` (average target ${p.fundCheck.upside >= 0 ? '+' : ''}${p.fundCheck.upside.toFixed(0)}%)` : ''}`);
    if (P.owners != null && P.owners >= 70) out.push('big investors adding / directors buying');
    if (P.value != null && P.value <= 20) out.push('expensive — priced for strong results');
  }
  return out;
}
// Combine: 60% price model (percentile), 40% fundamentals when available. Suggested weights are inverse-volatility, capped at 15%.
function combine(rows, funds) {
  const out = rows.map((r, i) => { const fc = funds[i]; const final = fc && fc.score != null ? Math.round(0.6 * r.pct + 0.4 * fc.score) : Math.round(r.pct); return { ...r, fundCheck: fc, final }; }).sort((a, b) => b.final - a.final);
  return out;
}
function weights(list) {
  const inv = list.map((p) => 1 / Math.max(10, p.risk && p.risk.vol ? p.risk.vol : 30)); const s = inv.reduce((a, v) => a + v, 0) || 1;
  let w = inv.map((v) => v / s); for (let it = 0; it < 5; it++) { const over = w.reduce((a, v) => a + Math.max(0, v - 0.15), 0); if (over < 1e-6) break; const room = w.filter((v) => v < 0.15).reduce((a, v) => a + v, 0) || 1; w = w.map((v) => (v > 0.15 ? 0.15 : v + over * v / room)); }
  return w.map((v) => Math.round(v * 1000) / 10);
}
// Market regime from the S&P 500 and breadth of the universe.
function regime(benchM, series, t) {
  const bc = benchM.map((x) => x[1]); const n = bc.length; if (n < 11) return null;
  const sma = bc.slice(n - 10).reduce((s, v) => s + v, 0) / 10; const spxUp = bc[n - 1] >= sma;
  let up = 0, tot = 0; for (const cl of Object.values(series)) { const f = factors(cl, t); if (f) { tot++; if (cl[t] >= f.sma10) up++; } }
  const breadth = tot ? up / tot * 100 : null;
  return { spxUp, spxVsSma: (bc[n - 1] / sma - 1) * 100, breadth, label: spxUp && breadth >= 55 ? 'Risk-on: uptrend with broad participation' : spxUp ? 'Uptrend, but fewer stocks taking part' : breadth < 40 ? 'Downtrend: the trend filter would hold cash' : 'Weakening: S&P 500 below its 10-month average' };
}

module.exports = { W, COST, monthly, compact, factors, rankAt, align, backtest, stats, fundamentalScores, reasons, combine, weights, regime, mkey };
