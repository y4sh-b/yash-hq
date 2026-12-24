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
  const sig = crypto.createHmac('sha256', cfg.consumerKey).update(canon({ content, path, query })).digest('base64');
  const res = await fetch(`${API}${path}?${query}`, { method, headers: { Signature: sig, 'Content-Type': 'application/json', Accept: 'application/json' }, body: content ? JSON.stringify(content) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`SnapTrade: ${j.detail || j.message || 'HTTP ' + res.status}`);
  return j;
}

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
  const ex = sec.exchange || {};
  if (/^(NYSE|NASDAQ|ARCA|BATS|AMEX|XNYS|XNAS|ARCX|NYSEARCA)$/i.test(String(ex.code || ex.mic_code || '')) && /^[A-Z]+\.[A-Z]$/.test(raw)) return raw.replace('.', '-');
  if (/\./.test(raw)) return raw.replace(/\.LN$/, '.L');
  const suffix = ex.suffix || ({ LSE: '.L', XLON: '.L', AQXE: '.L', XETR: '.DE', XPAR: '.PA', XAMS: '.AS', TSX: '.TO' })[String(ex.code || ex.mic_code || '').toUpperCase()] || '';
  return raw + suffix;
}

async function positions(cfg, acctId, crypto) {
  const j = await call(cfg, 'GET', `/accounts/${acctId}/positions`);
  const list = Array.isArray(j) ? j : (j.results || j.positions || []);
  return list.map((p) => {
    const sec = security(p);
    const units = Number(p.units != null ? p.units : p.fractional_units || 0);
    if (!sec || !units) return null;
    const ccy = ccyOf(p.currency) || ccyOf(sec.currency) || 'USD';
    return {
      ticker: String(sec.symbol || sec.raw_symbol || '').toUpperCase(), name: sec.description || sec.symbol || '', isin: '', figi: sec.figi_code || '',
      ysym: yahooSymbol(sec, crypto), qty: units, price: Number(p.price || 0), avg: Number(p.average_purchase_price || 0), ccy,
      kind: crypto ? 'crypto' : String((sec.type && sec.type.code) || '').toLowerCase()
    };
  }).filter(Boolean);
}

// Full transaction history, newest first, paged 1000 at a time.
async function activities(cfg, acctId, startDate) {
  const out = []; let offset = 0;
  for (let page = 0; page < 30; page++) {
    const j = await call(cfg, 'GET', `/accounts/${acctId}/activities`, null, { startDate: startDate || '', limit: '1000', offset: String(offset) });
    const data = Array.isArray(j) ? j : (j.data || []);
    out.push(...data);
    const pg = j.pagination;
    if (Array.isArray(j) || !pg || data.length === 0 || offset + data.length >= Number(pg.total || 0)) break;
    offset += data.length;
  }
  return out.map((a) => {
    const sec = security(a);
    return {
      id: String(a.external_reference_id || a.id || `${a.type}|${a.trade_date}|${a.amount}|${a.units}`), type: String(a.type || '').toUpperCase(),
      amount: a.amount == null ? null : Number(a.amount), units: Number(a.units || 0), price: Number(a.price || 0), fee: Number(a.fee || 0),
      ccy: ccyOf(a.currency), at: new Date(a.trade_date || a.settlement_date).getTime(), ticker: sec ? String(sec.symbol || sec.raw_symbol || '').toUpperCase() : '',
      name: sec ? sec.description || '' : '', ysymHint: sec ? yahooSymbol(sec) : null, coinDenominated: !a.currency && !!a.currency_universal_symbol
    };
  }).filter((a) => isFinite(a.at));
}

async function accounts(cfg) {
  const [list, auths] = await Promise.all([call(cfg, 'GET', '/accounts/all'), call(cfg, 'GET', '/authorizations').catch(() => [])]);
  const brokerOf = {};
  for (const a of Array.isArray(auths) ? auths : (auths.results || [])) brokerOf[a.id] = (a.brokerage && (a.brokerage.display_name || a.brokerage.name)) || a.name || '';
  return (list.results || list || []).filter((a) => a && a.id && !a.is_paper).map((a) => ({
    id: 'snap:' + a.id, snapId: a.id, broker: brokerOf[a.connection_id] || a.institution_name || '', name: a.display_name || a.name || 'Account', crypto: CRYPTO_BROKERS.test(brokerOf[a.connection_id] || a.institution_name || ''),
    bal: num(a.net_value), currency: (a.net_value && a.net_value.currency) || 'GBP', kind: a.kind || 'investment', status: a.sync_status || ''
  }));
}

async function connectUrl(cfg) {
  const j = await call(cfg, 'POST', '/snapTrade/login', {});
  return j.redirectURI || j.redirect_uri || j.loginRedirectURI;
}

module.exports = { accounts, positions, activities, connectUrl, canon, yahooSymbol, security };
