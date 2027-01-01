// Prices and history from Yahoo Finance's public chart endpoint (no key needed).
// Unofficial and for personal use; if Yahoo changes it, prices pause and the rest of the app keeps working.
const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// Factor that puts x in the same unit as ref (×100 or ÷100 when they are 100× apart, pence vs pounds).
function unitFix(x, ref) {
  if (!x || !ref) return 1;
  const r = x / ref;
  return r > 30 ? 0.01 : r < 1 / 30 ? 100 : 1;
}

async function chart(symbol, { range = '2y', interval = '1d' } = {}) {
  let lastErr;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false&events=div%2Csplit`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (res.status === 404) throw new Error(`Yahoo has no data for ${symbol}`);
      if (!res.ok) throw new Error(`Yahoo HTTP ${res.status}`);
      const j = await res.json();
      const r = j && j.chart && j.chart.result && j.chart.result[0];
      if (!r) throw new Error((j && j.chart && j.chart.error && j.chart.error.description) || `No data for ${symbol}`);
      const ts = r.timestamp || [];
      const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
      const bars = [];
      for (let i = 0; i < ts.length; i++) {
        if (q.close == null || q.close[i] == null) continue;
        bars.push({ t: ts[i] * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume ? q.volume[i] || 0 : 0 });
      }
      const m = r.meta || {};
      const price = Number(m.regularMarketPrice != null ? m.regularMarketPrice : (bars.length ? bars[bars.length - 1].c : 0));
      // Yahoo sometimes mixes pence and pounds on London listings. Put every bar in the same unit as
      // today's price, working backwards from the most recent one.
      let ref = price || (bars.length ? bars[bars.length - 1].c : 0);
      for (let i = bars.length - 1; i >= 0; i--) {
        const k = unitFix(bars[i].c, ref);
        if (k !== 1) for (const f of ['o', 'h', 'l', 'c']) if (bars[i][f] != null) bars[i][f] *= k;
        ref = bars[i].c;
      }
      let prevClose = Number(m.chartPreviousClose != null ? m.chartPreviousClose : m.previousClose) || null;
      if (prevClose && price) prevClose *= unitFix(prevClose, price);
      return {
        symbol, name: m.longName || m.shortName || symbol, currency: m.currency || '', exchange: m.exchangeName || '',
        price, prevClose, marketTime: (m.regularMarketTime || 0) * 1000, tz: m.exchangeTimezoneName || '', bars
      };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Yahoo unavailable');
}

// Latest price with today's change, using the daily bars (last close vs the one before).
async function quote(symbol) {
  const c = await chart(symbol, { range: '5d', interval: '1d' });
  const b = c.bars;
  const price = c.price || (b.length ? b[b.length - 1].c : 0);
  // Previous close = last daily bar from an earlier date than the latest session.
  const lastDay = b.length ? new Date(b[b.length - 1].t).toDateString() : '';
  const prevBar = [...b].reverse().find((x) => new Date(x.t).toDateString() !== lastDay);
  let prev = prevBar ? prevBar.c : NaN;
  if (prev && price) prev *= unitFix(prev, price);
  return { symbol, name: c.name, currency: c.currency, price, prev: prev || null, changePct: prev ? (price / prev - 1) * 100 : 0, at: Date.now(), marketTime: c.marketTime };
}

// Today's session for one symbol: last price, previous close and a 15-minute sparkline.
async function intraday(symbol) {
  const c = await chart(symbol, { range: '1d', interval: '15m' });
  const price = c.price || (c.bars.length ? c.bars[c.bars.length - 1].c : 0);
  const prev = c.prevClose;
  return { symbol, name: c.name, currency: c.currency, price, prev, changePct: prev ? (price / prev - 1) * 100 : null, marketTime: c.marketTime, at: Date.now(), spark: c.bars.map((b) => Math.round(b.c * 10000) / 10000) };
}

// Trading 212 ticker → Yahoo symbol. AAPL_US_EQ → AAPL, VUSAl_EQ → VUSA.L, SAPd_EQ → SAP.DE.
const SUFFIX = { l: '.L', d: '.DE', p: '.PA', a: '.AS', m: '.MI', e: '.MC', s: '.SW' };
function fromT212(ticker) {
  const t = String(ticker || '');
  let m = /^(.+)_US_EQ$/.exec(t);
  if (m) return m[1].replace(/_/g, '-');
  m = /^(.+?)([a-z])_EQ$/.exec(t);
  if (m && SUFFIX[m[2]]) return m[1].replace(/_/g, '-') + SUFFIX[m[2]];
  return null;
}

// Friendly names for common symbols in the watchlist.
const NAMES = { '^FTMC': 'FTSE 250', '^GDAXI': 'DAX', '^N225': 'Nikkei 225', 'BZ=F': 'Brent crude', '^TNX': 'US 10Y yield', 'GC=F': 'Gold', 'SI=F': 'Silver', 'CL=F': 'Crude oil', 'BTC-USD': 'Bitcoin', 'ETH-USD': 'Ethereum', '^GSPC': 'S&P 500', '^FTSE': 'FTSE 100', '^IXIC': 'Nasdaq', '^NDX': 'Nasdaq 100', '^DJI': 'Dow Jones', '^VIX': 'VIX', 'GBPUSD=X': 'GBP/USD', 'GBPEUR=X': 'GBP/EUR' };

// What a security is: type (EQUITY/ETF…), sector and industry, from Yahoo's public search. Used for themes.
async function profile(q, preferSymbol) {
  let lastErr;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=6&newsCount=0&listsCount=0`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (!res.ok) throw new Error(`Yahoo search HTTP ${res.status}`);
      const j = await res.json();
      const list = (j.quotes || []).filter((x) => x.symbol);
      const hit = list.find((x) => preferSymbol && x.symbol === preferSymbol) || list[0];
      if (!hit) return null;
      return { symbol: hit.symbol, name: hit.longname || hit.shortname || '', quoteType: hit.quoteType || '', sector: hit.sectorDisp || hit.sector || '', industry: hit.industryDisp || hit.industry || '' };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Yahoo search unavailable');
}

// ---- Company research (earnings dates, analyst views, valuation). Yahoo's quote endpoints need a session cookie and "crumb",
// fetched the same way a browser does. If Yahoo refuses (it sometimes does outside the US), callers fall back to other sources.
let session = null;
async function crumb(force) {
  if (!force && session && Date.now() - session.at < 6 * 3600e3) return session;
  const r1 = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': UA }, redirect: 'manual' });
  const set = typeof r1.headers.getSetCookie === 'function' ? r1.headers.getSetCookie() : [r1.headers.get('set-cookie')].filter(Boolean);
  const cookie = set.map((c) => String(c).split(';')[0]).filter((c) => /=/.test(c)).join('; ');
  if (!cookie) throw new Error('Yahoo did not start a session (no cookie)');
  let lastErr;
  for (const host of HOSTS) {
    try {
      const r2 = await fetch(`${host}/v1/test/getcrumb`, { headers: { 'User-Agent': UA, Cookie: cookie } });
      const t = (await r2.text()).trim();
      if (r2.ok && t && t.length < 40 && !/[<{\s]/.test(t)) { session = { crumb: t, cookie, at: Date.now() }; return session; }
      lastErr = new Error(`Yahoo crumb HTTP ${r2.status}`);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Yahoo crumb unavailable');
}
async function authedJson(path) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const sess = await crumb(attempt > 0);
    for (const host of HOSTS) {
      try {
        const res = await fetch(`${host}${path}${path.includes('?') ? '&' : '?'}crumb=${encodeURIComponent(sess.crumb)}`, { headers: { 'User-Agent': UA, Accept: 'application/json', Cookie: sess.cookie } });
        if (res.status === 401 || res.status === 403) { lastErr = new Error(`Yahoo HTTP ${res.status}`); break; }   // stale session: refresh once
        if (!res.ok) { lastErr = new Error(`Yahoo HTTP ${res.status}`); continue; }
        return await res.json();
      } catch (e) { lastErr = e; }
    }
  }
  throw lastErr || new Error('Yahoo unavailable');
}
const raw = (v) => (v && typeof v === 'object' && 'raw' in v ? v.raw : v);
const num = (v) => { v = raw(v); return typeof v === 'number' && isFinite(v) ? v : null; };
// Next earnings date (ms) from Yahoo's fields, ignoring dates already past.
function nextEarnings(q, now = Date.now()) {
  const c = [q.earningsTimestampStart, q.earningsTimestamp, q.earningsTimestampEnd].map(num).filter((v) => v && v * 1000 > now - 864e5).map((v) => v * 1000);
  if (!c.length) return null;
  return { at: Math.min(...c), estimated: num(q.earningsTimestampStart) != null && num(q.earningsTimestampEnd) != null && num(q.earningsTimestampStart) !== num(q.earningsTimestampEnd) };
}
// Key facts for many symbols at once (batches of 40).
async function quoteBatch(symbols, now = Date.now()) {
  const out = {};
  const list = Array.from(new Set(symbols.filter(Boolean)));
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    const j = await authedJson(`/v7/finance/quote?symbols=${encodeURIComponent(chunk.join(','))}`);
    for (const q of ((j && j.quoteResponse && j.quoteResponse.result) || [])) {
      const e = nextEarnings(q, now);
      let price = num(q.regularMarketPrice);
      const fix = (v) => (v != null && price ? v * unitFix(v, price) : v);
      out[q.symbol] = {
        name: q.longName || q.shortName || q.symbol, currency: q.currency || '', price, type: q.quoteType || '',
        earnings: e ? e.at : null, earningsEstimated: e ? e.estimated : false,
        pe: num(q.trailingPE), fpe: num(q.forwardPE), mcap: num(q.marketCap), hi52: fix(num(q.fiftyTwoWeekHigh)), lo52: fix(num(q.fiftyTwoWeekLow)),
        divYield: num(q.dividendYield) != null ? num(q.dividendYield) : (num(q.trailingAnnualDividendYield) != null ? num(q.trailingAnnualDividendYield) * 100 : null),
        rating: typeof q.averageAnalystRating === 'string' ? q.averageAnalystRating : null
      };
    }
  }
  return out;
}
// Analyst price targets for one symbol.
async function targets(symbol) {
  const j = await authedJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=financialData`);
  const f = (((j || {}).quoteSummary || {}).result || [])[0];
  const d = (f && f.financialData) || {};
  return { target: num(d.targetMeanPrice), targetHigh: num(d.targetHighPrice), targetLow: num(d.targetLowPrice), analysts: num(d.numberOfAnalystOpinions), recKey: d.recommendationKey || null, price: num(d.currentPrice) };
}

// How a fund or ETF splits across the 11 market sectors (plus how much is in bonds and cash).
async function fundSectors(symbol) {
  const j = await authedJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=topHoldings`);
  const t = ((((j || {}).quoteSummary || {}).result || [])[0] || {}).topHoldings || {};
  const weights = {};
  for (const o of t.sectorWeightings || []) for (const [k, v] of Object.entries(o || {})) { const n = num(v); if (n != null && n > 0) weights[k] = n; }
  return { weights, stock: num(t.stockPosition), bond: num(t.bondPosition), cash: num(t.cashPosition) };
}

// Recent news for a company or a topic (Yahoo's public search; no sign-in needed).
async function news(q, count = 10) {
  let lastErr;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=${count}&listsCount=0`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (!res.ok) throw new Error(`Yahoo news HTTP ${res.status}`);
      const j = await res.json();
      return (j.news || []).filter((n) => n.title).map((n) => ({ title: n.title, source: n.publisher || '', link: /^https:\/\//.test(n.link || '') ? n.link : '', at: (n.providerPublishTime || 0) * 1000, tickers: n.relatedTickers || [] }));
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Yahoo news unavailable');
}

// The figures from a company's financial reports that matter for valuation, quality and growth.
async function fundamentals(symbol) {
  const j = await authedJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=financialData,defaultKeyStatistics,summaryDetail,price,calendarEvents`);
  const r = (((j || {}).quoteSummary || {}).result || [])[0];
  if (!r) throw new Error('No financial data for ' + symbol);
  const f = r.financialData || {}, k = r.defaultKeyStatistics || {}, d = r.summaryDetail || {}, p = r.price || {}, c = r.calendarEvents || {};
  const e = ((c.earnings || {}).earningsDate || []).map(num).filter((v) => v && v * 1000 > Date.now() - 864e5);
  return {
    price: num(p.regularMarketPrice) ?? num(f.currentPrice), currency: p.currency || '', finCurrency: f.financialCurrency || '', mcap: num(p.marketCap) ?? num(d.marketCap),
    pe: num(d.trailingPE), fpe: num(k.forwardPE) ?? num(d.forwardPE), peg: num(k.pegRatio), evEbitda: num(k.enterpriseToEbitda), pb: num(k.priceToBook), ps: num(d.priceToSalesTrailing12Months),
    divYield: num(d.dividendYield) != null ? num(d.dividendYield) * 100 : null, payout: num(d.payoutRatio),
    revGrowth: num(f.revenueGrowth) != null ? num(f.revenueGrowth) * 100 : null, epsGrowth: num(f.earningsGrowth) != null ? num(f.earningsGrowth) * 100 : null,
    grossMargin: num(f.grossMargins) != null ? num(f.grossMargins) * 100 : null, opMargin: num(f.operatingMargins) != null ? num(f.operatingMargins) * 100 : null, netMargin: num(f.profitMargins) != null ? num(f.profitMargins) * 100 : null,
    roe: num(f.returnOnEquity) != null ? num(f.returnOnEquity) * 100 : null, roa: num(f.returnOnAssets) != null ? num(f.returnOnAssets) * 100 : null,
    de: num(f.debtToEquity), currentRatio: num(f.currentRatio), fcf: num(f.freeCashflow), ocf: num(f.operatingCashflow), cash: num(f.totalCash), debt: num(f.totalDebt), revenue: num(f.totalRevenue),
    target: num(f.targetMeanPrice), targetLow: num(f.targetLowPrice), targetHigh: num(f.targetHighPrice), recMean: num(f.recommendationMean), analysts: num(f.numberOfAnalystOpinions),
    beta: num(d.beta) ?? num(k.beta), hi52: num(d.fiftyTwoWeekHigh), lo52: num(d.fiftyTwoWeekLow), earnings: e.length ? Math.min(...e) * 1000 : null
  };
}

// Who owns the company and what the analysts expect, from Yahoo's public filings summary:
// big holders (institutions = banks, hedge funds, asset managers; from quarterly 13F / regulatory filings, so up to ~3 months old),
// insider buying and selling (company directors, last 6 months), the analysts' rating spread, EPS and revenue forecasts, and recent rating changes.
function parseStreet(r, now = Date.now()) {
  r = r || {};
  const mh = r.majorHoldersBreakdown || {};
  const holders = (list, kind) => ((list || {}).ownershipList || []).map((o) => ({
    name: o.organization || '', kind, pct: num(o.pctHeld) != null ? num(o.pctHeld) * 100 : null, shares: num(o.position), value: num(o.value),
    change: num(o.pctChange) != null ? num(o.pctChange) * 100 : null, asOf: num(o.reportDate) ? num(o.reportDate) * 1000 : null
  })).filter((h) => h.name);
  const inst = holders(r.institutionOwnership, 'Institution'), funds = holders(r.fundOwnership, 'Fund');
  const np = r.netSharePurchaseActivity || {};
  const trades = ((r.insiderTransactions || {}).transactions || []).map((t) => {
    const text = String(t.transactionText || ''), at = num(t.startDate) ? num(t.startDate) * 1000 : null;
    const kind = /\b(purchase|buy|bought)\b/i.test(text) ? 'Buy' : /\b(sale|sell|sold)\b/i.test(text) ? 'Sell' : /award|grant|option|gift|conversion/i.test(text) ? 'Award' : 'Other';
    return { who: t.filerName || '', role: t.filerRelation || '', kind, shares: num(t.shares), value: num(t.value), at, text };
  }).filter((t) => t.who && t.at && now - t.at < 190 * 864e5).slice(0, 12);
  const rt = (((r.recommendationTrend || {}).trend) || []).find((t) => t.period === '0m') || null;
  const ratings = rt ? { strongBuy: num(rt.strongBuy) || 0, buy: num(rt.buy) || 0, hold: num(rt.hold) || 0, sell: num(rt.sell) || 0, strongSell: num(rt.strongSell) || 0 } : null;
  if (ratings) ratings.total = ratings.strongBuy + ratings.buy + ratings.hold + ratings.sell + ratings.strongSell;
  const est = (((r.earningsTrend || {}).trend) || []).filter((t) => ['0q', '+1q', '0y', '+1y'].includes(t.period)).map((t) => {
    const e = t.earningsEstimate || {}, v = t.revenueEstimate || {}, rv = t.epsRevisions || {};
    return { period: t.period, end: t.endDate || '', eps: num(e.avg), epsLow: num(e.low), epsHigh: num(e.high), epsAnalysts: num(e.numberOfAnalysts), epsYearAgo: num(e.yearAgoEps),
      epsGrowth: num(e.growth) != null ? num(e.growth) * 100 : (num(t.growth) != null ? num(t.growth) * 100 : null),
      rev: num(v.avg), revGrowth: num(v.growth) != null ? num(v.growth) * 100 : null, up30: num(rv.upLast30days), down30: num(rv.downLast30days) };
  });
  const changes = (((r.upgradeDowngradeHistory || {}).history) || []).map((h) => ({ firm: h.firm || '', from: h.fromGrade || '', to: h.toGrade || '', action: h.action || '', at: num(h.epochGradeDate) ? num(h.epochGradeDate) * 1000 : null }))
    .filter((h) => h.firm && h.at && now - h.at < 120 * 864e5).sort((a, b) => b.at - a.at).slice(0, 8);
  const past = (((r.earningsHistory || {}).history) || []).map((h) => ({ actual: num(h.epsActual), est: num(h.epsEstimate), surprise: num(h.surprisePercent) != null ? num(h.surprisePercent) * 100 : null, at: num(h.quarter) ? num(h.quarter) * 1000 : null })).filter((h) => h.actual != null && h.est != null);
  const top = inst.concat(funds);
  const instChange = top.filter((h) => h.change != null);
  return {
    instPct: num(mh.institutionsPercentHeld) != null ? num(mh.institutionsPercentHeld) * 100 : null, insiderPct: num(mh.insidersPercentHeld) != null ? num(mh.insidersPercentHeld) * 100 : null,
    instCount: num(mh.institutionsCount), institutions: inst.slice(0, 10), funds: funds.slice(0, 8),
    holdersAdding: instChange.filter((h) => h.change > 0.5).length, holdersCutting: instChange.filter((h) => h.change < -0.5).length,
    insiderNet: { period: np.period || '6m', buyShares: num(np.buyInfoShares), buys: num(np.buyInfoCount), sellShares: num(np.sellInfoShares), sells: num(np.sellInfoCount), net: num(np.netInfoShares), netPct: num(np.netPercentInsiderShares) != null ? num(np.netPercentInsiderShares) * 100 : null },
    insiderTrades: trades, ratings, estimates: est, changes, beats: past.length ? { beat: past.filter((h) => h.actual > h.est).length, of: past.length, avgSurprise: past.reduce((a, h) => a + (h.surprise || 0), 0) / past.length } : null,
    at: now
  };
}
async function street(symbol) {
  const mods = 'majorHoldersBreakdown,institutionOwnership,fundOwnership,insiderTransactions,netSharePurchaseActivity,recommendationTrend,earningsTrend,upgradeDowngradeHistory,earningsHistory';
  const j = await authedJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${mods}`);
  const r = (((j || {}).quoteSummary || {}).result || [])[0];
  if (!r) throw new Error('No ownership or analyst data for ' + symbol);
  return parseStreet(r);
}

module.exports = { street, parseStreet, intraday, unitFix, chart, quote, profile, fromT212, NAMES, quoteBatch, targets, nextEarnings, crumb, fundSectors, news, fundamentals };
