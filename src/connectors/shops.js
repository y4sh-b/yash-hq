// Sales from online shops, read-only: Etsy (Open API v3), Shopify (Admin GraphQL), Gumroad (API v2) and Stripe.
// Each returns { sales: [{ id, at, gross, fees, net, currency, item, qty }], info } in the shop's currency.
const crypto = require('crypto');

const DAY = 86400000;
async function http(url, opts = {}, what = 'request') {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
  if (!r.ok) {
    const msg = (body && (body.error_description || body.error || body.message || (body.errors && JSON.stringify(body.errors)))) || text.slice(0, 160) || r.statusText;
    const e = new Error(`${what}: ${r.status} ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`); e.status = r.status; throw e;
  }
  return body;
}
const sinceDays = (n) => Date.now() - n * DAY;

// ---------------- Etsy ----------------
// A Seller App on etsy.com/developers gives a keystring and a shared secret; you sign in once (OAuth with PKCE).
const ETSY_REDIRECT = 'https://localhost/yash-hq/etsy';
function etsyAuthStart(keystring) {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(16).toString('hex');
  const url = 'https://www.etsy.com/oauth/connect?' + new URLSearchParams({ response_type: 'code', client_id: keystring, redirect_uri: ETSY_REDIRECT, scope: 'transactions_r shops_r listings_r', state, code_challenge: challenge, code_challenge_method: 'S256' });
  return { url, verifier, state };
}
async function etsyToken(keystring, params) {
  return http('https://api.etsy.com/v3/public/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: keystring, ...params }) }, 'Etsy sign-in');
}
async function etsyExchange(keystring, code, verifier) {
  const t = await etsyToken(keystring, { grant_type: 'authorization_code', redirect_uri: ETSY_REDIRECT, code, code_verifier: verifier });
  return { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + (t.expires_in || 3600) * 1000 };
}
// cfg: { keystring, secret, tokens: {access, refresh, expires}, shopId }. Returns new tokens when refreshed.
async function etsy(cfg) {
  let tok = cfg.tokens;
  if (!tok || !tok.refresh) throw new Error('Sign in to Etsy first');
  if (!tok.access || Date.now() > tok.expires - 120000) {
    const t = await etsyToken(cfg.keystring, { grant_type: 'refresh_token', refresh_token: tok.refresh });
    tok = { access: t.access_token, refresh: t.refresh_token || tok.refresh, expires: Date.now() + (t.expires_in || 3600) * 1000 };
  }
  const H = { 'x-api-key': `${cfg.keystring}:${cfg.secret}`, authorization: `Bearer ${tok.access}` };
  const base = 'https://api.etsy.com/v3/application';
  let shopId = cfg.shopId;
  if (!shopId) {
    const userId = String(tok.access).split('.')[0];
    const me = await http(`${base}/users/${userId}/shops`, { headers: H }, 'Etsy shop');
    shopId = me && (me.shop_id || (me.results && me.results[0] && me.results[0].shop_id));
    if (!shopId) throw new Error('No Etsy shop on this account yet');
  }
  const shop = await http(`${base}/shops/${shopId}`, { headers: H }, 'Etsy shop');
  const sales = [];
  const min = Math.floor(sinceDays(730) / 1000);
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await http(`${base}/shops/${shopId}/receipts?limit=100&offset=${offset}&min_created=${min}`, { headers: H }, 'Etsy orders');
    for (const r of (page && page.results) || []) {
      if (/cancel|fully refunded/i.test(r.status || '')) continue;
      const m = (x) => (x && x.amount != null ? x.amount / (x.divisor || 100) : 0);
      const gross = m(r.grandtotal) || m(r.subtotal);
      sales.push({ id: 'etsy:' + r.receipt_id, at: ((r.created_timestamp || r.create_timestamp) || 0) * 1000, gross, fees: null, net: null, currency: (r.grandtotal && r.grandtotal.currency_code) || shop.currency_code || 'GBP', item: ((r.transactions || [])[0] || {}).title || 'Order', qty: (r.transactions || []).reduce((s, t) => s + (t.quantity || 0), 0) || 1, refunded: /refund/i.test(r.status || '') });
    }
    if (!page || !page.results || page.results.length < 100) break;
  }
  // Etsy's fees (listing, transaction, processing) come from the payment account ledger.
  let fees = null;
  try {
    fees = 0;
    for (let offset = 0; offset < 3000; offset += 100) {
      const page = await http(`${base}/shops/${shopId}/payment-account/ledger-entries?limit=100&offset=${offset}&min_created=${min}&max_created=${Math.floor(Date.now() / 1000)}`, { headers: H }, 'Etsy fees');
      for (const e of (page && page.results) || []) { const t = `${e.description || ''} ${e.ledger_type || ''}`; if (e.amount < 0 && /fee|listing|transaction|processing|postage label|shipping label|vat/i.test(t)) fees += -e.amount / 100; }
      if (!page || !page.results || page.results.length < 100) break;
    }
  } catch (e) { fees = null; }
  return { sales, fees, info: { shopId, name: shop.shop_name, url: shop.url, listings: shop.listing_active_count, favourites: shop.num_favorers, reviews: shop.review_count, rating: shop.review_average, currency: shop.currency_code }, tokens: tok };
}

// ---------------- Shopify ----------------
// An app from the Dev Dashboard (client ID + secret, 24-hour tokens) or an older admin-created app's access token.
async function shopify(cfg) {
  const shop = String(cfg.shop || '').trim().replace(/^https?:\/\//, '').replace(/\.myshopify\.com.*$/, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(shop)) throw new Error('Enter your store as yourstore.myshopify.com');
  let token = cfg.token;
  if (!token) {
    const t = await http(`https://${shop}.myshopify.com/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret }) }, 'Shopify sign-in');
    token = t.access_token;
  }
  const q = async (query, variables) => { const r = await http(`https://${shop}.myshopify.com/admin/api/2026-01/graphql.json`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token }, body: JSON.stringify({ query, variables }) }, 'Shopify'); if (r.errors) throw new Error('Shopify: ' + (r.errors[0] && r.errors[0].message)); return r.data; };
  const since = new Date(sinceDays(730)).toISOString().slice(0, 10);
  const sales = []; let after = null;
  for (let i = 0; i < 40; i++) {
    const d = await q(`query($after: String, $q: String) { orders(first: 100, after: $after, query: $q, sortKey: CREATED_AT) { pageInfo { hasNextPage endCursor } nodes { id name createdAt cancelledAt displayFinancialStatus totalPriceSet { shopMoney { amount currencyCode } } totalRefundedSet { shopMoney { amount } } lineItems(first: 1) { nodes { title quantity } } } } }`, { after, q: `created_at:>=${since}` });
    for (const o of d.orders.nodes) {
      if (o.cancelledAt) continue;
      const gross = Number(o.totalPriceSet.shopMoney.amount) - Number((o.totalRefundedSet && o.totalRefundedSet.shopMoney.amount) || 0);
      const li = (o.lineItems.nodes || [])[0] || {};
      sales.push({ id: 'shopify:' + o.id, at: Date.parse(o.createdAt), gross, fees: null, net: null, currency: o.totalPriceSet.shopMoney.currencyCode, item: li.title || o.name, qty: li.quantity || 1 });
    }
    if (!d.orders.pageInfo.hasNextPage) break; after = d.orders.pageInfo.endCursor;
  }
  return { sales, fees: null, info: { name: shop + '.myshopify.com' } };
}

// ---------------- Gumroad ----------------
async function gumroad(cfg) {
  const sales = [];
  let url = 'https://api.gumroad.com/v2/sales?after=' + new Date(sinceDays(730)).toISOString().slice(0, 10);
  for (let i = 0; i < 60 && url; i++) {
    const r = await http(url, { headers: { Authorization: 'Bearer ' + cfg.token } }, 'Gumroad');
    for (const s of r.sales || []) {
      if (s.refunded || s.chargedback) continue;
      const gross = (Number(s.price) || 0) / 100; const fee = s.gumroad_fee != null ? Number(s.gumroad_fee) / 100 : null;
      sales.push({ id: 'gumroad:' + s.id, at: Date.parse(s.created_at), gross, fees: fee, net: fee != null ? gross - fee : null, currency: String(s.currency || 'usd').toUpperCase(), item: s.product_name || 'Sale', qty: s.quantity || 1 });
    }
    url = r.next_page_url ? (/^https?:/.test(r.next_page_url) ? r.next_page_url : 'https://api.gumroad.com' + r.next_page_url) : null;
  }
  return { sales, fees: null, info: { name: 'Gumroad' } };
}

// ---------------- Stripe ----------------
// A restricted key with read access to "Balance transactions" is enough.
async function stripe(cfg) {
  const sales = []; let starting = null;
  const gte = Math.floor(sinceDays(730) / 1000);
  for (let i = 0; i < 50; i++) {
    const r = await http(`https://api.stripe.com/v1/balance_transactions?limit=100&type=charge&created[gte]=${gte}${starting ? '&starting_after=' + starting : ''}`, { headers: { Authorization: 'Bearer ' + cfg.key } }, 'Stripe');
    for (const t of r.data || []) sales.push({ id: 'stripe:' + t.id, at: t.created * 1000, gross: t.amount / 100, fees: t.fee / 100, net: t.net / 100, currency: String(t.currency).toUpperCase(), item: t.description || 'Payment', qty: 1 });
    if (!r.has_more || !(r.data || []).length) break; starting = r.data[r.data.length - 1].id;
  }
  return { sales, fees: null, info: { name: 'Stripe' } };
}

module.exports = { etsy, etsyAuthStart, etsyExchange, ETSY_REDIRECT, shopify, gumroad, stripe };
