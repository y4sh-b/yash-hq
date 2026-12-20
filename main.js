// YASH HQ — Electron main process: window, system tray, start with Windows, background sync and IPC.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, shell, globalShortcut, nativeTheme, Notification, powerMonitor } = require('electron');
const path = require('path');
const store = require('./src/store');
const sync = require('./src/sync');
const google = require('./src/connectors/google');
const spotify = require('./src/connectors/spotify');
const finance = require('./src/connectors/finance');
const icloud = require('./src/connectors/icloud');
const { fetchIcsUrl } = require('./src/connectors/ics');
const yahoo = require('./src/connectors/yahoo');
const news = require('./src/connectors/news');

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

function snapshot() {
  return {
    settings: store.settings(), cache: store.cache(), local: store.local(),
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
  const allowed = ['tasks', 'habits', 'habitLog', 'journal', 'manual', 'allowances', 'focusLog', 'themeOverrides', 'customThemes'];
  const clean = {};
  for (const k of Object.keys(patch || {})) if (allowed.includes(k)) clean[k] = patch[k];
  store.setLocal(clean);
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
ipcMain.handle('disconnect', ok((which) => {
  const map = { google: ['googleRefresh'], spotify: ['spotifyRefresh'], icloud: ['icloudAppPassword'], starling: ['starlingToken'], cdc: ['cdcKey', 'cdcSecret'], market: ['twelveKey'], claude: ['anthropicKey'] };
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
