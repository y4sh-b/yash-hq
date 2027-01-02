// YASH HQ — Electron main process: window, system tray, start with Windows, background sync and IPC.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, globalShortcut, nativeTheme, Notification, powerMonitor } = require('electron');
const path = require('path');
const store = require('./src/store');
const sync = require('./src/sync');
const imports = require('./src/imports');
const google = require('./src/connectors/google');
const spotify = require('./src/connectors/spotify');
const finance = require('./src/connectors/finance');
const icloud = require('./src/connectors/icloud');
const { fetchIcsUrl } = require('./src/connectors/ics');
const yahoo = require('./src/connectors/yahoo');
const news = require('./src/connectors/news');
const eb = require('./src/connectors/enablebanking');
const snap = require('./src/connectors/snaptrade');

// ---------------- Automatic updates (GitHub Releases) ----------------
let updater = null;
const update = { state: 'idle', version: '', progress: 0, error: '', checkedAt: 0 };
function setupUpdates() {
  if (!app.isPackaged) { update.state = 'dev'; return; }
  try { updater = require('electron-updater').autoUpdater; } catch (e) { update.state = 'unavailable'; return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => { Object.assign(update, { state: 'checking', error: '' }); push(); });
  updater.on('update-not-available', () => { Object.assign(update, { state: 'current', checkedAt: Date.now() }); push(); });
  updater.on('update-available', (i) => { Object.assign(update, { state: 'downloading', version: i.version, progress: 0, checkedAt: Date.now() }); push(); });
  updater.on('download-progress', (p) => { update.progress = Math.round(p.percent || 0); push(); });
  updater.on('update-downloaded', (i) => {
    Object.assign(update, { state: 'ready', version: i.version, progress: 100 }); push();
    if (!store.settings().autoInstallUpdates && Notification.isSupported()) new Notification({ title: 'Update ready', body: `Version ${i.version} is downloaded. Restart to finish updating.` }).show();
    maybeAutoInstall();
  });
  updater.on('error', (e) => { Object.assign(update, { state: 'error', error: String((e && e.message) || e).split('\n')[0].slice(0, 160), checkedAt: Date.now() }); push(); });
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 20 * 1000);
  setInterval(check, 3600 * 1000);
  setInterval(maybeAutoInstall, 5 * 60 * 1000);
}

// Installs a downloaded update by itself when you're not using the app: window hidden in the tray,
// or the PC idle for 10 minutes. The app comes back exactly as it was (hidden stays hidden).
function maybeAutoInstall() {
  if (!updater || update.state !== 'ready' || !store.settings().autoInstallUpdates) return;
  const hidden = !win || win.isDestroyed() || !win.isVisible();
  let idle = false; try { idle = powerMonitor.getSystemIdleTime() > 600; } catch (e) { idle = false; }
  if (!hidden && !idle) return;
  store.setLocal({ justUpdated: { to: update.version, hidden } });
  try { store.flush(); } catch (e) { /* still install */ }
  quitting = true;
  updater.quitAndInstall(true, true);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.setAppUserModelId('com.yash.hq');
nativeTheme.themeSource = 'dark';

let win = null;
let tray = null;
let quitting = false;
let startHidden = process.argv.includes('--hidden');
const ICON = path.join(__dirname, 'build', 'icon.png');

function applyLoginItem() {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  app.setLoginItemSettings({ openAtLogin: !!store.settings().startWithWindows, args: ['--hidden'] });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1680, height: 1000, minWidth: 1100, minHeight: 720,
    backgroundColor: '#06070A', show: false, autoHideMenuBar: true, title: "Yash's Command Centre",
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: true, spellcheck: false
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) { win.maximize(); win.show(); } });
  win.on('hide', () => setTimeout(maybeAutoInstall, 2000));
  win.on('close', (e) => {
    if (!quitting && store.settings().closeToTray) { e.preventDefault(); win.hide(); }
  });
  // Links open in your normal browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//i.test(url)) shell.openExternal(url); } });
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function buildTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip("Yash's Command Centre");
  const menu = () => Menu.buildFromTemplate([
    { label: "Open Yash's Command Centre", click: showWindow },
    { label: 'Sync now', click: () => sync.tick(true) },
    ...(update.state === 'ready' ? [{ label: `Restart to update (v${update.version})`, click: () => { quitting = true; updater.quitAndInstall(false, true); } }] : [{ label: 'Check for updates', click: () => updater && updater.checkForUpdates().catch(() => {}) }]),
    { label: 'Make today\'s briefing', click: () => sync.makeBriefing({ manual: true }).then(() => push({ toast: 'Briefing ready — open YASH AI to read it' })).catch((e) => push({ toast: e.message })) },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: !!store.settings().startWithWindows, click: (i) => { store.setSettings({ startWithWindows: i.checked }); applyLoginItem(); } },
    { type: 'separator' },
    { label: 'Quit YASH HQ', click: () => { quitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
  tray.on('right-click', () => tray.setContextMenu(menu()));
}

function lightCache() {
  const c = { ...store.cache() };
  delete c.prices; delete c.t212hist; delete c.snaphist;
  return c;
}
function snapshot() {
  return {
    // The screen doesn't need raw price histories or trade logs; leaving them out keeps the app responsive.
    settings: store.settings(), cache: lightCache(), local: store.local(),
    secrets: store.secretFlags(), encrypted: store.encrypted(), netWorth: sync.netWorth(),
    syncing: sync.running(), version: app.getVersion(), update: { ...update }
  };
}

function push(extra) {
  if (win && !win.isDestroyed()) win.webContents.send('state:update', { ...snapshot(), ...(extra || {}) });
}

// ---------------- IPC ----------------
const ok = (fn) => async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
};

ipcMain.handle('state:get', ok(() => snapshot()));
ipcMain.handle('sync:now', ok(async () => { await sync.tick(true); return snapshot(); }));
ipcMain.handle('settings:set', ok((patch) => {
  const clean = {};
  const keys = Object.keys(store.settings());
  for (const k of Object.keys(patch || {})) if (keys.includes(k)) clean[k] = patch[k];
  store.setSettings(clean);
  if ('startWithWindows' in clean) applyLoginItem();
  push();
  return true;
}));
ipcMain.handle('secret:set', ok((name, value) => { store.setSecret(name, value); push(); return true; }));
ipcMain.handle('local:set', ok((patch) => {
  const allowed = ['tasks', 'habits', 'habitLog', 'journal', 'manual', 'allowances', 'focusLog', 'themeOverrides', 'customThemes', 'imports', 'statements', 'prefs', 'goals', 'businesses', 'goldJournal', 'tracked'];
  const clean = {};
  for (const k of Object.keys(patch || {})) if (allowed.includes(k)) clean[k] = patch[k];
  store.setLocal(clean);
  if (clean.imports || clean.manual) { sync.applyImports(); sync.computePerf(); push(); }
  if (clean.manual) sync.recordNetWorth();
  return true;
}));

ipcMain.handle('connect:google', ok(async () => {
  const s = store.settings();
  const refresh = await google.connect({ clientId: s.googleClientId, clientSecret: store.secret('googleClientSecret') });
  store.setSecret('googleRefresh', refresh);
  await sync.syncCalendars(); push(); return true;
}));
ipcMain.handle('connect:spotify', ok(async () => {
  const refresh = await spotify.connect({ clientId: store.settings().spotifyClientId });
  store.setSecret('spotifyRefresh', refresh); push(); return true;
}));
// ---- Open banking (Enable Banking): sign in to your bank in a window; we catch the redirect back.
function bankWindow(url, redirect, title = 'Connect your bank') {
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({ width: 520, height: 760, parent: win || undefined, modal: false, title, autoHideMenuBar: true, webPreferences: { partition: 'bank-auth', contextIsolation: true, sandbox: true, nodeIntegration: false } });
    let done = false;
    const check = (e, target) => {
      if (done || !String(target).startsWith(redirect)) return;
      done = true; if (e && e.preventDefault) e.preventDefault();
      const u = new URL(target); w.destroy();
      const err = u.searchParams.get('error');
      if (err) reject(new Error(u.searchParams.get('error_description') || err)); else resolve({ code: u.searchParams.get('code'), state: u.searchParams.get('state') });
    };
    w.webContents.on('will-redirect', check);
    w.webContents.on('will-navigate', check);
    w.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:/i.test(u)) shell.openExternal(u); return { action: 'deny' }; });
    w.on('closed', () => { if (!done) reject(new Error('The sign-in window was closed before finishing')); });
    w.loadURL(url);
  });
}
const ebCfg = () => ({ appId: store.settings().ebAppId, pem: store.secret('ebKey') });
const ebLinks = () => { try { return JSON.parse(store.secret('ebSessions') || '[]'); } catch (e) { return []; } };
ipcMain.handle('bank:list', ok(() => eb.banks(ebCfg())));
// Step 1 of bank setup: make the security key here and save the public certificate for upload.
ipcMain.handle('bank:makeKey', ok(() => {
  const { makeBankCertificate } = require('./src/lib/bankcert');
  const fs = require('fs');
  const r = makeBankCertificate();
  const file = path.join(app.getPath('downloads'), 'YASH-HQ-bank-certificate.crt');
  fs.writeFileSync(file, r.certificate);
  store.setSecret('ebKey', r.privateKey);
  shell.showItemInFolder(file);
  return file;
}));
ipcMain.handle('bank:connect', ok(async (bankName) => {
  const redirect = store.settings().ebRedirect;
  const a = await eb.startAuth(ebCfg(), bankName, redirect);
  const r = await bankWindow(a.url, redirect);
  if (r.state !== a.state) throw new Error('Bank sign-in did not match — please try again');
  const sess = await eb.createSession(ebCfg(), r.code);
  const links = ebLinks().filter((l) => l.bank !== bankName);
  links.push({ bank: bankName, sessionId: sess.sessionId, accounts: sess.accounts, validUntil: a.validUntil });
  store.setSecret('ebSessions', JSON.stringify(links));
  await sync.syncFinance(); push();
  return `${bankName} connected · ${sess.accounts.length} account(s) · renew by ${new Date(a.validUntil).toLocaleDateString('en-GB')}`;
}));
ipcMain.handle('bank:remove', ok((bankName) => {
  store.setSecret('ebSessions', JSON.stringify(ebLinks().filter((l) => l.bank !== bankName)));
  store.setCache({ accounts: (store.cache().accounts || []).filter((x) => !(String(x.id).startsWith('eb:') && x.name === bankName)) });
  push(); return true;
}));
ipcMain.handle('broker:refresh', ok(async () => {
  const r = await snap.refresh({ clientId: store.settings().snapClientId, consumerKey: store.secret('snapKey') });
  setTimeout(() => { sync.syncFinance().then(() => sync.syncTrades()).then(push).catch(() => {}); }, 20000);
  return r.total ? `Asked ${r.ok} of ${r.total} broker connection(s) to refresh — new data arrives in a minute or two${r.errs.length ? ` (${r.errs[0]})` : ''}` : 'No brokers linked yet';
}));
// A CSV export for an account with no API. Trading 212's history export becomes trades, deposits and dividends;
// anything else goes back to the window, which reads it as a money-in/money-out statement.
// A statement PDF (Trading 212 SIPP, Nutmeg…): read locally; the screen shows what was found before anything is saved.
ipcMain.handle('sector:analyse', ok(async (key) => { const r = await sync.analyseSector(String(key)); push(); return { count: r.count, fundOk: r.fundOk }; }));

ipcMain.handle('picks:sync', ok(async () => { await sync.syncPicks(); push(); return true; }));
ipcMain.handle('recap:sync', ok(async () => { await sync.syncRecap(); push(); return true; }));
ipcMain.handle('statements:resolve', ok(async () => { const n = await sync.resolveStatementSymbols(); if (n) { await sync.syncQuotes(); sync.syncHistory().catch(() => {}); } push(); return n; }));
ipcMain.handle('themes:sync', ok(async () => { const r = await sync.syncThemes(); push(); return { count: r.list.length, outlets: r.outlets }; }));
ipcMain.handle('stock:research', ok(async (sym, force) => { const r = await sync.stockResearch(String(sym), !!force); push(); return { ok: true, errors: r.errors }; }));
ipcMain.handle('tracked:quotes', ok(async () => { await sync.syncQuotes(); push(); return true; }));

ipcMain.handle('accounts:restore', ok(() => {
  const L = store.local(); const manual = JSON.parse(JSON.stringify(L.manual || []));
  const added = store.restoreImportAccounts({ manual, imports: L.imports, statements: L.statements });
  if (added.length) { store.setLocal({ manual }); sync.applyImports(); sync.computePerf(); push(); }
  return added;
}));

ipcMain.handle('import:pdf', ok(async (id, bytes, name) => {
  if (!bytes || !bytes.byteLength) throw new Error('That file is empty');
  if (bytes.byteLength > 30e6) throw new Error('That PDF is too large for a statement');
  const r = await require('./src/pdfstatement').readStatement(bytes);
  if (r.value == null && !r.rows.length && !r.holdings.length) throw new Error(`Couldn't find a value, holdings or payments in ${name || 'this PDF'}. Try the provider's CSV export instead`);
  return r;
}));

ipcMain.handle('import:csv', ok((id, text, name) => {
  if (String(text || '').length > 30e6) throw new Error('That file is too large');
  if (!(store.local().manual || []).some((a) => a.id === id)) throw new Error('Unknown account');
  const rows = imports.csvRows(text);
  if (!imports.isT212(rows)) return { kind: 'other' };
  const add = imports.parseT212(text);
  const L = store.local(); const prev = (L.imports || {})[id];
  const merged = imports.mergeT212(prev && prev.kind === 't212' ? prev : null, add);
  merged.files = [...((prev && prev.kind === 't212' && prev.files) || []), String(name || 'export.csv').slice(0, 80)].slice(-12);
  merged.at = Date.now();
  store.setLocal({ imports: { ...(L.imports || {}), [id]: merged } });
  sync.applyImports(); sync.computePerf(); sync.recordNetWorth(); push();
  sync.syncQuotes().then(() => sync.syncHistory(true)).then(() => { sync.applyImports(); sync.computePerf(); push(); }).catch(() => {});
  const acc = (store.cache().accounts || []).find((a) => a.csv === id);
  return { kind: 't212', trades: merged.fills.length, deposits: merged.deposits.length, dividends: merged.dividends.length, skipped: add.skipped, holdings: (store.cache().positions || []).filter((p) => p.acct === 'csv:' + id).length, value: acc ? acc.bal : 0 };
}));
// ---- Businesses: read-only sales from your shops. Keys are encrypted like every other key.
const shops = require('./src/connectors/shops');
const bizIdOk = (id) => /^[a-z0-9-]{1,32}$/.test(String(id || '')) && (store.local().businesses || []).some((b) => b.id === id);
const setConn = (id, v) => { const c = { ...(store.settings().bizConn || {}) }; if (v) c[id] = v; else delete c[id]; store.setSettings({ bizConn: c }); };
ipcMain.handle('biz:connect', ok(async (id, platform, fields = {}) => {
  if (!bizIdOk(id)) throw new Error('Unknown business');
  const v = (k) => String(fields[k] || '').trim();
  const sec = (k, val) => store.setSecret(`biz:${id}:${k}`, val);
  if (platform === 'etsy') {
    if (!v('keystring') || !v('secret')) throw new Error('Enter the keystring and the shared secret from etsy.com/developers/your-apps');
    sec('etsyKey', v('keystring')); sec('etsySecret', v('secret'));
    const st = shops.etsyAuthStart(v('keystring'));
    const r = await bankWindow(st.url, shops.ETSY_REDIRECT, 'Sign in to Etsy');
    if (r.state !== st.state || !r.code) throw new Error('The Etsy sign-in did not match — try again');
    sec('etsyTokens', JSON.stringify(await shops.etsyExchange(v('keystring'), r.code, st.verifier)));
    setConn(id, { platform, at: Date.now() });
  } else if (platform === 'shopify') {
    if (!v('shop')) throw new Error('Enter your store, e.g. yourstore.myshopify.com');
    if (v('token')) sec('shopifyToken', v('token'));
    else if (v('clientId') && v('clientSecret')) { sec('shopifyId', v('clientId')); sec('shopifySecret', v('clientSecret')); }
    else throw new Error('Enter the Client ID and secret from the Dev Dashboard (or an existing Admin API token)');
    setConn(id, { platform, shop: v('shop'), at: Date.now() });
  } else if (platform === 'gumroad') {
    if (!v('token')) throw new Error('Enter your Gumroad access token');
    sec('gumroadToken', v('token')); setConn(id, { platform, at: Date.now() });
  } else if (platform === 'stripe') {
    if (!/^rk_(live|test)_/.test(v('key'))) throw new Error('Use a restricted key (it starts rk_live_) with read access to Balance transactions only');
    sec('stripeKey', v('key')); setConn(id, { platform, at: Date.now() });
  } else throw new Error('Unknown platform');
  await sync.syncBusinesses(id); push();
  const c = (store.cache().biz || {})[id] || {};
  if (c.error) throw new Error(c.error);
  return `Connected · ${(c.sales || []).length} sales in the last 2 years`;
}));
ipcMain.handle('biz:sync', ok(async (id) => { if (!bizIdOk(id)) throw new Error('Unknown business'); await sync.syncBusinesses(id); push(); const c = (store.cache().biz || {})[id] || {}; if (c.error) throw new Error(c.error); return `${(c.sales || []).length} sales`; }));
ipcMain.handle('biz:disconnect', ok((id) => {
  for (const k of ['etsyKey', 'etsySecret', 'etsyTokens', 'shopifyToken', 'shopifyId', 'shopifySecret', 'gumroadToken', 'stripeKey']) store.setSecret(`biz:${id}:${k}`, '');
  setConn(id, null); const b = { ...(store.cache().biz || {}) }; delete b[id]; store.setCache({ biz: b }); push(); return true;
}));
ipcMain.handle('setups:run', ok(async () => {
  await sync.syncSetups(); push();
  sync.syncResearch().then(push).catch(() => {});   // earnings and analyst views for the new ideas
  const st = store.cache().setups || {};
  return `Screened ${st.scanned || 0} stocks · ${(st.list || []).length} setup(s) found`;
}));
ipcMain.handle('broker:connect', ok(async () => {
  const url = await snap.connectUrl({ clientId: store.settings().snapClientId, consumerKey: store.secret('snapKey') });
  if (!/^https:\/\//.test(url || '')) throw new Error('SnapTrade did not return a connection link');
  shell.openExternal(url);
  return 'Finish connecting in your browser, then press Sync';
}));

ipcMain.handle('disconnect', ok((which) => {
  const map = { google: ['googleRefresh'], spotify: ['spotifyRefresh'], icloud: ['icloudAppPassword'], starling: ['starlingToken'], cdc: ['cdcKey', 'cdcSecret'], market: ['twelveKey'], claude: ['anthropicKey'], snaptrade: ['snapKey'], enablebanking: ['ebKey', 'ebSessions'] };
  const t = /^t212:([a-z0-9-]{1,24})$/.exec(String(which));
  const names = t ? ['t212Key:' + t[1], 't212Secret:' + t[1]] : (map[which] || []);
  names.forEach((n) => store.setSecret(n, ''));
  if (t) store.setCache({ accounts: (store.cache().accounts || []).filter((a) => a.id !== which), positions: (store.cache().positions || []).filter((p) => p.acct !== which) });
  push(); return true;
}));

ipcMain.handle('test', ok(async (which) => {
  const s = store.settings();
  const now = Date.now();
  const t = /^t212:([a-z0-9-]{1,24})$/.exec(String(which));
  if (t) {
    const a = (s.t212Accounts || []).find((x) => x.id === t[1]) || { id: t[1], label: 'Trading 212' };
    const r = await finance.trading212({ key: store.secret('t212Key:' + a.id), secret: store.secret('t212Secret:' + a.id), acctId: a.id, label: a.label });
    return `Connected · ${a.label} · £${Math.round(r.account.bal).toLocaleString('en-GB')} · ${r.positions.length} positions`;
  }
  if (which === 'starling') { const r = await finance.starling({ token: store.secret('starlingToken') }); return `Connected · ${r.length} account(s)`; }
  if (which === 'cdc') { const r = await finance.cryptocom({ key: store.secret('cdcKey'), secret: store.secret('cdcSecret') }); return `Connected · ≈ £${Math.round(r.bal).toLocaleString('en-GB')}`; }
  if (which === 'icloud') { const r = await icloud.fetchEvents({ user: s.icloudUser, appPassword: store.secret('icloudAppPassword'), from: now, to: now + 14 * 86400000 }); return `Connected · ${r.length} events in the next 2 weeks`; }
  if (which === 'outlook') { const r = await fetchIcsUrl(s.outlookIcsUrl, 'outlook', now, now + 14 * 86400000); return `Connected · ${r.length} events in the next 2 weeks`; }
  if (which === 'market') { const r = await yahoo.quote('^GSPC'); return `Working · S&P 500 ${r.price.toLocaleString('en-GB', { maximumFractionDigits: 0 })}`; }
  if (which === 'news') { const feeds = (s.newsFeeds || []).filter((f) => f.on); let n = 0; const bad = []; for (const f of feeds) { try { n += (await news.fetchFeed(f.url, f.name)).length; } catch (e) { bad.push(f.name); } } await sync.syncNews(); if (!n) throw new Error('No headlines came back' + (bad.length ? ' from ' + bad.join(', ') : '')); return `Working · ${n} headlines${bad.length ? ' · failed: ' + bad.join(', ') : ''}`; }
  if (which === 'snaptrade') {
    const cfg = { clientId: s.snapClientId, consumerKey: store.secret('snapKey') };
    const r = await snap.accounts(cfg);
    if (!r.length) return 'Keys work · no brokers linked yet — press Link a broker';
    const parts = [];
    for (const a of r) { let h = '?'; try { h = (await snap.positions(cfg, a.snapId, a.crypto)).length; } catch (e) { h = 'error: ' + e.message; } parts.push(`${a.broker || 'Broker'} ${a.name}: ${h} holdings${a.disabled ? ' (connection broken — reconnect)' : ''}`); }
    await sync.syncFinance(); sync.syncTrades().then(push).catch(() => {});
    return `Connected · ${parts.join(' · ')}`;
  }
  if (which === 'enablebanking') { const r = await eb.banks(ebCfg()); return `Keys work · ${r.length} UK banks available`; }
  if (which === 'spotify') { const r = await spotify.nowPlaying(sync.spotifyCreds()); return r.title ? `Connected · ${r.title}` : 'Connected · nothing playing'; }
  throw new Error('Nothing to test');
}));

ipcMain.handle('market:series', ok((symbol) => sync.getSeries(symbol)));
ipcMain.handle('spotify:now', ok(() => (store.secret('spotifyRefresh') ? spotify.nowPlaying(sync.spotifyCreds()) : null)));
ipcMain.handle('spotify:control', ok(async (action, arg) => { await spotify.control(sync.spotifyCreds(), action, arg); await new Promise((r) => setTimeout(r, 350)); return spotify.nowPlaying(sync.spotifyCreds()); }));
ipcMain.handle('spotify:playlists', ok(() => spotify.playlists(sync.spotifyCreds())));
ipcMain.handle('briefing:make', ok(async () => { const b = await sync.makeBriefing({ manual: true }); push(); return b; }));
ipcMain.handle('open:external', ok((url) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return true; }));
ipcMain.handle('open:data', ok(() => shell.openPath(app.getPath('userData'))));
ipcMain.handle('update:check', ok(async () => {
  if (!updater) throw new Error(update.state === 'dev' ? 'Updates work in the installed app, not in development mode' : 'Updater unavailable');
  await updater.checkForUpdates(); return { ...update };
}));
ipcMain.handle('update:install', ok(() => { if (!updater || update.state !== 'ready') throw new Error('No update is ready yet'); quitting = true; setImmediate(() => updater.quitAndInstall(false, true)); return true; }));

// ---------------- Lifecycle ----------------
app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { /* stay in the tray */ });

app.whenReady().then(() => {
  if (!gotLock) return;
  store.load();
  const ju = store.local().justUpdated;
  if (ju) {
    if (ju.hidden) startHidden = true;
    store.setLocal({ justUpdated: null });
    setTimeout(() => { if (Notification.isSupported()) new Notification({ title: "Yash's Command Centre updated", body: `Now on version ${app.getVersion()}.` }).show(); }, 4000);
  }
  applyLoginItem();
  createWindow();
  buildTray();
  globalShortcut.register('Control+Shift+Y', showWindow);
  sync.start((extra) => push(extra));
  setupUpdates();
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); sync.stop(); });
