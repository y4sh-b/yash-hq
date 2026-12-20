// Investment performance from real price history.
// For each holding we know today's value (from Trading 212) and its price history (from Yahoo).
// Its value on an earlier date = today's value × (price then / price now), adjusted for currency moves.
// That gives day/week/month/year changes for your current holdings straight away, and a like-for-like
// comparison with the S&P 500 over the same dates.

const DAY = 86400000;
const PERIODS = { d1: 1, w1: 7, m1: 30, ytd: 'ytd', y1: 365 };

// Last close on or before time t.
function closeAt(bars, t) {
  if (!bars || !bars.length) return null;
  let lo = 0, hi = bars.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (bars[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans >= 0 ? bars[ans].c : null;
}
const lastClose = (bars) => (bars && bars.length ? bars[bars.length - 1].c : null);

function periodStart(key, now) {
  if (key === 'd1') return null; // handled as "previous close"
  if (key === 'ytd') { const d = new Date(now); return new Date(d.getFullYear(), 0, 1).getTime() - 1; }
  return now - PERIODS[key] * DAY;
}

// fxFor(ccy) returns bars of "units of ccy per 1 GBP" (e.g. GBPUSD=X), or null for GBP/GBX.
function ratio(bars, fx, key, now) {
  const pNow = lastClose(bars);
  if (!pNow) return null;
  let pThen, fxThen = 1, fxNow = 1;
  if (key === 'd1') {
    if (bars.length < 2) return null;
    pThen = bars[bars.length - 2].c;
    if (fx && fx.length > 1) { fxNow = lastClose(fx); fxThen = fx[fx.length - 2].c; }
  } else {
    const t = periodStart(key, now);
    if (bars[0].t > t + 4 * DAY) return null; // not enough history
    pThen = closeAt(bars, t);
    if (fx) { fxNow = lastClose(fx); fxThen = closeAt(fx, t) || fxNow; }
  }
  if (!pThen) return null;
  // GBP value ratio then/now: (pThen/fxThen) / (pNow/fxNow)
  return (pThen / fxThen) / (pNow / fxNow);
}

function compute({ positions, prices, fxBars, spx, now = Date.now() }) {
  const out = { at: now, holdings: {}, groups: {}, spx: {}, coverage: { priced: 0, total: positions.length, missing: [] } };
  const keys = Object.keys(PERIODS);
  for (const k of keys) {
    const pNow = lastClose(spx);
    let pThen = null;
    if (spx && spx.length > 1) pThen = k === 'd1' ? spx[spx.length - 2].c : (spx[0].t <= periodStart(k, now) + 4 * DAY ? closeAt(spx, periodStart(k, now)) : null);
    out.spx[k] = pNow && pThen ? (pNow / pThen - 1) * 100 : null;
  }
  const groupAcc = {};
  const addTo = (g, k, then, nowV) => { groupAcc[g] = groupAcc[g] || {}; const a = groupAcc[g][k] = groupAcc[g][k] || { then: 0, now: 0 }; a.then += then; a.now += nowV; };
  for (const p of positions) {
    const pr = prices[p.ysym];
    if (!p.ysym || !pr || !pr.bars || pr.bars.length < 2) { out.coverage.missing.push(p.name || p.ticker); continue; }
    out.coverage.priced++;
    const ccy = String(p.ccy || pr.currency || 'GBP').toUpperCase();
    const fx = ccy === 'GBP' || ccy === 'GBX' || ccy === 'GBP' ? null : (fxBars[ccy] || null);
    const h = {};
    for (const k of keys) {
      const r = ratio(pr.bars, fx, k, now);
      if (r == null) { h[k] = null; continue; }
      const then = p.value * r;
      h[k] = { abs: p.value - then, pct: (1 / r - 1) * 100 };
      addTo('all', k, then, p.value); addTo(p.acct, k, then, p.value);
    }
    out.holdings[p.key] = h;
  }
  for (const g of Object.keys(groupAcc)) {
    out.groups[g] = {};
    for (const k of keys) { const a = groupAcc[g][k]; out.groups[g][k] = a && a.then ? { abs: a.now - a.then, pct: (a.now / a.then - 1) * 100 } : null; }
  }
  // Daily series for the last year: value of today's holdings on each date, and the S&P 500 rebased to it.
  const series = [];
  const start = now - 365 * DAY;
  const total = positions.reduce((s, p) => s + (prices[p.ysym] && prices[p.ysym].bars && prices[p.ysym].bars.length > 1 ? p.value : 0), 0);
  if (total > 0 && spx && spx.length > 1) {
    const spxNow = lastClose(spx);
    for (let t = start; t <= now; t += DAY) {
      const wd = new Date(t).getDay(); if (wd === 0 || wd === 6) continue;
      let v = 0, ok = true;
      for (const p of positions) {
        const pr = prices[p.ysym]; if (!pr || !pr.bars || pr.bars.length < 2) continue;
        const ccy = String(p.ccy || pr.currency || 'GBP').toUpperCase();
        const fx = ccy === 'GBP' || ccy === 'GBX' ? null : (fxBars[ccy] || null);
        const pT = closeAt(pr.bars, t), pN = lastClose(pr.bars);
        if (!pT) { ok = false; break; }
        const fxT = fx ? (closeAt(fx, t) || lastClose(fx)) : 1, fxN = fx ? lastClose(fx) : 1;
        v += p.value * ((pT / fxT) / (pN / fxN));
      }
      const s = closeAt(spx, t);
      if (ok && s) series.push([t, Math.round(v * 100) / 100, Math.round(total * (s / spxNow) * 100) / 100]);
    }
  }
  out.series = series;
  return out;
}

module.exports = { compute, closeAt, PERIODS };
