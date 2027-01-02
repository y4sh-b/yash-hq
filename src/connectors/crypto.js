'use strict';
// Crypto market data from CoinGecko's public API (no key) and the Crypto Fear & Greed index (alternative.me).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) YASH-HQ';
async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const COINS = { bitcoin: 'BTC-USD', ethereum: 'ETH-USD', solana: 'SOL-USD', ripple: 'XRP-USD', binancecoin: 'BNB-USD', cardano: 'ADA-USD', dogecoin: 'DOGE-USD', chainlink: 'LINK-USD' };
const SYM_TO_ID = Object.fromEntries(Object.entries(COINS).map(([id, s]) => [s.replace('-USD', ''), id]));

function parseMarkets(list) {
  return (list || []).map((c) => ({
    id: c.id, symbol: String(c.symbol || '').toUpperCase(), name: c.name, price: c.current_price, mcap: c.market_cap, rank: c.market_cap_rank, vol24: c.total_volume,
    high24: c.high_24h, low24: c.low_24h, d1: c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h, w1: c.price_change_percentage_7d_in_currency, m1: c.price_change_percentage_30d_in_currency,
    y1: c.price_change_percentage_1y_in_currency, ath: c.ath, athPct: c.ath_change_percentage, athDate: c.ath_date ? Date.parse(c.ath_date) : null, supply: c.circulating_supply, maxSupply: c.max_supply, spark: ((c.sparkline_in_7d || {}).price || []).filter((v, i, a) => i % 6 === 0 || i === a.length - 1)
  })).filter((c) => c.price > 0);
}
async function markets(ids) {
  const j = await getJson(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids.join(','))}&sparkline=true&price_change_percentage=24h,7d,30d,1y`);
  return parseMarkets(j);
}
async function global() {
  const j = await getJson('https://api.coingecko.com/api/v3/global'); const d = j.data || {};
  return { mcap: (d.total_market_cap || {}).usd, vol24: (d.total_volume || {}).usd, mcapChange24: d.market_cap_change_percentage_24h_usd, btcDom: (d.market_cap_percentage || {}).btc, ethDom: (d.market_cap_percentage || {}).eth, coins: d.active_cryptocurrencies };
}
async function fearGreed() {
  const j = await getJson('https://api.alternative.me/fng/?limit=8');
  const v = (j.data || []).map((x) => ({ value: +x.value, label: x.value_classification, at: +x.timestamp * 1000 }));
  return v.length ? { now: v[0], weekAgo: v[7] || v[v.length - 1] } : null;
}
module.exports = { COINS, SYM_TO_ID, markets, global, fearGreed, parseMarkets };
