// Bank balances through Enable Banking (open banking), free in "restricted mode" for your own accounts.
// You register an application at enablebanking.com, download its private key (.pem), link your own
// accounts there, then authorise each bank once from YASH HQ. Read-only.
const crypto = require('crypto');

const API = 'https://api.enablebanking.com';
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function jwt(appId, pem) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }));
  const body = b64u(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${body}`).sign(pem);
  return `${head}.${body}.${b64u(sig)}`;
}

async function call(cfg, method, path, body) {
  if (!cfg.appId || !cfg.pem) throw new Error('Add your Enable Banking application ID and private key');
  const res = await fetch(API + path, {
    method, headers: { Authorization: `Bearer ${jwt(cfg.appId, cfg.pem)}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Enable Banking: ${j.message || j.error || j.detail || 'HTTP ' + res.status}`);
  return j;
}

async function banks(cfg) {
  const j = await call(cfg, 'GET', '/aspsps?country=GB');
  return (j.aspsps || []).map((a) => ({ name: a.name, country: a.country, psuTypes: a.psu_types || [] })).sort((a, b) => a.name.localeCompare(b.name));
}

async function startAuth(cfg, bankName, redirectUrl) {
  const validUntil = new Date(Date.now() + 89 * 86400000).toISOString();
  const state = crypto.randomBytes(12).toString('hex');
  const j = await call(cfg, 'POST', '/auth', { access: { valid_until: validUntil }, aspsp: { name: bankName, country: 'GB' }, state, redirect_url: redirectUrl, psu_type: 'personal' });
  return { url: j.url, state, validUntil };
}

async function createSession(cfg, code) {
  const j = await call(cfg, 'POST', '/sessions', { code });
  return { sessionId: j.session_id || j.sessionId || j.id, accounts: (j.accounts || []).map((a) => ({ uid: a.uid, name: a.name || a.product || (a.account_id && (a.account_id.iban || a.account_id.other && a.account_id.other.identification)) || 'Account', type: a.cash_account_type || '', currency: a.currency || 'GBP' })), aspsp: j.aspsp && j.aspsp.name };
}

const PREF = ['ITAV', 'CLAV', 'ITBD', 'CLBD', 'XPCD', 'OPBD', 'PRCD', 'FWAV', 'INFO', 'OTHR'];
async function balance(cfg, acct) {
  const j = await call(cfg, 'GET', `/accounts/${encodeURIComponent(acct.uid)}/balances`);
  const list = (j.balances || []).filter((b) => b.balance_amount && b.balance_amount.amount != null);
  if (!list.length) throw new Error('No balance returned');
  list.sort((a, b) => (PREF.indexOf(a.balance_type) + 99) % 99 - (PREF.indexOf(b.balance_type) + 99) % 99);
  const b = list[0];
  let amt = Number(b.balance_amount.amount);
  if (b.credit_debit_indicator === 'DBIT') amt = -Math.abs(amt);
  return { amount: amt, currency: b.balance_amount.currency || acct.currency || 'GBP' };
}

module.exports = { banks, startAuth, createSession, balance };
