// CSV imports for accounts with no API (Trading 212 SIPP, Nutmeg…).
// Trading 212's history export ("History → Export") becomes the same trades, deposits and dividends that its API gives,
// so these accounts get real holdings and gains. Other statements are read as money in and out only.

function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text).replace(/^\uFEFF/, '');
  const delim = (() => { const first = text.split(/\r?\n/, 1)[0] || ''; const n = (c) => first.split(c).length; return n(';') > n(',') ? ';' : n('\t') > n(',') ? '\t' : ','; })();
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const num = (s) => { if (s == null) return null; const t = String(s).replace(/[£$€,\s]/g, ''); if (t === '' || t === '-') return null; const n = Number(t); return isFinite(n) ? n : null; };
// "2024-03-05 14:22:01", "2024-03-05T14:22:01.000Z", "05/03/2024 14:22"
function when(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/))) return /Z|[+-]\d\d:?\d\d$/.test(s) ? Date.parse(s) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/))) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 12), +(m[5] || 0)).getTime();
  const t = Date.parse(s); return isFinite(t) ? t : NaN;
}

// Is this the Trading 212 history export?
function isT212(rows) {
  const h = (rows[0] || []).map((c) => c.toLowerCase());
  return h.includes('action') && h.some((c) => /^time/.test(c)) && h.some((c) => /no\. of shares/.test(c));
}

// Parse the Trading 212 history export. Amounts are in the account currency (GBP for UK accounts).
function parseT212(text) {
  const rows = csvRows(text);
  if (!isT212(rows)) throw new Error('This is not a Trading 212 history export');
  const H = rows[0].map((c) => c.toLowerCase());
  const col = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const c = {
    action: col(/^action$/), time: col(/^time/), isin: col(/^isin$/), ticker: col(/^ticker$/), name: col(/^name$/), id: col(/^id$/),
    qty: col(/no\. of shares/), price: col(/^price \/ share$/), pccy: col(/currency \(price \/ share\)/),
    total: col(/^total/), tccy: col(/currency \(total\)/), notes: col(/^notes$/)
  };
  if (c.action < 0 || c.time < 0 || c.total < 0) throw new Error('Missing the Action, Time or Total column');
  // Older exports put the currency in the header: "Total (GBP)".
  const headCcy = (H[c.total].match(/\(([a-z]{3})\)/) || [])[1];
  const out = { fills: [], deposits: [], dividends: [], interest: [], fees: [], skipped: 0, currency: (headCcy || 'GBP').toUpperCase() };
  rows.slice(1).forEach((r, i) => {
    const action = (r[c.action] || '').toLowerCase(); const at = when(r[c.time]);
    const total = num(r[c.total]); if (!isFinite(at) || total == null) { out.skipped++; return; }
    const ccy = c.tccy >= 0 && r[c.tccy] ? r[c.tccy].toUpperCase() : out.currency;
    if (ccy !== out.currency) { out.skipped++; return; }   // a row in another currency (rare); cash only
    const base = { at, ticker: r[c.ticker] || '', isin: r[c.isin] || '', name: r[c.name] || r[c.ticker] || '' };
    const qty = Math.abs(num(r[c.qty]) || 0);
    const id = (c.id >= 0 && r[c.id]) || `${at}|${action}|${base.isin}|${qty}|${total}|${i}`;
    if (/stock split/.test(action)) out.fills.push({ ...base, id, side: /close/.test(action) ? 'SELL' : 'BUY', qty, net: 0, kind: 'CSVSPLIT', price: num(r[c.price]), ccy: (r[c.pccy] || '').toUpperCase() });
    else if (/\bbuy\b/.test(action) && qty > 0) out.fills.push({ ...base, id, side: 'BUY', qty, net: Math.abs(total), kind: 'TRADE', price: num(r[c.price]), ccy: (r[c.pccy] || '').toUpperCase() });
    else if (/\bsell\b/.test(action) && qty > 0) out.fills.push({ ...base, id, side: 'SELL', qty, net: Math.abs(total), kind: 'TRADE', price: num(r[c.price]), ccy: (r[c.pccy] || '').toUpperCase() });
    else if (/deposit|transfer in/.test(action)) out.deposits.push({ id, at, amt: Math.abs(total) });
    else if (/withdraw|transfer out/.test(action)) out.deposits.push({ id, at, amt: -Math.abs(total) });
    else if (/dividend/.test(action)) out.dividends.push({ ...base, id, amount: total });
    else if (/interest/.test(action)) out.interest.push({ id, at, amount: total });
    else if (/fee|charge/.test(action)) out.fees.push({ id, at, amount: -Math.abs(total) });
    else out.skipped++;   // currency conversions, card spending: cash moves inside the account
  });
  if (!out.fills.length && !out.deposits.length) throw new Error('No trades or deposits found in this file');
  return out;
}

// Merge a new export into what was imported before (exports overlap: rows are kept once by id).
function mergeT212(prev, add) {
  const by = (a, b) => { const m = new Map((a || []).map((x) => [x.id, x])); for (const x of b || []) m.set(x.id, x); return [...m.values()].sort((x, y) => x.at - y.at); };
  return { kind: 't212', currency: add.currency, fills: by(prev && prev.fills, add.fills), deposits: by(prev && prev.deposits, add.deposits), dividends: by(prev && prev.dividends, add.dividends), interest: by(prev && prev.interest, add.interest), fees: by(prev && prev.fees, add.fees) };
}

// A Yahoo symbol from the export's ticker and the currency of its price.
function ysymOf(f) {
  const t = String(f.ticker || '').toUpperCase().replace(/\s+/g, ''); if (!t) return null;
  const ccy = String(f.ccy || '').toUpperCase();
  if (ccy === 'GBX' || ccy === 'GBP') return t.replace(/\.$/, '') + '.L';
  if (ccy === 'USD') return t.replace(/\./g, '-');
  return null;   // other listings: found by ISIN later
}

// Holdings and an account from imported trades. priceOf(ysym) -> {price, currency} or null; gbpPer(ccy) -> units per £.
function buildAccount(acct, imp, priceOf, gbpPer) {
  const hold = new Map();
  for (const f of imp.fills || []) {
    const k = f.isin || f.ticker; if (!k) continue;
    const h = hold.get(k) || { ticker: f.ticker, isin: f.isin, name: f.name, ysym: ysymOf(f), ccy: f.ccy, qty: 0, cost: 0, realised: 0, lastGbp: 0 };
    if (!h.ysym) h.ysym = ysymOf(f);
    if (f.side === 'BUY') { h.qty += f.qty; h.cost += f.kind === 'TRADE' ? f.net : 0; }
    else if (f.kind === 'CSVSPLIT') h.qty -= f.qty;   // a split swaps old shares for new ones: the cost stays
    else if (h.qty > 1e-9) { const part = Math.min(1, f.qty / h.qty); const out = h.cost * part; h.realised += f.net - out; h.cost -= out; h.qty -= f.qty; }
    if (f.kind === 'TRADE' && f.qty > 0) h.lastGbp = f.net / f.qty;
    hold.set(k, h);
  }
  const positions = [];
  let realised = 0, cost = 0;
  for (const h of hold.values()) {
    realised += h.realised;
    if (h.qty <= 1e-6) continue;
    const q = h.ysym ? priceOf(h.ysym) : null;
    const per = q ? gbpPer(q.currency) : null;
    const price = q && per ? q.price / per : h.lastGbp;   // £ per share
    const value = h.qty * price; cost += h.cost;
    positions.push({ acct: 'csv:' + acct.id, acctLabel: `${acct.name} · ${acct.type}`, ticker: h.ticker, isin: h.isin, name: h.name, ysym: h.ysym, qty: h.qty, value, cost: h.cost, pl: value - h.cost, ccy: q ? q.currency : 'GBP', priced: !!(q && per) });
  }
  const sum = (a, k) => (a || []).reduce((s, x) => s + (Number(x[k]) || 0), 0);
  const buys = (imp.fills || []).filter((f) => f.side === 'BUY' && f.kind === 'TRADE').reduce((s, f) => s + f.net, 0);
  const sells = (imp.fills || []).filter((f) => f.side === 'SELL' && f.kind === 'TRADE').reduce((s, f) => s + f.net, 0);
  const cash = Math.max(0, sum(imp.deposits, 'amt') - buys + sells + sum(imp.dividends, 'amount') + sum(imp.interest, 'amount') + sum(imp.fees, 'amount'));
  const invested = positions.reduce((s, p) => s + p.value, 0);
  const last = Math.max(0, ...[...(imp.fills || []), ...(imp.deposits || []), ...(imp.dividends || [])].map((x) => x.at));
  return {
    account: { id: 'csv:' + acct.id, csv: acct.id, name: acct.name, type: acct.type, cat: acct.cat || 'Pension', logo: acct.logo || 'trading212.com', owner: acct.owner || '', excludeNW: !!acct.excludeNW, live: true, bal: invested + cash, totalValue: invested + cash, invested, cash: Math.round(cash * 100) / 100, cost, pl: invested - cost, realized: realised, currency: 'GBP', lastRow: last, unpriced: positions.filter((p) => !p.priced).map((p) => p.name) },
    positions
  };
}

module.exports = { csvRows, parseT212, mergeT212, buildAccount, ysymOf, isT212, when };
