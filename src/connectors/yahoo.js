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

module.exports = { intraday, unitFix, chart, quote, profile, fromT212, NAMES };
