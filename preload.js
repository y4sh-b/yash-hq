// The only bridge between the interface and the system. The interface never sees your API secrets.
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('yash', {
  getState: () => call('state:get'),
  syncNow: () => call('sync:now'),
  setSettings: (p) => call('settings:set', p),
  setSecret: (n, v) => call('secret:set', n, v),
  setLocal: (p) => call('local:set', p),
  connectGoogle: () => call('connect:google'),
  connectSpotify: () => call('connect:spotify'),
  disconnect: (w) => call('disconnect', w),
  test: (w) => call('test', w),
  bankList: () => call('bank:list'),
  bankMakeKey: () => call('bank:makeKey'),
  bankConnect: (name) => call('bank:connect', name),
  bankRemove: (name) => call('bank:remove', name),
  brokerConnect: () => call('broker:connect'),
  brokerRefresh: () => call('broker:refresh'),
  runSetups: () => call('setups:run'),
  importCsv: (id, text, name) => call('import:csv', id, text, name),
  importPdf: (id, bytes, name) => call('import:pdf', id, bytes, name),
  restoreAccounts: () => call('accounts:restore'),
  analyseSector: (key) => call('sector:analyse', key),
  stockResearch: (sym, force) => call('stock:research', sym, force),
  syncThemes: () => call('themes:sync'),
  refreshQuotes: () => call('tracked:quotes'),
  bizConnect: (id, platform, fields) => call('biz:connect', id, platform, fields),
  bizSync: (id) => call('biz:sync', id),
  bizDisconnect: (id) => call('biz:disconnect', id),
  series: (s) => call('market:series', s),
  spotifyNow: () => call('spotify:now'),
  spotifyControl: (a, arg) => call('spotify:control', a, arg),
  spotifyPlaylists: () => call('spotify:playlists'),
  makeBriefing: () => call('briefing:make'),
  openExternal: (u) => call('open:external', u),
  openDataFolder: () => call('open:data'),
  checkUpdates: () => call('update:check'),
  installUpdate: () => call('update:install'),
  onUpdate: (fn) => ipcRenderer.on('state:update', (_e, s) => fn(s))
});
