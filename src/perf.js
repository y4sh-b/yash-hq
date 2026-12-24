// Investment gains, calculated the way brokers do it.
//
// For each Trading 212 account we know: today's holdings and their £ value, every trade (fill) with
// its £ cash impact, every dividend, and every deposit/withdrawal. From the trades we rebuild how many
// shares you held on any past date, value them with that day's market price (converted to £), and then:
//
//   gain over a period  = value now − value at start − money you put into investments during it + dividends
//   return %            = gain ÷ (value at start + money added, weighted by how long it was invested)   [Modified Dietz]
//   all-time gain       = account value now − net deposits (deposits − withdrawals)
//
// The S&P 500 is measured over exactly the same dates. The chart uses a time-weighted daily return so it
// can be compared with the index fairly.

const DAY = 86400000;

// Last close at or before time t (bars sorted by time). Falls back to the first bar if t is earlier.
function closeAt(bars, t) {
  if (!bars || !bars.length) return null;
  let lo = 0, hi = bars.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (bars[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans >= 0 ? bars[ans].c : bars[0].c;
}

function localMidnight(ts) { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

// Start of each period. "Today" on a weekend means the last trading day (Friday).
function periodStarts(now) {
  const mid = localMidnight(now);
  const wd = new Date(now).getDay();
  const today = wd === 6 ? mid - DAY : wd === 0 ? mid - 2 * DAY : mid;
  const y = new Date(now).getFullYear();
  return { d1: today, w1: now - 7 * DAY, m1: now - 30 * DAY, ytd: new Date(y, 0, 1).getTime(), y1: now - 365 * DAY };
}

// One instrument: how to turn "shares on date t" into £ on date t.
function makeInstrument(key, { qtyNow, valueNow, refGbp, refAt }, series, fx, livePrice) {
  const bars = series && series.bars && series.bars.length ? series.bars : null;
  const fxBars = fx && fx.length ? fx : null;
  // Reference point: now (from Trading 212's own valuation) or the last trade for sold holdings.
  const gbpRef = qtyNow > 1e-9 ? valueNow / qtyNow : refGbp;
  const tRef = qtyNow > 1e-9 ? null : refAt;
  const pRef = bars ? (tRef == null ? (livePrice || bars[bars.length - 1].c) : closeAt(bars, tRef)) : null;
  const fxRef = fxBars ? (tRef == null ? fxBars[fxBars.length - 1].c : closeAt(fxBars, tRef)) : 1;
  return {
    key, priced: !!bars,
    gbpAt(t) {
      if (!bars || !pRef) return gbpRef; // no price history: hold value flat (flows still correct)
      const p = closeAt(bars, t);
      const f = fxBars ? closeAt(fxBars, t) : 1;
      return gbpRef * (p / pRef) * (fxRef / f);
    }
  };
}

// Build a valuation model for one account.
function accountModel(acct, prices, fxFor, quotes) {
  const fills = (acct.fills || []).slice().sort((a, b) => a.at - b.at);
  const byKey = {};
  const keyOf = (x) => x.isin || x.ticker;
  for (const p of acct.positions || []) {
    const k = keyOf(p);
    byKey[k] = { key: k, ticker: p.ticker, isin: p.isin, ysym: p.ysym, ccy: p.ccy, qtyNow: Number(p.qty) || 0, valueNow: Number(p.value) || 0, fills: [] };
  }
  for (const f of fills) {
    const k = keyOf(f);
    if (!byKey[k]) byKey[k] = { key: k, ticker: f.ticker, isin: f.isin, ysym: f.ysym, ccy: f.ccy, qtyNow: 0, valueNow: 0, fills: [] };
    byKey[k].fills.push(f);
  }
  const inst = Object.values(byKey).map((h) => {
    const last = h.fills[h.fills.length - 1];
    const series = h.ysym ? prices[h.ysym] : null;
    const cur = series && series.currency ? String(series.currency) : '';
    const fx = /^GB[Pp]$|^GBX$/i.test(cur) || !cur ? null : fxFor(cur.toUpperCase());
    const q = h.ysym && quotes ? quotes[h.ysym] : null;
    const live = q && Date.now() - q.at < 2 * 3600000 ? q.price : null;
    const model = makeInstrument(h.key, { qtyNow: h.qtyNow, valueNow: h.valueNow, refGbp: last ? Math.abs(last.net) / Math.max(1e-9, last.qty) : 0, refAt: last ? last.at : null }, series, fx, live);
    return { ...h, model };
  });
  const qtyAt = (h, t) => { let q = h.qtyNow; for (const f of h.fills) if (f.at > t) q -= (f.side === 'BUY' ? 1 : -1) * f.qty; return q > 1e-9 ? q : 0; };
  const valueAt = (t) => inst.reduce((s, h) => { const q = qtyAt(h, t); return q ? s + q * h.model.gbpAt(t) : s; }, 0);
  const valueNow = inst.reduce((s, h) => s + h.valueNow, 0);
  const flows = fills.map((f) => ({ at: f.at, amt: (f.side === 'BUY' ? 1 : -1) * Math.abs(f.net) }));
  const divs = (acct.dividends || []).map((d) => ({ at: d.at, amt: Number(d.amount) || 0 }));
  return { inst, valueAt, valueNow, flows, divs, unpriced: inst.filter((h) => !h.model.priced && (h.qtyNow > 0 || h.fills.length)).map((h) => h.ticker) };
}

function periodResult(models, t, now) {
  let vStart = 0, vEnd = 0, cf = 0, wcf = 0, dv = 0;
  const span = Math.max(1, now - t);
  for (const m of models) {
    vStart += m.valueAt(t); vEnd += m.valueNow;
    for (const f of m.flows) if (f.at > t && f.at <= now) { cf += f.amt; wcf += f.amt * ((now - f.at) / span); }
    for (const d of m.divs) if (d.at > t && d.at <= now) dv += d.amt;
  }
  const gain = vEnd - vStart - cf + dv;
  const base = vStart + wcf;
  return { abs: gain, pct: base > 1 ? gain / base * 100 : null, start: vStart, end: vEnd, invested: cf, dividends: dv };
}

function spxChange(spx, t, now) {
  if (!spx || spx.length < 2) return null;
  if (spx[0].t > t + 4 * DAY) return null;
  return (closeAt(spx, now) / closeAt(spx, t) - 1) * 100;
}

// Time-weighted daily return index for the chart (last year).
function twrSeries(models, spx, now) {
  const out = [];
  const start = localMidnight(now - 365 * DAY);
  let prevV = null, prevEnd = null, idx = 100, spx0 = null;
  for (let d = start; d <= now; d += DAY) {
    const wd = new Date(d).getDay(); if (wd === 0 || wd === 6) continue;
    const end = Math.min(now, d + DAY - 1);
    const v = end >= now ? models.reduce((s, m) => s + m.valueNow, 0) : models.reduce((s, m) => s + m.valueAt(end), 0);
    if (prevV != null) {
      let cf = 0, dv = 0;
      for (const m of models) { for (const f of m.flows) if (f.at > prevEnd && f.at <= end) cf += f.amt; for (const x of m.divs) if (x.at > prevEnd && x.at <= end) dv += x.amt; }
      const den = prevV + cf;
      if (den > 1) idx *= 1 + (v - prevV - cf + dv) / den;
    }
    const s = spx && spx.length ? closeAt(spx, end) : null;
    if (spx0 == null && s) spx0 = s;
    if (v > 0 || prevV) out.push([end, Math.round(idx * 100) / 100, s && spx0 ? Math.round(s / spx0 * 10000) / 100 : null]);
    prevV = v; prevEnd = end;
  }
  return out;
}

// Per-holding price return (in £) for the holdings table and themes.
function holdingReturns(h, starts, now) {
  const out = {};
  if (!h.model.priced || h.qtyNow <= 0) return out;
  const gNow = h.model.gbpAt(now + DAY);
  for (const k of Object.keys(starts)) { const g = h.model.gbpAt(starts[k]); out[k] = g ? { pct: (gNow / g - 1) * 100, abs: h.valueNow * (1 - g / gNow) } : null; }
  return out;
}

function compute({ accounts, prices, fxFor, spx, quotes, now = Date.now() }) {
  const starts = periodStarts(now);
  const models = accounts.map((a) => ({ id: a.id, m: accountModel(a, prices, fxFor, quotes), a }));
  const groups = { all: {} };
  for (const k of Object.keys(starts)) groups.all[k] = periodResult(models.map((x) => x.m), starts[k], now);
  for (const x of models) { groups[x.id] = {}; for (const k of Object.keys(starts)) groups[x.id][k] = periodResult([x.m], starts[k], now); }
  // All time: account value (incl. cash) − net deposits.
  let nd = 0, base = 0, haveDeposits = false, firstDeposit = Infinity;
  for (const x of models) {
    const a = x.a; const deps = a.deposits || [];
    const net = deps.reduce((s, d) => s + d.amt, 0);
    if (deps.length) { firstDeposit = Math.min(firstDeposit, ...deps.map((d) => d.at)); }
    // Use deposits when the record looks complete; otherwise (e.g. shares transferred in with no cash record) use profit on cost.
    const useDeps = deps.length && net > 0 && (a.totalValue || 0) / net < 10;
    const g = useDeps ? (a.totalValue || 0) - net : (a.unrealised || 0) + (a.realised || 0);
    groups[x.id].all = { abs: g, pct: useDeps ? g / net * 100 : (a.cost ? g / a.cost * 100 : null), deposits: useDeps ? net : null };
    if (groups[x.id].all.deposits != null) { haveDeposits = true; nd += net; base += net; } else base += a.cost || 0;
  }
  const allAbs = models.reduce((s, x) => s + (groups[x.id].all ? groups[x.id].all.abs : 0), 0);
  groups.all.all = { abs: allAbs, pct: base > 0 ? allAbs / base * 100 : null, deposits: haveDeposits ? nd : null };
  const spxOut = {};
  for (const k of Object.keys(starts)) spxOut[k] = spxChange(spx, starts[k], now);
  const since = isFinite(firstDeposit) ? firstDeposit : null;
  spxOut.all = since ? spxChange(spx, since, now) : null;
  const holdings = {};
  for (const x of models) for (const h of x.m.inst) holdings[x.id + '|' + h.ticker] = holdingReturns(h, starts, now);
  const unpriced = Array.from(new Set(models.flatMap((x) => x.m.unpriced)));
  return { at: now, starts, groups, spx: spxOut, spxSince: since, holdings, series: twrSeries(models.map((x) => x.m), spx, now), unpriced, method: 'trades' };
}

module.exports = { compute, closeAt, periodStarts };
