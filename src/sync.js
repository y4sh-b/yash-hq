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
const spotify = require('./connectors/spotify');
const claude = require('./connectors/claude');

let emit = () => {};
let timer = null;
const last = { cal: 0, fin: 0, quotes: 0, hist: 0, news: 0 };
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
      accounts.push(r.account); t212Pos.push(...r.positions); t212Div += r.dividends12m; t212Any = true;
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
  positions = positions.map((p) => ({ ...p, ysym: yahoo.fromT212(p.ticker) }));
  store.setCache({ accounts, positions, dividends12m });
  recordNetWorth();
  computePerf();
}

function netWorth() {
  const live = store.cache().accounts || [];
  const manual = store.local().manual || [];
  return live.reduce((s, a) => s + Number(a.bal || 0), 0) + manual.reduce((s, a) => s + Number(a.bal || 0), 0);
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

// Every symbol we need prices for: watchlist, holdings, S&P 500 and currency rates for foreign holdings.
function neededSymbols() {
  const pos = store.cache().positions || [];
  const hold = pos.map((p) => p.ysym || yahoo.fromT212(p.ticker)).filter(Boolean);
  const ccys = Array.from(new Set(pos.map((p) => String(p.ccy || '').toUpperCase()).filter((c) => c && c !== 'GBP' && c !== 'GBX')));
  return { hold: Array.from(new Set(hold)), fx: ccys.map((c) => `GBP${c}=X`), watch: (store.settings().watchlist || []).slice(0, 8) };
}

async function syncQuotes() {
  const { watch } = neededSymbols();
  const quotes = { ...store.cache().quotes };
  let ok = 0, err = '';
  for (const s of Array.from(new Set([...watch, '^GSPC', 'GBPUSD=X']))) {
    try { const q = await yahoo.quote(s); quotes[s] = { ...q, name: yahoo.NAMES[s] || q.name }; ok++; } catch (e) { err = e.message; }
    await wait(250);
  }
  store.setCache({ quotes });
  setStatus('market', ok > 0, ok ? `${ok} prices` : err);
}

// Daily price history for holdings, the S&P 500 and FX (refreshed every few hours), then performance.
async function syncHistory(force = false) {
  const { hold, fx } = neededSymbols();
  const prices = { ...(store.cache().prices || {}) };
  const want = Array.from(new Set([...hold, ...fx, '^GSPC']));
  let fetched = 0, failed = [];
  for (const s of want) {
    const have = prices[s];
    if (!force && have && Date.now() - have.at < 3 * 3600000) continue;
    try {
      const c = await yahoo.chart(s, { range: '2y', interval: '1d' });
      prices[s] = { at: Date.now(), currency: c.currency, name: c.name, bars: c.bars.map((b) => ({ t: b.t, c: Math.round(b.c * 10000) / 10000 })) };
      fetched++;
    } catch (e) { failed.push(s); }
    await wait(300);
  }
  for (const k of Object.keys(prices)) if (!want.includes(k) && Date.now() - prices[k].at > 7 * 86400000) delete prices[k];
  store.setCache({ prices });
  computePerf();
  if (want.length) setStatus('history', failed.length < want.length, failed.length ? `No price history for ${failed.join(', ')}` : `${want.length} price histories`);
}

function computePerf() {
  const c = store.cache();
  const prices = c.prices || {};
  const positions = (c.positions || []).map((p, i) => ({ ...p, key: p.acct + '|' + p.ticker, ysym: p.ysym || yahoo.fromT212(p.ticker), i }));
  const fxBars = {};
  for (const p of positions) { const ccy = String(p.ccy || '').toUpperCase(); const k = `GBP${ccy}=X`; if (prices[k]) fxBars[ccy] = prices[k].bars; }
  const spx = prices['^GSPC'] && prices['^GSPC'].bars;
  if (!spx) return;
  const r = perf.compute({ positions, prices, fxBars, spx });
  // S&P 500 since you started investing (for "all time")
  const since = store.settings().investingSince || ((store.local().history || [])[0] || {}).d;
  if (since) { const t = new Date(since).getTime(); const p0 = perf.closeAt(spx, t); if (p0 && spx[0].t <= t + 5 * 86400000) r.spx.all = (spx[spx.length - 1].c / p0 - 1) * 100; r.spxSince = since; }
  store.setCache({ perf: r });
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
  for (const p of store.cache().positions || []) {
    const id = p.isin || p.ysym || p.ticker;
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
  if (force || now - last.quotes > 15 * 60000) { last.quotes = now; jobs.push(guarded('quotes', syncQuotes)); }
  if (force || now - last.news > 30 * 60000) { last.news = now; jobs.push(guarded('news', syncNews)); }
  if (force || now - last.cal > mins * 60000) { last.cal = now; jobs.push(guarded('cal', syncCalendars)); }
  if (force || now - last.fin > 30 * 60000) { last.fin = now; jobs.push(guarded('fin', syncFinance)); }
  if (jobs.length) {
    emit({ syncing: true });
    await Promise.allSettled(jobs);
    if (force || now - last.hist > 60 * 60000) { last.hist = now; await guarded('hist', () => syncHistory(false)); await guarded('profiles', syncProfiles); }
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

module.exports = {
  start, tick, syncProfiles, syncCalendars, syncFinance, syncQuotes, syncNews, syncHistory, computePerf, getSeries, makeBriefing, recordNetWorth, netWorth,
  googleCreds, spotifyCreds, running: () => running.size > 0, stop: () => clearInterval(timer)
};
