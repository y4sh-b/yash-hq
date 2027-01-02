// Background sync: pulls every connected service on a schedule, keeps a local cache,
// records a daily net-worth snapshot, sends reminders and makes the one daily Claude briefing.
const { Notification } = require('electron');
const store = require('./store');
const google = require('./connectors/google');
const icloud = require('./connectors/icloud');
const { fetchIcsUrl } = require('./connectors/ics');
const finance = require('./connectors/finance');
const yahoo = require('./connectors/yahoo');
const news = require('./connectors/news');
const perf = require('./perf');
const setups = require('./setups');
const imports = require('./imports');
const shops = require('./connectors/shops');
const research = require('./connectors/research');
const sectorsLib = require('./sectors');
const { UNIVERSE, SECTOR_UNIVERSE } = require('./universe');
const spotify = require('./connectors/spotify');
const claude = require('./connectors/claude');
const eb = require('./connectors/enablebanking');
const snap = require('./connectors/snaptrade');

let emit = () => {};
let timer = null;
const last = { cal: 0, fin: 0, quotes: 0, hist: 0, news: 0, trades: 0, movers: 0, setups: 0, biz: 0, gold: 0, econ: 0 };
const running = new Set();

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function setStatus(name, ok, info) {
  let msg = info ? String(info) : '';
  if (/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT/i.test(msg)) msg = 'Could not reach the service — check your internet connection';
  const status = { ...store.cache().status, [name]: { ok, at: Date.now(), info: msg.slice(0, 200) } };
  store.setCache({ status });
}

async function guarded(name, fn) {
  if (running.has(name)) return;
  running.add(name);
  try { await fn(); } finally { running.delete(name); }
}

const googleCreds = () => ({ clientId: store.settings().googleClientId, clientSecret: store.secret('googleClientSecret'), refresh: store.secret('googleRefresh') });
const spotifyCreds = () => ({ clientId: store.settings().spotifyClientId, refresh: store.secret('spotifyRefresh') });

// ---------------- Calendars + mail ----------------
async function syncCalendars() {
  const s = store.settings();
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).getTime();
  const to = from + 50 * 86400000;
  const events = [];
  const jobs = [];
  if (store.secret('googleRefresh')) jobs.push(['google', () => google.fetchEvents(googleCreds(), from, to)]);
  if (s.icloudUser && store.secret('icloudAppPassword')) jobs.push(['icloud', () => icloud.fetchEvents({ user: s.icloudUser, appPassword: store.secret('icloudAppPassword'), from, to })]);
  if (s.outlookIcsUrl) jobs.push(['outlook', () => fetchIcsUrl(s.outlookIcsUrl, 'outlook', from, to)]);
  const extras = String(s.extraIcsUrls || '').split(/[\s,]+/).filter(Boolean);
  extras.forEach((u, i) => jobs.push([`ics${i}`, () => fetchIcsUrl(u, 'ics', from, to)]));
  const prev = store.cache().events || [];
  for (const [name, fn] of jobs) {
    try { const ev = await fn(); events.push(...ev); setStatus(name, true, `${ev.length} events`); }
    catch (e) { setStatus(name, false, e.message); events.push(...prev.filter((x) => x.src === (name.startsWith('ics') ? 'ics' : name))); }
  }
  const seen = new Set();
  const merged = events.filter((e) => { const k = e.title + '|' + e.start; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.start - b.start);
  store.setCache({ events: merged });

  if (store.secret('googleRefresh')) {
    try { const mail = await google.fetchMail(googleCreds()); store.setCache({ mail }); setStatus('gmail', true, `${mail.length} unread`); }
    catch (e) { setStatus('gmail', false, e.message); }
  }
}

// ---------------- Money ----------------
async function syncFinance() {
  const accounts = [];
  let positions = store.cache().positions || [];
  let dividends12m = store.cache().dividends12m || 0;
  const prevAcc = store.cache().accounts || [];
  const keep = (pred) => accounts.push(...prevAcc.filter(pred).map((a) => ({ ...a, stale: true })));

  // Each Trading 212 account (Stocks ISA, Invest…) has its own key; rate limits are per account.
  const t212 = (store.settings().t212Accounts || []).filter((a) => store.secret('t212Key:' + a.id));
  const t212Pos = []; let t212Div = 0; let t212Any = false;
  for (const a of t212) {
    try {
      const r = await finance.trading212({ key: store.secret('t212Key:' + a.id), secret: store.secret('t212Secret:' + a.id), acctId: a.id, label: a.label });
      if (a.owner) { r.account.owner = a.owner; r.account.excludeNW = true; r.account.type = r.account.type + ' · ' + a.owner; }   // an account you manage for someone else
      accounts.push(r.account); t212Pos.push(...r.positions); if (!a.owner) t212Div += r.dividends12m; t212Any = true;
      setStatus('t212:' + a.id, true, `${r.positions.length} positions`);
    } catch (e) {
      setStatus('t212:' + a.id, false, e.message);
      keep((x) => x.id === 't212:' + a.id);
      t212Pos.push(...positions.filter((p) => p.acct === 't212:' + a.id));
    }
  }
  if (t212.length) { positions = t212Pos; if (t212Any) dividends12m = t212Div; }
  if (store.secret('starlingToken')) {
    try { const r = await finance.starling({ token: store.secret('starlingToken') }); accounts.push(...r); setStatus('starling', true, `${r.length} account(s)`); }
    catch (e) { setStatus('starling', false, e.message); keep((a) => String(a.id).startsWith('starling')); }
  }
  if (store.secret('cdcKey')) {
    const gbpusd = (store.cache().quotes || {})['GBPUSD=X'];
    try { const r = await finance.cryptocom({ key: store.secret('cdcKey'), secret: store.secret('cdcSecret'), usdToGbp: gbpusd ? 1 / gbpusd.price : 0 }); accounts.push(r); setStatus('cdc', true, 'balance updated'); }
    catch (e) { setStatus('cdc', false, e.message); keep((a) => a.id === 'cdc'); }
  }
  // Banks via Enable Banking (HSBC, Chase, Amex…)
  const ebCfg = { appId: store.settings().ebAppId, pem: store.secret('ebKey') };
  for (const link of ebLinks()) {
    for (const a of link.accounts || []) {
      const id = 'eb:' + a.uid;
      try {
        const b = await eb.balance(ebCfg, a);
        const card = /amex|american express/i.test(link.bank) || /CARD/i.test(a.type || '');
        accounts.push({ id, name: link.bank, type: a.name || (card ? 'Credit card' : 'Account'), cat: card ? 'Liability' : 'Cash', live: true, logo: logoFor(link.bank), bal: card ? -Math.abs(b.amount) : b.amount, currency: b.currency, expires: link.validUntil });
        setStatus('eb:' + link.bank, true, `${(link.accounts || []).length} account(s) · consent until ${new Date(link.validUntil).toLocaleDateString('en-GB')}`);
      } catch (e) { setStatus('eb:' + link.bank, false, e.message); keep((x) => x.id === id); }
    }
  }
  // Brokers via SnapTrade (Hargreaves Lansdown, Robinhood, Coinbase, Vanguard UK…): balances and holdings
  const prevSnapPos = positions.filter((p) => String(p.acct).startsWith('snap:'));
  positions = positions.filter((p) => !String(p.acct).startsWith('snap:'));
  if (snapCfg()) {
    try {
      const list = await snap.accounts(snapCfg());
      let posErr = '';
      for (const a of list) {
        let pos;
        try { pos = await snap.positions(snapCfg(), a.snapId, a.crypto); } catch (e) { posErr = e.message; pos = null; }
        const label = `${a.broker || 'Broker'} · ${a.name}`;
        const mapped = pos ? pos.map((p) => {
          const r = gbpPer(p.ccy);
          const value = r ? p.qty * p.price / r : 0; const cost = r && p.avg ? p.qty * p.avg / r : 0;
          return { acct: a.id, acctLabel: label, broker: a.broker, ticker: p.ticker, name: p.name, isin: '', ysym: p.ysym, qty: p.qty, price: p.price, avg: p.avg, ccy: p.ccy, value, cost, pl: cost ? value - cost : 0, kind: p.kind };
        }) : prevSnapPos.filter((p) => p.acct === a.id);
        positions.push(...mapped);
        const posValue = mapped.reduce((t, p) => t + p.value, 0);
        const r = gbpPer(a.currency);
        const bal = a.bal ? (r ? a.bal / r : a.bal) : posValue;
        accounts.push({ id: a.id, snap: a.snapId, name: a.broker || 'Broker', type: a.name, cat: a.crypto ? 'Crypto' : 'Investments', live: true, logo: logoFor(a.broker), bal, totalValue: bal, cost: mapped.reduce((t, p) => t + p.cost, 0), pl: mapped.reduce((t, p) => t + p.pl, 0), currency: 'GBP', cryptoValue: mapped.filter((p) => p.kind === 'crypto').reduce((t, p) => t + p.value, 0), note: a.currency && a.currency !== 'GBP' ? `Converted from ${a.currency}` : '' });
      }
      const broken = list.filter((a) => a.disabled).map((a) => a.broker || a.name);
      const nPos = positions.filter((p) => String(p.acct).startsWith('snap:')).length;
      setStatus('snaptrade', !posErr && !broken.length, broken.length ? `${Array.from(new Set(broken)).join(', ')} connection stopped working — press Reconnect` : posErr ? `Balances OK · holdings failed: ${posErr}` : list.length ? `${list.length} account(s) · ${nPos} holdings: ${Array.from(new Set(list.map((a) => a.broker).filter(Boolean))).join(', ')}` : 'Keys work · no brokers linked yet');
    } catch (e) {
      setStatus('snaptrade', false, e.message);
      keep((x) => String(x.id).startsWith('snap:'));
      positions.push(...prevSnapPos);
    }
  }
  positions = positions.map((p) => ({ ...p, ysym: p.ysym || ysymFor(p) }));
  store.setCache({ accounts, positions, dividends12m });
  applyImports();
  recordNetWorth();
  computePerf();
}

const LOGOS = [[/hsbc/i, 'hsbc.co.uk'], [/chase/i, 'chase.co.uk'], [/amex|american express/i, 'americanexpress.com'], [/hargreaves|\bhl\b/i, 'hl.co.uk'], [/robinhood/i, 'robinhood.com'], [/vanguard/i, 'vanguardinvestor.co.uk'], [/aj bell/i, 'ajbell.co.uk'], [/barclays/i, 'barclays.co.uk'], [/lloyds/i, 'lloydsbank.com'], [/natwest/i, 'natwest.com'], [/santander/i, 'santander.co.uk'], [/monzo/i, 'monzo.com'], [/revolut/i, 'revolut.com'], [/nationwide/i, 'nationwide.co.uk'], [/starling/i, 'starlingbank.com'], [/trading ?212/i, 'trading212.com'], [/interactive brokers/i, 'interactivebrokers.co.uk'], [/etoro/i, 'etoro.com'], [/coinbase/i, 'coinbase.com'], [/kraken/i, 'kraken.com']];
const logoFor = (name) => { const f = LOGOS.find(([re]) => re.test(name || '')); return f ? f[1] : ''; };
const snapCfg = () => (store.settings().snapClientId && store.secret('snapKey') ? { clientId: store.settings().snapClientId, consumerKey: store.secret('snapKey') } : null);
// How many units of a currency one pound buys (GBX = pence). Null if unknown.
function gbpPer(ccy, at) {
  if (ccy === 'GBp') return 100;   // pence: check before upper-casing, or it reads as pounds
  const c = String(ccy || 'GBP').toUpperCase();
  if (c === 'GBP') return 1;
  if (c === 'GBX') return 100;
  const k = `GBP${c}=X`;
  const bars = ((store.cache().prices || {})[k] || {}).bars;
  if (at && bars && bars.length) return perf.closeAt(bars, at);
  const q = (store.cache().quotes || {})[k];
  if (q && q.price) return q.price;
  return bars && bars.length ? bars[bars.length - 1].c : null;
}
function ebLinks() { try { return JSON.parse(store.secret('ebSessions') || '[]'); } catch (e) { return []; } }
function ysymFor(p) { const prof = (store.cache().profiles || {})[p.isin || ''] || {}; return yahoo.fromT212(p.ticker) || prof.symbol || null; }

function netWorth() {
  const live = (store.cache().accounts || []).filter((a) => !a.excludeNW);
  const manual = (store.local().manual || []).filter((m) => !m.excludeNW);
  return live.reduce((s, a) => s + Number(a.bal || 0), 0) + manual.filter((m) => !replacedByLive(m, store.cache().accounts || [])).reduce((s, a) => s + Number(a.bal || 0), 0);
}

// Accounts filled from a Trading 212 CSV export (SIPPs): holdings valued at today's prices.
function applyImports() {
  const c = store.cache(); const L = store.local();
  const accounts = (c.accounts || []).filter((a) => !a.csv);
  // Accounts you manage for someone else (Mum's SIPP, ISAs you run for family) are kept apart so they never mix into your holdings.
  const famIds = new Set(accounts.filter((a) => a.excludeNW).map((a) => a.id));
  const allPos = (c.positions || []).filter((p) => !String(p.acct).startsWith('csv:'));
  const positions = allPos.filter((p) => !famIds.has(p.acct));
  const familyPositions = [...allPos.filter((p) => famIds.has(p.acct)), ...(c.familyPositions || []).filter((p) => famIds.has(p.acct) && !String(p.acct).startsWith('csv:'))].filter((p, i, arr) => arr.findIndex((q) => q.acct === p.acct && q.ticker === p.ticker) === i);
  const quotes = c.quotes || {}, prices = c.prices || {};
  const priceOf = (s) => { const q = quotes[s]; if (q && q.price) return { price: q.price, currency: q.currency || (prices[s] || {}).currency }; const p = prices[s]; return p && p.bars && p.bars.length ? { price: p.bars[p.bars.length - 1].c, currency: p.currency } : null; };
  for (const [id, imp] of Object.entries(L.imports || {})) {
    if (!imp || imp.kind !== 't212') continue;
    const m = (L.manual || []).find((a) => a.id === id); if (!m) continue;
    try {
      const r = imports.buildAccount(m, { ...imp, fills: imp.fills.map((f) => ({ ...f, ysym: imports.ysymOf(f) || ysymFor(f) })) }, priceOf, (ccy) => gbpPer(ccy));
      accounts.push(r.account); (m.excludeNW ? familyPositions : positions).push(...r.positions.map((p) => ({ ...p, ysym: p.ysym || ysymFor(p) })));
    } catch (e) { setStatus('import:' + id, false, e.message); }
  }
  store.setCache({ accounts, positions, familyPositions });
}

// A manual entry is ignored once the same provider is connected live (e.g. HSBC via open banking).
function replacedByLive(m, live) {
  if (live.some((a) => a.csv === m.id)) return true;   // filled from its CSV export
  const n = String(m.name || '').toLowerCase().split(/\s+/)[0];
  if (!n || m.id === 't212cfd' || /sipp|pension/i.test(m.type || '')) return false;
  return live.some((a) => /^(eb|snap):/.test(String(a.id)) && String(a.name || '').toLowerCase().includes(n) && (m.cat !== 'Liability' || a.cat === 'Liability'));
}

function recordNetWorth() {
  const v = Math.round(netWorth() * 100) / 100;
  if (!v) return;
  const hist = (store.local().history || []).filter((h) => h.d !== dayKey());
  hist.push({ d: dayKey(), v });
  // Per-account snapshot, used for each account's day/week/month/year changes
  const snap = {};
  for (const a of [...(store.cache().accounts || []), ...(store.local().manual || [])]) if (Number(a.bal) && !a.stale) snap[a.id] = Math.round(Number(a.bal) * 100) / 100;
  const ah = { ...(store.local().acctHistory || {}) };
  ah[dayKey()] = { ...(ah[dayKey()] || {}), ...snap };
  const days = Object.keys(ah).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 1500))) delete ah[d];
  store.setLocal({ history: hist.slice(-1500), acctHistory: ah });
}

// ---------------- Markets (Yahoo, no key) ----------------
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The market monitor on the Command Centre.
// Benchmarks for the Compare page (returns measured in pounds).
const BENCHMARKS = { '^GSPC': 'S&P 500', 'VWRL.L': 'FTSE All-World', '^FTSE': 'FTSE 100', '^IXIC': 'Nasdaq Composite', 'GC=F': 'Gold' };
// A fixed universe of the largest companies in each region for the "market movers" panel and the screener.
const MOVERS = {
  uk: { 'AZN.L': 'AstraZeneca', 'SHEL.L': 'Shell', 'HSBA.L': 'HSBC', 'ULVR.L': 'Unilever', 'BP.L': 'BP', 'RR.L': 'Rolls-Royce', 'BA.L': 'BAE Systems', 'GSK.L': 'GSK', 'LSEG.L': 'LSEG', 'BARC.L': 'Barclays', 'LLOY.L': 'Lloyds', 'VOD.L': 'Vodafone', 'RIO.L': 'Rio Tinto', 'GLEN.L': 'Glencore', 'NG.L': 'National Grid', 'TSCO.L': 'Tesco', 'DGE.L': 'Diageo', 'REL.L': 'RELX', 'IAG.L': 'IAG', 'BT-A.L': 'BT Group', 'NWG.L': 'NatWest', 'III.L': '3i', 'PRU.L': 'Prudential', 'AAL.L': 'Anglo American' },
  eu: { 'ASML.AS': 'ASML', 'SAP.DE': 'SAP', 'MC.PA': 'LVMH', 'SIE.DE': 'Siemens', 'TTE.PA': 'TotalEnergies', 'ALV.DE': 'Allianz', 'SAN.PA': 'Sanofi', 'OR.PA': "L'Oréal", 'AIR.PA': 'Airbus', 'NOVO-B.CO': 'Novo Nordisk', 'NESN.SW': 'Nestlé', 'ROG.SW': 'Roche', 'NOVN.SW': 'Novartis', 'DTE.DE': 'Deutsche Telekom', 'SU.PA': 'Schneider Electric', 'IBE.MC': 'Iberdrola', 'ITX.MC': 'Inditex', 'ENEL.MI': 'Enel', 'UCG.MI': 'UniCredit', 'BNP.PA': 'BNP Paribas', 'RHM.DE': 'Rheinmetall', 'ADYEN.AS': 'Adyen', 'INGA.AS': 'ING', 'SAF.PA': 'Safran' },
  us: { AAPL: 'Apple', MSFT: 'Microsoft', NVDA: 'NVIDIA', AMZN: 'Amazon', GOOGL: 'Alphabet', META: 'Meta', TSLA: 'Tesla', AVGO: 'Broadcom', JPM: 'JPMorgan', NFLX: 'Netflix', AMD: 'AMD', PLTR: 'Palantir', COIN: 'Coinbase', LLY: 'Eli Lilly', V: 'Visa', 'BRK-B': 'Berkshire Hathaway', WMT: 'Walmart', XOM: 'ExxonMobil', ORCL: 'Oracle', UBER: 'Uber', HOOD: 'Robinhood', SHOP: 'Shopify', ARM: 'Arm', MSTR: 'Strategy' },
  in: { 'RELIANCE.NS': 'Reliance Industries', 'TCS.NS': 'Tata Consultancy', 'HDFCBANK.NS': 'HDFC Bank', 'INFY.NS': 'Infosys', 'ICICIBANK.NS': 'ICICI Bank', 'BHARTIARTL.NS': 'Bharti Airtel', 'SBIN.NS': 'State Bank of India', 'ITC.NS': 'ITC', 'LT.NS': 'Larsen & Toubro', 'HINDUNILVR.NS': 'Hindustan Unilever', 'BAJFINANCE.NS': 'Bajaj Finance', 'KOTAKBANK.NS': 'Kotak Mahindra Bank', 'AXISBANK.NS': 'Axis Bank', 'MARUTI.NS': 'Maruti Suzuki', 'SUNPHARMA.NS': 'Sun Pharma', 'ADANIENT.NS': 'Adani Enterprises', 'TITAN.NS': 'Titan', 'ASIANPAINT.NS': 'Asian Paints', 'WIPRO.NS': 'Wipro', 'HCLTECH.NS': 'HCLTech', 'NTPC.NS': 'NTPC', 'ONGC.NS': 'ONGC', 'ULTRACEMCO.NS': 'UltraTech Cement', 'M&M.NS': 'Mahindra & Mahindra' }
};
const REGION_INDEX = { uk: '^FTSE', eu: '^STOXX50E', us: '^GSPC', in: '^NSEI' };
const regionOf = (sym) => (/\.L$/.test(sym) ? 'uk' : /\.(NS|BO)$/.test(sym) ? 'in' : /\.(DE|PA|AS|MI|MC|SW|CO|BR|ST|HE|OL|LS|IR|VI)$/.test(sym) ? 'eu' : 'us');

// Run tasks a few at a time (polite to Yahoo, much faster than one by one).
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = null; } await wait(120); } }));
  return out;
}

async function syncMovers() {
  const out = { at: Date.now() };
  for (const [region, list] of Object.entries(MOVERS)) {
    const syms = Object.keys(list);
    const res = await pool(syms, 4, (s) => yahoo.intraday(s));
    out[region] = res.map((q, k) => (q && q.price && q.changePct != null && isFinite(q.changePct) ? { sym: syms[k], name: list[syms[k]], price: q.price, prev: q.prev, changePct: q.changePct, currency: q.currency, marketTime: q.marketTime, spark: q.spark.slice(-40) } : null)).filter(Boolean).sort((a, b) => b.changePct - a.changePct);
  }
  store.setCache({ movers: out });
  try { if ((store.cache().recapData || {}).data) buildRecap(); } catch (e) { /* recap rebuilt on its own schedule */ }
}

// Swing setups across ~270 large UK, European, US and Indian companies, gold and your own shares (twice a day, or on Rescan).
async function syncSetups() {
  const c = store.cache();
  const uni = {};
  for (const [r, list] of Object.entries(UNIVERSE)) for (const [s, n] of Object.entries(list)) uni[s] = { sym: s, name: n, region: r };
  for (const p of c.positions || []) { const y = p.ysym; if (y && p.kind !== 'crypto' && !/-(USD|GBP|EUR)$/.test(y) && !uni[y]) uni[y] = { sym: y, name: p.name, region: regionOf(y) }; }
  const idx = {}, regimes = {};
  for (const [r, s] of Object.entries(REGION_INDEX)) { try { idx[s] = (await yahoo.chart(s, { range: '5y', interval: '1d' })).bars; regimes[r] = setups.regime(idx[s]); } catch (e) { /* screen without relative strength */ } }
  const list = Object.values(uni);
  const held = new Set((c.positions || []).map((p) => p.ysym));
  const pdata = {};
  let done = 0;
  const res = await pool(list, 4, async (u) => {
    const ch = await yahoo.chart(u.sym, { range: '5y', interval: '1d' });
    const a = setups.analyse(ch.bars, idx[REGION_INDEX[u.region]]);
    if (['uk', 'eu', 'us'].includes(u.region) && UNIVERSE[u.region] && UNIVERSE[u.region][u.sym]) { const cp = picksLib.compact(ch.bars); if (cp) pdata[u.sym] = { name: u.name, region: u.region, currency: ch.currency, ...cp }; }
    if (++done % 40 === 0) setStatus('setups', true, `Scanning… ${done} of ${list.length}`);
    return a ? { ...u, ...a, currency: ch.currency, held: held.has(u.sym) } : null;
  });
  const ok = res.filter(Boolean);
  if (!ok.length) throw new Error('No price data came back for the scan');
  // Earnings dates for today's candidates, so a trade isn't held through results.
  const cands = ok.filter((x) => x.today.length).map((x) => x.sym);
  const earnings = await earningsFor(cands);
  const { ideas, base } = setups.rank(ok, { regimes, earnings });
  const prevHigh = new Set((((c.setups || {}).list) || []).filter((x) => x.tier === 'High').map((x) => x.sym));
  const list2 = ideas.slice(0, 30);
  store.setCache({ setups: { at: Date.now(), scanned: ok.length, tried: list.length, regimes, base, earningsChecked: Object.keys(earnings).length, list: list2 } });
  setStatus('setups', true, `${ok.length} stocks · ${list2.filter((x) => x.tier === 'High').length} high-probability`);
  if (Object.keys(pdata).length > 30 && idx['^GSPC']) { store.setCache({ pickData: { at: Date.now(), data: pdata, bench: picksLib.monthly(idx['^GSPC']) } }); try { await syncPicks(); } catch (e) { setStatus('picks', false, e.message); } }
  const fresh = list2.filter((x) => x.tier === 'High' && !prevHigh.has(x.sym));
  if (fresh.length && c.setups) notify('New swing setups', fresh.slice(0, 3).map((x) => `${x.name} · ${x.setup} · ${Math.round(x.prob)}% · ~${x.hold.med}d`).join('\n'), 'notifySetups');
}

// ---------------- Company research: earnings dates, analyst views, valuation ----------------
// Earnings dates for symbols, from fresh research if we have it, else Yahoo, else Nasdaq (US only).
async function earningsFor(syms) {
  const out = {}; const R = store.cache().research;
  const fresh = R && Date.now() - R.at < 24 * 3600e3 ? R.bySym || {} : {};
  const missing = [];
  for (const s of syms) { if (fresh[s] && 'earnings' in fresh[s]) { if (fresh[s].earnings) out[s] = fresh[s].earnings; } else missing.push(s); }
  if (!missing.length) return out;
  try { const q = await yahoo.quoteBatch(missing); for (const s of missing) if (q[s] && q[s].earnings) out[s] = q[s].earnings; return out; } catch (e) { /* fall back */ }
  try { Object.assign(out, await research.nasdaqEarnings(missing.filter((s) => regionOf(s) === 'us'))); } catch (e) { /* none */ }
  return out;
}

async function syncResearch() {
  try { await resolveStatementSymbols(); } catch (e) { /* offline */ }
  const c = store.cache();
  const holdings = Array.from(new Set([...(c.positions || []), ...(c.familyPositions || [])].filter((p) => p.ysym && p.kind !== 'crypto' && !/-(USD|GBP|EUR)$/.test(p.ysym)).map((p) => p.ysym)));
  const watch = (store.settings().watchlist || []).filter((s) => /^[A-Z0-9.&-]+$/.test(s) && !/=|\^/.test(s));
  const ideas = (((c.setups || {}).list) || []).map((x) => x.sym);
  const tracked = trackedOpen().map((t) => t.sym);
  const syms = Array.from(new Set([...holdings, ...tracked, ...watch, ...ideas])).slice(0, 170);
  if (!syms.length) { store.setCache({ research: { at: Date.now(), bySym: {}, source: '' } }); return; }
  let bySym = {}, source = 'Yahoo Finance', error = '';
  try {
    bySym = await yahoo.quoteBatch(syms);
    for (const s of syms) if (!bySym[s]) bySym[s] = { earnings: null };
    await pool(holdings.slice(0, 50), 3, async (s) => { try { Object.assign(bySym[s] || (bySym[s] = {}), await yahoo.targets(s)); } catch (e) { /* no analyst cover */ } });
    // Big holders, insiders and analyst spread for your own shares and tracked trades (funds have none).
    await pool([...new Set([...holdings, ...tracked])].filter((s) => !/ETF|MUTUALFUND/i.test((bySym[s] || {}).type || '')).slice(0, 40), 3, async (s) => { try { (bySym[s] || (bySym[s] = {})).street = streetSummary(await yahoo.street(s)); } catch (e) { /* not covered */ } });
    const FUND = /etf|ucits|fund|index|tracker|trust\b|\bacc\b|\bdist\b|vanguard|ishares|invesco|spdr|xtrackers|amundi|wisdomtree|\bl&g\b/i;
    const funds = holdings.filter((s) => { const p = (c.positions || []).find((x) => x.ysym === s) || {}; const q = bySym[s] || {}; return /ETF|MUTUALFUND/i.test(q.type || '') || FUND.test(`${p.name || ''} ${q.name || ''}`); }).slice(0, 30);
    await pool(funds, 3, async (s) => { try { const f = await yahoo.fundSectors(s); if (f && Object.keys(f.weights).length) (bySym[s] || (bySym[s] = {})).fundSectors = f; } catch (e) { /* no breakdown */ } });
  } catch (e) {
    error = e.message; source = 'Nasdaq (US earnings only)';
    try { const n = await research.nasdaqEarnings(syms.filter((s) => regionOf(s) === 'us')); for (const s of syms) bySym[s] = { earnings: n[s] || null }; } catch (e2) { error += ' · ' + e2.message; }
  }
  store.setCache({ research: { at: Date.now(), bySym, source, error, holdings } });
  setStatus('research', !error, error ? `Limited: ${error}` : `${Object.keys(bySym).length} companies`);
  // A reminder the evening before a holding reports.
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); const key = tomorrow.toDateString();
  const due = holdings.filter((s) => bySym[s] && bySym[s].earnings && new Date(bySym[s].earnings).toDateString() === key);
  const notified = { ...(store.local().notified || {}) };
  const newDue = due.filter((s) => !notified['earn:' + s + key]);
  if (newDue.length) { notify('Results tomorrow', newDue.map((s) => (bySym[s].name || s)).join(', ') + ' report tomorrow — expect a bigger move than usual.', 'notifyEarnings'); for (const s of newDue) notified['earn:' + s + key] = Date.now(); store.setLocal({ notified }); }
}

// ---------------- Sectors (US sector funds as the market's map) and UK rates ----------------
const SECTORS = { XLK: 'Technology', XLC: 'Communication', XLY: 'Consumer discretionary', XLF: 'Financials', XLI: 'Industrials', XLV: 'Health care', XLE: 'Energy', XLB: 'Materials', XLP: 'Consumer staples', XLU: 'Utilities', XLRE: 'Real estate' };
// Proxy funds whose sector split stands in for index funds held only by name (e.g. Nutmeg statement holdings).
const SECTOR_PROXIES = ['SPY', 'VT', 'QQQ', 'ISF.L'];
async function syncSectors() {
  const syms = [...Object.keys(SECTORS), 'SPY'];
  const res = await pool(syms, 4, (s) => yahoo.chart(s, { range: '2y', interval: '1d' }));
  const M = {};
  res.forEach((ch, k) => { if (ch && ch.bars && ch.bars.length >= 60) M[syms[k]] = { ch, m: sectorsLib.measures(ch.bars.map((b) => b.c)) }; });
  if (!M.SPY) throw new Error('No S&P 500 data for the sector view');
  const prev = store.cache().sectors || {};
  // P/E now, and a daily record of it so each sector can be compared with its own history.
  let pe = {};
  try { const q = await yahoo.quoteBatch(syms); for (const x of syms) { const v = q[x] && (q[x].pe || q[x].fpe); if (v && isFinite(v) && v > 0) pe[x] = Math.round(v * 100) / 100; } } catch (e) { /* no valuation today */ }
  const peHist = { ...(prev.peHist || {}) };
  if (Object.keys(pe).length) { peHist[new Date().toISOString().slice(0, 10)] = pe; const keys = Object.keys(peHist).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete peHist[k]; }
  const histOf = (x) => Object.values(peHist).map((d) => d[x]).filter((v) => isFinite(v));
  // The S&P 500's own sector weights (to compare with yours) and proxy funds' splits, refreshed weekly.
  let weights = prev.weights || null, proxies = prev.proxies || {}, weightsAt = prev.weightsAt || 0;
  if (Date.now() - weightsAt > 7 * 864e5) {
    const got = {};
    for (const x of SECTOR_PROXIES) { try { got[x] = await yahoo.fundSectors(x); } catch (e) { /* keep last */ } }
    if (Object.keys(got).length) { proxies = { ...proxies, ...got }; if (got.SPY) weights = got.SPY.weights; weightsAt = Date.now(); }
  }
  const row = (x) => {
    const { ch, m } = M[x]; const price = ch.price || m.price;
    const d1 = ch.prevClose ? (price / ch.prevClose - 1) * 100 : null;
    return { sym: x, key: sectorsLib.ETF_KEY[x] || null, name: SECTORS[x] || 'S&P 500', price, d1, w1: m.w1, m1: m.m1, m3: m.m3, m6: m.m6, m12: m.m12, m12x1: m.m12x1, vs200: m.vs200, z50: m.z50, rsi: m.rsi, fromHigh: m.fromHigh, spark: ch.bars.slice(-60).map((b) => Math.round(b.c * 100) / 100), marketTime: ch.marketTime };
  };
  const spy = row('SPY');
  const list = Object.keys(SECTORS).filter((x) => M[x]).map((x) => ({ ...row(x), sig: sectorsLib.signal(M[x].m, M.SPY.m, { pe: pe[x], spyPe: pe.SPY, pePct: sectorsLib.percentile(histOf(x), pe[x]) }) }));
  store.setCache({ sectors: { at: Date.now(), list, spy: { ...spy, pe: pe.SPY || null }, weights, weightsAt, proxies, peHist, peDays: Object.keys(peHist).length } });
}
// ---------------- Sector deep-dive (UK, Europe and US companies only) ----------------
const deep = require('./sectordeep');
const DEEP_REGIONS = ['uk', 'eu', 'us'];
// Which sector each company in the universe belongs to (Yahoo's public company profiles), refreshed monthly.
async function buildUniverseSectors(force) {
  const prev = store.cache().univSectors || {};
  const out = { ...prev }; let changed = 0;
  for (const r of DEEP_REGIONS) for (const sym of Object.keys(SECTOR_UNIVERSE[r])) {
    if (!force && out[sym] && (out[sym].sector || Date.now() - out[sym].at < 3 * 864e5) && Date.now() - out[sym].at < 30 * 864e5) continue;
    try { const pr = await yahoo.profile(sym, sym); out[sym] = { sector: (pr && pr.sector) || '', industry: (pr && pr.industry) || '', type: (pr && pr.quoteType) || '', at: Date.now() }; changed++; } catch (e) { /* next time */ }
    await wait(250);
    if (changed && changed % 25 === 0) store.setCache({ univSectors: out });
  }
  if (changed) store.setCache({ univSectors: out });
  return out;
}
async function analyseSector(key) {
  if (!sectorsLib.KEYS[key]) throw new Error('Unknown sector');
  let U = store.cache().univSectors || {};
  const missing = DEEP_REGIONS.reduce((n, r) => n + Object.keys(SECTOR_UNIVERSE[r]).filter((x) => !U[x]).length, 0);
  if (missing) { setStatus('sectorDeep', true, `Finding which sector each company is in (${missing} to check, once only)…`); U = await buildUniverseSectors(false); }
  const members = [];
  for (const r of DEEP_REGIONS) for (const [sym, name] of Object.entries(SECTOR_UNIVERSE[r])) { const u = U[sym]; if (u && !/ETF|MUTUALFUND/i.test(u.type || '') && sectorsLib.keyOfProfileSector(u.sector) === key) members.push({ sym, name, region: r, industry: u.industry }); }
  if (members.length < 3) throw new Error('Not enough companies found for this sector yet — try again in a minute');
  const etfSym = Object.keys(sectorsLib.ETF_KEY).find((x) => sectorsLib.ETF_KEY[x] === key);
  const closesOf = (ch) => ((ch && ch.bars) || []).map((b) => b.c);
  let etf = []; try { etf = closesOf(await yahoo.chart(etfSym, { range: '2y', interval: '1d' })); } catch (e) { /* relative figures blank */ }
  const held = new Set((store.cache().positions || []).map((p) => p.ysym));
  let fundOk = 0, fundFail = 0, done = 0;
  const rows = await pool(members, 3, async (m) => {
    const x = { ...m, held: held.has(m.sym), f: null, t: null, news: [], upside: null };
    try { const ch = await yahoo.chart(m.sym, { range: '2y', interval: '1d' }); x.t = deep.technicals(closesOf(ch), etf); x.currency = ch.currency; x.price = ch.price; x.spark = ch.bars.slice(-60).map((b) => Math.round(b.c * 100) / 100); } catch (e) { /* no price */ }
    if (fundFail < 3 || fundOk > 0) { try { x.f = await yahoo.fundamentals(m.sym); fundOk++; } catch (e) { fundFail++; } }
    if (x.f && x.f.target && x.f.price) x.upside = (x.f.target / x.f.price - 1) * 100;
    try { x.news = (await yahoo.news(m.sym, 6)).filter((n) => Date.now() - n.at < 45 * 864e5).slice(0, 4); } catch (e) { /* none */ }
    if (++done % 5 === 0) setStatus('sectorDeep', true, `Analysing ${sectorsLib.KEYS[key]}… ${done} of ${members.length}`);
    return x;
  });
  // Themes: news on each theme plus market indicators.
  const newsByTheme = {};
  for (const th of deep.THEMES.filter((t) => t.sectors.includes(key) && t.queries)) {
    const all = []; for (const q of th.queries) { try { all.push(...await yahoo.news(q, 12)); } catch (e) { /* skip */ } }
    newsByTheme[th.id] = all;
  }
  const macro = {};
  for (const [k2, sym] of [['y10', '^TNX'], ['y3m', '^IRX'], ['brent', 'BZ=F'], ['copper', 'HG=F'], ['gold', 'GC=F']]) { try { const c = closesOf(await yahoo.chart(sym, { range: '3mo', interval: '1d' })); macro[k2] = c.map((v) => (sym.startsWith('^') && v > 20 ? v / 10 : v)); } catch (e) { /* skip */ } }
  const themes = deep.themeReadings(key, { newsByTheme, headlines: store.cache().news || [], macro, intel: Object.fromEntries((((store.cache().themeIntel || {}).list) || []).map((t) => [t.id, t.news])) });
  const secRow = (((store.cache().sectors || {}).list) || []).find((x) => x.key === key);
  const sig = secRow && secRow.sig;
  const mode = sig && (['Avoid', 'Watch'].includes(sig.stance) || !sig.trendUp) ? 'turnaround' : 'leaders';
  const ranked = deep.rank(rows.filter(Boolean), { mode, themes });
  // Who owns the leaders and what analysts say (top 8 only, to keep it quick). Facts shown alongside, not part of the score.
  if (fundOk) for (const x of ranked.list.slice(0, 8)) { try { x.street = streetSummary(await yahoo.street(x.sym)); } catch (e) { /* not available */ } await wait(150); }
  const result = {
    at: Date.now(), key, name: sectorsLib.KEYS[key], etf: etfSym, mode, sig: sig || null, medians: ranked.medians, count: members.length, fundOk, fundNote: fundOk ? '' : 'Company financials could not be loaded from Yahoo right now — ranked on price trend only',
    themes: themes.map((t) => ({ id: t.id, name: t.name, effect: t.effect, focus: t.focus, detail: t.detail, stories: t.stories })),
    list: ranked.list.map((x) => ({ sym: x.sym, name: x.name, region: x.region, industry: x.industry, held: x.held, currency: x.currency || (x.f && x.f.currency) || '', price: x.price || (x.f && x.f.price), spark: x.spark, f: x.f, t: x.t, news: x.news, upside: x.upside, value: x.value, valueLabel: x.valueLabel, vsMedian: x.vsMedian, quality: x.quality, growth: x.growth, turn: x.turn, momentum: x.momentum, trap: x.trap, themes: x.themes, street: x.street || null, score: x.score, reasons: x.reasons, earningsIn: x.earningsIn, dataCoverage: x.dataCoverage }))
  };
  store.setCache({ sectorDeep: { ...(store.cache().sectorDeep || {}), [key]: result } });
  setStatus('sectorDeep', true, `${result.name}: ${members.length} companies analysed`);
  return result;
}

async function syncRates() {
  const uk = await research.boeRates();
  store.setCache({ rates: { at: Date.now(), uk } });
}

// ---------------- Businesses: sales from each connected shop ----------------
async function syncBusinesses(onlyId) {
  const conns = store.settings().bizConn || {};
  const biz = { ...(store.cache().biz || {}) };
  for (const [id, c] of Object.entries(conns)) {
    if (onlyId && id !== onlyId) continue;
    if (!(store.local().businesses || []).some((b) => b.id === id)) continue;
    const sec = (k) => store.secret(`biz:${id}:${k}`);
    try {
      let r;
      if (c.platform === 'etsy') {
        let tokens = null; try { tokens = JSON.parse(sec('etsyTokens') || 'null'); } catch (e) { tokens = null; }
        r = await shops.etsy({ keystring: sec('etsyKey'), secret: sec('etsySecret'), tokens, shopId: (biz[id] && biz[id].info && biz[id].info.shopId) || null });
        if (r.tokens) store.setSecret(`biz:${id}:etsyTokens`, JSON.stringify(r.tokens));
      } else if (c.platform === 'shopify') r = await shops.shopify({ shop: c.shop, token: sec('shopifyToken'), clientId: sec('shopifyId'), clientSecret: sec('shopifySecret') });
      else if (c.platform === 'gumroad') r = await shops.gumroad({ token: sec('gumroadToken') });
      else if (c.platform === 'stripe') r = await shops.stripe({ key: sec('stripeKey') });
      else continue;
      // Everything in £, at today's rate.
      const sales = r.sales.map((x) => { const per = gbpPer(x.currency) || 1; return { ...x, gbp: x.gross / per, feesGbp: x.fees != null ? x.fees / per : null }; }).sort((a, b) => b.at - a.at).slice(0, 4000);
      const per = gbpPer((r.info && r.info.currency) || (sales[0] && sales[0].currency) || 'GBP') || 1;
      biz[id] = { at: Date.now(), platform: c.platform, sales, feesGbp: r.fees != null ? r.fees / per : null, info: r.info, error: '' };
      setStatus('biz:' + id, true, `${sales.length} sales`);
    } catch (e) {
      biz[id] = { ...(biz[id] || {}), platform: c.platform, error: /401|403|invalid_grant|expired/i.test(e.message) ? e.message + ' — reconnect this shop' : e.message, errAt: Date.now() };
      setStatus('biz:' + id, false, e.message);
    }
  }
  store.setCache({ biz });
}

// ---------------- Gold desk: levels for the day, and this week's big economic releases ----------------
async function syncGold() {
  const d = await yahoo.chart('GC=F', { range: '6mo', interval: '1d' });
  const bars = d.bars.filter((b) => b.h && b.l && b.c);
  if (bars.length < 20) throw new Error('Not enough gold prices');
  let live = null; try { live = await yahoo.intraday('GC=F'); } catch (e) { live = null; }
  // The last bar is today's session while it trades; levels come from the session before it.
  const prev = bars[bars.length - 2], today = bars[bars.length - 1];
  const P = (prev.h + prev.l + prev.c) / 3;
  const atr = setups.atrSeries(bars).filter((x) => x != null).pop();
  const wk = bars.slice(-6, -1);
  store.setCache({ gold: {
    at: Date.now(), price: live ? live.price : today.c, prev: live && live.prev ? live.prev : prev.c, spark: live ? live.spark.slice(-64) : [],
    dayHi: today.h, dayLo: today.l, pdh: prev.h, pdl: prev.l, pdc: prev.c, atr,
    pivots: { R3: prev.h + 2 * (P - prev.l), R2: P + (prev.h - prev.l), R1: 2 * P - prev.l, P, S1: 2 * P - prev.h, S2: P - (prev.h - prev.l), S3: prev.l - 2 * (prev.h - P) },
    wkHi: Math.max(...wk.map((b) => b.h)), wkLo: Math.min(...wk.map((b) => b.l)),
    closes: bars.slice(-90).map((b) => ({ t: b.t, c: b.c }))
  } });
}
const econcal = require('./econcal');
async function syncEconCalendar() {
  // Live week (with forecasts) + next week where available, merged with the official 2027 central-bank and data dates,
  // so the calendar is never empty (e.g. over Christmas and New Year, when the live feed is nearly blank).
  const live = []; const errors = [];
  for (const wk of ['thisweek', 'nextweek']) {
    try {
      const r = await fetch(`https://nfs.faireconomy.media/ff_calendar_${wk}.json`, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 YASH-HQ' } });
      if (!r.ok) throw new Error(`${wk} ${r.status}`);
      const list = await r.json();
      live.push(...(Array.isArray(list) ? list : []).filter((e) => e && (e.impact === 'High' || (e.impact === 'Medium' && ['USD', 'GBP', 'EUR'].includes(e.country))))
        .map((e) => ({ t: Date.parse(e.date), title: String(e.title || '').slice(0, 80), ccy: String(e.country || ''), impact: e.impact, forecast: String(e.forecast || ''), previous: String(e.previous || '') })));
    } catch (e) { if (wk === 'thisweek') errors.push(e.message); }
  }
  const seen = new Set();
  const uniq = live.filter((e) => isFinite(e.t) && !seen.has(e.t + e.title) && seen.add(e.t + e.title));
  const events = econcal.merge(uniq, econcal.fixedEvents(), Date.now(), 75);
  store.setCache({ econ: { at: Date.now(), events, liveOk: !errors.length, live: uniq.length } });
  setStatus('econ', true, errors.length ? `Official dates only (live calendar unavailable: ${errors[0]})` : `${uniq.length} live releases + official central bank and data dates`);
}

// UK tax year (6 April to 5 April) containing time t.
function taxYearStart(t = Date.now()) { const d = new Date(t); const y = d.getMonth() > 3 || (d.getMonth() === 3 && d.getDate() >= 6) ? d.getFullYear() : d.getFullYear() - 1; return new Date(y, 3, 6).getTime(); }
const SHELTERED = /isa|sipp|pension|lifetime|junior/i;
// Dividends received and, for accounts outside ISAs and pensions, realised gains in this tax year.
function buildIncomeTax() {
  const c = store.cache();
  const t0 = taxYearStart(), y0 = Date.now() - 365 * 86400000;
  const nameOf = {}; for (const p of c.positions || []) nameOf[p.acct + '|' + p.ticker] = p.name;
  const accts = {};
  const label = (a) => (a.t212 ? `Trading 212 · ${a.type}` : `${a.name} · ${a.type}`);
  for (const a of c.accounts || []) if (a.t212 || a.snap) accts[a.id] = { id: a.id, label: label(a), logo: a.logo, taxable: !SHELTERED.test(`${a.type} ${a.name}`), realised: 0, realisedKnown: true, sales: 0, dividends: 0, dividendsTY: 0 };
  const divs = [];
  for (const [id, h] of Object.entries(c.t212hist || {})) {
    for (const d of h.dividends || []) { divs.push({ at: d.at, acct: id, ticker: d.ticker, name: nameOf[id + '|' + d.ticker] || d.ticker, gbp: Number(d.amount) || 0 }); }
    const A = accts[id]; if (!A) continue;
    for (const f of h.fills || []) if (f.side === 'SELL' && f.at >= t0 && (!f.kind || f.kind === 'TRADE')) { A.sales += f.net || 0; if (f.realised == null) A.realisedKnown = false; else A.realised += f.realised; }
  }
  for (const [id, h] of Object.entries(c.snaphist || {})) {
    const A = accts[id];
    const pool = {}; // average-cost pool per holding, built from the history we have
    for (const x of h.acts || []) {
      const r = gbpPer(x.ccy || 'USD', x.at); if (!r) continue;
      const amt = Math.abs(x.amount || 0) / r;
      if (x.type === 'DIVIDEND' && x.amount > 0) divs.push({ at: x.at, acct: id, ticker: x.ticker, name: x.name || nameOf[id + '|' + x.ticker] || x.ticker, gbp: amt });
      if (!x.ticker || !x.units) continue;
      const P = pool[x.ticker] = pool[x.ticker] || { q: 0, cost: 0 };
      if (x.type === 'BUY' || x.type === 'REI') { P.q += Math.abs(x.units); P.cost += amt || Math.abs(x.units * x.price) / r; }
      else if (x.type === 'SELL' && A) {
        const q = Math.abs(x.units);
        if (x.at >= t0) { A.sales += amt; if (P.q + 1e-9 >= q && P.q > 0) A.realised += amt - P.cost * q / P.q; else A.realisedKnown = false; }
        if (P.q > 0) { const k = Math.min(1, q / P.q); P.cost -= P.cost * k; P.q = Math.max(0, P.q - q); }
      }
    }
  }
  divs.sort((a, b) => b.at - a.at);
  for (const d of divs) { const A = accts[d.acct]; if (!A) continue; if (d.at >= y0) A.dividends += d.gbp; if (d.at >= t0) A.dividendsTY += d.gbp; }
  const list = Object.values(accts);
  const taxable = list.filter((a) => a.taxable);
  store.setCache({ incomeTax: {
    taxYearStart: t0, dividends: divs.filter((d) => d.at >= Date.now() - 400 * 86400000).slice(0, 300), accounts: list,
    totals: { dividends12m: list.reduce((s, a) => s + a.dividends, 0), dividendsTY: list.reduce((s, a) => s + a.dividendsTY, 0), taxableDividendsTY: taxable.reduce((s, a) => s + a.dividendsTY, 0), realisedTY: taxable.reduce((s, a) => s + a.realised, 0), realisedKnown: taxable.every((a) => a.realisedKnown), salesTY: taxable.reduce((s, a) => s + a.sales, 0) }
  } });
}

// Your latest trades across Trading 212 and SnapTrade brokers, newest first.
function buildRecent() {
  const c = store.cache();
  const label = {}; for (const a of c.accounts || []) label[a.id] = { name: a.t212 ? `Trading 212 · ${a.type}` : `${a.name} · ${a.type}`, logo: a.logo };
  const out = [];
  for (const [acct, h] of Object.entries(c.t212hist || {})) for (const f of h.fills || []) if (!f.kind || f.kind === 'TRADE') out.push({ at: f.at, acct, ticker: f.ticker, isin: f.isin, name: f.name || f.ticker, ysym: ysymFor(f), side: f.side, qty: f.qty, price: f.price, gbp: f.net, ccy: f.ccy });
  for (const [acct, h] of Object.entries(c.snaphist || {})) for (const x of h.acts || []) if ((x.type === 'BUY' || x.type === 'SELL') && x.ticker && x.units) {
    const r = gbpPer(x.ccy || 'USD', x.at);
    out.push({ at: x.at, acct, ticker: x.ticker, isin: '', name: x.name || x.ticker, ysym: x.ysymHint, side: x.type, qty: Math.abs(x.units), price: x.price, gbp: r && x.amount ? Math.abs(x.amount) / r : null, ccy: x.ccy });
  }
  out.sort((a, b) => b.at - a.at);
  store.setCache({ recent: out.slice(0, 40).map((x) => ({ ...x, acctLabel: (label[x.acct] || {}).name || '', logo: (label[x.acct] || {}).logo || '' })) });
}

const MONITOR = ['^FTSE', '^FTMC', '^GSPC', '^IXIC', '^DJI', '^GDAXI', '^FCHI', '^STOXX50E', '^NSEI', '^BSESN', '^N225', '^HSI', '000001.SS', '^AXJO', '^GSPTSE', '^BVSP', 'GC=F', 'SI=F', 'BZ=F', 'BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD', 'GBPUSD=X', 'GBPEUR=X', 'GBPINR=X', '^TNX', '^VIX', '^IRX', '^FVX', '^TYX', 'DX-Y.NYB', '^SSMI', '^IBEX', '^KS11', '^AEX'];

// Every symbol we need: holdings (including ones sold in the last year), S&P 500 and currency rates.
function neededSymbols() {
  const pos = [...(store.cache().positions || []), ...(store.cache().familyPositions || [])];
  const hist = store.cache().t212hist || {};
  const fills = Object.values(hist).flatMap((h) => h.fills || []);
  const snapActs = Object.values(store.cache().snaphist || {}).flatMap((h) => h.acts || []).filter((x) => x.ysymHint && x.at > Date.now() - 400 * 86400000);
  const stmt = statementSymbols();
  const hold = [...pos.map((p) => p.ysym || ysymFor(p)), ...fills.map((f) => ysymFor(f)), ...snapActs.map((x) => x.ysymHint), ...stmt].filter(Boolean);
  const ccys = new Set(['USD', 'EUR']);
  for (const x of [...pos, ...fills]) { const c = String(x.ccy || '').toUpperCase(); if (c && c !== 'GBP' && c !== 'GBX') ccys.add(c); }
  for (const p of Object.values(store.cache().prices || {})) { const c = String(p.currency || ''); if (c && !/^GB[Pp]$|^GBX$/i.test(c)) ccys.add(c.toUpperCase()); }
  const recent = (store.cache().recent || []).slice(0, 12).map((x) => x.ysym).filter(Boolean);
  const tracked = trackedOpen();
  for (const t of tracked) { const c = String(t.currency || '').toUpperCase(); if (c && !/^GB[PX]$/.test(c)) ccys.add(c); }
  return { hold: Array.from(new Set(hold)), live: Array.from(new Set([...pos.map((p) => p.ysym || ysymFor(p)), ...recent, ...tracked.map((t) => t.sym), ...stmt].filter(Boolean))), fx: [...ccys].map((c) => `GBP${c}=X`), watch: (store.settings().watchlist || []).slice(0, 8) };
}

async function syncQuotes() {
  const { watch, live, fx } = neededSymbols();
  const quotes = { ...store.cache().quotes };
  let ok = 0, err = '';
  for (const s of Array.from(new Set([...MONITOR, ...watch, ...live, ...fx]))) {
    try { const q = await yahoo.quote(s); quotes[s] = { ...q, name: yahoo.NAMES[s] || q.name }; ok++; } catch (e) { err = e.message; }
    await wait(200);
  }
  store.setCache({ quotes });
  setStatus('market', ok > 0, ok ? `${ok} prices` : err);
  applyImports();
  computePerf();
  try { checkTracked(); } catch (e) { /* ignore */ }
}

// Daily price history (2 years) for holdings, the S&P 500 and FX, refreshed every few hours.
async function syncHistory(force = false) {
  const { hold, fx } = neededSymbols();
  const prices = { ...(store.cache().prices || {}) };
  const want = Array.from(new Set([...hold, ...fx, ...Object.keys(BENCHMARKS)]));
  const failed = [];
  for (const s of want) {
    const have = prices[s];
    if (!force && have && Date.now() - have.at < 3 * 3600000) continue;
    try {
      const c = await yahoo.chart(s, { range: '2y', interval: '1d' });
      prices[s] = { at: Date.now(), currency: c.currency, name: c.name, bars: c.bars.map((b) => ({ t: b.t, c: Math.round(b.c * 10000) / 10000 })) };
    } catch (e) { failed.push(s); }
    await wait(250);
  }
  for (const k of Object.keys(prices)) if (!want.includes(k) && Date.now() - prices[k].at > 7 * 86400000) delete prices[k];
  store.setCache({ prices });
  computePerf();
  if (want.length) setStatus('history', failed.length < want.length, failed.length ? `No price history for ${failed.join(', ')}` : `${want.length} price histories`);
}

// Trading 212 trade, dividend and deposit history — the basis of correct gains.
async function syncTrades() {
  const accts = (store.settings().t212Accounts || []).filter((a) => store.secret('t212Key:' + a.id));
  const all = { ...(store.cache().t212hist || {}) };
  for (const a of accts) {
    const id = 't212:' + a.id;
    try {
      setStatus('trades:' + a.id, true, 'Downloading trade history…'); emit({});
      all[id] = await finance.trading212History({ key: store.secret('t212Key:' + a.id), secret: store.secret('t212Secret:' + a.id), known: all[id] || {}, onProgress: (n) => { if (n % 5 === 0) { setStatus('trades:' + a.id, true, `Downloading trade history… page ${n}`); emit({}); } } });
      store.setCache({ t212hist: all });
      setStatus('trades:' + a.id, true, `${all[id].fills.length} trades · ${all[id].deposits.length} deposits`);
    } catch (e) { setStatus('trades:' + a.id, false, e.message); }
  }
  if (snapCfg()) {
    const snapAll = { ...(store.cache().snaphist || {}) };
    for (const a of (store.cache().accounts || []).filter((x) => x.snap && !x.stale)) {
      try {
        const known = snapAll[a.id] || { acts: [] };
        const last = known.acts.reduce((m, x) => Math.max(m, x.at), 0);
        const start = last ? new Date(last - 10 * 86400000).toISOString().slice(0, 10) : '';
        const acts = await snap.activities(snapCfg(), a.snap, start);
        const m = new Map(known.acts.map((x) => [x.id, x])); for (const x of acts) m.set(x.id, x);
        snapAll[a.id] = { at: Date.now(), acts: [...m.values()].sort((x, y) => x.at - y.at) };
        store.setCache({ snaphist: snapAll });
        setStatus('trades:' + a.id, true, `${snapAll[a.id].acts.length} transactions`);
      } catch (e) { setStatus('trades:' + a.id, false, e.message); }
    }
  }
  // Price history for anything you sold in the last year (needed to value past holdings).
  await guarded('hist', () => syncHistory(false));
  computePerf();
}

// SnapTrade transactions → trades, dividends and deposits in pounds (at that day's exchange rate).
function snapHistory(a, c) {
  const h = (c.snaphist || {})[a.id];
  if (!h) return {};
  const posBy = {}; for (const p of c.positions || []) if (p.acct === a.id) posBy[p.ticker] = p;
  const fills = [], dividends = [], deposits = [];
  for (const x of h.acts) {
    if (x.coinDenominated) continue;
    const r = gbpPer(x.ccy || 'USD', x.at); if (!r) continue;
    const gbpAmt = (v) => Math.abs(v || 0) / r;
    const ysym = (posBy[x.ticker] && posBy[x.ticker].ysym) || x.ysymHint || null;
    const t = x.type;
    if ((t === 'BUY' || t === 'REI' || t === 'SELL') && x.ticker && x.units) {
      const net = x.amount ? gbpAmt(x.amount) : gbpAmt(x.units * x.price);
      fills.push({ id: x.id, ticker: x.ticker, isin: '', ysym, side: t === 'SELL' || x.units < 0 ? 'SELL' : 'BUY', qty: Math.abs(x.units), net, at: x.at });
    } else if (t === 'STOCK_DIVIDEND' && x.ticker && x.units) {
      fills.push({ id: x.id, ticker: x.ticker, isin: '', ysym, side: 'BUY', qty: Math.abs(x.units), net: 0, kind: 'STOCK_DISTRIBUTION', at: x.at });
    } else if (t === 'SPLIT' && x.ticker && x.units) {
      // Price history is split-adjusted, so the engine restates earlier quantities instead of counting new shares.
      fills.push({ id: x.id, ticker: x.ticker, isin: '', ysym, side: x.units < 0 ? 'SELL' : 'BUY', qty: Math.abs(x.units), net: 0, kind: 'STOCK_SPLIT', at: x.at });
    } else if ((t === 'TRANSFER' || t === 'RECEIVE' || t === 'DELIVERY' || t === 'EXTERNAL_ASSET_TRANSFER_IN' || t === 'EXTERNAL_ASSET_TRANSFER_OUT') && x.ticker && x.units) {
      // Shares moved in or out (e.g. an ISA transfer): treat as bought/sold at market value, funded by a deposit.
      const v = gbpAmt(x.units * x.price); if (!v) continue;
      const out = x.units < 0 || t === 'EXTERNAL_ASSET_TRANSFER_OUT';
      fills.push({ id: x.id, ticker: x.ticker, isin: '', ysym, side: out ? 'SELL' : 'BUY', qty: Math.abs(x.units), net: v, at: x.at });
      deposits.push({ ref: x.id, amt: out ? -v : v, at: x.at });
    } else if (t === 'DIVIDEND' || t === 'INTEREST' || t === 'SUBSTITUTE_DIVIDEND' || t === 'CAPITAL_GAINS_LONG' || t === 'CAPITAL_GAINS_SHORT') {
      if (x.amount) dividends.push({ ref: x.id, ticker: t === 'INTEREST' ? '' : x.ticker, amount: (x.amount > 0 ? 1 : -1) * gbpAmt(x.amount), at: x.at });
    } else if (t === 'CONTRIBUTION' || t === 'DEPOSIT') {
      deposits.push({ ref: x.id, amt: gbpAmt(x.amount), at: x.at });
    } else if (t === 'WITHDRAWAL') {
      deposits.push({ ref: x.id, amt: -gbpAmt(x.amount), at: x.at });
    } else if (t === 'TRANSFER' && x.amount) {
      deposits.push({ ref: x.id, amt: (x.amount > 0 ? 1 : -1) * gbpAmt(x.amount), at: x.at });
    }
  }
  return { at: h.at, fills, dividends, deposits };
}

function computePerf() {
  const c = store.cache();
  const prices = c.prices || {};
  const spx = prices['^GSPC'] && prices['^GSPC'].bars;
  if (!spx) return;
  const hist = c.t212hist || {};
  const imps = store.local().imports || {};
  const all = (c.accounts || []).filter((a) => (a.t212 || a.snap || a.csv) && !a.stale).map((a) => {
    const h = a.snap ? snapHistory(a, c) : a.csv ? (imps[a.csv] || {}) : (hist[a.id] || {});
    return {
      id: a.id, totalValue: a.totalValue || a.bal, unrealised: a.pl, realised: a.realized, cost: a.cost,
      positions: [...(c.positions || []), ...(c.familyPositions || [])].filter((p) => p.acct === a.id).map((p) => ({ ...p, ysym: p.ysym || ysymFor(p) })),
      fills: (h.fills || []).map((f) => ({ ...f, ysym: f.ysym || (a.csv ? imports.ysymOf(f) : null) || ysymFor(f) })), dividends: h.dividends || [], interest: [...(h.interest || []), ...(h.fees || [])], deposits: h.deposits || [],
      family: !!a.excludeNW
    };
  });
  // Family accounts (Mum's SIPP) get their own figures and stay out of your totals.
  const accounts = all.filter((a) => !a.family), family = all.filter((a) => a.family);
  if (!accounts.length && !family.length) { store.setCache({ perf: null }); return; }
  const fxFor = (ccy) => { const k = `GBP${ccy}=X`; return prices[k] ? prices[k].bars : null; };
  const benchmarks = {};
  for (const [sym, name] of Object.entries(BENCHMARKS)) {
    const b = prices[sym]; if (!b || !b.bars) continue;
    const cur = String(b.currency || '');
    benchmarks[sym] = { name, bars: b.bars, fx: /^GB[Pp]$|^GBX$/i.test(cur) || !cur ? null : fxFor(cur.toUpperCase()) };
  }
  const r = accounts.length ? perf.compute({ accounts, prices, fxFor, spx, quotes: c.quotes || {}, benchmarks }) : { groups: {}, spx: {}, holdings: {}, contrib: {}, series: [], benchSeries: {}, bench: {}, monthly: [], checks: {}, starts: {}, method: 'trades' };
  if (family.length) {
    // Accounts you manage for someone else: all of them together, and each on its own, with the same benchmarks as yours.
    const slim = (x) => ({ groups: { all: x.groups.all }, spx: x.spx, spxSince: x.spxSince, bench: x.bench, series: x.series, benchSeries: x.benchSeries, monthly: x.monthly, contrib: x.contrib, checks: x.checks, unpriced: x.unpriced });
    const f = perf.compute({ accounts: family, prices, fxFor, spx, quotes: c.quotes || {}, benchmarks });
    for (const a of family) r.groups[a.id] = f.groups[a.id];
    r.familyHoldings = f.holdings; r.familyContrib = f.contrib;
    r.managed = { all: slim(f) };
    if (family.length > 1) for (const a of family) { try { r.managed[a.id] = slim(perf.compute({ accounts: [a], prices, fxFor, spx, quotes: c.quotes || {}, benchmarks })); } catch (e) { /* that account alone */ } }
    else r.managed[family[0].id] = r.managed.all;
  }
  r.historyReady = accounts.every((a) => a.id.startsWith('csv:') || (hist[a.id] && hist[a.id].at) || ((c.snaphist || {})[a.id] && c.snaphist[a.id].at));
  if (store.settings().investingSince) { const t = new Date(store.settings().investingSince).getTime(); const p0 = perf.closeAt(spx, t); if (p0) { r.spx.all = (spx[spx.length - 1].c / p0 - 1) * 100; r.spxSince = t; } }
  store.setCache({ perf: r });
  try { buildRecent(); } catch (e) { /* recent trades are optional */ }
  try { buildIncomeTax(); } catch (e) { /* the income & tax view is optional */ }
}

async function getSeries(symbol) {
  const cached = (store.cache().series || {})[symbol];
  if (cached && Date.now() - cached.at < 3 * 3600000) return cached.bars;
  const c = await yahoo.chart(symbol, { range: '6mo', interval: '1d' });
  const bars = c.bars.map((b) => ({ t: new Date(b.t).toISOString().slice(0, 10), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
  store.setCache({ series: { ...store.cache().series, [symbol]: { at: Date.now(), bars } } });
  return bars;
}

// What each holding is (ETF, sector, industry) — fetched once a month per holding, used for themes.
async function syncProfiles() {
  const profiles = { ...(store.cache().profiles || {}) };
  let changed = 0;
  const fills = Object.values(store.cache().t212hist || {}).flatMap((h) => h.fills || []);
  const seen = new Set();
  for (const p of [...(store.cache().positions || []), ...fills]) {
    const id = p.isin || p.ysym || p.ticker;
    if (seen.has(id)) continue; seen.add(id);
    if (!id || (profiles[id] && Date.now() - profiles[id].at < 30 * 86400000)) continue;
    try {
      let r = p.isin ? await yahoo.profile(p.isin, p.ysym) : null;
      if (!r && p.ysym) r = await yahoo.profile(p.ysym, p.ysym);
      profiles[id] = { ...(r || {}), at: Date.now() }; changed++;
    } catch (e) { /* try again next time */ }
    await wait(400);
  }
  if (changed) store.setCache({ profiles });
}

// ---------------- News (FT, BBC and your own feeds) ----------------
async function syncNews() {
  const feeds = (store.settings().newsFeeds || []).filter((f) => f.on && f.url);
  if (!feeds.length) { store.setCache({ news: [] }); return; }
  const all = []; let ok = 0;
  for (const f of feeds) { try { all.push(...await news.fetchFeed(f.url, f.name)); ok++; } catch (e) { /* skip one bad feed */ } }
  const seen = new Set();
  const items = all.filter((x) => { if (seen.has(x.title)) return false; seen.add(x.title); return true; }).sort((a, b) => b.at - a.at).slice(0, 60);
  store.setCache({ news: items });
  setStatus('news', ok > 0, `${items.length} headlines from ${ok} feed${ok === 1 ? '' : 's'}`);
}

// ---------------- Claude briefing (max once a day automatically) ----------------
function aiUsage() {
  const month = dayKey().slice(0, 7);
  let u = store.local().aiUsage;
  if (!u || u.month !== month) { u = { month, calls: 0, inTok: 0, outTok: 0, costUSD: 0 }; store.setLocal({ aiUsage: u }); }
  return u;
}

function briefingFacts() {
  const s = store.settings();
  const c = store.cache();
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today = (c.events || []).filter((e) => e.start >= start && e.start < start + 86400000 && !e.allDay);
  const clash = today.filter((a) => today.some((b) => a !== b && a.start < b.end && b.start < a.end)).map((e) => e.title);
  const hist = store.local().history || [];
  const prev = hist.length > 1 ? hist[hist.length - 2].v : null;
  const nw = netWorth();
  return {
    name: s.name, date: now.toDateString(),
    netWorthGBP: Math.round(nw), changeSinceLastSnapshotGBP: prev ? Math.round(nw - prev) : null,
    events: today.map((e) => ({ time: new Date(e.start).toTimeString().slice(0, 5), title: e.title, important: !!e.important })),
    clashes: clash,
    unreadEmails: (c.mail || []).slice(0, 6).map((m) => ({ from: m.from, subject: m.subject, important: m.important })),
    openTasks: (store.local().tasks || []).filter((t) => !t.done).map((t) => t.t).slice(0, 6),
    markets: Object.values(c.quotes || {}).map((q) => ({ name: q.name || q.symbol, changePct: Math.round(q.changePct * 100) / 100 })),
    investmentsVsSP500: c.perf && c.perf.groups && c.perf.groups.all ? Object.fromEntries(['d1', 'w1', 'm1', 'ytd'].map((k) => [k, { you: c.perf.groups.all[k] ? Math.round(c.perf.groups.all[k].pct * 10) / 10 : null, sp500: c.perf.spx && c.perf.spx[k] != null ? Math.round(c.perf.spx[k] * 10) / 10 : null }])) : null,
    focusSessionsYesterday: Number((store.local().focusLog || {})[dayKey(new Date(Date.now() - 86400000))] || 0),
    headlines: (c.news || []).slice(0, 5).map((n) => n.title),
    isaAllowanceLeftGBP: Math.max(0, 20000 - Number(store.local().allowances.isaUsed || 0))
  };
}

async function makeBriefing({ manual = false } = {}) {
  const s = store.settings();
  const key = store.secret('anthropicKey');
  const u = aiUsage();
  const b = store.cache().briefing;
  const today = dayKey();
  if (!s.aiEnabled || !key) throw new Error('Daily briefing is off or no Anthropic API key is set');
  if (u.costUSD >= Number(s.aiMonthlyCapUSD || 0)) throw new Error(`Monthly AI cap of $${s.aiMonthlyCapUSD} reached`);
  if (b && b.day === today && (b.count || 1) >= (manual ? 3 : 1)) throw new Error(manual ? 'Already regenerated 3 times today' : 'Briefing already made today');
  const r = await claude.briefing({ key, model: s.aiModel, facts: briefingFacts() });
  const cost = (r.inTok * Number(s.aiPriceInPerMTok) + r.outTok * Number(s.aiPriceOutPerMTok)) / 1e6;
  store.setLocal({ aiUsage: { ...u, calls: u.calls + 1, inTok: u.inTok + r.inTok, outTok: u.outTok + r.outTok, costUSD: u.costUSD + cost } });
  store.setCache({ briefing: { day: today, at: Date.now(), text: r.text, count: b && b.day === today ? (b.count || 1) + 1 : 1 } });
  setStatus('claude', true, `${r.inTok + r.outTok} tokens`);
  return store.cache().briefing;
}

async function maybeBriefing() {
  const s = store.settings();
  const b = store.cache().briefing;
  if (!s.aiEnabled || !store.secret('anthropicKey') || (b && b.day === dayKey())) return;
  const [hh, mm] = String(s.briefingTime || '07:00').split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < hh * 60 + (mm || 0)) return;
  try { await makeBriefing(); } catch (e) { setStatus('claude', false, e.message); }
}

// ---------------- Reminders ----------------
function notify(title, body, kind) {
  const s = store.settings();
  if (!s.notifications || (kind && s[kind] === false) || !Notification.isSupported()) return;
  try { new Notification({ title, body: String(body).slice(0, 250) }).show(); } catch (e) { /* ignore */ }
}
function notifyUpcoming() {
  if (!store.settings().notifications || !Notification.isSupported()) return;
  const now = Date.now();
  const notified = { ...store.local().notified };
  for (const e of store.cache().events || []) {
    if (e.allDay || notified[e.id]) continue;
    const mins = (e.start - now) / 60000;
    if (mins > 0 && mins <= 10) {
      new Notification({ title: e.title, body: `Starts at ${new Date(e.start).toTimeString().slice(0, 5)}${e.loc ? ' · ' + e.loc : ''}`, silent: false }).show();
      notified[e.id] = now;
    }
  }
  for (const k of Object.keys(notified)) if (now - notified[k] > 2 * 86400000) delete notified[k];
  store.setLocal({ notified });
}

// ---------------- Scheduler ----------------
async function tick(force = false) {
  const now = Date.now();
  const mins = Number(store.settings().syncMinutes || 15);
  const jobs = [];
  if (force || now - last.quotes > 5 * 60000) { last.quotes = now; jobs.push(guarded('quotes', syncQuotes)); }
  if (force || now - last.news > 30 * 60000) { last.news = now; jobs.push(guarded('news', syncNews)); }
  if (force || now - last.cal > mins * 60000) { last.cal = now; jobs.push(guarded('cal', syncCalendars)); }
  if (force || now - last.fin > 30 * 60000) { last.fin = now; jobs.push(guarded('fin', syncFinance)); }
  if (force || now - last.movers > 10 * 60000) { last.movers = now; jobs.push(guarded('movers', syncMovers)); }
  if (force || now - (last.crypto || 0) > 10 * 60000) { last.crypto = now; jobs.push(guarded('crypto', syncCrypto)); }
  if (force || now - (last.recap || 0) > 30 * 60000) { last.recap = now; jobs.push(guarded('recap', syncRecap)); }
  if (force || now - last.gold > 10 * 60000) { last.gold = now; jobs.push(guarded('gold', syncGold)); }
  if (force || now - last.econ > 3 * 3600000) { last.econ = now; jobs.push(guarded('econ', syncEconCalendar)); }
  if (force || now - (last.sectors || 0) > 30 * 60000) { last.sectors = now; jobs.push(guarded('sectors', syncSectors)); }
  if (force || now - (last.rates || 0) > 6 * 3600000) { last.rates = now; jobs.push(guarded('rates', syncRates)); }
  if (!last.univ && Object.keys(store.cache().univSectors || {}).length < 450) { last.univ = now; buildUniverseSectors(false).catch(() => {}); }
  if (Object.keys(store.settings().bizConn || {}).length && (force || now - last.biz > 60 * 60000)) { last.biz = now; jobs.push(guarded('biz', () => syncBusinesses())); }
  if (jobs.length) {
    emit({ syncing: true });
    await Promise.allSettled(jobs);
    if (force || now - last.trades > 6 * 3600000) { last.trades = now; guarded('trades', syncTrades).catch(() => {}).then(() => emit({})); } // runs alongside — the first download can take a few minutes
    if (now - last.setups > 12 * 3600000 && (!store.cache().setups || now - store.cache().setups.at > 12 * 3600000)) { last.setups = now; guarded('setups', syncSetups).catch(() => {}).then(() => emit({})); }
    if (now - (last.themes || 0) > 6 * 3600000 && (!store.cache().themeIntel || now - store.cache().themeIntel.at > 6 * 3600000)) { last.themes = now; guarded('themes', () => syncThemes()).catch(() => {}).then(() => emit({})); }
    if (now - (last.research || 0) > 12 * 3600000) { last.research = now; guarded('research', syncResearch).catch(() => {}).then(() => emit({})); }
    if (force || now - last.hist > 60 * 60000) { last.hist = now; await guarded('profiles', syncProfiles); await guarded('hist', () => syncHistory(false)); }
    store.setCache({ lastSync: Date.now() });
  }
  notifyUpcoming();
  await maybeBriefing();
  emit({ syncing: false });
}

function start(onUpdate) {
  emit = onUpdate;
  spotify.setRefreshListener((t) => store.setSecret('spotifyRefresh', t));
  setTimeout(() => tick(true), 1500);
  timer = setInterval(() => tick(false), 60000);
}

// ---------- One stock's full research: owners, insiders, analysts, forecasts and data-based price ranges ----------
const proj = require('./projection');
function streetSummary(st) {
  if (!st) return null;
  return { instPct: st.instPct, insiderPct: st.insiderPct, adding: st.holdersAdding, cutting: st.holdersCutting, insiderNet: st.insiderNet, ratings: st.ratings,
    top: (st.institutions || []).slice(0, 3).map((h) => ({ name: h.name, pct: h.pct, change: h.change })), up30: (st.estimates || []).reduce((a, e) => a + (e.up30 || 0), 0), down30: (st.estimates || []).reduce((a, e) => a + (e.down30 || 0), 0) };
}
async function stockResearch(sym, force = false) {
  sym = String(sym || '').trim(); if (!/^[\w.^=&-]{1,20}$/.test(sym)) throw new Error('Bad symbol');
  const all = { ...(store.cache().stockInfo || {}) };
  const have = all[sym];
  if (!force && have && Date.now() - have.at < 12 * 3600e3) return have;
  const out = { sym, at: Date.now(), errors: [] };
  try { out.street = await yahoo.street(sym); } catch (e) { out.errors.push('Ownership and analyst detail: ' + e.message); }
  try { out.f = await yahoo.fundamentals(sym); } catch (e) { out.errors.push('Financial figures: ' + e.message); }
  let closes = [];
  try { const ch = await yahoo.chart(sym, { range: '5y', interval: '1d' }); closes = ch.bars.map((b) => b.c).filter((v) => v > 0); out.currency = ch.currency; out.price = ch.price; out.flow = TI.flowStats(ch.bars.slice(-300)); } catch (e) { out.errors.push('Price history: ' + e.message); }
  out.proj = {};
  for (const d of [5, 10, 20, 40, 63, 126, 252]) out.proj[d] = proj.project(closes, out.f, { days: d, price: out.price || (out.f && out.f.price) });
  out.years = closes.length / 252;
  const keep = Object.entries({ ...all, [sym]: out }).sort((a, b) => b[1].at - a[1].at).slice(0, 80);
  store.setCache({ stockInfo: Object.fromEntries(keep) });
  return out;
}

// Trades the user told us they placed: live prices come through syncQuotes; alert once per event.
function trackedOpen() { return (store.local().tracked || []).filter((t) => !t.closed && t.sym); }
function checkTracked() {
  const q = store.cache().quotes || {};
  const sent = { ...(store.cache().trackedAlerts || {}) };
  let changed = false;
  for (const t of trackedOpen()) {
    const p = q[t.sym] && q[t.sym].price; if (!p) continue;
    const e = (((store.cache().research || {}).bySym || {})[t.sym] || {}).earnings;
    const st = proj.trackStatus({ ...t, earnings: e || t.earnings }, p);
    for (const f of st.flags) {
      const key = t.id + ':' + f; if (sent[key]) continue;
      const msg = { target: `reached your target (${st.pnlPct >= 0 ? '+' : ''}${st.pnlPct.toFixed(1)}%)`, stop: `hit your stop (${st.pnlPct.toFixed(1)}%)`, review: 'fell below its review level', time: 'is past your planned holding time', results: `reports results in ${st.resultsIn} day${st.resultsIn === 1 ? '' : 's'}` }[f];
      if (msg) notify(`${t.name || t.sym} ${msg}`, 'Open YASH HQ → Tracked trades to review it.', 'notifySetups');
      sent[key] = Date.now(); changed = true;
    }
  }
  if (changed) store.setCache({ trackedAlerts: sent });
}

// ---------- Theme intelligence: many news sources + volume/money flow + big-investor filings, per theme ----------
const TI = require('./themeintel');
function nameOf(sym) { for (const r of ['uk', 'eu', 'us']) { const n = SECTOR_UNIVERSE[r][sym]; if (n) return { name: n, region: r }; } return { name: TI.EXTRA_NAMES[sym] || sym, region: regionOf(sym) }; }
async function syncThemes({ withHolders = null } = {}) {
  const started = Date.now();
  setStatus('themes', true, 'Reading news from GOV.UK, FT, Sky, BBC, Reuters, Bloomberg and more…');
  // 1. News.
  const general = [];
  await pool(TI.FEEDS, 3, async (f) => { try { const items = await news.fetchFeed(f.url, f.name); for (const x of items) { if (!x.publisher) x.publisher = f.name.split(' · ')[0]; general.push(x); } } catch (e) { /* one feed down */ } });
  const mine = (store.cache().news || []).map((x) => ({ ...x, publisher: x.publisher || String(x.source || '').split(' · ')[0] }));
  const gov = {};
  const orgs = [...new Set(TI.THEMES.flatMap((t) => t.gov || []))];
  await pool(orgs, 3, async (org) => { try { gov[org] = (await news.fetchFeed(TI.govFeed(org).url, 'GOV.UK')).map((x) => ({ ...x, publisher: 'GOV.UK', official: true })); } catch (e) { gov[org] = []; } });
  const byQuery = {};
  const qs = [...new Set(TI.THEMES.flatMap((t) => t.queries))];
  let gOk = 0;
  await pool(qs, 3, async (q) => { try { byQuery[q] = await news.fetchFeed(TI.googleNewsUrl(q), 'Google News'); gOk++; } catch (e) { try { byQuery[q] = (await yahoo.news(q, 15)).map((x) => ({ ...x, publisher: x.source })); } catch (e2) { byQuery[q] = []; } } await wait(250); });
  // 2. Prices, volume and money flow for every theme stock and fund, against world shares.
  const syms = [...new Set([TI.BENCH, ...TI.THEMES.flatMap((t) => [...t.basket, ...t.etfs])])];
  const flow = {};
  await pool(syms, 4, async (s) => { try { const ch = await yahoo.chart(s, { range: '1y', interval: '1d' }); flow[s] = TI.flowStats(ch.bars); if (flow[s]) flow[s].currency = ch.currency; } catch (e) { /* skip */ } await wait(120); });
  // 3. Big investors, insiders and analyst revisions (quarterly filings: refreshed weekly, top 8 of each theme).
  const SC = { ...(store.cache().themeStreet || {}) };
  const need = [...new Set(TI.THEMES.flatMap((t) => t.basket.slice(0, 8)))].filter((s) => withHolders || !SC[s] || Date.now() - SC[s].at > 7 * 864e5);
  if (need.length) setStatus('themes', true, `Checking big-investor filings for ${need.length} theme companies…`);
  await pool(need, 3, async (s) => { try { SC[s] = { at: Date.now(), st: await yahoo.street(s) }; } catch (e) { if (!SC[s]) SC[s] = { at: Date.now() - 6 * 864e5, st: null }; } await wait(150); });
  store.setCache({ themeStreet: SC });
  // 4. Put it together.
  const bench = flow[TI.BENCH] || null;
  const list = TI.THEMES.map((t) => {
    const stories = [...general, ...mine, ...(t.gov || []).flatMap((o) => gov[o] || []), ...t.queries.flatMap((q) => byQuery[q] || [])];
    const N = TI.scoreNews(t, stories);
    const streets = Object.fromEntries(t.basket.slice(0, 8).map((s) => [s, SC[s] && SC[s].st]).filter(([, v]) => v));
    const H = TI.holderFlows(streets);
    const members = t.basket.map((s) => ({ sym: s, ...nameOf(s), flow: flow[s] || null, street: streets[s] ? streetSummary(streets[s]) : null }));
    const etfs = t.etfs.map((s) => ({ sym: s, name: TI.EXTRA_NAMES[s] || s, flow: flow[s] || null }));
    const A = TI.assess({ members, etfs, bench, news: N, flows: H });
    return { id: t.id, name: t.name, sectors: t.sectors, long: A.long, swing: A.swing, basket: A.basket, news: N, flows: H, evidence: TI.evidence(A, N, H), members, etfs };
  });
  const outlets = new Set([...general, ...Object.values(byQuery).flat(), ...Object.values(gov).flat()].map((x) => x.publisher || x.source).filter(Boolean));
  store.setCache({ themeIntel: { at: Date.now(), list, bench, outlets: outlets.size, feedsOk: general.length > 0, googleOk: gOk, took: Date.now() - started } });
  setStatus('themes', true, `${list.length} themes · news from ${outlets.size} outlets · ${Object.keys(flow).length} price & volume histories`);
  return store.cache().themeIntel;
}

// ---------- Statement holdings → live prices. PDF statements name shares by ticker/ISIN only; find the Yahoo listing
// for each (ISIN first), so their value, today's move and returns come from live market prices, not the statement date.
function statementKeys() {
  const out = [];
  for (const st of Object.values(store.local().statements || {})) for (const h of (st && st.holdings) || []) if (h && (h.isin || h.ticker)) out.push({ isin: h.isin || '', ticker: h.ticker || '', name: h.longName || h.name || '' });
  return out;
}
function statementSymbols() { const M = store.cache().symMap || {}; return [...new Set(statementKeys().map((k) => (M[k.isin] || M[k.ticker] || {}).sym).filter(Boolean))]; }
async function resolveStatementSymbols(force = false) {
  const M = { ...(store.cache().symMap || {}) }; let n = 0;
  for (const k of statementKeys()) {
    const key = k.isin || k.ticker; if (!key || (!force && M[key] && (M[key].sym || Date.now() - M[key].at < 7 * 864e5))) continue;
    let hit = null;
    for (const q of [k.isin, k.ticker && /^[A-Z0-9]{2,6}$/.test(k.ticker) ? k.ticker + '.L' : '', k.ticker, k.name].filter(Boolean)) {
      try { const p = await yahoo.profile(q); if (p && p.symbol && /EQUITY|ETF|MUTUALFUND/i.test(p.quoteType || 'EQUITY')) { hit = p; break; } } catch (e) { /* next */ }
      await wait(200);
    }
    M[key] = hit ? { sym: hit.symbol, name: hit.name, type: hit.quoteType, at: Date.now() } : { sym: null, at: Date.now() }; n++;
  }
  if (n) store.setCache({ symMap: M });
  return n;
}

// ---------- Crypto market: prices with 24h / 7d / 30d change, market cap, volume, distance from the all-time high,
// the whole market's size and Bitcoin dominance, and the Fear & Greed index. Falls back to Yahoo prices if CoinGecko is down.
const cg = require('./connectors/crypto');
async function syncCrypto() {
  const held = [...(store.cache().positions || []), ...(store.cache().familyPositions || [])].filter((p) => p.kind === 'crypto' || /-USD$/.test(p.ysym || ''))
    .map((p) => cg.SYM_TO_ID[String(p.ysym || p.ticker || '').replace(/-USD$|-GBP$/, '').toUpperCase()]).filter(Boolean);
  const ids = [...new Set([...Object.keys(cg.COINS), ...held])];
  const out = { at: Date.now(), coins: [], source: 'CoinGecko' };
  try { out.coins = await cg.markets(ids); } catch (e) {
    out.source = 'Yahoo Finance'; out.error = e.message;
    for (const [id, sym] of Object.entries(cg.COINS)) {
      try {
        const ch = await yahoo.chart(sym, { range: '3mo', interval: '1d' }); const b = ch.bars.filter((x) => x.c > 0); const last = ch.price || b[b.length - 1].c;
        const at = (d) => { const t = Date.now() - d * 864e5; let c = null; for (const x of b) { if (x.t <= t) c = x.c; else break; } return c; };
        const p = (base) => (base ? (last / base - 1) * 100 : null);
        out.coins.push({ id, symbol: sym.replace('-USD', ''), name: id[0].toUpperCase() + id.slice(1), price: last, d1: p(at(1)), w1: p(at(7)), m1: p(at(30)), spark: b.slice(-8).map((x) => x.c) });
      } catch (e2) { /* skip coin */ }
      await wait(150);
    }
  }
  try { out.global = await cg.global(); } catch (e) { /* optional */ }
  try { out.fng = await cg.fearGreed(); } catch (e) { /* optional */ }
  store.setCache({ cryptoMkt: out });
  setStatus('crypto', out.coins.length > 0, `${out.coins.length} coins · ${out.source}`);
}

// ---------- Recap of the last trading session ----------
const recap = require('./recap');
async function syncRecap() {
  const prev = (store.cache().recapData || {}).data || {};
  const data = { ...prev };
  await pool(recap.ALL, 4, async (s) => { try { const ch = await yahoo.chart(s, { range: '1y', interval: '1d' }); const c = recap.changes(ch.bars); if (c) data[s] = c; } catch (e) { /* keep last */ } });
  store.setCache({ recapData: { at: Date.now(), data } });
  buildRecap();
}
function buildRecap() {
  const c = store.cache(); const data = (c.recapData || {}).data || {};
  const mv = c.movers || {};
  const movers = ['uk', 'eu', 'us'].flatMap((r) => (mv[r] || []).map((x) => ({ ...x, region: r })));
  // Strongest stories across every theme (already weighted by source and recency), then general headlines.
  const themeStories = (((c.themeIntel || {}).list) || []).flatMap((t) => (t.news && t.news.stories || []).slice(0, 3).map((x) => ({ ...x, theme: t.name })));
  const seen = new Set();
  const news = themeStories.concat((c.news || []).slice(0, 10).map((x) => ({ title: x.title, link: x.link, at: x.at, sources: [x.publisher || x.source], tone: 0 })))
    .filter((x) => x.at > Date.now() - 3 * 864e5 && !seen.has(x.title) && seen.add(x.title)).sort((a, b) => (b.official ? 1 : 0) - (a.official ? 1 : 0) || b.at - a.at).slice(0, 8);
  const R = recap.build({ data, movers, news, events: (c.econ || {}).events || [] });
  store.setCache({ recap: R });
  return R;
}

// ---------- Model portfolio (see src/picks.js): backtested price model + fundamental check of the leaders ----------
const picksLib = require('./picks');
async function syncPicks() {
  const c = store.cache(); const PD = c.pickData; if (!PD || !PD.data) throw new Error('Waiting for the first scan');
  const months = PD.bench.map((x) => x[0]); const series = picksLib.align(PD.data, months); const t = months.length - 1;
  const bt = picksLib.backtest(PD.data, PD.bench, { top: 10 });
  const rows = picksLib.rankAt(series, t); if (!rows.length) throw new Error('Not enough price history to rank');
  const reg = picksLib.regime(PD.bench, series, t);
  // Fundamentals and ownership for the 40 leaders (refreshed weekly; quarterly data doesn't change faster).
  const cands = rows.slice(0, 40);
  const FC = { ...(c.pickFund || {}) }; const SC = { ...(c.themeStreet || {}) };
  setStatus('picks', true, 'Checking the leaders\' financials, analyst forecasts and big holders…');
  let fundOk = 0;
  await pool(cands.map((r) => r.sym), 3, async (sym) => {
    if (!FC[sym] || Date.now() - FC[sym].at > 7 * 864e5) { try { FC[sym] = { at: Date.now(), f: await yahoo.fundamentals(sym) }; } catch (e) { if (!FC[sym]) FC[sym] = { at: Date.now() - 6 * 864e5, f: null }; } }
    if (!SC[sym] || Date.now() - SC[sym].at > 7 * 864e5) { try { SC[sym] = { at: Date.now(), st: await yahoo.street(sym) }; } catch (e) { if (!SC[sym]) SC[sym] = { at: Date.now() - 6 * 864e5, st: null }; } }
    if (FC[sym].f) fundOk++;
  });
  store.setCache({ pickFund: FC, themeStreet: SC });
  const withF = cands.map((r) => ({ ...r, fund: (FC[r.sym] || {}).f || null, street: (SC[r.sym] || {}).st || null }));
  const funds = fundOk >= 8 ? picksLib.fundamentalScores(withF) : withF.map(() => null);
  const U = c.univSectors || {};
  const combined = picksLib.combine(withF, funds).map((r) => {
    const d = PD.data[r.sym]; const f = r.fund || {};
    const k = f.price && d.price ? d.price / f.price : 1; const unit = k > 50 ? 100 : k < 0.02 ? 0.01 : 1;   // pence vs pounds
    const a = f.target && f.analysts >= 3 ? { target: f.target * unit, source: `average of ${f.analysts} analyst targets` } : { target: d.price * Math.exp(d.vol / 100 * 0.5), source: 'top of the usual 6-month range' };
    return { sym: r.sym, name: d.name, region: d.region, currency: d.currency, price: d.price, sector: (U[r.sym] || {}).sector || '', industry: (U[r.sym] || {}).industry || '',
      final: r.final, pricePct: Math.round(r.pct), rank: r.rank, z: r.z, f: r.f, fundCheck: r.fundCheck, reasons: picksLib.reasons(r),
      risk: { vol: d.vol, maxDd1y: d.maxDd1y, above200: d.above200 }, review: r.f.sma10, target: a.target, targetSource: a.source, r1m: d.r1m, r12m: d.r12m,
      analysts: f.analysts || 0, recMean: f.recMean, street: r.street ? streetSummary(r.street) : null, earnings: f.earnings || null };
  });
  const list = combined.slice(0, 10); const w = picksLib.weights(list); list.forEach((p, i) => { p.weight = w[i]; });
  const heldSyms = new Set([...(c.positions || []), ...(c.familyPositions || [])].map((p) => p.ysym).filter(Boolean));
  const held = rows.filter((r) => heldSyms.has(r.sym)).map((r) => ({ sym: r.sym, name: PD.data[r.sym].name, pct: Math.round(r.pct), rank: r.rank, of: rows.length }));
  const runners = combined.slice(10, 20).map((p) => ({ sym: p.sym, name: p.name, final: p.final, region: p.region, reasons: p.reasons.slice(0, 2) }));
  const avoid = rows.slice(-8).reverse().map((r) => ({ sym: r.sym, name: PD.data[r.sym].name, pct: Math.round(r.pct), r12m: PD.data[r.sym].r12m }));
  store.setCache({ picks: { at: Date.now(), asOf: months[t], universe: rows.length, backtest: bt, regime: reg, list, runners, held, avoid, fundOk, weights: picksLib.W } });
  setStatus('picks', true, `${rows.length} stocks ranked · backtest ${bt ? bt.from + ' to ' + bt.to : 'n/a'}`);
}

module.exports = {
  syncPicks, syncCrypto, syncRecap, buildRecap, resolveStatementSymbols, statementSymbols, syncThemes, stockResearch, checkTracked, trackedOpen,
  MONITOR, BENCHMARKS, MOVERS, syncMovers, syncSetups, syncResearch, analyseSector, buildUniverseSectors, syncSectors, syncRates, earningsFor, SECTORS, regionOf, applyImports, syncBusinesses, syncGold, syncEconCalendar, buildRecent, buildIncomeTax, taxYearStart, replacedByLive, logoFor, ebLinks,
  start, tick, syncTrades, syncProfiles, syncCalendars, syncFinance, syncQuotes, syncNews, syncHistory, computePerf, getSeries, makeBriefing, recordNetWorth, netWorth,
  googleCreds, spotifyCreds, running: () => running.size > 0, stop: () => clearInterval(timer)
};
