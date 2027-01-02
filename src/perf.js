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
function periodStarts(now, quotes) {
  const mid = localMidnight(now);
  const wd = new Date(now).getDay();
  let today = wd === 6 ? mid - DAY : wd === 0 ? mid - 2 * DAY : mid;
  // Bank holidays (1 Jan, Good Friday, Christmas…): if no share market has traded since then, "today" is the last
  // trading session, the way brokers show it — not a flat 0.
  const last = Math.max(0, ...Object.entries(quotes || {}).filter(([k, q]) => q && q.marketTime && !/-USD$|-GBP$|=X$|=F$/.test(k)).map(([, q]) => q.marketTime));
  if (last && last < today && now - last < 6 * DAY) today = localMidnight(last);
  const y = new Date(now).getFullYear();
  return { d1: today, w1: now - 7 * DAY, m1: now - 30 * DAY, ytd: new Date(y, 0, 1).getTime(), y1: now - 365 * DAY };
}

// Factor that puts x in the same unit as ref (pence vs pounds are 100× apart).
function unitFix(x, ref) { if (!x || !ref) return 1; const r = x / ref; return r > 30 ? 0.01 : r < 1 / 30 ? 100 : 1; }
const MAX_DAY_MOVE = 0.35; // a bigger one-day move on a share or fund is treated as a data error

// One instrument: how to turn "shares on date t" into £ on date t.
// quote = latest Yahoo quote { price, prev (previous close), marketTime } if fresh.
function makeInstrument(key, { qtyNow, valueNow, refGbp, refAt, crypto }, series, fx, quote) {
  const bars = series && series.bars && series.bars.length ? series.bars : null;
  const fxBars = fx && fx.length ? fx : null;
  // Reference point: now (from the broker's own valuation) or the last trade for sold holdings.
  const gbpRef = qtyNow > 1e-9 ? valueNow / qtyNow : refGbp;
  const tRef = qtyNow > 1e-9 ? null : refAt;
  const lastBar = bars ? bars[bars.length - 1].c : null;
  let live = quote && quote.price ? quote.price : null;
  if (live && lastBar) live *= unitFix(live, lastBar);
  const pRef = bars ? (tRef == null ? (live || lastBar) : closeAt(bars, tRef)) : null;
  const fxRef = fxBars ? (tRef == null ? fxBars[fxBars.length - 1].c : closeAt(fxBars, tRef)) : 1;
  const m = {
    key, priced: !!bars, suspect: false,
    // Bars are stamped at the session open (crypto at 00:00 UTC), so "price at t" is the last bar
    // that started strictly before t — never a session that begins exactly at t.
    gbpAt(t) {
      if (!bars || !pRef) return gbpRef; // no price history: hold value flat (flows still correct)
      const p = closeAt(bars, t - 1);
      const f = fxBars ? closeAt(fxBars, t - 1) : 1;
      return gbpRef * (p / pRef) * (fxRef / f);
    },
    // Value per share at the start of "today" = previous close, the way brokers show the day's change.
    // If the market hasn't traded since t (e.g. US shares before New York opens), the price hasn't moved.
    dayStartGbp(t) {
      if (qtyNow <= 1e-9) return m.gbpAt(t);
      const fxMove = fxBars ? fxRef / closeAt(fxBars, t - 1) : 1;
      let g;
      if (quote && quote.price && quote.prev) {
        let prev = quote.prev * unitFix(quote.prev, quote.price);
        g = quote.marketTime >= t ? gbpRef * (prev / quote.price) * fxMove : gbpRef * fxMove;
      } else g = m.gbpAt(t);
      if (!g || !isFinite(g)) return gbpRef;
      if (!crypto && Math.abs(gbpRef / g - 1) > MAX_DAY_MOVE) { m.suspect = true; return gbpRef; }
      return g;
    }
  };
  return m;
}

// Build a valuation model for one account.
function accountModel(acct, prices, fxFor, quotes, now = Date.now()) {
  const fills = (acct.fills || []).slice().sort((a, b) => a.at - b.at);
  const byKey = {};
  const keyOf = (x) => x.isin || x.ticker;
  for (const p of acct.positions || []) {
    const k = keyOf(p);
    byKey[k] = { key: k, ticker: p.ticker, isin: p.isin, name: p.name, ysym: p.ysym, ccy: p.ccy, kind: p.kind, qtyNow: Number(p.qty) || 0, valueNow: Number(p.value) || 0, fills: [] };
  }
  for (const f of fills) {
    const k = keyOf(f);
    if (!byKey[k]) byKey[k] = { key: k, ticker: f.ticker, isin: f.isin, name: f.name || f.ticker, ysym: f.ysym, ccy: f.ccy, qtyNow: 0, valueNow: 0, fills: [] };
    byKey[k].fills.push(f);
  }
  const incomplete = [];
  for (const h of Object.values(byKey)) if (normaliseFills(h)) incomplete.push(h.ticker);
  const inst = Object.values(byKey).map((h) => {
    const last = [...h.fills].reverse().find((f) => f.net > 0 && f.qty > 0);
    const series = h.ysym ? prices[h.ysym] : null;
    const cur = series && series.currency ? String(series.currency) : '';
    const fx = /^GB[Pp]$|^GBX$/i.test(cur) || !cur ? null : fxFor(cur.toUpperCase());
    const q = h.ysym && quotes ? quotes[h.ysym] : null;
    const fresh = q && now - q.at < 6 * 3600000 ? q : null;
    const crypto = h.kind === 'crypto' || /-(USD|GBP|EUR|USDT)$/.test(h.ysym || '');
    const model = makeInstrument(h.key, { qtyNow: h.qtyNow, valueNow: h.valueNow, refGbp: last ? Math.abs(last.net) / Math.max(1e-9, last.qty) : 0, refAt: last ? last.at : null, crypto }, series, fx, fresh);
    // Shares moved in or out with no cash (e.g. an ISA transfer): value them at that day's price.
    for (const f of h.fills) if (f.transfer) f.net = f.qty * model.gbpAt(f.at + 1); // price on the transfer day
    return { ...h, model };
  });
  const qtyAt = (h, t) => { let q = h.qtyNow; for (const f of h.fills) if (f.at > t) q -= (f.side === 'BUY' ? 1 : -1) * f.qty; return q > 1e-9 ? q : 0; };
  const valueAt = (t) => inst.reduce((s, h) => { const q = qtyAt(h, t); return q ? s + q * h.model.gbpAt(t) : s; }, 0);
  const valueAtDay = (t) => inst.reduce((s, h) => { const q = qtyAt(h, t); return q ? s + q * h.model.dayStartGbp(t) : s; }, 0);
  const valueNow = inst.reduce((s, h) => s + h.valueNow, 0);
  const allFills = inst.flatMap((h) => h.fills);
  const flows = allFills.map((f) => ({ at: f.at, amt: (f.side === 'BUY' ? 1 : -1) * Math.abs(f.net) }));
  // Income: dividends (per holding) and interest on cash (account only).
  const divs = [...(acct.dividends || []), ...(acct.interest || [])].map((d) => ({ at: d.at, amt: Number(d.amount != null ? d.amount : d.amt) || 0, ticker: d.ticker || '' }));
  const transfers = allFills.filter((f) => f.transfer).map((f) => ({ at: f.at, amt: (f.side === 'BUY' ? 1 : -1) * f.net }));
  return { inst, qtyAt, valueAt, valueAtDay, valueNow, flows, divs, transfers, incomplete, unpriced: inst.filter((h) => !h.model.priced && (h.qtyNow > 0 || h.fills.length)).map((h) => h.ticker) };
}

// Prepare one holding's trades: drop stock splits (price history is already split-adjusted) and restate
// earlier quantities in today's share units; mark share transfers. Returns true if the history looks incomplete.
function normaliseFills(h) {
  h.fills = h.fills.map((f) => ({ ...f })).sort((a, b) => a.at - b.at);
  let q = h.qtyNow, factor = 1, broken = false;
  const keep = [];
  for (let i = h.fills.length - 1; i >= 0; i--) {
    const f = h.fills[i];
    const signed = (f.side === 'BUY' ? 1 : -1) * f.qty;
    if (f.kind === 'STOCK_SPLIT') {
      const after = q / factor, before = after - signed;
      if (before > 1e-9 && after > 1e-9) factor *= after / before;
      continue;
    }
    f.qty = f.qty * factor;
    if (f.kind === 'FOP' && !(f.net > 0)) f.transfer = true;
    q -= (f.side === 'BUY' ? 1 : -1) * f.qty;
    if (q < -1e-6 * Math.max(1, h.qtyNow)) broken = true;
    keep.push(f);
  }
  h.fills = keep.reverse();
  return broken;
}

function periodResult(models, t, now, day = false) {
  let vStart = 0, vEnd = 0, cf = 0, wcf = 0, dv = 0;
  const span = Math.max(1, now - t);
  for (const m of models) {
    vStart += day ? m.valueAtDay(t) : m.valueAt(t); vEnd += m.valueNow;
    for (const f of m.flows) if (f.at > t && f.at <= now) { cf += f.amt; wcf += f.amt * ((now - f.at) / span); }
    for (const d of m.divs) if (d.at > t && d.at <= now) dv += d.amt;
  }
  const gain = vEnd - vStart - cf + dv;
  const base = vStart + wcf;
  return { abs: gain, pct: dietzPct(gain, base, vStart, vEnd, cf), start: vStart, end: vEnd, invested: cf, dividends: dv };
}

// Gain between any two dates (used for the month-by-month review).
function windowResult(models, t0, t1, now) {
  let vStart = 0, vEnd = 0, cf = 0, wcf = 0, dv = 0;
  const span = Math.max(1, t1 - t0);
  for (const m of models) {
    vStart += m.valueAt(t0); vEnd += t1 >= now ? m.valueNow : m.valueAt(t1);
    for (const f of m.flows) if (f.at > t0 && f.at <= t1) { cf += f.amt; wcf += f.amt * ((t1 - f.at) / span); }
    for (const d of m.divs) if (d.at > t0 && d.at <= t1) dv += d.amt;
  }
  const gain = vEnd - vStart - cf + dv;
  return { abs: gain, pct: dietzPct(gain, vStart + wcf, vStart, vEnd, cf), start: vStart, end: vEnd, invested: cf, dividends: dv };
}

// Return % is only meaningful when enough money was invested over the period.
function dietzPct(gain, base, vStart, vEnd, cf) {
  const scale = Math.max(vStart, vEnd, Math.abs(cf));
  return base > Math.max(1, 0.02 * scale) ? gain / base * 100 : null;
}

// One holding's gain over a period (money-weighted, including trades and its dividends).
function holdingPeriod(m, h, t, now, day = false) {
  const span = Math.max(1, now - t);
  const vStart = m.qtyAt(h, t) * (day ? h.model.dayStartGbp(t) : h.model.gbpAt(t));
  let cf = 0, wcf = 0, dv = 0;
  for (const f of h.fills) if (f.at > t && f.at <= now) { const a = (f.side === 'BUY' ? 1 : -1) * Math.abs(f.net); cf += a; wcf += a * ((now - f.at) / span); }
  for (const d of m.divs) if (d.ticker && d.ticker === h.ticker && d.at > t && d.at <= now) dv += d.amt;
  if (!vStart && !h.valueNow && !cf) return null;
  const gain = h.valueNow - vStart - cf + dv;
  return { abs: gain, pct: dietzPct(gain, vStart + wcf, vStart, h.valueNow, cf), start: vStart, end: h.valueNow, invested: cf, dividends: dv };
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
  const gNow = h.valueNow / h.qtyNow; // the broker's own price now
  for (const k of Object.keys(starts)) { const g = k === 'd1' ? h.model.dayStartGbp(starts[k]) : h.model.gbpAt(starts[k]); out[k] = g ? { pct: (gNow / g - 1) * 100, abs: h.valueNow * (1 - g / gNow) } : null; }
  return out;
}

// A benchmark's return in pounds between t and now (USD indices are converted at each date's rate).
function benchChange(b, t, now) {
  if (!b || !b.bars || b.bars.length < 2 || b.bars[0].t > t + 4 * DAY) return null;
  const p = closeAt(b.bars, now) / closeAt(b.bars, t);
  const f = b.fx && b.fx.length ? closeAt(b.fx, t) / closeAt(b.fx, now) : 1;
  return (p * f - 1) * 100;
}

function compute({ accounts, prices, fxFor, spx, quotes, benchmarks = {}, now = Date.now() }) {
  const starts = periodStarts(now, quotes);
  const models = accounts.map((a) => ({ id: a.id, m: accountModel(a, prices, fxFor, quotes, now), a }));
  const groups = { all: {} };
  for (const k of Object.keys(starts)) groups.all[k] = periodResult(models.map((x) => x.m), starts[k], now, k === 'd1');
  for (const x of models) { groups[x.id] = {}; for (const k of Object.keys(starts)) groups[x.id][k] = periodResult([x.m], starts[k], now, k === 'd1'); }
  // All time: account value (incl. cash) − net deposits.
  let nd = 0, base = 0, haveDeposits = false, firstDeposit = Infinity;
  for (const x of models) {
    const a = x.a; const deps = a.deposits || [];
    // Shares transferred in count as money paid in, just like a deposit.
    const net = deps.reduce((s, d) => s + d.amt, 0) + x.m.transfers.reduce((s, d) => s + d.amt, 0);
    if (deps.length || x.m.transfers.length) { firstDeposit = Math.min(firstDeposit, ...x.m.transfers.map((d) => d.at)); }
    if (deps.length) { firstDeposit = Math.min(firstDeposit, ...deps.map((d) => d.at)); }
    // Use deposits when the record looks complete; otherwise (e.g. shares transferred in with no cash record) use profit on cost.
    const useDeps = (deps.length || x.m.transfers.length) && net > 0 && (a.totalValue || 0) / net < 10;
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
  // Each holding's own gain per period (money-weighted), including ones sold during the period.
  const contrib = {};
  for (const x of models) for (const h of x.m.inst) {
    const per = {};
    for (const k of Object.keys(starts)) per[k] = holdingPeriod(x.m, h, starts[k], now, k === 'd1');
    if (Object.values(per).some(Boolean)) contrib[x.id + '|' + h.ticker] = { acct: x.id, ticker: h.ticker, isin: h.isin, ysym: h.ysym, name: h.name || h.ticker, value: h.valueNow, held: h.qtyNow > 0, priced: h.model.priced, per };
  }
  const bench = {};
  for (const [sym, b] of Object.entries(benchmarks)) {
    bench[sym] = { name: b.name || sym };
    for (const k of Object.keys(starts)) bench[sym][k] = benchChange(b, starts[k], now);
    bench[sym].all = since ? benchChange(b, since, now) : null;
  }
  // Month by month for the last 12 months (plus this month so far).
  const monthly = [];
  const d0 = new Date(now);
  for (let k = 12; k >= 0; k--) {
    const a = new Date(d0.getFullYear(), d0.getMonth() - k, 1).getTime();
    const b = k === 0 ? now : new Date(d0.getFullYear(), d0.getMonth() - k + 1, 1).getTime();
    const r = windowResult(models.map((x) => x.m), a, b, now);
    const bm = {}; for (const [sym, bb] of Object.entries(benchmarks)) bm[sym] = benchChange(bb, a, b);
    monthly.push({ month: new Date(a).toISOString().slice(0, 7), from: a, to: b, ...r, bench: bm });
  }
  const checks = {};
  for (const x of models) checks[x.id] = { fills: x.m.flows.length, deposits: (x.a.deposits || []).length, transfers: x.m.transfers.length, incomplete: x.m.incomplete, unpriced: x.m.unpriced };
  const series = twrSeries(models.map((x) => x.m), spx, now);
  // Every benchmark on the same dates as your line, rebased to 100 at the start (in pounds).
  const benchSeries = {};
  if (series.length) for (const [sym, b] of Object.entries(benchmarks)) {
    if (!b.bars || !b.bars.length) continue;
    const t0 = series[0][0];
    const base = closeAt(b.bars, t0) / (b.fx && b.fx.length ? closeAt(b.fx, t0) : 1);
    benchSeries[sym] = series.map(([t]) => { const v = closeAt(b.bars, t) / (b.fx && b.fx.length ? closeAt(b.fx, t) : 1); return base ? Math.round(v / base * 10000) / 100 : null; });
  }
  const suspect = Array.from(new Set(models.flatMap((x) => x.m.inst.filter((h) => h.model.suspect).map((h) => h.name || h.ticker))));
  return { at: now, starts, groups, suspect, spx: spxOut, spxSince: since, holdings, contrib, bench, benchSeries, monthly, checks, series, unpriced, method: 'trades' };
}

module.exports = { compute, closeAt, periodStarts, unitFix };
