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

async function call(cfg, method, path, body) {
  if (!cfg.clientId || !cfg.consumerKey) throw new Error('Add your SnapTrade client ID and consumer key');
  const query = `clientId=${encodeURIComponent(cfg.clientId)}&timestamp=${Math.floor(Date.now() / 1000)}`;
  const content = body && Object.keys(body).length ? body : null;
  const sig = crypto.createHmac('sha256', cfg.consumerKey).update(canon({ content, path, query })).digest('base64');
  const res = await fetch(`${API}${path}?${query}`, { method, headers: { Signature: sig, 'Content-Type': 'application/json', Accept: 'application/json' }, body: content ? JSON.stringify(content) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`SnapTrade: ${j.detail || j.message || 'HTTP ' + res.status}`);
  return j;
}

const num = (v) => (v && typeof v === 'object' ? Number(v.amount) : Number(v));

async function accounts(cfg) {
  const [list, auths] = await Promise.all([call(cfg, 'GET', '/accounts/all'), call(cfg, 'GET', '/authorizations').catch(() => [])]);
  const brokerOf = {};
  for (const a of Array.isArray(auths) ? auths : (auths.results || [])) brokerOf[a.id] = (a.brokerage && (a.brokerage.display_name || a.brokerage.name)) || a.name || '';
  return (list.results || list || []).filter((a) => a && a.id && !a.is_paper).map((a) => ({
    id: 'snap:' + a.id, snapId: a.id, broker: brokerOf[a.connection_id] || '', name: a.display_name || 'Account',
    bal: num(a.net_value), currency: (a.net_value && a.net_value.currency) || 'GBP', kind: a.kind || 'investment', status: a.sync_status || ''
  }));
}

async function connectUrl(cfg) {
  const j = await call(cfg, 'POST', '/snapTrade/login', {});
  return j.redirectURI || j.redirect_uri || j.loginRedirectURI;
}

module.exports = { accounts, connectUrl, canon };
