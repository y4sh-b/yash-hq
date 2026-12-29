// Trading 212 (Invest / Stocks ISA), Starling and Crypto.com Exchange — all read-only.
const crypto = require('crypto');

async function json(res, name) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? ' — check the key and its permissions' : res.status === 429 ? ' — rate limited, will retry' : '';
    throw new Error(`${name} HTTP ${res.status}${hint}`);
  }
  return body;
}

// ---------- Trading 212 ----------
// Docs: docs.trading212.com — HTTP Basic auth with API key:secret. Invest and Stocks ISA only.
async function trading212({ key, secret, acctId = 'isa', label = 'Stocks & Shares ISA' }) {
  if (!key || !secret) throw new Error('Add your Trading 212 API key and secret');
  const auth = 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64');
  const base = 'https://live.trading212.com/api/v0';
  // Trading 212 limits each account (e.g. summary: 1 call per 5 s) — wait and retry once if we hit it.
  const get = async (path) => {
    let res = await fetch(base + path, { headers: { Authorization: auth } });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 6000)); res = await fetch(base + path, { headers: { Authorization: auth } }); }
    return json(res, 'Trading 212');
  };
  const summary = await get('/equity/account/summary');
  await new Promise((r) => setTimeout(r, 1200));
  const positions = await get('/equity/positions');
  let dividends12m = 0;
  try {
    await new Promise((r) => setTimeout(r, 1200));
    const dv = await get('/equity/history/dividends?limit=50');
    const yearAgo = Date.now() - 365 * 86400000;
    for (const d of dv.items || []) if (new Date(d.paidOn).getTime() > yearAgo) dividends12m += Number(d.amount || 0);
  } catch (e) { /* dividends are optional */ }
  const inv = summary.investments || {};
  const id = 't212:' + acctId;
  return {
    account: {
      id, name: 'Trading 212', type: label, cat: 'Investments', live: true, logo: 'trading212.com', t212: acctId,
      bal: Number(summary.totalValue || 0), currency: summary.currency || 'GBP',
      pl: Number(inv.unrealizedProfitLoss || 0), realized: Number(inv.realizedProfitLoss || 0), cost: Number(inv.totalCost || 0), totalValue: Number(summary.totalValue || 0),
      invested: Number(inv.currentValue || 0), cash: Number((summary.cash && summary.cash.availableToTrade) || 0) + Number((summary.cash && summary.cash.inPies) || 0) + Number((summary.cash && summary.cash.reservedForOrders) || 0),
      accountNo: summary.id || null
    },
    positions: (Array.isArray(positions) ? positions : []).map((p) => {
      const w = p.walletImpact || {};
      return {
        acct: id, acctLabel: label,
        ticker: (p.instrument && p.instrument.ticker) || '', name: (p.instrument && p.instrument.name) || '', isin: (p.instrument && p.instrument.isin) || '',
        qty: Number(p.quantity || 0), price: Number(p.currentPrice || 0), avg: Number(p.averagePricePaid || 0),
        value: Number(w.currentValue || 0), pl: Number(w.unrealizedProfitLoss || 0), cost: Number(w.totalCost || 0),
        ccy: (p.instrument && p.instrument.currency) || ''
      };
    }).sort((a, b) => b.value - a.value),
    dividends12m
  };
}

// Trade, dividend and deposit history for one Trading 212 account, fetched incrementally.
// `known` is what we fetched before; we page back (newest first) until we reach it, or the cutoff date.
async function trading212History({ key, secret, known = {}, sinceDays = 400, onProgress }) {
  const auth = 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64');
  const host = 'https://live.trading212.com';
  const pause = () => new Promise((r) => setTimeout(r, 3200)); // stays under 20 requests a minute
  const get = async (path) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(host + path, { headers: { Authorization: auth } });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 15000)); continue; }
      return json(res, 'Trading 212');
    }
    throw new Error('Trading 212 kept rate-limiting the history download — it will continue next sync');
  };
  const cutoff = Date.now() - sinceDays * 86400000;
  async function pageAll(first, parse, stop) {
    const out = []; let path = first; let pages = 0;
    while (path && pages < 400) {
      const j = await get(path); pages++;
      const items = (j.items || []).map(parse).filter(Boolean);
      out.push(...items);
      if (onProgress) onProgress(pages);
      if (items.some(stop)) break;
      path = j.nextPagePath ? (j.nextPagePath.startsWith('/api/') ? j.nextPagePath : '/api/v0' + (j.nextPagePath.startsWith('/') ? '' : '/') + j.nextPagePath) : null;
      if (path) await pause();
    }
    return out;
  }
  // v2 adds fill kinds (splits, share transfers) and interest; older caches are fetched again once.
  if (known.v !== 3) known = {}; // v3 adds realised profit per sale (for the tax view)
  const knownFill = new Set((known.fills || []).map((f) => f.id));
  const fills = await pageAll('/api/v0/equity/history/orders?limit=50', (it) => {
    const o = it.order || {}; const f = it.fill || {}; const w = f.walletImpact || {};
    const rawQty = Number(f.quantity || o.filledQuantity || 0);
    const qty = Math.abs(rawQty);
    if (!f.id || !qty) return null;
    const ins = o.instrument || {};
    return { id: f.id, ticker: o.ticker || ins.ticker || '', isin: ins.isin || '', name: ins.name || '', ccy: ins.currency || o.currency || '', side: o.side === 'SELL' || rawQty < 0 ? 'SELL' : 'BUY', qty, price: Number(f.price || 0), net: Math.abs(Number(w.netValue || 0)), kind: String(f.type || 'TRADE').toUpperCase(), realised: w.realisedProfitLoss != null ? Number(w.realisedProfitLoss) : null, at: new Date(f.filledAt || o.createdAt).getTime() };
  }, (f) => knownFill.has(f.id) || f.at < cutoff);
  await pause();
  const knownDiv = new Set((known.dividends || []).map((d) => d.ref));
  const dividends = await pageAll('/api/v0/equity/history/dividends?limit=50', (d) => ({ ref: d.reference || `${d.ticker}|${d.paidOn}`, ticker: d.ticker, amount: Number(d.amount || 0), at: new Date(d.paidOn).getTime() }), (d) => knownDiv.has(d.ref) || d.at < cutoff);
  await pause();
  const knownTx = new Set([...(known.deposits || []), ...(known.interest || [])].map((d) => d.ref));
  const txs = await pageAll('/api/v0/equity/history/transactions?limit=50', (t) => {
    const type = String(t.type || ''); const amt = Number(t.amount || 0);
    if (/INTEREST/.test(type)) return { ref: t.reference || `${type}|${t.dateTime}|${amt}`, type: 'INTEREST', amt, at: new Date(t.dateTime).getTime() };
    if (!/DEPOSIT|WITHDRAW|TRANSFER/.test(type)) return null;
    const signed = type === 'WITHDRAW' ? -Math.abs(amt) : type === 'DEPOSIT' ? Math.abs(amt) : amt;
    return { ref: t.reference || `${type}|${t.dateTime}|${amt}`, type, amt: signed, at: new Date(t.dateTime).getTime() };
  }, (d) => knownTx.has(d.ref)); // deposits: all of them, for the all-time figure
  const merge = (oldList, newList, k) => { const m = new Map(); for (const x of oldList || []) m.set(x[k], x); for (const x of newList) m.set(x[k], x); return [...m.values()].sort((a, b) => a.at - b.at); };
  const allTx = merge(known.deposits, txs.filter((x) => x.type !== 'INTEREST'), 'ref');
  const interest = merge(known.interest, txs.filter((x) => x.type === 'INTEREST'), 'ref');
  return {
    v: 3,
    fills: merge(known.fills, fills, 'id').filter((f) => f.at >= cutoff - 30 * 86400000),
    dividends: merge(known.dividends, dividends, 'ref').filter((d) => d.at >= cutoff - 30 * 86400000),
    interest: interest.filter((d) => d.at >= cutoff - 30 * 86400000),
    deposits: allTx,
    at: Date.now()
  };
}

// ---------- Starling ----------
// Personal access token from developer.starlingbank.com with account:read and balance:read.
async function starling({ token }) {
  if (!token) throw new Error('Add your Starling personal access token');
  const h = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const accs = await json(await fetch('https://api.starlingbank.com/api/v2/accounts', { headers: h }), 'Starling');
  const out = [];
  for (const a of accs.accounts || []) {
    const b = await json(await fetch(`https://api.starlingbank.com/api/v2/accounts/${a.accountUid}/balance`, { headers: h }), 'Starling');
    const eff = b.effectiveBalance || b.clearedBalance || { minorUnits: 0 };
    out.push({
      id: 'starling:' + a.accountUid, name: 'Starling', logo: 'starlingbank.com', type: a.name || (a.accountType === 'PRIMARY' ? 'Current account' : a.accountType),
      cat: 'Cash', live: true, tint: '#9B85FF', bal: (eff.minorUnits || 0) / 100, currency: eff.currency || a.currency || 'GBP'
    });
  }
  return out;
}

// ---------- Crypto.com Exchange ----------
// Exchange API key (read-only). Balances held only in the Crypto.com App are not reachable by API.
function cdcSign(method, id, apiKey, params, nonce, secret) {
  const paramStr = Object.keys(params).sort().map((k) => {
    const v = params[k];
    if (v === null || v === undefined) return k + 'null';
    if (Array.isArray(v)) return k + v.join('');
    return k + String(v);
  }).join('');
  return crypto.createHmac('sha256', secret).update(method + id + apiKey + paramStr + nonce).digest('hex');
}

async function cryptocom({ key, secret, usdToGbp }) {
  if (!key || !secret) throw new Error('Add your Crypto.com Exchange API key and secret');
  const method = 'private/user-balance';
  const nonce = Date.now();
  const id = nonce;
  const params = {};
  const body = { id, method, api_key: key, params, nonce, sig: cdcSign(method, id, key, params, nonce, secret) };
  const res = await fetch(`https://api.crypto.com/exchange/v1/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await json(res, 'Crypto.com');
  if (j.code && j.code !== 0) throw new Error(`Crypto.com error ${j.code}${j.message ? ': ' + j.message : ''}`);
  const d = ((j.result && j.result.data) || [])[0] || {};
  let usd = Number(d.total_cash_balance || d.total_margin_balance || 0);
  if (!usd && Array.isArray(d.position_balances)) usd = d.position_balances.reduce((s, p) => s + Number(p.market_value || 0), 0);
  const rate = usdToGbp || 0.75;
  return {
    id: 'cdc', name: 'Crypto.com', type: 'Exchange wallet', logo: 'crypto.com', cat: 'Crypto', live: true, tint: '#6FA6EE',
    bal: usd * rate, currency: 'GBP', note: usdToGbp ? '' : 'USD→GBP at an estimated rate until market data is connected',
    holdings: (d.position_balances || []).filter((p) => Number(p.market_value) > 1).map((p) => ({ name: p.instrument_name, qty: Number(p.quantity), gbp: Number(p.market_value) * rate }))
  };
}

module.exports = { trading212, trading212History, starling, cryptocom, cdcSign };
