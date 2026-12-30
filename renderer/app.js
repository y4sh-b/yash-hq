/* YASH HQ — interface. Runs sandboxed; talks to the system only through window.yash (preload.js). */
'use strict';

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = (n, dp = 0) => (n < 0 ? '−£' : '£') + Math.abs(Number(n) || 0).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const pct = (n) => (n >= 0 || Math.abs(n) < 0.05 ? '+' : '−') + Math.abs(n).toFixed(1) + '%';
const hm = (ms) => new Date(ms).toTimeString().slice(0, 5);
const dayStart = (off = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + off).getTime(); };
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ago = (ms) => { if (!ms) return 'never'; const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; if (m < 48 * 60) return Math.round(m / 60) + ' h ago'; const d = Math.round(m / 1440); return d < 60 ? d + ' days ago' : Math.round(d / 30) + ' months ago'; };
const hexA = (hex, a) => { const n = parseInt(String(hex || '#80E4FF').slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const uid = () => Math.random().toString(36).slice(2, 10);
const SRC = { google: ['Google', '#A78BFA'], icloud: ['iCloud', '#80E4FF'], outlook: ['Outlook', '#7AA2F7'], ics: ['Calendar link', '#D4B47B'], local: ['Local', '#6EE7B7'] };
const srcOf = (s) => SRC[s] || ['Calendar', '#8996A8'];

const svgIcon = (d, size = 20, sw = 1.6) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// ---------------------------------------------------------------- state
let D = null; // snapshot from the main process
let mouseDown = false;
const UI = {
  view: 'home', wtab2: 'today', area: 'all', prange: '1Y', focusEnd: null, focusLeft: null, hacct: 'all', range: '1Y', wtab: 'overview', sym: null, bars: null, barsErr: '',
  ind: { sma: true, ema: false, bb: false }, dview: 'day', dayOff: 0, focus: false, openEv: null,
  pal: false, q: '', sel: 0, ai: false, orb: 'idle', msgs: [], verseOff: 0, medi: 300, mediOn: false,
  sp: null, spLists: null, toast: '', stab: 'connections', pending: false, results: {}
};

// ---------------------------------------------------------------- derived data
function accounts() {
  const live = (D.cache.accounts || []).map((a) => ({ ...a, live: true }));
  const manual = (D.local.manual || []).filter((a) => (Number(a.bal) || Number(a.notional)) && !replacedByLive(a, live)).map((a) => ({ ...a, live: false, entered: Number(a.bal) || 0, bal: accrued(a) }));
  return [...live, ...manual];
}
// A manual balance is ignored once the same provider is connected live (open banking or SnapTrade).
function replacedByLive(m, live) {
  const n = String(m.name || '').toLowerCase().split(/\s+/)[0];
  if (!n || m.id === 't212cfd') return false;
  return live.some((a) => /^(eb|snap):/.test(String(a.id)) && String(a.name || '').toLowerCase().includes(n) && (m.cat !== 'Liability' || a.cat === 'Liability'));
}
// A cash account with an interest rate grows between your updates (daily compounding of the AER).
function accrued(a) {
  const bal = Number(a.bal) || 0, rate = Number(a.rate) || 0;
  if (!rate || !a.updated || bal <= 0) return bal;
  const days = Math.max(0, (Date.now() - a.updated) / 864e5);
  return Math.round(bal * Math.pow(1 + rate / 100, days / 365) * 100) / 100;
}
const BANK_RE = /hsbc|chase|amex|american express|barclays|lloyds|natwest|santander|monzo|nationwide|halifax|first direct|tsb|virgin money|revolut|metro bank|co-?op|kroger|marcus|chip|zopa|atom|tesco bank/i;
const BROKER_RE = /hargreaves|\bhl\b|robinhood|coinbase|vanguard|aj bell|interactive brokers|kraken|etoro|freetrade|fidelity|ii\b|interactive investor/i;
// How a manual account can be connected, if at all.
function connectRoute(m) {
  const n = `${m.name} ${m.type}`;
  if (replacedByLive(m, D.cache.accounts || [])) return { live: true, how: 'Connected', note: 'Updating automatically' };
  if (/trading ?212/i.test(m.name)) return { how: 'No API', note: /cfd/i.test(n) ? 'Trading 212 has no API for CFD accounts' : /sipp|pension/i.test(n) ? 'Trading 212 has no API for SIPPs yet' : /cash/i.test(n) ? 'Trading 212 has no API for the Cash ISA' : 'Connect it under Trading 212 above', manual: true };
  if (/nutmeg/i.test(m.name)) return { how: 'No API', note: 'Nutmeg only shares data with partner apps — update the value and import statements', manual: true, nutmeg: true };
  if (BANK_RE.test(m.name)) return { how: 'Open banking', conn: 'enablebanking', note: 'Can update automatically' };
  if (BROKER_RE.test(m.name)) return { how: 'SnapTrade', conn: 'snaptrade', note: 'Can update automatically' };
  return { how: 'Manual', note: 'No automatic connection known', manual: true };
}
function staleManual() { return (D.local.manual || []).filter((m) => (Number(m.bal) || Number(m.notional)) && !replacedByLive(m, D.cache.accounts || []) && (!m.updated || Date.now() - m.updated > 30 * 864e5)); }
const isInv = (a) => !!(a && (a.t212 || a.snap));
const acctShort = (a) => a.t212 ? a.type : `${a.name} · ${a.type}`;
function totals() {
  const acc = accounts();
  let nw = 0, assets = 0, liab = 0; const byCat = {};
  for (const a of acc) {
    const b = Number(a.bal) || 0; nw += b;
    if (b < 0) { liab += b; continue; }
    assets += b;
    // Crypto held inside a brokerage account (e.g. Robinhood) counts as crypto, not shares.
    const cv = a.cat !== 'Crypto' ? Math.min(b, Number(a.cryptoValue) || 0) : 0;
    if (cv > 0) byCat.Crypto = (byCat.Crypto || 0) + cv;
    byCat[a.cat || 'Other'] = (byCat[a.cat || 'Other'] || 0) + b - cv;
  }
  return { nw, assets, liab, byCat, acc };
}
function netHistory() {
  const h = (D.local.history || []).slice();
  const t = totals().nw;
  if (t) { const k = dayKey(); const i = h.findIndex((x) => x.d === k); if (i >= 0) h[i] = { d: k, v: t }; else h.push({ d: k, v: t }); }
  return h;
}
function events() { return (D.cache.events || []).slice().sort((a, b) => a.start - b.start); }
function dayEvents(off) { const s = dayStart(off), e = s + 86400000; return events().filter((x) => x.start < e && x.end > s); }
function withClashes(list) {
  const timed = list.filter((e) => !e.allDay);
  return list.map((e) => ({ ...e, clash: !e.allDay && timed.some((o) => o.id !== e.id && e.start < o.end && o.start < e.end) }));
}
function openTasks(area) { return (D.local.tasks || []).filter((t) => !t.done && (!area || t.area === area)); }
function quotesList() { return (D.settings.watchlist || []).map((s) => (D.cache.quotes || {})[s]).filter(Boolean); }
function statusSummary() {
  const st = D.cache.status || {}; const keys = Object.keys(st);
  const bad = keys.filter((k) => !st[k].ok);
  return { total: keys.length, bad, ok: keys.length - bad.length };
}
function verse() { const vs = window.VERSES; const d = new Date(); const doy = Math.floor((dayStart() - new Date(d.getFullYear(), 0, 0)) / 86400000); return vs[(((doy + UI.verseOff) % vs.length) + vs.length) % vs.length]; }
function greeting() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function upcoming() { const now = Date.now(); return events().filter((e) => !e.allDay && e.end > now).slice(0, 6); }

// ---------------------------------------------------------------- shell
const SECTIONS = [['home', 'Command Centre'], ['money', 'Net Worth'], ['dharma', 'Dharma'], ['settings', 'Settings']];
const MARK = (s = 34) => `<svg width="${s}" height="${s}" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="mkb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#80E4FF" stop-opacity=".9"/><stop offset=".55" stop-color="#80E4FF" stop-opacity=".08"/><stop offset="1" stop-color="#80E4FF" stop-opacity=".35"/></linearGradient></defs><rect x="1.5" y="1.5" width="45" height="45" rx="13" fill="#0B0F16" stroke="url(#mkb)" stroke-width="1.2"/><path d="M13.5 12.5 L24 25 L34.5 12.5" fill="none" stroke="#F2F5F9" stroke-width="4.4" stroke-linecap="square"/><path d="M24 24 V35.5" stroke="#F2F5F9" stroke-width="4.4" stroke-linecap="square"/><rect x="29.5" y="32.6" width="6.5" height="3" rx=".6" fill="#80E4FF"/></svg>`;

function render(quiet = false) {
  if (!D) return;
  if (quiet && UI.view === 'settings') { UI.pending = false; return; }
  const a = document.activeElement;
  if (quiet && ((a && $('#app').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || mouseDown)) { UI.pending = true; return; }
  UI.pending = false;
  const keepMain = $('#main') ? $('#main').scrollTop : 0;
  $('#app').innerHTML = `<div class="shell ${UI.view === 'dharma' ? 'dharma' : ''} ${D.settings.reducedMotion ? 'rm' : ''} ${quiet ? 'quiet' : ''}">${topbarHtml()}<main class="page" id="main"><div class="pagewrap">${viewHtml()}</div></main></div>`;
  document.body.classList.toggle('rm', !!D.settings.reducedMotion);
  if ($('#main')) $('#main').scrollTop = keepMain;
  afterRender();
}

function topbarHtml() {
  const u = D.update || {};
  const s = statusSummary();
  const health = !s.total ? '#8996A8' : s.bad.length ? '#FB7185' : '#6EE7B7';
  const tip = (D.syncing ? 'Syncing…' : 'Synced ' + ago(D.cache.lastSync) + ' · click to refresh') + (s.bad.length ? ` · ${s.bad.length} connection${s.bad.length > 1 ? 's need' : ' needs'} attention` : '');
  return `<header class="topbar">
    <button class="brandbtn" data-act="go" data-arg="home" aria-label="Yash's Command Centre">${MARK(34)}<span class="wm"><b>YASH</b><small>Command Centre</small></span></button>
    <nav class="sections" aria-label="Sections">${SECTIONS.map(([id, l], i) => `<button class="${UI.view === id ? 'on' : ''}" data-act="go" data-arg="${id}" title="${l} · press ${i + 1}"${UI.view === id ? ' aria-current="page"' : ''}>${l}</button>`).join('')}</nav>
    <div class="tbr"><div class="clocks" id="clocks">${clocksHtml()}</div>${u.state === 'ready' ? `<button class="updpill" data-act="installUpdate">Update ${esc(u.version)} · Restart</button>` : ''}
      <button class="iconbtn2" data-act="syncNow" title="${esc(tip)}" aria-label="${esc(tip)}"><span class="dot ${D.syncing ? 'pulse' : ''}" style="background:${health};box-shadow:0 0 8px ${health};margin:0"></span></button>
      <button class="iconbtn2" data-act="openPal" aria-label="Search and commands, Ctrl K" title="Search and commands · Ctrl K">${svgIcon('M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-3.5-3.5', 17, 1.8)}</button>
      <button class="orb sm ${UI.orb}" data-act="openAI" aria-label="Open YASH AI"><span class="r1"></span><span class="r2"></span><span class="core"></span></button></div>
  </header>`;
}

function pageHead(title, sub, right = '') {
  const d = new Date();
  return `<div class="phead"><div class="col" style="min-width:0"><span class="lbl" id="clock">${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${hm(Date.now())}</span><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right}</div>`;
}
function subTabs(cur, act, list) { return `<div class="tabs">${list.map(([k, l]) => `<button class="${cur === k ? 'on' : ''}" data-act="${act}" data-arg="${k}">${l}</button>`).join('')}</div>`; }

function fmtPrice(p) { return p >= 1000 ? p.toLocaleString('en-GB', { maximumFractionDigits: 0 }) : p >= 10 ? p.toFixed(2) : p.toFixed(4); }

// Spotify lives on the Command Centre as a panel (not in the top bar).
function spotifyBody() {
  if (!D.secrets.spotifyRefresh) return `<div class="empty" style="padding:14px">Control your music from here while you work. <button class="linkbtn" data-act="settingsTab" data-arg="connections">Connect Spotify →</button></div>`;
  const s = UI.sp || {};
  const note = svgIcon('M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0a3 3 0 0 1 6 0M21 16a3 3 0 1 1-6 0a3 3 0 0 1 6 0', 20);
  const lists = UI.spLists;
  const listHtml = lists ? `<div class="splists">${lists.length ? lists.slice(0, 8).map((p, i) => `<button class="splist" data-act="spPlay" data-arg="${i}">${svgIcon('M8 5l11 7-11 7z', 11, 2)}<span class="t">${esc(p.name)}</span></button>`).join('') : '<span class="smuted" style="padding:6px 0">No playlists found.</span>'}</div>` : '';
  if (!s.title) {
    return `<div class="spnow"><span class="spart">${note}</span><div class="col g4" style="flex:1;min-width:0"><b class="sptitle">${s.error ? 'Spotify unavailable' : 'Nothing playing'}</b><span class="smuted">${esc(s.error || 'Open Spotify on any device, or pick a playlist')}</span></div><button class="spb spplay" data-act="sp" data-arg="play" aria-label="Resume playback">${svgIcon('M8 5l11 7-11 7z', 14, 2)}</button></div>${listHtml}`;
  }
  const pctDone = s.duration ? Math.min(100, (s.progress || 0) / s.duration * 100) : 0;
  return `<div class="spnow">${s.art ? `<img class="spart" src="${esc(s.art)}" alt="">` : `<span class="spart">${note}</span>`}
    <div class="col g4" style="flex:1;min-width:0"><b class="sptitle" title="${esc(s.title)}">${esc(s.title)}</b><span class="smuted sptx" title="${esc(s.artist || '')}">${esc(s.artist || '')}</span>${s.device ? `<span class="smuted sptx">On ${esc(s.device)}</span>` : ''}</div>
    <div class="spctl"><button class="spb" data-act="sp" data-arg="previous" aria-label="Previous track">${svgIcon('M19 20L9 12l10-8zM5 19V5', 14, 2)}</button><button class="spb spplay" data-act="sp" data-arg="${s.playing ? 'pause' : 'play'}" aria-label="${s.playing ? 'Pause' : 'Play'}">${svgIcon(s.playing ? 'M7 5h3v14H7zM14 5h3v14h-3z' : 'M8 5l11 7-11 7z', 14, 2)}</button><button class="spb" data-act="sp" data-arg="next" aria-label="Next track">${svgIcon('M5 4l10 8-10 8zM19 5v14', 14, 2)}</button></div></div>
    <div class="spbar" role="progressbar" aria-label="Track progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pctDone)}"><i style="width:${pctDone.toFixed(1)}%"></i></div>${listHtml}`;
}
function spotifyHtml() {
  const right = D.secrets.spotifyRefresh ? `<button class="tpr linkbtn" data-act="spLists">${UI.spLists ? 'Hide playlists' : 'Playlists'}</button>` : '';
  return panel('Now playing', `<div id="sp">${spotifyBody()}</div>`, right, 'spotify');
}

function viewHtml() {
  if (UI.view === 'home') return homeView();
  if (UI.view === 'money') return moneyView();
  if (UI.view === 'dharma') return dharmaView();
  if (UI.view === 'settings') return settingsView();
  return homeView();
}

// ---------------------------------------------------------------- motivation: day score, streaks, focus
function streak(h) {
  const log = D.local.habitLog || {};
  let n = 0; let off = log[dayKey()] && log[dayKey()][h] ? 0 : -1;
  for (;;) { const k = dayKey(new Date(dayStart(off))); if (log[k] && log[k][h]) { n++; off--; } else break; if (n > 999) break; }
  return n;
}
function focusToday() { return Number((D.local.focusLog || {})[dayKey()] || 0); }
function dayScore() {
  const tasks = D.local.tasks || [];
  const key = tasks.filter((t) => t.key && (!t.done || t.doneDay === dayKey()));
  const done = key.filter((t) => t.done).length;
  const habits = D.local.habits || []; const log = (D.local.habitLog || {})[dayKey()] || {};
  const hd = habits.filter((h) => log[h]).length;
  const t = key.length ? done / key.length : 0, hb = habits.length ? hd / habits.length : 0, f = Math.min(focusToday(), 4) / 4;
  return Math.round(t * 40 + hb * 40 + f * 20);
}
function ring(pctVal, size, stroke, color, inner) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, pctVal)));
  return `<div class="ringwrap" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="${stroke}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})" class="ringarc"/></svg><div class="ringin">${inner}</div></div>`;
}
const FOCUS_MIN = 25;
function focusRemaining() { return UI.focusEnd ? Math.max(0, Math.round((UI.focusEnd - Date.now()) / 1000)) : (UI.focusLeft != null ? UI.focusLeft : FOCUS_MIN * 60); }
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function focusCard() {
  const rem = focusRemaining();
  return `<section class="card col g12 focuscard" style="align-items:center;text-align:center"><span class="lbl" style="align-self:flex-start">Focus</span>
    <div id="focusRing">${ring(rem / (FOCUS_MIN * 60), 150, 6, UI.focusEnd ? '#80E4FF' : 'rgba(128,228,255,.45)', `<span class="mono" id="focusTime" style="font-size:32px;font-weight:300">${mmss(rem)}</span><span class="muted" style="font-size:11px">${UI.focusEnd ? 'deep work' : 'ready'}</span>`)}</div>
    <div class="row g8"><button class="btn ${UI.focusEnd ? '' : 'primary'}" data-act="focusToggle">${UI.focusEnd ? 'Pause' : rem < FOCUS_MIN * 60 ? 'Resume' : 'Start 25 min'}</button>${rem < FOCUS_MIN * 60 ? '<button class="btn" data-act="focusReset">Reset</button>' : ''}</div>
    <span class="muted" style="font-size:12px">${focusToday()} session${focusToday() === 1 ? '' : 's'} today${D.secrets.spotifyRefresh ? ' · starts your Spotify' : ''}</span></section>`;
}

function insight() {
  const t = totals();
  const today = withClashes(dayEvents(0));
  const clash = today.filter((e) => e.clash);
  const stale = staleManual();
  if (stale.length) return `${stale.length} balance${stale.length > 1 ? 's' : ''} (${stale.slice(0, 3).map((m) => esc(m.name + ' ' + m.type)).join(', ')}${stale.length > 3 ? '…' : ''}) ${stale.length > 1 ? 'haven\'t' : 'hasn\'t'} been updated for over a month. <button class="linkbtn" data-act="openUpdate">Update now →</button>`;
  const exp = t.acc.find((a) => a.expires && new Date(a.expires).getTime() - Date.now() < 10 * 864e5);
  if (exp) return `Your open-banking access to ${esc(exp.name)} ${new Date(exp.expires).getTime() < Date.now() ? 'has expired' : 'ends ' + new Date(exp.expires).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} — reconnect it in Settings → Connections → Banks &amp; cards to keep its balance live.`;
  if (clash.length >= 2) return `${esc(clash[0].title)} overlaps ${esc(clash[1].title)} today — worth moving one.`;
  const cash = t.byCat.Cash || 0;
  if (t.assets > 0 && cash / t.assets > 0.45) return `Cash is ${Math.round(cash / t.assets * 100)}% of your assets. If some of it is long-term money, your ISA allowance has ${gbp(Math.max(0, 20000 - (D.local.allowances.isaUsed || 0)))} left this tax year.`;
  const cfd = (D.local.manual || []).find((a) => a.id === 't212cfd' && Number(a.notional));
  if (cfd && t.nw > 0) return `Your CFD notional exposure (${gbp(cfd.notional)}) is ${(cfd.notional / t.nw * 100).toFixed(0)}% of your net worth. A 5% move against it costs about ${gbp(cfd.notional * 0.05)}.`;
  const nx = upcoming()[0];
  if (nx && nx.start - Date.now() > 2 * 3600000 && nx.start < dayStart(1)) return `You have ${Math.round((nx.start - Date.now()) / 3600000)} clear hours before ${esc(nx.title)} — good time for deep work.`;
  return '';
}

function rangeSlice(h) {
  const days = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366, ALL: 100000 }[UI.range];
  const cut = Date.now() - days * 86400000;
  return h.filter((x) => new Date(x.d).getTime() >= cut);
}

function linePath(vals, W, H, pad, mn, mx) {
  return vals.map((v, i) => `${i ? 'L' : 'M'}${(vals.length === 1 ? W : i / (vals.length - 1) * W).toFixed(1)} ${(H - pad - (v - mn) / ((mx - mn) || 1) * (H - 2 * pad)).toFixed(1)}`).join('');
}

function heroChart(id) {
  const h = rangeSlice(netHistory());
  if (h.length < 2) return `<div class="chart" style="display:grid;place-items:center"><div class="empty" style="text-align:center;max-width:420px">${h.length ? 'Your net-worth history starts today. YASH HQ records a snapshot every day, so this chart fills in automatically.' : 'Connect an account or enter balances in Settings → Accounts to start your net-worth history.'}</div></div>`;
  const vals = h.map((x) => x.v);
  const mn = Math.min(...vals) * 0.995, mx = Math.max(...vals) * 1.005;
  const d = linePath(vals, 1000, 300, 16, mn, mx);
  UI.chartData = { h, mn, mx };
  return `<div class="chart" id="${id}" data-hover="1"><svg viewBox="0 0 1000 300" preserveAspectRatio="none" role="img" aria-label="Net worth history">
    <defs><linearGradient id="g_${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#80E4FF" stop-opacity=".22"/><stop offset="1" stop-color="#80E4FF" stop-opacity="0"/></linearGradient></defs>
    <path d="${d}L1000 300L0 300Z" fill="url(#g_${id})"/><path class="draw" d="${d}" fill="none" stroke="#80E4FF" stroke-width="2" vector-effect="non-scaling-stroke" style="filter:drop-shadow(0 0 8px rgba(128,228,255,.5))"/></svg><div class="hov"></div></div>`;
}

const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
// Provider logos: each company's own site icon, loaded from their domain. Falls back to initials offline.
function logo(a, size = 34) {
  const ini = esc(initials(a.name));
  const tint = CAT_COLOR[a.cat] || '#80E4FF';
  const fb = `<span class="badge" style="width:${size}px;height:${size}px;background:${hexA(tint, 0.12)};color:${tint};font-size:${Math.max(9, Math.round(size / 3.2))}px">${ini}</span>`;
  const dom = String(a.logo || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(dom)) return fb;
  return `<span class="logo" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.28)}px"><img data-logo="1" data-ini="${ini}" data-tint="${tint}" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(dom)}&sz=128" alt="${esc(a.name)} logo"></span>`;
}
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.dataset.logo) return;
  const next = (img.dataset.next || '').split(' ').filter(Boolean);
  if (next.length) { img.dataset.next = next.slice(1).join(' '); img.src = next[0]; return; }
  const box = img.parentElement; const tint = img.dataset.tint || '#80E4FF';
  box.className = 'badge'; box.style.background = hexA(tint, 0.12); box.style.color = tint; box.textContent = img.dataset.ini;
}, true);

// ---------------------------------------------------------------- Market sessions (exchange hours in their own time zones)
const HOLIDAYS = {
  LSE: ['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'],
  US: ['2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']
};
const HALF = { LSE: { '2026-12-24': 750, '2026-12-31': 750, '2027-12-24': 750, '2027-12-31': 750 }, US: { '2026-12-24': 780, '2027-11-26': 780 } };
const TZF = {};
function zoned(tz, ts = Date.now()) {
  const f = TZF[tz] || (TZF[tz] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }));
  const o = {}; for (const p of f.formatToParts(new Date(ts))) o[p.type] = p.value;
  return { key: `${o.year}-${o.month}-${o.day}`, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday), min: Number(o.hour) * 60 + Number(o.minute), hm: `${o.hour}:${o.minute}` };
}
const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const wdOf = (key) => new Date(key + 'T12:00:00Z').getUTCDay();
function tradingDay(m, key) { const wd = wdOf(key); return wd > 0 && wd < 6 && !(m.hol && HOLIDAYS[m.hol].includes(key)); }
const dur = (mins) => { mins = Math.max(0, Math.round(mins)); const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), mm = mins % 60; return d ? `${d}d ${h}h` : h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm}m`; };
function session(m, ts = Date.now()) {
  const z = zoned(m.tz, ts);
  if (m.always) return { state: 'open', label: 'Open 24/7', local: z.hm, sub: 'Always trading' };
  const close = (m.hol && HALF[m.hol][z.key]) || m.close;
  const today = tradingDay(m, z.key);
  if (today && z.min >= m.open && z.min < close) return { state: 'open', label: 'Open', local: z.hm, sub: `Closes in ${dur(close - z.min)}${close !== m.close ? ' · half day' : ''}` };
  if (today && m.pre && z.min >= m.pre && z.min < m.open) return { state: 'pre', label: 'Pre-market', local: z.hm, sub: `Opens in ${dur(m.open - z.min)}` };
  if (today && m.post && z.min >= close && z.min < m.post) return { state: 'post', label: 'After hours', local: z.hm, sub: `Until ${String(Math.floor(m.post / 60)).padStart(2, '0')}:00` };
  // Next open
  let wait = today && z.min < m.open ? m.open - z.min : null;
  if (wait == null) { for (let k = 1; k < 12; k++) { if (tradingDay(m, addDays(z.key, k))) { wait = (1440 - z.min) + (k - 1) * 1440 + m.open; break; } } }
  const why = !today ? (m.hol && HOLIDAYS[m.hol].includes(z.key) ? 'Holiday' : 'Weekend') : 'Closed';
  return { state: 'closed', label: why === 'Closed' ? 'Closed' : `Closed · ${why}`, local: z.hm, sub: wait != null ? `Opens in ${dur(wait)}` : '' };
}
// ---------------------------------------------------------------- Command Centre (terminal layout)
function newsHtml() {
  const news = D.cache.news || [];
  const names = (D.cache.positions || []).map((p) => (p.name || '').split(/\s+/)[0]).filter((w) => w && w.length > 3);
  const mine = (n) => names.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(n.title));
  return panel('Top news', news.slice(0, 9).map((n) => `<a class="nrow" href="${esc(n.link)}" data-ext="1"><span class="mono smuted nt nb">${n.at ? hm(n.at) : ''}</span><span class="nsrc">${esc(String(n.source).split(/\s+/)[0])}</span><span class="ntt">${esc(n.title)}${mine(n) ? ' <b class="mine">HOLDING</b>' : ''}</span></a>`).join('') || '<div class="empty" style="padding:14px">Headlines arrive on the next sync.</div>', `<button class="tpr linkbtn" data-act="mtab" data-arg="markets">More →</button>`);
}
function dayHtml() {
  const nx = upcoming();
  const today = withClashes(dayEvents(0)).filter((e) => !e.allDay);
  const list = nx.slice(0, 5);
  return panel('Today', list.length ? `<table class="tt"><tbody>${list.map((e) => `<tr class="click" data-act="openEvent" data-arg="${esc(e.id)}"><td class="mono nb" style="width:110px">${e.start >= dayStart(1) ? new Date(e.start).toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' : ''}${hm(e.start)}</td><td><span class="row g8"><i class="cdot" style="background:${srcOf(e.src)[1]}"></i><span class="t">${esc(e.title)}</span>${today.find((x) => x.id === e.id && x.clash) ? '<b class="mine neg">CLASH</b>' : ''}</span></td></tr>`).join('')}</tbody></table>` : `<div class="empty" style="padding:14px">Nothing coming up. ${(D.cache.events || []).length ? '' : '<button class="linkbtn" data-act="settingsTab" data-arg="connections">Connect a calendar →</button>'}</div>`);
}
function prioritiesHtml() {
  const tasks = (D.local.tasks || []).filter((x) => x.key && (!x.done || x.doneDay === dayKey())).slice(0, 6);
  return panel('Priorities', `${tasks.map((x) => `<button class="trow" data-act="toggleTask" data-arg="${x.id}"><span class="chk ${x.done ? 'on' : ''}">${x.done ? '✓' : ''}</span><span class="t" style="${x.done ? 'color:var(--muted);text-decoration:line-through' : ''}">${esc(x.t)}</span></button>`).join('') || '<div class="empty" style="padding:10px 12px">Nothing set yet.</div>'}<div style="padding:8px 12px 10px"><label class="sr" for="quickTask">Add a priority</label><input type="text" id="quickTask" placeholder="Add a priority · Enter" class="tin"></div>`, `<span class="tpr">${tasks.filter((x) => x.done).length}/${tasks.length}</span>`);
}
function habitsHtml() {
  const habits = D.local.habits || []; const log = (D.local.habitLog || {})[dayKey()] || {};
  const rem = focusRemaining();
  return panel('Habits & focus', `<div class="row wrap g8" style="padding:12px">${habits.map((h) => { const st = streak(h); return `<button class="habit ${log[h] ? 'on' : ''}" data-act="toggleHabit" data-arg="${esc(h)}">${log[h] ? '✓ ' : ''}${esc(h)}${st ? `<span class="mono streak">${st}d</span>` : ''}</button>`; }).join('') || '<span class="empty">Add habits in Dharma.</span>'}</div>
    <div class="focusrow"><span class="mono nb" id="focusTime" style="font-size:22px">${mmss(rem)}</span><span class="smuted" style="flex:1">${UI.focusEnd ? 'Deep work in progress' : focusToday() + ' focus session' + (focusToday() === 1 ? '' : 's') + ' today'}</span><button class="btn sm ${UI.focusEnd ? '' : 'primary'}" data-act="focusToggle">${UI.focusEnd ? 'Pause' : rem < FOCUS_MIN * 60 ? 'Resume' : 'Start 25 min'}</button>${rem < FOCUS_MIN * 60 ? '<button class="btn sm" data-act="focusReset">Reset</button>' : ''}</div>`, `<span class="tpr">Day score ${dayScore()}</span>`);
}
function verseHtml() {
  const v = verse();
  return panel(`Gītā ${esc(v.ref)}`, `<button class="plain vbody" data-act="go" data-arg="dharma"><p>${esc(v.en)}</p><span class="smuted" style="font-style:italic">${esc(v.reflect)}</span></button>`, '', 'gold');
}
// ---------- Recent trades (all brokers) ----------
function sinceTrade(x) {
  const q = (D.cache.quotes || {})[x.ysym];
  if (!q || !q.price || !x.price) return null;
  let r = q.price / x.price;
  if (r > 40 && r < 160) r /= 100; else if (r > 0.006 && r < 0.025) r *= 100; // pence vs pounds
  if (r < 0.2 || r > 5) return null;
  return (r - 1) * 100;
}
const shortDate = (t) => { const d = new Date(t); const days = Math.round((dayStart(0) - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5); return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
function tradeRow(x, compact) {
  const p = { name: x.name, ticker: x.ticker, isin: x.isin, ysym: x.ysym };
  const since = sinceTrade(x);
  const buy = x.side === 'BUY';
  return `<tr><td><div class="row g10">${holdingLogo(p, compact ? 24 : 28)}<div class="col" style="min-width:0"><span class="t">${esc(x.name)}</span><span class="smuted">${shortDate(x.at)} · ${esc(x.acctLabel || '')}</span></div></div></td>
    <td class="sidecell"><span class="side ${buy ? 'buy' : 'sell'}">${buy ? 'Buy' : 'Sell'}</span></td>
    <td class="mono r">${x.gbp ? gbp(x.gbp) : '—'}</td>
    <td class="mono r ${since == null ? 'smuted' : (buy ? since : -since) >= 0 ? 'pos' : 'neg'}" title="${buy ? 'Price change since you bought' : 'Price change since you sold (negative is good)'}">${since == null ? '—' : pct(since)}</td></tr>`;
}
function recentHtml() {
  const list = (D.cache.recent || []).slice(0, 7);
  return panel('Recent trades', list.length ? `<table class="tt"><colgroup><col style="width:52%"><col style="width:16%"><col><col></colgroup><thead><tr><th>Holding</th><th></th><th class="r">Amount</th><th class="r">Since</th></tr></thead><tbody>${list.map((x) => tradeRow(x, true)).join('')}</tbody></table>` : `<div class="empty" style="padding:14px">Your latest buys and sells from Trading 212, HL and Robinhood appear here once their history has synced.</div>`, `<button class="tpr linkbtn" data-act="mtab" data-arg="investments">All →</button>`);
}
// ---------- Market movers (large UK and US companies) ----------
// ---------- Goals ----------
const GOAL_BASIS = [['networth', 'Net worth'], ['investments', 'Investments'], ['cash', 'Cash & savings'], ['lisa', 'Lifetime ISA'], ['isa', 'All ISAs']];
function goalValue(g) {
  const t = totals();
  if (g.basis === 'networth') return t.nw;
  if (g.basis === 'investments') return t.acc.filter((a) => a.cat === 'Investments').reduce((s, a) => s + a.bal, 0);
  if (g.basis === 'cash') return t.acc.filter((a) => a.cat === 'Cash').reduce((s, a) => s + a.bal, 0);
  if (g.basis === 'lisa') return t.acc.filter((a) => /lifetime/i.test(a.type || '')).reduce((s, a) => s + a.bal, 0);
  if (g.basis === 'isa') return t.acc.filter((a) => /\bisa\b|lifetime/i.test(a.type || '')).reduce((s, a) => s + a.bal, 0);
  const a = t.acc.find((x) => x.id === g.basis);
  return a ? a.bal : 0;
}
// Average monthly growth of net worth over the last ~90 days of daily snapshots.
function monthlyPace() {
  const h = netHistory(); if (h.length < 14) return null;
  const last = h[h.length - 1]; const cut = Date.now() - 92 * 864e5;
  const first = h.find((x) => new Date(x.d).getTime() >= cut) || h[0];
  const days = (new Date(last.d) - new Date(first.d)) / 864e5;
  return days >= 14 ? (last.v - first.v) / days * 30.44 : null;
}
function goalStatus(g) {
  const v = goalValue(g), target = Number(g.target) || 0;
  const left = Math.max(0, target - v);
  const months = g.date ? Math.max(0.5, (new Date(g.date) - Date.now()) / (30.44 * 864e5)) : null;
  const need = months ? left / months : null;
  const pace = g.basis === 'networth' ? monthlyPace() : null;
  const eta = pace && pace > 0 ? Date.now() + left / pace * 30.44 * 864e5 : null;
  const state = left <= 0 ? 'done' : need == null || pace == null ? 'unknown' : pace >= need ? 'on' : 'behind';
  return { v, target, left, pct: target ? Math.min(100, Math.max(0, v / target * 100)) : 0, need, pace, eta, state };
}
function goalsHtml(compact) {
  const goals = D.local.goals || [];
  if (!goals.length) return compact ? panel('Goals', `<div class="empty" style="padding:14px">Set a target — a house deposit, maxing your ISA, a net-worth milestone — and track it here. <button class="linkbtn" data-act="mtab" data-arg="progress">Add a goal →</button></div>`) : '';
  const body = goals.map(goalRow).join('');
  return compact ? panel('Goals', `<div class="col">${body}</div>`, `<button class="tpr linkbtn" data-act="mtab" data-arg="progress">Progress →</button>`) : body;
}
function goalRow(g) {
  { const st = goalStatus(g); return `<div class="goal"><div class="row between g8"><b class="t">${esc(g.name)}</b><span class="mono smuted">${gbp(st.v)} / ${gbp(st.target)}</span></div><div class="gbar"><i style="width:${st.pct.toFixed(1)}%" class="${st.state}"></i></div><div class="row between g8 smuted"><span>${st.state === 'done' ? '<span class="pos">Reached 🎉</span>' : st.need != null ? `${gbp(st.need)}/month needed${g.date ? ' by ' + new Date(g.date).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : ''}` : `${gbp(st.left)} to go`}</span><span class="${st.state === 'on' ? 'pos' : st.state === 'behind' ? 'neg' : ''}">${st.state === 'on' ? 'On track' : st.state === 'behind' ? 'Behind pace' : st.eta ? 'ETA ' + new Date(st.eta).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : st.pct.toFixed(0) + '%'}</span></div></div>`; }
}
function verseStrip() {
  const v = verse();
  return `<button class="versestrip" data-act="go" data-arg="dharma"><span class="vref">Gītā ${esc(v.ref)}</span><span class="vtext">${esc(v.en)}</span><span class="smuted">${esc(v.reflect)}</span></button>`;
}
// ================================================================ Command Centre (terminal layout)
const CCY_SYM = { USD: '$', GBP: '£', EUR: '€', INR: '₹', JPY: '¥', CHF: 'CHF ', DKK: 'kr ', SEK: 'kr ', NOK: 'kr ', HKD: 'HK$', CAD: 'C$', AUD: 'A$', BRL: 'R$', CNY: '¥' };
function fmtCcy(p, ccy) {
  if (p == null || !isFinite(p)) return '—';
  const c = String(ccy || '');
  if (c === 'GBp' || c.toUpperCase() === 'GBX') return (p >= 1000 ? p.toLocaleString('en-GB', { maximumFractionDigits: 0 }) : p.toFixed(p >= 100 ? 1 : 2)) + 'p';
  return (CCY_SYM[c.toUpperCase()] || '') + fmtPrice(p);
}
function spark(vals, w = 64, h = 18, prev = null) {
  const v = (vals || []).filter((x) => isFinite(x));
  if (v.length < 2) return '<span class="spk"></span>';
  const base = prev && isFinite(prev) ? prev : v[0];
  const mn = Math.min(...v, base), mx = Math.max(...v, base), pad = (mx - mn) * 0.08 || 1e-9;
  const y = (x) => (h - 1 - ((x - mn + pad) / (mx - mn + 2 * pad)) * (h - 2)).toFixed(1);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * w).toFixed(1)} ${y(x)}`).join('');
  return `<svg class="spk" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><line x1="0" x2="${w}" y1="${y(base)}" y2="${y(base)}" class="spkbase"/><path d="${d}" fill="none" stroke="${v[v.length - 1] >= base ? 'var(--pos)' : 'var(--neg)'}" stroke-width="1.4"/></svg>`;
}
const chgCls = (v) => (v == null || !isFinite(v) ? 'muted' : v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted');
const pctOr = (v) => (v == null || !isFinite(v) ? '—' : pct(v));

// Exchanges: trading hours in their own time zones (used for the clocks, the map and "open now").
const EXCH = [
  { id: 'LSE', name: 'London', city: 'London', tz: 'Europe/London', open: 480, close: 990, hol: 'LSE', idx: '^FTSE', short: 'FTSE' },
  { id: 'NYSE', name: 'New York', city: 'New York', tz: 'America/New_York', open: 570, close: 960, pre: 240, post: 1200, hol: 'US', idx: '^GSPC', short: 'S&P' },
  { id: 'XETRA', name: 'Frankfurt', city: 'Frankfurt', tz: 'Europe/Berlin', open: 540, close: 1050, idx: '^GDAXI', short: 'DAX' },
  { id: 'EPA', name: 'Paris', city: 'Paris', tz: 'Europe/Paris', open: 540, close: 1050, idx: '^FCHI', short: 'CAC' },
  { id: 'NSE', name: 'Mumbai', city: 'Mumbai', tz: 'Asia/Kolkata', open: 555, close: 930, idx: '^NSEI', short: 'Nifty' },
  { id: 'TSE', name: 'Tokyo', city: 'Tokyo', tz: 'Asia/Tokyo', open: 540, close: 930, idx: '^N225', short: 'Nikkei' },
  { id: 'HKEX', name: 'Hong Kong', city: 'Hong Kong', tz: 'Asia/Hong_Kong', open: 570, close: 960, idx: '^HSI', short: 'HSI' },
  { id: 'SSE', name: 'Shanghai', city: 'Shanghai', tz: 'Asia/Shanghai', open: 570, close: 900, idx: '000001.SS', short: 'SSE' },
  { id: 'ASX', name: 'Sydney', city: 'Sydney', tz: 'Australia/Sydney', open: 600, close: 960, idx: '^AXJO', short: 'ASX' },
  { id: 'TSX', name: 'Toronto', city: 'Toronto', tz: 'America/Toronto', open: 570, close: 960, idx: '^GSPTSE', short: 'TSX' },
  { id: 'B3', name: 'São Paulo', city: 'São Paulo', tz: 'America/Sao_Paulo', open: 600, close: 1020, idx: '^BVSP', short: 'Bovespa' }
];
const exch = (id) => EXCH.find((m) => m.id === id);
// Did this quote trade today in its exchange's own calendar?
const tradedToday = (q, tz) => !!(q && q.marketTime && zoned(tz, q.marketTime).key === zoned(tz).key);
function clocksHtml() {
  return [['LDN', 'LSE'], ['NYC', 'NYSE']].map(([l, id]) => { const m = exch(id); const s = session(m); return `<span class="clk ${s.state}" title="${esc(m.name)} · ${esc(s.label)}${s.sub ? ' · ' + esc(s.sub) : ''}"><i></i><b>${l}</b><span class="mono nb">${s.local}</span></span>`; }).join('');
}

// Panels: a function code (terminal style) and a title.
const CODES = { 'Recent trades': 'TRD', 'Top news': 'NEWS', Goals: 'GOAL', Today: 'CAL', Priorities: 'TASK', 'Habits & focus': 'FOCUS', 'Now playing': 'MUSIC' };
const panel = (title, body, right = '', cls = '', code = '') => `<section class="tp ${cls}"><header><span class="tph">${code || CODES[title] ? `<b class="fn">${code || CODES[title]}</b>` : ''}<span class="tpt">${title}</span></span>${right}</header><div class="tpb">${body}</div></section>`;

// ---------- KPI band ----------
function heroHtml() {
  const t = totals(); const perf = D.cache.perf || {}; const g = (perf.groups || {}).all || {}; const sp = perf.spx || {};
  const inv = accounts().filter(isInv); const invVal = inv.reduce((s, a) => s + Number(a.bal || 0), 0);
  const m1 = changeOver(D.local.history || [], 30);
  const d1 = g.d1, ytd = g.ytd, all = g.all;
  const anyOpen = ['LSE', 'NYSE', 'XETRA', 'NSE'].some((id) => session(exch(id)).state === 'open');
  const C = perf.contrib || {}; let cryptoDay = 0;
  for (const c of Object.values(C)) { const p = (D.cache.positions || []).find((x) => x.acct === c.acct && x.ticker === c.ticker); if (p && (p.kind === 'crypto' || themeOf(p) === 'Crypto') && c.per && c.per.d1) cryptoDay += c.per.d1.abs; }
  const tile = (lbl, big, sub, cls = '', act = '') => `<div class="kpi ${act ? 'click' : ''}" ${act}><span class="kl">${lbl}</span><span class="kv mono ${cls}">${big}</span><span class="ks">${sub}</span></div>`;
  const ins = insight();
  return `<section class="hero">
    ${tile('Net worth', gbp(t.nw), m1 ? `<span class="${chgCls(m1.abs)}">${sgn(m1.abs)} (${pct(m1.pct)})</span> this month` : `${gbp(t.assets)} assets · ${gbp(t.liab)} owed`, '', 'data-act="go" data-arg="money"')}
    ${tile('Today · investments', d1 ? sgn(d1.abs) : '—', d1 ? `<span class="${chgCls(d1.abs)}">${pctOr(d1.pct)}</span> · S&amp;P ${pctOr(sp.d1)}${anyOpen ? '' : ' · markets closed'}` : 'Waiting for prices', d1 ? chgCls(d1.abs) : '', 'data-act="scrollTo" data-arg="contrib"')}
    ${tile('Invested', gbp(invVal), all && all.abs != null ? `<span class="${chgCls(all.abs)}">${sgn(all.abs)}</span> all time${all.pct != null ? ` (${pct(all.pct)})` : ''}` : `${inv.length} accounts`, '', 'data-act="mtab" data-arg="investments"')}
    ${tile('Year to date', ytd && ytd.pct != null ? pct(ytd.pct) : '—', ytd ? `<span class="${chgCls(ytd.abs)}">${sgn(ytd.abs)}</span> · S&amp;P ${pctOr(sp.ytd)}` : '', ytd ? chgCls(ytd.pct) : '', 'data-act="mtab" data-arg="compare"')}
    ${tile('Cash', gbp(t.byCat.Cash || 0), `${t.acc.filter((a) => a.cat === 'Cash').length} accounts`, '', 'data-act="mtab" data-arg="accounts"')}
    ${tile('Crypto', gbp(t.byCat.Crypto || 0), cryptoDay ? `<span class="${chgCls(cryptoDay)}">${sgn(cryptoDay)}</span> today` : 'Bitcoin ' + pctOr((D.cache.quotes['BTC-USD'] || {}).changePct), '', 'data-act="mtab" data-arg="investments"')}
  </section>${ins || (perf.suspect && perf.suspect.length) ? `<div class="heronote">${ins ? `<span>${ins}</span>` : ''}${perf.suspect && perf.suspect.length ? `<span>Ignored a bad price for ${esc(perf.suspect.join(', '))} in today's figure.</span>` : ''}</div>` : ''}`;
}

// ---------- Ticker tape ----------
const TAPE = [['GC=F', 'Gold'], ['SI=F', 'Silver'], ['BZ=F', 'Brent'], ['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ether'], ['GBPUSD=X', 'GBP/USD'], ['GBPEUR=X', 'GBP/EUR'], ['GBPINR=X', 'GBP/INR'], ['^TNX', 'US 10Y'], ['^VIX', 'VIX']];
function tapeHtml() {
  const Q = D.cache.quotes || {};
  return `<div class="tape">${TAPE.map(([s, n]) => { const q = Q[s]; return `<button class="tk" data-act="pickSym" data-arg="${esc(s)}"><b>${n}</b><span class="mono">${q ? fmtPrice(q.price) : '—'}</span><span class="mono ${chgCls(q && q.changePct)}">${q ? pct(q.changePct) : ''}</span></button>`; }).join('')}</div>`;
}

// ---------- World indices ----------
const WEI = [['Americas', [['^GSPC', 'S&P 500', 'NYSE'], ['^IXIC', 'Nasdaq', 'NYSE'], ['^DJI', 'Dow Jones', 'NYSE'], ['^GSPTSE', 'S&P/TSX', 'TSX'], ['^BVSP', 'Bovespa', 'B3']]],
  ['Europe', [['^FTSE', 'FTSE 100', 'LSE'], ['^FTMC', 'FTSE 250', 'LSE'], ['^STOXX50E', 'Euro Stoxx 50', 'XETRA'], ['^GDAXI', 'DAX', 'XETRA'], ['^FCHI', 'CAC 40', 'EPA']]],
  ['Asia-Pacific', [['^NSEI', 'Nifty 50', 'NSE'], ['^BSESN', 'Sensex', 'NSE'], ['^N225', 'Nikkei 225', 'TSE'], ['^HSI', 'Hang Seng', 'HKEX'], ['000001.SS', 'Shanghai', 'SSE'], ['^AXJO', 'ASX 200', 'ASX']]]];
function weiHtml() {
  const Q = D.cache.quotes || {};
  const rows = WEI.map(([grp, list]) => `<tr class="grp"><td colspan="3">${grp}</td></tr>` + list.map(([s, n, ex]) => { const q = Q[s]; const st = session(exch(ex)).state; return `<tr class="click" data-act="pickSym" data-arg="${esc(s)}"><td><span class="row g8"><i class="sdot ${st}" title="${st === 'open' ? 'Open now' : st === 'pre' ? 'Pre-market' : 'Closed'}"></i>${n}</span></td><td class="mono r">${q ? fmtPrice(q.price) : '—'}</td><td class="mono r ${chgCls(q && q.changePct)}">${q ? pct(q.changePct) : ''}</td></tr>`; }).join('')).join('');
  const at = Object.values(Q).reduce((m, q) => Math.max(m, q.at || 0), 0);
  return panel('World indices', `<table class="tt"><colgroup><col style="width:52%"><col><col style="width:22%"></colgroup><tbody>${rows}</tbody></table>`, `<span class="tpr">${at ? ago(at) : 'Loading…'}</span>`, '', 'WEI');
}

// ---------- Where your money is (exposure) ----------
const REGION_COUNTRIES = { UK: ['United Kingdom'], US: ['United States of America'], Europe: ['Germany', 'France', 'Netherlands', 'Switzerland', 'Spain', 'Italy', 'Sweden', 'Denmark', 'Norway', 'Ireland', 'Belgium', 'Austria', 'Finland', 'Portugal', 'Poland'], India: ['India'], Japan: ['Japan'], China: ['China'], Canada: ['Canada'], 'Asia-Pacific': ['Australia', 'South Korea', 'Taiwan', 'New Zealand'], 'Other emerging': ['Brazil', 'Mexico', 'South Africa', 'Indonesia', 'Saudi Arabia', 'Thailand', 'Malaysia', 'Chile', 'Turkey', 'Philippines'] };
// Approximate country weights of a global and an emerging-markets index fund.
const MIX = { Global: { US: 0.62, Europe: 0.12, 'Asia-Pacific': 0.06, Japan: 0.055, UK: 0.035, 'Other emerging': 0.035, China: 0.03, Canada: 0.025, India: 0.02 }, EM: { 'Asia-Pacific': 0.3, China: 0.27, 'Other emerging': 0.23, India: 0.2 } };
// Where a holding's money is invested: funds by what they track, shares by where they're listed.
function regionMix(p) {
  const n = `${p.name || ''} ${p.ticker || ''}`; const y = String(p.ysym || '');
  if (p.kind === 'crypto' || /-(USD|GBP|EUR|USDT)$/.test(y)) return null;
  const fund = /etf|ucits|fund|index|tracker|trust|acc\b|dist\b|vanguard|ishares|invesco|spdr|xtrackers|amundi|wisdomtree|l&g|hsbc .*index/i.test(n) || /ETF|fund/i.test(themeOf(p));
  if (fund || /s&p|nasdaq|ftse|msci|stoxx|nifty|nikkei/i.test(n)) {
    if (/emerging/i.test(n)) return MIX.EM;
    if (/all.?world|msci world|global|world|acwi|developed/i.test(n)) return MIX.Global;
    if (/s&p ?500|nasdaq|dow jones|russell|\bus\b|u\.s\.|usa|america/i.test(n)) return { US: 1 };
    if (/ftse ?100|ftse ?250|all.?share|\buk\b|united kingdom|britain/i.test(n)) return { UK: 1 };
    if (/india|nifty|sensex/i.test(n)) return { India: 1 };
    if (/japan|nikkei|topix/i.test(n)) return { Japan: 1 };
    if (/china/i.test(n)) return { China: 1 };
    if (/europe|stoxx|euro\b|eurozone/i.test(n)) return { Europe: 1 };
    if (/pacific|asia/i.test(n)) return { 'Asia-Pacific': 1 };
    if (fund) return MIX.Global;
  }
  if (/\.L$/.test(y) || /l_EQ$/.test(p.ticker || '')) return { UK: 1 };
  if (/\.(NS|BO)$/.test(y)) return { India: 1 };
  if (/\.(DE|PA|AS|MI|MC|SW|BR|ST|CO|HE|OL|LS|IR|VI)$/.test(y) || /[dpaemsc]_EQ$/.test(p.ticker || '')) return { Europe: 1 };
  if (/\.T$/.test(y)) return { Japan: 1 };
  if (/\.(HK|SS|SZ)$/.test(y)) return { China: 1 };
  if (/\.(AX|KS|TW)$/.test(y)) return { 'Asia-Pacific': 1 };
  if (/\.(TO|V)$/.test(y)) return { Canada: 1 };
  return { US: 1 };
}
function exposure() {
  const hp = (D.cache.perf || {}).holdings || {};
  const R = {}; let crypto = 0, approx = 0;
  const add = (mix, v, d1) => { for (const [r, w] of Object.entries(mix)) { const x = R[r] = R[r] || { v: 0, dv: 0, dw: 0 }; x.v += v * w; if (d1 != null && isFinite(d1)) { x.dv += v * w * d1; x.dw += v * w; } } };
  for (const p of D.cache.positions || []) { const mix = regionMix(p); if (!mix) { crypto += p.value || 0; continue; } const h = (hp[p.acct + '|' + p.ticker] || {}).d1; add(mix, p.value || 0, h ? h.pct : null); }
  // Managed or manual investment accounts (Nutmeg, pensions) with no holdings list: assume a global mix.
  for (const a of totals().acc) if (!a.t212 && !a.snap && (a.cat === 'Investments' || a.cat === 'Pension') && a.bal > 0) { add(MIX.Global, a.bal, null); approx += a.bal; }
  const tot = Object.values(R).reduce((s, x) => s + x.v, 0);
  const list = Object.entries(R).map(([k, x]) => ({ k, v: x.v, w: tot ? x.v / tot * 100 : 0, d1: x.dw ? x.dv / x.dw : null })).sort((a, b) => b.v - a.v);
  return { list, tot, crypto, approx };
}

// ---------- World map ----------
const IDX_BY_COUNTRY = { 'United Kingdom': '^FTSE', 'United States of America': '^GSPC', Germany: '^GDAXI', France: '^FCHI', Netherlands: '^STOXX50E', Spain: '^STOXX50E', Italy: '^STOXX50E', Belgium: '^STOXX50E', Austria: '^STOXX50E', Finland: '^STOXX50E', Portugal: '^STOXX50E', Ireland: '^STOXX50E', India: '^NSEI', Japan: '^N225', China: '000001.SS', Australia: '^AXJO', Canada: '^GSPTSE', Brazil: '^BVSP' };
const LBL = { London: [-9, -7, 'end'], Paris: [-9, 14, 'end'], Frankfurt: [9, -8, 'start'], 'New York': [9, 12, 'start'], Toronto: [-9, -6, 'end'], Mumbai: [-9, 10, 'end'], Shanghai: [-9, -6, 'end'], 'Hong Kong': [9, 14, 'start'], Tokyo: [9, 2, 'start'], Sydney: [9, 4, 'start'], 'São Paulo': [9, 4, 'start'] };
function heat(v, scale = 2) {
  if (v == null || !isFinite(v)) return '#1A1A1F';
  const a = (0.18 + 0.7 * Math.min(1, Math.abs(v) / scale)).toFixed(2);
  return v >= 0 ? `rgba(74,222,128,${a})` : `rgba(248,113,113,${a})`;
}
function worldMapHtml() {
  const W = window.WORLD;
  const mode = UI.mapMode === 'exposure' ? 'exposure' : 'markets';
  const seg = `<div class="mini-seg">${[['markets', 'Markets today'], ['exposure', 'My exposure']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="mapMode" data-arg="${k}">${l}</button>`).join('')}</div>`;
  if (!W) return panel('World', '<div class="empty" style="padding:14px">Map unavailable.</div>', seg, '', 'WMAP');
  const Q = D.cache.quotes || {};
  const fill = {}; let legend = '';
  if (mode === 'markets') {
    for (const [c, s] of Object.entries(IDX_BY_COUNTRY)) { const q = Q[s]; if (q) fill[c] = [heat(q.changePct), `${c} · ${pct(q.changePct)}`]; }
    const open = EXCH.filter((m) => session(m).state === 'open').map((m) => m.name);
    legend = `<div class="maplg"><span class="row g8"><i class="sdot open"></i>${open.length ? 'Open now: ' + esc(open.join(', ')) : 'All major markets closed'}</span><span class="scale"><i style="background:${heat(-2)}"></i><i style="background:${heat(-0.5)}"></i><i style="background:#1A1A1F"></i><i style="background:${heat(0.5)}"></i><i style="background:${heat(2)}"></i><span class="smuted">−2% · +2%</span></span></div>`;
  } else {
    const ex = exposure(); const mx = Math.max(1e-9, ...ex.list.map((x) => x.w));
    for (const x of ex.list) for (const c of REGION_COUNTRIES[x.k] || []) fill[c] = [`color-mix(in srgb, var(--ice) ${Math.round(18 + 70 * Math.sqrt(x.w / mx))}%, #121216)`, `${x.k} · ${x.w.toFixed(1)}% of investments`];
    legend = ex.list.length ? `<table class="tt expo"><thead><tr><th>Region</th><th></th><th class="r">Share</th><th class="r">Value</th><th class="r">Today</th></tr></thead><tbody>${ex.list.slice(0, 8).map((x) => `<tr><td>${esc(x.k)}</td><td><div class="gbar"><i style="width:${(x.w / mx * 100).toFixed(0)}%;background:var(--ice)"></i></div></td><td class="mono r">${x.w.toFixed(1)}%</td><td class="mono r">${gbp(x.v)}</td><td class="mono r ${chgCls(x.d1)}">${pctOr(x.d1)}</td></tr>`).join('')}</tbody></table><div class="smuted" style="padding:6px 12px 10px">Funds are split by what they track (a global fund is spread across countries roughly like the FTSE All-World)${ex.approx ? `; ${gbp(ex.approx)} in managed accounts without a holdings list is assumed global` : ''}${ex.crypto ? `; crypto (${gbp(ex.crypto)}) has no country` : ''}.</div>` : '<div class="empty" style="padding:14px">Appears once your holdings have synced.</div>';
  }
  const paths = W.c.map(([n, d]) => { const f = fill[n]; return `<path d="${d}" fill="${f ? f[0] : '#141418'}"${f ? ' class="hot"' : ''}><title>${esc(f ? f[1] : n)}</title></path>`; }).join('');
  const marks = mode === 'markets' ? EXCH.map((m) => { const pt = W.pts[m.city]; if (!pt) return ''; const s = session(m); const q = Q[m.idx]; const [dx, dy, an] = LBL[m.city] || [9, 4, 'start']; return `<g class="mk ${s.state}" transform="translate(${pt[0]} ${pt[1]})"><title>${esc(m.name)} · ${esc(s.label)}${s.sub ? ' · ' + esc(s.sub) : ''}</title>${s.state === 'open' ? '<circle class="pulse" r="4"/>' : ''}<circle class="dot" r="3.4"/><text x="${dx}" y="${dy}" text-anchor="${an}"><tspan class="mkn">${esc(m.short)} </tspan><tspan class="${chgCls(q && q.changePct)}">${q ? pct(q.changePct) : ''}</tspan></text></g>`; }).join('') : '';
  return panel('World', `<div class="mapwrap"><svg viewBox="0 40 1000 430" class="wmap" role="img" aria-label="${mode === 'markets' ? 'World markets today' : 'Where your investments are'}">${paths}${marks}</svg></div>${legend}`, seg, '', 'WMAP');
}

// ---------- Performance ----------
function perfHtml() {
  const perf = D.cache.perf; const inv = accounts().filter(isInv);
  if (!inv.length) return panel('Performance', `<div class="empty" style="padding:14px">Connect a broker to see real gains here. <button class="linkbtn" data-act="settingsTab" data-arg="connections">Connect →</button></div>`, '', '', 'PORT');
  const g = perf && perf.groups ? perf.groups.all : null;
  const rows = GKEYS.map(([k, l]) => { const c = g && g[k]; const sp = perf && perf.spx ? perf.spx[k] : null; const d0 = c && c.pct != null && sp != null ? c.pct - sp : null; return `<tr><td>${l}</td><td class="mono r ${c ? chgCls(c.abs) : ''}">${c ? sgn(c.abs) : '—'}</td><td class="mono r ${c ? chgCls(c.pct) : ''}">${c ? pctOr(c.pct) : '—'}</td><td class="mono r smuted">${pctOr(sp)}</td><td class="mono r ${chgCls(d0)}">${d0 == null ? '—' : (d0 >= 0 ? '+' : '−') + Math.abs(d0).toFixed(1)}</td></tr>`; }).join('');
  return panel('Performance vs S&amp;P 500', `<table class="tt"><thead><tr><th>Period</th><th class="r">Gain</th><th class="r">Return</th><th class="r">S&amp;P</th><th class="r">vs</th></tr></thead><tbody>${rows}</tbody></table>${perf && perf.historyReady === false ? '<div class="smuted" style="padding:8px 12px">Downloading trade history… figures firm up shortly.</div>' : ''}`, `<button class="tpr linkbtn" data-act="mtab" data-arg="compare">Compare →</button>`, '', 'PORT');
}

// ---------- Today's P/L by holding (explains the headline number) ----------
function contribHtml() {
  const C = (D.cache.perf || {}).contrib || {}; const pos = D.cache.positions || [];
  const list = Object.values(C).map((c) => ({ c, d: c.per && c.per.d1, p: pos.find((x) => x.acct === c.acct && x.ticker === c.ticker) })).filter((x) => x.d && Math.abs(x.d.abs) >= 0.005);
  const total = ((((D.cache.perf || {}).groups || {}).all || {}).d1 || {}).abs;
  if (!list.length) return panel('Today by holding', `<div class="empty" style="padding:14px">No moves yet today — the markets you hold haven't traded since yesterday's close.</div>`, '', '', 'PNL');
  const ups = list.filter((x) => x.d.abs > 0).sort((a, b) => b.d.abs - a.d.abs).slice(0, 5);
  const downs = list.filter((x) => x.d.abs < 0).sort((a, b) => a.d.abs - b.d.abs).slice(0, 5);
  const row = (x) => `<tr class="click" data-act="mtab" data-arg="investments"><td><span class="row g8">${holdingLogo(x.p || { name: x.c.name, ticker: x.c.ticker, ysym: x.c.ysym, isin: x.c.isin }, 20)}<span class="t">${esc(x.c.name)}</span></span></td><td class="mono r smuted">${gbp(x.c.value)}</td><td class="mono r ${chgCls(x.d.abs)}">${sgn(x.d.abs)}</td><td class="mono r ${chgCls(x.d.pct)}">${pctOr(x.d.pct)}</td></tr>`;
  return panel('Today by holding', `<table class="tt"><colgroup><col style="width:46%"><col><col><col></colgroup><tbody>${ups.length ? `<tr class="grp"><td colspan="4">Helping</td></tr>${ups.map(row).join('')}` : ''}${downs.length ? `<tr class="grp"><td colspan="4">Hurting</td></tr>${downs.map(row).join('')}` : ''}</tbody></table><div class="smuted" style="padding:8px 12px">Change since each market's previous close. Markets that haven't opened yet count as no change (apart from currency moves).</div>`, total != null ? `<span class="tpr mono ${chgCls(total)}">${sgn(total)}</span>` : '', '', 'PNL');
}

// ---------- Allocation ----------
function allocation() {
  const pos = D.cache.positions || []; const t = totals();
  const cls = {}, cur = {};
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  for (const p of pos) {
    const th = themeOf(p);
    add(cls, p.kind === 'crypto' || th === 'Crypto' ? 'Crypto' : th === 'Commodities' ? 'Commodities' : th === 'Real estate' ? 'Property' : regionMix(p) && regionMix(p) !== null && /ETF|fund/i.test(th) ? 'Funds & ETFs' : /etf|ucits|fund|index/i.test(p.name || '') ? 'Funds & ETFs' : 'Shares', p.value);
    add(cur, String(p.ccy || 'GBP').toUpperCase().replace('GBX', 'GBP'), p.value);
  }
  for (const a of t.acc) if (!a.t212 && !a.snap && a.bal > 0) { if (a.cat === 'Cash') add(cls, 'Cash', a.bal); else if (a.cat === 'Crypto') add(cls, 'Crypto', a.bal); else if (a.cat === 'Investments' || a.cat === 'Pension') add(cls, 'Funds & ETFs', a.bal); }
  for (const a of t.acc) if ((a.t212 || a.snap) && a.cash > 0) add(cls, 'Cash', a.cash);
  const sorted = (o) => { const tot = Object.values(o).reduce((s, v) => s + v, 0); return Object.entries(o).map(([k, v]) => ({ k, v, w: tot ? v / tot * 100 : 0 })).sort((a, b) => b.v - a.v); };
  const hold = pos.slice().sort((a, b) => b.value - a.value); const invTot = pos.reduce((s, p) => s + p.value, 0);
  return { cls: sorted(cls), cur: sorted(cur), top1: hold[0] && invTot ? { name: hold[0].name, w: hold[0].value / invTot * 100 } : null, top5: invTot ? hold.slice(0, 5).reduce((s, p) => s + p.value, 0) / invTot * 100 : 0 };
}
const ALLOC_COL = { Shares: '#7DD3FC', 'Funds & ETFs': '#A78BFA', Crypto: '#F59E0B', Cash: '#4ADE80', Commodities: '#FACC15', Property: '#F472B6', GBP: '#7DD3FC', USD: '#A78BFA', EUR: '#4ADE80', INR: '#FB923C' };
function stackBar(list) { return `<div class="stack">${list.map((x) => `<i style="width:${x.w.toFixed(2)}%;background:${ALLOC_COL[x.k] || '#6B7280'}" title="${esc(x.k)} ${x.w.toFixed(1)}%"></i>`).join('')}</div><div class="stacklg">${list.slice(0, 6).map((x) => `<span><i style="background:${ALLOC_COL[x.k] || '#6B7280'}"></i>${esc(x.k)} <b class="mono">${x.w.toFixed(0)}%</b></span>`).join('')}</div>`; }
function allocationHtml() {
  const a = allocation();
  if (!a.cls.length) return panel('Allocation', '<div class="empty" style="padding:14px">Appears once your accounts have synced.</div>', '', '', 'ALLOC');
  return panel('Allocation', `<div class="col g12" style="padding:12px 14px"><div class="col g6"><span class="smuted">Asset class (incl. cash)</span>${stackBar(a.cls)}</div><div class="col g6"><span class="smuted">Currency of your holdings</span>${stackBar(a.cur)}</div><div class="row between smuted"><span>Largest holding ${a.top1 ? a.top1.w.toFixed(1) + '%' : '—'}</span><span>Top 5 ${a.top5.toFixed(0)}%</span></div>${a.top1 && a.top1.w > 20 ? `<div class="awarn">${esc(a.top1.name)} is ${a.top1.w.toFixed(0)}% of your holdings — a big single bet.</div>` : ''}<button class="linkbtn" style="align-self:flex-start" data-act="mapMode" data-arg="exposure">Country split on the map →</button></div>`, '', '', 'ALLOC');
}

// ---------- Swing setups ----------
const REG_LABEL = { uk: 'UK', eu: 'Europe', us: 'US', in: 'India' };
function setupsHtml() {
  const S = D.cache.setups;
  const scan = `<button class="tpr linkbtn" data-act="runSetups">${UI.scanning ? 'Scanning…' : 'Rescan'}</button>`;
  if (!S) return panel('Swing setups', `<div class="empty" style="padding:14px">Screens about 100 of the largest UK, European, US and Indian companies plus your own shares for swing-trade setups. Runs by itself twice a day. <button class="linkbtn" data-act="runSetups">Scan now</button></div>`, scan, '', 'SWNG');
  const list = (S.list || []).slice(0, 10);
  const rows = list.map((x) => { const bt = x.backtest || {}; return `<tr class="click" data-act="pickSym" data-arg="${esc(x.sym)}"><td><div class="col" style="min-width:0"><span class="row g8"><span class="t">${esc(x.name)}</span>${x.held ? '<b class="mine">HELD</b>' : ''}</span><span class="mono smuted">${esc(x.sym)} · ${REG_LABEL[x.region] || ''}</span></div></td><td><span class="chip ${x.setup === 'Breakout' ? 'brk' : 'pb'}">${x.setup}</span></td><td>${spark(x.spark, 72, 22)}</td><td class="mono r">${fmtCcy(x.price, x.currency)}</td><td class="mono r neg">${fmtCcy(x.stop, x.currency)}<small>−${x.riskPct.toFixed(1)}%</small></td><td class="mono r pos">${fmtCcy(x.target, x.currency)}<small>+${(2 * x.riskPct).toFixed(1)}%</small></td><td class="mono r">${bt.signals ? Math.round(bt.winRate) + '%' : '—'}<small>${bt.signals || 0} past</small></td><td class="r"><span class="score"><i style="width:${x.score}%"></i></span><span class="mono">${x.score}</span></td></tr>`; }).join('');
  return panel('Swing setups', list.length ? `<div style="overflow-x:auto"><table class="tt setups"><colgroup><col style="width:21%"><col style="width:10%"><col style="width:11%"><col><col><col><col><col style="width:12%"></colgroup><thead><tr><th>Stock</th><th>Setup</th><th>60 days</th><th class="r">Price</th><th class="r">Stop</th><th class="r">Target</th><th class="r" title="How often this exact rule hit its target before its stop on this stock in the last 2 years">Hit rate</th><th class="r">Score</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty" style="padding:14px">No stocks match the rules right now — that's normal in choppy or falling markets.</div>`,
    scan, '', 'SWNG').replace('</div></section>', `<div class="smuted setnote">Screened ${S.scanned} stocks ${ago(S.at)}. <b>Pullback</b>: uptrend (price above a rising 50-day average, 50-day above 200-day) dipping back to the 20-day average with RSI 38–58. <b>Breakout</b>: close above the 20-day high on 1.5× normal volume. Stop under the recent swing low; target = 2× the risk. Hit rate = how often the same rule reached its target before its stop on that stock over the past 2 years; only rules that made money overall on that stock are shown. A rules-based screen, not advice or a forecast — size positions so a stop-out is affordable.</div></div></section>`);
}

// ---------- Market movers (UK, Europe, US, India) ----------
const MV_REG = [['uk', 'UK', 'LSE'], ['eu', 'Europe', 'XETRA'], ['us', 'US', 'NYSE'], ['in', 'India', 'NSE']];
function marketMoversHtml() {
  const m = D.cache.movers || {};
  const reg = MV_REG.find((r) => r[0] === UI.mvR) || MV_REG[0];
  const rows = m[reg[0]] || [];
  const mine = new Set((D.cache.positions || []).map((p) => p.ysym));
  const ups = rows.filter((x) => x.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, 5);
  const downs = rows.filter((x) => x.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, 5);
  const ex = exch(reg[2]); const s = session(ex);
  const today = rows.some((x) => tradedToday(x, ex.tz));
  const note = s.state === 'open' ? `${ex.name} open · live` : today ? `${ex.name} closed · today's moves` : `${ex.name} closed · last session's moves`;
  const line = (x) => `<tr class="click" data-act="pickSym" data-arg="${esc(x.sym)}"><td><span class="row g8"><span class="t">${esc(x.name)}</span>${mine.has(x.sym) ? '<b class="mine">HELD</b>' : ''}</span></td><td>${spark(x.spark, 54, 16, x.prev)}</td><td class="mono r smuted">${fmtCcy(x.price, x.currency)}</td><td class="mono r ${chgCls(x.changePct)}">${pct(x.changePct)}</td></tr>`;
  const tabs = `<div class="mini-seg">${MV_REG.map(([k, l]) => `<button class="${reg[0] === k ? 'on' : ''}" data-act="mvR" data-arg="${k}">${l}</button>`).join('')}</div>`;
  const body = rows.length ? `<table class="tt"><colgroup><col style="width:44%"><col style="width:62px"><col><col></colgroup><tbody><tr class="grp"><td colspan="4">Risers</td></tr>${ups.length ? ups.map(line).join('') : '<tr><td colspan="4" class="smuted">None — everything is down</td></tr>'}<tr class="grp"><td colspan="4">Fallers</td></tr>${downs.length ? downs.map(line).join('') : '<tr><td colspan="4" class="smuted">None — everything is up</td></tr>'}</tbody></table><div class="smuted" style="padding:8px 12px"><i class="sdot ${s.state}"></i> ${note} · ${rows.length} largest companies · ${m.at ? ago(m.at) : ''}</div>` : '<div class="empty" style="padding:14px">Loading prices for the largest companies…</div>';
  return panel('Market movers', body, tabs, '', 'MOV');
}

// ---------- Widget registry & customisable layout ----------
const WIDGETS = {
  hero: { name: 'Key numbers', html: () => heroHtml(), span: 12 },
  tape: { name: 'Commodities, FX & crypto tape', html: () => tapeHtml(), span: 12 },
  map: { name: 'World map', html: () => worldMapHtml(), span: 8 },
  wei: { name: 'World indices', html: () => weiHtml(), span: 4 },
  perf: { name: 'Performance vs S&P 500', html: () => perfHtml(), span: 4 },
  contrib: { name: 'Today by holding', html: () => contribHtml(), span: 4 },
  alloc: { name: 'Allocation', html: () => allocationHtml(), span: 4 },
  setups: { name: 'Swing setups', html: () => setupsHtml(), span: 8 },
  movers: { name: 'Market movers', html: () => marketMoversHtml(), span: 4 },
  recent: { name: 'Recent trades', html: () => recentHtml(), span: 4 },
  news: { name: 'Top news', html: () => newsHtml(), span: 4 },
  goals: { name: 'Goals', html: () => goalsHtml(true), span: 4 },
  verse: { name: 'Daily verse', html: () => verseStrip(), span: 12 },
  agenda: { name: 'Calendar', html: () => dayHtml(), span: 4, off: true },
  priorities: { name: 'Priorities', html: () => prioritiesHtml(), span: 4, off: true },
  habits: { name: 'Habits & focus', html: () => habitsHtml(), span: 4, off: true },
  spotify: { name: 'Now playing', html: () => spotifyHtml(), span: 4, off: true }
};
const LAYOUT_V = 2;
const DEFAULT_LAYOUT = Object.entries(WIDGETS).map(([id, w]) => ({ id, span: w.span, hidden: !!w.off }));
function homeLayout() {
  const P = D.local.prefs || {};
  const saved = (P.layoutV === LAYOUT_V ? P.home || [] : []).filter((w) => WIDGETS[w.id]);
  const known = new Set(saved.map((w) => w.id));
  return [...saved, ...DEFAULT_LAYOUT.filter((w) => !known.has(w.id))];
}
function saveLayout(l) { saveLocal({ prefs: { ...(D.local.prefs || {}), layoutV: LAYOUT_V, home: l.map(({ id, span, hidden }) => ({ id, span, hidden: !!hidden })) } }); }
const SIZES = [[3, 'S'], [4, 'M'], [6, 'L'], [8, 'XL'], [12, 'Full']];
function homeView() {
  const d = new Date();
  const L = homeLayout();
  const edit = !!UI.editHome;
  const hidden = L.filter((w) => w.hidden);
  const cells = L.filter((w) => !w.hidden || edit).map((w) => {
    let inner = '';
    try { inner = WIDGETS[w.id].html(); } catch (e) { inner = panel(WIDGETS[w.id].name, `<div class="empty" style="padding:14px">Couldn't show this: ${esc(e.message)}</div>`); }
    if (!inner && !edit) return '';
    if (!inner) inner = `<div class="wempty">${esc(WIDGETS[w.id].name)} · nothing to show right now</div>`;
    return `<div class="w ${edit ? 'editing' : ''} ${w.hidden ? 'whidden' : ''}" style="grid-column:span ${w.span}" data-w="${w.id}" id="w_${w.id}" ${edit ? 'draggable="true"' : ''}>${edit ? `<div class="wbar"><span class="wgrip" title="Drag to move">⠿</span><b>${esc(WIDGETS[w.id].name)}</b><span class="wsizes">${SIZES.map(([n, l]) => `<button class="${w.span === n ? 'on' : ''}" data-act="wSize" data-arg="${w.id}:${n}" title="Width ${l}">${l}</button>`).join('')}</span><button class="wbtn" data-act="wMove" data-arg="${w.id}:-1" aria-label="Move ${esc(WIDGETS[w.id].name)} earlier">↑</button><button class="wbtn" data-act="wMove" data-arg="${w.id}:1" aria-label="Move ${esc(WIDGETS[w.id].name)} later">↓</button><button class="wbtn" data-act="wHide" data-arg="${w.id}">${w.hidden ? 'Show' : 'Hide'}</button></div>` : ''}${inner}</div>`;
  }).join('');
  return `<div class="term fade">
    <div class="cchead"><div class="row g12" style="align-items:baseline;min-width:0"><span class="lbl">${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span><span class="ccgreet">${greeting()}, ${esc(D.settings.name || 'Yash')}</span></div>
      <div class="row g8"><button class="btn sm" data-act="openAI">Briefing</button><button class="btn sm ${edit ? 'primary' : ''}" data-act="editHome">${edit ? 'Done' : 'Customise'}</button></div></div>
    ${edit ? `<div class="editbar"><span>Drag panels to reorder, pick a width, hide what you don't need.${hidden.length ? ` Hidden: ${hidden.map((w) => esc(WIDGETS[w.id].name)).join(', ')} — press Show to bring one back.` : ''}</span><button class="btn sm" data-act="resetLayout">Reset layout</button></div>` : ''}
    <div class="wgrid ${edit ? 'editing' : ''}" id="wgrid">${cells}</div>
  </div>`;
}
// Pack panels tightly: each spans as many 8px rows as its height needs.
function packGrid() {
  const g = $('#wgrid'); if (!g) return;
  const rowH = 8, gap = 10;
  g.querySelectorAll('.w').forEach((el) => { el.style.gridRowEnd = 'span 1'; const h = el.scrollHeight; el.style.gridRowEnd = `span ${Math.max(1, Math.ceil((h + gap) / (rowH + gap)))}`; });
}
let packObs = null;
function wireGrid() {
  const g = $('#wgrid'); if (!g) return;
  packGrid();
  if (packObs) packObs.disconnect();
  packObs = new ResizeObserver(() => packGrid());
  g.querySelectorAll('.w > *:last-child').forEach((el) => packObs.observe(el));
  if (!UI.editHome) return;
  let drag = null;
  g.addEventListener('dragstart', (e) => { const w = e.target.closest('.w'); if (!w) return; drag = w.dataset.w; w.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
  g.addEventListener('dragend', (e) => { const w = e.target.closest('.w'); if (w) w.classList.remove('dragging'); g.querySelectorAll('.dropbefore,.dropafter').forEach((x) => x.classList.remove('dropbefore', 'dropafter')); });
  g.addEventListener('dragover', (e) => { const w = e.target.closest('.w'); if (!w || !drag || w.dataset.w === drag) return; e.preventDefault(); const r = w.getBoundingClientRect(); const after = e.clientX > r.left + r.width / 2 || e.clientY > r.top + r.height * 0.75; g.querySelectorAll('.dropbefore,.dropafter').forEach((x) => x.classList.remove('dropbefore', 'dropafter')); w.classList.add(after ? 'dropafter' : 'dropbefore'); });
  g.addEventListener('drop', (e) => {
    const w = e.target.closest('.w'); if (!w || !drag) return; e.preventDefault();
    const after = w.classList.contains('dropafter');
    const L = homeLayout(); const from = L.findIndex((x) => x.id === drag); const item = L.splice(from, 1)[0];
    let to = L.findIndex((x) => x.id === w.dataset.w); if (after) to++;
    L.splice(to, 0, item); drag = null; saveLayout(L); render();
  });
}

// ---------------------------------------------------------------- Work
const AREA_LIST = [['all', 'All'], ['university', 'University'], ['career', 'Career'], ['projects', 'Projects'], ['health', 'Health'], ['goals', 'Goals']];
function tasksView() {
  const area = UI.area || 'all';
  const all = (D.local.tasks || []).filter((t) => area === 'all' || t.area === area).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.key ? 1 : 0) - (a.key ? 1 : 0));
  return `<section class="card col g12"><div class="row g8 wrap">${AREA_LIST.map(([k, l]) => `<button class="tabchip ${area === k ? 'on' : ''}" data-act="area" data-arg="${k}" style="padding:0 14px">${l} <span class="mono muted">${(D.local.tasks || []).filter((t) => !t.done && (k === 'all' || t.area === k)).length}</span></button>`).join('')}</div>
    ${all.map((t) => `<div class="row g12" style="padding:6px 0;border-top:1px solid #141A23"><button class="plain chk ${t.done ? 'on' : ''}" data-act="toggleTask" data-arg="${t.id}" aria-label="Done">${t.done ? '✓' : ''}</button><span style="flex:1;font-size:14px;${t.done ? 'color:var(--muted);text-decoration:line-through' : ''}">${esc(t.t)}</span>${t.area ? `<span class="chip muted">${esc(t.area)}</span>` : ''}<button class="btn ${t.key ? 'on' : ''}" data-act="keyTask" data-arg="${t.id}" style="min-height:30px;font-size:11px;padding:0 10px">Priority</button><button class="btn danger" data-act="delTask" data-arg="${t.id}" style="min-height:30px;font-size:11px;padding:0 10px">Delete</button></div>`).join('') || '<span class="empty">Nothing here yet.</span>'}
    <div class="row g8"><input type="text" id="areaTask" data-area="${area === 'all' ? '' : area}" placeholder="Add a task${area === 'all' ? '' : ' to ' + area} and press Enter"></div>
    <span class="help">Tasks marked Priority show on the Command Centre and in your daily briefing.</span></section>`;
}

// ---------------------------------------------------------------- Investments (real performance vs S&P 500)
const CRYPTO_ICONS = new Set('1inch aave ada algo ankr ape atom avax band bat bch bnb btc chz comp crv dai dash dgb doge dot enj eos etc eth fil grt gusd ht icp icx kcs leo link lrc ltc mana matic miota mkr neo nexo omg ont pax qtum rvn sand sc snx sol storj sushi theta trx tusd uni usdc usdt vet waves xem xlm xmr xrp xtz yfi zec zil'.split(' '));
const CRYPTO_NAMES = { bitcoin: 'btc', ethereum: 'eth', ether: 'eth', solana: 'sol', ripple: 'xrp', xrp: 'xrp', dogecoin: 'doge', cardano: 'ada', litecoin: 'ltc', polkadot: 'dot', chainlink: 'link', avalanche: 'avax', polygon: 'matic', stellar: 'xlm', tron: 'trx', 'shiba inu': 'shib', uniswap: 'uni', cosmos: 'atom', 'bitcoin cash': 'bch', monero: 'xmr', tether: 'usdt', 'usd coin': 'usdc' };
// Fund issuers' own sites, for ETF and fund logos.
const ISSUERS = [[/vanguard/i, 'vanguard.co.uk'], [/ishares|blackrock/i, 'ishares.com'], [/invesco/i, 'invesco.com'], [/spdr|state street/i, 'ssga.com'], [/wisdomtree/i, 'wisdomtree.eu'], [/xtrackers/i, 'xtrackers.com'], [/amundi|lyxor/i, 'amundi.com'], [/hsbc/i, 'hsbc.co.uk'], [/l&g|legal & general|lgim/i, 'lgim.com'], [/fidelity/i, 'fidelity.co.uk'], [/vaneck/i, 'vaneck.com'], [/global x/i, 'globalxetfs.com'], [/jpm|jpmorgan|j\.p\. morgan/i, 'jpmorgan.com'], [/fundsmith/i, 'fundsmith.co.uk'], [/baillie gifford|scottish mortgage/i, 'bailliegifford.com'], [/royal london/i, 'royallondon.com'], [/franklin/i, 'franklintempleton.co.uk'], [/hargreaves/i, 'hl.co.uk']];
function cryptoKey(p) {
  const y = String(p.ysym || '').replace(/-(USD|GBP|EUR|USDT)$/, '').toLowerCase();
  const t = String(p.ticker || '').replace(/[-_/].*$/, '').toLowerCase();
  const n = CRYPTO_NAMES[String(p.name || '').toLowerCase()];
  return [y, t, n].find((k) => k && CRYPTO_ICONS.has(k)) || null;
}
function holdingLogo(p, size = 32) {
  const ini = esc(initials(p.name || p.ticker));
  const box = (src, next = '') => `<span class="logo" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.28)}px"><img data-logo="1" data-ini="${ini}" data-tint="#7DD3FC" ${next ? `data-next="${esc(next)}"` : ''} src="${esc(src)}" alt="${esc(p.name || p.ticker)} logo"></span>`;
  const fb = `<span class="badge" style="width:${size}px;height:${size}px;background:rgba(125,211,252,.1);color:#7DD3FC;font-size:${Math.max(9, Math.round(size / 3.2))}px">${ini}</span>`;
  const isCrypto = p.kind === 'crypto' || /-(USD|GBP|EUR|USDT)$/.test(p.ysym || '');
  const ck = cryptoKey(p);
  if (ck) return `<span class="logo crypto" style="width:${size}px;height:${size}px;border-radius:50%"><img src="crypto/${ck}.svg" alt="${esc(p.name || p.ticker)} logo"></span>`;
  if (isCrypto) return fb;
  const iss = ISSUERS.find(([re]) => re.test(p.name || ''));
  const issuer = iss ? `https://www.google.com/s2/favicons?domain=${iss[1]}&sz=128` : '';
  const isin = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(p.isin || '') ? `https://assets.parqet.com/logos/isin/${p.isin}` : '';
  const sym = p.ysym && /^[A-Z][A-Z0-9-]{0,9}$/.test(p.ysym) ? `https://assets.parqet.com/logos/symbol/${p.ysym}` : '';
  const chain = [issuer, isin, sym].filter(Boolean);
  return chain.length ? box(chain[0], chain.slice(1).join(' ')) : fb;
}
const GKEYS_LONG = [['d1', 'Today'], ['w1', '1 week'], ['m1', '1 month'], ['ytd', 'Year to date'], ['y1', '1 year'], ['all', 'All time']];
const PARQET = `<span class="help" style="font-size:12pt">Company logos by <a href="https://parqet.com" data-ext="1">Parqet</a></span>`;
const PKEYS = GKEYS_LONG;
function perfTable(group, accts) {
  const perf = D.cache.perf || {};
  const g = (perf.groups || {})[group] || {};
  const cell = (v, money) => v == null ? '<span class="muted">—</span>' : `<span class="${v >= 0 ? 'pos' : 'neg'}">${money ? (v >= 0 ? '+' : '−') + gbp(Math.abs(v)).replace('−', '') : pct(v)}</span>`;
  const rows = PKEYS.map(([k, l]) => {
    const me = g[k];
    const sp = (perf.spx || {})[k];
    const d0 = me && me.pct != null && sp != null ? me.pct - sp : null; const diff = d0 != null && Math.abs(d0) < 0.05 ? 0 : d0;
    return `<tr><th scope="row">${l}</th><td class="mono r">${cell(me ? me.abs : null, true)}</td><td class="mono r">${cell(me && me.pct != null ? me.pct : null)}</td><td class="mono r">${sp == null ? '<span class="muted">—</span>' : pct(sp)}</td><td class="mono r">${diff == null ? '<span class="muted">—</span>' : `<span class="pill ${diff === 0 ? 'flat' : diff > 0 ? 'pos' : 'neg'}">${diff === 0 ? '' : diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} pts</span>`}</td></tr>`;
  }).join('');
  const since = perf.spxSince ? new Date(perf.spxSince).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return `<table class="t perft"><thead><tr><th scope="col" style="width:22%">Period</th><th scope="col" class="r" style="width:20%">Your change</th><th scope="col" class="r" style="width:18%">Your return</th><th scope="col" class="r" style="width:18%">S&amp;P 500</th><th scope="col" class="r" style="width:22%">vs S&amp;P 500</th></tr></thead><tbody>${rows}</tbody></table>
    ${gainsNote()}${since ? `<span class="help">All-time S&amp;P 500 comparison runs from ${since}.</span>` : ''}`;
}
function perfChart(group) {
  const perf = D.cache.perf || {};
  const s = perf.series || [];
  if (group !== 'all' || s.length < 10) return '';
  const range = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366 }[UI.prange || '1Y'];
  const cut = Date.now() - range * 86400000;
  const d = s.filter((x) => x[0] >= cut);
  if (d.length < 3) return '';
  const a = d.map((x) => x[1]), b = d.map((x) => x[2]);
  if (b.some((x) => x == null)) return '';
  const ra = a.map((v) => v / a[0] * 100), rb = b.map((v) => v / b[0] * 100);
  const mn = Math.min(...ra, ...rb), mx = Math.max(...ra, ...rb), pad = (mx - mn) * 0.08 || 1;
  const pa = linePath(ra, 1000, 260, 10, mn - pad, mx + pad), pb = linePath(rb, 1000, 260, 10, mn - pad, mx + pad);
  const ea = ra[ra.length - 1] - 100, eb = rb[rb.length - 1] - 100;
  return `<section class="card col g12"><div class="row between wrap g8"><div class="col g4"><span class="lbl">Your portfolio vs S&amp;P 500</span><span class="row g12" style="font-size:13px"><span><span class="key" style="background:#80E4FF"></span>You <b class="mono ${ea >= 0 ? 'pos' : 'neg'}">${pct(ea)}</b></span><span><span class="key dashed"></span>S&amp;P 500 <b class="mono">${pct(eb)}</b></span></span></div><div class="seg">${['1M', '3M', '6M', '1Y'].map((k) => `<button class="${(UI.prange || '1Y') === k ? 'on' : ''}" data-act="prange" data-arg="${k}">${k}</button>`).join('')}</div></div>
    <div style="position:relative;height:260px"><svg viewBox="0 0 1000 260" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" role="img" aria-label="Your holdings compared with the S&amp;P 500"><path d="${pb}" fill="none" stroke="#8996A8" stroke-width="1.5" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/><path class="draw" d="${pa}" fill="none" stroke="#80E4FF" stroke-width="2.2" vector-effect="non-scaling-stroke" style="filter:drop-shadow(0 0 6px rgba(128,228,255,.45))"/></svg></div>
    <span class="help">Both lines start at 100 on the first day shown. Your line is time-weighted, so deposits don't move it — only investment performance does.</span></section>`;
}
// ---------------------------------------------------------------- Investment themes
const THEMES = [['AI & tech', '#80E4FF'], ['Robotics & automation', '#A78BFA'], ['Defence', '#C9A76A'], ['Broad-market ETFs', '#6EE7B7'], ['Commodities', '#F2C14E'], ['Real estate', '#F59E8B'], ['Energy', '#FB923C'], ['Healthcare', '#F472B6'], ['Financials', '#60A5FA'], ['Consumer', '#34D399'], ['Industrials', '#94A3B8'], ['Crypto', '#FBBF24'], ['Other', '#64748B']];
const EXTRA_COLOURS = ['#22D3EE', '#E879F9', '#A3E635', '#FCA5A5', '#93C5FD', '#FDE68A'];
function themeList() { return [...THEMES.map((t) => t[0]), ...(D.local.customThemes || [])]; }
function themeColour(name) { const f = THEMES.find((t) => t[0] === name); if (f) return f[1]; const i = (D.local.customThemes || []).indexOf(name); return EXTRA_COLOURS[(i < 0 ? 0 : i) % EXTRA_COLOURS.length]; }
const holdingId = (p) => p.isin || p.ysym || p.ticker;
const KNOWN = {
  'AI & tech': 'NVDA MSFT AAPL GOOGL GOOG META AMZN AMD AVGO TSM ASML PLTR ORCL CRM ARM SMCI INTC IBM ADBE NOW SNOW MU QCOM NET CRWD PANW DDOG SHOP TSLA AI PATH SOUN MRVL ANET DELL HPE',
  Defence: 'BA RR LMT NOC RTX GD HII LHX RHM LDO SAAB QQ CHG BAB KTOS AVAV HAG AIR HO',
  'Robotics & automation': 'ISRG ROK TER SYM FANUY ABBN',
  Crypto: 'COIN MSTR MARA RIOT IBIT BTCE',
  'Real estate': 'O PLD AMT EQIX SPG VICI LAND BLND SGRO PSA WELL DLR',
  Financials: 'JPM BAC GS MS V MA BRK.B BRK.A HSBA LLOY BARC NWG WFC C AXP BLK SCHW PYPL'
};
const KNOWN_MAP = Object.fromEntries(Object.entries(KNOWN).flatMap(([t, list]) => list.split(' ').map((s) => [s, t])));
function autoTheme(p) {
  const base = String(p.ysym || String(p.ticker || '').replace(/_US_EQ$|[a-z]?_EQ$/, '')).replace(/\..*$/, '').replace(/-/g, '.').toUpperCase();
  const knownTheme = KNOWN_MAP[base];
  const prof = (D.cache.profiles || {})[holdingId(p)] || {};
  const name = `${p.name || ''} ${prof.name || ''}`;
  const ind = `${prof.industry || ''}`, sec = `${prof.sector || ''}`, type = String(prof.quoteType || '').toUpperCase();
  const fund = type === 'ETF' || type === 'MUTUALFUND' || /\b(ETF|UCITS|ETC|ETP|Fund|Trust|OEIC|iShares|Vanguard|SPDR|Invesco|Xtrackers|Amundi|WisdomTree|Global X|L&G|Legal & General|HANetf|VanEck|Fundsmith|Fidelity|BlackRock|Baillie Gifford|Jupiter|Liontrust|Royal London|HSBC FTSE|Artemis|Ninety One|Rathbone)\b|\b(Acc|Inc)\b\s*$/i.test(name);
  if (p.kind === 'crypto' || /-(USD|GBP|EUR|USDT)$/.test(String(p.ysym || '')) || /bitcoin|ethereum|crypto|blockchain|solana|dogecoin|ripple|cardano|litecoin|hyperliquid/i.test(name) || type === 'CRYPTOCURRENCY') return 'Crypto';
  if (knownTheme) return knownTheme;
  if (/defen[cs]e|aerospace|military|armament/i.test(name + ' ' + ind)) return 'Defence';
  if (/robot|automation/i.test(name)) return 'Robotics & automation';
  if (/\bgold\b|silver|platinum|bullion|precious|commodit|\boil\b|brent|copper|metals?\b|agricultur/i.test(name) || /gold|silver|precious|copper|aluminum|steel/i.test(ind)) return 'Commodities';
  if (/real estate|reit|propert/i.test(name) || /real estate/i.test(sec)) return 'Real estate';
  if (/uranium|nuclear|clean energy|solar|hydrogen|renewable|energy/i.test(name) || /energy/i.test(sec)) return 'Energy';
  if (/artificial intelligence|\bA\.?I\.?\b|semiconductor|cloud|cyber|software|technology|tech\b/i.test(name) || /semiconductor|software|information technology/i.test(ind) || /technology|communication/i.test(sec)) return 'AI & tech';
  if (fund && /s&p|all[- ]world|world|ftse|msci|stoxx|total (stock )?market|nasdaq|russell|global|index|core|dax|nikkei|emerging/i.test(name)) return 'Broad-market ETFs';
  if (/health|biotech|pharma|medical/i.test(name + ' ' + sec)) return 'Healthcare';
  if (/financial|bank|insurance/i.test(sec + ' ' + name)) return 'Financials';
  if (/consumer/i.test(sec)) return 'Consumer';
  if (/industrials|basic materials/i.test(sec)) return 'Industrials';
  if (fund) return 'Broad-market ETFs';
  return 'Other';
}
function themeOf(p) { const o = (D.local.themeOverrides || {})[holdingId(p)]; return o && themeList().includes(o) ? o : autoTheme(p); }
function themeGroups(pos, includeCrypto) {
  const hp = (D.cache.perf || {}).holdings || {};
  const g = {};
  const add = (theme, value, h) => {
    const t = g[theme] = g[theme] || { name: theme, value: 0, n: 0, pv: { d1: [0, 0], m1: [0, 0], y1: [0, 0] } };
    t.value += value; t.n += 1;
    for (const k of ['d1', 'm1', 'y1']) if (h && h[k]) { t.pv[k][0] += value * h[k].pct; t.pv[k][1] += value; }
  };
  for (const p of pos) add(themeOf(p), p.value, hp[p.acct + '|' + p.ticker]);
  // Crypto balances without a holdings feed (SnapTrade crypto like Coinbase is already in the holdings)
  if (includeCrypto) for (const a of accounts().filter((x) => x.cat === 'Crypto' && !x.snap && Number(x.bal) > 0)) add('Crypto', Number(a.bal), null);
  const total = Object.values(g).reduce((s, x) => s + x.value, 0);
  return Object.values(g).map((x) => ({ ...x, weight: total ? x.value / total * 100 : 0, d1: x.pv.d1[1] ? x.pv.d1[0] / x.pv.d1[1] : null, m1: x.pv.m1[1] ? x.pv.m1[0] / x.pv.m1[1] : null, y1: x.pv.y1[1] ? x.pv.y1[0] / x.pv.y1[1] : null })).sort((a, b) => b.value - a.value);
}
function themesSection(pos, includeCrypto) {
  const groups = themeGroups(pos, includeCrypto);
  if (!groups.length) return '';
  const total = groups.reduce((s, x) => s + x.value, 0);
  const cur = UI.theme && groups.some((x) => x.name === UI.theme) ? UI.theme : null;
  const v = (x) => x == null ? '<span class="muted">—</span>' : `<span class="${x >= 0 ? 'pos' : 'neg'}">${pct(x)}</span>`;
  return `<section class="card col g16"><div class="row between wrap g8"><div class="col g4"><span class="lbl">Themes</span><span class="muted" style="font-size:12px">${groups.length} themes · ${gbp(total)}${includeCrypto && accounts().some((x) => x.cat === 'Crypto') ? ' · includes crypto balances' : ''}</span></div>
      <div class="row g8">${cur ? `<button class="btn" data-act="theme" data-arg="">Show all holdings</button>` : ''}<input type="text" id="newTheme" placeholder="New theme, e.g. Space" style="width:200px;min-height:38px;font-size:13px"></div></div>
    <div class="themebar" role="img" aria-label="Portfolio split by theme">${groups.map((x) => `<span style="flex:${x.value};background:${themeColour(x.name)}" title="${esc(x.name)} ${x.weight.toFixed(1)}%"></span>`).join('')}</div>
    <div class="themegrid">${groups.map((x) => `<button class="themecard ${cur === x.name ? 'on' : ''}" data-act="theme" data-arg="${esc(x.name)}" style="--tc:${themeColour(x.name)}">
      <span class="row between" style="width:100%"><span class="row g8"><span class="tdot"></span><b>${esc(x.name)}</b></span><span class="mono muted" style="font-size:12px">${x.weight.toFixed(1)}%</span></span>
      <span class="mono" style="font-size:20px">${gbp(x.value)}</span>
      <span class="row g12 mono" style="font-size:12px"><span class="muted">Today</span>${v(x.d1)}<span class="muted">1M</span>${v(x.m1)}<span class="muted">1Y</span>${v(x.y1)}</span>
      <span class="muted" style="font-size:11px">${x.n} holding${x.n === 1 ? '' : 's'}</span></button>`).join('')}</div>
    <span class="help">Themes are set automatically from each holding's name, type and sector. Change any holding's theme in the table below — your choice sticks. Click a theme to see just its holdings.</span></section>`;
}

// ---------- Statement import (Nutmeg and any provider without a live connection) ----------
function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
function parseDateUK(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return new Date(y, +m[2] - 1, +m[1]).getTime(); }
  if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/))) { const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo != null) return new Date(+m[3], mo, +m[1]).getTime(); }
  if ((m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/))) { const mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; if (mo != null) return new Date(+m[3], mo, +m[2]).getTime(); }
  return NaN;
}
const money = (s) => { s = String(s || '').trim(); if (!s) return null; const neg = /^\(.*\)$/.test(s) || /^-|−/.test(s) || /\bDR\b/i.test(s); const n = parseFloat(s.replace(/[^0-9.]/g, '')); return isFinite(n) ? (neg ? -n : n) : null; };
function classify(desc, amt) {
  const d = desc.toLowerCase();
  if (/bonus|government|hm ?treasury|\bhmrc\b|top[- ]?up from/.test(d)) return 'bonus';
  if (/fee|charge|commission/.test(d)) return 'fee';
  if (/withdraw|payment out|paid out|money out|transfer out|closure/.test(d)) return 'withdrawal';
  if (/contribut|deposit|payment in|paid in|money in|transfer in|direct debit|lump ?sum|\bdd\b|card payment|bank transfer|subscription|isa transfer/.test(d)) return amt < 0 ? 'withdrawal' : 'contribution';
  if (/dividend|interest|income/.test(d)) return 'income';
  return 'other'; // trades inside the portfolio don't change what you've paid in
}
function parseStatement(text) {
  const rows = csvRows(text);
  const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)));
  if (hi < 0) throw new Error('Couldn\'t find a header row with a Date column');
  const H = rows[hi].map((c) => c.toLowerCase());
  const col = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const cDate = col(/date/, /settle|value date/) >= 0 ? col(/date/, /settle|value date/) : col(/date/);
  const cDesc = [col(/desc|detail|narrative|reference/), col(/type|transaction|activity/)].filter((i) => i >= 0);
  const cIn = col(/money in|paid in|credit|\bin\b/), cOut = col(/money out|paid out|debit|\bout\b/);
  const cAmt = col(/amount|value|£|gbp|total/, /balance|running|price|units|shares/);
  if (cDate < 0 || (cAmt < 0 && cIn < 0 && cOut < 0)) throw new Error('Couldn\'t find Date and Amount columns');
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    const at = parseDateUK(r[cDate]); if (!isFinite(at)) continue;
    let amt = cIn >= 0 || cOut >= 0 ? (money(r[cIn]) || 0) - Math.abs(money(r[cOut]) || 0) : money(r[cAmt]);
    if (amt == null || amt === 0) continue;
    const desc = cDesc.map((i) => r[i] || '').filter(Boolean).join(' · ');
    out.push({ at, desc, amt: Math.round(amt * 100) / 100, kind: classify(desc, amt) });
  }
  if (!out.length) throw new Error('No dated money rows found in this file');
  return out;
}
function importTotals(imp) {
  const t = { contribution: 0, withdrawal: 0, bonus: 0, fee: 0, income: 0, other: 0 };
  for (const r of imp.rows) t[r.kind] += r.kind === 'withdrawal' || r.kind === 'fee' ? Math.abs(r.amt) : r.amt;
  const first = Math.min(...imp.rows.map((r) => r.at)), last = Math.max(...imp.rows.map((r) => r.at));
  return { ...t, net: t.contribution - t.withdrawal, first, last };
}
async function importStatement(id, file) {
  try {
    if (file.size > 5e6) throw new Error('File is too large for a statement');
    const rows = parseStatement(await file.text());
    const prev = (D.local.imports || {})[id] || { rows: [], files: [] };
    const key = (r) => `${r.at}|${r.amt}|${r.desc}`;
    const m = new Map(prev.rows.map((r) => [key(r), r])); let added = 0;
    for (const r of rows) if (!m.has(key(r))) { m.set(key(r), r); added++; }
    const imp = { rows: [...m.values()].sort((a, b) => a.at - b.at), files: [...prev.files, file.name].slice(-12), at: Date.now() };
    saveLocal({ imports: { ...(D.local.imports || {}), [id]: imp } });
    const t = importTotals(imp);
    toast(`${added} new rows · paid in ${gbp(t.net)}${t.bonus ? ' · bonus ' + gbp(t.bonus) : ''}`);
    render();
  } catch (e) { toast('Import failed: ' + e.message); }
}
function importGains(a, imp) {
  const t = importTotals(imp);
  const gain = Number(a.bal || 0) - t.net; const market = gain - t.bonus;
  const cell = (l, v, p, note, plain) => `<div class="perfcell"><span class="lbl">${l}</span><span class="mono ${v == null || plain ? '' : v >= 0 ? 'pos' : 'neg'}" style="font-size:20px">${v == null ? '—' : plain ? gbp(v) : sgn(v)}</span>${p != null ? `<span class="pill ${p >= 0 ? 'pos' : 'neg'}">${pct(p)}</span>` : ''}${note ? `<span class="muted" style="font-size:11px">${note}</span>` : ''}</div>`;
  return `<div class="perf">${cell('Paid in (net)', t.net, null, 'Your contributions minus withdrawals', true)}${t.bonus ? cell('Government bonus', t.bonus, null, 'Lifetime ISA 25% bonus', true) : ''}${cell('Investment gain', market, t.net + t.bonus > 0 ? market / (t.net + t.bonus) * 100 : null, 'Value − paid in − bonus')}${cell('Total gain', gain, t.net > 0 ? gain / t.net * 100 : null, t.bonus ? 'Including the bonus' : 'Value − paid in')}</div>
    <span class="help">From imported statements up to ${new Date(t.last).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} and the balance you entered${a.updated ? ' ' + ago(a.updated) : ''}.${Date.now() - t.last > 45 * 864e5 ? ' <b>The latest statement is over 45 days old</b> — import a newer one so recent payments aren\'t counted as gains.' : ''}${t.net > 0 && gain / t.net > 1 ? ' <b>Gain looks very high</b> — your statements probably don\'t go back to when you opened the account. Import the earlier ones too (or your full transaction history) so everything you paid in is counted.' : ''}</span>`;
}
function importSummary(a, imp) {
  const t = importTotals(imp);
  const recent = imp.rows.filter((r) => r.kind !== 'other').slice(-6).reverse();
  return `<div class="kv"><span>Statements</span><span class="mono">${imp.files.length} file${imp.files.length === 1 ? '' : 's'} · ${imp.rows.length} rows</span><span>Covers</span><span class="mono">${new Date(t.first).toLocaleDateString('en-GB')} – ${new Date(t.last).toLocaleDateString('en-GB')}</span><span>Contributions</span><span class="mono">${gbp(t.contribution, 2)}</span><span>Withdrawals</span><span class="mono">${gbp(t.withdrawal, 2)}</span>${t.bonus ? `<span>Government bonus</span><span class="mono">${gbp(t.bonus, 2)}</span>` : ''}${t.fee ? `<span>Fees</span><span class="mono">${gbp(t.fee, 2)}</span>` : ''}</div>
    ${recent.length ? `<div class="col g4">${recent.map((r) => `<div class="row between" style="font-size:12px"><span class="muted">${new Date(r.at).toLocaleDateString('en-GB')} · ${esc(r.kind)}</span><span class="t" style="flex:1;margin:0 10px;color:var(--soft)">${esc(r.desc)}</span><span class="mono">${gbp(r.amt, 2)}</span></div>`).join('')}</div>` : ''}
    <button class="linkbtn" data-act="removeImport" data-arg="${esc(a.id)}" style="align-self:flex-start;font-size:12px">Remove imported statements</button>`;
}

const HSORT = [['value', 'Value'], ['name', 'Name'], ['d1', 'Today %'], ['w1', '1 week %'], ['m1', '1 month %'], ['ytd', 'YTD %'], ['y1', '1 year %'], ['plAbs', 'Total return £'], ['plPct', 'Total return %']];
function hsortState() { const p = (D.local.prefs || {}).hsort; return p && HSORT.some(([k]) => k === p.k) ? p : { k: 'value', dir: -1 }; }
function holdingMetric(p, k, hp) {
  if (k === 'value') return p.value;
  if (k === 'name') return String(p.name || '').toLowerCase();
  if (k === 'plAbs') return p.pl || 0;
  if (k === 'plPct') return p.cost ? p.pl / p.cost * 100 : null;
  const h = hp[p.acct + '|' + p.ticker];
  return h && h[k] && isFinite(h[k].pct) ? h[k].pct : null;
}
// Holdings after the account chip, theme, search and profit/loss filters, sorted.
function filteredHoldings(acctPos) {
  const hp = (D.cache.perf || {}).holdings || {};
  const st = hsortState();
  const q = String(UI.hq || '').trim().toLowerCase();
  let pos = UI.theme ? acctPos.filter((p) => themeOf(p) === UI.theme) : acctPos.slice();
  if (q) pos = pos.filter((p) => `${p.name} ${p.ticker} ${p.ysym || ''} ${p.acctLabel || ''} ${themeOf(p)}`.toLowerCase().includes(q));
  if (UI.hshow === 'up') pos = pos.filter((p) => (p.pl || 0) > 0);
  if (UI.hshow === 'down') pos = pos.filter((p) => (p.pl || 0) < 0);
  if (UI.hshow === 'today') pos = pos.filter((p) => { const v = holdingMetric(p, 'd1', hp); return v != null && Math.abs(v) >= 1; });
  pos.sort((a, b) => {
    const x = holdingMetric(a, st.k, hp), y = holdingMetric(b, st.k, hp);
    if (x == null && y == null) return b.value - a.value;
    if (x == null) return 1; if (y == null) return -1; // missing data always last
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * st.dir;
  });
  return pos;
}
function holdingsTable(acctPos, showAcct) {
  const hp = (D.cache.perf || {}).holdings || {};
  const pos = filteredHoldings(acctPos);
  const tot = acctPos.reduce((s, p) => s + p.value, 0);
  const st = hsortState();
  const pc = (h, k) => h && h[k] && isFinite(h[k].pct) ? `<span class="${h[k].pct >= 0 ? 'pos' : 'neg'}">${pct(h[k].pct)}</span>` : '<span class="muted">—</span>';
  const th = (k, label, cls = 'r', w = '') => `<th scope="col" class="${cls}"${w ? ` style="width:${w}"` : ''}${st.k === k ? ` aria-sort="${st.dir < 0 ? 'descending' : 'ascending'}"` : ''}><button class="sortbtn ${st.k === k ? 'on' : ''}" data-act="hsort" data-arg="${k}">${label}${st.k === k ? (st.dir < 0 ? ' ↓' : ' ↑') : ''}</button></th>`;
  if (!pos.length) return `<div class="empty" style="padding:18px 0">${acctPos.length ? 'No holdings match these filters. <button class="linkbtn" data-act="hclear">Clear filters</button>' : 'No open positions in this account.'}</div>`;
  return `<table class="t" style="min-width:1040px"><thead><tr>${th('name', 'Holding', '', '28%')}${showAcct ? '<th scope="col" style="width:14%">Account</th>' : ''}<th scope="col" style="width:14%">Theme</th>${th('value', 'Value')}<th scope="col" class="r">Weight</th>${th('d1', 'Today')}${th('m1', '1 month')}${th('ytd', 'YTD')}${th('y1', '1 year')}${th('plAbs', 'Total return')}</tr></thead><tbody>
    ${pos.map((p) => { const h = hp[p.acct + '|' + p.ticker]; return `<tr><td><div class="row g12">${holdingLogo(p)}<div class="col" style="min-width:0"><span class="t">${esc(p.name)}</span><span class="mono muted" style="font-size:11px">${esc(p.ysym || p.ticker)} · ${p.qty.toLocaleString('en-GB', { maximumFractionDigits: 6 })} ${p.kind === 'crypto' ? 'units' : 'shares'}</span></div></div></td>${showAcct ? `<td class="muted" style="font-size:13px">${esc(p.acctLabel || '')}</td>` : ''}<td><label class="sr" for="th_${esc(holdingId(p))}_${esc(p.acct)}">Theme for ${esc(p.name)}</label><select class="themesel" id="th_${esc(holdingId(p))}_${esc(p.acct)}" data-themekey="${esc(holdingId(p))}" style="--tc:${themeColour(themeOf(p))}">${themeList().map((t) => `<option ${t === themeOf(p) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td><td class="mono r">${gbp(p.value, 2)}</td><td class="mono r">${tot ? (p.value / tot * 100).toFixed(1) + '%' : '—'}</td><td class="mono r">${pc(h, 'd1')}</td><td class="mono r">${pc(h, 'm1')}</td><td class="mono r">${pc(h, 'ytd')}</td><td class="mono r">${pc(h, 'y1')}</td><td class="mono r ${p.cost ? (p.pl >= 0 ? 'pos' : 'neg') : 'muted'}">${p.cost ? `<div>${p.pl >= 0 ? '+' : ''}${gbp(p.pl, 2)}</div><div style="font-size:11px;opacity:.8">${pct(p.pl / p.cost * 100)}</div>` : '—'}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="${showAcct ? 3 : 2}" class="muted" style="font-size:12px">${pos.length} of ${acctPos.length} shown</td><td class="mono r">${gbp(pos.reduce((t, p) => t + p.value, 0), 2)}</td><td class="mono r muted">${tot ? (pos.reduce((t, p) => t + p.value, 0) / tot * 100).toFixed(1) + '%' : ''}</td><td colspan="5"></td></tr></tfoot></table>`;
}
function investmentsHtml() {
  const t = totals();
  const inv = t.acc.filter(isInv);
  const sel = UI.hacct && inv.some((a) => a.id === UI.hacct) ? UI.hacct : 'all';
  const all = D.cache.positions || [];
  const acctPos = sel === 'all' ? all : all.filter((p) => p.acct === sel);
  const st = hsortState();
  if (!inv.length) return `<section class="card col g12"><span class="lbl">Investments</span><p class="empty" style="margin:0">Connect Trading 212 (each account has its own API key) and your other brokers — Hargreaves Lansdown, Robinhood, Coinbase — in Settings → Connections.</p><button class="btn primary" data-act="settingsTab" data-arg="connections" style="align-self:flex-start">Open Settings</button></section>`;
  const selA = inv.find((a) => a.id === sel);
  const nonT212Manual = t.acc.filter((a) => !a.live && a.cat === 'Investments');
  const snapOn = inv.some((a) => a.snap);
  return `${snapOn ? `<div class="row between wrap g8"><span class="smuted">HL, Robinhood and other SnapTrade brokers update once a day${(D.cache.status || {}).snaptrade ? ' · ' + esc(D.cache.status.snaptrade.info) : ''}</span><button class="btn sm" data-act="refreshBrokers">Refresh broker data</button></div>` : ''}${inv.length > 1 ? `<div class="row g8 wrap"><button class="tabchip ${sel === 'all' ? 'on' : ''}" data-act="hacct" data-arg="all" style="padding:0 14px">All accounts <span class="mono muted">${gbp(inv.reduce((s, a) => s + a.bal, 0))}</span></button>${inv.map((a) => `<button class="tabchip ${sel === a.id ? 'on' : ''}" data-act="hacct" data-arg="${esc(a.id)}">${logo(a, 20)}${esc(acctShort(a))} <span class="mono muted">${gbp(a.bal)}</span></button>`).join('')}</div>` : ''}
    <section class="card col g12"><span class="lbl">Performance vs S&amp;P 500${selA ? ' · ' + esc(acctShort(selA)) : ''}</span>${D.cache.perf ? perfTable(sel === 'all' ? 'all' : sel, sel === 'all' ? inv : [selA]) : '<span class="empty">Performance appears after the first price sync (a minute or two after connecting).</span>'}</section>
    ${themesSection(acctPos, sel === 'all')}
    ${sel === 'all' ? perfChart('all') : ''}
    <section class="card col g12" style="overflow-x:auto"><div class="row between wrap g8"><span class="lbl">Holdings · ${acctPos.length}${UI.theme ? ' · ' + esc(UI.theme) : ''}</span>${PARQET}</div>
      <div class="htools"><label class="sr" for="hq">Search holdings</label><input type="search" id="hq" placeholder="Search name, ticker, account or theme" value="${esc(UI.hq || '')}">
        <label class="sr" for="hsortSel">Sort by</label><select id="hsortSel" data-hsort="1">${HSORT.map(([k, l]) => `<option value="${k}" ${st.k === k ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
        <button class="btn sm" data-act="hdir" title="Switch order" aria-label="Order: ${st.dir < 0 ? 'high to low' : 'low to high'}">${st.dir < 0 ? 'High → low' : 'Low → high'}</button>
        <div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['up', 'In profit'], ['down', 'In loss'], ['today', 'Moving ±1% today']].map(([k, l]) => `<button class="${(UI.hshow || 'all') === k ? 'on' : ''}" data-act="hshow" data-arg="${k}">${l}</button>`).join('')}</div></div>
      <div id="htable">${holdingsTable(acctPos, sel === 'all' && inv.length > 1)}</div></section>
    ${(() => { const rec = (D.cache.recent || []).filter((x) => sel === 'all' || x.acct === sel).slice(0, 25); return rec.length ? `<section class="card col g12" style="overflow-x:auto"><div class="row between wrap g8"><span class="lbl">Recent trades · ${rec.length}</span><span class="smuted">"Since" = price change since the trade</span></div><table class="t" style="min-width:720px"><thead><tr><th scope="col">Holding</th><th scope="col"></th><th scope="col" class="r">Amount</th><th scope="col" class="r">Since</th></tr></thead><tbody>${rec.map((x) => tradeRow(x, false)).join('')}</tbody></table></section>` : ''; })()}
    ${nonT212Manual.length ? `<div class="help">Not included above (no holdings feed): ${nonT212Manual.map((a) => esc(a.name + ' ' + a.type)).join(', ')}. Import their statements from the account page to track their gains.</div>` : ''}`;
}
function marketsHtml() {
  const q = quotesList();
  if (!UI.sym) UI.sym = (D.settings.watchlist || [])[0];
  const news = D.cache.news || [];
  const names = (D.cache.positions || []).map((p) => (p.name || '').split(/\s+/)[0]).filter((w) => w && w.length > 3);
  const mine = (n) => names.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(n.title));
  const sel = (D.cache.quotes || {})[UI.sym];
  return `<div class="col g16">
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:16px">
      <section class="card col g12" style="min-height:460px"><div class="row between wrap g8"><div class="row g12" style="align-items:baseline"><span style="font:500 22px var(--head)">${esc((sel && sel.name) || UI.sym || '')}</span>${sel ? `<span class="mono" style="font-size:22px">${fmtPrice(sel.price)}</span><span class="pill ${sel.changePct >= 0 ? 'pos' : 'neg'}">${pct(sel.changePct)}</span>` : ''}</div><div class="seg">${['sma', 'ema', 'bb'].map((k) => `<button class="${UI.ind[k] ? 'on' : ''}" data-act="ind" data-arg="${k}">${{ sma: 'SMA 20', ema: 'EMA 50', bb: 'Bollinger' }[k]}</button>`).join('')}</div></div>${candleSvg()}</section>
      <section class="card col g4" style="padding:18px"><span class="lbl" style="padding:4px 4px 8px">Watchlist</span>
        ${q.map((x) => `<button class="item" data-act="pickSym" data-arg="${esc(x.symbol)}" style="padding:10px 8px;${x.symbol === UI.sym ? 'background:rgba(255,255,255,.05)' : ''}"><span class="col"><span class="t" style="font-size:13px">${esc(x.name || x.symbol)}</span><span class="mono muted" style="font-size:11px">${esc(x.symbol)}</span></span><span class="col" style="align-items:flex-end"><span class="mono" style="font-size:13px">${fmtPrice(x.price)}</span><span class="mono ${x.changePct >= 0 ? 'pos' : 'neg'}" style="font-size:11px">${pct(x.changePct)}</span></span></button>`).join('') || '<div class="empty">Prices arrive on the next sync.</div>'}
        <button class="linkbtn" data-act="settingsTab" data-arg="connections" style="font-size:12px;align-self:flex-start;margin-top:6px">Edit watchlist →</button></section>
    </div>
    <section class="card col g8"><div class="row between"><span class="lbl">Headlines · FT, BBC and your feeds</span><span class="lbl">${news.length}</span></div>
      ${news.slice(0, 14).map((n) => `<a class="newsrow" href="${esc(n.link)}" data-ext="1"><span class="chip muted" style="width:110px;flex:0 0 auto">${esc(n.source)}</span><span style="flex:1">${esc(n.title)}${mine(n) ? ' <span class="chip" style="color:var(--ice)">Your holdings</span>' : ''}</span><span class="mono muted" style="font-size:11px">${n.at ? ago(n.at) : ''}</span></a>`).join('') || '<span class="empty">Headlines arrive on the next sync. Choose feeds in Settings → Connections → News.</span>'}</section>
    <div class="help">Prices from Yahoo Finance (may be delayed). Research only — nothing here is a recommendation to buy or sell.</div></div>`;
}

// ---------- Private wealth ----------
function seriesFor(id) {
  if (!id) return netHistory();
  const ah = D.local.acctHistory || {};
  const out = Object.keys(ah).sort().filter((d) => ah[d][id] != null).map((d) => ({ d, v: ah[d][id] }));
  const a = accounts().find((x) => x.id === id);
  if (a && !a.stale) { const k = dayKey(); const i = out.findIndex((x) => x.d === k); if (i >= 0) out[i] = { d: k, v: Number(a.bal) }; else out.push({ d: k, v: Number(a.bal) }); }
  return out;
}
function changeOver(series, days) {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  let base;
  if (days === Infinity) base = series[0];
  else { const cut = dayKey(new Date(Date.now() - days * 86400000)); base = series.slice(0, -1).reverse().find((x) => x.d <= cut); }
  if (!base) return null;
  return { abs: last.v - base.v, pct: base.v ? (last.v - base.v) / Math.abs(base.v) * 100 : 0, since: base.d };
}
const PERIODS = [['Today', 1], ['This week', 7], ['This month', 30], ['This year', 365], ['All time', Infinity]];
// Balance change for an account without trade data (bank, manual). Clearly labelled as balance change.
function balanceStrip(series) {
  const first = series[0];
  return `<div class="perf">${PERIODS.map(([label, days]) => {
    const c = changeOver(series, days);
    const cls = !c ? 'flat' : c.abs >= 0 ? 'pos' : 'neg';
    return `<div class="perfcell"><span class="lbl">${label}</span>${c ? `<span class="mono ${cls}" style="font-size:20px">${sgn(c.abs)}</span><span class="pill ${cls}">${pct(c.pct)}</span>` : `<span class="mono muted" style="font-size:20px">—</span><span class="muted" style="font-size:11px">${first ? 'Builds up from ' + new Date(first.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No data yet'}</span>`}</div>`;
  }).join('')}</div><span class="help">Balance change, including money in and out.</span>`;
}
const sgn = (v, dp = 0) => (v >= 0 || Math.abs(v) < 0.5 * Math.pow(10, -dp) ? '+' : '−') + gbp(Math.abs(v), dp).replace('−', '');
const GKEYS = [['d1', 'Today'], ['w1', '1 week'], ['m1', '1 month'], ['ytd', 'YTD'], ['y1', '1 year'], ['all', 'All time']];
// Investment gains from real trades: excludes money you added or withdrew.
function gainsStrip(group) {
  const perf = D.cache.perf;
  const g = perf && perf.groups && perf.groups[group];
  if (!g) return '';
  return `<div class="perf six">${GKEYS.map(([k, l]) => {
    const c = g[k]; const sp = (perf.spx || {})[k];
    const cls = !c || c.pct == null ? 'flat' : c.abs >= 0 ? 'pos' : 'neg';
    return `<div class="perfcell"><span class="lbl">${l}</span>${c ? `<span class="mono ${cls}" style="font-size:20px">${sgn(c.abs)}</span><span class="row g8"><span class="pill ${cls}">${c.pct == null ? '—' : pct(c.pct)}</span>${sp != null ? `<span class="muted mono" style="font-size:11px">S&amp;P ${pct(sp)}</span>` : ''}</span>` : '<span class="mono muted" style="font-size:20px">—</span>'}</div>`;
  }).join('')}</div>`;
}
// The figures behind each gain, so you can check them against your broker.
function workings(group) {
  const g = ((D.cache.perf || {}).groups || {})[group];
  if (!g) return '';
  const row = (k, l) => { const c = g[k]; if (!c || c.start == null) return ''; return `<tr><td>${l}</td><td class="mono r">${gbp(c.start, 2)}</td><td class="mono r">${c.invested >= 0 ? '' : '−'}${gbp(Math.abs(c.invested), 2)}</td><td class="mono r">${gbp(c.dividends, 2)}</td><td class="mono r">${gbp(c.end, 2)}</td><td class="mono r ${c.abs >= 0 ? 'pos' : 'neg'}">${sgn(c.abs, 2)}</td></tr>`; };
  const all = g.all;
  return `<details class="help"><summary style="cursor:pointer">Show the workings</summary><table class="t" style="margin-top:8px"><thead><tr><th scope="col">Period</th><th scope="col" class="r">Holdings at start</th><th scope="col" class="r">Bought − sold</th><th scope="col" class="r">Dividends &amp; interest</th><th scope="col" class="r">Holdings now</th><th scope="col" class="r">Gain</th></tr></thead><tbody>${GKEYS.filter(([k]) => k !== 'all').map(([k, l]) => row(k, l)).join('')}</tbody></table>
    <p style="margin:8px 0 0">Gain = holdings now − holdings at start − (bought − sold) + dividends &amp; interest. Cash waiting to be invested isn't counted, so a deposit sitting as cash is never a gain.${all && all.deposits != null ? ` All time: account value − ${gbp(all.deposits, 2)} paid in (deposits − withdrawals, plus any shares transferred in) = <b>${sgn(all.abs, 2)}</b>.` : ''}</p></details>`;
}
function gainsNote() {
  const perf = D.cache.perf || {};
  if (perf.method !== 'trades') return '';
  const bad = Object.entries(perf.checks || {}).filter(([, c]) => c.incomplete && c.incomplete.length);
  return `<span class="help">Gains = change in value minus money you put in, plus dividends — so deposits and withdrawals never count as profit. Returns are money-weighted (Modified Dietz). All time = account value minus net deposits.${perf.historyReady === false ? ' <b>Still downloading your trade history from Trading 212</b> — figures firm up within a few minutes.' : ''}${bad.length ? ` <b>Some trades look missing</b> for ${esc(bad.map(([id, c]) => `${(accounts().find((a) => a.id === id) || { type: id }).type}: ${c.incomplete.join(', ')}`).join('; '))} — press the sync dot; if it stays, check those holdings against your broker.` : ''}${perf.unpriced && perf.unpriced.length ? ` No price history for ${esc(perf.unpriced.join(', '))}, so they're held flat.` : ''}</span>`;
}
function miniChart(series) {
  if (series.length < 2) return `<div class="empty" style="padding:30px 0">A chart appears once there are two days of history.</div>`;
  const v = series.map((x) => x.v); const mn = Math.min(...v), mx = Math.max(...v); const pad = (mx - mn) * 0.1 || 1;
  const d = linePath(v, 1000, 160, 10, mn - pad, mx + pad);
  return `<div style="position:relative;height:160px"><svg viewBox="0 0 1000 160" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true"><path d="${d}L1000 160L0 160Z" fill="rgba(128,228,255,.08)"/><path d="${d}" fill="none" stroke="#80E4FF" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>`;
}
const CAT_ORDER = ['Cash', 'Investments', 'Pension', 'Crypto', 'Leveraged', 'Liability', 'Other'];
const CAT_COLOR = { Cash: '#80E4FF', Investments: '#A78BFA', Pension: '#6EE7B7', Crypto: '#D4B47B', Leveraged: '#FB7185', Liability: '#8996A8', Other: '#8996A8' };
function acctRow(a) {
  const s = seriesFor(a.id);
  const g = isInv(a) && D.cache.perf && D.cache.perf.groups ? D.cache.perf.groups[a.id] : null;
  const gk = { 1: 'd1', 7: 'w1', 30: 'm1', 365: 'y1' };
  const cell = (days) => { const c = g ? g[gk[days]] : changeOver(s, days); if (c && c.pct == null) return '<span class="mono muted" style="font-size:12px">—</span>'; return c ? `<span class="mono ${c.abs >= 0 ? 'pos' : 'neg'}" style="font-size:12px">${pct(c.pct)}</span>` : '<span class="mono muted" style="font-size:12px">—</span>'; };
  return `<button class="arow" data-act="openAcct" data-arg="${esc(a.id)}">
    <span class="row g12" style="min-width:0">${logo(a)}<span class="col" style="min-width:0"><span style="font-size:14px;font-weight:500">${esc(a.name)}</span><span class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.type || '')}${a.live ? (a.stale ? ' · stale' : ' · live') : ' · manual'}</span></span></span>
    <span class="mono ${a.bal < 0 ? 'neg' : ''}" style="font-size:15px;text-align:right">${gbp(a.bal, 2)}</span>${cell(1)}${cell(7)}${cell(30)}${cell(365)}<span class="muted" style="text-align:right">›</span></button>`;
}

function investedBrokers() { const b = Array.from(new Set(accounts().filter(isInv).map((a) => a.t212 ? 'Trading 212' : a.name))); return b.length > 2 ? b.length + ' brokers' : b.join(' + ') || 'investments'; }

// ---------- Benchmarks side by side ----------
const BENCH_COLOURS = { '^GSPC': '#F5F5F7', 'VWRL.L': '#A78BFA', '^FTSE': '#F5B544', '^IXIC': '#60A5FA', 'GC=F': '#FACC15' };
function benchMatrix() {
  const perf = D.cache.perf || {};
  const b = Object.entries(perf.bench || {});
  const g = (perf.groups || {}).all || {};
  if (!b.length) return `<section class="card col g8"><span class="lbl">Benchmarks side by side</span><span class="empty">Benchmark prices are still downloading. They appear after the next price sync. <button class="linkbtn" data-act="syncNow">Sync now</button></span></section>`;
  const cell = (v, mine) => { if (v == null) return '<td class="mono r smuted">—</td>'; const beat = mine != null && mine > v; return `<td class="mono r ${v >= 0 ? 'pos' : 'neg'}${mine != null ? (beat ? ' cbeat' : ' clag') : ''}">${pct(v)}</td>`; };
  const you = CPERIODS.map(([k]) => (g[k] && g[k].pct != null ? g[k].pct : null));
  const wins = CPERIODS.map(([k], i) => b.filter(([, x]) => you[i] != null && x[k] != null && you[i] > x[k]).length);
  return `<section class="card col g12" style="overflow-x:auto"><div class="row between wrap g8"><span class="lbl">Benchmarks side by side · returns in £</span><span class="smuted">Shaded green where you beat the benchmark, red where it beat you</span></div>
    <table class="t" style="min-width:760px"><thead><tr><th scope="col">Portfolio / index</th>${CPERIODS.map(([, l]) => `<th scope="col" class="r">${l}</th>`).join('')}</tr></thead><tbody>
    <tr class="you"><td><span class="row g8"><i class="cdot" style="background:var(--ice)"></i><b>You</b></span></td>${you.map((v) => `<td class="mono r ${v == null ? 'smuted' : v >= 0 ? 'pos' : 'neg'}"><b>${v == null ? '—' : pct(v)}</b></td>`).join('')}</tr>
    ${b.map(([sym, x]) => `<tr><td><span class="row g8"><i class="cdot" style="background:${BENCH_COLOURS[sym] || '#8A8F98'}"></i>${esc(x.name)}</span></td>${CPERIODS.map(([k], i) => cell(x[k], you[i])).join('')}</tr>`).join('')}
    <tr class="tally"><td class="smuted">Benchmarks you beat</td>${wins.map((w, i) => `<td class="mono r smuted">${you[i] == null ? '—' : `${w}/${b.length}`}</td>`).join('')}</tr></tbody></table></section>`;
}
function benchChart() {
  const perf = D.cache.perf || {};
  const s = perf.series || [];
  const bs = perf.benchSeries || {};
  if (s.length < 10) return '';
  const range = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366 }[UI.prange || '1Y'];
  const cut = Date.now() - range * 864e5;
  const idx = s.map((x, i) => (x[0] >= cut ? i : -1)).filter((i) => i >= 0);
  if (idx.length < 3) return '';
  const hide = UI.cmpHide || {};
  const lines = [['you', 'You', 'var(--ice)', idx.map((i) => s[i][1])], ...Object.entries(bs).map(([sym, v]) => [sym, (perf.bench[sym] || {}).name || sym, BENCH_COLOURS[sym] || '#8A8F98', idx.map((i) => v[i])])].filter((l) => l[3].every((x) => x != null && isFinite(x)));
  const reb = lines.map(([k, n, c, v]) => [k, n, c, v.map((x) => x / v[0] * 100)]);
  const shown = reb.filter(([k]) => !hide[k]);
  if (!shown.length) return '';
  const all = shown.flatMap((l) => l[3]); const mn = Math.min(...all), mx = Math.max(...all), pad = (mx - mn) * 0.08 || 1;
  const ends = reb.map(([k, n, c, v]) => [k, n, c, v[v.length - 1] - 100]);
  return `<section class="card col g12"><div class="row between wrap g8"><span class="lbl">Growth of £100 · you vs every benchmark</span><div class="seg">${['1M', '3M', '6M', '1Y'].map((k) => `<button class="${(UI.prange || '1Y') === k ? 'on' : ''}" data-act="prange" data-arg="${k}">${k}</button>`).join('')}</div></div>
    <div class="legend">${ends.sort((a, b) => b[3] - a[3]).map(([k, n, c, e]) => `<button class="lg ${hide[k] ? 'off' : ''}" data-act="cmpLine" data-arg="${esc(k)}"><i style="background:${c}"></i>${esc(n)} <b class="mono ${e >= 0 ? 'pos' : 'neg'}">${pct(e)}</b></button>`).join('')}</div>
    <div style="position:relative;height:280px"><svg viewBox="0 0 1000 280" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" role="img" aria-label="Growth of £100 for you and each benchmark">${shown.map(([k, , c, v]) => `<path d="${linePath(v, 1000, 280, 10, mn - pad, mx + pad)}" fill="none" stroke="${c}" stroke-width="${k === 'you' ? 2.4 : 1.4}" ${k === 'you' ? '' : 'stroke-opacity=".75"'} vector-effect="non-scaling-stroke"/>`).join('')}</svg></div>
    <span class="help">Click a name to hide or show its line. Your line is time-weighted (money you add doesn't move it). Benchmarks are converted to pounds, so currency moves count.</span></section>`;
}

// ---------------------------------------------------------------- Progress: is my wealth growing?
function progressHtml() {
  const t = totals();
  const h = netHistory();
  const perf = D.cache.perf || {};
  const valAt = (ts) => { const x = h.find((p) => new Date(p.d).getTime() >= ts); return x ? x : null; };
  const now = Date.now(); const m0 = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime(); const y0 = new Date(new Date().getFullYear(), 0, 1).getTime();
  const mStart = valAt(m0), yStart = valAt(y0);
  const g = (perf.groups || {}).all || {};
  const invM = (perf.monthly || []).slice(-1)[0];
  const invY = g.ytd;
  const card = (l, v, sub, cls = '') => `<div class="perfcell"><span class="lbl">${l}</span><span class="mono ${cls}" style="font-size:22px">${v}</span><span class="muted" style="font-size:12px">${sub}</span></div>`;
  const dM = mStart ? t.nw - mStart.v : null, dY = yStart ? t.nw - yStart.v : null;
  const addedY = dY != null && invY ? dY - invY.abs : null;
  // Net worth chart from daily snapshots
  let chart = '';
  if (h.length >= 3) {
    const v = h.map((x) => x.v); const mn = Math.min(...v), mx = Math.max(...v), pad = (mx - mn) * 0.1 || 1;
    const path = linePath(v, 1000, 220, 8, mn - pad, mx + pad);
    chart = `<section class="card col g12"><div class="row between wrap g8"><span class="lbl">Net worth over time</span><span class="smuted">${new Date(h[0].d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} → today · ${h.length} days tracked</span></div>
      <div style="position:relative;height:220px"><svg viewBox="0 0 1000 220" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" role="img" aria-label="Net worth over time"><defs><linearGradient id="nwg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7DD3FC" stop-opacity=".22"/><stop offset="1" stop-color="#7DD3FC" stop-opacity="0"/></linearGradient></defs><path d="${path} L1000,220 L0,220 Z" fill="url(#nwg)"/><path d="${path}" fill="none" stroke="#7DD3FC" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>
      <span class="help">Jumps on the days you connected or added an account are expected — the monthly table below separates investment growth from money you added.</span></section>`;
  }
  const months = (perf.monthly || []).slice().reverse();
  const nwMonth = (from, to) => { const a = valAt(from), b = to >= now - 864e5 ? { v: t.nw } : valAt(to); return a && b && new Date(a.d).getTime() - from < 7 * 864e5 ? b.v - a.v : null; };
  const best = months.filter((m) => m.pct != null).sort((a, b) => b.pct - a.pct)[0], worst = months.filter((m) => m.pct != null).sort((a, b) => a.pct - b.pct)[0];
  const beatSpx = months.filter((m) => m.pct != null && m.bench && m.bench['^GSPC'] != null && m.pct > m.bench['^GSPC']).length;
  const judged = months.filter((m) => m.pct != null && m.bench && m.bench['^GSPC'] != null).length;
  const goals = D.local.goals || [];
  return `<div class="perf six">
      ${card('Net worth', gbp(t.nw), `${gbp(t.assets)} assets · ${gbp(t.liab)} owed`)}
      ${card('This month', dM == null ? '—' : sgn(dM), mStart ? 'Change since ' + new Date(mStart.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Tracking starts today', dM == null ? '' : dM >= 0 ? 'pos' : 'neg')}
      ${card('This year', dY == null ? '—' : sgn(dY), yStart ? 'Since ' + new Date(yStart.d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Not enough history yet', dY == null ? '' : dY >= 0 ? 'pos' : 'neg')}
      ${card('Investment gains YTD', invY ? sgn(invY.abs) : '—', invY && invY.pct != null ? pct(invY.pct) + ' return' : 'From your trades', invY ? (invY.abs >= 0 ? 'pos' : 'neg') : '')}
      ${card('Money you added YTD', addedY == null ? '—' : sgn(addedY), 'Net worth change − investment gains', '')}
      ${card('Months beating S&P', judged ? `${beatSpx} of ${judged}` : '—', 'Last 12 months, in £')}
    </div>
    ${chart}
    <div class="grid2">
      <section class="card col g12"><div class="row between wrap g8"><span class="lbl">Goals</span><span class="smuted">${goals.length ? `${goals.filter((x) => goalStatus(x).state === 'on' || goalStatus(x).state === 'done').length} of ${goals.length} on track` : ''}</span></div>
        ${goals.length ? goals.map((g2) => `<div class="row g8" style="align-items:flex-start"><div style="flex:1;min-width:0">${goalRow(g2)}</div><button class="btn sm danger" data-act="removeGoal" data-arg="${esc(g2.id)}" aria-label="Remove goal ${esc(g2.name)}">✕</button></div>`).join('') : '<span class="empty">No goals yet. Examples: "House deposit £40,000 by Sep 2028" counting your Lifetime ISA, or "£100k net worth".</span>'}
        <div class="goalform"><label class="sr" for="goalName">Goal name</label><input type="text" id="goalName" placeholder="Goal, e.g. House deposit"><label class="sr" for="goalTarget">Target</label><input type="number" id="goalTarget" placeholder="Target £" min="1"><label class="sr" for="goalDate">Target date</label><input type="month" id="goalDate"><label class="sr" for="goalBasis">Counts</label><select id="goalBasis">${GOAL_BASIS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}${t.acc.map((a) => `<option value="${esc(a.id)}">${esc(a.name + ' · ' + a.type)}</option>`).join('')}</select><button class="btn primary" data-act="addGoal">Add goal</button></div>
        <span class="help">"On track" compares what you need per month with how fast your net worth actually grew over the last 3 months.</span></section>
      <section class="card col g12"><span class="lbl">The year in review</span>${months.length ? `<div class="kv">
        <span>Best month</span><span class="mono pos">${best ? new Date(best.from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) + ' · ' + pct(best.pct) : '—'}</span>
        <span>Worst month</span><span class="mono neg">${worst ? new Date(worst.from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) + ' · ' + pct(worst.pct) : '—'}</span>
        <span>Investment gains, 12 months</span><span class="mono">${g.y1 ? sgn(g.y1.abs) + (g.y1.pct != null ? ' · ' + pct(g.y1.pct) : '') : '—'}</span>
        <span>S&amp;P 500, 12 months (£)</span><span class="mono">${perf.bench && perf.bench['^GSPC'] && perf.bench['^GSPC'].y1 != null ? pct(perf.bench['^GSPC'].y1) : '—'}</span>
        <span>Dividends &amp; interest, 12 months</span><span class="mono">${g.y1 ? gbp(g.y1.dividends, 2) : '—'}</span>
        <span>Invested (bought − sold), 12 months</span><span class="mono">${g.y1 ? gbp(g.y1.invested) : '—'}</span></div>` : '<span class="empty">Appears once your investment history has synced.</span>'}</section>
    </div>
    ${months.length ? `<section class="card col g12" style="overflow-x:auto"><span class="lbl">Month by month</span><table class="t" style="min-width:860px"><thead><tr><th scope="col">Month</th><th scope="col" class="r">Investment gain</th><th scope="col" class="r">Return</th><th scope="col" class="r">S&amp;P 500 (£)</th><th scope="col" class="r">Bought − sold</th><th scope="col" class="r">Dividends</th><th scope="col" class="r">Net worth change</th><th scope="col" class="r">Money added</th></tr></thead><tbody>
      ${months.map((m) => { const sp = m.bench ? m.bench['^GSPC'] : null; const nw = nwMonth(m.from, m.to); const added = nw != null ? nw - m.abs : null; return `<tr><td>${new Date(m.from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}${m.to >= now - 60000 ? ' <span class="smuted">(so far)</span>' : ''}</td><td class="mono r ${m.abs >= 0 ? 'pos' : 'neg'}">${sgn(m.abs)}</td><td class="mono r ${m.pct == null ? 'smuted' : m.pct >= 0 ? 'pos' : 'neg'}">${m.pct == null ? '—' : pct(m.pct)}</td><td class="mono r ${sp == null ? 'smuted' : m.pct != null && m.pct > sp ? 'cbeat' : 'clag'}">${sp == null ? '—' : pct(sp)}</td><td class="mono r">${gbp(m.invested)}</td><td class="mono r">${gbp(m.dividends, 2)}</td><td class="mono r ${nw == null ? 'smuted' : nw >= 0 ? 'pos' : 'neg'}">${nw == null ? '—' : sgn(nw)}</td><td class="mono r smuted">${added == null ? '—' : sgn(added)}</td></tr>`; }).join('')}
    </tbody></table><span class="help">Investment gain and return come from your trades (Trading 212 and SnapTrade brokers), so money you add never counts as growth. Net worth change uses the app's daily snapshots; "money added" is the part of that change that wasn't investment growth (savings, salary, transfers, and accounts you connected).</span></section>` : ''}`;
}

// ---------------------------------------------------------------- Compare: are my holdings performing?
const CPERIODS = [['d1', 'Today'], ['w1', '1 week'], ['m1', '1 month'], ['ytd', 'YTD'], ['y1', '1 year'], ['all', 'All time']];
function compareHtml() {
  const perf = D.cache.perf;
  if (!perf || !perf.contrib) return `<section class="card col g12"><span class="lbl">Compare</span><p class="empty" style="margin:0">Comparisons appear once your investment accounts and price history have synced (a few minutes after connecting).</p></section>`;
  const P = CPERIODS.some(([k]) => k === UI.cmpP) ? UI.cmpP : 'm1';
  const benches = Object.entries(perf.bench || {});
  const B = (perf.bench || {})[UI.cmpB] ? UI.cmpB : (benches[0] || ['^GSPC'])[0];
  const bm = (perf.bench || {})[B] || { name: 'S&P 500' };
  const bret = bm[P];
  const pl = CPERIODS.find(([k]) => k === P)[1];
  const posBy = {}; for (const p of D.cache.positions || []) posBy[p.acct + '|' + p.ticker] = p;
  const totalVal = (D.cache.positions || []).reduce((t, p) => t + p.value, 0);
  // Rows: each holding's gain in the period. All time uses each holding's total return on cost.
  const rows = Object.entries(perf.contrib).map(([k, c]) => {
    const pos = posBy[k];
    let r = null;
    if (P === 'all') r = pos && pos.cost ? { abs: pos.pl, pct: pos.pl / pos.cost * 100 } : null;
    else r = c.per[P];
    if (!r || (!r.abs && r.pct == null)) return null;
    const acct = accounts().find((a) => a.id === c.acct);
    const obj = pos || { name: c.name, ticker: c.ticker, isin: c.isin, ysym: c.ysym, acct: c.acct, value: 0 };
    return { k, c, pos: obj, r, acct, vs: r.pct != null && bret != null ? r.pct - bret : null, theme: themeOf(obj) };
  }).filter(Boolean);
  rows.sort((a, b) => (b.r.abs || 0) - (a.r.abs || 0));
  const g = (perf.groups.all || {})[P];
  const vsAll = g && g.pct != null && bret != null ? g.pct - bret : null;
  const judged = rows.filter((x) => x.vs != null && x.c.held);
  const beating = judged.filter((x) => x.vs > 0).length;
  const best = rows[0], worst = rows[rows.length - 1];
  const maxAbs = Math.max(1, ...rows.map((x) => Math.abs(x.r.abs || 0)));
  const maxVs = Math.max(1, ...rows.map((x) => Math.abs(x.vs || 0)));
  const bar = (v, max, cls) => `<span class="dbar"><i class="${cls}" style="${v >= 0 ? 'left:50%' : `right:50%`};width:${Math.min(50, Math.abs(v) / max * 50).toFixed(1)}%"></i></span>`;
  const card = (l, v, sub, cls = '') => `<div class="perfcell"><span class="lbl">${l}</span><span class="mono ${cls}" style="font-size:22px">${v}</span><span class="muted" style="font-size:12px">${sub}</span></div>`;
  const pc = (v) => v == null ? '—' : pct(v);
  const accts = accounts().filter(isInv).map((a) => ({ a, r: (perf.groups[a.id] || {})[P] })).filter((x) => x.r);
  // Themes: add up holdings in each theme.
  const th = {};
  for (const x of rows) { const t = th[x.theme] || (th[x.theme] = { abs: 0, base: 0, n: 0 }); t.abs += x.r.abs || 0; t.base += P === 'all' ? (posBy[x.k] ? posBy[x.k].cost : 0) : (x.r.start || 0) + Math.max(0, x.r.invested || 0) / 2; t.n++; }
  const themes = Object.entries(th).map(([name, t]) => ({ name, abs: t.abs, pct: t.base > 1 ? t.abs / t.base * 100 : null, n: t.n })).sort((a, b) => b.abs - a.abs);
  return `<div class="row between wrap g12"><div class="seg" role="group" aria-label="Period">${CPERIODS.map(([k, l]) => `<button class="${P === k ? 'on' : ''}" data-act="cmpP" data-arg="${k}">${l}</button>`).join('')}</div>
      <div class="row g8" style="align-items:center"><span class="lbl">Benchmark</span><div class="seg" role="group" aria-label="Benchmark">${benches.map(([sym, b]) => `<button class="${B === sym ? 'on' : ''}" data-act="cmpB" data-arg="${esc(sym)}">${esc(b.name)}</button>`).join('') || '<span class="muted" style="padding:0 10px">Downloading benchmarks…</span>'}</div></div></div>
    <div class="perf six">
      ${card('Your portfolio', g ? sgn(g.abs) : '—', g && g.pct != null ? pct(g.pct) + ' · ' + pl : pl, g ? (g.abs >= 0 ? 'pos' : 'neg') : '')}
      ${card(esc(bm.name), pc(bret), 'Same dates, in pounds', bret == null ? '' : bret >= 0 ? 'pos' : 'neg')}
      ${card('Difference', vsAll == null ? '—' : (vsAll >= 0 ? '+' : '−') + Math.abs(vsAll).toFixed(1) + ' pts', vsAll == null ? 'Not enough data' : vsAll >= 0 ? 'You\'re ahead' : 'You\'re behind', vsAll == null ? '' : vsAll >= 0 ? 'pos' : 'neg')}
      ${card('Beating the benchmark', judged.length ? `${beating} of ${judged.length}` : '—', 'Holdings you still own')}
      ${card('Best contributor', best ? sgn(best.r.abs) : '—', best ? esc(best.pos.name) : '', best && best.r.abs >= 0 ? 'pos' : 'neg')}
      ${card('Biggest drag', worst ? sgn(worst.r.abs) : '—', worst ? esc(worst.pos.name) : '', worst && worst.r.abs >= 0 ? 'pos' : 'neg')}
    </div>
    ${benchMatrix()}
    ${benchChart()}
    <div class="grid2">
      <section class="card col g12"><span class="lbl">Accounts vs ${esc(bm.name)} · ${pl}</span>${accts.length ? `<table class="t"><thead><tr><th scope="col">Account</th><th scope="col" class="r">Gain</th><th scope="col" class="r">Return</th><th scope="col" class="r">vs ${esc(bm.name)}</th></tr></thead><tbody>${accts.map(({ a, r }) => { const d = r.pct != null && bret != null ? r.pct - bret : null; return `<tr class="click" data-act="openAcct" data-arg="${esc(a.id)}"><td><span class="row g8">${logo(a, 22)}<span class="t">${esc(acctShort(a))}</span></span></td><td class="mono r ${r.abs >= 0 ? 'pos' : 'neg'}">${sgn(r.abs)}</td><td class="mono r">${pc(r.pct)}</td><td class="mono r ${d == null ? '' : d >= 0 ? 'pos' : 'neg'}">${d == null ? '—' : (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pts'}</td></tr>`; }).join('')}</tbody></table>` : '<span class="empty">No investment accounts yet.</span>'}</section>
      <section class="card col g12"><span class="lbl">Themes vs ${esc(bm.name)} · ${pl}</span>${themes.length ? `<table class="t"><thead><tr><th scope="col">Theme</th><th scope="col" class="r">Holdings</th><th scope="col" class="r">Gain</th><th scope="col" class="r">Return</th><th scope="col" class="r">vs</th></tr></thead><tbody>${themes.map((t) => { const d = t.pct != null && bret != null ? t.pct - bret : null; return `<tr><td><span class="row g8"><i class="cdot" style="background:${themeColour(t.name)}"></i>${esc(t.name)}</span></td><td class="mono r muted">${t.n}</td><td class="mono r ${t.abs >= 0 ? 'pos' : 'neg'}">${sgn(t.abs)}</td><td class="mono r">${pc(t.pct)}</td><td class="mono r ${d == null ? '' : d >= 0 ? 'pos' : 'neg'}">${d == null ? '—' : (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1)}</td></tr>`; }).join('')}</tbody></table>` : '<span class="empty">No data for this period.</span>'}</section>
    </div>
    <section class="card col g12" style="overflow-x:auto"><div class="row between wrap g8"><span class="lbl">Every holding vs ${esc(bm.name)} · ${pl} · biggest contributors first</span>${PARQET}</div>
      ${rows.length ? `<table class="t" style="min-width:980px"><thead><tr><th scope="col" style="width:26%">Holding</th><th scope="col">Account</th><th scope="col" class="r">Weight</th><th scope="col" class="r">Return</th><th scope="col" style="width:16%">vs ${esc(bm.name)}</th><th scope="col" class="r" style="width:16%">Contribution</th><th scope="col">Verdict</th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td><div class="row g12">${holdingLogo(x.pos, 28)}<div class="col" style="min-width:0"><span class="t">${esc(x.pos.name)}</span><span class="mono muted" style="font-size:11px">${esc(x.pos.ysym || x.pos.ticker)}${x.c.held ? '' : ' · sold'}</span></div></div></td>
        <td class="muted" style="font-size:13px">${esc(x.acct ? acctShort(x.acct) : '')}</td><td class="mono r">${totalVal && x.pos.value ? (x.pos.value / totalVal * 100).toFixed(1) + '%' : '—'}</td>
        <td class="mono r ${x.r.pct == null ? '' : x.r.pct >= 0 ? 'pos' : 'neg'}">${pc(x.r.pct)}</td>
        <td><div class="row g8" style="align-items:center">${x.vs == null ? '<span class="muted">—</span>' : bar(x.vs, maxVs, x.vs >= 0 ? 'p' : 'n') + `<span class="mono ${x.vs >= 0 ? 'pos' : 'neg'}" style="font-size:12px;min-width:62px;text-align:right">${x.vs >= 0 ? '+' : '−'}${Math.abs(x.vs).toFixed(1)} pts</span>`}</div></td>
        <td><div class="row g8" style="align-items:center;justify-content:flex-end">${bar(x.r.abs || 0, maxAbs, (x.r.abs || 0) >= 0 ? 'p' : 'n')}<span class="mono ${(x.r.abs || 0) >= 0 ? 'pos' : 'neg'}" style="font-size:12px;min-width:76px;text-align:right">${sgn(x.r.abs || 0)}</span></div></td>
        <td>${x.vs == null ? '<span class="muted" style="font-size:12px">—</span>' : x.vs >= 2 ? '<span class="pill pos">Beating</span>' : x.vs <= -2 ? '<span class="pill neg">Lagging</span>' : '<span class="pill flat">In line</span>'}</td></tr>`).join('')}
      </tbody></table>` : '<span class="empty">No holdings with data for this period.</span>'}
      <span class="help">Return is each holding's own money-weighted return over the period, in pounds, including buys, sells and dividends. Contribution is how many pounds it added to (or took from) your portfolio. ${esc(bm.name)} is measured over the same dates and converted to pounds, so currency moves count for both sides. "Beating" means at least 2 percentage points ahead. ${P === 'all' ? 'All time uses each holding’s total return on what you paid.' : ''}</span>
    </section>`;
}

function moneyView() {
  const t = totals();
  if (UI.acct) return `<div class="col g16 fade">${pageHead('Net Worth', '')}${accountDetail(UI.acct)}</div>`;
  const tabs = [['overview', 'Overview'], ['accounts', 'Accounts'], ['investments', 'Investments'], ['compare', 'Compare'], ['progress', 'Progress'], ['markets', 'Markets'], ['allowances', 'Income & tax']];
  let body = '';
  if (UI.wtab === 'compare') body = compareHtml();
  else if (UI.wtab === 'progress') body = progressHtml();
  else if (UI.wtab === 'overview') {
    const cats = Object.entries(t.byCat).sort((a, b) => b[1] - a[1]);
    let acc = 0; const stops = [];
    cats.forEach(([k, v]) => { const p0 = acc / t.assets * 100; acc += v; const p1 = acc / t.assets * 100; stops.push(`${CAT_COLOR[k] || '#8996A8'} ${p0.toFixed(2)}% ${Math.max(p0, p1 - 0.6).toFixed(2)}%, transparent ${Math.max(p0, p1 - 0.6).toFixed(2)}% ${p1.toFixed(2)}%`); });
    body = `
    <section class="col g16"><div class="row between wrap" style="align-items:flex-end;gap:20px"><div class="col g12"><span class="lbl">Net worth · ${t.acc.length} accounts</span><div class="nw" style="font-size:84px">${gbp(t.nw)}</div></div>
      <div class="row g16 wrap"><div class="col g4"><span class="lbl">Assets</span><span class="mono" style="font-size:18px">${gbp(t.assets)}</span></div><div class="col g4"><span class="lbl">Owed</span><span class="mono neg" style="font-size:18px">${gbp(t.liab)}</span></div><div class="col g4"><span class="lbl">Dividends · 12m</span><span class="mono pos" style="font-size:18px">${gbp(D.cache.dividends12m || 0, 2)}</span></div></div></div>
      ${D.cache.perf ? `<div class="col g8"><span class="lbl">Investment gains · ${esc(investedBrokers())}</span>${gainsStrip('all')}${gainsNote()}${workings('all')}</div>` : `<div class="col g8"><span class="lbl">Net worth change</span>${balanceStrip(netHistory())}</div>`}</section>
    <div class="grid2">
      <section class="card col g12" style="min-height:360px"><div class="row between wrap g8"><span class="lbl">Net worth history</span><div class="seg">${['1M', '3M', '6M', '1Y', 'ALL'].map((k) => `<button class="${UI.range === k ? 'on' : ''}" data-act="range" data-arg="${k}">${k}</button>`).join('')}</div></div>${heroChart('wchart')}</section>
      <section class="card col g16"><span class="lbl">Allocation</span>${t.assets > 0 ? `<div class="row g16"><div style="width:150px;height:150px;border-radius:50%;background:conic-gradient(${stops.join(',')});display:grid;place-items:center;flex:0 0 auto"><div style="width:106px;height:106px;border-radius:50%;background:#0B0E14"></div></div><div class="col g8" style="flex:1">${cats.map(([k, v]) => `<div class="row g8" style="font-size:13px"><span style="width:8px;height:8px;border-radius:2px;background:${CAT_COLOR[k] || '#8996A8'}"></span><span style="flex:1;color:var(--soft)">${esc(k)}</span><span class="mono">${gbp(v)}</span><span class="mono muted" style="width:52px;text-align:right">${(v / t.assets * 100).toFixed(1)}%</span></div>`).join('')}</div></div>` : '<div class="empty">Add balances to see your allocation.</div>'}
        <div class="col g4" style="border-top:1px solid var(--line);padding-top:12px"><span class="lbl" style="margin-bottom:4px">Largest accounts</span>${t.acc.slice().sort((a, b) => b.bal - a.bal).slice(0, 4).map((a) => `<button class="item" data-act="openAcct" data-arg="${esc(a.id)}"><span class="row g12">${logo(a, 28)}<span class="t" style="font-size:13px">${esc(a.name)} <span class="muted">· ${esc(a.type || '')}</span></span></span><span class="mono" style="font-size:13px">${gbp(a.bal)}</span></button>`).join('')}<button class="linkbtn" data-act="wtab" data-arg="accounts" style="align-self:flex-start">All accounts →</button></div></section>
    </div>`;
  } else if (UI.wtab === 'accounts') {
    const groups = CAT_ORDER.map((c) => [c, t.acc.filter((a) => (a.cat || 'Other') === c)]).filter(([, l]) => l.length);
    body = groups.length ? groups.map(([c, l]) => `<section class="card col" style="padding:18px 20px"><div class="row between" style="padding:0 6px 10px"><span class="row g8"><span style="width:8px;height:8px;border-radius:2px;background:${CAT_COLOR[c]}"></span><span class="lbl">${esc(c)}</span></span><span class="mono" style="font-size:14px">${gbp(l.reduce((s, a) => s + Number(a.bal || 0), 0))}</span></div>
      <div class="arow head"><span class="lbl">Account</span><span class="lbl" style="text-align:right">Balance</span><span class="lbl">1D</span><span class="lbl">1W</span><span class="lbl">1M</span><span class="lbl">1Y</span><span></span></div>${l.map(acctRow).join('')}</section>`).join('') + `<div class="help">Trading 212 and broker accounts show investment gains (from your trades); other accounts show balance change. Click an account for its full history and holdings. Manual balances are edited in <button class="linkbtn" data-act="settingsTab" data-arg="accounts" style="font-size:12px">Settings → Accounts</button>.</div>`
      : '<div class="empty">No accounts yet — connect Trading 212 or Starling, or enter balances in Settings → Accounts.</div>';
  } else if (UI.wtab === 'investments') {
    body = investmentsHtml();
  } else if (UI.wtab === 'markets') {
    body = marketsHtml();
  } else {
    const al = D.local.allowances || {};
    const w = [['ISA allowance', al.isaUsed || 0, 20000, 'Across all your ISAs this tax year (Trading 212 ISA, HL ISA, Nutmeg ISA and Lifetime ISA).', 'linear-gradient(90deg,#80E4FF,#A78BFA)'], ['Lifetime ISA', al.lisaUsed || 0, 4000, `Counts toward the £20,000. 25% government bonus on this so far: ${gbp((al.lisaUsed || 0) * 0.25)}.`, 'linear-gradient(90deg,#F07BAA,#A78BFA)'], ['Pension contributions', al.sippUsed || 0, 3600, 'Gross. £3,600 is the limit with no earnings; higher with earnings — check your own position.', 'linear-gradient(90deg,#6EE7B7,#80E4FF)']];
    const isas = t.acc.filter((a) => /isa/i.test(a.type || ''));
    body = `${incomeTaxHtml()}<div class="grid3">${w.map(([k, used, lim, note, g]) => `<section class="card col g12"><span class="lbl">${k}</span><span class="mono" style="font-size:28px">${gbp(used)} <span class="muted" style="font-size:14px">of ${gbp(lim)}</span></span><div style="height:8px;border-radius:8px;background:#161C26"><div style="height:8px;border-radius:8px;width:${Math.min(100, used / lim * 100)}%;background:${g}"></div></div><span class="help">${note}</span></section>`).join('')}</div>
      ${isas.length ? `<section class="card col"><span class="lbl" style="padding-bottom:8px">Your ISAs · ${gbp(isas.reduce((s, a) => s + Number(a.bal || 0), 0))} total</span>${isas.map((a) => `<button class="item" data-act="openAcct" data-arg="${esc(a.id)}"><span class="row g12">${logo(a, 28)}<span class="t" style="font-size:13px">${esc(a.name)} <span class="muted">· ${esc(a.type)}</span></span></span><span class="mono">${gbp(a.bal)}</span></button>`).join('')}</section>` : ''}
      <div class="help">Update contributions in <button class="linkbtn" data-act="settingsTab" data-arg="accounts" style="font-size:12px">Settings → Accounts</button>. Limits are the published HMRC figures when YASH HQ was built — check gov.uk if rules change. Not financial advice.</div>`;
  }
  return `<div class="col g16 fade">${pageHead('Net Worth', 'Every account, every investment and how they compare with the S&amp;P 500.')}${subTabs(UI.wtab, 'wtab', tabs)}${body}</div>`;
}

function accountDetail(id) {
  const a = accounts().find((x) => x.id === id);
  if (!a) { UI.acct = null; return moneyView(); }
  const s = seriesFor(a.id);
  const pos = (D.cache.positions || []).filter((p) => p.acct === a.id);
  const st = a.t212 ? (D.cache.status || {})['t212:' + a.t212] : a.snap ? (D.cache.status || {}).snaptrade : null;
  const invested = a.invested || pos.reduce((t, p) => t + p.value, 0);
  const imp = (D.local.imports || {})[a.id];
  return `<div class="col g16 fade">
    <button class="linkbtn" data-act="closeAcct" style="align-self:flex-start">‹ Back to Net Worth</button>
    <section class="row between wrap g16" style="align-items:flex-end"><div class="row g16">${logo(a, 56)}<div class="col g4"><span style="font:500 26px var(--head)">${esc(a.name)}</span><span class="muted">${esc(a.type || '')} · ${a.live ? (st ? 'synced ' + ago(st.at) : 'live') : 'manual balance' + (a.updated ? ', updated ' + ago(a.updated) : '')}</span></div></div>
      <div class="mono ${a.bal < 0 ? 'neg' : ''}" style="font-size:52px;letter-spacing:-.03em">${gbp(a.bal, 2)}</div></section>
    ${isInv(a) && D.cache.perf && D.cache.perf.groups && D.cache.perf.groups[a.id] ? gainsStrip(a.id) + gainsNote() + workings(a.id) : imp ? importGains(a, imp) : balanceStrip(s)}
    ${isInv(a) && D.cache.perf ? `<section class="card col g12"><span class="lbl">Performance vs S&amp;P 500</span>${perfTable(a.id, [a])}</section>` : ''}
    <div class="grid2">
      <section class="card col g12"><span class="lbl">History</span>${miniChart(s)}</section>
      <section class="card col g12"><span class="lbl">Details</span>
        ${a.t212 ? `<div class="kv"><span>Invested (cost)</span><span class="mono">${gbp(a.cost, 2)}</span><span>Value of holdings</span><span class="mono">${gbp(a.invested, 2)}</span><span>Cash available</span><span class="mono">${gbp(a.cash, 2)}</span><span>Unrealised P/L</span><span class="mono ${a.pl >= 0 ? 'pos' : 'neg'}">${gbp(a.pl, 2)}</span><span>Realised P/L</span><span class="mono ${a.realized >= 0 ? 'pos' : 'neg'}">${gbp(a.realized, 2)}</span></div>` : ''}
        ${a.cat === 'Leveraged' ? `<div class="kv"><span>CFD equity (counted)</span><span class="mono">${gbp(a.bal, 2)}</span><span>Notional exposure (not counted)</span><span class="mono gold">${gbp(a.notional || 0)}</span><span>Leverage</span><span class="mono">${a.bal > 0 && a.notional ? (a.notional / a.bal).toFixed(1) + '×' : '—'}</span></div>` : ''}
        ${a.snap ? `<div class="kv"><span>Invested (cost)</span><span class="mono">${gbp(a.cost, 2)}</span><span>Value of holdings</span><span class="mono">${gbp(invested, 2)}</span><span>Unrealised P/L</span><span class="mono ${a.pl >= 0 ? 'pos' : 'neg'}">${gbp(a.pl, 2)}</span></div>` : ''}
        ${!a.live ? `<span class="help">No live connection for this provider. Update the balance whenever you check it${a.cat === 'Investments' ? ', and import statements so gains exclude the money you paid in' : ''}.</span><div class="row g8 wrap"><button class="btn" data-act="settingsTab" data-arg="accounts">Update balance</button>${a.cat === 'Investments' ? `<button class="btn primary" data-act="importStmt" data-arg="${esc(a.id)}">${imp ? 'Import another statement' : 'Import statement (CSV)'}</button>` : ''}</div>` : ''}
        ${imp ? importSummary(a, imp) : ''}
        ${a.holdings && a.holdings.length ? a.holdings.map((h) => `<div class="row between" style="font-size:13px"><span>${esc(h.name)}</span><span class="mono">${gbp(h.gbp)}</span></div>`).join('') : ''}
        ${a.note ? `<span class="help">${esc(a.note)}</span>` : ''}</section>
    </div>
    ${pos.length ? `<section class="card col g12" style="overflow-x:auto"><div class="row between"><span class="lbl">Holdings · ${pos.length}</span>${PARQET}</div><table class="t" style="min-width:760px"><thead><tr><th scope="col">Instrument</th><th scope="col" class="r">Quantity</th><th scope="col" class="r">Value</th><th scope="col" class="r">Weight</th><th scope="col" class="r">Return</th></tr></thead><tbody>${pos.map((p) => `<tr><td><div class="row g12">${holdingLogo(p, 28)}<div class="col"><span>${esc(p.name)}</span><span class="mono muted" style="font-size:11px">${esc(p.ysym || p.ticker)}</span></div></div></td><td class="mono r">${p.qty.toLocaleString('en-GB', { maximumFractionDigits: 4 })}</td><td class="mono r">${gbp(p.value, 2)}</td><td class="mono r">${invested ? (p.value / invested * 100).toFixed(1) + '%' : '—'}</td><td class="mono r ${p.pl >= 0 ? 'pos' : 'neg'}">${p.pl >= 0 ? '+' : ''}${gbp(p.pl, 2)}${p.cost ? ' · ' + pct(p.pl / p.cost * 100) : ''}</td></tr>`).join('')}</tbody></table></section>` : ''}
  </div>`;
}

function candleSvg() {
  if (UI.barsErr) return `<div class="empty" style="padding:40px 0">${esc(UI.barsErr)}</div>`;
  if (!UI.bars || UI.bars.sym !== UI.sym) { loadBars(); return `<div class="empty" style="padding:40px 0">Loading chart…</div>`; }
  const b = UI.bars.data; const n = b.length;
  if (n < 5) return `<div class="empty">Not enough data for ${esc(UI.sym)}.</div>`;
  const cl = b.map((x) => x.c);
  const sma = cl.map((v, i) => i < 19 ? null : cl.slice(i - 19, i + 1).reduce((s, x) => s + x, 0) / 20);
  const k = 2 / 51; const ema = []; cl.forEach((v, i) => ema.push(i ? v * k + ema[i - 1] * (1 - k) : v));
  const sd = cl.map((v, i) => { if (i < 19) return null; const m = sma[i]; return Math.sqrt(cl.slice(i - 19, i + 1).reduce((s, x) => s + (x - m) ** 2, 0) / 20); });
  let mn = Math.min(...b.map((x) => x.l)), mx = Math.max(...b.map((x) => x.h));
  if (UI.ind.bb) sma.forEach((m, i) => { if (m != null) { mn = Math.min(mn, m - 2 * sd[i]); mx = Math.max(mx, m + 2 * sd[i]); } });
  const pad = (mx - mn) * 0.06; mn -= pad; mx += pad;
  const Y = (v) => (320 - (v - mn) / (mx - mn) * 320).toFixed(1); const bw = 1000 / n;
  let up = '', dn = '', wu = '', wd = '', vu = '', vd = '';
  const vmax = Math.max(...b.map((x) => x.v)) || 1;
  b.forEach((x, i) => {
    const X = (i * bw + bw * 0.18).toFixed(1), w = (bw * 0.64).toFixed(1), cx = (i * bw + bw / 2).toFixed(1);
    const top = Y(Math.max(x.o, x.c)), hh = Math.max(1.5, Math.abs(Y(x.o) - Y(x.c))).toFixed(1);
    const body = `M${X} ${top}h${w}v${hh}h-${w}Z`, wick = `M${cx} ${Y(x.h)}V${Y(x.l)}`, vb = `M${X} 70V${(70 - x.v / vmax * 62).toFixed(1)}h${w}V70Z`;
    if (x.c >= x.o) { up += body; wu += wick; vu += vb; } else { dn += body; wd += wick; vd += vb; }
  });
  const cp = (a) => a.map((v, i) => v == null ? '' : `${a.slice(0, i).some((z) => z != null) ? 'L' : 'M'}${(i * bw + bw / 2).toFixed(1)} ${Y(v)}`).join('');
  let bb = '';
  if (UI.ind.bb) { const upper = sma.map((m, i) => m == null ? null : m + 2 * sd[i]); let low = ''; for (let i = n - 1; i >= 19; i--) low += `L${(i * bw + bw / 2).toFixed(1)} ${Y(sma[i] - 2 * sd[i])}`; bb = `<path d="${cp(upper)}${low}Z" fill="rgba(167,139,250,.07)" stroke="rgba(167,139,250,.35)" vector-effect="non-scaling-stroke"/>`; }
  return `<div style="position:relative;flex:1;min-height:300px"><svg viewBox="0 0 1000 320" preserveAspectRatio="none" role="img" aria-label="Candlestick chart" style="position:absolute;inset:0;width:100%;height:100%">
    <path d="M0 80H1000M0 160H1000M0 240H1000" stroke="#161C26" vector-effect="non-scaling-stroke"/>${bb}
    <path d="${wu}" stroke="#6EE7B7" vector-effect="non-scaling-stroke"/><path d="${wd}" stroke="#FB7185" vector-effect="non-scaling-stroke"/><path d="${up}" fill="#6EE7B7"/><path d="${dn}" fill="#FB7185"/>
    ${UI.ind.sma ? `<path d="${cp(sma)}" fill="none" stroke="#80E4FF" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ''}${UI.ind.ema ? `<path d="${cp(ema)}" fill="none" stroke="#D4B47B" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ''}</svg>
    <span class="mono muted" style="position:absolute;right:6px;top:4px;font-size:11px">${fmtPrice(mx - pad)}</span><span class="mono muted" style="position:absolute;right:6px;bottom:4px;font-size:11px">${fmtPrice(mn + pad)}</span></div>
    <div style="position:relative;height:70px;border-top:1px solid #161C26"><svg viewBox="0 0 1000 70" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true"><path d="${vu}" fill="rgba(110,231,183,.35)"/><path d="${vd}" fill="rgba(251,113,133,.35)"/></svg><span class="lbl" style="position:absolute;left:6px;top:6px;font-size:10px">Volume</span></div>
    <div class="row between mono muted" style="font-size:11px"><span>${esc(b[0].t)}</span><span>${esc(b[n - 1].t)}</span></div>`;
}
async function loadBars() {
  if (UI.loadingBars === UI.sym) return;
  const sym = UI.sym; UI.loadingBars = sym;
  const r = await window.yash.series(sym);
  UI.loadingBars = null;
  if (UI.sym !== sym) return;
  if (r.ok) { UI.bars = { sym, data: r.data }; UI.barsErr = ''; } else { UI.barsErr = r.error; }
  render();
}

function diaryView() {
  const off = UI.dayOff;
  const base = new Date(dayStart(off));
  const title = UI.dview === 'month' ? base.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : base.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const toolbar = `<div class="row g8 wrap"><div class="seg">${['day', 'week', 'month'].map((k) => `<button class="${UI.dview === k ? 'on' : ''}" data-act="dview" data-arg="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
    <button class="btn iconbtn" data-act="dayNav" data-arg="-1" aria-label="Previous" style="min-height:40px;min-width:40px">‹</button><button class="btn" data-act="dayNav" data-arg="0">Today</button><button class="btn iconbtn" data-act="dayNav" data-arg="1" aria-label="Next" style="min-height:40px;min-width:40px">›</button>
    <span style="font:500 18px var(--head);margin-left:8px">${title}</span><span style="flex:1"></span>
    ${Object.keys(SRC).filter((k) => k !== 'local').map((k) => `<span class="row muted" style="font-size:12px"><span class="dot" style="background:${SRC[k][1]}"></span>${SRC[k][0]}</span>`).join('')}</div>`;
  let body = '';
  if (UI.dview === 'day') {
    const list = withClashes(dayEvents(off));
    const allDay = list.filter((e) => e.allDay), timed = list.filter((e) => !e.allDay);
    const H0 = 6, H1 = 24, PX = 52;
    const lanes = {}; timed.forEach((e, i) => { const used = new Set(timed.slice(0, i).filter((p) => p.start < e.end && e.start < p.end).map((p) => lanes[p.id])); let l = 0; while (used.has(l)) l++; lanes[e.id] = l; });
    const s0 = dayStart(off);
    const clashes = timed.filter((e) => e.clash);
    const nowTop = off === 0 ? ((Date.now() - s0) / 3600000 - H0) * PX : -1;
    const ev = UI.openEv ? events().find((e) => e.id === UI.openEv) : null;
    body = `${clashes.length ? `<div style="font-size:13px;padding:10px 14px;border-radius:14px;background:rgba(251,113,133,.07);border:1px solid rgba(251,113,133,.3);color:#FDA4AF">Clash: ${clashes.map((e) => esc(e.title) + ' (' + hm(e.start) + ')').join(' overlaps ')}. Move one in its own calendar app.</div>` : ''}
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:16px">
      <section class="card" style="padding:16px 18px">${allDay.length ? `<div class="row g8 wrap" style="margin-bottom:12px">${allDay.map((e) => `<button class="pill flat" data-act="openEvent" data-arg="${esc(e.id)}" style="border:0;font-family:var(--sans);font-size:12px"><span class="dot" style="background:${srcOf(e.src)[1]};margin-right:4px"></span>${esc(e.title)}</button>`).join('')}</div>` : ''}
        <div style="position:relative;height:${(H1 - H0) * PX}px">
        ${Array.from({ length: H1 - H0 }, (_, i) => `<div style="position:absolute;left:0;right:0;top:${i * PX}px;height:${PX}px;border-top:1px solid #161C26"><span class="mono muted" style="font-size:11px">${String(H0 + i).padStart(2, '0')}:00</span></div>`).join('')}
        ${nowTop > 0 && nowTop < (H1 - H0) * PX ? `<div style="position:absolute;left:50px;right:0;top:${nowTop}px;border-top:1px solid #FB7185"><span style="position:absolute;left:-5px;top:-5px;width:9px;height:9px;border-radius:50%;background:#FB7185"></span></div>` : ''}
        ${timed.map((e) => { const top = Math.max(0, ((e.start - s0) / 3600000 - H0) * PX + 2); const h = Math.max(24, (e.end - e.start) / 3600000 * PX - 4); const c = srcOf(e.src)[1]; const l = lanes[e.id] || 0; return `<button data-act="openEvent" data-arg="${esc(e.id)}" style="position:absolute;top:${top}px;height:${h}px;left:${e.clash ? `calc(60px + ${l * 50}% - ${l * 30}px)` : '60px'};width:${e.clash ? 'calc(50% - 34px)' : 'calc(100% - 64px)'};text-align:left;padding:7px 12px;border-radius:12px;background:${hexA(c, 0.1)};border:1px solid ${e.important ? 'rgba(212,180,123,.6)' : hexA(c, 0.3)};${e.important ? 'box-shadow:0 0 24px -6px rgba(212,180,123,.45);' : ''}overflow:hidden;display:flex;flex-direction:column;gap:2px"><span class="row g8" style="width:100%"><span style="font-size:13px;font-weight:500;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.title)}</span>${e.important ? '<span class="chip gold">Priority</span>' : ''}${e.clash ? '<span class="chip neg">Clash</span>' : ''}</span><span class="mono muted" style="font-size:11px">${hm(e.start)}–${hm(e.end)} · ${srcOf(e.src)[0]}</span></button>`; }).join('')}
        </div></section>
      <section class="card col g12" style="align-self:start"><span class="lbl">Event details</span>${ev ? `<span style="font:500 20px var(--head)">${esc(ev.title)}</span><span class="mono" style="color:var(--soft)">${ev.allDay ? 'All day' : new Date(ev.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + hm(ev.start) + '–' + hm(ev.end)}</span><span class="row g8" style="font-size:13px"><span class="dot" style="background:${srcOf(ev.src)[1]};margin:0"></span>${srcOf(ev.src)[0]}${ev.cal ? ' · ' + esc(ev.cal) : ''}</span>${ev.loc ? `<span style="font-size:13px;color:var(--soft)">${esc(ev.loc)}</span>` : ''}${ev.notes ? `<span class="help" style="white-space:pre-line">${esc(ev.notes)}</span>` : ''}` : `<span class="empty">Select an event to see its details. Events are read from your calendars; edit them in Apple Calendar, Google Calendar or Outlook.</span>`}</section>
    </div>`;
  } else if (UI.dview === 'week') {
    body = `<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:10px">${Array.from({ length: 7 }, (_, i) => { const o = off + i; const d = new Date(dayStart(o)); const list = withClashes(dayEvents(o)); return `<section class="card col g8" style="padding:12px;min-height:420px;${o === 0 ? 'border-color:rgba(128,228,255,.35)' : ''}"><span class="lbl" style="${o === 0 ? 'color:var(--ice)' : ''}">${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</span>${list.map((e) => `<button data-act="openEvent" data-arg="${esc(e.id)}" style="text-align:left;padding:8px 10px;border-radius:10px;background:${hexA(srcOf(e.src)[1], 0.1)};border:1px solid ${e.important ? 'rgba(212,180,123,.6)' : e.clash ? 'rgba(251,113,133,.5)' : hexA(srcOf(e.src)[1], 0.25)};display:flex;flex-direction:column;gap:2px"><span class="mono muted" style="font-size:11px">${e.allDay ? 'All day' : hm(e.start)}</span><span style="font-size:12px">${esc(e.title)}</span></button>`).join('')}</section>`; }).join('')}</div>`;
  } else {
    const first = new Date(base.getFullYear(), base.getMonth(), 1); const startOff = (first.getDay() + 6) % 7;
    body = `<section class="card" style="padding:18px;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<span class="lbl" style="padding:4px 8px">${w}</span>`).join('')}
      ${Array.from({ length: 42 }, (_, c) => { const cd = new Date(first.getFullYear(), first.getMonth(), 1 - startOff + c); const o = Math.round((cd.getTime() - dayStart()) / 86400000); const list = dayEvents(o); const isT = o === 0; return `<button data-act="openDay" data-arg="${o}" style="min-height:86px;border-radius:10px;padding:8px;text-align:left;background:${isT ? 'rgba(128,228,255,.08)' : '#0B0E14'};border:1px solid ${isT ? 'rgba(128,228,255,.4)' : '#161C26'};display:flex;flex-direction:column;gap:6px;opacity:${cd.getMonth() === first.getMonth() ? 1 : 0.4}"><span class="mono" style="font-size:12px;color:${isT ? 'var(--ice)' : 'var(--soft)'}">${cd.getDate()}</span><span class="row wrap g4">${list.slice(0, 8).map((e) => `<span style="width:6px;height:6px;border-radius:50%;background:${e.important ? '#D4B47B' : srcOf(e.src)[1]}"></span>`).join('')}</span></button>`; }).join('')}</section>`;
  }
  return `<div class="col g16">${toolbar}${body}</div>`;
}

function dharmaView() {
  const v = verse();
  const fest = /(diwali|deepavali|holi|navratri|janmashtami|shivaratri|ganesh|raksha|dussehra|dasara|pongal|sankranti|ekadashi|purnima|amavasya|rama navami|hanuman|karva|chhath|onam|ugadi|gudi|vasant|basant|guru purnima|lohri|baisakhi|vaisakhi)/i;
  const fests = events().filter((e) => e.start > dayStart() && fest.test(e.title)).slice(0, 5);
  const journal = (D.local.journal || {})[dayKey()] || '';
  return `<div class="col g16 fade" style="position:relative">
  <svg class="geo" viewBox="0 0 400 400" aria-hidden="true"><g fill="none" stroke="#D4B47B" stroke-width=".6"><circle cx="200" cy="200" r="60"/><circle cx="260" cy="200" r="60"/><circle cx="140" cy="200" r="60"/><circle cx="230" cy="148" r="60"/><circle cx="170" cy="148" r="60"/><circle cx="230" cy="252" r="60"/><circle cx="170" cy="252" r="60"/><circle cx="200" cy="200" r="120"/><circle cx="200" cy="200" r="150"/></g></svg>
  <section class="verse"><div class="row g12"><button class="vbtn" data-act="verse" data-arg="-1" aria-label="Previous verse">‹</button><span class="lbl gold">Bhagavad Gītā · ${v.ref}</span><button class="vbtn" data-act="verse" data-arg="1" aria-label="Next verse">›</button></div>
    <p class="sa" lang="sa">${esc(v.sa)}</p><p class="iast">${esc(v.iast)}</p><div style="width:48px;height:1px;background:linear-gradient(90deg,transparent,#D4B47B,transparent)"></div><p class="en">${esc(v.en)}</p>
    <span style="font-size:11px;color:#8F8470">${UI.verseOff ? 'Browsing · today’s verse returns at midnight' : 'Today’s verse · changes at midnight'} · English rendering written for YASH HQ</span></section>
  <div class="grid3" style="position:relative">
    <section class="dcard"><span class="lbl gold">In practice</span><p style="margin:0;font-size:14px;line-height:1.7;color:#D9D0BF">${esc(v.practice)}</p></section>
    <section class="dcard"><span class="lbl gold">Reflect</span><p style="margin:0;font:italic 400 19px/1.5 'Cormorant Garamond',serif;color:#E8D3A6">${esc(v.reflect)}</p></section>
    <section class="dcard" style="flex-direction:row;align-items:center;gap:20px"><div id="medi" style="width:96px;height:96px;border-radius:50%;border:1px solid rgba(212,180,123,.4);display:grid;place-items:center;flex:0 0 auto;box-shadow:0 0 40px rgba(212,180,123,${UI.mediOn ? 0.3 : 0.1})"><span class="mono" style="font-size:20px;color:#E8D3A6">${Math.floor(UI.medi / 60)}:${String(UI.medi % 60).padStart(2, '0')}</span></div><div class="col g8"><span class="lbl gold">Meditation</span><button data-act="medi" style="min-height:44px;padding:0 18px;border-radius:999px;border:1px solid rgba(212,180,123,.35);background:transparent;color:#E8D3A6;font-size:13px">${UI.mediOn ? 'Pause' : UI.medi < 300 ? 'Resume' : 'Begin 5-minute sitting'}</button></div></section>
  </div>
  <div class="grid3" style="position:relative">
    <section class="dcard"><span class="lbl gold">Prayer · Gāyatrī mantra</span><p lang="sa" style="margin:0;font:400 17px/1.8 'Noto Serif Devanagari',serif;color:#E8D3A6">ॐ भूर्भुवः स्वः तत्सवितुर्वरेण्यं भर्गो देवस्य धीमहि धियो यो नः प्रचोदयात्</p><p style="margin:0;font:italic 400 16px/1.5 'Cormorant Garamond',serif;color:#B9A57E">We meditate on the radiant light of the divine; may it awaken our understanding.</p></section>
    <section class="dcard"><label class="lbl gold" for="journal">Journal · ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</label><textarea id="journal" placeholder="A few lines on today’s verse…" style="background:transparent;border:0;border-bottom:1px solid rgba(212,180,123,.2);border-radius:0;color:#F2EBDD;font:17px/1.6 'Cormorant Garamond',serif;min-height:110px;padding:4px 0">${esc(journal)}</textarea><span class="mono" style="font-size:11px;color:#8F8470">Saved on this PC</span></section>
    <section class="dcard"><span class="lbl gold">Festivals</span>${fests.length ? fests.map((e) => `<div class="row between" style="font-size:14px;padding:4px 0"><span style="color:#E8D3A6">${esc(e.title)}</span><span class="mono" style="font-size:11px;color:#8F8470">${new Date(e.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>`).join('') : `<p class="help" style="margin:0">Add a Hindu festival calendar link (.ics) in Settings → Connections → Other calendar links, and upcoming festivals will appear here and in your diary.</p>`}</section>
  </div></div>`;
}

function mailView() {
  const m = D.cache.mail || [];
  if (!D.secrets.googleRefresh) return `<section class="card col g12 fade" style="max-width:640px"><span class="lbl">Gmail</span><p class="empty" style="margin:0">Connect Google in Settings to see unread mail here.</p><button class="btn primary" data-act="go" data-arg="settings" style="align-self:flex-start">Open Settings</button></section>`;
  return `<section class="card col g4 fade" style="padding:16px">${m.map((x) => `<button class="item" data-act="openMail" data-arg="${esc(x.id)}" style="padding:12px;border-bottom:1px solid #161C26;border-radius:0"><span class="col g4" style="min-width:0"><span class="row g8"><span style="font-size:14px;font-weight:500">${esc(x.from)}</span>${x.important ? '<span class="chip gold">Important</span>' : ''}</span><span style="font-size:13px">${esc(x.subject)}</span><span class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.snippet)}</span></span><span class="mono muted" style="font-size:11px;flex:0 0 auto">${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hm(x.at)}</span></button>`).join('') || '<div class="empty" style="padding:12px">No unread mail in the last three days.</div>'}</section>`;
}

// ---------------------------------------------------------------- settings
// ---------- Appearance ----------
const ACCENTS = { Terminal: '#FF9F1C', Ice: '#7DD3FC', Violet: '#A78BFA', Emerald: '#34D399', Amber: '#FBBF24', Rose: '#FB7185', Silver: '#E5E7EB' };
const BACKS = { Black: ['#000000', '#0A0A0C'], Graphite: ['#0C0D10', '#141519'], Midnight: ['#050814', '#0B1020'] };
function look() { const P = D.local.prefs || {}; return { accent: 'Terminal', back: 'Black', density: 'comfortable', scale: 100, corners: 'square', privacy: false, ...(P.layoutV === LAYOUT_V ? P.look || {} : {}) }; }
function applyLook() {
  const L = look(); const r = document.documentElement.style;
  r.setProperty('--ice', ACCENTS[L.accent] || ACCENTS.Ice);
  const b = BACKS[L.back] || BACKS.Black;
  r.setProperty('--bgc', b[0]); r.setProperty('--card', b[1]);
  r.setProperty('--radius', L.corners === 'square' ? '6px' : '14px');
  document.body.classList.toggle('compact', L.density === 'compact');
  document.body.classList.toggle('privacy', !!L.privacy);
  document.body.classList.toggle('square', L.corners === 'square');
  document.body.style.zoom = String((Number(L.scale) || 100) / 100);
}
function setLook(patch) { const P = D.local.prefs || {}; saveLocal({ prefs: { ...P, layoutV: LAYOUT_V, home: P.layoutV === LAYOUT_V ? P.home || [] : [], look: { ...look(), ...patch } } }); applyLook(); render(); }
// ---------- Income & tax ----------
const CGT_AEA = 3000, DIV_ALLOW = 500; // 2026/27 allowances (gov.uk)
function incomeTaxHtml() {
  const it = D.cache.incomeTax;
  if (!it) return `<section class="card col g8"><span class="lbl">Income &amp; tax</span><span class="empty">Appears once your trade history has synced from Trading 212 and your SnapTrade brokers.</span></section>`;
  const T = it.totals; const ty = new Date(it.taxYearStart);
  const tyl = `${ty.getFullYear()}/${String(ty.getFullYear() + 1).slice(2)}`;
  const bar = (used, lim, colour) => `<div class="gbar"><i style="width:${Math.min(100, Math.max(0, used / lim * 100)).toFixed(1)}%;background:${used > lim ? 'var(--neg)' : colour}"></i></div>`;
  const taxable = it.accounts.filter((a) => a.taxable);
  const byHolding = {}; for (const d of it.dividends) if (d.at >= Date.now() - 365 * 864e5) byHolding[d.name] = (byHolding[d.name] || 0) + d.gbp;
  const top = Object.entries(byHolding).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `<div class="grid3">
      <section class="card col g12"><span class="lbl">Capital gains · ${tyl} tax year</span><span class="mono" style="font-size:28px">${sgn(T.realisedTY)} <span class="muted" style="font-size:14px">of ${gbp(CGT_AEA)} tax-free</span></span>${bar(T.realisedTY, CGT_AEA, 'var(--ice)')}
        <span class="help">Realised gains from selling in accounts outside ISAs and pensions (${taxable.map((a) => esc(a.label)).join(', ') || 'none connected'}).${T.realisedKnown ? '' : ' <b>Some sales have no cost on record</b> (bought before the history we can see), so this is incomplete — check with your broker\'s tax report.'} ${T.realisedTY > CGT_AEA ? '<b class="neg">Above the allowance — you may need to report it to HMRC.</b>' : `${gbp(Math.max(0, CGT_AEA - T.realisedTY))} of the allowance left.`}</span></section>
      <section class="card col g12"><span class="lbl">Dividends outside ISAs · ${tyl}</span><span class="mono" style="font-size:28px">${gbp(T.taxableDividendsTY, 2)} <span class="muted" style="font-size:14px">of ${gbp(DIV_ALLOW)} tax-free</span></span>${bar(T.taxableDividendsTY, DIV_ALLOW, 'var(--pos)')}
        <span class="help">Dividends in ISAs and pensions are tax-free and don't count. ${T.taxableDividendsTY > DIV_ALLOW ? '<b class="neg">Above the dividend allowance.</b>' : gbp(Math.max(0, DIV_ALLOW - T.taxableDividendsTY), 2) + ' left.'}</span></section>
      <section class="card col g12"><span class="lbl">Dividend income</span><span class="mono" style="font-size:28px">${gbp(T.dividends12m, 2)}</span><span class="muted" style="font-size:13px">last 12 months · ${gbp(T.dividendsTY, 2)} this tax year · about ${gbp(T.dividends12m / 12, 2)}/month</span>
        ${top.length ? `<div class="col g4" style="margin-top:4px">${top.map(([n, v]) => `<div class="row between" style="font-size:12.5px"><span class="t" style="color:var(--soft)">${esc(n)}</span><span class="mono">${gbp(v, 2)}</span></div>`).join('')}</div>` : '<span class="empty">No dividends yet.</span>'}</section>
    </div>
    <section class="card col g12" style="overflow-x:auto"><span class="lbl">By account · ${tyl}</span><table class="t" style="min-width:720px"><thead><tr><th scope="col">Account</th><th scope="col">Tax</th><th scope="col" class="r">Sold this tax year</th><th scope="col" class="r">Realised gain</th><th scope="col" class="r">Dividends (tax year)</th><th scope="col" class="r">Dividends (12 months)</th></tr></thead><tbody>
      ${it.accounts.map((a) => `<tr><td><span class="row g8">${logo(a, 22)}<span class="t">${esc(a.label)}</span></span></td><td>${a.taxable ? '<span class="pill">Taxable</span>' : '<span class="pill pos">Sheltered</span>'}</td><td class="mono r">${gbp(a.sales)}</td><td class="mono r ${a.realised >= 0 ? 'pos' : 'neg'}">${a.taxable ? sgn(a.realised) + (a.realisedKnown ? '' : ' *') : '<span class="smuted">n/a</span>'}</td><td class="mono r">${gbp(a.dividendsTY, 2)}</td><td class="mono r">${gbp(a.dividends, 2)}</td></tr>`).join('')}
    </tbody></table><span class="help">Trading 212 gives the realised profit on each sale; for HL, Robinhood and Coinbase it's worked out from your purchase history using average cost (* = incomplete history). UK allowances for 2026/27: £3,000 capital gains, £500 dividends. This is a guide, not tax advice — use your broker's tax statements when you file.</span></section>`;
}

function appearanceHtml() {
  const L = look();
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(L[key]) === String(v) ? 'on' : ''}" data-act="look" data-arg="${key}:${v}">${l}</button>`).join('')}</div>`;
  return `<div class="grid2">
    <section class="card col g16"><span class="lbl">Accent colour</span><div class="row g10 wrap">${Object.entries(ACCENTS).map(([k, c]) => `<button class="swatch ${L.accent === k ? 'on' : ''}" data-act="look" data-arg="accent:${k}" title="${k}" aria-label="${k} accent" style="--c:${c}"><i></i>${k}</button>`).join('')}</div>
      <span class="lbl">Background</span>${seg('back', Object.keys(BACKS).map((k) => [k, k]))}
      <span class="lbl">Corners</span>${seg('corners', [['rounded', 'Rounded'], ['square', 'Square']])}</section>
    <section class="card col g16"><span class="lbl">Density</span>${seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']])}
      <span class="lbl">Text size</span>${seg('scale', [[90, '90%'], [100, '100%'], [110, '110%'], [120, '120%']])}
      <span class="lbl">Privacy</span><label class="row g10" style="font-size:14px"><input type="checkbox" ${L.privacy ? 'checked' : ''} data-act="look" data-arg="privacy:${L.privacy ? '' : '1'}"><span>Blur amounts — press <b>H</b> anywhere to toggle. Handy when sharing your screen.</span></label></section>
    <section class="card col g12"><span class="lbl">Command Centre layout</span><p class="help" style="margin:0">On the Command Centre press <b>Customise</b> to drag widgets around, change their width (S to Full), hide ones you don't use, and bring back the calendar, priorities, habits or Spotify panels.</p><div class="row g8"><button class="btn primary" data-act="customiseNow">Customise the Command Centre</button><button class="btn" data-act="resetLayout">Reset layout</button></div></section>
  </div>`;
}

function settingsView() {
  const tabs = [['connections', 'Connections'], ['accounts', 'Accounts'], ['appearance', 'Appearance'], ['ai', 'Daily briefing'], ['general', 'General']];
  const body = { connections: connectionsHtml, accounts: accountsHtml, appearance: appearanceHtml, ai: aiHtml, general: generalHtml }[UI.stab]();
  return `<div class="col g16 fade">${pageHead('Settings', 'Connections, accounts, the daily briefing and how the app behaves.')}${subTabs(UI.stab, 'settingsTab', tabs)}${body}</div>`;
}
function statusLine(keys) {
  const st = D.cache.status || {};
  const s = keys.map((k) => st[k]).filter(Boolean).sort((a, b) => b.at - a.at)[0];
  const r = UI.results[keys[0]];
  if (r) return `<span class="help" style="color:${r.ok ? 'var(--pos)' : 'var(--neg)'}">${esc(r.msg)}</span>`;
  if (!s) return '';
  return `<span class="help" style="color:${s.ok ? 'var(--pos)' : 'var(--neg)'}">${s.ok ? '● Working' : '● Problem'} · ${esc(s.info)} · ${ago(s.at)}</span>`;
}
const sec = (name, label, ph = '') => `<div class="field"><label for="s_${name}">${label}${D.secrets[name] ? ' <span class="pos">· saved ✓</span>' : ''}</label><input type="password" id="s_${name}" data-secret="${name}" placeholder="${D.secrets[name] ? '•••••••• (leave blank to keep)' : esc(ph)}" autocomplete="off"></div>`;
const set = (name, label, ph = '', type = 'text') => `<div class="field"><label for="f_${name}">${label}</label><input type="${type}" id="f_${name}" data-setting="${name}" value="${esc(D.settings[name])}" placeholder="${esc(ph)}"></div>`;
const connCard = (id, title, sub, fields, buttons, help) => `<section class="card conn" data-conn="${id}"><div class="row between"><div class="col g4"><span style="font:500 17px var(--head)">${title}</span><span class="muted" style="font-size:12px">${sub}</span></div></div>${fields}<div class="row g8 wrap">${buttons}</div>${statusLine([id])}${help ? `<details class="help"><summary style="cursor:pointer">How to get this</summary>${help}</details>` : ''}</section>`;

function connectionsHtml() {
  const S = D.secrets;
  return `<div class="help">Keys and passwords are stored only on this PC${D.encrypted ? ', encrypted with Windows' : ''}. Every connection is read-only — YASH HQ can't move money, send mail or change calendars.</div>
  ${overviewCard()}
  <div class="grid2">
  ${t212Card()}
  ${bankCard()}
  ${brokerCard()}
  ${connCard('starling', 'Starling Bank', S.starlingToken ? 'Connected' : 'Not connected', sec('starlingToken', 'Personal access token'),
    `<button class="btn primary" data-act="saveConn" data-test="starling">Save &amp; test</button>${S.starlingToken ? '<button class="btn danger" data-act="disconnect" data-arg="starling">Disconnect</button>' : ''}`,
    `<ol><li>Sign up at developer.starlingbank.com and link your Starling account (scan the QR code in the app).</li><li>Personal Access → Create token with <b>account:read</b> and <b>balance:read</b> only.</li><li>Paste the token here.</li></ol>`)}
  ${connCard('cdc', 'Crypto.com Exchange', S.cdcKey ? 'Connected' : 'Not connected', sec('cdcKey', 'API key') + sec('cdcSecret', 'Secret key'),
    `<button class="btn primary" data-act="saveConn" data-test="cdc">Save &amp; test</button>${S.cdcKey ? '<button class="btn danger" data-act="disconnect" data-arg="cdc">Disconnect</button>' : ''}`,
    `<ol><li>crypto.com/exchange → Settings → <b>API Keys</b> → create a key with read-only permission (no trading, no withdrawals).</li><li>Paste the key and secret here.</li></ol>Coins kept only in the Crypto.com <b>App</b> aren't visible to this API — add that balance under Settings → Accounts instead.`)}
  ${connCard('market', 'Market data · built in', 'Yahoo Finance · no key needed', `<div class="field"><label for="f_watchlist">Watchlist (up to 8, comma separated)</label><input type="text" id="f_watchlist" data-setting="watchlist" data-list="1" value="${esc((D.settings.watchlist || []).join(', '))}"></div>`,
    `<button class="btn primary" data-act="saveConn" data-test="market">Save &amp; test</button>`,
    `Prices, daily history for your holdings, and the S&amp;P 500 baseline come from Yahoo Finance's public chart data — free, no account, may be delayed. Symbols: <b>^GSPC</b> S&amp;P 500, <b>^FTSE</b> FTSE 100, <b>^IXIC</b> Nasdaq, <b>GC=F</b> gold, <b>BTC-USD</b> Bitcoin, <b>GBPUSD=X</b> pound/dollar, <b>VUSA.L</b> for London listings, <b>NVDA</b> for US shares.`)}
  ${newsCard()}
  ${connCard('google', 'Google Calendar + Gmail', S.googleRefresh ? 'Connected' : 'Not connected', set('googleClientId', 'OAuth client ID', 'xxxx.apps.googleusercontent.com') + sec('googleClientSecret', 'OAuth client secret'),
    `<button class="btn" data-act="saveConn">Save</button><button class="btn primary" data-act="connectGoogle">${S.googleRefresh ? 'Reconnect' : 'Sign in with Google'}</button>${S.googleRefresh ? '<button class="btn danger" data-act="disconnect" data-arg="google">Disconnect</button>' : ''}`,
    `<ol><li>Go to console.cloud.google.com → create a project.</li><li>APIs &amp; Services → Library → enable <b>Google Calendar API</b> and <b>Gmail API</b>.</li><li>OAuth consent screen → External → add yourself as a test user, then click <b>Publish app</b> (otherwise Google signs you out every 7 days). You'll see an "unverified app" warning — that's expected for a personal app.</li><li>Credentials → Create credentials → OAuth client ID → <b>Desktop app</b>. Paste the client ID and secret here, Save, then Sign in.</li></ol>`)}
  ${connCard('icloud', 'Apple iCloud Calendar', S.icloudAppPassword && D.settings.icloudUser ? 'Connected' : 'Not connected', set('icloudUser', 'Apple ID email', 'you@icloud.com', 'email') + sec('icloudAppPassword', 'App-specific password', 'xxxx-xxxx-xxxx-xxxx'),
    `<button class="btn primary" data-act="saveConn" data-test="icloud">Save &amp; test</button>${S.icloudAppPassword ? '<button class="btn danger" data-act="disconnect" data-arg="icloud">Disconnect</button>' : ''}`,
    `<ol><li>Sign in at account.apple.com → Sign-In and Security → <b>App-Specific Passwords</b>.</li><li>Create one called "YASH HQ" and paste it here with your Apple ID email.</li></ol>Your real Apple ID password is never used.`)}
  ${connCard('outlook', 'Outlook calendar + other calendar links', D.settings.outlookIcsUrl ? 'Linked' : 'Not linked', set('outlookIcsUrl', 'Outlook published calendar link (.ics)', 'https://outlook.live.com/owa/calendar/…/calendar.ics') + `<div class="field"><label for="f_extraIcsUrls">Other calendar links (.ics) — one per line, e.g. a Hindu festival calendar or your university timetable</label><textarea id="f_extraIcsUrls" data-setting="extraIcsUrls">${esc(D.settings.extraIcsUrls)}</textarea></div>`,
    `<button class="btn primary" data-act="saveConn" data-test="outlook">Save &amp; test</button>`,
    `<ol><li>outlook.com → Settings → Calendar → <b>Shared calendars</b> → Publish a calendar.</li><li>Choose your calendar and "Can view all details", Publish, then copy the <b>ICS</b> link here.</li></ol>Anyone with that link can see the calendar, so keep it private.`)}
  ${connCard('spotify', 'Spotify', S.spotifyRefresh ? 'Connected' : 'Not connected', set('spotifyClientId', 'Client ID'),
    `<button class="btn" data-act="saveConn">Save</button><button class="btn primary" data-act="connectSpotify">${S.spotifyRefresh ? 'Reconnect' : 'Sign in with Spotify'}</button>${S.spotifyRefresh ? '<button class="btn danger" data-act="disconnect" data-arg="spotify">Disconnect</button>' : ''}`,
    `<ol><li>developer.spotify.com/dashboard → Create app (needs Spotify Premium).</li><li>Redirect URI: <b>http://127.0.0.1:43117/callback</b> — exactly this. Tick "Web API".</li><li>Copy the Client ID here, Save, then Sign in.</li></ol>`)}
  </div>`;
}

function overviewCard() {
  const live = (D.cache.accounts || []).filter((a) => a.live && !a.stale);
  const rows = [
    ...live.filter((a) => a.t212 || /^(eb|snap):/.test(String(a.id)) || a.id === 'cdc' || String(a.id).startsWith('starling')).map((a) => ({ a, r: { live: true, how: a.t212 ? 'Trading 212 API' : String(a.id).startsWith('eb:') ? 'Open banking' : String(a.id).startsWith('snap:') ? 'SnapTrade' : 'API', note: 'Synced ' + ago(D.cache.lastSync || Date.now()) } })),
    ...(D.local.manual || []).filter((m) => (Number(m.bal) || Number(m.notional)) && !replacedByLive(m, D.cache.accounts || [])).map((m) => ({ a: m, r: connectRoute(m) }))
  ];
  const nLive = rows.filter((x) => x.r.live).length, nCan = rows.filter((x) => x.r.conn).length, nMan = rows.filter((x) => x.r.manual).length;
  return `<section class="card col g12"><div class="row between wrap g8"><div class="col g4"><span style="font:500 17px var(--head)">Your accounts</span><span class="muted" style="font-size:13px"><span class="pos">${nLive} automatic</span> · ${nCan ? `<span style="color:var(--amber)">${nCan} can be connected</span> · ` : ''}${nMan} by hand (no API exists)</span></div>${nMan ? '<button class="btn primary" data-act="openUpdate">Update manual balances</button>' : ''}</div>
    <div class="ovlist">${rows.map(({ a, r }) => `<div class="ovrow">${logo(a, 26)}<div class="col" style="min-width:0;flex:1"><span class="t">${esc(a.name)} · ${esc(a.type || '')}</span><span class="muted" style="font-size:12px">${esc(r.note)}${r.manual && a.updated ? ' · updated ' + ago(a.updated) : r.manual ? ' · never updated' : ''}</span></div>
      <span class="pill ${r.live ? 'pos' : r.conn ? '' : 'flat'}" style="${r.conn ? 'color:var(--amber)' : ''}">${esc(r.how)}</span>${r.conn ? `<button class="btn sm primary" data-act="goConn" data-arg="${r.conn}">Connect</button>` : r.manual ? `<button class="btn sm" data-act="openUpdate">Update</button>` : '<span style="width:76px"></span>'}</div>`).join('')}</div></section>`;
}
function bankCard() {
  const S = D.secrets;
  const st = D.cache.status || {};
  const linked = Object.keys(st).filter((k) => k.startsWith('eb:'));
  const has = { key: !!S.ebKey, id: !!D.settings.ebAppId };
  const step = (n, done, title, body) => `<div class="wstep ${done ? 'done' : ''}"><span class="wnum">${done ? '✓' : n}</span><div class="col g8" style="flex:1;min-width:0"><b>${title}</b>${body}</div></div>`;
  return `<section class="card conn" data-conn="enablebanking" style="grid-column:1 / -1"><div class="col g4"><span style="font:500 17px var(--head)">Banks &amp; cards · open banking</span><span class="muted" style="font-size:12px">HSBC, Chase, Amex and almost every UK bank · balances update by themselves · read-only · free for your own accounts (via Enable Banking)</span></div>
    ${step(1, has.key, 'Create your security key', `<span class="muted" style="font-size:13px">One click. The private part stays encrypted on this PC; a certificate file is saved to your Downloads folder for step 2.</span><div class="row g8 wrap"><button class="btn ${has.key ? '' : 'primary'}" data-act="makeBankKey">${has.key ? 'Create a new key' : 'Create key'}</button>${UI.certFile ? `<span class="muted" style="font-size:12px">Saved: ${esc(UI.certFile)}</span>` : ''}</div>`)}
    ${step(2, has.id, 'Register YASH HQ with Enable Banking (once)', `<ol class="wlist"><li><a href="https://enablebanking.com/sign-up" data-ext="1">Create a free account</a>, then open <a href="https://enablebanking.com/cp/applications" data-ext="1">Control Panel → Applications</a> → <b>Add a new application</b>.</li><li>Environment <b>Production</b>, name <b>YASH HQ</b>, redirect URL <code>${esc(D.settings.ebRedirect)}</code> <button class="linkbtn" data-act="copyText" data-arg="${esc(D.settings.ebRedirect)}">Copy</button></li><li>Upload <b>YASH-HQ-bank-certificate.crt</b> from your Downloads folder and submit.</li><li>Choose <b>Activate by linking accounts</b> and link your HSBC, Chase and Amex there — this keeps it free.</li><li>Copy the <b>application ID</b> it shows and paste it below.</li></ol>
      <div class="row g8 wrap" style="align-items:flex-end"><div style="flex:1;min-width:260px">${set('ebAppId', 'Application ID', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx')}</div><button class="btn primary" data-act="saveConn" data-test="enablebanking">Save &amp; check</button></div>`)}
    ${step(3, linked.length > 0, 'Connect each bank', has.key && has.id ? `<div class="row g8 wrap">${UI.banks ? `<label class="sr" for="bankPick">Bank</label><select id="bankPick" style="width:auto;min-width:240px"><option value="">Choose your bank…</option>${UI.banks.map((b) => `<option>${esc(b.name)}</option>`).join('')}</select><button class="btn primary" data-act="connectBank">Connect</button>` : '<button class="btn primary" data-act="loadBanks">Choose a bank</button>'}</div><span class="muted" style="font-size:12px">A window opens with your bank's own sign-in page. Access lasts about 90 days; you'll get a reminder to renew.</span>
      ${linked.length ? `<div class="col g4">${linked.map((k) => `<div class="row between g8" style="font-size:13px"><span class="${st[k].ok ? 'pos' : 'neg'}">● ${esc(k.slice(3))}</span><span class="muted" style="flex:1;text-align:right">${esc(st[k].info)}</span><button class="btn danger sm" data-act="removeBank" data-arg="${esc(k.slice(3))}">Remove</button></div>`).join('')}</div>` : ''}` : '<span class="muted" style="font-size:13px">Finish steps 1 and 2 first.</span>')}
    ${statusLine(['enablebanking'])}
    <details class="help"><summary style="cursor:pointer">Advanced: use a private key you made yourself</summary><div class="field" style="margin-top:8px"><label for="s_ebKey">Private key (.pem)${S.ebKey ? ' <span class="pos">· saved ✓</span>' : ''}</label><textarea id="s_ebKey" data-secret="ebKey" placeholder="${S.ebKey ? '•••••••• (leave blank to keep)' : '-----BEGIN PRIVATE KEY-----'}" style="min-height:44px;font:12px var(--mono)"></textarea></div>${S.ebKey ? '<button class="btn danger sm" data-act="disconnect" data-arg="enablebanking" style="margin-top:8px">Remove keys and bank links</button>' : ''}</details></section>`;
}
function brokerCard() {
  const S = D.secrets;
  return connCard('snaptrade', 'Brokers & Coinbase · SnapTrade', S.snapKey ? 'Keys saved' : 'Not connected', `<div class="grid2">${set('snapClientId', 'Client ID', 'PERS-…')}${sec('snapKey', 'Consumer key')}</div>`,
    `<button class="btn primary" data-act="saveConn" data-test="snaptrade">Save &amp; test</button>${S.snapKey ? `<button class="btn" data-act="connectBroker">${/stopped working/.test(((D.cache.status || {}).snaptrade || {}).info || '') ? 'Reconnect' : 'Link a broker'}</button><button class="btn" data-act="refreshBrokers">Refresh data</button><button class="btn danger" data-act="disconnect" data-arg="snaptrade">Disconnect</button>` : ''}`,
    `<ol><li>Create a free personal account at <b>dashboard.snaptrade.com</b> and generate your personal API keys (client ID + consumer key).</li><li>Paste them here and Save &amp; test.</li><li>Press <b>Link a broker</b> — it opens SnapTrade's secure page in your browser. Connect <b>Hargreaves Lansdown</b>, <b>Robinhood</b> and <b>Coinbase</b> one at a time (press Link a broker again for each). Choose read-only if asked.</li><li>Back here, press the sync dot. Balances, holdings and full transaction history come in; the matching manual balances are then ignored automatically. The first history download takes a minute or two.</li></ol>Holdings refresh once a day on SnapTrade's free plan. Nutmeg isn't supported by any free service: keep its balances in Settings → Accounts and import its statements from each Nutmeg account page.`);
}
function newsCard() {
  const feeds = D.settings.newsFeeds || [];
  return `<section class="card conn" data-conn="news"><div class="col g4"><span style="font:500 17px var(--head)">News · FT, BBC and your feeds</span><span class="muted" style="font-size:12px">Headlines only, free · shown in Net Worth → Markets</span></div>
    ${feeds.map((f, i) => `<button class="switch ${f.on ? 'on' : ''}" data-act="toggleFeed" data-arg="${i}"><span>${esc(f.name)}<span class="muted" style="display:block;font-size:11px">${esc(f.url)}</span></span><span class="k"></span></button>`).join('')}
    <div class="grid2" style="grid-template-columns:minmax(0,1fr) minmax(0,2fr)"><input type="text" id="feedName" placeholder="Name, e.g. FT Lex"><input type="text" id="feedUrl" placeholder="https://… RSS or Atom link"></div>
    <div class="row g8 wrap"><button class="btn" data-act="addFeed">Add feed</button><button class="btn primary" data-act="testNews">Test feeds</button></div>${statusLine(['news'])}
    <details class="help"><summary style="cursor:pointer">Good feeds to add</summary>FT Lex: https://www.ft.com/lex?format=rss · FT Global Economy: https://www.ft.com/global-economy?format=rss · FT Companies: https://www.ft.com/companies?format=rss · Bank of England news: https://www.bankofengland.co.uk/rss/news. The FT has no personal API; these are its public headline feeds — full articles open on ft.com (subscription may be needed).</details></section>`;
}

function t212Card() {
  const list = D.settings.t212Accounts || [];
  return `<section class="card conn" style="grid-column:1 / -1"><div class="row between"><div class="row g12">${logo({ name: 'Trading 212', logo: 'trading212.com' }, 40)}<div class="col g4"><span style="font:500 17px var(--head)">Trading 212</span><span class="muted" style="font-size:12px">${list.filter((a) => D.secrets['t212Key:' + a.id]).length} of ${list.length} accounts connected · each account needs its own API key</span></div></div>${list.length < 6 ? '<button class="btn" data-act="addT212">Add account</button>' : ''}</div>
    <div class="grid2">${list.map((a) => `<div class="t212acct conn" data-t212="${esc(a.id)}"><div class="field"><label for="t212l_${esc(a.id)}">Account name</label><input type="text" id="t212l_${esc(a.id)}" data-t212label="1" value="${esc(a.label)}"></div>${sec('t212Key:' + a.id, 'API key')}${sec('t212Secret:' + a.id, 'API secret')}
      <div class="row g8 wrap"><button class="btn primary" data-act="saveT212" data-arg="${esc(a.id)}">Save &amp; test</button>${D.secrets['t212Key:' + a.id] ? `<button class="btn danger" data-act="disconnect" data-arg="t212:${esc(a.id)}">Disconnect</button>` : ''}<button class="btn" data-act="removeT212" data-arg="${esc(a.id)}">Remove</button></div>${statusLine(['t212:' + a.id])}</div>`).join('')}</div>
    <details class="help"><summary style="cursor:pointer">How to get these</summary><ol><li>In the Trading 212 app, switch to the account (your Stocks ISA, or one of your Invest accounts).</li><li>Settings → <b>API (Beta)</b> → Generate API key. Tick only the read permissions (account data, portfolio, history) — leave orders off.</li><li>Paste that key and secret into the matching block here, then Save &amp; test.</li><li>Repeat for each account. Every account has its own key.</li></ol>The API doesn't cover CFD accounts — enter CFD equity and exposure under Settings → Accounts.</details></section>`;
}

function accountsHtml() {
  const al = D.local.allowances || {};
  return `<div class="help">Banks and cards (HSBC, Chase, Amex) connect automatically under Connections → Banks &amp; cards, and Hargreaves Lansdown and Robinhood under Connections → Brokers. Once connected, the matching row below is ignored so nothing is counted twice. Keep typing balances here only for providers with no connection — Nutmeg ISA and Lifetime ISA, your Trading 212 CFD account and the Crypto.com App. Credit cards go in as negative numbers.</div>
  <section class="card col g12"><table class="t"><thead><tr><th scope="col"></th><th scope="col">Account</th><th scope="col">Type</th><th scope="col">Logo website</th><th scope="col" class="r">Balance (£)</th><th scope="col" class="r">Interest % / CFD notional</th><th scope="col"></th></tr></thead><tbody>
    ${(D.local.manual || []).map((a) => `<tr data-man="${esc(a.id)}"${replacedByLive(a, D.cache.accounts || []) ? ' style="opacity:.45" title="Connected live — this manual balance is ignored"' : ''}><td>${logo(a, 30)}</td><td><input type="text" data-mf="name" value="${esc(a.name)}"></td><td><input type="text" data-mf="type" value="${esc(a.type)}"></td><td><input type="text" data-mf="logo" value="${esc(a.logo || '')}" placeholder="e.g. hsbc.co.uk"></td><td class="r"><input type="number" step="0.01" data-mf="bal" value="${Number(a.bal) || 0}" style="text-align:right"></td><td class="r">${a.cat === 'Leveraged' ? `<input type="number" step="1" data-mf="notional" value="${Number(a.notional) || 0}" style="text-align:right" aria-label="CFD notional">` : a.cat === 'Cash' ? `<input type="number" step="0.01" data-mf="rate" value="${Number(a.rate) || ''}" placeholder="AER %" style="text-align:right" aria-label="Interest rate">` : '<span class="muted">—</span>'}</td><td><button class="btn danger" data-act="delManual" data-arg="${esc(a.id)}" style="min-height:32px;font-size:11px;padding:0 10px">Remove</button></td></tr>`).join('')}
  </tbody></table>
  <div class="row g8 wrap"><button class="btn primary" data-act="saveManual">Save balances</button><select id="newCat" style="width:auto"><option>Cash</option><option>Investments</option><option>Pension</option><option>Crypto</option><option>Liability</option><option>Leveraged</option></select><button class="btn" data-act="addManual">Add account</button></div></section>
  <section class="card col g12"><span class="lbl">Contributions this tax year</span><div class="grid3">
    <div class="field"><label for="al_isa">ISA contributions (£, all ISAs)</label><input type="number" id="al_isa" data-al="isaUsed" value="${al.isaUsed || 0}"></div>
    <div class="field"><label for="al_lisa">Lifetime ISA contributions (£)</label><input type="number" id="al_lisa" data-al="lisaUsed" value="${al.lisaUsed || 0}"></div>
    <div class="field"><label for="al_sipp">Pension contributions, gross (£)</label><input type="number" id="al_sipp" data-al="sippUsed" value="${al.sippUsed || 0}"></div></div>
    <button class="btn primary" data-act="saveAllow" style="align-self:flex-start">Save contributions</button></section>
  <section class="card col g12"><span class="lbl">Performance baseline</span><div class="field" style="max-width:320px"><label for="f_since">When did you start investing?</label><input type="date" id="f_since" value="${esc(D.settings.investingSince || '')}"></div>
    <span class="help">Used for the all-time comparison with the S&amp;P 500 in Net Worth → Investments.</span><button class="btn primary" data-act="saveSince" style="align-self:flex-start">Save date</button></section>`;
}

function aiHtml() {
  const u = D.local.aiUsage || {}; const s = D.settings; const b = D.cache.briefing;
  return `<div class="grid2">
  <section class="card conn" data-conn="claude"><span style="font:500 17px var(--head)">Daily Claude briefing</span>
    <span class="help">One short call a day at your chosen time (when your PC is on and YASH HQ is running). Everything else — the assistant, insights, search — runs on your PC for free. This uses an Anthropic API key, which is billed separately from a Claude.ai subscription.</span>
    <button class="switch ${s.aiEnabled ? 'on' : ''}" data-act="toggleSetting" data-arg="aiEnabled"><span>Make a briefing every morning</span><span class="k"></span></button>
    ${sec('anthropicKey', 'Anthropic API key', 'sk-ant-…')}
    <div class="grid2" style="grid-template-columns:repeat(2,minmax(0,1fr))">${set('briefingTime', 'Briefing time', '07:00', 'time')}${set('aiMonthlyCapUSD', 'Monthly spending cap (US$)', '1', 'number')}</div>
    ${set('aiModel', 'Model', 'claude-haiku-5-5')}
    <div class="row g8 wrap"><button class="btn primary" data-act="saveConn">Save</button><button class="btn" data-act="makeBriefing">Make today's briefing now</button>${D.secrets.anthropicKey ? '<button class="btn danger" data-act="disconnect" data-arg="claude">Remove key</button>' : ''}</div>${statusLine(['claude'])}
    <details class="help"><summary style="cursor:pointer">How to get a key</summary><ol><li>console.anthropic.com → sign up → Billing: add a small credit (e.g. $5).</li><li>Set a monthly spend limit there too, for a second safety net.</li><li>API Keys → Create key → paste it here.</li></ol></details></section>
  <section class="card col g12"><span class="lbl">Usage this month</span><span class="mono" style="font-size:34px">$${(u.costUSD || 0).toFixed(4)} <span class="muted" style="font-size:14px">of $${Number(s.aiMonthlyCapUSD || 0).toFixed(2)} cap</span></span>
    <span class="help">${u.calls || 0} briefing${u.calls === 1 ? '' : 's'} · ${(u.inTok || 0) + (u.outTok || 0)} tokens. Estimated from token counts at $${s.aiPriceInPerMTok}/$${s.aiPriceOutPerMTok} per million input/output tokens — adjust in General if prices change. A daily briefing typically costs well under a cent.</span>
    ${b ? `<span class="lbl" style="margin-top:8px">Latest briefing · ${new Date(b.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span><div class="help" style="white-space:pre-line;color:var(--soft);font-size:13px">${esc(b.text)}</div>` : ''}</section></div>`;
}

function generalHtml() {
  const s = D.settings;
  const sw = (k, l) => `<button class="switch ${s[k] ? 'on' : ''}" data-act="toggleSetting" data-arg="${k}"><span>${l}</span><span class="k"></span></button>`;
  return `<div class="grid2"><section class="card col g8"><span class="lbl">Behaviour</span>
    ${sw('startWithWindows', 'Start with Windows (in the background)')}${sw('autoInstallUpdates', 'Install updates automatically when I\'m away')}${sw('closeToTray', 'Closing the window keeps YASH HQ running in the tray')}${sw('notifications', 'Remind me 10 minutes before events')}${sw('reducedMotion', 'Reduce motion')}
    <span class="help">Show the window from anywhere with <b>Ctrl + Shift + Y</b>. Quit fully from the tray icon.</span></section>
  <section class="card conn" data-conn="general"><span class="lbl">Details</span>${set('name', 'Your name', 'Yash')}${set('syncMinutes', 'Calendar and mail refresh (minutes)', '15', 'number')}
    <div class="grid2" style="grid-template-columns:repeat(2,minmax(0,1fr))">${set('aiPriceInPerMTok', 'AI input price ($ per million tokens)', '1', 'number')}${set('aiPriceOutPerMTok', 'AI output price ($ per million tokens)', '5', 'number')}</div>
    <div class="row g8 wrap"><button class="btn primary" data-act="saveConn">Save</button><button class="btn" data-act="openData">Open data folder</button></div>
    <span class="help">YASH HQ ${esc(D.version)} · data stays in your Windows profile.</span></section>
  <section class="card col g12"><span class="lbl">Updates</span><span style="font-size:15px">Version ${esc(D.version)}</span><span class="help">${updateLine()}</span>
    <div class="row g8 wrap">${(D.update || {}).state === 'ready' ? '<button class="btn primary" data-act="installUpdate">Restart to update</button>' : '<button class="btn" data-act="checkUpdates">Check for updates</button>'}<button class="btn" data-act="openReleases">What's new</button></div>
    <span class="help">Checks for updates when it starts and every hour, and downloads them quietly. With automatic install on, an update installs itself while the app is in the tray or your PC has been idle for 10 minutes, and comes back exactly as it was. Your keys and data are always kept.</span></section></div>`;
}
function updateLine() {
  const u = D.update || {};
  return ({ dev: 'Running from source — updates apply to the installed app.', checking: 'Checking for updates…', current: `You're up to date${u.checkedAt ? ' · checked ' + ago(u.checkedAt) : ''}.`, downloading: `Downloading version ${esc(u.version)} · ${u.progress || 0}%`, ready: `Version ${esc(u.version)} is ready — restart to install.`, error: `Couldn't check for updates: ${esc(u.error)}` })[u.state] || 'Updates are checked automatically.';
}

// ---------------------------------------------------------------- overlays: palette + assistant
function commands() {
  const go = (v, extra) => () => { Object.assign(UI, { view: v, acct: null }, extra || {}); closePal(); render(); };
  return [
    ['Go to', 'Command Centre', go('home')],
    ['Net Worth', 'Show my net worth', go('money', { wtab: 'overview' })],
    ['Net Worth', 'Compare my portfolio against the S&P 500', go('money', { wtab: 'investments', hacct: 'all' })],
    ['Net Worth', 'Open Trading 212 holdings', go('money', { wtab: 'investments' })],
    ['Net Worth', 'All accounts', go('money', { wtab: 'accounts' })],
    ['Net Worth', 'Markets and headlines', go('money', { wtab: 'markets' })],
    ['Net Worth', 'Show my ISA contributions', go('money', { wtab: 'allowances' })],
    ['AI', 'Open today’s briefing', () => { closePal(); openAI(); }],
    ['Dharma', 'Open today’s Bhagavad Gita verse', go('dharma', { verseOff: 0 })],
    ['Spotify', 'Play / pause music', () => { closePal(); spotify(UI.sp && UI.sp.playing ? 'pause' : 'play'); }],
    ['Spotify', 'Next track', () => { closePal(); spotify('next'); }],
    ['System', 'Refresh all connected accounts', () => { closePal(); syncNow(); }],
    ['System', 'Connections and settings', go('settings', { stab: 'connections' })],
    ['System', 'Update manual balances', () => openUpdate()],
    ['Money', 'Compare with benchmarks', go('money', { wtab: 'compare' })],
    ['System', 'Customise the Command Centre', () => { closePal(); ACT.customiseNow(); }],
    ['System', 'Appearance: colours, density, text size', go('settings', { stab: 'appearance' })],
    ['System', 'Hide or show amounts (privacy)', () => { closePal(); setLook({ privacy: !look().privacy }); }],
    ['Money', 'Income & tax (dividends, capital gains)', go('money', { wtab: 'allowances' })],
    ['Money', 'Progress & goals', go('money', { wtab: 'progress' })],
    ['Money', 'Refresh broker data (HL, Robinhood)', () => { closePal(); ACT.refreshBrokers(); }],
    ['System', 'Check for updates', () => { closePal(); ACT.checkUpdates(); }],
    ['System', 'Toggle reduced motion', () => { closePal(); toggleSetting('reducedMotion'); }],
    ['Money', 'Swing setups (rescan)', () => { closePal(); ACT.runSetups(); }]
  ];
}
function filtered() {
  const words = UI.q.toLowerCase().replace(/’/g, "'").split(/\s+/).filter(Boolean);
  return commands().filter((c) => { const t = (c[0] + ' ' + c[1]).toLowerCase().replace(/’/g, "'"); return words.every((w) => t.includes(w)); });
}
function openPal() { UI.pal = true; UI.q = ''; UI.sel = 0; renderOverlay(); setTimeout(() => { const i = $('#palq'); if (i) i.focus(); }, 0); }
function closePal() { UI.pal = false; renderOverlay(); }
function palList() {
  const f = filtered();
  UI.sel = Math.min(UI.sel, Math.max(0, f.length - 1));
  return f.map((c, i) => `<button class="cmd ${i === UI.sel ? 'sel' : ''}" data-act="runCmd" data-arg="${i}"><span class="row g12"><span class="lbl" style="width:70px;font-size:10px">${c[0]}</span><span style="font-size:14px">${esc(c[1])}</span></span><span class="muted" style="font-size:11px">↵</span></button>`).join('') || `<div class="empty" style="padding:14px">No command matches. Press Enter to ask YASH AI (answered on your PC, free).</div>`;
}

function openAI() {
  UI.ai = true;
  if (!UI.msgs.length) {
    const b = D.cache.briefing;
    UI.msgs.push({ who: 'bot', text: b && b.day === dayKey() ? `Today's briefing\n\n${b.text}` : localBriefing() });
  }
  renderOverlay();
  setTimeout(() => { const i = $('#aiq'); if (i) i.focus(); }, 0);
}
function localBriefing() {
  const t = totals(); const g = D.cache.perf && D.cache.perf.groups && D.cache.perf.groups.all ? D.cache.perf.groups.all.d1 : null;
  const today = withClashes(dayEvents(0)).filter((e) => !e.allDay);
  const clash = today.filter((e) => e.clash);
  const lines = [`Here's your day (made on your PC).`, ''];
  lines.push(`• Net worth ${gbp(t.nw)}${g && g.pct != null ? `; investments ${sgn(g.abs)} (${pct(g.pct)}) today` : ''}.`);
  lines.push(today.length ? `• ${today.length} event${today.length > 1 ? 's' : ''} today — first is ${today[0].title} at ${hm(today[0].start)}.` : '• Nothing in the diary today.');
  if (clash.length) lines.push(`• Clash: ${clash.map((e) => e.title).join(' and ')}.`);
  const m = D.cache.mail || []; if (m.length) lines.push(`• ${m.length} unread email${m.length > 1 ? 's' : ''}, e.g. ${m[0].from}: “${m[0].subject}”.`);
  const tasks = openTasks().filter((x) => x.key); if (tasks.length) lines.push(`• Priorities: ${tasks.map((x) => x.t).slice(0, 3).join('; ')}.`);
  const q = quotesList().filter((x) => Math.abs(x.changePct) >= 1); if (q.length) lines.push(`• Big movers: ${q.map((x) => `${x.symbol} ${pct(x.changePct)}`).join(', ')}.`);
  if (!D.secrets.anthropicKey) lines.push('', 'Add an Anthropic key in Settings → Daily briefing for a written Claude briefing once a day.');
  return lines.join('\n');
}
function answer(q) {
  const s = q.toLowerCase(); const t = totals();
  if (/net ?worth|worth|wealth|how much/.test(s)) return `Net worth ${gbp(t.nw, 2)} — assets ${gbp(t.assets)}, liabilities ${gbp(t.liab)}, across ${t.acc.length} accounts.${(D.local.manual || []).some((a) => Number(a.notional)) ? '\nCFD notional exposure is shown separately and isn’t counted.' : ''}`;
  if (/isa|allowance|lisa|pension|sipp/.test(s)) { const al = D.local.allowances || {}; return `ISA: ${gbp(al.isaUsed || 0)} of £20,000 used — ${gbp(Math.max(0, 20000 - (al.isaUsed || 0)))} left.\nLifetime ISA: ${gbp(al.lisaUsed || 0)} of £4,000.\nPension contributions: ${gbp(al.sippUsed || 0)} gross.`; }
  if (/tomorrow/.test(s)) { const l = dayEvents(1); return l.length ? 'Tomorrow:\n' + l.map((e) => `• ${e.allDay ? 'All day' : hm(e.start)} ${e.title}`).join('\n') : 'Nothing in the diary tomorrow.'; }
  if (/diary|calendar|today|schedule|meeting|event/.test(s)) { const l = withClashes(dayEvents(0)); return l.length ? 'Today:\n' + l.map((e) => `• ${e.allDay ? 'All day' : hm(e.start)} ${e.title}${e.clash ? ' (clash)' : ''}`).join('\n') : 'Nothing in the diary today.'; }
  if (/mail|email|inbox/.test(s)) { const m = D.cache.mail || []; return m.length ? 'Unread:\n' + m.slice(0, 6).map((x) => `• ${x.from} — ${x.subject}`).join('\n') : 'No unread mail in the last three days.'; }
  if (/theme|sector|defen|robot|commodit|real estate|\bai\b/.test(s)) { const g = themeGroups(D.cache.positions || [], true); return g.length ? 'By theme:\n' + g.map((x) => `• ${x.name} ${gbp(x.value)} (${x.weight.toFixed(0)}%)${x.d1 != null ? ', today ' + pct(x.d1) : ''}`).join('\n') : 'Connect Trading 212 to see your themes.'; }
  if (/hold|position|portfolio|trading 212|t212/.test(s)) { const p = D.cache.positions || []; return p.length ? 'Largest holdings:\n' + p.slice(0, 6).map((x) => `• ${x.name} ${gbp(x.value)} (${x.pl >= 0 ? '+' : ''}${gbp(x.pl)})`).join('\n') : 'Connect Trading 212 to see holdings.'; }
  if (/gold|btc|bitcoin|price|market|s&p|spy|nasdaq/.test(s)) { const q = quotesList(); return q.length ? q.map((x) => `• ${x.symbol} ${fmtPrice(x.price)} (${pct(x.changePct)})`).join('\n') : 'Add a Twelve Data key for live prices.'; }
  if (/gita|verse|dharma/.test(s)) { const v = verse(); return `Bhagavad Gītā ${v.ref}: ${v.en}`; }
  if (/brief|morning|summary|day/.test(s)) return localBriefing();
  return 'I can answer about your net worth, allowances, holdings, prices, today’s or tomorrow’s diary, mail and today’s verse. These answers are worked out on your PC, so they’re free.';
}
function askAI(q) {
  if (!q.trim()) return;
  UI.msgs.push({ who: 'me', text: q }); UI.orb = 'processing'; renderOverlay();
  setTimeout(() => { UI.msgs.push({ who: 'bot', text: answer(q) }); UI.orb = 'responding'; renderOverlay(); setTimeout(() => { UI.orb = 'idle'; renderOverlay(); }, 1200); }, 300);
}

function openUpdate() { UI.upd = true; renderOverlay(); setTimeout(() => { const i = document.querySelector('#updform input'); if (i) i.focus(); }, 0); }
function closeUpdate() { UI.upd = false; renderOverlay(); }
async function saveUpdate() {
  const manual = (D.local.manual || []).map((a) => {
    const b = $(`#upd_${a.id}`), r = $(`#updr_${a.id}`);
    if (!b) return a;
    const nb = Number(b.value), nr = r ? Number(r.value) || 0 : a.rate;
    const changed = b.value !== '' && Math.abs(nb - (Number(a.bal) || 0)) > 0.004;
    return { ...a, bal: b.value === '' ? a.bal : nb, rate: nr, updated: changed || !a.updated ? Date.now() : a.updated, confirmed: Date.now() };
  });
  await saveLocal({ manual });
  UI.upd = false; renderOverlay(); toast('Balances saved'); render();
}
function updateHtml() {
  const list = (D.local.manual || []).filter((m) => !replacedByLive(m, D.cache.accounts || []));
  return `<div class="scrim" data-act="updScrim"><div class="modal fade" role="dialog" aria-label="Update manual balances"><div class="row between" style="padding:18px 20px;border-bottom:1px solid var(--line)"><div class="col g4"><span style="font:500 18px var(--head)">Update manual balances</span><span class="muted" style="font-size:12px">For accounts with no API. Copy the current value from each app — it takes about a minute.</span></div><button class="btn iconbtn" data-act="closeUpdate" aria-label="Close">✕</button></div>
    <div id="updform" class="col" style="padding:8px 20px;max-height:60vh;overflow:auto">${list.map((a) => { const r = connectRoute(a); const cash = a.cat === 'Cash'; return `<div class="updrow">${logo(a, 30)}<div class="col" style="flex:1;min-width:0"><b class="t">${esc(a.name)} · ${esc(a.type)}</b><span class="muted" style="font-size:12px">${a.updated ? 'Last updated ' + ago(a.updated) : 'Never updated'}${r.conn ? ' · tip: this one can connect automatically' : ''}${cash && a.rate ? ` · growing at ${Number(a.rate)}% a year` : ''}</span></div>
      ${cash ? `<label class="col g4" style="width:96px"><span class="lbl" style="font-size:10px">Interest %</span><input type="number" step="0.01" id="updr_${esc(a.id)}" value="${Number(a.rate) || ''}" placeholder="AER"></label>` : ''}
      <label class="col g4" style="width:150px"><span class="lbl" style="font-size:10px">${a.cat === 'Liability' ? 'Owed (negative)' : 'Balance £'}</span><input type="number" step="0.01" id="upd_${esc(a.id)}" value="${Number(a.bal) || 0}" style="text-align:right"></label></div>`; }).join('') || '<div class="empty" style="padding:18px 0">Every account is connected automatically.</div>'}</div>
    <div class="row between g8" style="padding:14px 20px;border-top:1px solid var(--line)"><span class="muted" style="font-size:12px">Cash ISAs with an interest rate grow automatically between updates.</span><div class="row g8"><button class="btn" data-act="closeUpdate">Cancel</button><button class="btn primary" data-act="saveUpdate">Save balances</button></div></div></div></div>`;
}
function renderOverlay() {
  const o = $('#overlay');
  let h = '';
  if (UI.pal) h += `<div class="scrim" data-act="scrim"><div class="pal fade" role="dialog" aria-label="Command palette"><input id="palq" type="text" placeholder="Type a command — try “tomorrow” or “net worth”" value="${esc(UI.q)}" autocomplete="off"><div class="list" id="pallist">${palList()}</div></div></div>`;
  if (UI.ai) {
    const u = D.local.aiUsage || {}; const b = D.cache.briefing;
    h += `<div class="ai fade" role="dialog" aria-label="YASH AI"><div class="row g12" style="padding:18px;border-bottom:1px solid #1B222E"><div class="orb ${UI.orb}" style="width:40px;height:40px"><span class="r1"></span><span class="core" style="inset:9px"></span></div><div class="col" style="flex:1"><span style="font:500 16px var(--head)">YASH AI</span><span class="lbl" style="font-size:10px">Questions answered locally · free</span></div><button class="btn iconbtn" data-act="closeAI" aria-label="Close" style="min-width:40px;min-height:40px">✕</button></div>
      <div class="col g12" id="msgs" style="flex:1;overflow:auto;padding:16px">${UI.msgs.map((m) => `<div class="msg ${m.who === 'me' ? 'me' : 'bot'}">${esc(m.text)}</div>`).join('')}</div>
      <div class="row g8 wrap" style="padding:0 16px 10px">${['Net worth', 'Today', 'Tomorrow', 'Unread mail', 'Holdings'].map((c) => `<button class="btn" data-act="chip" data-arg="${c}" style="min-height:30px;font-size:11px;padding:0 10px">${c}</button>`).join('')}${D.secrets.anthropicKey ? `<button class="btn" data-act="makeBriefing" style="min-height:30px;font-size:11px;padding:0 10px">${b && b.day === dayKey() ? 'Regenerate briefing' : 'Make Claude briefing'}</button>` : ''}</div>
      <div class="row g8" style="padding:12px 16px 6px;border-top:1px solid #1B222E"><input id="aiq" type="text" placeholder="Ask about your money, diary, mail…" autocomplete="off"><button class="btn primary" data-act="sendAI">Send</button></div>
      <div class="help" style="padding:0 16px 14px">Claude briefing this month: $${(u.costUSD || 0).toFixed(4)} of $${Number(D.settings.aiMonthlyCapUSD || 0).toFixed(2)} cap</div></div>`;
  }
  if (UI.upd) h += updateHtml();
  o.innerHTML = h;
  const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight;
}

// ---------------------------------------------------------------- actions
function toast(msg) { UI.toast = msg; let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); } t.className = 'toast'; t.textContent = msg; clearTimeout(toast.tm); toast.tm = setTimeout(() => { t.remove(); }, 3600); }
async function syncNow() { D.syncing = true; render(); const r = await window.yash.syncNow(); if (r.ok) { D = r.data; toast('Everything refreshed'); } else toast(r.error); render(); }
async function saveLocal(patch) { Object.assign(D.local, patch); await window.yash.setLocal(patch); }
async function toggleSetting(k) { D.settings[k] = !D.settings[k]; await window.yash.setSettings({ [k]: D.settings[k] }); render(); }
async function spotify(action, arg) {
  if (!D.secrets.spotifyRefresh) { toast('Connect Spotify in Settings first'); return; }
  const r = await window.yash.spotifyControl(action, arg);
  if (r.ok) UI.sp = r.data; else { toast(r.error); }
  const el = $('#sp'); if (el) el.innerHTML = spotifyBody();
}
async function pollSpotify() {
  if (!D || !D.secrets.spotifyRefresh || document.visibilityState !== 'visible' || UI.view !== 'home') return; // only while the panel is on screen
  const r = await window.yash.spotifyNow();
  UI.sp = r.ok ? r.data : { error: r.error };
  const el = $('#sp'); if (el && !el.contains(document.activeElement) && !mouseDown) el.innerHTML = spotifyBody();
}

const ACT = {
  go: (v) => {
    if (v === 'home') setTimeout(pollSpotify, 50);
    const alias = { wealth: ['money', { wtab: 'overview' }], investments: ['money', { wtab: 'investments' }], markets: ['money', { wtab: 'markets' }], swing: ['money', { wtab: 'markets' }], command: ['home', {}] };
    const [view, extra] = alias[v] || [v, {}];
    Object.assign(UI, { view, acct: null }, extra); render(); $('#main').scrollTop = 0;
  },
  openAcct: (id) => { UI.view = 'money'; UI.acct = id; render(); $('#main').scrollTop = 0; },
  closeAcct: () => { UI.acct = null; render(); },
  hacct: (id) => { UI.hacct = id; UI.theme = null; render(); },
  toggleRight: () => { UI.rightOpen = !UI.rightOpen; render(); },
  openPal, openAI,
  closeAI: () => { UI.ai = false; renderOverlay(); },
  scrim: (a, el, e) => { if (e.target === el) closePal(); },
  updScrim: (a, el, e) => { if (e.target === el) closeUpdate(); },
  runCmd: (i) => { const c = filtered()[Number(i)]; if (c) c[2](); },
  sendAI: () => { const i = $('#aiq'); askAI(i.value); i.value = ''; i.focus(); },
  chip: (c) => askAI(c),
  range: (k) => { UI.range = k; render(); },
  wtab: (k) => { UI.wtab = ({ holdings: 'investments', tax: 'allowances' })[k] || k; UI.acct = null; UI.view = 'money'; render(); },
  mtab: (k) => { UI.wtab = k; UI.acct = null; UI.view = 'money'; render(); $('#main').scrollTop = 0; },
  mapMode: (k) => { UI.mapMode = k; if (UI.view !== 'home') UI.view = 'home'; render(); },
  scrollTo: (id) => { const el = $('#w_' + id); if (el) el.scrollIntoView({ behavior: D.settings.reducedMotion ? 'auto' : 'smooth', block: 'center' }); },
  runSetups: async () => { if (UI.scanning) return; UI.scanning = true; render(); toast('Screening about 100 stocks — takes a minute…'); const r = await window.yash.runSetups(); UI.scanning = false; if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; toast(r.data); } else toast(r.error); render(); },
  area: (k) => { UI.area = k; render(); },
  prange: (k) => { UI.prange = k; render(); },
  theme: (k) => { UI.theme = k || null; render(); },
  focusToggle: () => {
    if (UI.focusEnd) { UI.focusLeft = focusRemaining(); UI.focusEnd = null; clearInterval(UI.focusT); render(); return; }
    const left = UI.focusLeft && UI.focusLeft > 0 ? UI.focusLeft : FOCUS_MIN * 60;
    UI.focusEnd = Date.now() + left * 1000; UI.focusLeft = null;
    if (D.secrets.spotifyRefresh && !(UI.sp && UI.sp.playing)) spotify('play');
    clearInterval(UI.focusT); UI.focusT = setInterval(focusTick, 1000); render();
  },
  focusReset: () => { clearInterval(UI.focusT); UI.focusEnd = null; UI.focusLeft = null; render(); },
  toggleFeed: async (i) => { const feeds = (D.settings.newsFeeds || []).map((f, n) => n === Number(i) ? { ...f, on: !f.on } : f); D.settings.newsFeeds = feeds; await window.yash.setSettings({ newsFeeds: feeds }); render(); },
  addFeed: async () => { const name = $('#feedName').value.trim(), url = $('#feedUrl').value.trim(); if (!/^https:\/\//i.test(url)) { toast('Feed links must start with https://'); return; } const feeds = [...(D.settings.newsFeeds || []), { name: name || new URL(url).hostname, url, on: true }]; D.settings.newsFeeds = feeds; await window.yash.setSettings({ newsFeeds: feeds }); render(); },
  testNews: async () => { UI.results.news = { ok: true, msg: 'Testing…' }; render(); const r = await window.yash.test('news'); UI.results.news = { ok: r.ok, msg: '● ' + (r.ok ? r.data : r.error) }; const st = await window.yash.getState(); if (st.ok) D = st.data; render(); },
  saveSince: async () => { const v = $('#f_since').value; D.settings.investingSince = v; await window.yash.setSettings({ investingSince: v }); toast('Saved — the comparison updates on the next sync'); window.yash.syncNow().then((x) => { if (x.ok) { D = x.data; render(true); } }); },
  pickSym: (s) => { UI.sym = s; UI.bars = null; UI.barsErr = ''; UI.view = 'money'; UI.wtab = 'markets'; UI.acct = null; render(); },
  ind: (k) => { UI.ind[k] = !UI.ind[k]; render(); },
  dview: (k) => { UI.dview = k; render(); },
  dayNav: (d) => { const n = Number(d); if (!n) UI.dayOff = 0; else UI.dayOff += n * (UI.dview === 'week' ? 7 : UI.dview === 'month' ? 30 : 1); render(); },
  openDay: (o) => { UI.dayOff = Number(o); UI.dview = 'day'; render(); },
  openEvent: (id) => { const e = events().find((x) => x.id === id); if (e) toast(`${e.title} · ${e.allDay ? 'all day' : hm(e.start) + '–' + hm(e.end)}${e.loc ? ' · ' + e.loc : ''}`); },
  verse: (d) => { UI.verseOff += Number(d); render(); },
  medi: () => {
    if (UI.mediOn) { clearInterval(UI.medT); UI.mediOn = false; render(); return; }
    if (UI.medi <= 0) UI.medi = 300; UI.mediOn = true; render();
    UI.medT = setInterval(() => {
      UI.medi -= 1;
      if (UI.medi <= 0) { clearInterval(UI.medT); UI.mediOn = false; UI.medi = 300; const log = { ...(D.local.habitLog || {}) }; log[dayKey()] = { ...(log[dayKey()] || {}), Meditation: true }; saveLocal({ habitLog: log }); toast('Meditation complete · habit logged'); render(); return; }
      const el = $('#medi span'); if (el) el.textContent = `${Math.floor(UI.medi / 60)}:${String(UI.medi % 60).padStart(2, '0')}`;
    }, 1000);
  },
  toggleTask: (id) => { const tasks = (D.local.tasks || []).map((t) => t.id === id ? { ...t, done: !t.done, doneDay: !t.done ? dayKey() : null } : t); saveLocal({ tasks }); render(); },
  keyTask: (id) => { const tasks = (D.local.tasks || []).map((t) => t.id === id ? { ...t, key: !t.key } : t); saveLocal({ tasks }); render(); },
  delTask: (id) => { saveLocal({ tasks: (D.local.tasks || []).filter((t) => t.id !== id) }); render(); },
  toggleHabit: (h) => { const log = { ...(D.local.habitLog || {}) }; const d = { ...(log[dayKey()] || {}) }; d[h] = !d[h]; log[dayKey()] = d; saveLocal({ habitLog: log }); render(); },
  openMail: (id) => { const m = (D.cache.mail || []).find((x) => x.id === id); if (m) window.yash.openExternal(m.link); },
  sp: (a) => spotify(a),
  cmpP: (k) => { UI.cmpP = k; render(); },
  look: (a) => { const i = a.indexOf(':'); const k = a.slice(0, i), v = a.slice(i + 1); setLook({ [k]: k === 'scale' ? Number(v) : k === 'privacy' ? !!v : v }); },
  customiseNow: () => { UI.view = 'home'; UI.editHome = true; render(); },
  editHome: () => { UI.editHome = !UI.editHome; render(); },
  resetLayout: () => { if (!confirm('Put every panel back where it started?')) return; saveLocal({ prefs: { ...(D.local.prefs || {}), layoutV: LAYOUT_V, home: [] } }); render(); },
  wSize: (a) => { const [id, n] = a.split(':'); const L = homeLayout(); const w = L.find((x) => x.id === id); if (w) { w.span = Number(n); saveLayout(L); render(); } },
  wHide: (id) => { const L = homeLayout(); const w = L.find((x) => x.id === id); if (w) { w.hidden = !w.hidden; saveLayout(L); render(); } },
  wMove: (a) => { const [id, d] = a.split(':'); const L = homeLayout(); const i = L.findIndex((x) => x.id === id); const j = Math.max(0, Math.min(L.length - 1, i + Number(d))); if (i >= 0 && i !== j) { const [it] = L.splice(i, 1); L.splice(j, 0, it); saveLayout(L); render(); } },
  mvR: (k) => { UI.mvR = k; render(); },
  cmpLine: (k) => { UI.cmpHide = UI.cmpHide || {}; UI.cmpHide[k] = !UI.cmpHide[k]; render(); },
  refreshBrokers: async () => { toast('Asking your brokers for fresh data…'); const r = await window.yash.brokerRefresh(); toast(r.ok ? r.data : r.error); },
  addGoal: () => {
    const g = (id) => $(id) && $(id).value;
    const name = (g('#goalName') || '').trim(), target = Number(g('#goalTarget')), date = g('#goalDate') || '', basis = g('#goalBasis') || 'networth';
    if (!name || !(target > 0)) { toast('Give the goal a name and a target amount'); return; }
    saveLocal({ goals: [...(D.local.goals || []), { id: Math.random().toString(36).slice(2, 9), name, target, date, basis, created: Date.now() }] });
    toast('Goal added'); render();
  },
  removeGoal: (id) => { saveLocal({ goals: (D.local.goals || []).filter((x) => x.id !== id) }); render(); },
  cmpB: (k) => { UI.cmpB = k; render(); },
  hsort: (k) => { const st = hsortState(); const hsort = st.k === k ? { k, dir: -st.dir } : { k, dir: k === 'name' ? 1 : -1 }; saveLocal({ prefs: { ...(D.local.prefs || {}), hsort } }); render(); },
  hdir: () => { const st = hsortState(); saveLocal({ prefs: { ...(D.local.prefs || {}), hsort: { ...st, dir: -st.dir } } }); render(); },
  hshow: (k) => { UI.hshow = k; render(); },
  hclear: () => { UI.hshow = 'all'; UI.hq = ''; UI.theme = null; render(); },
  importStmt: (id) => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv,text/csv'; f.onchange = () => { if (f.files[0]) importStatement(id, f.files[0]); }; f.click(); },
  removeImport: (id) => { const imports = { ...(D.local.imports || {}) }; delete imports[id]; saveLocal({ imports }); toast('Statement data removed'); render(); },
  spLists: async () => {
    if (UI.spLists) { UI.spLists = null; render(); return; }
    const r = await window.yash.spotifyPlaylists();
    if (!r.ok) { toast(r.error); return; }
    UI.spLists = r.data || []; render();
  },
  spPlay: (i) => { const p = UI.spLists && UI.spLists[Number(i)]; if (p) { UI.spLists = null; spotify('play', p.uri); } },
  syncNow,
  settingsTab: (k) => { UI.view = 'settings'; UI.stab = k; UI.acct = null; render(); },
  toggleSetting: (k) => toggleSetting(k),
  saveConn: async (a, el) => {
    const card = el.closest('.conn'); const id = card.dataset.conn;
    const patch = {};
    card.querySelectorAll('[data-setting]').forEach((i) => { let v = i.value; if (i.dataset.list) v = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 7); else if (i.type === 'number') v = Number(v); patch[i.dataset.setting] = v; });
    if (Object.keys(patch).length) { const r = await window.yash.setSettings(patch); if (!r.ok) { toast(r.error); return; } Object.assign(D.settings, patch); }
    for (const i of card.querySelectorAll('[data-secret]')) if (i.value.trim()) { const r = await window.yash.setSecret(i.dataset.secret, i.value.trim()); if (!r.ok) { toast(r.error); return; } D.secrets[i.dataset.secret] = true; i.value = ''; }
    const test = el.dataset.test;
    if (test) { UI.results[id] = { ok: true, msg: 'Testing…' }; render(); const r = await window.yash.test(test); UI.results[id] = { ok: r.ok, msg: r.ok ? '● ' + r.data : '● ' + r.error }; render(); if (r.ok) window.yash.syncNow().then((s) => { if (s.ok) { D = s.data; render(); } }); }
    else { toast('Saved'); render(); }
  },
  connectGoogle: async (a, el) => { await ACT.saveConn(a, el); toast('Finish signing in in your browser…'); const r = await window.yash.connectGoogle(); UI.results.google = { ok: r.ok, msg: r.ok ? '● Connected — calendars and mail syncing' : '● ' + r.error }; const s = await window.yash.getState(); if (s.ok) D = s.data; render(); },
  connectSpotify: async (a, el) => { await ACT.saveConn(a, el); toast('Finish signing in in your browser…'); const r = await window.yash.connectSpotify(); UI.results.spotify = { ok: r.ok, msg: r.ok ? '● Connected' : '● ' + r.error }; const s = await window.yash.getState(); if (s.ok) D = s.data; render(); pollSpotify(); },
  disconnect: async (w) => { await window.yash.disconnect(w); UI.results[w] = null; const s = await window.yash.getState(); if (s.ok) D = s.data; toast('Disconnected'); render(); },
  makeBriefing: async () => { toast('Asking Claude for today’s briefing…'); UI.orb = 'processing'; renderOverlay(); const r = await window.yash.makeBriefing(); UI.orb = 'idle'; if (r.ok) { D.cache.briefing = r.data; UI.msgs.push({ who: 'bot', text: `Today's briefing\n\n${r.data.text}` }); const s = await window.yash.getState(); if (s.ok) D = s.data; toast('Briefing ready'); } else toast(r.error); render(); renderOverlay(); },
  saveManual: async () => {
    const rows = [...document.querySelectorAll('[data-man]')];
    const manual = (D.local.manual || []).map((a) => { const row = rows.find((r) => r.dataset.man === a.id); if (!row) return a; const g = (f) => row.querySelector(`[data-mf="${f}"]`); return { ...a, name: g('name').value, type: g('type').value, logo: g('logo').value.trim(), bal: Number(g('bal').value) || 0, notional: g('notional') ? Number(g('notional').value) || 0 : a.notional, rate: g('rate') ? Number(g('rate').value) || 0 : a.rate, updated: Math.abs((Number(g('bal').value) || 0) - (Number(a.bal) || 0)) > 0.004 || !a.updated ? Date.now() : a.updated }; });
    await saveLocal({ manual }); toast('Balances saved'); render();
  },
  addManual: async () => { const cat = $('#newCat').value; const manual = [...(D.local.manual || []), { id: uid(), name: 'New account', type: cat, cat, bal: 0, logo: '' }]; await saveLocal({ manual }); render(); },
  delManual: async (id) => { await saveLocal({ manual: (D.local.manual || []).filter((a) => a.id !== id) }); render(); },
  saveAllow: async () => { const allowances = {}; document.querySelectorAll('[data-al]').forEach((i) => { allowances[i.dataset.al] = Number(i.value) || 0; }); await saveLocal({ allowances }); toast('Contributions saved'); render(); },
  openData: () => window.yash.openDataFolder(),
  makeBankKey: async () => {
    if (D.secrets.ebKey && !confirm('Create a new key? Your current Enable Banking application will stop working until you upload the new certificate to it.')) return;
    const r = await window.yash.bankMakeKey();
    if (!r.ok) { toast(r.error); return; }
    UI.certFile = r.data; D.secrets.ebKey = true; toast('Key created · certificate saved to Downloads'); render();
  },
  copyText: async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch (e) { toast('Copy failed — select it and press Ctrl+C'); } },
  goConn: (id) => { UI.view = 'settings'; UI.stab = 'connections'; render(); setTimeout(() => { const el = document.querySelector(`[data-conn="${id}"]`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); } }, 60); },
  openUpdate: () => openUpdate(),
  closeUpdate: () => closeUpdate(),
  saveUpdate: () => saveUpdate(),
  loadBanks: async () => { toast('Loading UK banks…'); const r = await window.yash.bankList(); if (!r.ok) { toast(r.error); return; } UI.banks = r.data; render(); },
  connectBank: async () => {
    const pick = $('#bankPick'); const name = pick && pick.value;
    if (!name) { if (!UI.banks) await ACT.loadBanks(); else toast('Choose your bank first'); return; }
    UI.results.enablebanking = { ok: true, msg: `Opening ${name}… sign in in the new window` }; render();
    const r = await window.yash.bankConnect(name);
    UI.results.enablebanking = { ok: r.ok, msg: '● ' + (r.ok ? r.data : r.error) };
    const st = await window.yash.getState(); if (st.ok) D = st.data; render();
  },
  removeBank: async (name) => { await window.yash.bankRemove(name); const st = await window.yash.getState(); if (st.ok) D = st.data; toast(name + ' removed'); render(); },
  connectBroker: async () => { const r = await window.yash.brokerConnect(); UI.results.snaptrade = { ok: r.ok, msg: '● ' + (r.ok ? r.data : r.error) }; render(); },
  checkUpdates: async () => { const r = await window.yash.checkUpdates(); if (!r.ok) toast(r.error); else { D.update = r.data; toast(r.data.state === 'current' ? "You're on the latest version" : 'Checking…'); } render(); },
  installUpdate: async () => { const r = await window.yash.installUpdate(); if (!r.ok) toast(r.error); },
  openReleases: () => window.yash.openExternal('https://github.com/y4sh-b/yash-hq/releases'),
  addT212: async () => { const list = [...(D.settings.t212Accounts || [])]; const n = list.filter((a) => /^inv/.test(a.id)).length + 1; list.push({ id: 'inv' + uid().slice(0, 5), label: 'Invest account ' + n }); D.settings.t212Accounts = list; await window.yash.setSettings({ t212Accounts: list }); render(); },
  removeT212: async (id) => {
    if (D.secrets['t212Key:' + id]) await window.yash.disconnect('t212:' + id);
    const list = (D.settings.t212Accounts || []).filter((a) => a.id !== id); D.settings.t212Accounts = list; await window.yash.setSettings({ t212Accounts: list });
    const st = await window.yash.getState(); if (st.ok) D = st.data; render();
  },
  saveT212: async (id, el) => {
    const box = el.closest('[data-t212]');
    const label = box.querySelector('[data-t212label]').value.trim() || 'Trading 212';
    const list = (D.settings.t212Accounts || []).map((a) => a.id === id ? { ...a, label } : a); D.settings.t212Accounts = list; await window.yash.setSettings({ t212Accounts: list });
    for (const i of box.querySelectorAll('[data-secret]')) if (i.value.trim()) { const r = await window.yash.setSecret(i.dataset.secret, i.value.trim()); if (!r.ok) { toast(r.error); return; } D.secrets[i.dataset.secret] = true; i.value = ''; }
    if (!D.secrets['t212Key:' + id] || !D.secrets['t212Secret:' + id]) { UI.results['t212:' + id] = { ok: false, msg: '● Add both the API key and the API secret' }; render(); return; }
    UI.results['t212:' + id] = { ok: true, msg: 'Testing…' }; render();
    const r = await window.yash.test('t212:' + id);
    UI.results['t212:' + id] = { ok: r.ok, msg: '● ' + (r.ok ? r.data : r.error) }; render();
    if (r.ok) setTimeout(() => window.yash.syncNow().then((x) => { if (x.ok) { D = x.data; render(); } }), 5500);
  }
};

// ---------------------------------------------------------------- events
document.addEventListener('click', (e) => {
  const ext = e.target.closest('a[data-ext]');
  if (ext) { e.preventDefault(); window.yash.openExternal(ext.getAttribute('href')); return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (fn) fn(el.dataset.arg, el, e);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'hsortSel') { const k = e.target.value; const hsort = { k, dir: k === 'name' ? 1 : -1 }; saveLocal({ prefs: { ...(D.local.prefs || {}), hsort } }); e.target.blur(); render(); return; }
  const k = e.target.dataset && e.target.dataset.themekey;
  if (!k) return;
  const themeOverrides = { ...(D.local.themeOverrides || {}), [k]: e.target.value };
  saveLocal({ themeOverrides }); e.target.blur(); render();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'hq') {
    UI.hq = e.target.value;
    const box = $('#htable'); if (!box) return;
    const all = D.cache.positions || []; const inv = accounts().filter(isInv);
    const sel = UI.hacct && inv.some((a) => a.id === UI.hacct) ? UI.hacct : 'all';
    box.innerHTML = holdingsTable(sel === 'all' ? all : all.filter((p) => p.acct === sel), sel === 'all' && inv.length > 1);
    return;
  }
  if (e.target.id === 'palq') { UI.q = e.target.value; UI.sel = 0; $('#pallist').innerHTML = palList(); }
  if (e.target.id === 'journal') { clearTimeout(UI.jt); const v = e.target.value; UI.jt = setTimeout(() => { const journal = { ...(D.local.journal || {}), [dayKey()]: v }; saveLocal({ journal }); }, 500); }
});
function flushPending() {
  if (!UI.pending || mouseDown) return;
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
  render(true);
}
document.addEventListener('mousedown', () => { mouseDown = true; }, true);
document.addEventListener('mouseup', () => { mouseDown = false; setTimeout(flushPending, 0); }, true);
document.addEventListener('focusout', () => { setTimeout(flushPending, 0); });
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); UI.pal ? closePal() : openPal(); return; }
  const typing = /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-4]$/.test(e.key) && !UI.pal && !UI.ai) { ACT.go(SECTIONS[Number(e.key) - 1][0]); return; }
  if (!typing && e.key === '/' && !UI.pal) { e.preventDefault(); openPal(); return; }
  if (!typing && (e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !UI.pal) { setLook({ privacy: !look().privacy }); toast(look().privacy ? 'Amounts hidden · press H to show' : 'Amounts shown'); return; }
  if (e.key === 'Escape' && UI.upd) { closeUpdate(); return; }
  if (e.key === 'Enter' && UI.upd && e.target && e.target.closest && e.target.closest('#updform')) { saveUpdate(); return; }
  if (e.key === 'Escape') { if (UI.pal) closePal(); else if (UI.acct) { UI.acct = null; render(); } else if (UI.ai) { UI.ai = false; renderOverlay(); } return; }
  if (e.target.id === 'palq') {
    const f = filtered();
    if (e.key === 'ArrowDown') { e.preventDefault(); UI.sel = Math.min(f.length - 1, UI.sel + 1); $('#pallist').innerHTML = palList(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); UI.sel = Math.max(0, UI.sel - 1); $('#pallist').innerHTML = palList(); }
    if (e.key === 'Enter') { e.preventDefault(); if (f[UI.sel]) f[UI.sel][2](); else { const q = UI.q; closePal(); openAI(); askAI(q); } }
  }
  if (e.target.id === 'aiq' && e.key === 'Enter') { askAI(e.target.value); e.target.value = ''; }
  if (e.key === 'Enter' && e.target.id === 'newTheme' && e.target.value.trim()) {
    const name = e.target.value.trim().slice(0, 30);
    if (!themeList().includes(name)) saveLocal({ customThemes: [...(D.local.customThemes || []), name] });
    e.target.value = ''; e.target.blur(); toast(`Theme "${name}" added — pick it for any holding below`); render(); return;
  }
  if (e.key === 'Enter' && (e.target.id === 'quickTask' || e.target.id === 'areaTask') && e.target.value.trim()) {
    const t = { id: uid(), t: e.target.value.trim(), done: false, key: e.target.id === 'quickTask', area: e.target.dataset.area || null };
    saveLocal({ tasks: [...(D.local.tasks || []), t] }); e.target.value = ''; e.target.blur(); render();
  }
});
document.addEventListener('mousemove', (e) => {
  const c = e.target.closest && e.target.closest('[data-hover]');
  document.querySelectorAll('.chart .hov').forEach((h) => { if (!c || !c.contains(h)) h.innerHTML = ''; });
  if (!c || !UI.chartData) return;
  const { h, mn, mx } = UI.chartData; const r = c.getBoundingClientRect();
  const i = Math.max(0, Math.min(h.length - 1, Math.round((e.clientX - r.left) / r.width * (h.length - 1))));
  const x = (i / (h.length - 1)) * 100; const y = ((300 - 16 - (h[i].v - mn) / ((mx - mn) || 1) * 268) / 300) * 100;
  c.querySelector('.hov').innerHTML = `<div style="position:absolute;top:0;bottom:0;left:${x}%;width:1px;background:rgba(242,245,249,.18);pointer-events:none"></div><div style="position:absolute;top:${y}%;left:${x}%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#F2F5F9;box-shadow:0 0 0 5px rgba(128,228,255,.18);pointer-events:none"></div><div class="tip" style="left:${x}%;transform:${x > 70 ? 'translateX(calc(-100% - 14px))' : 'translateX(14px)'}"><div class="muted" style="font-size:11px">${new Date(h[i].d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div><div class="mono" style="font-size:16px">${gbp(h[i].v)}</div></div>`;
});

function focusTick() {
  const rem = focusRemaining();
  const el = $('#focusTime'); if (el) el.textContent = mmss(rem);
  const arc = $('#focusRing .ringarc'); if (arc) { const c = Number(arc.getAttribute('stroke-dasharray')); arc.setAttribute('stroke-dashoffset', (c * (1 - rem / (FOCUS_MIN * 60))).toFixed(1)); }
  if (rem <= 0) {
    clearInterval(UI.focusT); UI.focusEnd = null; UI.focusLeft = null;
    const focusLog = { ...(D.local.focusLog || {}) }; focusLog[dayKey()] = (focusLog[dayKey()] || 0) + 1; saveLocal({ focusLog });
    toast('Focus session complete — take a 5-minute break');
    try { new Notification('Focus session complete', { body: 'Nice work. Take a 5-minute break.' }); } catch (e) { /* notifications off */ }
    render();
  }
}

function afterRender() {
  // count-up for the hero figure, once per app start
  const el = $('[data-count]');
  if (UI.view === 'home') wireGrid();
  applyLook();
  if (el && !UI.counted && !D.settings.reducedMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    UI.counted = true; const target = Number(el.dataset.count); const t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / 1200); const v = target * (1 - Math.pow(1 - p, 3)); const n = $('[data-count]'); if (n) n.textContent = gbp(v); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}

// ---------------------------------------------------------------- boot
(async function boot() {
  const r = await window.yash.getState();
  if (!r.ok) { $('#app').innerHTML = `<div style="padding:40px">Couldn't start: ${esc(r.error)}</div>`; return; }
  D = r.data;
  render();
  window.yash.onUpdate((s) => { const keepToast = s.toast; delete s.toast; D = s; if (keepToast) toast(keepToast); render(true); if (UI.ai && !$('#overlay').contains(document.activeElement)) renderOverlay(); });
  setInterval(() => { const c = $('#clock'); if (c) c.textContent = `${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${hm(Date.now())}`; const ck = $('#clocks'); if (ck) ck.innerHTML = clocksHtml(); }, 15000);
  pollSpotify(); setInterval(pollSpotify, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { pollSpotify(); render(true); } });
})();
