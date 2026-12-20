// Live prices from Twelve Data (free key: about 8 credits a minute, 800 a day; each symbol costs 1 credit).
const BASE = 'https://api.twelvedata.com';

async function quotes({ key, symbols }) {
  if (!key) throw new Error('Add a Twelve Data API key');
  const list = symbols.slice(0, 8);
  const res = await fetch(`${BASE}/quote?symbol=${encodeURIComponent(list.join(','))}&apikey=${encodeURIComponent(key)}`);
  const j = await res.json();
  if (j.status === 'error') throw new Error('Twelve Data: ' + (j.message || 'error'));
  const map = list.length === 1 ? { [list[0]]: j } : j;
  const out = {};
  for (const s of list) {
    const q = map[s];
    if (!q || q.status === 'error' || q.close === undefined) continue;
    out[s] = { symbol: s, name: q.name || s, price: Number(q.close), changePct: Number(q.percent_change || 0), open: !!q.is_market_open, at: Date.now() };
  }
  return out;
}

async function series({ key, symbol, outputsize = 90 }) {
  if (!key) throw new Error('Add a Twelve Data API key');
  const res = await fetch(`${BASE}/time_series?symbol=${encodeURIComponent(symbol)}&interval=1day&outputsize=${outputsize}&apikey=${encodeURIComponent(key)}`);
  const j = await res.json();
  if (j.status === 'error') throw new Error('Twelve Data: ' + (j.message || 'error'));
  return (j.values || []).map((v) => ({ t: v.datetime, o: +v.open, h: +v.high, l: +v.low, c: +v.close, v: +(v.volume || 0) })).reverse();
}

module.exports = { quotes, series };
