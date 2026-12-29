// Brokerage accounts through SnapTrade Personal (free for your own accounts, up to 20 connections):
// Hargreaves Lansdown, Robinhood, Vanguard UK, AJ Bell and more. Read-only use.
const crypto = require('crypto');

const API = 'https://api.snaptrade.com';

// Canonical JSON with keys sorted at every level (SnapTrade request signatures).
function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}

async function call(cfg, method, path, body, extra = {}) {
  if (!cfg.clientId || !cfg.consumerKey) throw new Error('Add your SnapTrade client ID and consumer key');
  const params = { clientId: cfg.clientId, timestamp: String(Math.floor(Date.now() / 1000)), ...extra };
  const query = Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const content = body && Object.keys(body).length ? body : null;
  const sig = crypto.createHmac('sha256', encodeURI(cfg.consumerKey)).update(canon({ content, path, query })).digest('base64');
  const res = await fetch(`${API}${path}?${query}`, { method, headers: { Signature: sig, 'Content-Type': 'application/json', Accept: 'application/json' }, body: content ? JSON.stringify(content) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(`SnapTrade: ${j.detail || j.message || 'HTTP ' + res.status}`); e.status = res.status; throw e; }
  return j;
}
const str = (v) => (v == null ? '' : String(v));
const n = (v) => { const x = Number(v); return isFinite(x) ? x : 0; };

const num = (v) => (v && typeof v === 'object' ? Number(v.amount) : Number(v));
const CRYPTO_BROKERS = /coinbase|kraken|binance|crypto\.com|gemini|bitstamp/i;

// The security object is sometimes nested twice ({ symbol: { symbol: {...} } }).
function security(x) {
  let s = x && x.symbol;
  if (s && typeof s === 'object' && s.symbol && typeof s.symbol === 'object') s = s.symbol;
  return s && typeof s === 'object' ? s : null;
}
const ccyOf = (c) => String((c && (c.code || c)) || '').toUpperCase();
// A Yahoo Finance symbol for the security, so we can price its history.
function yahooSymbol(sec, crypto) {
  if (!sec) return null;
  const raw = String(sec.symbol || sec.raw_symbol || '').trim().toUpperCase();
  if (!raw) return null;
  const type = String((sec.type && (sec.type.code || sec.type)) || '').toLowerCase();
  if (crypto || type === 'crypto' || type === 'cryptocurrency') return /-/.test(raw) ? raw : `${raw.replace(/USDT?$|USD$/, '') || raw}-USD`;
  const ex = typeof sec.exchange === 'string' ? { code: sec.exchange } : (sec.exchange || {});
  if (/^(NYSE|NASDAQ|ARCA|BATS|AMEX|XNYS|XNAS|ARCX|NYSEARCA|XASE|BATS)$/i.test(String(ex.code || ex.mic_code || '')) && /^[A-Z]+\.[A-Z]$/.test(raw)) return raw.replace('.', '-');
  if (/\./.test(raw)) return raw.replace(/\.LN$/, '.L');
  const suffix = ex.suffix || ({ LSE: '.L', XLON: '.L', AQXE: '.L', XETR: '.DE', XPAR: '.PA', XAMS: '.AS', TSX: '.TO' })[String(ex.code || ex.mic_code || '').toUpperCase()] || '';
  return raw + suffix;
}

const HOLDABLE = /^(stock|etf|adr|cef|mutualfund|preferred_stock|crypto|other|bond|tokenized_asset)$/;
// Current endpoint: /accounts/{id}/positions/all → { results: [{ instrument: {kind, symbol, raw_symbol, description, currency, exchange}, units, price, cost_basis, currency }] }
function fromPositionAll(p, crypto) {
  const ins = p.instrument || {};
  const kind = str(ins.kind).toLowerCase();
  if (p.cash_equivalent || kind === 'cash' || (kind && !HOLDABLE.test(kind))) return null;
  const qty = n(p.units);
  if (!qty) return null;
  const isCrypto = crypto || kind === 'crypto';
  const sym = str(ins.symbol || ins.raw_symbol).toUpperCase();
  return { ticker: sym, name: ins.description || sym, isin: '', ysym: yahooSymbol({ symbol: sym, raw_symbol: ins.raw_symbol, exchange: ins.exchange, type: { code: kind } }, isCrypto), qty, price: n(p.price), avg: n(p.cost_basis), ccy: str(p.currency || ins.currency || 'USD').toUpperCase(), kind: isCrypto ? 'crypto' : kind };
}
// Older endpoint: /accounts/{id}/positions → [{ symbol: { symbol: {...} }, units, price, average_purchase_price, currency }]
function fromLegacyPosition(p, crypto) {
  const sec = security(p);
  const units = Number(p.units != null ? p.units : p.fractional_units || 0);
  if (!sec || !units) return null;
  const ccy = ccyOf(p.currency) || ccyOf(sec.currency) || 'USD';
  return { ticker: String(sec.symbol || sec.raw_symbol || '').toUpperCase(), name: sec.description || sec.symbol || '', isin: '', ysym: yahooSymbol(sec, crypto), qty: units, price: Number(p.price || 0), avg: Number(p.average_purchase_price || 0), ccy, kind: crypto ? 'crypto' : String((sec.type && sec.type.code) || '').toLowerCase() };
}
async function positions(cfg, acctId, crypto) {
  try {
    const j = await call(cfg, 'GET', `/accounts/${acctId}/positions/all`);
    const list = Array.isArray(j) ? j : (j.results || j.positions || []);
    return list.map((p) => (p && p.instrument ? fromPositionAll(p, crypto) : fromLegacyPosition(p, crypto))).filter(Boolean);
  } catch (e) {
    if (e.status !== 404) throw e;
    const j = await call(cfg, 'GET', `/accounts/${acctId}/positions`);
    const list = Array.isArray(j) ? j : (j.results || j.positions || []);
    return list.map((p) => fromLegacyPosition(p, crypto)).filter(Boolean);
  }
}

// Full transaction history, newest first, 1000 per page.
// Current endpoint: /accounts/{id}/transactions → { data: [{ transaction_id, type, date, description, instrument, priced_in: {code}, amount, price, units, fee }], pagination }
function fromTransaction(a) {
  const ins = a.instrument || null;
  const sym = ins ? str(ins.symbol || ins.raw_symbol).toUpperCase() : '';
  const at = new Date(a.date).getTime();
  const pin = a.priced_in || {};
  return {
    id: str(a.transaction_id || `${a.type}|${a.date}|${a.amount}|${a.units}|${sym}`), type: str(a.type).toUpperCase(),
    amount: a.amount == null || a.amount === '' ? null : n(a.amount), units: n(a.units), price: n(a.price), fee: n(a.fee),
    ccy: pin.kind === 'crypto' ? '' : str(pin.code || (ins && ins.currency) || '').toUpperCase(), at, ticker: sym, name: ins ? ins.description || sym : (a.description || ''),
    ysymHint: ins ? yahooSymbol({ symbol: sym, raw_symbol: ins.raw_symbol, exchange: ins.exchange, type: { code: str(ins.kind) } }, str(ins.kind) === 'crypto') : null,
    coinDenominated: pin.kind === 'crypto'
  };
}
function fromLegacyActivity(a) {
  const sec = security(a);
  return {
    id: String(a.external_reference_id || a.id || `${a.type}|${a.trade_date}|${a.amount}|${a.units}`), type: String(a.type || '').toUpperCase(),
    amount: a.amount == null ? null : Number(a.amount), units: Number(a.units || 0), price: Number(a.price || 0), fee: Number(a.fee || 0),
    ccy: ccyOf(a.currency), at: new Date(a.trade_date || a.settlement_date).getTime(), ticker: sec ? String(sec.symbol || sec.raw_symbol || '').toUpperCase() : '',
    name: sec ? sec.description || '' : '', ysymHint: sec ? yahooSymbol(sec) : null, coinDenominated: !a.currency && !!a.currency_universal_symbol
  };
}
async function pages(cfg, path, startDate, parse) {
  const out = []; let offset = 0;
  for (let page = 0; page < 30; page++) {
    const j = await call(cfg, 'GET', path, null, { startDate: startDate || '', offset: String(offset), limit: '1000' });
    const data = Array.isArray(j) ? j : (j.data || []);
    out.push(...data.map(parse));
    const pg = j.pagination;
    if (Array.isArray(j) || !pg || data.length === 0 || offset + data.length >= Number(pg.total || 0)) break;
    offset += data.length;
  }
  return out.filter((a) => isFinite(a.at));
}
async function activities(cfg, acctId, startDate) {
  try { return await pages(cfg, `/accounts/${acctId}/transactions`, startDate, fromTransaction); } catch (e) {
    if (e.status !== 404) throw e;
    return pages(cfg, `/accounts/${acctId}/activities`, startDate, fromLegacyActivity);
  }
}

async function accounts(cfg) {
  const [list, auths] = await Promise.all([call(cfg, 'GET', '/accounts/all'), call(cfg, 'GET', '/authorizations').catch(() => [])]);
  const brokerOf = {};
  const disabled = {};
  for (const a of Array.isArray(auths) ? auths : (auths.results || [])) { brokerOf[a.id] = (a.brokerage && (a.brokerage.display_name || a.brokerage.name)) || a.name || ''; disabled[a.id] = !!a.disabled; }
  return (list.results || (Array.isArray(list) ? list : [])).filter((a) => a && a.id && !a.is_paper && (!a.kind || a.kind === 'investment')).map((a) => ({
    id: 'snap:' + a.id, snapId: a.id, broker: brokerOf[a.connection_id] || a.institution_name || a.institution || '', name: a.display_name || a.name || 'Account', disabled: !!disabled[a.connection_id], syncStatus: a.sync_status || null, crypto: CRYPTO_BROKERS.test(brokerOf[a.connection_id] || a.institution_name || '') || /crypto/i.test(`${a.display_name || ''} ${a.name || ''}`),
    bal: num(a.net_value), currency: (a.net_value && a.net_value.currency) || 'GBP', kind: a.kind || 'investment', status: a.sync_status || ''
  }));
}

async function connectUrl(cfg) {
  const j = await call(cfg, 'POST', '/snapTrade/login', {});
  return j.redirectURI || j.redirect_uri || j.loginRedirectURI;
}

// Ask SnapTrade to fetch fresh data from each broker now (otherwise it refreshes once a day).
async function refresh(cfg) {
  const auths = await call(cfg, 'GET', '/authorizations');
  const list = Array.isArray(auths) ? auths : (auths.results || []);
  let ok = 0; const errs = [];
  for (const a of list) { try { await call(cfg, 'POST', `/authorizations/${a.id}/refresh`); ok++; } catch (e) { errs.push(e.message); } }
  return { ok, total: list.length, errs };
}

module.exports = { accounts, positions, activities, refresh, connectUrl, canon, yahooSymbol, security, fromPositionAll, fromTransaction };
