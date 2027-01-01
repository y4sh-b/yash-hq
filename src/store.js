// Local storage for YASH HQ: settings, cached data and encrypted secrets.
// Everything lives in the Windows user profile (%APPDATA%\YASH HQ). Nothing is sent anywhere
// except to the services you connect.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const SECRET_NAMES = [
  'googleClientSecret', 'googleRefresh', 'icloudAppPassword',
  'starlingToken', 'cdcKey', 'cdcSecret', 'spotifyRefresh', 'twelveKey', 'anthropicKey',
  'ebKey', 'ebSessions', 'snapKey'
];
// Each Trading 212 account has its own key pair: t212Key:<id> and t212Secret:<id>
const T212_SECRET = /^t212(Key|Secret):[a-z0-9-]{1,24}$/;
const BIZ_SECRET = /^biz:[a-z0-9-]{1,32}:(etsyKey|etsySecret|etsyTokens|shopifyToken|shopifyId|shopifySecret|gumroadToken|stripeKey)$/;
const validSecret = (n) => SECRET_NAMES.includes(n) || T212_SECRET.test(n) || BIZ_SECRET.test(n);

const DEFAULTS = {
  settings: {
    name: 'Yash',
    startWithWindows: true,
    closeToTray: true,
    notifications: true,
    notifySetups: true,     // new high-probability swing setups
    notifyEarnings: true,   // a holding reports results tomorrow
    swingAccount: 0,        // for the position-size calculator on swing setups (0 = use invested total)
    swingRiskPct: 1,
    reducedMotion: false,
    syncMinutes: 15,
    briefingTime: '07:00',
    aiEnabled: true,
    aiModel: 'claude-haiku-5-5',
    aiMonthlyCapUSD: 1,
    aiPriceInPerMTok: 1,
    aiPriceOutPerMTok: 5,
    watchlist: ['^GSPC', '^FTSE', 'GC=F', 'BTC-USD', '^IXIC', 'GBPUSD=X'],
    investingSince: '',
    autoInstallUpdates: true,
    newsFeeds: [
      { name: 'FT · Markets', url: 'https://www.ft.com/markets?format=rss', on: true },
      { name: 'FT · UK', url: 'https://www.ft.com/rss/home/uk', on: true },
      { name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', on: true }
    ],
    googleClientId: '',
    icloudUser: '',
    outlookIcsUrl: '',
    extraIcsUrls: '',
    spotifyClientId: '',
    ebAppId: '',
    ebRedirect: 'https://localhost/yash-hq/bank',
    snapClientId: '',
    navOpen: true,
    t212Accounts: [
      { id: 'isa', label: 'Stocks & Shares ISA' },
      { id: 'inv1', label: 'Invest account 1' },
      { id: 'inv2', label: 'Invest account 2' },
      { id: 'inv3', label: 'Invest account 3' }
    ]
  },
  cache: {
    events: [], mail: [], accounts: [], positions: [], dividends12m: 0, quotes: {}, series: {}, prices: {}, perf: null, news: [], profiles: {},
    spotify: null, briefing: null, status: {}, lastSync: 0
  },
  local: {
    tasks: [
      { id: 't1', t: 'Set up connections in Settings', done: false, key: true }
    ],
    habits: ['Meditation', 'Gītā reading', 'Workout', 'Read 20 pages', 'Sleep by 23:30'],
    habitLog: {},
    journal: {},
    manual: [
      { id: 'hsbc', name: 'HSBC', type: 'Savings', cat: 'Cash', bal: 0, logo: 'hsbc.co.uk' },
      { id: 'chase', name: 'Chase', type: 'Saver', cat: 'Cash', bal: 0, logo: 'chase.co.uk' },
      { id: 'amex', name: 'American Express', type: 'Credit card (enter as negative)', cat: 'Liability', bal: 0, logo: 'americanexpress.com' },
      { id: 'hl', name: 'Hargreaves Lansdown', type: 'Stocks & Shares ISA', cat: 'Investments', bal: 0, logo: 'hl.co.uk' },
      { id: 'nutmeg-isa', name: 'Nutmeg', type: 'Stocks & Shares ISA', cat: 'Investments', bal: 0, logo: 'nutmeg.com' },
      { id: 'nutmeg', name: 'Nutmeg', type: 'Lifetime ISA', cat: 'Investments', bal: 0, logo: 'nutmeg.com' },
      { id: 'rh', name: 'Robinhood', type: 'US brokerage (GBP)', cat: 'Investments', bal: 0, logo: 'robinhood.com' },
      { id: 't212cfd', name: 'Trading 212', type: 'CFD account (not available via API)', cat: 'Leveraged', bal: 0, notional: 0, logo: 'trading212.com' }
    ],    allowances: { isaUsed: 0, lisaUsed: 0, sippUsed: 0 },
    history: [],
    acctHistory: {},
    focusLog: {},
    themeOverrides: {},
    customThemes: [],
    imports: {},
    statements: {},   // latest PDF statement per account: date, value, cash, holdings
    prefs: {},
    goals: [],
    businesses: [],
    goldJournal: { trades: [], rules: [], account: 0, riskPct: 1 },
    tracked: [],
    justUpdated: null,
    migrated: 0,
    aiUsage: { month: '', calls: 0, inTok: 0, outTok: 0, costUSD: 0 },
    notified: {}
  }
};

let data = null;
let secrets = null;

const file = (n) => path.join(app.getPath('userData'), n);

function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = deepMerge(base[k], over[k]);
  return out;
}

function load() {
  if (data) return data;
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file('yash-data.json'), 'utf8')); } catch (e) { /* first run */ }
  data = deepMerge(DEFAULTS, saved);
  migrate();
  try {
    const raw = fs.readFileSync(file('yash-secrets.bin'));
    const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    secrets = JSON.parse(text);
  } catch (e) { secrets = {}; }
  if (secrets.t212Key && !secrets['t212Key:isa']) { secrets['t212Key:isa'] = secrets.t212Key; secrets['t212Secret:isa'] = secrets.t212Secret; delete secrets.t212Key; delete secrets.t212Secret; try { saveSecrets(); } catch (e) { /* ignore */ } }
  return data;
}

// Upgrades data saved by an earlier version of YASH HQ.
function migrate() {
  const L = data.local;
  if ((L.migrated || 0) < 2) {
    const logos = { hsbc: 'hsbc.co.uk', chase: 'chase.co.uk', amex: 'americanexpress.com', hl: 'hl.co.uk', nutmeg: 'nutmeg.com', rh: 'robinhood.com', t212cfd: 'trading212.com' };
    L.manual = (L.manual || []).map((a) => ({ ...a, logo: a.logo || logos[a.id] || '' }));
    const hl = L.manual.find((a) => a.id === 'hl');
    if (hl && /sipp/i.test(hl.type || '')) { hl.type = 'Stocks & Shares ISA'; hl.cat = 'Investments'; }
    if (!L.manual.some((a) => a.id === 'nutmeg-isa')) {
      const i = L.manual.findIndex((a) => a.id === 'nutmeg');
      L.manual.splice(i >= 0 ? i : L.manual.length, 0, { id: 'nutmeg-isa', name: 'Nutmeg', type: 'Stocks & Shares ISA', cat: 'Investments', bal: 0, logo: 'nutmeg.com' });
    }
    const n = L.manual.find((a) => a.id === 'nutmeg'); if (n) n.name = 'Nutmeg';
    const cfd = L.manual.find((a) => a.id === 't212cfd'); if (cfd && cfd.name === 'Trading 212 CFD') { cfd.name = 'Trading 212'; cfd.type = 'CFD account (not available via API)'; }
    L.migrated = 2;
  }
  if ((L.migrated || 0) < 3) {
    // 1.3: market data moved to Yahoo symbols
    const map = { 'XAU/USD': 'GC=F', 'BTC/USD': 'BTC-USD', 'ETH/USD': 'ETH-USD', 'GBP/USD': 'GBPUSD=X', 'EUR/USD': 'EURUSD=X' };
    const wl = (data.settings.watchlist || []).map((x) => map[x] || x);
    if (!wl.includes('^GSPC')) wl.unshift('^GSPC');
    data.settings.watchlist = Array.from(new Set(wl)).slice(0, 8);
    data.cache.quotes = {};
    L.migrated = 3;
  }
  if ((L.migrated || 0) < 4) {
    // 1.11: your Trading 212 SIPP and Mum's SIPP as their own accounts, filled from Trading 212's CSV export.
    L.manual = L.manual || [];
    const own = L.manual.find((a) => /sipp|pension/i.test(`${a.name} ${a.type}`) && !/mum/i.test(`${a.name} ${a.type}`));
    if (own) { own.cat = 'Pension'; own.logo = own.logo || 'trading212.com'; }
    else L.manual.push({ id: 't212sipp', name: 'Trading 212', type: 'SIPP', cat: 'Pension', bal: 0, logo: 'trading212.com' });
    if (!L.manual.some((a) => a.id === 't212sipp-mum')) L.manual.push({ id: 't212sipp-mum', name: 'Trading 212', type: 'Mum SIPP', cat: 'Pension', bal: 0, logo: 'trading212.com', owner: 'Mum', excludeNW: true });
    L.migrated = 4;
  }
  if ((L.migrated || 0) < 5) { restoreImportAccounts(L); L.migrated = 5; }   // 1.15: bring back a SIPP row removed by mistake
}

// Re-adds the Trading 212 SIPP (and Mum's) if their rows were removed. Imported history is never deleted with the row,
// so the SIPP comes back under its old id and its trades, payments and holdings reconnect by themselves.
function restoreImportAccounts(L) {
  L.manual = L.manual || []; const added = [];
  const ids = new Set(L.manual.map((a) => a.id));
  const label = (a) => `${a.name || ''} ${a.type || ''}`;
  const orphans = Array.from(new Set([...Object.keys(L.imports || {}), ...Object.keys(L.statements || {})])).filter((id) => !ids.has(id));
  const hasOwn = L.manual.some((a) => a.cat === 'Pension' && /sipp|pension/i.test(label(a)) && !/mum/i.test(label(a)) && !a.excludeNW);
  if (!hasOwn) {
    const id = orphans.find((x) => x !== 't212sipp-mum' && ((L.imports || {})[x] || {}).kind === 't212') || (orphans.includes('t212sipp') ? 't212sipp' : null) || (ids.has('t212sipp') ? 't212sipp-' + Date.now().toString(36) : 't212sipp');
    const st = (L.statements || {})[id];
    L.manual.push({ id, name: 'Trading 212', type: 'SIPP', cat: 'Pension', bal: st && st.value != null ? st.value : 0, logo: 'trading212.com' });
    added.push('Trading 212 SIPP');
  }
  if (!L.manual.some((a) => a.id === 't212sipp-mum')) { L.manual.push({ id: 't212sipp-mum', name: 'Trading 212', type: 'Mum SIPP', cat: 'Pension', bal: 0, logo: 'trading212.com', owner: 'Mum', excludeNW: true }); added.push('Mum\'s SIPP'); }
  return added;
}

let saveTimer = null;
function flush() {
  clearTimeout(saveTimer);
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const tmp = file('yash-data.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file('yash-data.json'));
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      const tmp = file('yash-data.json.tmp');
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file('yash-data.json'));
    } catch (e) { console.error('save failed', e); }
  }, 300);
}

function saveSecrets() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const text = JSON.stringify(secrets);
  const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : Buffer.from(text, 'utf8');
  fs.writeFileSync(file('yash-secrets.bin'), buf);
}

module.exports = {
  SECRET_NAMES,
  load,
  save,
  flush,
  get data() { return load(); },
  restoreImportAccounts,
  settings() { return load().settings; },
  setSettings(patch) { Object.assign(load().settings, patch); save(); },
  cache() { return load().cache; },
  setCache(patch) { Object.assign(load().cache, patch); save(); },
  local() { return load().local; },
  setLocal(patch) { Object.assign(load().local, patch); save(); },
  secret(name) { load(); return secrets[name] || ''; },
  setSecret(name, value) {
    if (!validSecret(name)) throw new Error('Unknown secret ' + name);
    load();
    if (value) secrets[name] = String(value).trim(); else delete secrets[name];
    saveSecrets();
  },
  secretFlags() { load(); const o = {}; SECRET_NAMES.forEach((n) => { o[n] = !!secrets[n]; }); Object.keys(secrets).filter((n) => T212_SECRET.test(n)).forEach((n) => { o[n] = !!secrets[n]; }); return o; },
  encrypted() { return safeStorage.isEncryptionAvailable(); }
};
