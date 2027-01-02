/* global PJ */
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
  if (live.some((a) => a.csv === m.id)) return true;   // filled from its CSV export
  const n = String(m.name || '').toLowerCase().split(/\s+/)[0];
  if (!n || m.id === 't212cfd' || /sipp|pension/i.test(m.type || '')) return false;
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
const isInv = (a) => !!(a && (a.t212 || a.snap || a.csv));
const acctShort = (a) => a.t212 ? a.type : `${a.name} · ${a.type}`;
function totals() {
  const everything = accounts();
  const acc = everything.filter((a) => !a.excludeNW), family = everything.filter((a) => a.excludeNW);   // e.g. Mum's SIPP: shown, never counted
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
  return { nw, assets, liab, byCat, acc, family };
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
const SECTIONS = [['home', 'Command Centre'], ['recap', 'Recap'], ['money', 'Net Worth'], ['aum', 'AUM'], ['biz', 'Businesses'], ['dharma', 'Dharma'], ['settings', 'Settings']];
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
    <div class="tbr"><div class="clocks" id="clocks">${clocksHtml()}</div>${look().privacy ? `<button class="privpill" data-act="look" data-arg="privacy:" title="Amounts are blurred (privacy mode). Click or press H to show them">Amounts hidden · Show</button>` : ''}${u.state === 'ready' ? `<button class="updpill" data-act="installUpdate">Update ${esc(u.version)} · Restart</button>` : ''}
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
  if (UI.view === 'aum') return aumView();
  if (UI.view === 'recap') return recapView();
  if (UI.view === 'biz') return bizView();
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
  return panel('Top news', news.slice(0, 8).map((n) => `<a class="nrow" href="${esc(n.link)}" data-ext="1"><span class="mono smuted nt nb">${n.at ? hm(n.at) : ''}</span><span class="nsrc">${esc(String(n.source).split(/\s+/)[0])}</span><span class="ntt">${esc(n.title)}${mine(n) ? ' <b class="mine">HOLDING</b>' : ''}</span></a>`).join('') || '<div class="empty" style="padding:14px">Headlines arrive on the next sync.</div>', `<button class="tpr linkbtn" data-act="mtab" data-arg="markets">More →</button>`);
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
  const list = (D.cache.recent || []).slice(0, 8);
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
  { id: 'NYSE', name: 'New York', city: 'New York', tz: 'America/New_York', open: 570, close: 960, pre: 240, post: 1200, hol: 'US', idx: '^GSPC', short: 'S&P', more: [['^DJI', 'Dow'], ['^IXIC', 'Nasdaq']] },
  { id: 'XETRA', name: 'Frankfurt', city: 'Frankfurt', tz: 'Europe/Berlin', open: 540, close: 1050, idx: '^GDAXI', short: 'DAX' },
  { id: 'EPA', name: 'Paris', city: 'Paris', tz: 'Europe/Paris', open: 540, close: 1050, idx: '^FCHI', short: 'CAC' },
  { id: 'NSE', name: 'Mumbai', city: 'Mumbai', tz: 'Asia/Kolkata', open: 555, close: 930, idx: '^NSEI', short: 'Nifty', more: [['^BSESN', 'Sensex']] },
  { id: 'TSE', name: 'Tokyo', city: 'Tokyo', tz: 'Asia/Tokyo', open: 540, close: 930, idx: '^N225', short: 'Nikkei' },
  { id: 'HKEX', name: 'Hong Kong', city: 'Hong Kong', tz: 'Asia/Hong_Kong', open: 570, close: 960, idx: '^HSI', short: 'HSI' },
  { id: 'SSE', name: 'Shanghai', city: 'Shanghai', tz: 'Asia/Shanghai', open: 570, close: 900, idx: '000001.SS', short: 'SSE' },
  { id: 'ASX', name: 'Sydney', city: 'Sydney', tz: 'Australia/Sydney', open: 600, close: 960, idx: '^AXJO', short: 'ASX' },
  { id: 'TSX', name: 'Toronto', city: 'Toronto', tz: 'America/Toronto', open: 570, close: 960, idx: '^GSPTSE', short: 'TSX' },
  { id: 'B3', name: 'São Paulo', city: 'São Paulo', tz: 'America/Sao_Paulo', open: 600, close: 1020, idx: '^BVSP', short: 'Bovespa' },
  { id: 'SIX', name: 'Zurich', city: 'Zurich', tz: 'Europe/Zurich', open: 540, close: 1050, idx: '^SSMI', short: 'SMI' },
  { id: 'BME', name: 'Madrid', city: 'Madrid', tz: 'Europe/Madrid', open: 540, close: 1050, idx: '^IBEX', short: 'IBEX' },
  { id: 'AEX', name: 'Amsterdam', city: 'Amsterdam', tz: 'Europe/Amsterdam', open: 540, close: 1050, idx: '^AEX', short: 'AEX', noLabel: true },
  { id: 'KRX', name: 'Seoul', city: 'Seoul', tz: 'Asia/Seoul', open: 540, close: 930, idx: '^KS11', short: 'KOSPI' }
];
const exch = (id) => EXCH.find((m) => m.id === id);
// Did this quote trade today in its exchange's own calendar?
const tradedToday = (q, tz) => !!(q && q.marketTime && zoned(tz, q.marketTime).key === zoned(tz).key);
function clocksHtml() {
  return [['LDN', 'LSE'], ['NYC', 'NYSE'], ['MUM', 'NSE']].map(([l, id]) => { const m = exch(id); const s = session(m); return `<span class="clk ${s.state}" title="${esc(m.name)} · ${esc(s.label)}${s.sub ? ' · ' + esc(s.sub) : ''}"><i></i><b>${l}</b><span class="mono nb">${s.local}</span></span>`; }).join('');
}

// Panels: a function code (terminal style) and a title.
const CODES = { 'Recent trades': 'TRD', 'Top news': 'NEWS', Goals: 'GOAL', Today: 'CAL', Priorities: 'TASK', 'Habits & focus': 'FOCUS', 'Now playing': 'MUSIC' };
const panel = (title, body, right = '', cls = '', code = '') => `<section class="tp ${cls}"><header><span class="tph">${code || CODES[title] ? `<b class="fn">${code || CODES[title]}</b>` : ''}<span class="tpt">${title}</span></span>${right}</header><div class="tpb">${body}</div></section>`;

// ---------- KPI band ----------
function bizTile(tile) {
  const list = typeof BZ === 'function' ? BZ() : [];
  if (!list.length) return tile('Businesses', '—', 'Add your first shop', '', 'data-act="go" data-arg="biz"');
  const st = list.map((b) => bizStats(b)); const m = st.reduce((t, x) => t + x.cur.rev, 0), o = st.reduce((t, x) => t + x.cur.orders, 0);
  return tile('Businesses · this month', gbp(m), `${o} order${o === 1 ? '' : 's'} · ${list.length} business${list.length === 1 ? '' : 'es'}`, '', 'data-act="go" data-arg="biz"');
}
function heroHtml() {
  const t = totals(); const perf = D.cache.perf || {}; const g = (perf.groups || {}).all || {}; const sp = perf.spx || {};
  const inv = totals().acc.filter(isInv); const invVal = inv.reduce((s, a) => s + Number(a.bal || 0), 0);
  const m1 = changeOver(D.local.history || [], 30);
  const d1 = g.d1, ytd = g.ytd, all = g.all;
  const anyOpen = ['LSE', 'NYSE', 'XETRA', 'NSE'].some((id) => session(exch(id)).state === 'open');
  const C = perf.contrib || {}; let cryptoDay = 0;
  for (const c of Object.values(C)) { const p = (D.cache.positions || []).find((x) => x.acct === c.acct && x.ticker === c.ticker); if (p && (p.kind === 'crypto' || themeOf(p) === 'Crypto') && c.per && c.per.d1) cryptoDay += c.per.d1.abs; }
  const tile = (lbl, big, sub, cls = '', act = '') => `<div class="kpi ${act ? 'click' : ''}" ${act}><span class="kl">${lbl}</span><span class="kv mono ${cls}">${big}</span><span class="ks">${sub}</span></div>`;
  const ins = insight();
  const M = aumModel(); const fam = Object.entries(M.byOwner).filter(([k]) => k !== 'You');
  return `<section class="hero h7">
    ${tile('Net worth', gbp(t.nw), m1 ? `<span class="${chgCls(m1.abs)}">${sgn(m1.abs)} (${pct(m1.pct)})</span> this month` : `${gbp(t.assets)} assets · ${gbp(t.liab)} owed`, '', 'data-act="go" data-arg="money"')}
    ${tile('AUM', gbp(M.total), `You ${gbp(M.byOwner.You || 0)}${fam.map(([k, v]) => ` · ${esc(k)} ${gbp(v)}`).join('')}`, '', 'data-act="go" data-arg="aum" title="Assets under management: every investment, pension and crypto account you look after, including Mum\'s SIPP. Click for the breakdown."')}
    ${tile('Cash', gbp(t.byCat.Cash || 0), `${t.acc.filter((a) => a.cat === 'Cash' && Number(a.bal) > 0).length} accounts · banks, savings, cash ISA`, '', 'data-act="mtab" data-arg="accounts"')}
    ${tile('Today · investments', d1 ? sgn(d1.abs) : '—', d1 ? `<span class="${chgCls(d1.abs)}">${pctOr(d1.pct)}</span> · S&amp;P ${pctOr(sp.d1)}${anyOpen ? '' : ' · markets closed'}` : 'Waiting for prices', d1 ? chgCls(d1.abs) : '', 'data-act="scrollTo" data-arg="contrib"')}
    ${tile('Invested', gbp(invVal), all && all.abs != null ? `<span class="${chgCls(all.abs)}">${sgn(all.abs)}</span> all time${all.pct != null ? ` (${pct(all.pct)})` : ''}` : `${inv.length} accounts`, '', 'data-act="mtab" data-arg="investments"')}
    ${tile('Year to date', ytd && ytd.pct != null ? pct(ytd.pct) : '—', ytd ? `<span class="${chgCls(ytd.abs)}">${sgn(ytd.abs)}</span> · S&amp;P ${pctOr(sp.ytd)}` : '', ytd ? chgCls(ytd.pct) : '', 'data-act="mtab" data-arg="compare"')}
    ${bizTile(tile)}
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
  ['Europe', [['^FTSE', 'FTSE 100', 'LSE'], ['^FTMC', 'FTSE 250', 'LSE'], ['^STOXX50E', 'Euro Stoxx 50', 'XETRA'], ['^GDAXI', 'DAX', 'XETRA'], ['^FCHI', 'CAC 40', 'EPA'], ['^AEX', 'AEX', 'AEX'], ['^IBEX', 'IBEX 35', 'BME'], ['^SSMI', 'SMI', 'SIX']]],
  ['Asia-Pacific', [['^NSEI', 'Nifty 50', 'NSE'], ['^BSESN', 'Sensex', 'NSE'], ['^N225', 'Nikkei 225', 'TSE'], ['^HSI', 'Hang Seng', 'HKEX'], ['000001.SS', 'Shanghai', 'SSE'], ['^KS11', 'KOSPI', 'KRX'], ['^AXJO', 'ASX 200', 'ASX']]]];
// VIX: the market's expected volatility for the next 30 days, read as a fear gauge.
function vixLevel(v) { return v == null ? ['', ''] : v < 15 ? ['Calm', 'pos'] : v < 20 ? ['Normal', 'muted'] : v < 30 ? ['Nervous', 'amber'] : ['Stressed', 'neg']; }
function vixRow() {
  const q = (D.cache.quotes || {})['^VIX']; if (!q || !q.price) return '';
  const [lvl, cls] = vixLevel(q.price); const pts = q.prev ? q.price - q.prev : null;
  return `<tr class="vixrow click" data-act="pickSym" data-arg="^VIX" title="VIX: the volatility the options market expects for the S&P 500 over the next 30 days. Under 15 calm, 15–20 normal, 20–30 nervous, above 30 stressed. It usually rises when shares fall."><td><span class="row g8"><b>VIX</b><span class="vixlvl ${cls}">${lvl}</span></span></td><td class="mono r" style="font-size:15px">${q.price.toFixed(2)}</td><td class="mono r ${chgCls(-(q.changePct || 0))}" title="${pts != null ? (pts >= 0 ? '+' : '−') + Math.abs(pts).toFixed(2) + ' points' : ''}">${pct(q.changePct || 0)}</td></tr>`;
}
function weiHtml() {
  const Q = D.cache.quotes || {};
  const rows = WEI.map(([grp, list]) => `<tr class="grp"><td colspan="3">${grp}</td></tr>` + list.map(([s, n, ex]) => { const q = Q[s]; const st = session(exch(ex)).state; return `<tr class="click" data-act="pickSym" data-arg="${esc(s)}"><td><span class="row g8"><i class="sdot ${st}" title="${st === 'open' ? 'Open now' : st === 'pre' ? 'Pre-market' : 'Closed'}"></i>${n}</span></td><td class="mono r">${q ? fmtPrice(q.price) : '—'}</td><td class="mono r ${chgCls(q && q.changePct)}">${q ? pct(q.changePct) : ''}</td></tr>`; }).join('')).join('');
  const at = Object.values(Q).reduce((m, q) => Math.max(m, q.at || 0), 0);
  return panel('World indices', `<table class="tt"><colgroup><col style="width:52%"><col><col style="width:22%"></colgroup><tbody>${vixRow()}${rows}</tbody></table>`, `<span class="tpr">${at ? ago(at) : 'Loading…'}</span>`, '', 'WEI');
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
const IDX_BY_COUNTRY = { 'United Kingdom': '^FTSE', 'United States of America': '^GSPC', Germany: '^GDAXI', France: '^FCHI', Netherlands: '^AEX', Spain: '^IBEX', Switzerland: '^SSMI', 'South Korea': '^KS11', Italy: '^STOXX50E', Belgium: '^STOXX50E', Austria: '^STOXX50E', Finland: '^STOXX50E', Portugal: '^STOXX50E', Ireland: '^STOXX50E', India: '^NSEI', Japan: '^N225', China: '000001.SS', Australia: '^AXJO', Canada: '^GSPTSE', Brazil: '^BVSP' };
const LBL = { London: [-9, -7, 'end'], Paris: [-9, 14, 'end'], Frankfurt: [9, -8, 'start'], 'New York': [9, 12, 'start'], Toronto: [-9, -6, 'end'], Mumbai: [-9, 10, 'end'], Zurich: [9, 11, 'start'], Madrid: [-9, 12, 'end'], Seoul: [-9, -9, 'end'], Shanghai: [-9, -6, 'end'], 'Hong Kong': [9, 14, 'start'], Tokyo: [9, 2, 'start'], Sydney: [9, 4, 'start'], 'São Paulo': [9, 4, 'start'] };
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
  const marks = mode === 'markets' ? EXCH.map((m) => { const pt = W.pts[m.city]; if (!pt) return ''; const s = session(m); const q = Q[m.idx]; const [dx, dy, an] = LBL[m.city] || [9, 4, 'start']; return `<g class="mk ${s.state}" transform="translate(${pt[0]} ${pt[1]})"><title>${esc(m.name)} · ${esc(s.label)}${s.sub ? ' · ' + esc(s.sub) : ''}${[[m.idx, m.short], ...(m.more || [])].map(([sym, l]) => Q[sym] ? `\n${l} ${pct(Q[sym].changePct)}` : '').join('')}</title>${s.state === 'open' ? '<circle class="pulse" r="4"/>' : ''}<circle class="dot" r="3.4"/>${m.noLabel ? '' : `<text x="${dx}" y="${dy}" text-anchor="${an}"><tspan class="mkn">${esc(m.short)} </tspan><tspan class="${chgCls(q && q.changePct)}">${q ? pct(q.changePct) : ''}</tspan>${(m.more || []).map(([sym, l]) => { const q2 = Q[sym]; return `<tspan x="${dx}" dy="11" class="mkn">${esc(l)} </tspan><tspan class="${chgCls(q2 && q2.changePct)}">${q2 ? pct(q2.changePct) : ''}</tspan>`; }).join('')}</text>`}</g>`; }).join('') : '';
  return panel('World', `<div class="mapwrap"><svg viewBox="0 40 1000 430" class="wmap" role="img" aria-label="${mode === 'markets' ? 'World markets today' : 'Where your investments are'}">${paths}${marks}</svg></div>${legend}`, seg, '', 'WMAP');
}

// ---------- Performance ----------
function perfHtml() {
  const perf = D.cache.perf; const inv = totals().acc.filter(isInv);
  if (!inv.length) return panel('Performance', `<div class="empty" style="padding:14px">Connect a broker to see real gains here. <button class="linkbtn" data-act="settingsTab" data-arg="connections">Connect →</button></div>`, '', '', 'PORT');
  const g = perf && perf.groups ? perf.groups.all : null;
  const rows = GKEYS.map(([k, l]) => { const c = g && g[k]; const sp = perf && perf.spx ? perf.spx[k] : null; const d0 = c && c.pct != null && sp != null ? c.pct - sp : null; return `<tr><td>${l}</td><td class="mono r ${c ? chgCls(c.abs) : ''}">${c ? sgn(c.abs) : '—'}</td><td class="mono r ${c ? chgCls(c.pct) : ''}">${c ? pctOr(c.pct) : '—'}</td><td class="mono r smuted">${pctOr(sp)}</td><td class="mono r ${chgCls(d0)}">${d0 == null ? '—' : (d0 >= 0 ? '+' : '−') + Math.abs(d0).toFixed(1)}</td></tr>`; }).join('');
  return panel('Performance vs S&amp;P 500', `<table class="tt"><thead><tr><th>Period</th><th class="r">Gain</th><th class="r">Return</th><th class="r">S&amp;P</th><th class="r">vs</th></tr></thead><tbody>${rows}</tbody></table>${perf && perf.historyReady === false ? '<div class="smuted" style="padding:8px 12px">Downloading trade history… figures firm up shortly.</div>' : ''}`, `<button class="tpr linkbtn" data-act="mtab" data-arg="compare">Compare →</button>`, '', 'PORT');
}

// ---------- Today's P/L by holding (explains the headline number) ----------
function contribHtml() {
  const C = (D.cache.perf || {}).contrib || {}; const pos = D.cache.positions || [];
  const byKey = new Map();
  for (const c of Object.values(C)) {
    const p = pos.find((x) => x.acct === c.acct && x.ticker === c.ticker) || { name: c.name, ticker: c.ticker, ysym: c.ysym, isin: c.isin, value: c.value };
    if (isCryptoPos(p) || !c.per || !c.per.d1) continue;   // crypto has its own panel
    const k = holdKey(p); const x = byKey.get(k) || { p, name: c.name, items: [], n: 0 };
    x.items.push({ per: { d1: c.per.d1 }, value: c.value || p.value || 0 }); x.n++; byKey.set(k, x);
  }
  const list = [...byKey.values()].map((x) => ({ ...x, value: x.items.reduce((s, i) => s + i.value, 0), d: combinePer(x.items).d1 })).filter((x) => x.d && Math.abs(x.d.abs) >= 0.005);
  const total = list.reduce((s, x) => s + x.d.abs, 0);
  if (!list.length) return panel('Your positions today', `<div class="empty" style="padding:14px">No moves yet today — the markets you hold haven't traded since yesterday's close.</div>`, '', '', 'PNL');
  const ups = list.filter((x) => x.d.abs > 0).sort((a, b) => b.d.abs - a.d.abs).slice(0, 4);
  const downs = list.filter((x) => x.d.abs < 0).sort((a, b) => a.d.abs - b.d.abs).slice(0, 4);
  const row = (x) => `<tr class="click" data-act="mtab" data-arg="investments"><td><span class="row g8">${holdingLogo(x.p, 20)}<span class="t">${esc(x.name)}</span>${x.n > 1 ? `<span class="smuted" title="Held in ${x.n} accounts, added together">×${x.n}</span>` : ''}</span></td><td class="mono r smuted">${gbp(x.value)}</td><td class="mono r ${chgCls(x.d.abs)}">${sgn(x.d.abs)}</td><td class="mono r ${chgCls(x.d.pct)}">${pctOr(x.d.pct)}</td></tr>`;
  return panel('Your positions today', `<table class="tt"><colgroup><col style="width:46%"><col><col><col></colgroup><tbody>${ups.length ? `<tr class="grp"><td colspan="4">Helping</td></tr>${ups.map(row).join('')}` : ''}${downs.length ? `<tr class="grp"><td colspan="4">Hurting</td></tr>${downs.map(row).join('')}` : ''}</tbody></table><div class="smuted" style="padding:8px 12px">Biggest moves since each market's last close. Same holding in several accounts is added up (×2); crypto is in its own panel.</div>`, `<span class="tpr mono ${chgCls(total)}">${sgn(total)}</span>`, '', 'PNL');
}

// ---------- Crypto ----------
const COINS = [['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ether'], ['SOL-USD', 'Solana'], ['XRP-USD', 'XRP']];
function cryptoHtml() {
  const hp = (D.cache.perf || {}).holdings || {};
  const mine = mergeHoldings((D.cache.positions || []).filter(isCryptoPos));
  const Q = D.cache.quotes || {};
  const rows = mine.map((p) => { const per = p.parts ? combinePer(p.parts.map((q) => ({ per: hp[q.acct + '|' + q.ticker], value: q.value }))) : hp[p.acct + '|' + p.ticker] || {}; return { p, d: (per || {}).d1, accts: p.parts ? p.parts.map((q) => q.broker || String(q.acctLabel || '').split(' · ')[0]).filter(Boolean) : [p.broker || String(p.acctLabel || '').split(' · ')[0]] }; }).sort((a, b) => b.p.value - a.p.value);
  const total = rows.reduce((s, x) => s + x.p.value, 0), day = rows.reduce((s, x) => s + (x.d ? x.d.abs : 0), 0), cost = rows.reduce((s, x) => s + (x.p.cost || 0), 0);
  const mineRows = rows.length ? rows.map((x) => `<tr class="click" data-act="mtab" data-arg="investments"><td><span class="row g8">${holdingLogo(x.p, 20)}<span class="col" style="min-width:0"><span class="t">${esc(x.p.name)}</span><span class="smuted" style="font-size:11px">${x.p.qty.toLocaleString('en-GB', { maximumFractionDigits: 6 })} · ${esc(Array.from(new Set(x.accts)).join(' + '))}</span></span></span></td><td class="mono r">${gbp(x.p.value)}</td><td class="mono r ${chgCls(x.d && x.d.pct)}">${x.d ? pctOr(x.d.pct) : '—'}</td></tr>`).join('') : '<tr><td colspan="3" class="smuted">No crypto in your connected accounts.</td></tr>';
  const CM = D.cache.cryptoMkt || {}; const usdGbp = (Q['GBPUSD=X'] || {}).price;
  const big = (v) => (v == null ? '—' : v >= 1e12 ? '$' + (v / 1e12).toFixed(2) + 'tn' : v >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'bn' : v >= 1e6 ? '$' + (v / 1e6).toFixed(0) + 'm' : '$' + Math.round(v));
  const pc = (v) => `<td class="mono r ${chgCls(v)}">${v != null && isFinite(v) ? pct(v) : '—'}</td>`;
  const coins = (CM.coins || []).length ? CM.coins.slice().sort((a, b) => (a.rank || 99) - (b.rank || 99)) : COINS.map(([sym, n]) => { const q = Q[sym]; return q ? { symbol: sym.replace('-USD', ''), name: n, price: q.price, d1: q.changePct } : null; }).filter(Boolean);
  const market = coins.map((c) => `<tr class="click" data-act="pickSym" data-arg="${esc(c.symbol)}-USD"><td><div class="col" style="min-width:0"><span><b>${esc(c.symbol)}</b> <span class="smuted">${esc(c.name)}</span></span><span class="smuted" style="font-size:10.5px">${c.mcap ? `cap ${big(c.mcap)} · vol ${big(c.vol24)}` : ''}${c.athPct != null ? ` · ${c.athPct > -1 ? 'at record' : 'ATH −' + Math.abs(c.athPct).toFixed(0) + '%'}` : ''}</span></div></td>
    <td class="mono r">$${fmtPrice(c.price)}${usdGbp ? `<br><small class="smuted">£${fmtPrice(c.price / usdGbp)}</small>` : ''}</td>${pc(c.d1)}${pc(c.w1)}${pc(c.m1)}</tr>`).join('');
  const G = CM.global || {}, F = CM.fng || null;
  const fcls = (v) => (v >= 75 ? 'neg' : v >= 55 ? 'pos' : v <= 25 ? 'neg' : v <= 45 ? 'warn' : '');
  const strip = (G.mcap || F) ? `<div class="cstrip">${G.mcap ? `<div class="col"><span class="lbl">Crypto market</span><b class="mono">${big(G.mcap)}</b><small class="mono ${chgCls(G.mcapChange24)}">${pct(G.mcapChange24)} 24h</small></div>` : ''}${G.btcDom ? `<div class="col"><span class="lbl">Bitcoin share</span><b class="mono">${G.btcDom.toFixed(1)}%</b><small class="smuted">of all crypto</small></div>` : ''}${F ? `<div class="col" title="0 = extreme fear, 100 = extreme greed. Extremes have often come near turning points."><span class="lbl">Fear &amp; greed</span><b class="mono ${fcls(F.now.value)}">${F.now.value} · ${esc(F.now.label)}</b><small class="smuted">a week ago ${F.weekAgo ? F.weekAgo.value : '—'}</small></div>` : ''}</div>` : '';
  return panel('Crypto', `<div class="row between" style="padding:10px 12px 4px"><span class="col"><span class="mono" style="font-size:22px">${gbp(total)}</span><span class="smuted">${cost ? `${sgn(total - cost)} on cost · ` : ''}<span class="${chgCls(day)}">${sgn(day)}</span> in 24h</span></span></div>
    <table class="tt"><colgroup><col style="width:56%"><col><col></colgroup><tbody><tr class="grp"><td colspan="3">Yours, all accounts</td></tr>${mineRows}</tbody></table>
    ${strip}<table class="tt cryptot"><colgroup><col style="width:38%"><col style="width:20%"><col><col><col></colgroup><thead><tr><th>Market</th><th class="r">Price</th><th class="r">24h</th><th class="r">7d</th><th class="r">30d</th></tr></thead><tbody>${market}</tbody></table>
    <div class="smuted" style="padding:8px 12px;font-size:11px">Crypto trades around the clock, so changes are rolling 24 hours, 7 days and 30 days. Prices and market data: ${esc(CM.source || 'Yahoo Finance')}${CM.at ? ' · ' + ago(CM.at) : ''}; fear &amp; greed: alternative.me. Coins held in several accounts are added together.</div>`, '', '', 'CRYPTO');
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

const REG_LABEL = { uk: 'UK', eu: 'Europe', us: 'US', in: 'India' };
// ---------- Swing setups ----------
const SETUP_CLS = { Pullback: 'pb', Breakout: 'brk', Squeeze: 'sqz', 'RSI-2 dip': 'r2' };
const SETUP_HELP = {
  Pullback: 'Uptrend (price above a rising 50-day average, 50-day above 200-day) dipping back to the 20-day average with RSI(14) 38–58. Stop under the recent swing low, target 2× the risk, up to 20 trading days.',
  Breakout: 'Uptrend and a close above the previous 20-day high on at least 1.5× normal volume, RSI(14) 55–75. Stop under the recent swing low, target 2× the risk, up to 20 trading days.',
  Squeeze: 'Uptrend after unusually quiet trading (Bollinger width in the lowest 15% of the last 6 months), then a close above the 10-day high on rising volume. Stop under the swing low, target 2× the risk, up to 20 days.',
  'RSI-2 dip': 'Larry Connors\' short-term rule: above the 200-day average, below the 5-day average, 2-day RSI under 10. Exit on the first close back above the 5-day average (or after 10 days); wide stop 2.5 ATR. Wins often, small gains.'
};
function setupFiltered() {
  const S = D.cache.setups || {}; const f = UI.setF || 'all';
  return (S.list || []).filter((x) => f === 'all' || (f === 'high' && x.tier === 'High') || (f === 'short' && x.hold && x.hold.med <= 5) || (f === 'held' && x.held) || (f === 'theme' && themeBackdrop(x.sym).some((t) => t.swing.score >= 10)) || f === x.region);
}
const holdTxt = (h) => (h ? `~${h.med}d` : '—');
function setupsHtml() {
  const S = D.cache.setups;
  const scan = `<button class="tpr linkbtn" data-act="runSetups">${UI.scanning ? 'Scanning…' : 'Rescan'}</button>`;
  if (!S || !S.base) return panel('Swing setups', `<div class="empty" style="padding:14px">Screens about 270 large UK, European, US and Indian companies, gold and your own shares for four swing-trade setups, each tested on five years of that stock's prices. Runs by itself twice a day. <button class="linkbtn" data-act="runSetups">Scan now</button></div>`, scan, '', 'SWNG');
  const all = S.list || []; const list = setupFiltered().slice(0, UI.view === 'home' ? 10 : 30);
  const cnt = (f) => all.filter((x) => f(x)).length;
  const chips = [['all', `All ${all.length}`], ['high', `High probability ${cnt((x) => x.tier === 'High')}`], ['short', `≤5 days ${cnt((x) => x.hold && x.hold.med <= 5)}`], ...(cnt((x) => x.held) ? [['held', 'Yours']] : []), ...(D.cache.themeIntel ? [['theme', `Theme tailwind ${cnt((x) => themeBackdrop(x.sym).some((t) => t.swing.score >= 10))}`]] : []), ['uk', 'UK'], ['us', 'US'], ['eu', 'Europe'], ['in', 'India']];
  const bar = `<div class="setbar">${chips.map(([k, l]) => `<button class="mchip ${(UI.setF || 'all') === k ? 'on' : ''}" data-act="setF" data-arg="${k}">${l}</button>`).join('')}</div>`;
  const regs = Object.entries(S.regimes || {}).map(([r, g]) => g ? `<span class="${g.up ? 'pos' : 'neg'}" title="${REG_LABEL[r]} index ${g.vs200 >= 0 ? 'above' : 'below'} its 200-day average by ${Math.abs(g.vs200).toFixed(1)}%">${REG_LABEL[r]} ${g.up ? '▲' : '▼'}</span>` : '').join(' ');
  const rows = list.map((x) => `<tr class="click${x.tier === 'High' ? ' hi' : ''}" data-act="openSetup" data-arg="${esc(x.sym)}"><td><div class="col" style="min-width:0"><span class="row g8"><span class="t">${esc(x.name)}</span>${x.tier === 'High' ? '<span class="tierhi" title="High probability: blended win rate 60%+, positive average return, enough history, no results due in the holding window, market trend OK">HIGH</span>' : ''}${x.held ? '<b class="mine">HELD</b>' : ''}</span><span class="mono smuted">${esc(x.sym)} · ${REG_LABEL[x.region] || ''}${themeTags(x.sym)}</span></div></td>
    <td><span class="chip ${SETUP_CLS[x.setup] || 'pb'}" title="${esc(SETUP_HELP[x.setup] || '')}">${esc(x.setup)}</span></td>
    <td>${spark(x.spark, 56, 20)}</td><td class="mono r">${fmtCcy(x.entry, x.currency)}</td>
    <td class="mono r neg">${fmtCcy(x.stop, x.currency)}<small>−${x.riskPct.toFixed(1)}%</small></td>
    <td class="mono r pos">${fmtCcy(x.target, x.currency)}<small>${x.exit === 'ma5' ? '5-day avg' : '+' + (x.rr * x.riskPct).toFixed(1) + '%'}</small></td>
    <td class="mono r"><b>${Math.round(x.prob)}%</b><small title="${x.backtest.signals} past trades on this stock · ${x.base.signals} across all stocks">${x.backtest.signals} trades</small></td>
    <td class="mono r">${holdTxt(x.hold)}<small>${x.hold.lo}–${x.hold.hi}d</small></td>
    <td class="mono r ${x.expR >= 0 ? 'pos' : 'neg'}">${x.expR >= 0 ? '+' : ''}${x.expR.toFixed(2)}R</td>
    <td class="flagcell">${x.flags.length ? `<span class="flag" title="${esc(x.flags.join(' · '))}">⚠ ${esc(x.flags[0])}${x.flags.length > 1 ? ' +' + (x.flags.length - 1) : ''}</span>` : '<span class="smuted">—</span>'}</td></tr>`).join('');
  const table = list.length ? `<div style="overflow-x:auto"><table class="tt setups"><colgroup><col style="width:20%"><col style="width:10%"><col style="width:7%"><col><col><col><col style="width:8%"><col style="width:7%"><col style="width:7%"><col style="width:12%"></colgroup><thead><tr><th>Stock</th><th>Setup</th><th>60 days</th><th class="r">Entry</th><th class="r">Stop</th><th class="r">Target</th><th class="r" title="Share of past trades with this rule that made money: this stock's own record blended with the same rule across every stock scanned">Win odds</th><th class="r" title="Typical days the trade lasted in the past (middle half of trades in small print)">Hold</th><th class="r" title="Average profit per trade in units of the risk taken (1R = the distance to the stop)">Avg R</th><th>Watch out</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<div class="empty" style="padding:14px">${all.length ? 'Nothing matches this filter.' : 'No stock passes the rules right now — normal in choppy or falling markets. The scan runs again by itself.'}</div>`;
  return panel('Swing setups', bar + table + `<div class="smuted setnote" title="${esc(Object.entries(SETUP_HELP).map(([k, v]) => k + ': ' + v).join('\n\n') + '\n\nEach rule is replayed over five years of the stock: bought at the next day\'s open, stop counted first if stop and target are hit the same day, gaps through the stop filled at the open. Win odds blend the stock\'s own record with the rule\'s record across every stock scanned, so a few lucky trades can\'t look certain. Rules that lost money on a stock are left out.')}">Screened ${S.scanned} stocks ${ago(S.at)} · markets ${regs || '—'} · click a row for the plan, record and position size · hover for the rules. A screen, not advice.</div>`, scan, '', 'SWNG');
}
// TradingView chart link for a Yahoo symbol.
function tvUrl(sym) {
  const m = String(sym).match(/^(.+?)(\.[A-Z]+)?$/); const base = m[1], suf = m[2] || '';
  const ex = { '.L': 'LSE', '.DE': 'XETR', '.PA': 'EURONEXT', '.AS': 'EURONEXT', '.BR': 'EURONEXT', '.MI': 'MIL', '.MC': 'BME', '.SW': 'SIX', '.CO': 'OMXCOP', '.ST': 'OMXSTO', '.HE': 'OMXHEX', '.NS': 'NSE' }[suf];
  const s = suf === '.L' || !suf ? base.replace(/-/g, '.') : base.replace(/-/g, '_');
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent((ex ? ex + ':' : '') + s)}`;
}
function setupModalHtml() {
  const x = ((D.cache.setups || {}).list || []).find((i) => i.sym === UI.setup); if (!x) return '';
  const acct = Number(UI.swAcct != null ? UI.swAcct : D.settings.swingAccount) || Math.round(totals().acc.filter(isInv).reduce((s, a) => s + (Number(a.bal) || 0), 0));
  const riskP = Number(UI.swRisk != null ? UI.swRisk : D.settings.swingRiskPct) || 1;
  const per = x.currency === 'GBp' ? 100 : (x.currency === 'GBP' ? 1 : (gbpPerCcy(x.currency) || 0));
  const riskGbp = acct * riskP / 100; const riskPerShare = (x.entry - x.stop) / (per || 1);
  const shares = riskPerShare > 0 ? riskGbp / riskPerShare : 0; const cost = shares * x.entry / (per || 1);
  const r = (D.cache.research || {}).bySym || {}; const info = r[x.sym] || {};
  // 60-day chart with entry, stop and target lines.
  const v = x.spark || []; const W = 560, H = 150, LW = 130; const lo = Math.min(...v, x.stop), hi = Math.max(...v, x.target); const pad = (hi - lo) * 0.06 || 1;
  const Y = (p) => (H - 6 - ((p - lo + pad) / (hi - lo + 2 * pad)) * (H - 12)).toFixed(1);
  const path = v.map((p, i) => `${i ? 'L' : 'M'}${(i / (v.length - 1) * (W - LW)).toFixed(1)} ${Y(p)}`).join('');
  const line = (p, cls, l) => `<line x1="0" x2="${W - LW}" y1="${Y(p)}" y2="${Y(p)}" class="lv ${cls}"/><text x="${W - LW + 6}" y="${+Y(p) + 4}" class="lvt ${cls}">${l} ${esc(fmtCcy(p, x.currency))}</text>`;
  const chart = v.length > 1 ? `<svg viewBox="0 0 ${W} ${H}" class="setchart"><path d="${path}" fill="none" stroke="var(--txt2)" stroke-width="1.6"/>${line(x.target, 'pos', x.exit === 'ma5' ? 'Exit ≈' : 'Target')}${line(x.entry, 'ent', 'Entry')}${line(x.stop, 'neg', 'Stop')}</svg>` : '';
  const kv = (l, val, sub = '') => `<div class="col"><span class="lbl">${l}</span><span class="mono" style="font-size:17px">${val}</span>${sub ? `<span class="smuted" style="font-size:11px">${sub}</span>` : ''}</div>`;
  const eDays = x.earnings ? Math.ceil((x.earnings - Date.now()) / 864e5) : null;
  return `<div class="scrim" data-act="setupScrim"><div class="modal fade setmodal" role="dialog" aria-label="Swing setup ${esc(x.name)}">
    <div class="row between" style="padding:16px 20px;border-bottom:1px solid var(--line)"><div class="col g4"><span class="row g8" style="font:500 19px var(--head)">${esc(x.name)} <span class="chip ${SETUP_CLS[x.setup] || 'pb'}">${esc(x.setup)}</span>${x.tier === 'High' ? '<span class="tierhi">HIGH PROBABILITY</span>' : ''}</span><span class="smuted mono">${esc(x.sym)} · ${REG_LABEL[x.region] || ''} · signal on the close of ${new Date(x.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span></div><button class="btn iconbtn" data-act="closeSetup" aria-label="Close">✕</button></div>
    <div class="col" style="padding:16px 20px;overflow:auto;gap:16px">
      ${chart}
      <div class="kvgrid">${kv('Entry', fmtCcy(x.entry, x.currency), 'next open near this')}${kv('Stop', fmtCcy(x.stop, x.currency), '−' + x.riskPct.toFixed(1) + '%')}${kv(x.exit === 'ma5' ? 'Exit' : 'Target', fmtCcy(x.target, x.currency), x.exit === 'ma5' ? 'first close above the 5-day average' : '+' + (x.rr * x.riskPct).toFixed(1) + '% · 2R')}${kv('Win odds', Math.round(x.prob) + '%', 'blended record')}${kv('Avg per trade', (x.expR >= 0 ? '+' : '') + x.expR.toFixed(2) + 'R', 'after losers')}${kv('Hold', x.hold.med + ' days', `usually ${x.hold.lo}–${x.hold.hi}, at most ${x.hold.max}`)}</div>
      ${x.flags.length ? `<div class="warnbox">⚠ ${x.flags.map(esc).join(' · ')}</div>` : ''}
      ${themeBackdropHtml(x.sym)}
      ${investHtml(swingInvestCtx(x))}
      <div class="grid2">
        <section class="card col g8"><span class="lbl">Track record · ${esc(x.setup)}</span><table class="tt trk"><thead><tr><th></th><th class="r">Trades</th><th class="r">Won</th><th class="r">Avg R</th></tr></thead><tbody>
          <tr><td>This stock</td><td class="mono r">${x.backtest.signals}</td><td class="mono r">${x.backtest.winRate != null ? Math.round(x.backtest.winRate) + '%' : '—'}</td><td class="mono r">${x.backtest.avgR != null ? (x.backtest.avgR >= 0 ? '+' : '') + x.backtest.avgR.toFixed(2) : '—'}</td></tr>
          <tr><td>All ${(D.cache.setups || {}).scanned || ''} stocks</td><td class="mono r">${x.base.signals.toLocaleString('en-GB')}</td><td class="mono r">${Math.round(x.base.winRate)}%</td><td class="mono r">${x.base.avgR >= 0 ? '+' : ''}${x.base.avgR.toFixed(2)}</td></tr></tbody></table>
          <span class="help">Five years, traded at the next day's open, stop counted first on days that touched both. ${esc(SETUP_HELP[x.setup] || '')}</span></section>
        <section class="card col g8"><span class="lbl">Position size</span>
          <div class="row g8 wrap"><label class="col g4" style="flex:1"><span class="smuted">Account £</span><input type="number" min="0" step="100" value="${acct}" data-swset="acct"></label><label class="col g4" style="width:110px"><span class="smuted">Risk %</span><input type="number" min="0.1" max="5" step="0.1" value="${riskP}" data-swset="risk"></label></div>
          ${per ? `<div class="kvgrid three">${kv('Risk', gbp(riskGbp, 0))}${kv('Shares', shares >= 10 ? Math.floor(shares).toLocaleString('en-GB') : shares.toFixed(2))}${kv('Cost', gbp(cost, 0), cost > acct ? 'more than the account' : (cost / Math.max(1, acct) * 100).toFixed(0) + '% of it')}</div>` : '<span class="smuted">Exchange rate for this currency not loaded yet.</span>'}
          <span class="help">If the stop is hit you lose about the risk amount (more if the price gaps through it).</span></section>
      </div>
      <div class="kvgrid">${kv('Trend vs market', x.rsPct != null ? x.rsPct + 'th pct' : '—', '3-month strength vs its index')}${kv('RSI 14 · RSI 2', `${x.rsi != null ? Math.round(x.rsi) : '—'} · ${x.rsi2 != null ? Math.round(x.rsi2) : '—'}`)}${kv('Volume', x.volRatio ? x.volRatio.toFixed(1) + '× usual' : '—')}${kv('Daily range', x.atrPct ? x.atrPct.toFixed(1) + '%' : '—', 'average true range')}${kv('From 1-year high', x.fromHigh != null ? x.fromHigh.toFixed(1) + '%' : '—')}${kv('Next results', x.earnings ? new Date(x.earnings).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—', eDays != null ? `in ${eDays} days${info.earningsEstimated ? ' (estimated)' : ''}` : '')}</div>
      ${!stockInfo(x.sym) && (info.rating || info.target) ? `<div class="smuted">Analysts: ${esc(info.rating || '')}${info.target ? ` · average target ${fmtCcy(info.target, x.currency)} (${pct((info.target / x.price - 1) * 100)}) from ${info.analysts || '?'} analysts` : ''}</div>` : ''}
      ${streetHtml(x.sym, { days: x.hold.hi || x.hold.med, currency: x.currency })}
      <div class="row g8 wrap"><button class="btn primary" data-act="openExt" data-arg="${esc(tvUrl(x.sym))}">Open chart in TradingView</button><button class="btn" data-act="pickSym" data-arg="${esc(x.sym)}">Chart in YASH</button><button class="btn" data-act="watchAdd" data-arg="${esc(x.sym)}">${(D.settings.watchlist || []).includes(x.sym) ? 'On your watchlist' : 'Add to watchlist'}</button></div>
      <span class="help">A rules-based screen from past prices, not advice or a forecast. Past win rates don't guarantee future ones.</span>
    </div></div></div>`;
}
function gbpPerCcy(ccy) { const c = String(ccy || '').toUpperCase(); if (c === 'GBP') return 1; const q = (D.cache.quotes || {})['GBP' + c + '=X']; return q && q.price ? q.price : null; }

// ---------- Research on your holdings: results dates, analyst views, valuation ----------
function researchHtml() {
  const R = D.cache.research; const pos = mergeHoldings((D.cache.positions || []).filter((p) => !isCryptoPos(p) && p.ysym));
  if (!R) return panel('Your holdings · research', '<div class="empty" style="padding:14px">Results dates, analyst views and valuation for your shares arrive after the next sync.</div>', '', '', 'RSCH');
  const B = R.bySym || {}; const now = Date.now();
  const rows = pos.map((p) => ({ p, i: B[p.ysym] || {} })).filter((x) => x.i);
  const soon = rows.filter((x) => x.i.earnings && x.i.earnings > now - 864e5 && x.i.earnings - now < 21 * 864e5).sort((a, b) => a.i.earnings - b.i.earnings);
  const ratingCls = (s) => { const n = parseFloat(s); return !isFinite(n) ? 'muted' : n <= 2.2 ? 'pos' : n >= 3.3 ? 'neg' : 'muted'; };
  const range = (i, price) => { if (!i.hi52 || !i.lo52 || !price || i.hi52 <= i.lo52) return '<span class="smuted">—</span>'; const f = Math.max(0, Math.min(1, (price - i.lo52) / (i.hi52 - i.lo52))); return `<span class="rangebar" title="52-week low ${fmtCcy(i.lo52, i.currency)} · high ${fmtCcy(i.hi52, i.currency)}"><i style="left:${(f * 100).toFixed(0)}%"></i></span>`; };
  const tbl = rows.filter((x) => x.i.name || x.i.rating || x.i.pe).sort((a, b) => b.p.value - a.p.value).slice(0, 8).map(({ p, i }) => { const q = (D.cache.quotes || {})[p.ysym] || {}; const price = q.price || i.price; const up = i.target && price ? (i.target / price - 1) * 100 : null; return `<tr class="click" data-act="pickSym" data-arg="${esc(p.ysym)}"><td><div class="col" style="min-width:0"><span class="row g8">${holdingLogo(p, 18)}<span class="t">${esc(p.name)}</span></span>${streetChip(i.street)}</div></td><td class="mono r ${ratingCls(i.rating)}" title="${i.rating ? esc(i.rating) + ' · ' : ''}average analyst rating, 1 = strong buy, 5 = sell">${i.rating ? esc(String(parseFloat(i.rating).toFixed(1))) + ' <small>' + esc((i.rating.split('-')[1] || '').trim().replace('Strong ', 'S.').replace('Underperform', 'Under')) + '</small>' : '—'}</td><td class="mono r ${chgCls(up)}" title="${i.target ? `Average target ${fmtCcy(i.target, i.currency)} from ${i.analysts || '?'} analysts` : ''}">${up != null ? pct(up) : '—'}</td><td class="mono r">${i.pe ? i.pe.toFixed(1) : '—'}</td><td>${range(i, price)}</td></tr>`; }).join('');
  const day = (t) => { const d = Math.ceil((t - now) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'tomorrow' : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
  return panel('Your holdings · research', `${soon.length ? `<div class="earnrow"><span class="lbl">Results in the next 3 weeks</span>${soon.map(({ p, i }) => `<span class="earnchip${i.earnings - now < 2 * 864e5 ? ' soon' : ''}" title="${i.earningsEstimated ? 'Estimated date' : 'Confirmed date'}">${esc(p.name)} · ${day(i.earnings)}${i.earningsEstimated ? '*' : ''}</span>`).join('')}</div>` : '<div class="smuted" style="padding:8px 12px">No results due from your holdings in the next 3 weeks.</div>'}
    ${tbl ? `<table class="tt"><colgroup><col style="width:40%"><col><col><col><col style="width:18%"></colgroup><thead><tr><th>Holding</th><th class="r">Analysts</th><th class="r">To target</th><th class="r">P/E</th><th>1-year range</th></tr></thead><tbody>${tbl}</tbody></table>` : ''}
    <div class="smuted" style="padding:8px 12px">${esc(R.source || '')} · ${ago(R.at)}${R.error ? ' · some data unavailable' : ''}. Funds and ETFs have no analyst ratings. Institution stakes come from quarterly filings and can be up to 3 months old.</div>`, '', '', 'RSCH');
}

// ---------- Economic calendar ----------
// Company results for what you hold (incl. accounts you manage), tracked trades and your watchlist.
function resultsEvents() {
  const B = (D.cache.research || {}).bySym || {}; const now = Date.now();
  const val = {}; for (const p of [...(D.cache.positions || []), ...(D.cache.familyPositions || [])]) if (p.ysym) val[p.ysym] = (val[p.ysym] || 0) + (Number(p.value) || 0);
  const tracked = new Set((D.local.tracked || []).filter((t) => !t.closed).map((t) => t.sym)); const watch = new Set(D.settings.watchlist || []);
  return Object.entries(B).filter(([s, i]) => i && i.earnings && i.earnings > now - 864e5 && i.earnings < now + 75 * 864e5 && !/ETF|MUTUALFUND/i.test(i.type || '') && (val[s] || tracked.has(s) || watch.has(s)))
    .map(([s, i]) => ({ t: i.earnings, dateOnly: true, title: `${i.name || s} results`, sym: s, ccy: '', kind: 'results', impact: val[s] > 1000 ? 'High' : 'Medium', held: val[s] || 0, why: val[s] ? 'held' : tracked.has(s) ? 'tracked' : 'watchlist', estimated: i.earningsEstimated, source: 'Yahoo Finance' }))
    .sort((a, b) => b.held - a.held).slice(0, 25);
}
function calendarEvents() { return [...((D.cache.econ || {}).events || []), ...resultsEvents()].sort((a, b) => a.t - b.t); }
function econRows(list, now) {
  let last = '';
  return list.map((e) => {
    const day = new Date(e.t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const head = day !== last ? `<tr class="dayrow"><td colspan="3">${day}${new Date(e.t).toDateString() === new Date(now).toDateString() ? ' · today' : ''}</td></tr>` : ''; last = day;
    const tag = e.kind === 'central' ? '<span class="chip ev-cb">Central bank</span>' : e.kind === 'results' ? `<span class="chip ev-co">Results</span>` : '<span class="chip ev-da">Data</span>';
    const right = e.kind === 'results' ? `${e.held ? 'you hold ' + gbp(e.held) : esc(e.why)}${e.estimated ? ' · date estimated' : ''}` : `${e.forecast ? 'f ' + esc(e.forecast) : ''}${e.previous ? ' · p ' + esc(e.previous) : ''}${!e.forecast && !e.previous && e.official ? esc(e.source) : ''}`;
    return `${head}<tr${e.t < now - 36e5 && !e.dateOnly ? ' class="dim"' : ''}${e.sym ? ` class="click" data-act="openStock" data-arg="${esc(e.sym)}"` : ''}><td class="mono nb" style="width:64px">${e.dateOnly ? '<span class="smuted">—</span>' : hm(e.t)}</td><td>${tag} ${e.ccy ? `<b>${esc(e.ccy)}</b> ` : ''}${esc(e.title)}${e.impact === 'High' && e.kind !== 'results' ? ' <span class="imp-dot" title="High impact"></span>' : ''}</td><td class="mono r smuted" style="font-size:11px">${right}</td></tr>`;
  }).join('');
}
function econHtml(max = 12, days = 7) {
  const now = Date.now(); const up = calendarEvents().filter((e) => e.kind !== 'results' && e.t >= now - 3600e3 && e.t < now + days * 864e5).slice(0, max);
  if (!up.length) return '<span class="empty">No major releases in the next week.</span>';
  return `<table class="tt econt"><tbody>${econRows(up, now)}</tbody></table>`;
}
function econWidgetHtml() {
  const now = Date.now(); const f = UI.ecoF || 'all'; const k = UI.ecoK || 'all'; const days = k === 'central' ? 75 : (UI.ecoDays || 14);   // central banks meet every ~6 weeks: always show the next ones
  const all = calendarEvents();
  const list = all.filter((e) => (k === 'all' || e.kind === k) && (f === 'all' || e.ccy === f || (e.kind === 'results' && f === 'all')) && e.t >= now - 3 * 3600e3 && e.t < now + days * 864e5);
  const nd = (() => { const o = {}; for (const [ccy, n] of [['GBP', 'BoE'], ['USD', 'Fed'], ['EUR', 'ECB']]) { const e = all.find((x) => x.ccy === ccy && x.kind === 'central' && /decision/i.test(x.title) && !/no rate decision/i.test(x.title) && x.t > now - 2 * 36e5); if (e) o[n] = e; } return o; })();
  const bank = ((D.cache.rates || {}).bank || {}).v;
  const strip = Object.keys(nd).length ? `<div class="nextcb">${Object.entries(nd).map(([n, e]) => { const dd = Math.ceil((e.t - now) / 864e5); return `<div class="col"><span class="lbl">${n}${n === 'BoE' && bank != null ? ` · now ${bank}%` : ''}</span><b class="mono">${new Date(e.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hm(e.t)}</b><span class="smuted" style="font-size:11px">${dd <= 0 ? 'today' : dd === 1 ? 'tomorrow' : 'in ' + dd + ' days'}${/projections|Report/.test(e.title) ? ' · with forecasts' : ''}</span></div>`; }).join('')}</div>` : '';
  const kinds = [['all', 'All'], ['central', 'Central banks'], ['data', 'Economic data'], ['results', 'Company results']];
  const seg = `<div class="mini-seg">${['all', 'USD', 'GBP', 'EUR'].map((x) => `<button class="${f === x ? 'on' : ''}" data-act="ecoF" data-arg="${x}">${x === 'all' ? 'All' : x}</button>`).join('')}</div>`;
  const kbar = `<div class="setbar">${kinds.map(([x, l]) => `<button class="mchip ${k === x ? 'on' : ''}" data-act="ecoK" data-arg="${x}">${l} <span class="smuted">${all.filter((e) => (x === 'all' || e.kind === x) && e.t >= now - 3 * 3600e3 && e.t < now + (x === 'central' ? 75 : (UI.ecoDays || 14)) * 864e5).length}</span></button>`).join('')}</div>`;
  const E = D.cache.econ || {};
  const body = list.length ? `<table class="tt econt"><tbody>${econRows(list.slice(0, days > 14 ? 80 : 22), now)}</tbody></table>` : `<div class="empty" style="padding:12px">${k === 'results' ? 'No results dates for your holdings in this window yet — they load with the research sync.' : 'Nothing in this window.'}</div>`;
  return panel('Economic calendar', `${strip}${kbar}<div style="padding:2px 0">${body}</div><div class="row between wrap g8" style="padding:8px 12px"><span class="smuted" style="font-size:11px">UK time. Central bank and headline data dates from the Bank of England, Federal Reserve, ECB, US BLS and ONS; ${E.liveOk === false ? 'the live weekly calendar is unavailable right now, so forecasts are missing' : 'forecasts (f) and previous (p) from the live weekly calendar'}; results dates from Yahoo Finance. Click a company for its research.</span><button class="linkbtn" data-act="ecoDays">${days < 60 ? 'Show 2 months' : 'Show 2 weeks'}</button></div>`, seg, '', 'ECO');
}

// ---------- Sectors ----------
// How your own holdings split across the 11 market sectors. Funds are divided by their real sector split
// (from the fund, or a similar index fund for holdings known only by name); single shares by their company's sector.
const SECTOR_NAMES = { technology: 'Technology', communication_services: 'Communication', consumer_cyclical: 'Consumer discretionary', financial_services: 'Financials', industrials: 'Industrials', healthcare: 'Health care', energy: 'Energy', basic_materials: 'Materials', consumer_defensive: 'Consumer staples', utilities: 'Utilities', realestate: 'Real estate' };
function sectorKeyOf(str) {
  const t = String(str || '').toLowerCase(); if (!t) return null;
  if (/tech/.test(t)) return 'technology'; if (/communic|telecom|media/.test(t)) return 'communication_services'; if (/cyclical|discretionary/.test(t)) return 'consumer_cyclical';
  if (/defensive|staples/.test(t)) return 'consumer_defensive'; if (/financ|bank|insur/.test(t)) return 'financial_services'; if (/industr/.test(t)) return 'industrials';
  if (/health/.test(t)) return 'healthcare'; if (/energy/.test(t)) return 'energy'; if (/material/.test(t)) return 'basic_materials'; if (/utilit/.test(t)) return 'utilities'; if (/real estate/.test(t)) return 'realestate';
  return null;
}
function sectorExposure() {
  const t = totals();
  const pos = [...(D.cache.positions || []), ...statementAccounts(t.acc).flatMap((a) => statementPositions(a))].filter((p) => (Number(p.value) || 0) > 0);
  const R = (D.cache.research || {}).bySym || {}; const prox = (D.cache.sectors || {}).proxies || {};
  const by = {}; const other = {}; const how = { fund: 0, proxy: 0, company: 0 }; const unknown = [];
  const put = (k, v) => { by[k] = (by[k] || 0) + v; };
  const spread = (f, v) => {
    const w = f.weights || {}; const sum = Object.values(w).reduce((x, y) => x + y, 0); if (!sum) return false;
    const eq = v * (f.stock != null && f.stock > 0 ? Math.min(1, f.stock) : 1);
    for (const [k, x] of Object.entries(w)) if (SECTOR_NAMES[k]) put(k, eq * x / sum);
    if (v - eq > 0.005) other['Bonds & cash in funds'] = (other['Bonds & cash in funds'] || 0) + v - eq;
    return true;
  };
  for (const p of pos) {
    const v = Number(p.value) || 0; const name = `${p.name || ''} ${p.ticker || ''}`;
    if (isCryptoPos(p)) { other.Crypto = (other.Crypto || 0) + v; continue; }
    const f = p.ysym && R[p.ysym] && R[p.ysym].fundSectors;
    if (f && spread(f, v)) { how.fund += v; continue; }
    if (/\bgilts?\b|\bbonds?\b|treasur|fixed income|money market/i.test(name)) { other['Bonds & cash in funds'] = (other['Bonds & cash in funds'] || 0) + v; continue; }
    if (themeOf(p) === 'Commodities' || /\bgold\b|silver|physical|bullion|\betc\b/i.test(name)) { other['Gold & commodities'] = (other['Gold & commodities'] || 0) + v; continue; }
    const prof = (D.cache.profiles || {})[holdingId(p)] || {};
    const k = sectorKeyOf(prof.sector);
    if (k && !/ETF|MUTUALFUND/i.test(prof.quoteType || '')) { put(k, v); how.company += v; continue; }
    const px = /s&p ?500|s&p500/i.test(name) ? 'SPY' : /nasdaq/i.test(name) ? 'QQQ' : /all[- ]?world|\bworld\b|global|acwi|ftse all/i.test(name) ? 'VT' : /ftse 100|uk equity|\bftse\b/i.test(name) ? 'ISF.L' : null;
    if (px && prox[px] && spread(prox[px], v)) { how.proxy += v; continue; }
    other['Not classified'] = (other['Not classified'] || 0) + v; unknown.push(p.name);
  }
  const inSectors = Object.values(by).reduce((x, y) => x + y, 0);
  const total = inSectors + Object.values(other).reduce((x, y) => x + y, 0);
  return { by, other, total, inSectors, how, unknown };
}
function sectorsHtml() {
  const S = D.cache.sectors; const p = UI.secP || 'm3';
  const seg = `<div class="mini-seg">${[['d1', '1D'], ['w1', '1W'], ['m1', '1M'], ['m3', '3M'], ['m12', '1Y']].map(([k, l]) => `<button class="${p === k ? 'on' : ''}" data-act="secP" data-arg="${k}">${l}</button>`).join('')}</div>`;
  if (!S || !S.list || !S.list.length) return panel('Sectors', '<div class="empty" style="padding:14px">Sector trends, signals and your split across sectors arrive after the next sync.</div>', seg, '', 'SECT');
  const X = sectorExposure();
  const w = S.weights || null; const wsum = w ? Object.values(w).reduce((a, b) => a + b, 0) : 0;
  const mkt = (k) => (w && wsum && w[k] != null ? w[k] / wsum * 100 : null);
  const you = (k) => (X.inSectors ? (X.by[k] || 0) / X.inSectors * 100 : null);
  const list = [...S.list].sort((a, b) => ((b.sig && b.sig.mom) || -1e9) - ((a.sig && a.sig.mom) || -1e9));
  const spy = S.spy || {};
  const rel = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="${chgCls(v)}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}</span>`);
  const sigChip = (g) => (g ? `<span class="sig ${g.stance.toLowerCase()}" title="${esc(g.why)}">${g.stance}</span>` : '—');
  const valChip = (g) => (g && g.val ? `<span class="valc ${g.val.replace(/\s/g, '').toLowerCase()}" title="${esc(g.valWhy)}">${g.val}${g.pe ? ` <small>${g.pe.toFixed(0)}×</small>` : ''}</span>` : '<span class="muted" title="P/E not available">—</span>');
  const gapBar = (d) => { if (d == null) return '<span class="muted">—</span>'; const wdt = Math.min(50, Math.abs(d) * 2.5); return `<span class="gapbar" title="${d >= 0 ? 'Overweight' : 'Underweight'} by ${Math.abs(d).toFixed(1)} points vs the S&P 500"><i style="${d >= 0 ? `left:50%;width:${wdt}%;background:var(--ice)` : `right:50%;width:${wdt}%;background:var(--fam)`}"></i></span><span class="mono" style="font-size:11px">${Math.round(d) === 0 ? '0' : (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(0)}</span>`; };
  const rows = list.map((x) => { const g = x.sig; const yv = you(x.key), mv = mkt(x.key); const gap = yv != null && mv != null ? yv - mv : null;
    return `<tr class="click" data-act="openSector" data-arg="${esc(x.key)}" title="Open ${esc(x.name)}: best stocks, valuations and themes"><td><span class="row g8"><i class="tdot" style="background:${heat((x[p] || 0) / 2)}"></i><span class="t">${esc(x.name)}</span><span class="smuted mono" style="font-size:10px">${esc(x.sym)}</span></span></td>
    <td class="mono r ${chgCls(x[p])}">${pctOr(x[p])}</td><td class="mono r" title="3-month return minus the S&P 500's, in percentage points">${rel(g && g.rs3)}</td><td class="mono r" title="12-month return excluding the latest month, minus the S&P 500's">${rel(g && g.rs12)}</td>
    <td class="r" title="${x.vs200 != null ? `${x.vs200 >= 0 ? 'Above' : 'Below'} its 200-day average by ${Math.abs(x.vs200).toFixed(1)}%` : ''}">${g ? (g.trendUp ? '<span class="pos">▲ Up</span>' : '<span class="neg">▼ Down</span>') : '—'}</td>
    <td>${valChip(g)}</td><td>${sigChip(g)}</td>
    <td class="mono r">${yv != null ? yv.toFixed(1) + '%' : '—'}<small>${X.by[x.key] ? gbp(X.by[x.key]) : ''}</small></td><td class="mono r">${mv != null ? mv.toFixed(1) + '%' : '—'}</td><td class="gapcell">${gapBar(gap)}</td></tr>`; }).join('');
  // Plain-English summary
  const fav = list.filter((x) => x.sig && x.sig.stance === 'Favour').map((x) => x.name), avoid = list.filter((x) => x.sig && x.sig.stance === 'Avoid').map((x) => x.name);
  const gaps = list.map((x) => ({ n: x.name, s: x.sig && x.sig.stance, d: you(x.key) != null && mkt(x.key) != null ? you(x.key) - mkt(x.key) : null })).filter((x) => x.d != null).sort((a, b) => b.d - a.d);
  const over = gaps[0], under = gaps[gaps.length - 1];
  const notes = [];
  if (fav.length) notes.push(`<b>Leading:</b> ${esc(fav.join(', '))}`);
  if (avoid.length) notes.push(`<b>Lagging:</b> ${esc(avoid.join(', '))}`);
  if (over && over.d > 3) notes.push(`You're most <b>overweight ${esc(over.n)}</b> (+${over.d.toFixed(0)} pts vs the S&P 500${over.s === 'Avoid' ? ' — and it\'s lagging' : over.s === 'Favour' ? ' — it\'s leading' : ''})`);
  if (under && under.d < -3) notes.push(`most <b>underweight ${esc(under.n)}</b> (−${Math.abs(under.d).toFixed(0)} pts${under.s === 'Favour' ? ' — and it\'s leading' : ''})`);
  const outside = Object.entries(X.other).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
  const covered = X.total ? (X.how.fund + X.how.proxy + X.how.company) / X.total * 100 : 0;
  return panel('Sectors', `${notes.length ? `<div class="secsum">${notes.join(' · ')}</div>` : ''}
    <div style="overflow-x:auto"><table class="tt sectab"><colgroup><col style="width:21%"><col style="width:7%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:11%"><col style="width:9%"><col style="width:9%"><col style="width:7%"><col style="width:12%"></colgroup>
    <thead><tr><th>Sector · by strength</th><th class="r">${{ d1: '1D', w1: '1W', m1: '1M', m3: '3M', m12: '1Y' }[p]}</th><th class="r" title="3-month return minus the S&P 500's">3M vs mkt</th><th class="r" title="12-month return, excluding the latest month, minus the S&P 500's — the measure research finds persists">12M vs mkt</th><th class="r">Trend</th><th title="P/E against the sector's own history once 60+ days are saved; until then against the S&P 500's P/E">Valuation</th><th title="Favour: leading and trending up · Hold: leading but stretched, don't chase · Watch: weak but turning or oversold · Neutral · Avoid: lagging in a downtrend">Signal</th><th class="r">You</th><th class="r" title="Share of the S&P 500">S&P</th><th title="Your weight minus the S&P 500's">You vs mkt</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="smuted" style="padding:8px 12px;line-height:1.55">“You” = your holdings only (not Mum's), ${gbp(X.inSectors)} split by sector${outside.length ? ` · outside sectors: ${outside.map(([k, v]) => `${esc(k)} ${gbp(v)} (${(v / Math.max(1, X.total) * 100).toFixed(0)}%)`).join(', ')}` : ''}. ${covered < 99 && X.unknown.length ? `Not classified yet: ${esc(X.unknown.slice(0, 4).join(', '))}${X.unknown.length > 4 ? '…' : ''}. ` : ''}Funds are split by their own sector mix${X.how.proxy ? '; index funds known only by name use a similar index fund' : ''}. Signals use 3–12-month strength against the S&P 500, which research finds tends to persist (1-week moves don't). ${S.peDays ? `Valuation history: ${S.peDays} day${S.peDays === 1 ? '' : 's'} saved${S.peDays < 60 ? ' — compared with the market until 60 days are saved' : ''}. ` : ''}US sector funds. A guide, not advice.</div>`, seg, '', 'SECT');
}

// ---------- Macro check: yield curve, UK rates, volatility, dollar, market trend ----------
function macroHtml() {
  const Q = D.cache.quotes || {}; const uk = (D.cache.rates || {}).uk || {}; const reg = (D.cache.setups || {}).regimes || {};
  const y = (s) => { const q = Q[s]; if (!q || !q.price) return null; const k = q.price > 20 ? 10 : 1; return { v: q.price / k, chg: q.prev ? (q.price - q.prev) / k * 100 : null }; };
  const curve = [['3M', '^IRX'], ['5Y', '^FVX'], ['10Y', '^TNX'], ['30Y', '^TYX']].map(([l, s]) => ({ l, ...(y(s) || {}) }));
  const ok = curve.filter((c) => c.v != null);
  const spread = y('^TNX') && y('^IRX') ? y('^TNX').v - y('^IRX').v : null;
  let svg = '';
  if (ok.length >= 2) { const W = 300, H = 66; const mn = Math.min(...ok.map((c) => c.v)) - 0.15, mx = Math.max(...ok.map((c) => c.v)) + 0.15; const X = (i) => 10 + i * (W - 20) / 3, Y = (v) => H - 8 - (v - mn) / (mx - mn) * (H - 16); svg = `<svg viewBox="0 0 ${W} ${H}" class="curve"><path d="${curve.map((c, i) => c.v == null ? '' : `${i && curve[i - 1].v != null ? 'L' : 'M'}${X(i)} ${Y(c.v).toFixed(1)}`).join('')}" fill="none" stroke="var(--ice)" stroke-width="2"/>${curve.map((c, i) => c.v == null ? '' : `<circle cx="${X(i)}" cy="${Y(c.v).toFixed(1)}" r="2.6" fill="var(--ice)"/><text x="${X(i)}" y="${H - 1}" text-anchor="middle" class="cvl">${c.l}</text>`).join('')}</svg>`; }
  const bp = (c) => (c == null ? '' : `<span class="${chgCls(c)}">${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(0)}bp</span>`);
  const row = (l, v, sub, title = '') => `<tr title="${esc(title)}"><td>${l}</td><td class="mono r">${v}</td><td class="mono r">${sub || ''}</td></tr>`;
  const vix = Q['^VIX'], dxy = Q['DX-Y.NYB'];
  const ukRow = (l, o) => (o && o.v != null ? row(l, o.v.toFixed(2) + '%', o.prev != null ? bp((o.v - o.prev) * 100) : '', o.at ? 'As of ' + new Date(o.at).toLocaleDateString('en-GB') : '') : '');
  return panel('Macro check', `<div class="row g12" style="padding:8px 12px 0;align-items:center"><div style="flex:1">${svg || '<span class="smuted">US yields arrive with the next price update.</span>'}</div><div class="col" style="text-align:right"><span class="lbl">10Y − 3M</span><span class="mono ${spread != null && spread < 0 ? 'neg' : ''}" style="font-size:18px">${spread != null ? (spread >= 0 ? '+' : '−') + Math.abs(spread).toFixed(2) : '—'}</span><span class="smuted" style="font-size:11px">${spread != null && spread < 0 ? 'inverted' : 'normal'}</span></div></div>
    <table class="tt"><tbody>${curve.filter((c) => c.v != null).map((c) => row('US ' + c.l, c.v.toFixed(2) + '%', bp(c.chg))).join('')}${ukRow('UK Bank Rate', uk.bank)}${ukRow('UK 5Y gilt', uk.g5)}${ukRow('UK 10Y gilt', uk.g10)}
    ${vix ? row('VIX (fear gauge)', vix.price.toFixed(1), `<span class="${chgCls(-(vix.changePct || 0))}">${pct(vix.changePct || 0)}</span>`, 'Above 20 = nervous markets; above 30 = stressed') : ''}${dxy ? row('US dollar index', dxy.price.toFixed(2), `<span class="${chgCls(dxy.changePct)}">${pct(dxy.changePct || 0)}</span>`) : ''}
    ${Object.entries(reg).map(([r, g]) => g ? row(`${REG_LABEL[r]} market trend`, `<span class="${g.up ? 'pos' : 'neg'}">${g.up ? 'Uptrend' : 'Downtrend'}</span>`, `${g.vs200 >= 0 ? '+' : '−'}${Math.abs(g.vs200).toFixed(1)}% vs 200d`) : '').join('')}</tbody></table>`, '', '', 'MACRO');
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
  news: { name: 'Top news', html: () => newsHtml(), span: 4 },
  contrib: { name: 'Your positions today', html: () => contribHtml(), span: 4 },
  recent: { name: 'Recent trades', html: () => recentHtml(), span: 4 },
  tape: { name: 'Commodities, FX & crypto tape', html: () => tapeHtml(), span: 12 },
  map: { name: 'World map', html: () => worldMapHtml(), span: 8 },
  wei: { name: 'World indices', html: () => weiHtml(), span: 4 },
  perf: { name: 'Performance vs S&P 500', html: () => perfHtml(), span: 4 },
  movers: { name: 'Market movers', html: () => marketMoversHtml(), span: 4 },
  crypto: { name: 'Crypto', html: () => cryptoHtml(), span: 4 },
  setups: { name: 'Swing setups', html: () => setupsHtml(), span: 8 },
  gold: { name: 'Gold desk', html: () => goldWidgetHtml(), span: 4 },
  tracked: { name: 'Tracked trades', html: () => trackedHtml(), span: 12 },
  research: { name: 'Your holdings · research', html: () => researchHtml(), span: 4 },
  econ: { name: 'Economic calendar', html: () => econWidgetHtml(), span: 4 },
  macro: { name: 'Macro check', html: () => macroHtml(), span: 4 },
  sectors: { name: 'Sectors', html: () => sectorsHtml(), span: 12 },
  themes: { name: 'Themes · long term & swing', html: () => themesHtml(), span: 12 },
  verse: { name: 'Daily verse', html: () => verseStrip(), span: 12 },
  alloc: { name: 'Allocation', html: () => allocationHtml(), span: 4, off: true },
  biz: { name: 'Businesses', html: () => bizWidgetHtml(), span: 4, off: true },
  agenda: { name: 'Calendar', html: () => dayHtml(), span: 4, off: true },
  priorities: { name: 'Priorities', html: () => prioritiesHtml(), span: 4, off: true },
  habits: { name: 'Habits & focus', html: () => habitsHtml(), span: 4, off: true },
  spotify: { name: 'Now playing', html: () => spotifyHtml(), span: 4, off: true }
};
const LAYOUT_V = 3;   // 1.12: new default order; older saved layouts start fresh
const DEFAULT_LAYOUT = Object.entries(WIDGETS).map(([id, w]) => ({ id, span: w.span, hidden: !!w.off }));
function homeLayout() {
  const P = D.local.prefs || {};
  const saved = (P.layoutV === LAYOUT_V ? P.home || [] : []).filter((w) => WIDGETS[w.id]);
  const known = new Set(saved.map((w) => w.id));
  if (!saved.length) return DEFAULT_LAYOUT.slice();
  // A panel added in an update goes after the panel it follows by default.
  const out = saved.slice();
  DEFAULT_LAYOUT.forEach((w, i) => { if (known.has(w.id)) return; const prev = DEFAULT_LAYOUT.slice(0, i).reverse().find((x) => out.some((y) => y.id === x.id)); const at = prev ? out.findIndex((y) => y.id === prev.id) + 1 : out.length; out.splice(at, 0, { ...w }); });
  return out;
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
// Kept for callers; layout is handled by CSS rows.
function packGrid() {
  // Panels now sit in aligned rows (CSS grid, each row as tall as its tallest panel), so nothing to pack.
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
  const g = {};
  // Returns per theme = £ change ÷ £ starting value of the holdings that have prices (bundled holdings included).
  const add = (theme, value, h) => {
    const t = g[theme] = g[theme] || { name: theme, value: 0, n: 0, pv: { d1: [0, 0], m1: [0, 0], y1: [0, 0] } };
    t.value += value; t.n += 1;
    for (const k of ['d1', 'm1', 'y1']) { const r = h && h[k]; if (!r || r.abs == null) continue; const start = r.pct != null && Math.abs(r.pct) > 1e-9 ? r.abs / (r.pct / 100) : value - r.abs; if (start > 0) { t.pv[k][0] += r.abs; t.pv[k][1] += start; } }
  };
  for (const p of pos) add(themeOf(p), p.value, perfOf(p));
  // Crypto balances without a holdings feed (SnapTrade crypto like Coinbase is already in the holdings)
  if (includeCrypto) for (const a of accounts().filter((x) => x.cat === 'Crypto' && !x.snap && Number(x.bal) > 0)) add('Crypto', Number(a.bal), null);
  const total = Object.values(g).reduce((s, x) => s + x.value, 0);
  return Object.values(g).map((x) => ({ ...x, weight: total ? x.value / total * 100 : 0, d1: x.pv.d1[1] ? x.pv.d1[0] / x.pv.d1[1] * 100 : null, m1: x.pv.m1[1] ? x.pv.m1[0] / x.pv.m1[1] * 100 : null, y1: x.pv.y1[1] ? x.pv.y1[0] / x.pv.y1[1] * 100 : null, d1Abs: x.pv.d1[1] ? x.pv.d1[0] : null })).sort((a, b) => b.value - a.value);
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
      <span class="row g12 mono" style="font-size:12px"><span class="muted">Today</span>${x.d1Abs != null ? `<span class="${chgCls(x.d1Abs)}">${sgn(x.d1Abs)}</span> ` : ''}${v(x.d1)}<span class="muted">1M</span>${v(x.m1)}<span class="muted">1Y</span>${v(x.y1)}</span>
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
// PDF statement: the main process reads it; we show what was found and save only after you confirm.
// A combined statement (Nutmeg's ISA + Lifetime ISA in one PDF) is split by account and each part goes to its own row.
const WRAP_RE = { lisa: /lifetime|\blisa\b/i, jisa: /junior/i, isa: /\bisa\b|stocks/i, pension: /sipp|pension/i, gia: /general|\bgia\b|invest(ment)? account/i };
function accountForSection(kind, provider) {
  const man = (D.local.manual || []).filter((a, i, arr) => arr.findIndex((x) => x.id === a.id) === i && !a.excludeNW);
  const txt = (a) => `${a.name} ${a.type}`;
  const fits = (a) => kind === 'isa' ? WRAP_RE.isa.test(txt(a)) && !WRAP_RE.lisa.test(txt(a)) && !WRAP_RE.jisa.test(txt(a)) : WRAP_RE[kind] && WRAP_RE[kind].test(txt(a));
  const p = String(provider || '').split(/\s+/)[0].toLowerCase();
  return man.find((a) => fits(a) && p && txt(a).toLowerCase().includes(p)) || null;
}
function statementPatch(a, s, file, patch) {
  const imp = (patch.imports || D.local.imports || {})[a.id]; const csvBacked = imp && imp.kind === 't212';
  const payments = (s.rows || []).filter((x) => x.kind !== 'other');
  const statements = patch.statements || { ...(D.local.statements || {}) };
  const prevSt = statements[a.id];
  // Sold positions (realised profit) add up across every statement imported; open holdings come from the latest one.
  const ck = (x) => `${x.isin || x.name}|${x.at}|${x.qty}|${x.result}`; const closed = new Map(((prevSt && prevSt.closed) || []).map((x) => [ck(x), x])); for (const x of s.closed || []) closed.set(ck(x), x);
  if (!prevSt || !prevSt.at || (s.date || 0) >= prevSt.at) statements[a.id] = { at: s.date, value: s.value, cash: s.cash, holdings: s.holdings, provider: s.provider, file, read: Date.now(), section: s.label || null, closed: [...closed.values()] };
  else statements[a.id] = { ...prevSt, closed: [...closed.values()] };
  patch.statements = statements;
  if (!csvBacked && payments.length) {
    const imports = patch.imports || { ...(D.local.imports || {}) };
    const prev = imports[a.id] && imports[a.id].rows ? imports[a.id] : { rows: [], files: [] };
    const key = (x) => `${x.at}|${x.amt}|${x.desc}`; const m = new Map(prev.rows.map((x) => [key(x), x]));
    for (const x of payments) if (!m.has(key(x))) m.set(key(x), x);
    imports[a.id] = { rows: [...m.values()].sort((x, y) => x.at - y.at), files: Array.from(new Set([...(prev.files || []), file])).slice(-12), at: Date.now() };
    patch.imports = imports;
  }
  let moved = false;
  if (!csvBacked && s.value != null && s.date && (!a.updated || s.date >= a.updated - 864e5)) {
    patch.manual = (patch.manual || D.local.manual || []).map((x) => x.id === a.id ? { ...x, bal: Math.round(s.value * 100) / 100, updated: s.date, confirmed: Date.now() } : x); moved = true;
  }
  return { moved, payments: payments.length, csvBacked };
}
async function importPdf(id, file) {
  const a = (D.local.manual || []).find((x) => x.id === id); if (!a) return;
  if (file.size > 30e6) { toast('That PDF is too large'); return; }
  toast('Reading ' + file.name + '…');
  const r = await window.yash.importPdf(id, await file.arrayBuffer(), file.name);
  if (!r.ok) { toast('Import failed: ' + r.error); return; }
  const s = r.data; const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const holdTxt = (h) => (h.length ? h.length + ' — ' + h.slice(0, 3).map((x) => `${x.name} ${gbp(x.value)}`).join(', ') + (h.length > 3 ? '…' : '') : 'none listed');
  const patch = {};
  if (s.sections && s.sections.length >= 2) {
    const provider = s.provider || a.name;
    const plan = s.sections.map((sec) => ({ sec, acct: accountForSection(sec.kind, provider) }));
    const lines = [`${file.name} covers ${s.sections.length} accounts · statement date ${s.date ? day(s.date) : 'not found'}`, ''];
    for (const { sec, acct } of plan) lines.push(`${sec.label} → ${acct ? `${acct.name} · ${acct.type}` : 'no matching account (skipped)'}`, `   Value: ${sec.value != null ? gbp(sec.value, 2) : 'not found'}${sec.cash != null ? ` (cash ${gbp(sec.cash, 2)})` : ''}`, `   Holdings: ${holdTxt(sec.holdings)}`, `   Payments, bonus and fees: ${sec.rows.length}`, '');
    const sum = plan.reduce((t, x) => t + (x.sec.value || 0), 0); lines.push(`Together: ${gbp(sum, 2)}. Update these accounts?`);
    if (!plan.some((x) => x.acct)) { alert(lines.join('\n') + '\n\nAdd the matching accounts (e.g. Nutmeg · Stocks & Shares ISA and Nutmeg · Lifetime ISA) in Settings → Accounts first.'); return; }
    if (!confirm(lines.join('\n'))) return;
    const done = [];
    for (const { sec, acct } of plan) { if (!acct) continue; const res = statementPatch(acct, { ...sec, date: s.date, provider: s.provider }, file.name, patch); done.push(`${acct.type} ${res.moved ? gbp(sec.value) : 'saved'}`); }
    await saveLocal(patch); toast(`${file.name}: ${done.join(' · ')}`); render(); refreshStatementPrices(); return;
  }
  const imp = (D.local.imports || {})[id]; const csvBacked = imp && imp.kind === 't212';
  const payments = (s.rows || []).filter((x) => x.kind !== 'other');
  const lines = [`${file.name}${s.provider ? ' · ' + s.provider : ''}`, `Statement date: ${s.date ? day(s.date) : 'not found'}`, `Value: ${s.value != null ? gbp(s.value, 2) : 'not found'}${s.cash != null ? ` (cash ${gbp(s.cash, 2)})` : ''}`,
    `Holdings: ${holdTxt(s.holdings)}`, `Payments, bonus, dividends and fees: ${payments.length}`, '',
    csvBacked ? 'This account already uses your Trading 212 CSV for its value and gains, so the PDF is kept as a check against it.' : `Update ${a.name} · ${a.type} with this statement?`];
  if (!confirm(lines.join('\n'))) return;
  const res = statementPatch(a, s, file.name, patch);
  await saveLocal(patch);
  toast(res.moved ? `${a.name} · ${a.type} set to ${gbp(s.value)} as at ${day(s.date)}${res.payments ? ` · ${res.payments} payments added` : ''}` : res.csvBacked ? 'Statement saved as a check against your CSV' : s.date && a.updated && s.date < a.updated ? 'Older than the balance you already have — payments added, balance unchanged' : 'Statement saved');
  render(); refreshStatementPrices();
}
// CSV imports for accounts with no API: one row per account, with what has been imported.
// Accounts whose value comes from a Trading 212 CSV (spreadsheet) export, not a typed balance.
const importManaged = (a) => a.id === 't212sipp' || a.id === 't212sipp-mum' || ((D.local.imports || {})[a.id] || {}).kind === 't212' || (/^trading ?212$/i.test(a.name || '') && /sipp/i.test(a.type || ''));
const ownSippMissing = () => !(D.local.manual || []).some((a) => a.cat === 'Pension' && /sipp|pension/i.test(`${a.name} ${a.type}`) && !/mum/i.test(`${a.name} ${a.type}`) && !a.excludeNW);
function importsCard() {
  const seen = new Set(); const list = (D.local.manual || []).filter((a) => /Investments|Pension/.test(a.cat || '') && !seen.has(a.id) && seen.add(a.id));
  const missing = ownSippMissing() || !(D.local.manual || []).some((a) => a.id === 't212sipp-mum');
  if (!list.length && !missing) return '';
  const imps = D.local.imports || {};
  const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (a) => {
    const imp = imps[a.id]; const live = (D.cache.accounts || []).find((x) => x.csv === a.id);
    let status = 'Nothing imported yet';
    if (imp && imp.kind === 't212') { const last = Math.max(0, ...[...imp.fills, ...imp.deposits].map((x) => x.at)); status = `${imp.fills.length} trades · ${imp.deposits.length} payments in or out · ${imp.dividends.length} dividends · up to ${last ? day(last) : '—'}${live ? ` · ${(D.cache.positions || []).filter((p) => p.acct === live.id).length} holdings worth ${gbp(live.invested)} + ${gbp(live.cash)} cash` : ''}${live && live.unpriced && live.unpriced.length ? ` · waiting for prices: ${esc(live.unpriced.slice(0, 3).join(', '))}` : ''}`; }
    else if (imp && imp.rows && imp.rows.length) { const t = importTotals(imp); status = `${imp.rows.length} statement rows · paid in ${gbp(t.net)}${t.bonus ? ' · bonus ' + gbp(t.bonus) : ''} · up to ${day(t.last)}`; }
    const st = (D.local.statements || {})[a.id];
    if (st) status += `${imp ? '<br>' : ''}PDF statement ${st.at ? day(st.at) : ''}: ${st.value != null ? gbp(st.value) : 'no total found'}${st.cash != null ? ` incl. ${gbp(st.cash)} cash` : ''}${st.holdings && st.holdings.length ? ` · ${st.holdings.length} holdings (${esc(st.holdings.slice().sort((x, y) => y.value - x.value).slice(0, 3).map((h) => h.name).join(', '))}${st.holdings.length > 3 ? '…' : ''})` : ''}`;
    if (st && !imp) status = status.replace('Nothing imported yet', '');
    return `<div class="improw" id="imp-${esc(a.id)}">${logo(a, 32)}<div class="col" style="flex:1;min-width:0"><b class="row g8">${esc(a.name)} · ${esc(a.type)}${importManaged(a) ? '<span class="srcbadge">Updated from spreadsheet</span>' : imp || st ? '<span class="srcbadge alt">Statements + balance</span>' : ''}</b>${a.excludeNW ? '<span class="smuted">Family — shown on its own, not counted in your net worth</span>' : ''}<span class="smuted">${status}</span></div>
      <div class="row g8"><button class="btn sm primary" data-act="importCsv" data-arg="${esc(a.id)}">${imp || st ? 'Add a newer CSV or PDF' : 'Import CSV or PDF'}</button>${imp || st ? `<button class="btn sm" data-act="removeImport" data-arg="${esc(a.id)}" title="Deletes the imported trades and statements for this account (the account itself stays)">Clear imports</button>` : ''}</div></div>`;
  };
  return `<section class="card col g12" id="importsCard"><div class="row between"><span class="lbl">Updated from spreadsheets · CSV and PDF imports</span>${missing ? `<button class="btn sm primary" data-act="restoreAccounts">${ownSippMissing() ? 'Restore Trading 212 SIPP' : 'Restore Mum\'s SIPP'}</button>` : ''}</div>${missing && ownSippMissing() ? '<div class="warnbox">Your Trading 212 SIPP row is missing. Restore it — anything you imported before comes back with it.</div>' : ''}${list.map(row).join('')}
    <div class="help"><b>Trading 212 SIPP (yours and Mum's):</b> in Trading 212 switch to that account, open History, tap Export, pick the whole period since it opened and import the CSV on its row. Its holdings, gains and dividends then work like your other Trading 212 accounts. Export again whenever you like — rows already imported are only counted once. A <b>PDF statement</b> also works: it updates the balance, holdings and payments in, but only the CSV gives full gains over time.<br><b>Nutmeg ISA and Lifetime ISA:</b> import a statement PDF (or a CSV of transactions) on the matching row. The value on the statement updates the balance, and the payments in and the Lifetime ISA bonus are used to work out your real gain. PDFs are read on this computer only.</div></section>`;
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

// ---------- One line per holding, across accounts ----------
// The same share in several accounts (Rolls-Royce in your ISA and an Invest account) is one holding:
// values add up, and its % change is the combined £ change over the combined starting value.
const holdKey = (p) => String(p.isin || p.ysym || p.ticker || p.name || '').toUpperCase();
const isCryptoPos = (p) => p.kind === 'crypto' || /-(USD|GBP|EUR|USDT)$/.test(p.ysym || '') || themeOf(p) === 'Crypto';
function combinePer(items) {   // items: [{per: {k: {abs, pct}}, value}]
  const out = {};
  for (const k of ['d1', 'w1', 'm1', 'ytd', 'y1', 'all']) {
    let abs = 0, start = 0, any = false;
    for (const it of items) { const r = it.per && it.per[k]; if (!r || r.abs == null) continue; any = true; abs += r.abs; start += r.pct != null && Math.abs(r.pct) > 1e-9 ? r.abs / (r.pct / 100) : (it.value || 0) - r.abs; }
    if (any) out[k] = { abs, pct: start > 0 ? abs / start * 100 : null };
  }
  return out;
}
function mergeHoldings(list) {
  const m = new Map();
  for (const p of list) { const k = holdKey(p); const x = m.get(k) || { ...p, acct: 'all', ticker: k, qty: 0, value: 0, cost: 0, pl: 0, parts: [] }; x.qty += p.qty || 0; x.value += p.value || 0; x.cost += p.cost || 0; x.pl += p.pl || 0; x.parts.push(p); m.set(k, x); }
  return [...m.values()].map((x) => (x.parts.length === 1 ? x.parts[0] : { ...x, acctLabel: `${x.parts.length} accounts`, name: x.parts[0].name, ticker0: x.parts[0].ticker }));
}
function perfOf(p) {
  const P = D.cache.perf || {}; const hp = P.familyHoldings ? { ...(P.holdings || {}), ...P.familyHoldings } : (P.holdings || {});
  return p.parts ? combinePer(p.parts.map((q) => ({ per: hp[q.acct + '|' + q.ticker] || priceReturns(q), value: q.value }))) : (hp[p.acct + '|' + p.ticker] || priceReturns(p));
}
// Price-only returns over each period (from the daily closes and today's quote) — for holdings with no trade history,
// such as those read from a PDF statement. Same period starts as the account figures.
function priceReturns(p) {
  if (!p || !p.ysym) return null;
  const bars = ((D.cache.prices || {})[p.ysym] || {}).bars; const q = (D.cache.quotes || {})[p.ysym];
  if (!bars || bars.length < 5) return null;
  const now = Date.now(); const last = q && q.price ? q.price : bars[bars.length - 1].c;
  const at = (t) => { let c = null; for (const b of bars) { if (b.t < t) c = b.c; else break; } return c; };
  const S = periodStartsUI(now); const out = {};
  for (const [k, t] of Object.entries(S)) { let base = k === 'd1' && q && q.prev ? q.prev * PJ_unit(q.prev, last) : at(t); if (base && last) { base *= PJ_unit(base, last); out[k] = { pct: (last / base - 1) * 100, abs: p.value ? p.value * (1 - base / last) : null }; } }
  return out;
}
function periodStartsUI(now) {
  const d = new Date(now); const mid = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); const wd = d.getDay();
  return { d1: wd === 6 ? mid - 864e5 : wd === 0 ? mid - 2 * 864e5 : mid, w1: now - 7 * 864e5, m1: now - 30 * 864e5, ytd: new Date(d.getFullYear(), 0, 1).getTime(), y1: now - 365 * 864e5 };
}
const HSORT = [['value', 'Value'], ['name', 'Name'], ['d1', 'Today %'], ['w1', '1 week %'], ['m1', '1 month %'], ['ytd', 'YTD %'], ['y1', '1 year %'], ['plAbs', 'Total return £'], ['plPct', 'Total return %']];
function hsortState() { const p = (D.local.prefs || {}).hsort; return p && HSORT.some(([k]) => k === p.k) ? p : { k: 'value', dir: -1 }; }
function holdingMetric(p, k, hp) {
  if (k === 'value') return p.value;
  if (k === 'name') return String(p.name || '').toLowerCase();
  if (k === 'plAbs') return p.pl || 0;
  if (k === 'plPct') return p.cost ? p.pl / p.cost * 100 : null;
  const h = perfOf(p);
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
// Second line under a holding's name: ticker and size, or where it came from, and whose it is.
function holdSub(p) {
  const parts = p.parts || [p];
  const owners = Array.from(new Set(parts.map((q) => q.owner).filter(Boolean)));
  const stmt = parts.filter((q) => q.fromStatement);
  const live = parts.filter((q) => !q.fromStatement);
  const qty = live.reduce((s, q) => s + (q.qty || 0), 0);
  const bits = [];
  if (live.length) bits.push(`${esc(p.ysym || live[0].ysym || live[0].ticker || '')}${qty ? ' · ' + qty.toLocaleString('en-GB', { maximumFractionDigits: 6 }) + ' ' + (p.kind === 'crypto' ? 'units' : 'shares') : ''}`);
  if (stmt.length) bits.push(`statement ${new Date(Math.max(...stmt.map((q) => q.fromStatement || 0))).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`);
  return bits.join(' + ') + owners.map((o) => ` <span class="ownchip fam">${esc(o)}</span>`).join('');
}
// Today's profit or loss: £ and %.
function dayCell(h) {
  const d = h && h.d1; if (!d || d.abs == null) return '<span class="muted">—</span>';
  return `<div class="${chgCls(d.abs)}">${sgn(d.abs)}</div>${d.pct != null && isFinite(d.pct) ? `<div style="font-size:11px;opacity:.8" class="${chgCls(d.abs)}">${pct(d.pct)}</div>` : ''}`;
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
    ${pos.map((p) => { const h = perfOf(p); return `<tr><td><div class="row g12">${holdingLogo(p)}<div class="col" style="min-width:0"><span class="t">${esc(p.name)}</span><span class="mono muted" style="font-size:11px">${holdSub(p)}</span></div></div></td>${showAcct ? `<td class="muted" style="font-size:13px">${esc(p.acctLabel || '')}</td>` : ''}<td><label class="sr" for="th_${esc(holdingId(p))}_${esc(p.acct)}">Theme for ${esc(p.name)}</label><select class="themesel" id="th_${esc(holdingId(p))}_${esc(p.acct)}" data-themekey="${esc(holdingId(p))}" style="--tc:${themeColour(themeOf(p))}">${themeList().map((t) => `<option ${t === themeOf(p) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td><td class="mono r">${gbp(p.value, 2)}</td><td class="mono r">${tot ? (p.value / tot * 100).toFixed(1) + '%' : '—'}</td><td class="mono r">${dayCell(h)}</td><td class="mono r">${pc(h, 'm1')}</td><td class="mono r">${pc(h, 'ytd')}</td><td class="mono r">${pc(h, 'y1')}</td><td class="mono r ${p.cost ? (p.pl >= 0 ? 'pos' : 'neg') : 'muted'}">${p.cost ? `<div>${p.pl >= 0 ? '+' : ''}${gbp(p.pl, 2)}</div><div style="font-size:11px;opacity:.8">${pct(p.pl / p.cost * 100)}</div>` : '—'}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="${showAcct ? 3 : 2}" class="muted" style="font-size:12px">${pos.length} of ${acctPos.length} shown</td><td class="mono r">${gbp(pos.reduce((t, p) => t + p.value, 0), 2)}</td><td class="mono r muted">${tot ? (pos.reduce((t, p) => t + p.value, 0) / tot * 100).toFixed(1) + '%' : ''}</td><td colspan="5"></td></tr></tfoot></table>`;
}
// Accounts with no live feed (Nutmeg, or a SIPP with only a PDF) contribute their holdings from the latest imported statement.
function statementAccounts(list) {
  const sts = D.local.statements || {}; const live = D.cache.accounts || [];
  return list.filter((a) => !a.live && AUM_CATS.includes(a.cat) && sts[a.id] && (sts[a.id].holdings || []).length && !live.some((x) => x.csv === a.id));
}
// Words that are never a holding (a statement read by an older version could take a trading-session column for a name).
const NOT_HOLDING = /^(regular hours?|pre-?market|after-?hours|post-?market|extended hours|overnight|market|limit|buy|sell)$/i;
async function refreshStatementPrices() { try { const r = await window.yash.resolveStatements(); if (r.ok) { const st = await window.yash.getState(); if (st.ok) { D = st.data; render(); } } } catch (e) { /* offline */ } }
function statementNeedsReimport(a) { const st = (D.local.statements || {})[a.id]; return !!(st && (st.holdings || []).some((h) => NOT_HOLDING.test(String(h.name || '').trim()))); }
// Holdings from a PDF statement, valued at live prices when the listing is known: quantity × today's price.
function statementPositions(a) {
  const st = (D.local.statements || {})[a.id]; if (!st) return [];
  const label = `${a.name} · ${a.type}`; const M = D.cache.symMap || {}; const Q = D.cache.quotes || {};
  const realised = {}; for (const c of st.closed || []) { const k = c.isin || c.name; realised[k] = (realised[k] || 0) + (Number(c.result) || 0); }
  return (st.holdings || []).filter((h) => (h.value > 0 || h.qty > 0) && !NOT_HOLDING.test(String(h.name || '').trim())).map((h) => {
    const ysym = ((M[h.isin] || M[h.ticker] || {}).sym) || '';
    const q = ysym && Q[ysym]; let value = h.value, live = false, d1 = null;
    if (q && q.price && h.qty) {
      const per = perOf(q.currency); const lv = per ? h.qty * q.price / per : null;
      if (lv && (!(h.value > 0) || (lv / h.value > 0.4 && lv / h.value < 2.5))) { value = Math.round(lv * 100) / 100; live = true; if (q.prev) d1 = value * (1 - q.prev * PJ_unit(q.prev, q.price) / q.price); }
    }
    const cost = h.cost != null ? h.cost : null;
    return { acct: 'stmt:' + a.id, acctLabel: label, name: (M[h.isin] || M[h.ticker] || {}).name || h.longName || h.name, isin: h.isin || '', ticker: h.ticker || h.isin || h.name, ysym, qty: h.qty || 0, value: value || 0, cost: cost || 0, costKnown: cost != null,
      pl: cost != null ? value - cost : 0, d1, live, firstAt: h.firstAt && isFinite(h.firstAt) ? h.firstAt : null, avgPrice: h.avgPrice || null, realised: realised[h.isin || h.name] || 0, lots: h.lots || 0,
      kind: FUND_RE.test(h.longName || h.name) || /ETF|FUND/i.test((M[h.isin] || {}).type || '') ? 'etf' : 'stock', fromStatement: st.at, owner: a.excludeNW ? (a.owner || 'Family') : '' };
  });
}
// Yahoo sometimes quotes the previous close of a UK share in pounds and the price in pence (or the reverse).
function PJ_unit(prev, price) { const r = prev / price; return r > 50 ? 0.01 : r < 0.02 ? 100 : 1; }
function investmentsHtml() {
  const t = totals();
  const inv = t.acc.filter(isInv);
  // Your accounts from statements (Nutmeg ISA, Lifetime ISA…), and family accounts (Mum's SIPP) shown separately.
  const stAcc = statementAccounts(t.acc).map((a) => ({ ...a, id: 'stmt:' + a.id, stmtOf: a.id }));
  const famLive = t.family.filter(isInv);
  const famSt = statementAccounts(t.family).map((a) => ({ ...a, id: 'stmt:' + a.id, stmtOf: a.id }));
  const fam = [...famLive, ...famSt];
  const chips = [...inv, ...stAcc];
  const ids = new Set([...chips, ...fam].map((a) => a.id));
  const sel = UI.hacct && (ids.has(UI.hacct) || (UI.hacct === 'allfam' && fam.length)) ? UI.hacct : 'all';
  const mine = [...(D.cache.positions || []).filter((p) => !String(p.acct).startsWith('csv:') || inv.some((a) => a.id === p.acct)), ...stAcc.flatMap((a) => statementPositions({ ...a, id: a.stmtOf }))];
  const famPos = [...(D.cache.familyPositions || []).map((p) => ({ ...p, owner: (t.family.find((a) => a.id === p.acct) || {}).owner || 'Family' })), ...famSt.flatMap((a) => statementPositions({ ...a, id: a.stmtOf }))];
  const all = sel === 'allfam' ? [...mine, ...famPos] : sel === 'all' ? mine : [...mine, ...famPos].filter((p) => p.acct === sel);
  const merge = (sel === 'all' || sel === 'allfam') && UI.hmerge !== false;
  const acctPos = merge ? mergeHoldings(all) : all;
  const st = hsortState();
  if (!inv.length) return `<section class="card col g12"><span class="lbl">Investments</span><p class="empty" style="margin:0">Connect Trading 212 (each account has its own API key) and your other brokers — Hargreaves Lansdown, Robinhood, Coinbase — in Settings → Connections.</p><button class="btn primary" data-act="settingsTab" data-arg="connections" style="align-self:flex-start">Open Settings</button></section>`;
  const selA = [...chips, ...fam].find((a) => a.id === sel);
  const multi = sel === 'all' || sel === 'allfam';
  const sumBal = (l) => l.reduce((s, a) => s + (Number(a.bal) || 0), 0);
  const chip = (a, extra = '') => `<button class="tabchip ${sel === a.id ? 'on' : ''}" data-act="hacct" data-arg="${esc(a.id)}">${logo(a, 20)}${esc(acctShort(a))}${extra} <span class="mono muted">${gbp(a.bal)}</span></button>`;
  const perfCard = (() => {
    if (sel === 'allfam') return `<section class="card col g12"><span class="lbl">Performance</span><span class="help">Each owner's gains are shown separately: yours under <b>All accounts</b>, Mum's under her SIPP. Here you see every holding together — ${gbp(sumBal(inv) + sumBal(stAcc) + sumBal(fam))} across ${chips.length + fam.length} accounts.</span></section>`;
    if (selA && selA.stmtOf) { const imp = (D.local.imports || {})[selA.stmtOf]; const st = (D.local.statements || {})[selA.stmtOf]; const base = (D.local.manual || []).find((x) => x.id === selA.stmtOf); return `<section class="card col g12"><span class="lbl">${esc(acctShort(selA))} · from your statement of ${st && st.at ? new Date(st.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span>${imp && imp.rows && imp.rows.length && base ? importGains(base, imp) : '<span class="help">Holdings come from your imported statement. Import statements with the payments in to see the gain.</span>'}<span class="help">No daily price feed for this account, so “Today” and period returns show “—”. Its value updates when you import a newer statement.</span></section>`; }
    return `<section class="card col g12"><span class="lbl">Performance vs S&amp;P 500${selA ? ' · ' + esc(acctShort(selA)) : ' · your accounts'}</span>${D.cache.perf ? perfTable(sel === 'all' ? 'all' : sel, sel === 'all' ? inv : [selA]) : '<span class="empty">Performance appears after the first price sync (a minute or two after connecting).</span>'}</section>`;
  })();
  const snapOn = inv.some((a) => a.snap);
  return `${snapOn ? `<div class="row between wrap g8"><span class="smuted">HL, Robinhood and other SnapTrade brokers update once a day${(D.cache.status || {}).snaptrade ? ' · ' + esc(D.cache.status.snaptrade.info) : ''}</span><button class="btn sm" data-act="refreshBrokers">Refresh broker data</button></div>` : ''}${chips.length + fam.length > 1 ? `<div class="row g8 wrap"><button class="tabchip ${sel === 'all' ? 'on' : ''}" data-act="hacct" data-arg="all" style="padding:0 14px" title="Your accounts only — the same as your net worth">All your accounts <span class="mono muted">${gbp(sumBal(inv) + sumBal(stAcc))}</span></button>${fam.length ? `<button class="tabchip ${sel === 'allfam' ? 'on' : ''}" data-act="hacct" data-arg="allfam" style="padding:0 14px" title="Your accounts and Mum's together (AUM)">Everything incl. Mum's <span class="mono muted">${gbp(sumBal(inv) + sumBal(stAcc) + sumBal(fam))}</span></button>` : ''}${inv.map((a) => chip(a)).join('')}${stAcc.map((a) => chip(a, ' <span class="srcbadge alt">statement</span>')).join('')}${fam.map((a) => chip(a, ` <span class="ownchip fam">${esc(a.owner || 'Family')}</span>`)).join('')}</div>` : ''}
    ${perfCard}
    ${themesSection(acctPos, multi)}
    ${sel === 'all' ? perfChart('all') : ''}
    <section class="card col g12" style="overflow-x:auto"><div class="row between wrap g8"><span class="lbl">Holdings · ${acctPos.length}${UI.theme ? ' · ' + esc(UI.theme) : ''}</span>${PARQET}</div>
      <div class="htools"><label class="sr" for="hq">Search holdings</label><input type="search" id="hq" placeholder="Search name, ticker, account or theme" value="${esc(UI.hq || '')}">
        <label class="sr" for="hsortSel">Sort by</label><select id="hsortSel" data-hsort="1">${HSORT.map(([k, l]) => `<option value="${k}" ${st.k === k ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
        <button class="btn sm" data-act="hdir" title="Switch order" aria-label="Order: ${st.dir < 0 ? 'high to low' : 'low to high'}">${st.dir < 0 ? 'High → low' : 'Low → high'}</button>
        <div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['up', 'In profit'], ['down', 'In loss'], ['today', 'Moving ±1% today']].map(([k, l]) => `<button class="${(UI.hshow || 'all') === k ? 'on' : ''}" data-act="hshow" data-arg="${k}">${l}</button>`).join('')}</div></div>
      ${multi ? `<label class="row g8" style="font-size:13px;color:var(--soft)"><input type="checkbox" data-act="hmerge" ${merge ? 'checked' : ''}> Combine the same holding across accounts (values and % changes are added up properly)</label>` : ''}
      <div id="htable">${holdingsTable(acctPos, multi)}</div></section>
    ${(() => { const rec = (D.cache.recent || []).filter((x) => multi || x.acct === sel).slice(0, 25); return rec.length ? `<section class="card col g12" style="overflow-x:auto"><div class="row between wrap g8"><span class="lbl">Recent trades · ${rec.length}</span><span class="smuted">"Since" = price change since the trade</span></div><table class="t" style="min-width:720px"><thead><tr><th scope="col">Holding</th><th scope="col"></th><th scope="col" class="r">Amount</th><th scope="col" class="r">Since</th></tr></thead><tbody>${rec.map((x) => tradeRow(x, false)).join('')}</tbody></table></section>` : ''; })()}
    ${(() => { const missing = [...t.acc, ...t.family].filter((a) => !a.live && AUM_CATS.includes(a.cat) && a.cat !== 'Leveraged' && !(D.cache.accounts || []).some((x) => x.csv === a.id) && !statementAccounts([a]).length); return missing.length ? `<div class="help">Not itemised yet (balance only): ${missing.map((a) => esc(a.name + ' · ' + a.type)).join(', ')}. Import a CSV or PDF statement for them in Settings → Accounts and their holdings appear here.</div>` : ''; })()}`;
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

function investedBrokers() { const b = Array.from(new Set(totals().acc.filter(isInv).map((a) => a.t212 ? 'Trading 212' : a.name))); return b.length > 2 ? b.length + ' brokers' : b.join(' + ') || 'investments'; }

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
  // One row per holding across accounts.
  { const m = new Map(); for (const x of rows) { const k = holdKey(x.pos); const y = m.get(k); if (!y) { m.set(k, { ...x, items: [{ per: { [P]: x.r }, value: x.pos.value }] }); continue; } y.items.push({ per: { [P]: x.r }, value: x.pos.value }); y.acct = null; y.multi = (y.multi || 1) + 1; y.c = { ...y.c, held: y.c.held || x.c.held }; }
    rows.length = 0; for (const y of m.values()) { const r = y.items.length > 1 ? combinePer(y.items)[P] : y.r; rows.push({ ...y, r, pos: y.items.length > 1 ? { ...y.pos, value: y.items.reduce((s, i) => s + (i.value || 0), 0) } : y.pos, vs: r && r.pct != null && bret != null ? r.pct - bret : null }); } }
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
  const accts = totals().acc.filter(isInv).map((a) => ({ a, r: (perf.groups[a.id] || {})[P] })).filter((x) => x.r);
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
      <div class="arow head"><span class="lbl">Account</span><span class="lbl" style="text-align:right">Balance</span><span class="lbl">1D</span><span class="lbl">1W</span><span class="lbl">1M</span><span class="lbl">1Y</span><span></span></div>${l.map(acctRow).join('')}</section>`).join('') + `${t.family.length ? `<section class="card col" style="padding:18px 20px"><div class="row between" style="padding:0 6px 10px"><span class="lbl">Family · not in your net worth</span><span class="mono" style="font-size:14px">${gbp(t.family.reduce((s, a) => s + Number(a.bal || 0), 0))}</span></div><div class="arow head"><span class="lbl">Account</span><span class="lbl" style="text-align:right">Balance</span><span class="lbl">1D</span><span class="lbl">1W</span><span class="lbl">1M</span><span class="lbl">1Y</span><span></span></div>${t.family.map(acctRow).join('')}</section>` : ''}${importsCard()}<div class="help">Trading 212 and broker accounts show investment gains (from your trades); other accounts show balance change. Click an account for its full history and holdings. Manual balances are edited in <button class="linkbtn" data-act="settingsTab" data-arg="accounts" style="font-size:12px">Settings → Accounts</button>.</div>`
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
  const pos = [...(D.cache.positions || []), ...(D.cache.familyPositions || [])].filter((p) => p.acct === a.id);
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
function look() { const P = D.local.prefs || {}; const L = P.look || {}; return { accent: 'Terminal', back: 'Black', density: 'comfortable', scale: 100, corners: 'square', ...L, privacy: P.layoutV === LAYOUT_V && !!L.privacy }; }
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
    <div class="grid2">${list.map((a) => `<div class="t212acct conn" data-t212="${esc(a.id)}"><div class="field"><label for="t212l_${esc(a.id)}">Account name</label><input type="text" id="t212l_${esc(a.id)}" data-t212label="1" value="${esc(a.label)}"></div><div class="field"><label for="t212o_${esc(a.id)}">Whose account? <span class="smuted">(leave blank if it's yours — a name like “Dad” makes it a managed account on the AUM tab, kept out of your net worth)</span></label><input type="text" id="t212o_${esc(a.id)}" data-t212owner="1" value="${esc(a.owner || '')}" placeholder="Yours"></div>${sec('t212Key:' + a.id, 'API key')}${sec('t212Secret:' + a.id, 'API secret')}
      <div class="row g8 wrap"><button class="btn primary" data-act="saveT212" data-arg="${esc(a.id)}">Save &amp; test</button>${D.secrets['t212Key:' + a.id] ? `<button class="btn danger" data-act="disconnect" data-arg="t212:${esc(a.id)}">Disconnect</button>` : ''}<button class="btn" data-act="removeT212" data-arg="${esc(a.id)}">Remove</button></div>${statusLine(['t212:' + a.id])}</div>`).join('')}</div>
    <details class="help"><summary style="cursor:pointer">How to get these</summary><ol><li>In the Trading 212 app, switch to the account (your Stocks ISA, or one of your Invest accounts).</li><li>Settings → <b>API (Beta)</b> → Generate API key. Tick only the read permissions (account data, portfolio, history) — leave orders off.</li><li>Paste that key and secret into the matching block here, then Save &amp; test.</li><li>Repeat for each account. Every account has its own key.</li></ol>The API doesn't cover CFD accounts — enter CFD equity and exposure under Settings → Accounts.</details></section>`;
}

function accountsHtml() {
  const al = D.local.allowances || {};
  return `${importsCard()}<div class="help"><b>Rows marked “Updated from spreadsheet”</b> (your Trading 212 SIPP and Mum's) take their value from the Trading 212 CSV you import above — there's nothing to type for them. Everything else below is a balance you enter by hand. Banks and cards (HSBC, Chase, Amex) connect automatically under Connections → Banks &amp; cards, and Hargreaves Lansdown and Robinhood under Connections → Brokers. Once connected, the matching row below is ignored so nothing is counted twice. Keep typing balances here only for providers with no connection — Nutmeg ISA and Lifetime ISA, your Trading 212 CFD account and the Crypto.com App. Credit cards go in as negative numbers.</div>
  <section class="card col g12"><table class="t"><thead><tr><th scope="col"></th><th scope="col">Account</th><th scope="col">Type</th><th scope="col">Logo website</th><th scope="col" class="r">Balance (£)</th><th scope="col" class="r">Interest % / CFD notional</th><th scope="col"></th></tr></thead><tbody>
    ${(D.local.manual || []).filter((a, i, arr) => arr.findIndex((x) => x.id === a.id) === i).filter(importManaged).map((a) => { const live = (D.cache.accounts || []).find((x) => x.csv === a.id); return `<tr class="improw-ro" title="Updated from Trading 212 CSV exports — import a newer file to update it"><td>${logo(a, 30)}</td><td><b>${esc(a.name)}</b></td><td>${esc(a.type)}</td><td colspan="2"><span class="srcbadge">Updated from spreadsheet</span> <span class="smuted">${live ? gbp(live.bal) + ' from your CSV' : 'No CSV imported yet'}</span></td><td></td><td><button class="btn sm primary" data-act="importCsv" data-arg="${esc(a.id)}" style="min-height:32px;font-size:11px;white-space:nowrap">Import CSV</button></td></tr>`; }).join('')}
    ${(D.local.manual || []).filter((a) => !importManaged(a)).map((a) => `<tr data-man="${esc(a.id)}"${replacedByLive(a, D.cache.accounts || []) ? ' style="opacity:.45" title="Connected live — this manual balance is ignored"' : ''}><td>${logo(a, 30)}</td><td><input type="text" data-mf="name" value="${esc(a.name)}"></td><td><input type="text" data-mf="type" value="${esc(a.type)}"></td><td><input type="text" data-mf="logo" value="${esc(a.logo || '')}" placeholder="e.g. hsbc.co.uk"></td><td class="r"><input type="number" step="0.01" data-mf="bal" value="${Number(a.bal) || 0}" style="text-align:right"></td><td class="r">${a.cat === 'Leveraged' ? `<input type="number" step="1" data-mf="notional" value="${Number(a.notional) || 0}" style="text-align:right" aria-label="CFD notional">` : a.cat === 'Cash' ? `<input type="number" step="0.01" data-mf="rate" value="${Number(a.rate) || ''}" placeholder="AER %" style="text-align:right" aria-label="Interest rate">` : '<span class="muted">—</span>'}</td><td><button class="btn danger" data-act="delManual" data-arg="${esc(a.id)}" style="min-height:32px;font-size:11px;padding:0 10px">Remove</button></td></tr>`).join('')}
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
    ${sw('startWithWindows', 'Start with Windows (in the background)')}${sw('autoInstallUpdates', 'Install updates automatically when I\'m away')}${sw('closeToTray', 'Closing the window keeps YASH HQ running in the tray')}${sw('notifications', 'Notifications (events 10 minutes before, and the alerts below)')}${sw('notifySetups', 'Alert me to new high-probability swing setups')}${sw('notifyEarnings', 'Remind me the evening before a holding reports results')}${sw('reducedMotion', 'Reduce motion')}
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
    ['Go to', 'AUM — everything you look after', () => { closePal(); ACT.go('aum'); }],
    ['Businesses', 'Businesses overview', () => { closePal(); ACT.goBiz('overview'); }],
    ['Businesses', 'Gold trading desk and journal', () => { closePal(); ACT.goBiz('gold'); }],
    ...BZ().map((b) => ['Businesses', b.name, () => { closePal(); ACT.bizOpen(b.id); }]),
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
  if (UI.intel) h += themeModalHtml();
  if (UI.sector) h += sectorModalHtml();
  if (UI.setup) h += setupModalHtml();
  if (UI.stock) h += stockModalHtml();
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
  setF: (k) => { UI.setF = k; render(); },
  aumAll: () => { UI.aumAll = !UI.aumAll; render(); },
  openSector: (k) => { UI.intel = null; UI.sector = k; UI.deepOpen = null; UI.deepAll = false; renderOverlay(); const R = (D.cache.sectorDeep || {})[k]; const now = ((D.cache.sectors || {}).list || []).find((x) => x.key === k); const changed = R && now && now.sig && (!R.sig || R.sig.stance !== now.sig.stance || R.sig.trendUp !== now.sig.trendUp); if (!R || changed || Date.now() - R.at > 24 * 3600e3) ACT.analyseSector(k); },
  closeSector: () => { UI.sector = null; renderOverlay(); },
  sectorScrim: (a, el, e) => { if (e.target === el) { UI.sector = null; renderOverlay(); } },
  deepOpen: (sym) => { UI.deepOpen = UI.deepOpen === sym ? null : sym; renderOverlay(); },
  deepAll: () => { UI.deepAll = !UI.deepAll; renderOverlay(); },
  analyseSector: async (k) => { if (UI.deepBusy) return; UI.deepBusy = k; renderOverlay(); const poll = setInterval(async () => { const st = await window.yash.getState(); if (st.ok) { D.cache.status = st.data.cache.status; if (UI.sector) renderOverlay(); } }, 3000); const r = await window.yash.analyseSector(k); clearInterval(poll); UI.deepBusy = null; if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; toast(`${r.data.count} companies analysed`); } else toast('Couldn\'t analyse: ' + r.error); renderOverlay(); render(); },
  openSetup: (sym) => { UI.setup = sym; UI.swAcct = null; UI.swRisk = null; renderOverlay(); },
  closeSetup: () => { UI.setup = null; renderOverlay(); },
  setupScrim: (a, el, e) => { if (e.target === el) { UI.setup = null; renderOverlay(); } },
  ecoF: (k) => { UI.ecoF = k; render(); },
  secP: (k) => { UI.secP = k; render(); },
  openExt: (u) => { if (/^https:\/\//.test(u)) window.yash.openExternal(u); },
  watchAdd: async (sym) => { const wl = D.settings.watchlist || []; if (wl.includes(sym)) { toast('Already on your watchlist'); return; } const next = [...wl, sym].slice(-12); D.settings.watchlist = next; await window.yash.setSettings({ watchlist: next }); toast(sym + ' added to your watchlist'); renderOverlay(); },
  runSetups: async () => { if (UI.scanning) return; UI.scanning = true; render(); toast('Screening about 270 stocks on five years of prices — takes a minute or two…'); const r = await window.yash.runSetups(); UI.scanning = false; if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; toast(r.data); } else toast(r.error); render(); },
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
  hmerge: () => { UI.hmerge = UI.hmerge === false; render(); },
  hdir: () => { const st = hsortState(); saveLocal({ prefs: { ...(D.local.prefs || {}), hsort: { ...st, dir: -st.dir } } }); render(); },
  hshow: (k) => { UI.hshow = k; render(); },
  hclear: () => { UI.hshow = 'all'; UI.hq = ''; UI.theme = null; render(); },
  importCsv: (id) => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv,.pdf,text/csv,application/pdf'; f.onchange = async () => {
    const file = f.files[0]; if (!file) return;
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') { importPdf(id, file); return; }
    if (file.size > 30e6) { toast('That file is too large'); return; }
    toast('Reading ' + file.name + '…');
    const r = await window.yash.importCsv(id, await file.text(), file.name);
    if (!r.ok) { toast('Import failed: ' + r.error); return; }
    if (r.data.kind === 'other') { importStatement(id, file); return; }
    toast(`Imported ${r.data.trades} trades, ${r.data.deposits} payments and ${r.data.dividends} dividends · ${r.data.holdings} holdings · prices updating`);
    const st = await window.yash.getState(); if (st.ok) D = st.data; render(); }; f.click(); },
  importStmt: (id) => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv,.pdf,text/csv,application/pdf'; f.onchange = () => { const x = f.files[0]; if (!x) return; if (/\.pdf$/i.test(x.name) || x.type === 'application/pdf') importPdf(id, x); else importStatement(id, x); }; f.click(); },
  removeImport: (id) => { if (!confirm('Clear everything imported for this account?\n\nThe account stays, but its imported trades, payments and statements are deleted. You can import the files again afterwards.')) return; const imports = { ...(D.local.imports || {}) }; delete imports[id]; const statements = { ...(D.local.statements || {}) }; delete statements[id]; saveLocal({ imports, statements }); toast('Statement data removed'); render(); },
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
  delManual: async (id) => { const a = (D.local.manual || []).find((x) => x.id === id); if (!a) return; if (importManaged(a)) { toast('This account is updated from spreadsheet imports and can\'t be removed here'); return; } if (!confirm(`Remove ${a.name} · ${a.type}?\n\nIts balance is taken out of your net worth. Anything imported for it is kept, so you can add it back later.`)) return; await saveLocal({ manual: (D.local.manual || []).filter((x) => x.id !== id) }); toast(`${a.name} · ${a.type} removed`); render(); },
  restoreAccounts: async () => { const r = await window.yash.restoreAccounts(); if (!r.ok) { toast('Couldn\'t restore: ' + r.error); return; } toast(r.data.length ? r.data.join(' and ') + ' restored' : 'Nothing to restore'); const st = await window.yash.getState(); if (st.ok) D = st.data; render(); },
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
    const ownEl = box.querySelector('[data-t212owner]'); const owner = ownEl ? ownEl.value.trim() : '';
    const list = (D.settings.t212Accounts || []).map((a) => a.id === id ? { ...a, label, owner } : a); D.settings.t212Accounts = list; await window.yash.setSettings({ t212Accounts: list });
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
document.addEventListener('input', (e) => {
  const k = e.target && e.target.dataset && e.target.dataset.swset; if (!k) return;
  const v = Number(e.target.value); if (!isFinite(v) || v < 0) return;
  if (k === 'acct') UI.swAcct = v; else UI.swRisk = Math.min(5, v);
  clearTimeout(UI.swTimer); UI.swTimer = setTimeout(() => { const pos = e.target.selectionStart; renderOverlay(); const el = document.querySelector(`[data-swset="${k}"]`); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (x) { /* number inputs */ } } window.yash.setSettings(k === 'acct' ? { swingAccount: v } : { swingRiskPct: Math.min(5, v) }); D.settings[k === 'acct' ? 'swingAccount' : 'swingRiskPct'] = k === 'acct' ? v : Math.min(5, v); }, 350);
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
    const all = D.cache.positions || []; const inv = totals().acc.filter(isInv);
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
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-7]$/.test(e.key) && !UI.pal && !UI.ai) { ACT.go(SECTIONS[Number(e.key) - 1][0]); return; }
  if (!typing && e.key === '/' && !UI.pal) { e.preventDefault(); openPal(); return; }
  if (!typing && (e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !UI.pal) { setLook({ privacy: !look().privacy }); toast(look().privacy ? 'Amounts hidden · press H to show' : 'Amounts shown'); return; }
  if (e.key === 'Escape' && UI.upd) { closeUpdate(); return; }
  if (e.key === 'Escape' && UI.stock) { UI.stock = null; renderOverlay(); return; }
  if (e.key === 'Escape' && UI.setup) { UI.setup = null; renderOverlay(); return; }
  if (e.key === 'Escape' && UI.intel) { UI.intel = null; renderOverlay(); return; }
  if (e.key === 'Escape' && UI.sector) { UI.sector = null; renderOverlay(); return; }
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

// ================================================================ Businesses
// Your online businesses (Etsy, Shopify, Gumroad, Stripe or direct sales): sales come in read-only from each shop,
// and each business has its roadmap, goals, products, costs and notes. Plus a desk for gold trading.
const PLATFORMS = { etsy: ['Etsy', 'etsy.com'], shopify: ['Shopify', 'shopify.com'], gumroad: ['Gumroad', 'gumroad.com'], stripe: ['Stripe', 'stripe.com'], manual: ['Direct sales', ''] };
const BSTATUS = [['idea', 'Idea'], ['building', 'Building'], ['live', 'Live'], ['paused', 'Paused']];
const PH = (phase, ...items) => items.map((t) => ({ t, phase }));
const BTEMPLATES = {
  'etsy-digital': { label: 'Etsy shop · digital downloads', platform: 'etsy', target: 300, roadmap: [
    ...PH('Set up', 'Pick a niche and study 10 best-selling shops in it', 'Open an Etsy seller account and fill in shop policies', 'Design the first 5 products', 'Make mock-ups and listing images', 'Write a title and all 13 tags for each listing'),
    ...PH('Launch', 'Publish the first 10 listings', 'Connect the shop here (Etsy, below)', 'First sale', 'Ask the first buyers for a review'),
    ...PH('Grow', 'Reach 30 listings', 'Add a bundle listing', 'Share listings on Pinterest', 'First £100 month', 'Register for Self Assessment if takings pass £1,000 in a tax year', 'First £500 month')] },
  'etsy-physical': { label: 'Etsy shop · physical products', platform: 'etsy', target: 500, roadmap: [
    ...PH('Set up', 'Pick a niche and study 10 best-selling shops in it', 'Find a supplier or make samples', 'Work out unit cost, postage and price', 'Open an Etsy seller account and fill in shop policies', 'Photograph the first products'),
    ...PH('Launch', 'Publish the first 10 listings', 'Connect the shop here (Etsy, below)', 'First sale', 'Ask the first buyers for a review'),
    ...PH('Grow', 'Reach 30 listings', 'First £100 month', 'Register for Self Assessment if takings pass £1,000 in a tax year', 'First £500 month')] },
  shopify: { label: 'Shopify store', platform: 'shopify', target: 500, roadmap: [
    ...PH('Set up', 'Choose products and a supplier', 'Set up the store, theme and payments', 'Write product pages', 'Add policies and a contact page'),
    ...PH('Launch', 'Connect the store here (Shopify, below)', 'First sale', 'First 10 orders'),
    ...PH('Grow', 'Start one marketing channel', 'First £500 month', 'Register for Self Assessment if takings pass £1,000 in a tax year')] },
  gumroad: { label: 'Digital products (Gumroad)', platform: 'gumroad', target: 200, roadmap: [
    ...PH('Set up', 'Pick the product and who it is for', 'Make version 1', 'Write the product page'),
    ...PH('Launch', 'Connect Gumroad here', 'First sale', 'Collect feedback from 5 buyers'),
    ...PH('Grow', 'Release version 2', 'First £100 month', 'Register for Self Assessment if takings pass £1,000 in a tax year')] },
  direct: { label: 'Direct sales (local or business clients)', platform: 'manual', target: 500, roadmap: [
    ...PH('Set up', 'Define the offer and price list', 'Make a one-page website', 'List 20 potential clients'),
    ...PH('Launch', 'Speak to 5 potential clients', 'First trial or paid order', 'Record each sale here'),
    ...PH('Grow', 'Turn the trial into a repeat order', '5 paying clients', 'Register for Self Assessment if takings pass £1,000 in a tax year')] },
  blank: { label: 'Blank business', platform: 'manual', target: 0, roadmap: [] }
};
const TRADING_ALLOWANCE = 1000;   // HMRC trading allowance, 2026/27
const tyStart = (t = Date.now()) => { const d = new Date(t); const y = d.getMonth() > 3 || (d.getMonth() === 3 && d.getDate() >= 6) ? d.getFullYear() : d.getFullYear() - 1; return new Date(y, 3, 6).getTime(); };
const monthKey = (t) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth(); };
const monthName = (k) => new Date(Math.floor(k / 12), k % 12, 1).toLocaleDateString('en-GB', { month: 'short' });
const BZ = () => D.local.businesses || [];
const bizOf = (id) => BZ().find((b) => b.id === id);
// Re-draw after the current event: drawing while an input is losing focus breaks the page.
const later = () => setTimeout(render, 0);
function saveBiz(id, fn) { const list = BZ().map((b) => (b.id === id ? fn({ ...b }) : b)); saveLocal({ businesses: list }); later(); }

// Every sale of a business, in £: from its shop connection, plus any you added or imported.
function bizSales(b) {
  const live = ((D.cache.biz || {})[b.id] || {}).sales || [];
  const ids = new Set(live.map((s) => s.id));
  const own = (b.sales || []).filter((s) => !ids.has(s.id)).map((s) => ({ ...s, gbp: s.gbp != null ? s.gbp : s.gross, feesGbp: s.fees != null ? s.fees : null }));
  return [...live, ...own].sort((x, y) => y.at - x.at);
}
function bizStats(b, now = Date.now()) {
  const sales = bizSales(b); const mk = monthKey(now);
  const months = Array.from({ length: 12 }, (_, i) => ({ k: mk - 11 + i, rev: 0, orders: 0, fees: 0, exp: 0 }));
  const conn = (D.cache.biz || {})[b.id] || {};
  const total = sales.reduce((s, x) => s + x.gbp, 0);
  const shopFees = conn.feesGbp;   // Etsy: total fees over 2 years from its ledger
  for (const x of sales) { const m = months.find((y) => y.k === monthKey(x.at)); if (!m) continue; m.rev += x.gbp; m.orders++; m.fees += x.feesGbp != null ? x.feesGbp : shopFees != null && total ? shopFees * x.gbp / total : 0; }
  for (const e of b.expenses || []) { const m = months.find((y) => y.k === monthKey(e.at)); if (m) m.exp += Number(e.amt) || 0; }
  const cur = months[11], ty = tyStart(now);
  const tySales = sales.filter((x) => x.at >= ty).reduce((s, x) => s + x.gbp, 0);
  const d30 = sales.filter((x) => x.at >= now - 30 * 864e5);
  const items = {}; for (const x of sales.filter((y) => y.at >= now - 365 * 864e5)) { const k = x.item || 'Other'; items[k] = items[k] || { n: 0, rev: 0 }; items[k].n += x.qty || 1; items[k].rev += x.gbp; }
  const expAll = (b.expenses || []).reduce((s, e) => s + (Number(e.amt) || 0), 0);
  const feesAll = sales.reduce((s, x) => s + (x.feesGbp || 0), 0) + (shopFees || 0);
  return { sales, months, cur, total, orders: sales.length, tySales, d30: d30.reduce((s, x) => s + x.gbp, 0), d30n: d30.length, avg: sales.length ? total / sales.length : 0,
    profitMonth: cur.rev - cur.fees - cur.exp, profitAll: total - feesAll - expAll, expAll, feesAll, feesEstimated: shopFees != null && !sales.some((x) => x.feesGbp != null),
    top: Object.entries(items).sort((a, c) => c[1].rev - a[1].rev).slice(0, 6), conn, listings: conn.info && conn.info.listings };
}
function bizBars(months, h = 120, color = 'var(--ice)') {
  const max = Math.max(1, ...months.map((m) => m.rev));
  return `<div class="bizbars" style="height:${h}px">${months.map((m, i) => `<div class="bb" title="${monthName(m.k)}: ${gbp(m.rev)} · ${m.orders} orders"><i style="height:${Math.max(2, m.rev / max * (h - 22)).toFixed(0)}px;background:${i === months.length - 1 ? color : 'color-mix(in srgb, ' + color + ' 45%, transparent)'}"></i><span>${monthName(m.k)}</span></div>`).join('')}</div>`;
}
const roadmapPct = (b) => { const r = b.roadmap || []; return r.length ? Math.round(r.filter((x) => x.done).length / r.length * 100) : 0; };
const nextStep = (b) => (b.roadmap || []).find((x) => !x.done);

function bizView() {
  const tabs = [['overview', 'Overview'], ['shops', 'Businesses'], ['gold', 'Gold trading']];
  if (!tabs.some(([k]) => k === UI.btab)) UI.btab = 'overview';
  const b = UI.bizOpen && bizOf(UI.bizOpen);
  const body = b ? bizDetail(b) : UI.btab === 'gold' ? goldView() : UI.btab === 'shops' ? bizList() : bizOverview();
  return `<div class="col g16 fade">${pageHead('Businesses', 'Your shops, sales, plans and gold trading in one place.')}
    ${subTabs(b ? '' : UI.btab, 'btab', tabs)}${body}</div>`;
}

function bizOverview() {
  const list = BZ(); const now = Date.now();
  const st = list.map((b) => ({ b, s: bizStats(b, now) }));
  const sum = (f) => st.reduce((t, x) => t + f(x.s), 0);
  const months = Array.from({ length: 12 }, (_, i) => ({ k: st[0] ? st[0].s.months[i].k : monthKey(now) - 11 + i, rev: sum((s) => s.months[i].rev), orders: sum((s) => s.months[i].orders) }));
  const ty = sum((s) => s.tySales), gs = goldStats();
  const tile = (l, v, sub, cls = '') => `<div class="kpi"><span class="kl">${l}</span><span class="kv mono ${cls}">${v}</span><span class="ks">${sub}</span></div>`;
  const hero = `<section class="hero">${tile('Sales this month', gbp(sum((s) => s.cur.rev)), `${sum((s) => s.cur.orders)} orders`)}${tile('Profit this month', sgn(sum((s) => s.profitMonth)), 'after fees and costs', chgCls(sum((s) => s.profitMonth)))}${tile('Last 30 days', gbp(sum((s) => s.d30)), `${sum((s) => s.d30n)} orders`)}${tile('This tax year', gbp(ty), `of the £1,000 trading allowance`)}${tile('Gold trading · month', gs.month.n ? sgn(gs.month.pl) : '—', gs.month.n ? `${gs.month.n} trades · ${Math.round(gs.month.win)}% won` : 'no trades logged', gs.month.n ? chgCls(gs.month.pl) : '')}${tile('Businesses', String(list.length), `${list.filter((b) => b.status === 'live').length} live`)}</section>`;
  if (!list.length) return `${hero}<section class="card col g12" style="align-items:flex-start"><span class="lbl">Start your first business</span><p class="help" style="margin:0">Add a business from a template (Etsy digital downloads, Etsy physical, Shopify, Gumroad or direct sales). Each comes with a step-by-step roadmap you can edit, goals, products, costs, and a read-only connection to the shop's sales.</p><button class="btn primary" data-act="btab" data-arg="shops">Add a business</button></section>`;
  const steps = list.map((b) => ({ b, n: nextStep(b) })).filter((x) => x.n).slice(0, 6);
  const allowPct = Math.min(100, ty / TRADING_ALLOWANCE * 100);
  return `${hero}
  <div class="grid2">
    <section class="card col g12"><div class="row between"><span class="lbl">Sales by month · all businesses</span><span class="smuted">12 months</span></div>${bizBars(months, 150)}</section>
    <section class="card col g12"><span class="lbl">Trading allowance · ${new Date(tyStart()).getFullYear()}/${String(new Date(tyStart()).getFullYear() + 1).slice(2)}</span>
      <span class="mono" style="font-size:28px">${gbp(ty)} <span class="muted" style="font-size:14px">of ${gbp(TRADING_ALLOWANCE)}</span></span><div class="gbar"><i style="width:${allowPct.toFixed(1)}%;background:${ty > TRADING_ALLOWANCE ? 'var(--amber)' : 'var(--pos)'}"></i></div>
      <span class="help">Gross takings from all your businesses this tax year (6 April to 5 April). Up to £1,000 needs no tax return. ${ty > TRADING_ALLOWANCE ? `<b>You're over it:</b> register for Self Assessment as a sole trader by 5 October ${new Date(tyStart()).getFullYear() + 1} and keep records of your costs.` : `${gbp(TRADING_ALLOWANCE - ty)} to go before you'd need to register for Self Assessment.`} Marketplaces such as Etsy report sellers' takings to HMRC. A guide, not tax advice.</span></section>
  </div>
  <section class="card col g12"><span class="lbl">Your businesses</span>${st.map(({ b, s }) => bizRow(b, s)).join('')}</section>
  ${steps.length ? `<section class="card col g12"><span class="lbl">Next steps</span>${steps.map(({ b, n }) => `<label class="row g10 stepline"><input type="checkbox" data-act="bstep" data-arg="${esc(b.id)}|${esc(n.id)}"><span class="col"><span>${esc(n.t)}</span><span class="smuted">${esc(b.name)}${n.due ? ' · due ' + new Date(n.due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</span></span></label>`).join('')}</section>` : ''}`;
}
function bizRow(b, s) {
  const [pn, dom] = PLATFORMS[b.platform] || PLATFORMS.manual;
  const tgt = Number(b.target) || 0;
  return `<button class="bizrow" data-act="bizOpen" data-arg="${esc(b.id)}">${dom ? logo({ name: pn, logo: dom }, 36) : `<span class="badge" style="width:36px;height:36px">${esc(initials(b.name))}</span>`}
    <span class="col" style="min-width:0;flex:1"><span class="row g8"><b>${esc(b.name)}</b><span class="chip st-${esc(b.status || 'idea')}">${(BSTATUS.find(([k]) => k === b.status) || BSTATUS[0])[1]}</span>${s.conn.error ? '<span class="chip st-paused">Needs reconnecting</span>' : ''}</span><span class="smuted">${esc(pn)} · roadmap ${roadmapPct(b)}% done${nextStep(b) ? ' · next: ' + esc(nextStep(b).t) : ''}</span></span>
    <span class="col" style="align-items:flex-end;min-width:150px"><span class="mono">${gbp(s.cur.rev)}<span class="smuted"> this month</span></span>${tgt ? `<span class="gbar" style="width:140px"><i style="width:${Math.min(100, s.cur.rev / tgt * 100).toFixed(0)}%;background:var(--ice)"></i></span><span class="smuted">target ${gbp(tgt)}/month</span>` : `<span class="smuted">${gbp(s.total)} in total</span>`}</span></button>`;
}

function bizList() {
  const list = BZ();
  return `<section class="card col g12"><span class="lbl">Add a business</span><div class="row g8 wrap" style="align-items:flex-end">
      <div class="field" style="min-width:220px;flex:1"><label for="nb_name">Name</label><input id="nb_name" type="text" placeholder="e.g. your shop's name" maxlength="60"></div>
      <div class="field" style="min-width:260px"><label for="nb_tpl">Type</label><select id="nb_tpl">${Object.entries(BTEMPLATES).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join('')}</select></div>
      <button class="btn primary" data-act="bizAdd">Add</button></div>
    <span class="help">Each type comes with a starter roadmap you can edit. Sales come in read-only once you connect the shop.</span></section>
  ${list.length ? `<section class="card col g12"><span class="lbl">Your businesses · ${list.length}</span>${list.map((b) => bizRow(b, bizStats(b))).join('')}</section>` : ''}`;
}

function bizConnCard(b) {
  const c = (D.settings.bizConn || {})[b.id]; const live = (D.cache.biz || {})[b.id] || {};
  const p = b.platform;
  const pn = (PLATFORMS[p] || PLATFORMS.manual)[0];
  if (c) return `<section class="card col g12"><div class="row between wrap g8"><span class="lbl">${esc(pn)} connection</span><span class="row g8"><button class="btn sm" data-act="bizSync" data-arg="${esc(b.id)}">Sync now</button><button class="btn sm danger" data-act="bizDisconnect" data-arg="${esc(b.id)}">Disconnect</button></span></div>
    ${live.error ? `<div class="awarn">${esc(live.error)}</div>` : ''}
    <table class="tt"><tbody><tr><td>Status</td><td class="r">${live.at ? 'Synced ' + ago(live.at) : 'Waiting for the first sync'}</td></tr>${live.info && live.info.name ? `<tr><td>Shop</td><td class="r">${esc(live.info.name)}</td></tr>` : ''}${live.info && live.info.listings != null ? `<tr><td>Active listings</td><td class="mono r">${live.info.listings}</td></tr>` : ''}${live.info && live.info.reviews != null ? `<tr><td>Reviews</td><td class="mono r">${live.info.reviews}${live.info.rating ? ' · ' + Number(live.info.rating).toFixed(1) + '★' : ''}</td></tr>` : ''}<tr><td>Sales read</td><td class="mono r">${(live.sales || []).length} in the last 2 years</td></tr></tbody></table>
    <span class="help">Read-only: the app can see orders and fees, never change your shop. Refreshes every hour.</span></section>`;
  const f = (id, label, ph = '', type = 'password') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" placeholder="${ph}" autocomplete="off" spellcheck="false"></div>`;
  const forms = {
    etsy: `<ol class="steps"><li>Go to <a data-ext href="https://www.etsy.com/developers/your-apps">etsy.com/developers/your-apps</a> and create an app for your own shop (a Seller App).</li><li>Add <code>${'https://localhost/yash-hq/etsy'}</code> as its callback URL.</li><li>Copy the <b>Keystring</b> and <b>Shared secret</b> below, then sign in to Etsy in the window that opens and allow read access.</li></ol>
      <div class="grid2">${f('bc_keystring', 'Keystring', '', 'text')}${f('bc_secret', 'Shared secret')}</div>`,
    shopify: `<ol class="steps"><li>In <a data-ext href="https://dev.shopify.com/dashboard">Shopify's Dev Dashboard</a> create an app, give it the <b>read_orders</b> access scope, and install it on your store.</li><li>Copy its <b>Client ID</b> and <b>Client secret</b> below. (An older admin-created app's access token also works.)</li></ol>
      <div class="grid2">${f('bc_shop', 'Store', 'yourstore.myshopify.com', 'text')}${f('bc_clientId', 'Client ID', '', 'text')}${f('bc_clientSecret', 'Client secret')}${f('bc_token', 'Or: Admin API access token')}</div>`,
    gumroad: `<ol class="steps"><li>In Gumroad go to Settings → Advanced → Applications, create an application and press <b>Generate access token</b>.</li><li>Paste the token below.</li></ol><div class="grid2">${f('bc_token', 'Access token')}</div>`,
    stripe: `<ol class="steps"><li>In Stripe go to Developers → API keys → <b>Create restricted key</b>, and give it <b>Read</b> on Balance transactions only.</li><li>Paste the key (it starts rk_live_) below.</li></ol><div class="grid2">${f('bc_key', 'Restricted key')}</div>`
  };
  if (!forms[p]) return `<section class="card col g12"><span class="lbl">Sales</span><span class="help">This business has no shop connection — add sales below, or import a CSV. To connect a shop, change its platform at the top.</span></section>`;
  return `<section class="card col g12"><span class="lbl">Connect ${esc(pn)} · read-only</span>${forms[p]}<div class="row g8"><button class="btn primary" data-act="bizConnect" data-arg="${esc(b.id)}">${p === 'etsy' ? 'Save and sign in to Etsy' : 'Connect'}</button></div><span class="help">Keys are encrypted on this PC with Windows' own protection and only used to read your sales. ${UI.bizMsg ? '<b>' + esc(UI.bizMsg) + '</b>' : ''}</span></section>`;
}

function bizDetail(b) {
  const s = bizStats(b); const tgt = Number(b.target) || 0;
  const [pn] = PLATFORMS[b.platform] || PLATFORMS.manual;
  const phases = Array.from(new Set((b.roadmap || []).map((x) => x.phase || 'Steps')));
  const tile = (l, v, sub, cls = '') => `<div class="kpi"><span class="kl">${l}</span><span class="kv mono ${cls}">${v}</span><span class="ks">${sub}</span></div>`;
  const goalCur = (g) => g.metric === 'month' ? s.cur.rev : g.metric === 'total' ? s.total : g.metric === 'orders' ? s.orders : g.metric === 'listings' ? (s.listings || 0) : Number(g.cur) || 0;
  const goalUnit = (g, v) => (g.metric === 'month' || g.metric === 'total' ? gbp(v) : String(Math.round(v)));
  return `<button class="linkbtn" data-act="bizClose" style="align-self:flex-start">‹ All businesses</button>
  <section class="row between wrap g12 bizhead" style="align-items:flex-end"><div class="col g8" style="min-width:0">
      <input class="bizname" type="text" value="${esc(b.name)}" data-bset="name" data-bid="${esc(b.id)}" aria-label="Business name" maxlength="60">
      <div class="row g8 wrap"><select data-bset="status" data-bid="${esc(b.id)}" aria-label="Status">${BSTATUS.map(([k, l]) => `<option value="${k}" ${b.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select data-bset="platform" data-bid="${esc(b.id)}" aria-label="Platform">${Object.entries(PLATFORMS).map(([k, [l]]) => `<option value="${k}" ${b.platform === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label class="row g8 smuted">Monthly sales target £ <input type="number" min="0" step="10" value="${tgt || ''}" data-bset="target" data-bid="${esc(b.id)}" style="width:110px"></label></div></div>
    <button class="btn sm danger" data-act="bizDelete" data-arg="${esc(b.id)}">Delete business</button></section>
  <section class="hero">${tile('This month', gbp(s.cur.rev), `${s.cur.orders} orders${tgt ? ' · ' + Math.round(s.cur.rev / tgt * 100) + '% of target' : ''}`)}${tile('Profit this month', sgn(s.profitMonth), s.feesEstimated ? 'fees estimated' : 'after fees and costs', chgCls(s.profitMonth))}${tile('Last 30 days', gbp(s.d30), `${s.d30n} orders`)}${tile('All time', gbp(s.total), `${s.orders} orders · avg ${gbp(s.avg, 2)}`)}${tile('Profit, all time', sgn(s.profitAll), `${gbp(s.feesAll)} fees · ${gbp(s.expAll)} costs`, chgCls(s.profitAll))}${tile('Roadmap', roadmapPct(b) + '%', nextStep(b) ? 'next: ' + esc(nextStep(b).t) : 'all done')}</section>
  <div class="grid2">
    <section class="card col g12"><div class="row between"><span class="lbl">Sales by month</span><span class="smuted">${esc(pn)}</span></div>${s.total ? bizBars(s.months, 150) : '<div class="empty" style="padding:28px 0">No sales yet — connect the shop, or add sales below.</div>'}
      ${s.top.length ? `<span class="lbl" style="margin-top:6px">Best sellers · 12 months</span>${s.top.map(([n, v]) => `<div class="row between" style="font-size:13px"><span class="t" style="color:var(--soft)">${esc(n)}</span><span class="mono">${v.n} · ${gbp(v.rev)}</span></div>`).join('')}` : ''}</section>
    ${bizConnCard(b)}
  </div>
  <div class="grid2">
    <section class="card col g12"><div class="row between"><span class="lbl">Roadmap · ${roadmapPct(b)}% done</span></div><div class="gbar"><i style="width:${roadmapPct(b)}%;background:var(--ice)"></i></div>
      ${phases.map((ph) => `<span class="lbl" style="margin-top:6px">${esc(ph)}</span>${(b.roadmap || []).filter((x) => (x.phase || 'Steps') === ph).map((x) => `<div class="row g10 stepline"><input type="checkbox" ${x.done ? 'checked' : ''} data-act="bstep" data-arg="${esc(b.id)}|${esc(x.id)}" aria-label="Done: ${esc(x.t)}"><span class="${x.done ? 'done' : ''}" style="flex:1">${esc(x.t)}</span><input type="date" value="${x.due ? new Date(x.due).toISOString().slice(0, 10) : ''}" data-bstepdue="${esc(b.id)}|${esc(x.id)}" aria-label="Due date" style="width:150px"><button class="wbtn" data-act="bstepDel" data-arg="${esc(b.id)}|${esc(x.id)}" aria-label="Remove ${esc(x.t)}">✕</button></div>`).join('')}`).join('')}
      <div class="row g8 irow" style="margin-top:4px"><input id="bs_new" type="text" placeholder="Add a step" maxlength="120" style="flex:1"><select id="bs_phase">${[...phases, ...(phases.length ? [] : ['Set up', 'Launch', 'Grow'])].map((p) => `<option>${esc(p)}</option>`).join('')}</select><button class="btn sm" data-act="bstepAdd" data-arg="${esc(b.id)}">Add</button></div></section>
    <section class="card col g12"><span class="lbl">Goals</span>
      ${(b.goals || []).length ? (b.goals || []).map((g) => { const v = goalCur(g), p = g.target ? Math.min(100, v / g.target * 100) : 0; return `<div class="col g4"><div class="row between"><span>${esc(g.t)}</span><span class="row g8"><span class="mono">${goalUnit(g, v)} / ${goalUnit(g, g.target)}</span><button class="wbtn" data-act="bgoalDel" data-arg="${esc(b.id)}|${esc(g.id)}" aria-label="Remove goal">✕</button></span></div><div class="gbar"><i style="width:${p.toFixed(0)}%;background:${p >= 100 ? 'var(--pos)' : 'var(--ice)'}"></i></div>${g.by ? `<span class="smuted">by ${new Date(g.by).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>` : ''}${g.metric === 'custom' ? `<label class="smuted row g8">Now: <input type="number" value="${Number(g.cur) || 0}" data-bgoalcur="${esc(b.id)}|${esc(g.id)}" style="width:110px"></label>` : ''}</div>`; }).join('') : '<span class="empty">No goals yet. Sales, orders and listings goals fill in by themselves.</span>'}
      <div class="row g8 wrap" style="align-items:flex-end"><div class="field" style="flex:1;min-width:160px"><label for="bg_t">Goal</label><input id="bg_t" type="text" placeholder="e.g. First £1,000 month" maxlength="80"></div>
        <div class="field"><label for="bg_m">Measured by</label><select id="bg_m"><option value="month">Sales this month (£)</option><option value="total">Total sales (£)</option><option value="orders">Number of orders</option><option value="listings">Active listings (Etsy)</option><option value="custom">Something else (you update it)</option></select></div>
        <div class="field" style="width:110px"><label for="bg_v">Target</label><input id="bg_v" type="number" min="0"></div><div class="field"><label for="bg_d">By</label><input id="bg_d" type="date"></div><button class="btn sm" data-act="bgoalAdd" data-arg="${esc(b.id)}">Add</button></div></section>
  </div>
  <div class="grid2">
    <section class="card col g12"><span class="lbl">Products</span>
      ${(b.products || []).length ? `<table class="t"><thead><tr><th>Product</th><th class="r">Price</th><th class="r">Cost</th><th class="r">Margin</th><th>Status</th><th></th></tr></thead><tbody>${(b.products || []).map((p) => `<tr><td>${esc(p.name)}</td><td class="mono r">${gbp(p.price, 2)}</td><td class="mono r">${gbp(p.cost || 0, 2)}</td><td class="mono r">${p.price ? Math.round((p.price - (p.cost || 0)) / p.price * 100) + '%' : '—'}</td><td>${esc(p.status || '')}</td><td><button class="wbtn" data-act="bprodDel" data-arg="${esc(b.id)}|${esc(p.id)}" aria-label="Remove ${esc(p.name)}">✕</button></td></tr>`).join('')}</tbody></table>` : '<span class="empty">List what you sell, its price and what each one costs you — margins work out by themselves.</span>'}
      <div class="row g8 wrap" style="align-items:flex-end"><div class="field" style="flex:1;min-width:150px"><label for="bp_n">Product</label><input id="bp_n" type="text" maxlength="80"></div><div class="field" style="width:100px"><label for="bp_p">Price £</label><input id="bp_p" type="number" min="0" step="0.01"></div><div class="field" style="width:100px"><label for="bp_c">Cost £</label><input id="bp_c" type="number" min="0" step="0.01"></div><div class="field"><label for="bp_s">Status</label><select id="bp_s"><option>Idea</option><option>Draft</option><option>Live</option></select></div><button class="btn sm" data-act="bprodAdd" data-arg="${esc(b.id)}">Add</button></div></section>
    <section class="card col g12"><span class="lbl">Costs · ${gbp(s.expAll, 2)}</span>
      ${(b.expenses || []).slice().sort((x, y) => y.at - x.at).slice(0, 12).map((e) => `<div class="row between" style="font-size:13px"><span>${new Date(e.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })} · ${esc(e.note || '')}</span><span class="row g8"><span class="mono">${gbp(e.amt, 2)}</span><button class="wbtn" data-act="bexpDel" data-arg="${esc(b.id)}|${esc(e.id)}" aria-label="Remove cost">✕</button></span></div>`).join('') || '<span class="empty">Software, materials, ads, samples — anything the business pays for.</span>'}
      <div class="row g8 wrap" style="align-items:flex-end"><div class="field"><label for="be_d">Date</label><input id="be_d" type="date" value="${new Date().toISOString().slice(0, 10)}"></div><div class="field" style="flex:1;min-width:140px"><label for="be_n">What for</label><input id="be_n" type="text" maxlength="80"></div><div class="field" style="width:100px"><label for="be_a">£</label><input id="be_a" type="number" min="0" step="0.01"></div><button class="btn sm" data-act="bexpAdd" data-arg="${esc(b.id)}">Add</button></div></section>
  </div>
  <div class="grid2">
    <section class="card col g12"><span class="lbl">Add sales yourself</span><span class="help">For direct sales, or a shop with no connection. Or import a CSV of orders (Etsy: Shop Manager → Settings → Options → Download data → Orders).</span>
      <div class="row g8 wrap" style="align-items:flex-end"><div class="field"><label for="bsl_d">Date</label><input id="bsl_d" type="date" value="${new Date().toISOString().slice(0, 10)}"></div><div class="field" style="flex:1;min-width:140px"><label for="bsl_i">Item</label><input id="bsl_i" type="text" maxlength="80"></div><div class="field" style="width:100px"><label for="bsl_a">£</label><input id="bsl_a" type="number" min="0" step="0.01"></div><button class="btn sm" data-act="bsaleAdd" data-arg="${esc(b.id)}">Add sale</button><button class="btn sm" data-act="bsaleCsv" data-arg="${esc(b.id)}">Import CSV</button></div>
      ${(b.sales || []).length ? `<span class="smuted">${b.sales.length} sales added here · <button class="linkbtn" data-act="bsaleClear" data-arg="${esc(b.id)}">remove them</button></span>` : ''}</section>
    <section class="card col g12"><span class="lbl">Notes</span><textarea rows="7" data-bset="notes" data-bid="${esc(b.id)}" placeholder="Ideas, suppliers, keywords, what's working…" maxlength="8000">${esc(b.notes || '')}</textarea></section>
  </div>`;
}

// Orders CSV (Etsy "Orders", Shopify "Orders", any list with a date and an amount).
function parseSalesCsv(text) {
  const rows = csvRows(text); if (rows.length < 2) throw new Error('The file is empty');
  const H = rows[0].map((c) => c.toLowerCase());
  const col = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const cD = col(/sale date|order date|created at|^date|date paid|date/);
  const cA = [col(/order total|order value|^total$|gross|amount|price|sale/, /fee|tax|shipping|discount|net|quantity/)].find((i) => i >= 0);
  const cF = col(/fee/), cI = col(/item name|title|product|lineitem name|^item/), cQ = col(/quantity|number of items/), cId = col(/order id|^id$|order number|^name$/);
  if (cD < 0 || cA == null || cA < 0) throw new Error("Couldn't find a date and an amount column");
  const out = [];
  rows.slice(1).forEach((r, i) => { const at = parseDateUK(r[cD]) || Date.parse(r[cD]); const amt = money(r[cA]); if (!isFinite(at) || !amt) return; const fee = cF >= 0 ? Math.abs(money(r[cF]) || 0) : null; out.push({ id: 'csv:' + (cId >= 0 && r[cId] ? r[cId] : `${at}|${amt}|${i}`), at, gross: amt, gbp: amt, fees: fee, item: cI >= 0 ? r[cI] : 'Order', qty: cQ >= 0 ? Number(r[cQ]) || 1 : 1, source: 'csv' }); });
  if (!out.length) throw new Error('No sales rows found');
  return out;
}

// ---------------- Gold trading ----------------
const GJ = () => ({ trades: [], rules: [], account: 0, riskPct: 1, targetPct: 2, lossLimitPct: 5, checks: {}, ...(D.local.goldJournal || {}) });
function saveGJ(patch) { saveLocal({ goldJournal: { ...GJ(), ...patch } }); later(); }
const gbpUsd = () => { const q = (D.cache.quotes || {})['GBPUSD=X']; return q && q.price ? q.price : null; };
function goldStats() {
  const t = GJ().trades.slice().sort((a, b) => a.at - b.at);
  const of = (list) => { const w = list.filter((x) => x.pl > 0), l = list.filter((x) => x.pl < 0); const pl = list.reduce((s, x) => s + x.pl, 0); const gw = w.reduce((s, x) => s + x.pl, 0), gl = -l.reduce((s, x) => s + x.pl, 0);
    return { n: list.length, pl, win: list.length ? w.length / list.length * 100 : 0, avgW: w.length ? gw / w.length : 0, avgL: l.length ? gl / l.length : 0, pf: gl ? gw / gl : null, exp: list.length ? pl / list.length : 0, best: list.length ? Math.max(...list.map((x) => x.pl)) : 0, worst: list.length ? Math.min(...list.map((x) => x.pl)) : 0, avgPct: list.filter((x) => x.pct != null).length ? list.filter((x) => x.pct != null).reduce((s, x) => s + x.pct, 0) / list.filter((x) => x.pct != null).length : null }; };
  const mk = monthKey(Date.now()), d0 = new Date(); d0.setHours(0, 0, 0, 0);
  let peak = 0, eq = 0, dd = 0; const curve = [{ at: t[0] ? t[0].at - 1 : Date.now(), v: 0 }];
  for (const x of t) { eq += x.pl; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); curve.push({ at: x.at, v: eq }); }
  return { all: of(t), month: of(t.filter((x) => monthKey(x.at) === mk)), today: of(t.filter((x) => x.at >= d0.getTime())), dd, curve, trades: t };
}
const usd = (v, dp = 2) => '$' + Number(v).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
function goldDeskHtml(compact) {
  const g = D.cache.gold;
  if (!g) return '<span class="empty">Gold prices load in a minute…</span>';
  const ch = g.prev ? (g.price / g.prev - 1) * 100 : null;
  const range = g.dayHi - g.dayLo, used = g.atr ? range / g.atr * 100 : null;
  const lv = Object.entries(g.pivots).concat([['Prev high', g.pdh], ['Prev low', g.pdl], ['Prev close', g.pdc], ['Week high', g.wkHi], ['Week low', g.wkLo]]).sort((a, b) => b[1] - a[1]);
  const near = lv.map(([k, v]) => ({ k, v, d: v - g.price })).sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
  const above = near.filter((x) => x.d > 0)[0], below = near.filter((x) => x.d < 0)[0];
  const ldn = session(exch('LSE')).state === 'open', ny = session(exch('NYSE')).state === 'open';
  const head = `<div class="row between wrap g12" style="align-items:flex-end"><div class="col"><span class="smuted">Gold · $/oz</span><span class="mono" style="font-size:${compact ? 26 : 34}px">${usd(g.price)}</span><span class="mono ${chgCls(ch)}">${pctOr(ch)} today</span></div>${spark(g.spark, compact ? 120 : 220, compact ? 36 : 60, g.prev)}</div>
    <div class="col g4"><div class="row between smuted"><span>Day low ${usd(g.dayLo)}</span><span>Range ${used != null ? Math.round(used) + '% of a normal day (ATR ' + usd(g.atr) + ')' : ''}</span><span>High ${usd(g.dayHi)}</span></div><div class="rangebar"><i style="left:${range ? ((g.price - g.dayLo) / range * 100).toFixed(1) : 50}%"></i></div></div>
    <div class="row between smuted"><span>Next level up: ${above ? `<b class="mono">${esc(above.k)} ${usd(above.v)}</b> (+${usd(above.d)})` : '—'}</span><span>Down: ${below ? `<b class="mono">${esc(below.k)} ${usd(below.v)}</b> (−${usd(-below.d)})` : '—'}</span></div>
    <div class="smuted"><i class="sdot ${ldn && ny ? 'open' : ldn || ny ? 'pre' : ''}"></i> ${ldn && ny ? 'London–New York overlap: usually the busiest hours for gold' : ldn ? 'London session' : ny ? 'New York session' : 'Asian / quiet hours'}</div>`;
  if (compact) return head;
  return `${head}<table class="tt"><thead><tr><th>Level</th><th class="r">Price</th><th class="r">From now</th></tr></thead><tbody>${lv.map(([k, v]) => `<tr${Math.abs(v - g.price) < (g.atr || 1) * 0.15 ? ' class="hl"' : ''}><td>${esc(k)}</td><td class="mono r">${usd(v)}</td><td class="mono r ${v >= g.price ? 'pos' : 'neg'}">${v >= g.price ? '+' : '−'}${usd(Math.abs(v - g.price))}</td></tr>`).join('')}</tbody></table><span class="help">Pivot points (P, R1–R3, S1–S3) are worked out from yesterday's high, low and close; ATR is the average daily range of the last 14 days. Levels from gold futures (GC=F), which sit a few dollars from spot gold and Trading 212's gold CFD.</span>`;
}
function goldView() {
  const J = GJ(), S = goldStats(), g = D.cache.gold, fx = gbpUsd();
  const C = UI.calc || {};
  const entry = Number(C.entry || (g && g.price) || 0), stop = Number(C.stop || 0), tp = Number(C.tp || 0), acct = Number(C.acct || J.account || 0), risk = Number(C.risk || J.riskPct || 1);
  const dist = entry && stop ? Math.abs(entry - stop) : 0;
  const riskGbp = acct * risk / 100;
  const units = dist && fx ? riskGbp * fx / dist : 0;
  const notional = fx ? units * entry / fx : 0, margin = notional / 20;
  const rr = dist && tp ? Math.abs(tp - entry) / dist : null;
  const winGbp = fx && tp ? units * Math.abs(tp - entry) / fx : null;
  const lossLimit = (Number(J.lossLimitPct) || 0) / 100 * (Number(J.account) || 0);
  const stopToday = lossLimit > 0 && S.today.pl <= -lossLimit;
  const today = new Date().toISOString().slice(0, 10); const checks = (J.checks || {})[today] || {};
  const card = (l, v, sub, cls = '') => `<div class="perfcell"><span class="lbl">${l}</span><span class="mono ${cls}" style="font-size:22px">${v}</span><span class="muted" style="font-size:12px">${sub}</span></div>`;
  const curve = S.curve.length > 1 ? (() => { const vs = S.curve.map((x) => x.v); const mn = Math.min(0, ...vs), mx = Math.max(0, ...vs), W = 600, H = 120; const y = (v) => (H - 6 - (v - mn) / ((mx - mn) || 1) * (H - 12)).toFixed(1); return `<svg viewBox="0 0 ${W} ${H}" class="eqc" preserveAspectRatio="none" role="img" aria-label="Gold trading equity curve"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="spkbase"/><path d="${vs.map((v, i) => `${i ? 'L' : 'M'}${(i / (vs.length - 1) * W).toFixed(1)} ${y(v)}`).join('')}" fill="none" stroke="${vs[vs.length - 1] >= 0 ? 'var(--pos)' : 'var(--neg)'}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`; })() : '<span class="empty">Your equity curve appears after a few trades.</span>';
  const byDay = [1, 2, 3, 4, 5].map((d) => ({ d, pl: S.trades.filter((x) => new Date(x.at).getDay() === d).reduce((s, x) => s + x.pl, 0) }));
  const maxD = Math.max(1, ...byDay.map((x) => Math.abs(x.pl)));
  return `${stopToday ? `<div class="awarn" style="font-size:14px">Today's loss (${sgn(S.today.pl)}) has reached your daily limit of ${gbp(lossLimit)}. Your own rule says stop for today.</div>` : ''}
  <div class="grid2">
    <section class="card col g12"><span class="lbl">Gold desk</span>${goldDeskHtml(false)}</section>
    <section class="card col g12"><span class="lbl">This week's big releases</span><span class="help" style="margin:0">US data (jobs, inflation, Fed) moves gold most. Times are UK time.</span>${econHtml(14)}</section>
  </div>
  <div class="grid2">
    <section class="card col g12"><span class="lbl">Position size</span>
      <div class="grid3">${[['acct', 'Account £', acct || ''], ['risk', 'Risk per trade %', risk], ['entry', 'Entry $', entry ? +entry.toFixed(2) : ''], ['stop', 'Stop $', stop || ''], ['tp', 'Take profit $', tp || '']].map(([k, l, v]) => `<div class="field"><label for="gc_${k}">${l}</label><input id="gc_${k}" type="number" step="any" value="${v}" data-gcalc="${k}"></div>`).join('')}</div>
      <div class="perf perf4">${card('You risk', gbp(riskGbp, 2), `${risk}% of ${gbp(acct)}`)}${card('Size', units ? units.toFixed(2) + ' oz' : '—', dist ? `stop $${fmtPrice(dist)} away` : 'enter a stop')}${card('Margin at 20:1', notional ? gbp(margin, 2) : '—', notional ? `position ${gbp(notional)}` : '')}${card('Reward : risk', rr ? rr.toFixed(2) + ' : 1' : '—', winGbp ? `${gbp(winGbp, 2)} if it hits (${(winGbp / (acct || 1) * 100).toFixed(1)}% of account)` : 'enter a take profit', rr && rr < 1.5 ? 'neg' : '')}</div>
      ${margin > acct && acct ? '<div class="awarn">The margin needed is more than your account — this size is not possible. Widen nothing: use a smaller risk or a closer stop.</div>' : ''}${risk > 2 ? '<div class="awarn">Risking more than 2% a trade makes a losing streak hard to recover from.</div>' : ''}
      <span class="help">Size in troy ounces of gold, where each $1 move is $1 per ounce, converted at today's GBP/USD${fx ? ` (${fx.toFixed(4)})` : ''}. 20:1 is the most leverage UK brokers can give retail clients on gold; check your own CFD's contract size and margin in Trading 212 before you place the trade.</span></section>
    <section class="card col g12"><span class="lbl">Before you trade today</span>
      ${(J.rules || []).length ? J.rules.map((r, i) => `<label class="row g10 stepline"><input type="checkbox" ${checks[i] ? 'checked' : ''} data-act="gcheck" data-arg="${i}"><span style="flex:1">${esc(r)}</span><button class="wbtn" data-act="gruleDel" data-arg="${i}" aria-label="Remove rule">✕</button></label>`).join('') : '<span class="empty">Write your own rules — for example "Only trade the London–New York overlap", "No trade 30 minutes before a red release", "Stop after 2 losses in a day".</span>'}
      <div class="row g8"><input id="gr_new" type="text" placeholder="Add a rule" maxlength="120" style="flex:1"><button class="btn sm" data-act="gruleAdd">Add</button></div>
      <div class="grid3">${[['account', 'Account size £', J.account || ''], ['lossLimitPct', 'Daily loss limit %', J.lossLimitPct], ['targetPct', 'Target per trade %', J.targetPct]].map(([k, l, v]) => `<div class="field"><label for="gj_${k}">${l}</label><input id="gj_${k}" type="number" step="any" value="${v}" data-gjset="${k}"></div>`).join('')}</div></section>
  </div>
  <section class="card col g12"><div class="row between wrap g8"><span class="lbl">Trade journal · ${S.all.n} trades</span><span class="row g8"><button class="btn sm" data-act="gImport">Import Trading 212 CFD CSV</button></span></div>
    <div class="perf">${card('Total', S.all.n ? sgn(S.all.pl, 2) : '—', `this month ${S.month.n ? sgn(S.month.pl, 2) : '—'}`, chgCls(S.all.pl))}${card('Win rate', S.all.n ? Math.round(S.all.win) + '%' : '—', `${S.all.n} trades`)}${card('Average win / loss', S.all.n ? `${gbp(S.all.avgW, 2)} / ${gbp(S.all.avgL, 2)}` : '—', S.all.pf != null ? `profit factor ${S.all.pf.toFixed(2)}` : '')}${card('Per trade', S.all.n ? sgn(S.all.exp, 2) : '—', S.all.avgPct != null ? `avg ${pct(S.all.avgPct)} of account · target ${J.targetPct}%` : 'expectancy')}${card('Worst drop', S.all.n ? gbp(S.dd, 2) : '—', `best ${S.all.n ? sgn(S.all.best, 2) : '—'} · worst ${S.all.n ? sgn(S.all.worst, 2) : '—'}`)}</div>
    <div class="grid2"><div class="col g8"><span class="smuted">Equity curve</span>${curve}</div><div class="col g8"><span class="smuted">Result by weekday</span><div class="dowbars">${byDay.map((x) => `<div><span class="${x.pl >= 0 ? 'pos' : 'neg'}" style="height:${(Math.abs(x.pl) / maxD * 70).toFixed(0)}px"></span><b>${'MTWTF'[x.d - 1]}</b></div>`).join('')}</div></div></div>
    <div class="row g8 wrap" style="align-items:flex-end">${[['at', 'Date', 'datetime-local', new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)], ['dir', 'Side', 'select'], ['entry', 'Entry $', 'number'], ['exit', 'Exit $', 'number'], ['units', 'Size (oz)', 'number'], ['pl', 'Or result £', 'number'], ['setup', 'Setup', 'text']].map(([k, l, t, v]) => `<div class="field" style="${k === 'setup' ? 'flex:1;min-width:120px' : 'width:' + (k === 'at' ? 190 : 110) + 'px'}"><label for="gt_${k}">${l}</label>${t === 'select' ? `<select id="gt_${k}"><option value="1">Buy</option><option value="-1">Sell</option></select>` : `<input id="gt_${k}" type="${t}" step="any" ${v ? `value="${v}"` : ''} maxlength="60">`}</div>`).join('')}<button class="btn sm primary" data-act="gTradeAdd">Add trade</button></div>
    ${S.trades.length ? `<table class="t"><thead><tr><th>When</th><th>Side</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Size</th><th class="r">Result</th><th>Setup</th><th></th></tr></thead><tbody>${S.trades.slice().reverse().slice(0, 30).map((x) => `<tr><td class="mono">${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${hm(x.at)}</td><td>${x.dir > 0 ? 'Buy' : x.dir < 0 ? 'Sell' : '—'}</td><td class="mono r">${x.entry ? fmtPrice(x.entry) : '—'}</td><td class="mono r">${x.exit ? fmtPrice(x.exit) : '—'}</td><td class="mono r">${x.units || '—'}</td><td class="mono r ${chgCls(x.pl)}">${sgn(x.pl, 2)}</td><td class="smuted">${esc(x.setup || '')}</td><td><button class="wbtn" data-act="gTradeDel" data-arg="${esc(x.id)}" aria-label="Remove trade">✕</button></td></tr>`).join('')}</tbody></table>` : ''}
    <span class="help">Result = (exit − entry) × size in ounces, in £ at today's GBP/USD — or type the £ result from Trading 212 (it includes spread and overnight fees). Trading 212 has no API for CFD accounts, so trades come in by hand or from its CFD CSV export.</span></section>`;
}
// Trading 212 CFD export: tolerant — needs a time column and a result column; gold rows only.
function parseCfdCsv(text) {
  const rows = csvRows(text); const H = (rows[0] || []).map((c) => c.toLowerCase());
  const col = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const cT = col(/close.*time|time|date/), cR = col(/total result|^result|net result|profit|p\/l/, /currency/), cN = col(/instrument|name|ticker|symbol/), cD = col(/direction|side|type|action/), cO = col(/open.*price|entry/), cC = col(/close.*price|exit/), cQ = col(/quantity|units|amount|size/, /price|result/), cId = col(/^id$|position id|order id/);
  if (cT < 0 || cR < 0) throw new Error("Couldn't find a time and a result column");
  const out = [];
  rows.slice(1).forEach((r, i) => { if (cN >= 0 && r[cN] && !/gold|xau/i.test(r[cN])) return; const at = Date.parse(String(r[cT]).replace(' ', 'T')) || parseDateUK(r[cT]); const pl = money(r[cR]); if (!isFinite(at) || pl == null) return;
    out.push({ id: 'cfd:' + (cId >= 0 && r[cId] ? r[cId] : `${at}|${pl}|${i}`), at, pl, dir: cD >= 0 ? (/sell|short/i.test(r[cD]) ? -1 : /buy|long/i.test(r[cD]) ? 1 : 0) : 0, entry: cO >= 0 ? money(r[cO]) : null, exit: cC >= 0 ? money(r[cC]) : null, units: cQ >= 0 ? Math.abs(money(r[cQ]) || 0) || null : null, setup: '' }); });
  if (!out.length) throw new Error('No gold trades found in this file');
  return out;
}
function goldWidgetHtml() {
  const S = goldStats(); const E = ((D.cache.econ || {}).events || []).filter((e) => e.t > Date.now() && (e.ccy === 'USD' || e.impact === 'High'));
  return panel('Gold desk', `<div class="col g10" style="padding:12px 14px">${goldDeskHtml(true)}${E[0] ? `<div class="row between smuted"><span><span class="chip ${E[0].impact === 'High' ? 'imp-h' : 'imp-m'}">${E[0].impact}</span> ${esc(E[0].ccy)} ${esc(E[0].title)}</span><span class="mono nb">${new Date(E[0].t).toLocaleDateString('en-GB', { weekday: 'short' })} ${hm(E[0].t)}</span></div>` : ''}${S.all.n ? `<div class="row between smuted"><span>Your gold trading this month</span><span class="mono ${chgCls(S.month.pl)}">${S.month.n ? sgn(S.month.pl, 2) + ' · ' + S.month.n + ' trades' : 'no trades'}</span></div>` : ''}</div>`, `<button class="tpr linkbtn" data-act="goBiz" data-arg="gold">Desk →</button>`, '', 'GOLD');
}
function bizWidgetHtml() {
  const list = BZ();
  if (!list.length) return panel('Businesses', `<div class="empty" style="padding:14px">Track your Etsy shop and other businesses — sales, roadmap and goals. <button class="linkbtn" data-act="goBiz" data-arg="shops">Add one →</button></div>`, '', '', 'BIZ');
  const st = list.map((b) => ({ b, s: bizStats(b) }));
  const m = st.reduce((t, x) => t + x.s.cur.rev, 0), o = st.reduce((t, x) => t + x.s.cur.orders, 0);
  const months = Array.from({ length: 12 }, (_, i) => ({ k: st[0].s.months[i].k, rev: st.reduce((t, x) => t + x.s.months[i].rev, 0), orders: 0 }));
  return panel('Businesses', `<div class="col g10" style="padding:12px 14px"><div class="row between"><span class="col"><span class="mono" style="font-size:22px">${gbp(m)}</span><span class="smuted">sales this month · ${o} orders</span></span></div>${bizBars(months, 64)}
    ${st.slice(0, 4).map(({ b, s }) => `<div class="row between" style="font-size:12.5px"><button class="linkbtn t" data-act="bizOpen" data-arg="${esc(b.id)}" style="color:var(--soft)">${esc(b.name)}</button><span class="smuted">${nextStep(b) ? esc(nextStep(b).t).slice(0, 34) : 'roadmap done'}</span><span class="mono">${gbp(s.cur.rev)}</span></div>`).join('')}</div>`, `<button class="tpr linkbtn" data-act="goBiz" data-arg="overview">All →</button>`, '', 'BIZ');
}

Object.assign(ACT, {
  btab: (k) => { UI.btab = k; UI.bizOpen = null; render(); },
  goBiz: (k) => { UI.view = 'biz'; UI.btab = k || 'overview'; UI.bizOpen = null; render(); },
  bizOpen: (id) => { UI.view = 'biz'; UI.bizOpen = id; UI.bizMsg = ''; render(); document.querySelector('#main') && (document.querySelector('#main').scrollTop = 0); },
  bizClose: () => { UI.bizOpen = null; UI.btab = 'shops'; render(); },
  bizAdd: () => {
    const name = ($('#nb_name').value || '').trim(); const k = $('#nb_tpl').value; const t = BTEMPLATES[k] || BTEMPLATES.blank;
    if (!name) { toast('Give the business a name'); return; }
    const b = { id: uid(), name: name.slice(0, 60), template: k, platform: t.platform, status: 'idea', target: t.target, created: Date.now(), roadmap: t.roadmap.map((x) => ({ id: uid(), t: x.t, phase: x.phase, done: false })), goals: [], products: [], expenses: [], sales: [], notes: '' };
    saveLocal({ businesses: [...BZ(), b] }); UI.bizOpen = b.id; render();
  },
  bizDelete: (id) => { const b = bizOf(id); if (!b || !confirm(`Delete ${b.name} and everything in it? This can't be undone.`)) return; if ((D.settings.bizConn || {})[id]) window.yash.bizDisconnect(id); saveLocal({ businesses: BZ().filter((x) => x.id !== id) }); UI.bizOpen = null; UI.btab = 'shops'; render(); },
  bstep: (a) => { const [id, sid] = a.split('|'); saveBiz(id, (b) => ({ ...b, roadmap: (b.roadmap || []).map((x) => (x.id === sid ? { ...x, done: !x.done, doneAt: x.done ? null : Date.now() } : x)) })); },
  bstepDel: (a) => { const [id, sid] = a.split('|'); saveBiz(id, (b) => ({ ...b, roadmap: (b.roadmap || []).filter((x) => x.id !== sid) })); },
  bstepAdd: (id) => { const t = ($('#bs_new').value || '').trim(); if (!t) return; const phase = $('#bs_phase').value; saveBiz(id, (b) => ({ ...b, roadmap: [...(b.roadmap || []), { id: uid(), t: t.slice(0, 120), phase, done: false }] })); },
  bgoalAdd: (id) => { const t = ($('#bg_t').value || '').trim(); const target = Number($('#bg_v').value); if (!t || !(target > 0)) { toast('Enter a goal and a target'); return; } const by = $('#bg_d').value ? new Date($('#bg_d').value).getTime() : null; saveBiz(id, (b) => ({ ...b, goals: [...(b.goals || []), { id: uid(), t: t.slice(0, 80), metric: $('#bg_m').value, target, by, cur: 0 }] })); },
  bgoalDel: (a) => { const [id, gid] = a.split('|'); saveBiz(id, (b) => ({ ...b, goals: (b.goals || []).filter((x) => x.id !== gid) })); },
  bprodAdd: (id) => { const name = ($('#bp_n').value || '').trim(); const price = Number($('#bp_p').value); if (!name) return; saveBiz(id, (b) => ({ ...b, products: [...(b.products || []), { id: uid(), name: name.slice(0, 80), price: price || 0, cost: Number($('#bp_c').value) || 0, status: $('#bp_s').value }] })); },
  bprodDel: (a) => { const [id, pid] = a.split('|'); saveBiz(id, (b) => ({ ...b, products: (b.products || []).filter((x) => x.id !== pid) })); },
  bexpAdd: (id) => { const amt = Number($('#be_a').value); if (!(amt > 0)) { toast('Enter an amount'); return; } const at = $('#be_d').value ? new Date($('#be_d').value + 'T12:00').getTime() : Date.now(); saveBiz(id, (b) => ({ ...b, expenses: [...(b.expenses || []), { id: uid(), at, amt, note: ($('#be_n').value || '').slice(0, 80) }] })); },
  bexpDel: (a) => { const [id, eid] = a.split('|'); saveBiz(id, (b) => ({ ...b, expenses: (b.expenses || []).filter((x) => x.id !== eid) })); },
  bsaleAdd: (id) => { const amt = Number($('#bsl_a').value); if (!(amt > 0)) { toast('Enter an amount'); return; } const at = $('#bsl_d').value ? new Date($('#bsl_d').value + 'T12:00').getTime() : Date.now(); saveBiz(id, (b) => ({ ...b, sales: [...(b.sales || []), { id: 'man:' + uid(), at, gross: amt, gbp: amt, fees: null, item: ($('#bsl_i').value || 'Sale').slice(0, 80), qty: 1, source: 'manual' }] })); },
  bsaleClear: (id) => { if (!confirm('Remove the sales you added or imported here? Sales from a shop connection stay.')) return; saveBiz(id, (b) => ({ ...b, sales: [] })); },
  bsaleCsv: (id) => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv,text/csv'; f.onchange = async () => { const file = f.files[0]; if (!file) return; try { if (file.size > 10e6) throw new Error('That file is too large'); const rows = parseSalesCsv(await file.text()); let added = 0; saveBiz(id, (b) => { const ids = new Set((b.sales || []).map((x) => x.id)); const fresh = rows.filter((r) => !ids.has(r.id)); added = fresh.length; return { ...b, sales: [...(b.sales || []), ...fresh] }; }); toast(`${added} sales imported`); } catch (e) { toast('Import failed: ' + e.message); } }; f.click(); },
  bizConnect: async (id) => {
    const b = bizOf(id); if (!b) return;
    const v = (k) => { const el = $('#bc_' + k); return el ? el.value : ''; };
    const fields = { keystring: v('keystring'), secret: v('secret'), shop: v('shop'), clientId: v('clientId'), clientSecret: v('clientSecret'), token: v('token'), key: v('key') };
    UI.bizMsg = b.platform === 'etsy' ? 'Finish signing in in the Etsy window…' : 'Connecting…'; render();
    const r = await window.yash.bizConnect(id, b.platform, fields);
    UI.bizMsg = r.ok ? '' : r.error; toast(r.ok ? r.data : 'Not connected: ' + r.error);
    const st = await window.yash.getState(); if (st.ok) D = st.data; render();
  },
  bizSync: async (id) => { toast('Reading sales…'); const r = await window.yash.bizSync(id); toast(r.ok ? 'Updated · ' + r.data : r.error); const st = await window.yash.getState(); if (st.ok) D = st.data; render(); },
  bizDisconnect: async (id) => { if (!confirm('Disconnect this shop? Its keys are deleted from this PC.')) return; await window.yash.bizDisconnect(id); const st = await window.yash.getState(); if (st.ok) D = st.data; toast('Disconnected'); render(); },
  gcheck: (i) => { const d = new Date().toISOString().slice(0, 10); const J = GJ(); const cur = { ...((J.checks || {})[d] || {}) }; cur[i] = !cur[i]; saveGJ({ checks: { [d]: cur } }); },
  gruleAdd: () => { const t = ($('#gr_new').value || '').trim(); if (!t) return; saveGJ({ rules: [...GJ().rules, t.slice(0, 120)] }); },
  gruleDel: (i) => { const r = GJ().rules.slice(); r.splice(Number(i), 1); saveGJ({ rules: r }); },
  gTradeAdd: () => {
    const v = (k) => ($('#gt_' + k) || {}).value; const fx = gbpUsd();
    const entry = Number(v('entry')) || null, exit = Number(v('exit')) || null, units = Number(v('units')) || null, dir = Number(v('dir')) || 1;
    let pl = v('pl') !== '' && v('pl') != null ? Number(v('pl')) : null;
    if (pl == null || !isFinite(pl)) { if (!(entry && exit && units && fx)) { toast('Enter entry, exit and size — or the £ result'); return; } pl = (exit - entry) * dir * units / fx; }
    const acct = Number(GJ().account) || 0;
    const t = { id: uid(), at: v('at') ? new Date(v('at')).getTime() : Date.now(), dir, entry, exit, units, pl: Math.round(pl * 100) / 100, pct: acct ? pl / acct * 100 : null, setup: (v('setup') || '').slice(0, 60) };
    saveGJ({ trades: [...GJ().trades, t] }); toast('Trade added · ' + sgn(t.pl, 2));
  },
  gTradeDel: (id) => { saveGJ({ trades: GJ().trades.filter((x) => x.id !== id) }); },
  gImport: () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.csv,text/csv'; f.onchange = async () => { const file = f.files[0]; if (!file) return; try { const rows = parseCfdCsv(await file.text()); const J = GJ(); const ids = new Set(J.trades.map((x) => x.id)); const acct = Number(J.account) || 0; const fresh = rows.filter((r) => !ids.has(r.id)).map((r) => ({ ...r, pct: acct ? r.pl / acct * 100 : null })); saveGJ({ trades: [...J.trades, ...fresh] }); toast(`${fresh.length} gold trades imported`); } catch (e) { toast('Import failed: ' + e.message); } }; f.click(); }
});
// Inputs that save as you type (business fields, roadmap dates, calculator, journal settings).
document.addEventListener('change', (e) => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.dataset.bset) { const k = t.dataset.bset; let v = t.value; if (k === 'target') v = Number(v) || 0; if (k === 'name') v = v.trim().slice(0, 60) || 'Business'; saveBiz(t.dataset.bid, (b) => ({ ...b, [k]: v })); return; }
  if (t.dataset.bstepdue) { const [id, sid] = t.dataset.bstepdue.split('|'); const due = t.value ? new Date(t.value + 'T12:00').getTime() : null; saveBiz(id, (b) => ({ ...b, roadmap: (b.roadmap || []).map((x) => (x.id === sid ? { ...x, due } : x)) })); return; }
  if (t.dataset.bgoalcur) { const [id, gid] = t.dataset.bgoalcur.split('|'); saveBiz(id, (b) => ({ ...b, goals: (b.goals || []).map((x) => (x.id === gid ? { ...x, cur: Number(t.value) || 0 } : x)) })); return; }
  if (t.dataset.gcalc) { UI.calc = { ...(UI.calc || {}), [t.dataset.gcalc]: t.value }; if (t.dataset.gcalc === 'acct' && !GJ().account) saveGJ({ account: Number(t.value) || 0 }); else later(); return; }
  if (t.dataset.gjset) { saveGJ({ [t.dataset.gjset]: Number(t.value) || 0 }); }
});

// ================================================================ AUM: everything you look after, yours and family's
// AUM = every investment, pension, crypto and trading account, including Mum's SIPP. Bank cash and debts are not AUM.
// Net worth (further down) counts only your own accounts — it's the same number as the Net Worth page.
const AUM_CATS = ['Investments', 'Pension', 'Crypto', 'Leveraged'];
const FUND_RE = /etf|ucits|fund|index|tracker|trust\b|\bacc\b|\bdist\b|vanguard|ishares|invesco|spdr|xtrackers|amundi|wisdomtree|\bl&g\b|gilts?\b/i;
function aumModel() {
  const t = totals(); const all = [...t.acc, ...t.family];
  const ownerOf = (a) => (a.excludeNW ? (a.owner || 'Family') : 'You');
  const G = (D.cache.perf || {}).groups || {};
  const pos = [...(D.cache.positions || []), ...(D.cache.familyPositions || [])].filter((p) => (Number(p.value) || 0) > 0);
  const sts = D.local.statements || {};
  const accts = all.filter((a) => AUM_CATS.includes(a.cat) && (Number(a.bal) || 0) > 0).map((a) => {
    const value = Number(a.bal) || 0; const mine = pos.filter((p) => p.acct === a.id);
    const g = G[a.id] || {};
    const row = { a, owner: ownerOf(a), value, d1: g.d1 && g.d1.abs != null ? g.d1.abs : null, allGain: g.all && g.all.abs != null ? g.all.abs : null, holdings: [], cash: 0, unitemised: 0, source: '' };
    if (a.cat === 'Leveraged') { row.unitemised = value; row.source = 'Trading account (open trades and cash)'; return row; }
    if (mine.length) {
      row.holdings = mine.map((p) => ({ key: holdKey(p), name: p.name, value: p.value, kind: p.kind === 'crypto' || /-(USD|GBP|EUR)$/.test(p.ysym || '') ? 'Crypto' : FUND_RE.test(`${p.name} ${p.ticker || ''}`) ? 'Funds & ETFs' : 'Shares', p, live: true }));
      const inH = row.holdings.reduce((s, h) => s + h.value, 0);
      const rest = value - inH;
      if (rest >= 0) row.cash = rest; else row.unitemised = rest;   // holdings priced a moment after the balance: shown, never hidden
      row.source = a.csv ? 'Your Trading 212 CSV, live prices' : 'Live from the broker';
      return row;
    }
    const st = sts[a.id] || (a.csv ? sts[a.csv] : null);
    if (st && st.holdings && st.holdings.length) {
      row.holdings = st.holdings.map((h) => ({ key: String(h.isin || h.name).toUpperCase(), name: h.name, value: h.value, kind: FUND_RE.test(h.name) ? 'Funds & ETFs' : 'Shares', asOf: st.at }));
      const inH = row.holdings.reduce((s, h) => s + h.value, 0);
      const stCash = st.cash != null ? Math.min(st.cash, Math.max(0, value - inH)) : 0;
      row.cash = stCash; row.unitemised = value - inH - stCash;
      row.source = `Holdings from your statement of ${st.at ? new Date(st.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}`;
      return row;
    }
    row.unitemised = value; row.source = 'Balance only — import a statement to see what it holds';
    return row;
  });
  const sum = (arr, f) => arr.reduce((s, x) => s + (f(x) || 0), 0);
  const total = sum(accts, (r) => r.value);
  const byOwner = {}; for (const r of accts) byOwner[r.owner] = (byOwner[r.owner] || 0) + r.value;
  // Asset types
  const types = {};
  for (const r of accts) {
    for (const h of r.holdings) types[h.kind] = (types[h.kind] || 0) + h.value;
    if (r.cash) types['Cash in accounts'] = (types['Cash in accounts'] || 0) + r.cash;
    if (r.unitemised) { const k = r.a.cat === 'Leveraged' ? 'Trading account (CFD)' : r.unitemised < 0 ? 'Price moves since balance' : 'Not itemised'; types[k] = (types[k] || 0) + r.unitemised; }
  }
  // Every holding across every account, the same holding added up
  const hm = new Map();
  for (const r of accts) for (const h of r.holdings) {
    const x = hm.get(h.key) || { key: h.key, name: h.name, value: 0, kind: h.kind, where: [], owners: new Set(), p: h.p, asOf: null };
    x.value += h.value; x.where.push(`${r.a.name} · ${r.a.type}`); x.owners.add(r.owner); if (h.asOf) x.asOf = Math.max(x.asOf || 0, h.asOf); if (!x.p && h.p) x.p = h.p; hm.set(h.key, x);
  }
  const holdings = [...hm.values()].sort((a, b) => b.value - a.value);
  // Reconciliation: holdings + cash + unitemised = AUM, exactly.
  const check = sum(accts, (r) => sum(r.holdings, (h) => h.value) + r.cash + r.unitemised);
  const d1Rows = accts.filter((r) => r.d1 != null);
  // Net worth: your accounts only, the same loop as the Net Worth page.
  const nw = { aum: 0, cash: 0, other: 0, liab: 0, otherList: [] };
  for (const a of t.acc) { const b = Number(a.bal) || 0; if (b < 0) nw.liab += b; else if (AUM_CATS.includes(a.cat)) nw.aum += b; else if (a.cat === 'Cash') nw.cash += b; else { nw.other += b; nw.otherList.push(a); } }
  nw.total = nw.aum + nw.cash + nw.other + nw.liab;
  return { accts, total, byOwner, types, holdings, check, d1: d1Rows.length ? sum(d1Rows, (r) => r.d1) : null, d1n: d1Rows.length, nw, page: t.nw };
}
function aumCombinedHtml(M) {
  const tot = M.total || 1;
  const tile = (l, v, sub, cls = '') => `<div class="kpi"><span class="kl">${l}</span><span class="kv mono ${cls}">${v}</span><span class="ks">${sub}</span></div>`;
  const others = Object.entries(M.byOwner).filter(([k]) => k !== 'You');
  const hero = `<section class="hero">${tile('Total AUM', gbp(M.total), `${M.accts.length} accounts`)}${tile('Yours', gbp(M.byOwner.You || 0), M.total ? ((M.byOwner.You || 0) / M.total * 100).toFixed(1) + '% of AUM' : '')}${others.map(([k, v]) => tile(k === 'Mum' ? 'Mum\'s' : k, gbp(v), (v / tot * 100).toFixed(1) + '% of AUM · not in your net worth')).join('')}${tile('Today', M.d1 != null ? sgn(M.d1) : '—', M.d1 != null ? `${pct(M.d1 / Math.max(1, M.total - M.d1) * 100)} · from ${M.d1n} of ${M.accts.length} accounts` : 'after the next price update', M.d1 != null ? chgCls(M.d1) : '')}${tile('Your net worth', gbp(M.nw.total), 'your accounts only')}</section>`;
  const ownerBar = `<div class="ownbar">${Object.entries(M.byOwner).map(([k, v], i) => `<i style="width:${(v / tot * 100).toFixed(2)}%;background:${i ? 'var(--fam)' : 'var(--ice)'}" title="${esc(k)} ${gbp(v)}"></i>`).join('')}</div><div class="row g16 wrap smuted" style="font-size:12px">${Object.entries(M.byOwner).map(([k, v], i) => `<span class="row g8"><i class="lgd" style="background:${i ? 'var(--fam)' : 'var(--ice)'}"></i>${esc(k === 'You' ? 'You' : k)} ${gbp(v)} · ${(v / tot * 100).toFixed(1)}%</span>`).join('')}</div>`;
  const acctRows = M.accts.slice().sort((a, b) => (a.owner === 'You' ? 0 : 1) - (b.owner === 'You' ? 0 : 1) || b.value - a.value).map((r) => `<tr class="click" data-act="openAcct" data-arg="${esc(r.a.id)}"><td><span class="row g8">${logo(r.a, 24)}<span class="col" style="min-width:0"><span class="t">${esc(r.a.name)} · ${esc(r.a.type)}</span><span class="smuted" style="font-size:11px">${esc(r.source)}</span></span></span></td><td><span class="ownchip ${r.owner === 'You' ? '' : 'fam'}">${esc(r.owner)}</span></td><td class="mono r">${gbp(r.value)}</td><td class="mono r">${(r.value / tot * 100).toFixed(1)}%</td><td class="mono r ${chgCls(r.d1)}">${r.d1 != null ? sgn(r.d1) : '—'}</td><td class="mono r ${chgCls(r.allGain)}">${r.allGain != null ? sgn(r.allGain) : '—'}</td></tr>`).join('');
  const acctTable = `<section class="card col g12"><span class="lbl">By account</span>${ownerBar}<div style="overflow-x:auto"><table class="tt"><colgroup><col style="width:42%"><col style="width:10%"><col><col><col><col></colgroup><thead><tr><th>Account</th><th>Owner</th><th class="r">Value</th><th class="r">Share</th><th class="r">Today</th><th class="r">All-time gain</th></tr></thead><tbody>${acctRows}</tbody><tfoot><tr><td><b>Total AUM</b></td><td></td><td class="mono r"><b>${gbp(M.total)}</b></td><td class="mono r">100%</td><td class="mono r ${chgCls(M.d1)}">${M.d1 != null ? sgn(M.d1) : '—'}</td><td></td></tr></tfoot></table></div></section>`;
  const typeRows = Object.entries(M.types).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td><div class="gbar"><i style="width:${Math.max(0, v / tot * 100).toFixed(1)}%;background:var(--ice)"></i></div></td><td class="mono r">${gbp(v)}</td><td class="mono r">${(v / tot * 100).toFixed(1)}%</td></tr>`).join('');
  const ok = Math.abs(M.check - M.total) < 0.5;
  const typeCard = `<section class="card col g12"><span class="lbl">By asset type</span><table class="tt"><colgroup><col style="width:38%"><col><col style="width:20%"><col style="width:14%"></colgroup><tbody>${typeRows}</tbody><tfoot><tr><td><b>Total</b></td><td></td><td class="mono r"><b>${gbp(M.check)}</b></td><td class="mono r">${ok ? '<span class="pos" title="Holdings + cash + not itemised add up to the total AUM">✓</span>' : '<span class="neg">≠</span>'}</td></tr></tfoot></table><span class="help">Funds and ETFs are counted as one holding each. “Not itemised” is value in accounts that report a balance but not what they hold${M.types['Price moves since balance'] ? '; “price moves since balance” is the gap between live prices and the account balance, refreshed on the next sync' : ''}.</span></section>`;
  const lim = UI.aumAll ? 500 : 25;
  const hRows = M.holdings.slice(0, lim).map((h) => `<tr${h.p ? ` class="click" data-act="pickSym" data-arg="${esc(h.p.ysym || '')}"` : ''}><td><span class="row g8">${h.p ? holdingLogo(h.p, 20) : '<span class="hlogo sm">' + esc(h.name.slice(0, 1)) + '</span>'}<span class="col" style="min-width:0"><span class="t">${esc(h.name)}</span><span class="smuted" style="font-size:11px">${esc(Array.from(new Set(h.where)).join(' + '))}${h.asOf ? ' · statement ' + new Date(h.asOf).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</span></span></span></td><td>${[...h.owners].map((o) => `<span class="ownchip ${o === 'You' ? '' : 'fam'}">${esc(o)}</span>`).join(' ')}</td><td class="smuted">${esc(h.kind)}</td><td class="mono r">${gbp(h.value)}</td><td class="mono r">${(h.value / tot * 100).toFixed(1)}%</td></tr>`).join('');
  const hCard = `<section class="card col g12"><div class="row between"><span class="lbl">Every holding · all accounts, yours and family's</span><span class="smuted">${M.holdings.length} holdings</span></div><div style="overflow-x:auto"><table class="tt"><colgroup><col style="width:46%"><col style="width:14%"><col style="width:14%"><col><col></colgroup><thead><tr><th>Holding</th><th>Owner</th><th>Type</th><th class="r">Value</th><th class="r">% of AUM</th></tr></thead><tbody>${hRows || '<tr><td colspan="5" class="smuted">No holdings yet — connect a broker or import a statement.</td></tr>'}</tbody></table></div>${M.holdings.length > 25 ? `<button class="btn sm" data-act="aumAll" style="align-self:flex-start">${UI.aumAll ? 'Show top 25' : `Show all ${M.holdings.length}`}</button>` : ''}</section>`;
  const same = Math.abs(M.nw.total - M.page) < 0.5;
  const fam = Object.entries(M.byOwner).filter(([k]) => k !== 'You').reduce((s, [, v]) => s + v, 0);
  const line = (l, v, cls = '', note = '') => `<tr><td>${l}${note ? `<div class="smuted" style="font-size:11px">${note}</div>` : ''}</td><td class="mono r ${cls}">${v}</td></tr>`;
  const nwCard = `<section class="card col g12"><span class="lbl">Net worth · only your accounts</span><table class="tt recon"><tbody>
    ${line('Total AUM', gbp(M.total))}${fam ? line(`− Family accounts (${Object.keys(M.byOwner).filter((k) => k !== 'You').join(', ')})`, '−' + gbp(fam).replace('£', '£'), 'neg', 'Looked after by you, owned by them') : ''}
    ${line('= Your investments, pensions and crypto', gbp(M.nw.aum), '', '')}
    ${line('+ Cash in banks and savings', gbp(M.nw.cash))}${M.nw.other ? line('+ Other assets', gbp(M.nw.other), '', esc(M.nw.otherList.map((a) => a.name + ' · ' + a.type).join(', '))) : ''}
    ${line('− Credit cards and debts', gbp(M.nw.liab), M.nw.liab < 0 ? 'neg' : '')}
    <tr class="total"><td><b>= Your net worth</b></td><td class="mono r"><b>${gbp(M.nw.total)}</b></td></tr></tbody></table>
    <span class="help">${same ? '<span class="pos">✓</span> Matches the Net Worth page exactly.' : `<span class="neg">Differs from the Net Worth page (${gbp(M.page)}) by ${gbp(M.nw.total - M.page)}.</span>`} ${Math.abs(M.total - fam - M.nw.aum) < 0.5 ? '' : 'Some of your investment accounts have a negative balance and are counted under debts.'}</span></section>`;
  return `${acctTable}<div class="grid2">${typeCard}${nwCard}</div>${hCard}`;
}




// ---------- Model portfolio: backtested investment recommendations ----------
function picksHtml() {
  const K = D.cache.picks; const busy = UI.picksBusy;
  const refresh = `<button class="btn sm" data-act="picksRefresh" ${busy ? 'disabled' : ''}>${busy ? 'Working…' : '↻ Re-run model'}</button>`;
  if (!K) return `<section class="card col g8 picks"><span class="lbl">Investment recommendations · model portfolio</span><div class="empty">The model runs after the next swing scan (it uses the same five years of prices for about 230 UK, European and US companies). ${refresh}</div></section>`;
  const B = K.backtest; const R = K.regime || {};
  const p1 = (v) => (v == null || !isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`);
  const tile = (l, v, sub, cls = '') => `<div class="col g4"><span class="lbl">${l}</span><b class="mono ${cls}" style="font-size:20px">${v}</b><span class="smuted" style="font-size:11px">${sub}</span></div>`;
  const curve = (() => {
    if (!B || !B.model) return '';
    const L = [['Model (top 10)', B.model.curve, '#80E4FF', 2.4], ['With trend filter', B.filtered.curve, '#F2C14E', 1.4], ['All stocks equally', B.equal.curve, '#A78BFA', 1.4], ['S&P 500', B.spx.curve, '#8996A8', 1.4]];
    const all = L.flatMap((l) => l[1]); const mn = Math.min(...all), mx = Math.max(...all);
    const lg = (v) => Math.log(v); const lo = lg(mn) - 0.05, hi = lg(mx) + 0.05;
    const path = (c) => c.map((v, i) => `${i ? 'L' : 'M'}${(i / (c.length - 1) * 1000).toFixed(1)},${(240 - (lg(v) - lo) / (hi - lo) * 230).toFixed(1)}`).join('');
    return `<div style="position:relative;height:240px"><svg viewBox="0 0 1000 240" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" role="img" aria-label="Backtest growth of £1">${L.slice().reverse().map(([, c, col, w]) => `<path d="${path(c)}" fill="none" stroke="${col}" stroke-width="${w}" vector-effect="non-scaling-stroke"/>`).join('')}</svg></div>
      <div class="row g16 wrap" style="font-size:12px">${L.map(([n, c, col]) => `<span class="row g8"><span class="key" style="background:${col}"></span>${n} <b class="mono">£1 → £${c[c.length - 1].toFixed(2)}</b></span>`).join('')}</div>`;
  })();
  const bt = B ? `<div class="grid2"><section class="card col g12"><div class="row between wrap g8"><span class="lbl">Backtest · ${esc(B.from)} to ${esc(B.to)} · rebalanced monthly</span><span class="smuted" style="font-size:11px">log scale · after 0.2% trading costs</span></div>${curve}</section>
    <section class="card col g12"><div class="row g24 wrap">${tile('Model a year', p1(B.model.cagr), `vs ${p1(B.equal.cagr)} all stocks · ${p1(B.spx.cagr)} S&P`, chgCls(B.model.cagr - B.equal.cagr))}${tile('Worst fall', p1(B.model.maxDd), `trend filter ${p1(B.filtered.maxDd)} · S&P ${p1(B.spx.maxDd)}`, 'neg')}${tile('Beat all stocks', Math.round(B.hitRate) + '%', `of ${B.model.months} months`)}${tile('Sharpe', B.model.sharpe != null ? B.model.sharpe.toFixed(2) : '—', `S&P ${B.spx.sharpe != null ? B.spx.sharpe.toFixed(2) : '—'} · return per unit of risk`)}</div>
      <table class="tt"><thead><tr><th>Year</th><th class="r">Model</th><th class="r">All stocks</th><th class="r">S&amp;P 500</th></tr></thead><tbody>${B.yearly.map((y) => `<tr><td>${esc(y.y)}</td><td class="mono r ${chgCls(y.model)}">${p1(y.model)}</td><td class="mono r ${chgCls(y.equal)}">${p1(y.equal)}</td><td class="mono r ${chgCls(y.spx)}">${p1(y.spx)}</td></tr>`).join('')}</tbody></table>
      <span class="help">Top-minus-bottom tenth of the ranking: ${p1(B.decileSpread)} a month on average. Returns in each stock's own currency.</span></section></div>` : '<div class="help">Not enough history for a backtest yet.</div>';
  const fc = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="mono ${v >= 65 ? 'pos' : v <= 35 ? 'neg' : ''}">${v}</span>`);
  const rows = (K.list || []).map((p, i) => { const up = p.target && p.price ? (p.target / p.price - 1) * 100 : null; const F = (p.fundCheck || {}).parts || {};
    return `<tr class="click" data-act="openStock" data-arg="${esc(p.sym)}"><td class="mono">${i + 1}</td><td><div class="col" style="min-width:0"><span class="t">${esc(p.name)}</span><span class="smuted" style="font-size:11px">${esc(p.sym)} · ${REGION_FLAG[p.region] || ''}${p.sector ? ' · ' + esc(p.sector) : ''}</span></div></td>
      <td class="r"><b class="mono" style="font-size:15px">${p.final}</b><br><small class="smuted">price ${p.pricePct} · fund ${(p.fundCheck && p.fundCheck.score != null) ? p.fundCheck.score : '—'}</small></td>
      <td style="font-size:12px;white-space:normal">${esc((p.reasons || []).slice(0, 3).join('; ') || 'ranks highly on the combined factors')}</td>
      <td class="mono r">${fmtCcy(p.price, p.currency)}<br><small class="${chgCls(p.r12m)}">${p1(p.r12m)} 1y</small></td>
      <td class="mono r">${fmtCcy(p.target, p.currency)}<br><small class="${chgCls(up)}" title="${esc(p.targetSource)}">${p1(up)}</small></td>
      <td class="mono r neg">${fmtCcy(p.review, p.currency)}<br><small class="smuted">month-end</small></td>
      <td class="mono r">${p.weight}%</td><td class="mono r">${p.risk.vol.toFixed(0)}%<br><small class="smuted">worst ${p1(p.risk.maxDd1y)}</small></td>
      <td class="r" style="font-size:11px">V ${fc(F.value)} Q ${fc(F.quality)} G ${fc(F.growth)} A ${fc(F.analysts)}</td></tr>`; }).join('');
  const fx = K.backtest && K.backtest.factors; const FN = { mom12: 'Momentum 12-1', mom6: 'Momentum 6m', trend: 'Trend', lowvol: 'Low volatility', rev1: 'Reversal 1m' };
  const factorCard = fx ? `<section class="card col g8"><span class="lbl">What's been working · top fifth minus bottom fifth</span><table class="tt"><thead><tr><th>Factor</th><th class="r">Weight</th><th class="r">3 months</th><th class="r">12 months</th><th class="r">A year, whole test</th></tr></thead><tbody>${Object.entries(fx).map(([k, v]) => `<tr><td>${FN[k]}</td><td class="mono r">${Math.round(K.weights[k] * 100)}%</td><td class="mono r ${chgCls(v.m3)}">${p1(v.m3)}</td><td class="mono r ${chgCls(v.m12)}">${p1(v.m12)}</td><td class="mono r ${chgCls(v.all)}">${p1(v.all)}</td></tr>`).join('')}</tbody></table></section>` : '';
  const heldCard = `<section class="card col g8"><span class="lbl">Your shares in the ranking</span>${(K.held || []).length ? `<table class="tt"><tbody>${K.held.sort((a, b) => b.pct - a.pct).map((h) => `<tr class="click" data-act="openStock" data-arg="${esc(h.sym)}"><td>${esc(h.name)}</td><td class="mono r">#${h.rank} of ${h.of}</td><td class="r"><span class="sig ${h.pct >= 80 ? 'favour' : h.pct <= 20 ? 'avoid' : 'neutral'}">${h.pct >= 80 ? 'Top fifth' : h.pct <= 20 ? 'Bottom fifth — review' : 'Middle'}</span></td></tr>`).join('')}</tbody></table>` : '<span class="smuted">None of your shares are in the model universe (funds and small companies aren\'t ranked).</span>'}
    <span class="smuted" style="font-size:11px">Lowest ranked now: ${(K.avoid || []).slice(0, 5).map((a) => `${esc(a.name)} (${p1(a.r12m)} 1y)`).join(', ')}</span></section>`;
  const runners = (K.runners || []).length ? `<div class="smuted" style="font-size:12px">Next in line: ${K.runners.map((r) => `<span class="click" data-act="openStock" data-arg="${esc(r.sym)}"><b>${esc(r.name)}</b> ${r.final}</span>`).join(' · ')}</div>` : '';
  return `<section class="card col g12 picks"><div class="row between wrap g8"><div class="col g4"><span class="lbl">Investment recommendations · model portfolio · ${esc(K.asOf)}</span><b style="font-size:16px">${esc(R.label || '')}</b><span class="smuted" style="font-size:12px">S&amp;P 500 ${p1(R.spxVsSma)} vs its 10-month average · ${R.breadth != null ? Math.round(R.breadth) + '% of stocks above theirs' : ''} · ${K.universe} companies ranked · updated ${ago(K.at)}</span></div>${refresh}</div>
    ${B && B.model && B.equal && B.model.cagr < B.equal.cagr ? `<div class="warnbox">⚠ Over this backtest (${esc(B.from)} to ${esc(B.to)}) the model did worse than simply holding every stock equally (${p1(B.model.cagr)} vs ${p1(B.equal.cagr)} a year). Factor styles go in and out of favour; treat this list with extra caution until it's beating that again.</div>` : ''}
    ${R.spxUp === false ? '<div class="warnbox">⚠ The market is below its 10-month average. In the backtest, holding cash at times like this cut the worst fall a lot (see “With trend filter”). Consider smaller positions until the trend turns.</div>' : ''}
    <div style="overflow-x:auto"><table class="tt pickstab"><colgroup><col style="width:3%"><col style="width:17%"><col style="width:8%"><col style="width:24%"><col><col><col><col style="width:6%"><col><col style="width:11%"></colgroup><thead><tr><th>#</th><th>Company</th><th class="r" title="Combined score 0–100: 60% price model (backtested), 40% fundamentals">Score</th><th>Why</th><th class="r">Price</th><th class="r">12-month target</th><th class="r" title="The model's exit rule: sell if a month ends below this (its 10-month average)">Review below</th><th class="r" title="Suggested share of the money put into this list: steadier stocks get more, capped at 15%">Weight</th><th class="r" title="Yearly volatility and the worst fall in the last year">Risk</th><th class="r" title="Value, Quality, Growth, Analysts — percentile among the 40 leaders">Fundamentals</th></tr></thead><tbody>${rows}</tbody></table></div>${runners}
    ${bt}<div class="grid2">${factorCard}${heldCard}</div>
    <details class="method"><summary>How the model works and its limits</summary><div class="col g8" style="font-size:12.5px;line-height:1.55;padding-top:8px">
      <p>Each month every company gets a price score from five factors with decades of published evidence: 12-month momentum excluding the last month (35%), 6-month momentum (20%), trend — price against its 10-month average (20%), low volatility (20%) and 1-month reversal (5%). Scores are compared across all companies, capped so no single number dominates. The backtest buys the top 10 equally, holds for a month, pays 0.2% on every trade, and repeats — using only prices that were known at the time.</p>
      <p>The 40 leaders then get a fundamental check against each other: value (forward P/E, free-cash-flow yield, PEG), quality (return on equity, operating margin, debt), growth (sales and earnings), analysts (target upside, rating, forecast revisions in 30 days) and ownership (top holders adding, directors buying). The final score is 60% price model, 40% fundamentals. Fundamentals are today's figures only, so that part isn't in the backtest.</p>
      <p><b>How to use it:</b> the list is a monthly model portfolio. A stock leaves when a month closes below its “review” level or it drops out of the top fifth. Suggested weights give steadier stocks more, capped at 15% each. The targets are the analysts' average where at least three cover the stock, otherwise the top of its usual six-month range — estimates, not forecasts.</p>
      <p><b>Limits:</b> the universe is today's large companies, so the backtest leaves out firms that collapsed and flatters the results (survivorship bias). Returns are in each company's own currency, not pounds. Factor strategies go through long losing spells — momentum can fall sharply when markets turn. Past results don't reliably repeat, and none of this knows your wider circumstances, so it isn't personal financial advice.</p></div></details></section>`;
}

// ---------- Recap: the last trading session, what drove it, and what's next ----------
function recapView() {
  const R = D.cache.recap; const busy = UI.recapBusy;
  const refresh = `<button class="btn sm" data-act="recapRefresh" ${busy ? 'disabled' : ''}>${busy ? 'Updating…' : '↻ Update'}</button>`;
  if (!R || !R.session) return `<div class="col g16 fade">${pageHead('Recap', 'The last trading session: what moved, why, and what to watch next')}<div class="card empty" style="padding:20px">Collecting index, sector, rates, currency and commodity prices… ${refresh}</div>${picksHtml()}</div>`;
  const day = new Date(R.session).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const cell = (v, d = 1) => `<td class="mono r ${chgCls(v)}">${v != null && isFinite(v) ? pct(v, d) : '—'}</td>`;
  const moodCls = /Strong up|Up/.test(R.mood || '') ? 'pos' : /Sell|Down/.test(R.mood || '') ? 'neg' : '';
  const story = `<section class="card col g12 recaphero"><div class="row between wrap g8"><div class="col g4"><span class="lbl">Last session · ${esc(day)}</span><b class="${moodCls}" style="font:500 26px var(--head)">${esc(R.mood || '')}</b></div>${refresh}</div>
    ${(R.lines || []).map((l) => `<p style="margin:0;font-size:15px;line-height:1.55">${esc(l)}</p>`).join('')}</section>`;
  const idx = `<section class="card col g8"><span class="lbl">Markets</span><table class="tt"><thead><tr><th>Index</th><th class="r">Close</th><th class="r">Day</th><th class="r">Week</th><th class="r">Month</th><th class="r">Year</th></tr></thead><tbody>${(R.indices || []).map((x) => `<tr class="click" data-act="pickSym" data-arg="${esc(x.sym)}"><td>${esc(x.name)} <small class="smuted">${esc(x.region.toUpperCase())}</small></td><td class="mono r">${Math.round(x.close).toLocaleString('en-GB')}</td>${cell(x.d1, 2)}${cell(x.w1)}${cell(x.mtd)}${cell(x.ytd)}</tr>`).join('')}</tbody></table><span class="help">Day = last close vs the one before. Week = last 5 sessions. Month and year = since the last close of the previous month and year.</span></section>`;
  const mx = Math.max(1, ...(R.sectors || []).map((x) => Math.abs(x.d1)));
  const sec = `<section class="card col g8"><span class="lbl">US sectors · last session</span>${(R.sectors || []).map((x) => `<div class="row g8" style="font-size:12.5px"><span style="width:44%">${esc(x.name)}</span><span class="dbar"><i style="${x.d1 >= 0 ? 'left:50%' : `right:50%`};width:${(Math.abs(x.d1) / mx * 50).toFixed(1)}%;background:${x.d1 >= 0 ? 'var(--pos)' : 'var(--neg)'}"></i></span><span class="mono ${chgCls(x.d1)}" style="width:64px;text-align:right">${pct(x.d1)}</span><span class="mono smuted" style="width:64px;text-align:right" title="Year to date">${x.ytd != null ? pct(x.ytd) : ''}</span></div>`).join('')}<span class="help">Sector funds (SPDR XL_) — right column is year to date.</span></section>`;
  const macro = `<section class="card col g8"><span class="lbl">What moved prices</span><ul class="rsn">${(R.drivers || []).map((d) => `<li>${esc(d.text)}</li>`).join('') || '<li>No unusual moves in rates, currencies or commodities.</li>'}</ul>
    <table class="tt"><thead><tr><th></th><th class="r">Level</th><th class="r">Day</th><th class="r">Week</th><th class="r">Year</th></tr></thead><tbody>${(R.macro || []).map((x) => `<tr><td>${esc(x.name)}</td><td class="mono r">${x.kind === 'yield' ? x.close.toFixed(2) + '%' : x.kind === 'fx' ? x.close.toFixed(4) : x.close >= 1000 ? Math.round(x.close).toLocaleString('en-GB') : x.close.toFixed(2)}</td>${x.kind === 'yield' ? `<td class="mono r ${chgCls(x.d1abs)}">${x.d1abs >= 0 ? '+' : '−'}${Math.abs(Math.round(x.d1abs * 100))}bp</td><td class="mono r">—</td><td class="mono r">—</td>` : `${cell(x.d1, 2)}${cell(x.w1)}${cell(x.ytd)}`}</tr>`).join('')}</tbody></table>
    <span class="help">These are things that moved at the same time as shares; they often explain a day, but the numbers alone can't prove cause.</span></section>`;
  const mrow = (x) => `<tr class="click" data-act="pickSym" data-arg="${esc(x.sym)}"><td>${esc(x.name)} <small class="smuted">${REGION_FLAG[x.region] || ''}</small></td><td class="mono r">${fmtPrice(x.price)}</td><td class="mono r ${chgCls(x.changePct)}">${pct(x.changePct)}</td></tr>`;
  const movers = `<section class="card col g8"><span class="lbl">Biggest moves · large companies</span><div class="grid2"><table class="tt"><thead><tr><th>Up</th><th class="r">Price</th><th class="r">Day</th></tr></thead><tbody>${(R.gainers || []).map(mrow).join('')}</tbody></table><table class="tt"><thead><tr><th>Down</th><th class="r">Price</th><th class="r">Day</th></tr></thead><tbody>${(R.losers || []).map(mrow).join('')}</tbody></table></div><span class="help">The ~100 largest UK, European and US companies.</span></section>`;
  const news = `<section class="card col g8"><span class="lbl">Stories that mattered</span>${(R.news || []).map((x) => `<a class="story" ${x.link ? `data-act="openExt" data-arg="${esc(x.link)}"` : ''}><span>${x.official ? '<b class="srcgov">OFFICIAL</b> ' : ''}${esc(x.title)}</span><small>${esc((x.sources || []).join(', '))}${x.theme ? ' · ' + esc(x.theme) : ''} · ${ago(x.at)}</small></a>`).join('') || '<span class="smuted">No headlines loaded yet.</span>'}</section>`;
  // Your money in the session
  const P = D.cache.perf || {}; const g = (P.groups || {}).all || {}; const hp = P.holdings || {};
  const hs = mergeHoldings(D.cache.positions || []).map((p) => ({ p, d: perfOf(p) && perfOf(p).d1 })).filter((x) => x.d && x.d.pct != null).sort((a, b) => b.d.abs - a.d.abs);
  const yours = `<section class="card col g8"><span class="lbl">Your portfolio · last session</span><div class="row g24 wrap"><div class="col"><span class="smuted" style="font-size:11px">Change</span><b class="mono ${g.d1 ? chgCls(g.d1.abs) : ''}" style="font-size:20px">${g.d1 && g.d1.abs != null ? sgn(g.d1.abs) : '—'}</b><small class="mono ${g.d1 ? chgCls(g.d1.pct) : ''}">${g.d1 && g.d1.pct != null ? pct(g.d1.pct) : ''}</small></div><div class="col"><span class="smuted" style="font-size:11px">This week</span><b class="mono ${g.w1 ? chgCls(g.w1.abs) : ''}">${g.w1 && g.w1.abs != null ? sgn(g.w1.abs) : '—'}</b></div><div class="col"><span class="smuted" style="font-size:11px">Year to date</span><b class="mono ${g.ytd ? chgCls(g.ytd.abs) : ''}">${g.ytd && g.ytd.abs != null ? sgn(g.ytd.abs) : '—'}</b></div></div>
    ${hs.length ? `<div class="grid2"><div class="col g4">${hs.filter((x) => x.d.abs > 0).slice(0, 4).map((x) => `<div class="row between" style="font-size:12.5px"><span>${esc(x.p.name)}</span><span class="mono ${chgCls(x.d.abs)}">${sgn(x.d.abs)} · ${pct(x.d.pct)}</span></div>`).join('')}</div><div class="col g4">${hs.slice(-4).reverse().filter((x) => x.d.abs < 0).map((x) => `<div class="row between" style="font-size:12.5px"><span>${esc(x.p.name)}</span><span class="mono ${chgCls(x.d.abs)}">${sgn(x.d.abs)} · ${pct(x.d.pct)}</span></div>`).join('')}</div></div>` : ''}</section>`;
  // Next session
  const ev = calendarEvents().filter((e) => e.t > Date.now() - 3600e3).slice(0, 12);
  const nextCal = `<section class="card col g8"><span class="lbl">Coming up</span>${ev.length ? `<table class="tt econt"><tbody>${econRows(ev, Date.now())}</tbody></table>` : '<span class="smuted">Nothing scheduled.</span>'}</section>`;
  const setups = ((D.cache.setups || {}).list || []).filter((x) => x.expR > 0).sort((a, b) => (b.tier === 'High') - (a.tier === 'High') || b.expR - a.expR).slice(0, 6);
  const themes = intelList();
  const ideas = `<section class="card col g12 ideascard"><div class="row between wrap g8"><span class="lbl">Ideas for the next session</span><span class="smuted" style="font-size:11px">Ranked by backtested edge · click for the full plan</span></div>
    ${setups.length ? `<table class="tt"><thead><tr><th>Stock</th><th>Setup</th><th class="r">Buy near</th><th class="r">Stop</th><th class="r">Target</th><th class="r">Hit target before stop</th><th class="r">Hold</th></tr></thead><tbody>${setups.map((x) => `<tr class="click" data-act="openSetup" data-arg="${esc(x.sym)}"><td><span class="t">${esc(x.name)}</span> <small class="smuted">${esc(x.sym)}</small>${x.tier === 'High' ? ' <b class="hi">HIGH</b>' : ''}${themeTags(x.sym)}</td><td>${esc(x.setup)}</td><td class="mono r">${fmtCcy(x.entry, x.currency)}</td><td class="mono r neg">${fmtCcy(x.stop, x.currency)}</td><td class="mono r pos">${x.target ? fmtCcy(x.target, x.currency) : '5-day avg'}</td><td class="mono r">${Math.round(x.prob > 1 ? x.prob : x.prob * 100)}% <small class="smuted">(${(x.backtest || {}).signals ?? x.signals ?? '?'} past signals)</small></td><td class="mono r">${x.hold ? `${x.hold.lo}–${x.hold.hi}d` : x.medDays ? x.medDays + 'd' : '—'}</td></tr>`).join('')}</tbody></table>` : '<span class="smuted">No setups pass the filters today — on many days the best trade is no trade.</span>'}
    ${themes.length ? `<div class="grid2"><div class="col g4"><span class="smuted" style="font-size:11px">Themes with short-term momentum</span>${themes.slice().sort((a, b) => (b.swing.score ?? -999) - (a.swing.score ?? -999)).slice(0, 3).map((t) => `<div class="row between click" data-act="openTheme" data-arg="${esc(t.id)}" style="font-size:12.5px"><span>${esc(t.name)}</span>${verdictChip(t.swing.score, t.swing.label)}</div>`).join('')}</div><div class="col g4"><span class="smuted" style="font-size:11px">Strongest long-term themes</span>${themes.slice().sort((a, b) => (b.long.score ?? -999) - (a.long.score ?? -999)).slice(0, 3).map((t) => `<div class="row between click" data-act="openTheme" data-arg="${esc(t.id)}" style="font-size:12.5px"><span>${esc(t.name)}</span>${verdictChip(t.long.score, t.long.label)}</div>`).join('')}</div></div>` : ''}
    <span class="help">These come from the swing scanner: each setup's odds are how often the same signal on that stock reached its target before its stop over five years. They are probabilities, not promises — even a 65% setup loses about one time in three, so size every trade so the stop costs a small part of your account (see the setup window). Not personal financial advice.</span></section>`;
  return `<div class="col g16 fade">${pageHead('Recap', `The last trading session, what moved prices, and what to watch next · updated ${ago((D.cache.recapData || {}).at || R.built)}`)}${story}
    ${picksHtml()}<div class="grid2">${idx}${sec}</div><div class="grid2">${macro}${movers}</div><div class="grid2">${yours}${news}</div>${ideas}${nextCal}</div>`;
}

// ---------- AUM: the accounts you manage for other people, with performance against the markets ----------
const AUM_BENCH = [['^GSPC', 'S&P 500', '#8996A8'], ['VWRL.L', 'FTSE All-World', '#A78BFA'], ['^FTSE', 'FTSE 100', '#6EE7B7'], ['^IXIC', 'Nasdaq', '#F2C14E']];
const AUM_TYPES = ['Stocks & Shares ISA', 'SIPP', 'Lifetime ISA', 'Junior ISA', 'General investment account'];
function aumScope(M) {
  const man = M.accts.filter((r) => r.owner !== 'You');
  const ids = new Set(M.accts.map((r) => r.a.id));
  const sel = UI.aumSel && (UI.aumSel === 'managed' || UI.aumSel === 'everything' || ids.has(UI.aumSel)) ? UI.aumSel : (man.length ? 'managed' : 'everything');
  const rows = sel === 'managed' ? man : sel === 'everything' ? M.accts : M.accts.filter((r) => r.a.id === sel);
  const P = (D.cache.perf || {}).managed || {};
  const perf = sel === 'managed' ? P.all : sel === 'everything' ? null : P[sel] || null;
  const scopeIds = new Set(rows.map((r) => r.a.id));
  const live = [...(D.cache.familyPositions || []), ...(sel === 'everything' ? D.cache.positions || [] : [])].filter((p) => scopeIds.has(p.acct) && (Number(p.value) || 0) > 0);
  const stPos = rows.filter((r) => !live.some((p) => p.acct === r.a.id)).flatMap((r) => statementPositions(r.a));
  return { man, sel, rows, perf, pos: [...live, ...stPos], value: rows.reduce((s, r) => s + r.value, 0) };
}
function aumPerfChart(P) {
  const s = (P && P.series) || []; if (s.length < 5) return '';
  const rng = UI.aumRange || '1Y'; const days = { '3M': 92, '6M': 183, '1Y': 366, All: 1e5 }[rng];
  const i0 = Math.max(0, s.findIndex((x) => x[0] >= Date.now() - days * 864e5));
  const idx = s.slice(i0).map((x) => x[1]); if (idx.length < 3) return '';
  const on = UI.aumBench || { '^GSPC': true, 'VWRL.L': true };
  const lines = [{ name: 'Managed', vals: idx.map((v) => v / idx[0] * 100), colour: '#80E4FF', main: true }];
  for (const [sym, name, colour] of AUM_BENCH) { const b = (P.benchSeries || {})[sym]; if (!b || !on[sym]) continue; const v = b.slice(i0); if (v.some((x) => x == null) || !v[0]) continue; lines.push({ name, vals: v.map((x) => x / v[0] * 100), colour }); }
  const all = lines.flatMap((l) => l.vals); const mn = Math.min(...all), mx = Math.max(...all), pad = (mx - mn) * 0.08 || 1;
  const paths = lines.slice().reverse().map((l) => `<path d="${linePath(l.vals, 1000, 280, 10, mn - pad, mx + pad)}" fill="none" stroke="${l.colour}" stroke-width="${l.main ? 2.4 : 1.4}" ${l.main ? '' : 'stroke-dasharray="5 4"'} vector-effect="non-scaling-stroke"/>`).join('');
  const y100 = (280 - 10 - (100 - (mn - pad)) / ((mx + pad) - (mn - pad)) * 260).toFixed(1);
  const d0 = new Date(s[i0][0]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const legend = lines.map((l) => { const e = l.vals[l.vals.length - 1] - 100; return `<span class="row g8"><span class="key" style="background:${l.colour}${l.main ? '' : ';opacity:.8'}"></span>${esc(l.name)} <b class="mono ${e >= 0 ? 'pos' : 'neg'}">${pct(e)}</b></span>`; }).join('');
  const toggles = AUM_BENCH.map(([sym, name]) => (P.benchSeries || {})[sym] ? `<button class="mchip ${on[sym] ? 'on' : ''}" data-act="aumBench" data-arg="${esc(sym)}">${esc(name)}</button>` : '').join('');
  return `<section class="card col g12"><div class="row between wrap g8"><div class="col g4"><span class="lbl">Performance vs the markets · from ${d0}</span><div class="row g16 wrap" style="font-size:13px">${legend}</div></div><div class="seg">${['3M', '6M', '1Y', 'All'].map((k) => `<button class="${rng === k ? 'on' : ''}" data-act="aumRange" data-arg="${k}">${k}</button>`).join('')}</div></div>
    <div style="position:relative;height:280px"><svg viewBox="0 0 1000 280" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%" role="img" aria-label="Managed accounts compared with market indices"><line x1="0" x2="1000" y1="${y100}" y2="${y100}" stroke="rgba(255,255,255,.08)" vector-effect="non-scaling-stroke"/>${paths}</svg></div>
    <div class="row between wrap g8"><div class="row g8 wrap">${toggles}</div><span class="help">All lines start at 100. The managed line is time-weighted, so money paid in or taken out doesn't move it — only investment performance. Indices in pounds.</span></div></section>`;
}
function aumPeriodTable(P) {
  const g = (P && P.groups && P.groups.all) || null; if (!g) return '';
  const keys = [['d1', 'Today'], ['w1', '1 week'], ['m1', '1 month'], ['ytd', 'Year to date'], ['y1', '1 year'], ['all', 'Since start']];
  const bsyms = AUM_BENCH.filter(([sym]) => (P.bench || {})[sym]);
  const cell = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="${v >= 0 ? 'pos' : 'neg'}">${pct(v)}</span>`);
  const rows = keys.map(([k, l]) => { const me = g[k]; const sp = P.bench && P.bench['^GSPC'] ? P.bench['^GSPC'][k] : (P.spx || {})[k]; const d = me && me.pct != null && sp != null ? me.pct - sp : null;
    return `<tr><th scope="row">${l}</th><td class="mono r ${me ? chgCls(me.abs) : ''}">${me && me.abs != null ? sgn(me.abs) : '—'}</td><td class="mono r">${cell(me ? me.pct : null)}</td>${bsyms.map(([sym]) => `<td class="mono r">${cell((P.bench[sym] || {})[k])}</td>`).join('')}<td class="mono r">${d == null ? '—' : `<span class="pill ${Math.abs(d) < 0.05 ? 'flat' : d > 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)} pts</span>`}</td></tr>`; }).join('');
  return `<section class="card col g12"><span class="lbl">Returns by period</span><div style="overflow-x:auto"><table class="t perft"><thead><tr><th scope="col">Period</th><th scope="col" class="r">Gain</th><th scope="col" class="r">Return</th>${bsyms.map(([, n]) => `<th scope="col" class="r">${esc(n)}</th>`).join('')}<th scope="col" class="r">vs S&amp;P 500</th></tr></thead><tbody>${rows}</tbody></table></div>
    <span class="help">Gain = change in value minus money paid in, plus dividends. Returns are money-weighted; “since start” runs from the first deposit in the trade history.</span></section>`;
}
function aumMonthly(P) {
  const m = ((P && P.monthly) || []).filter((x) => x.pct != null); if (m.length < 2) return '';
  const vals = m.flatMap((x) => [x.pct, (x.bench || {})['^GSPC']]).filter((v) => v != null);
  const mx = Math.max(4, ...vals.map(Math.abs)); const H = 140, mid = H / 2, bw = 1000 / m.length;
  const bars = m.map((x, i) => { const a = x.pct, b = (x.bench || {})['^GSPC']; const h = (v) => Math.abs(v) / mx * (mid - 8);
    const bar = (v, off, col) => (v == null ? '' : `<rect x="${(i * bw + off).toFixed(1)}" width="${(bw * 0.34).toFixed(1)}" y="${(v >= 0 ? mid - h(v) : mid).toFixed(1)}" height="${Math.max(1, h(v)).toFixed(1)}" fill="${col}" rx="2"><title>${new Date(x.from).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}: ${v >= 0 ? '+' : ''}${v.toFixed(1)}%</title></rect>`);
    return bar(a, bw * 0.14, a >= 0 ? 'var(--pos)' : 'var(--neg)') + bar(b, bw * 0.52, 'rgba(137,150,168,.55)'); }).join('');
  const labels = m.map((x, i) => `<span style="position:absolute;left:${(i * bw / 10).toFixed(2)}%;width:${(bw / 10).toFixed(2)}%;text-align:center">${new Date(x.from).toLocaleDateString('en-GB', { month: 'short' })}</span>`).join('');
  const beat = m.filter((x) => x.pct != null && (x.bench || {})['^GSPC'] != null && x.pct > x.bench['^GSPC']).length;
  return `<section class="card col g8"><div class="row between"><span class="lbl">Month by month vs S&amp;P 500</span><span class="smuted" style="font-size:12px">Beat the S&amp;P in ${beat} of ${m.length} months</span></div>
    <svg viewBox="0 0 1000 ${H}" preserveAspectRatio="none" style="width:100%;height:${H}px"><line x1="0" x2="1000" y1="${mid}" y2="${mid}" stroke="rgba(255,255,255,.12)"/>${bars}</svg><div class="smuted" style="position:relative;height:14px;font-size:10.5px">${labels}</div>
    <div class="row g16 smuted" style="font-size:11px"><span class="row g8"><i class="lgd" style="background:var(--pos)"></i>Managed</span><span class="row g8"><i class="lgd" style="background:rgba(137,150,168,.55)"></i>S&amp;P 500 (in £)</span></div></section>`;
}
function aumValueHistory(rows) {
  const ah = D.local.acctHistory || {}; const ids = rows.map((r) => r.a.id);
  const pts = Object.keys(ah).sort().map((d) => ({ d, v: ids.reduce((s, id) => s + (Number(ah[d][id]) || 0), 0) })).filter((x) => x.v > 0).slice(-400);
  if (pts.length < 7) return `<div class="help">Value over time starts showing after a week of daily readings (recording since ${pts.length ? new Date(pts[0].d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'today'}).</div>`;
  return `<section class="card col g8"><span class="lbl">Value over time</span>${miniChart(pts.map((x) => ({ v: x.v })))}<span class="help">Recorded daily from ${new Date(pts[0].d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Includes money paid in, so it isn't a measure of performance.</span></section>`;
}
function donutHtml(parts, total, centre) {
  let acc = 0; const stops = parts.map((x) => { const a = acc; acc += x.value / total * 100; return `${x.colour} ${a.toFixed(2)}% ${acc.toFixed(2)}%`; });
  return `<div style="width:150px;height:150px;border-radius:50%;background:conic-gradient(${stops.join(',') || 'rgba(255,255,255,.06) 0 100%'});display:grid;place-items:center;flex:0 0 auto"><div style="width:104px;height:104px;border-radius:50%;background:var(--card, #0B0E14);display:grid;place-items:center;text-align:center">${centre}</div></div>`;
}
function aumAllocation(S) {
  if (!S.pos.length) return `<section class="card col g8"><span class="lbl">Thematic split</span><div class="empty">Import a statement or the Trading 212 CSV for ${S.sel === 'managed' ? 'these accounts' : 'this account'} to see what it holds.</div></section>`;
  const groups = themeGroups(S.pos, false); const total = groups.reduce((s, x) => s + x.value, 0) || 1;
  const v = (x) => (x == null ? '<span class="muted">—</span>' : `<span class="${x >= 0 ? 'pos' : 'neg'}">${pct(x)}</span>`);
  const theme = `<section class="card col g12"><span class="lbl">Thematic split</span><div class="row g16 wrap" style="align-items:center">${donutHtml(groups.map((g) => ({ value: g.value, colour: themeColour(g.name) })), total, `<span class="col"><b class="mono">${groups.length}</b><span class="smuted" style="font-size:11px">themes</span></span>`)}
    <div class="col g8" style="flex:1;min-width:300px"><div class="row g8 smuted" style="font:500 10px var(--mono);letter-spacing:.06em;text-transform:uppercase"><span style="flex:1">Theme</span><span style="width:80px;text-align:right">Value</span><span style="width:56px;text-align:right">Weight</span><span style="width:60px;text-align:right">1M</span><span style="width:60px;text-align:right">1Y</span></div>${groups.map((g) => `<div class="row g8" style="font-size:13px"><span class="row g8" style="flex:1;min-width:0"><i class="lgd" style="background:${themeColour(g.name)};flex:0 0 auto"></i><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(g.name)}</span></span><span class="mono" style="width:80px;text-align:right">${gbp(g.value)}</span><span class="mono" style="width:56px;text-align:right">${g.weight.toFixed(1)}%</span><span class="mono" style="width:60px;text-align:right">${v(g.m1)}</span><span class="mono" style="width:60px;text-align:right">${v(g.y1)}</span></div>`).join('')}</div></div>
    <span class="help">Themes are worked out from each holding's name and company profile — the same as on your Investments tab, where you can re-assign a holding.</span></section>`;
  const hs = mergeHoldings(S.pos).sort((a, b) => b.value - a.value); const hv = hs.reduce((s, h) => s + h.value, 0) || 1;
  const top5 = hs.slice(0, 5).reduce((s, h) => s + h.value, 0) / hv * 100;
  const topRows = hs.slice(0, 10).map((h) => { const w = h.value / hv * 100; const pf = perfOf(h); return `<div class="row g8" style="font-size:12.5px"><span class="row g8" style="width:38%;min-width:0">${holdingLogo(h, 18)}<span class="t" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(h.name)}</span></span><span class="gbar" style="flex:1"><i style="width:${Math.min(100, w / (hs[0].value / hv * 100) * 100).toFixed(1)}%;background:${themeColour(themeOf(h))}"></i></span><span class="mono" style="width:52px;text-align:right">${w.toFixed(1)}%</span><span class="mono ${pf && pf.y1 && pf.y1.pct != null ? chgCls(pf.y1.pct) : 'muted'}" style="width:62px;text-align:right" title="1-year return">${pf && pf.y1 && pf.y1.pct != null ? pct(pf.y1.pct) : '—'}</span></div>`; }).join('');
  const conc = `<section class="card col g12"><div class="row between"><span class="lbl">Largest holdings</span><span class="smuted" style="font-size:12px">${hs.length} holding${hs.length === 1 ? '' : 's'} · ${hs.length > 5 ? `top 5 = ${top5.toFixed(0)}%${top5 > 60 ? ' <span class="neg">concentrated</span>' : ''}` : `largest = ${(hs[0].value / hv * 100).toFixed(0)}%`}</span></div>${topRows}<span class="help">Bar length is relative to the largest holding; right column is the 1-year return where there's a price history.</span></section>`;
  return `<div class="grid2">${theme}${conc}</div>`;
}
function aumClients(M, S) {
  const byOwner = {}; for (const r of S.man) (byOwner[r.owner] = byOwner[r.owner] || []).push(r);
  const P = (D.cache.perf || {}).managed || {};
  const card = ([owner, rows]) => { const v = rows.reduce((s, r) => s + r.value, 0); const d1 = rows.filter((r) => r.d1 != null).reduce((s, r) => s + r.d1, 0); const gain = rows.filter((r) => r.allGain != null);
    return `<section class="card col g8 client"><div class="row between"><span class="row g8"><span class="avatar">${esc(owner.slice(0, 1).toUpperCase())}</span><b style="font-size:15px">${esc(owner)}</b></span><span class="mono" style="font-size:18px">${gbp(v)}</span></div>
      ${rows.map((r) => { const y = ((P[r.a.id] || {}).groups || {}).all; const yr = y && y.y1 ? y.y1.pct : null; return `<div class="row between g8 click" data-act="aumSel" data-arg="${esc(r.a.id)}" style="font-size:12.5px;padding:4px 0;border-top:1px solid var(--line)"><span class="row g8">${logo(r.a, 20)}<span>${esc(r.a.name)} · ${esc(r.a.type.replace(/ · .*$/, ''))}</span></span><span class="row g12"><span class="mono">${gbp(r.value)}</span><span class="mono ${yr != null ? chgCls(yr) : 'muted'}" title="1-year return">${yr != null ? pct(yr) : '—'}</span></span></div>`; }).join('')}
      <div class="row between smuted" style="font-size:12px"><span>Today <b class="mono ${chgCls(d1)}">${rows.some((r) => r.d1 != null) ? sgn(d1) : '—'}</b></span><span>All-time gain <b class="mono ${gain.length ? chgCls(gain.reduce((s, r) => s + r.allGain, 0)) : ''}">${gain.length ? sgn(gain.reduce((s, r) => s + r.allGain, 0)) : '—'}</b></span><span>${(v / (M.total || 1) * 100).toFixed(1)}% of AUM</span></div></section>`; };
  const form = UI.aumAdd ? `<section class="card col g8 client"><b>Add an account you manage</b>
      <label class="col g4"><span class="smuted">Whose account</span><input id="aum-owner" type="text" placeholder="e.g. Dad, Priya"></label>
      <div class="row g8"><label class="col g4" style="flex:1"><span class="smuted">Type</span><select id="aum-type">${AUM_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></label><label class="col g4" style="flex:1"><span class="smuted">Provider</span><input id="aum-prov" type="text" value="Trading 212"></label></div>
      <label class="col g4"><span class="smuted">Current value (£, optional)</span><input id="aum-bal" type="number" min="0" step="any" placeholder="0"></label>
      <div class="row g8"><button class="btn sm primary" data-act="aumAddSave">Add</button><button class="btn sm" data-act="aumAddCancel">Cancel</button></div>
      <span class="help">Kept out of your net worth. To fill in holdings and returns: import its Trading 212 CSV or a PDF statement in Settings → Accounts, or connect it with its own Trading 212 API key and put their name under “Whose account?”.</span></section>`
    : `<button class="card col g8 client addclient" data-act="aumAdd"><span style="font-size:26px;line-height:1">+</span><b>Add a managed account</b><span class="smuted" style="font-size:12px">A Stocks &amp; Shares ISA, SIPP or other account you look after for someone</span></button>`;
  return `<div class="clientgrid">${Object.entries(byOwner).map(card).join('')}${form}</div>`;
}

// Realised profit and purchase dates from an account's trade history (average-cost method, in pounds as charged).
function fillsFor(acctId) {
  if (String(acctId).startsWith('csv:')) return (((D.local.imports || {})[acctId.slice(4)] || {}).fills) || [];
  return (((D.cache.t212hist || {})[acctId] || {}).fills) || [];
}
function ledgerOf(acctId) {
  const by = {};
  for (const f of fillsFor(acctId).filter((x) => !x.kind || x.kind === 'TRADE').sort((a, b) => a.at - b.at)) {
    const k = f.ticker || f.isin || f.name; const L = by[k] || (by[k] = { qty: 0, cost: 0, realised: 0, firstAt: null, buys: 0, sells: 0 });
    const q = Math.abs(Number(f.qty) || 0), net = Math.abs(Number(f.net) || 0);
    if (f.side === 'BUY') { if (L.qty <= 1e-9) L.firstAt = f.at; L.qty += q; L.cost += net; L.buys++; }
    else if (f.side === 'SELL' && L.qty > 0) { const avg = L.cost / L.qty; const sold = Math.min(q, L.qty); L.realised += net - avg * sold; L.cost -= avg * sold; L.qty -= sold; L.sells++; if (L.qty <= 1e-9) { L.qty = 0; L.cost = 0; } }
  }
  return by;
}
// One line per holding in the chosen accounts: units, average cost, first purchase, live value, today, unrealised and realised profit.
function aumHoldingRows(S) {
  const rows = [];
  const ledgers = {}; for (const r of S.rows) ledgers[r.a.id] = ledgerOf(r.a.id);
  for (const p of S.pos) {
    const L = (ledgers[p.acct] || {})[p.ticker] || null;
    const cost = p.costKnown === false ? null : (Number(p.cost) > 0 ? Number(p.cost) : L && L.cost > 0 ? L.cost : null);
    const pf = perfOf(p);
    rows.push({ p, name: p.name, qty: Number(p.qty) || (L && L.qty) || 0, value: Number(p.value) || 0, cost, unreal: cost != null ? (Number(p.value) || 0) - cost : null,
      realised: (p.realised || 0) + (L ? L.realised : 0), firstAt: p.firstAt || (L && L.firstAt) || null,
      d1: p.d1 != null ? p.d1 : pf && pf.d1 && pf.d1.abs != null ? pf.d1.abs : null, y1: pf && pf.y1 ? pf.y1.pct : null, live: p.live !== false });
  }
  // Realised profit on shares sold out completely (no longer held).
  let goneRealised = 0;
  for (const r of S.rows) { const held = new Set(S.pos.filter((p) => p.acct === r.a.id).map((p) => p.ticker)); for (const [k, L] of Object.entries(ledgers[r.a.id] || {})) if (!held.has(k)) goneRealised += L.realised;
    const st = (D.local.statements || {})[r.a.id]; if (st) { const heldN = new Set(S.pos.filter((p) => p.acct === 'stmt:' + r.a.id).map((p) => p.isin || p.ticker)); for (const c of st.closed || []) if (!heldN.has(c.isin || c.name)) goneRealised += Number(c.result) || 0; } }
  return { rows: rows.sort((a, b) => b.value - a.value), goneRealised };
}
function aumPnlHtml(S) {
  const H = aumHoldingRows(S); if (!H.rows.length) return '';
  const known = H.rows.filter((r) => r.cost != null);
  const unreal = known.reduce((s2, r) => s2 + r.unreal, 0), costSum = known.reduce((s2, r) => s2 + r.cost, 0);
  const realised = H.rows.reduce((s2, r) => s2 + r.realised, 0) + H.goneRealised;
  const today = H.rows.filter((r) => r.d1 != null).reduce((s2, r) => s2 + r.d1, 0);
  const fd = (t) => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' }) : '—');
  const held = (t) => { if (!t) return ''; const d = Math.floor((Date.now() - t) / 864e5); return d >= 365 ? `${(d / 365).toFixed(1)} yrs` : d >= 30 ? `${Math.round(d / 30)} mths` : `${d} days`; };
  const rows = H.rows.map((r) => `<tr><td><div class="row g8" style="min-width:0">${holdingLogo(r.p, 18)}<div class="col" style="min-width:0"><span class="t">${esc(r.name)}</span><span class="smuted" style="font-size:11px">${esc(r.p.ysym || r.p.ticker || '')}${r.live ? '' : ' · statement price'}</span></div></div></td>
    <td class="mono r">${r.qty ? +r.qty.toFixed(4) : '—'}</td><td class="mono r">${r.cost != null && r.qty ? gbp(r.cost / r.qty, 2) : '—'}</td><td class="r"><span class="mono">${fd(r.firstAt)}</span><br><small class="smuted">${held(r.firstAt)}</small></td>
    <td class="mono r">${gbp(r.value)}</td><td class="mono r ${r.d1 != null ? chgCls(r.d1) : ''}">${r.d1 != null ? sgn(r.d1) : '—'}</td>
    <td class="mono r ${r.unreal != null ? chgCls(r.unreal) : ''}">${r.unreal != null ? sgn(r.unreal) : '—'}<br><small>${r.unreal != null && r.cost ? pct(r.unreal / r.cost * 100) : ''}</small></td>
    <td class="mono r ${r.realised ? chgCls(r.realised) : 'muted'}">${r.realised ? sgn(r.realised) : '—'}</td><td class="mono r ${r.y1 != null ? chgCls(r.y1) : 'muted'}">${r.y1 != null ? pct(r.y1) : '—'}</td></tr>`).join('');
  const tile = (l, v, sub, cls = '') => `<div class="col g4"><span class="lbl">${l}</span><b class="mono ${cls}" style="font-size:20px">${v}</b><span class="smuted" style="font-size:11px">${sub}</span></div>`;
  const missingCost = H.rows.length - known.length;
  return `<section class="card col g12"><div class="row between wrap g8"><span class="lbl">Profit &amp; loss · by holding</span><span class="smuted" style="font-size:11px">Live prices · ${H.rows.filter((r) => r.live).length} of ${H.rows.length} holdings priced live</span></div>
    <div class="row g24 wrap">${tile('Unrealised', sgn(unreal), costSum ? `${pct(unreal / costSum * 100)} on ${gbp(costSum)} invested${missingCost ? ` · ${missingCost} without a cost` : ''}` : 'needs purchase prices', chgCls(unreal))}${tile('Realised', realised ? sgn(realised) : '£0', 'from shares sold', chgCls(realised))}${tile('Total profit', sgn(unreal + realised), 'unrealised + realised', chgCls(unreal + realised))}${tile('Today', sgn(today), 'last trading session', chgCls(today))}</div>
    <div style="overflow-x:auto"><table class="tt pnltab"><colgroup><col style="width:24%"><col><col><col><col><col><col><col><col></colgroup><thead><tr><th>Holding</th><th class="r">Units</th><th class="r">Avg cost</th><th class="r">First bought</th><th class="r">Value now</th><th class="r">Today</th><th class="r">Unrealised</th><th class="r">Realised</th><th class="r">1 year</th></tr></thead><tbody>${rows}</tbody></table></div>
    <span class="help">Value now = units × the latest market price (about 15 minutes delayed), converted to pounds. Cost and first purchase come from the trade history (CSV or API) or, for PDF statements, from each purchase listed in the statement. Realised = sale proceeds minus the average cost of the shares sold.</span></section>`;
}
function aumView() {
  const M = aumModel(); const S = aumScope(M); const tot = M.total || 1;
  const tile = (l, v, sub, cls = '') => `<div class="kpi"><span class="kl">${l}</span><span class="kv mono ${cls}">${v}</span><span class="ks">${sub}</span></div>`;
  const manV = S.man.reduce((s, r) => s + r.value, 0); const owners = new Set(S.man.map((r) => r.owner));
  const MP = ((D.cache.perf || {}).managed || {}).all; const g = MP && MP.groups && MP.groups.all;
  const y1 = g && g.y1 ? g.y1.pct : null; const sp1 = MP && MP.bench && MP.bench['^GSPC'] ? MP.bench['^GSPC'].y1 : null;
  const manH = aumHoldingRows({ ...S, rows: S.man, pos: aumScope({ ...M }).sel === 'managed' ? S.pos : [...(D.cache.familyPositions || []).filter((p) => S.man.some((r) => r.a.id === p.acct)), ...S.man.filter((r) => !(D.cache.familyPositions || []).some((p) => p.acct === r.a.id)).flatMap((r) => statementPositions(r.a))] });
  const hasD1 = S.man.some((r) => r.d1 != null) || manH.rows.some((r) => r.d1 != null);
  const d1 = S.man.some((r) => r.d1 != null) ? S.man.filter((r) => r.d1 != null).reduce((s, r) => s + r.d1, 0) : manH.rows.filter((r) => r.d1 != null).reduce((s, r) => s + r.d1, 0);
  const mk = manH.rows.filter((r) => r.cost != null); const manUnreal = mk.reduce((s, r) => s + r.unreal, 0), manCost = mk.reduce((s, r) => s + r.cost, 0);
  const manReal = manH.rows.reduce((s, r) => s + r.realised, 0) + manH.goneRealised;
  const hero = `<section class="hero">${tile('Total AUM', gbp(M.total), `${M.accts.length} accounts · yours and managed`)}${tile('Managed for others', gbp(manV), `${S.man.length} account${S.man.length === 1 ? '' : 's'} · ${owners.size} ${owners.size === 1 ? 'person' : 'people'} · ${(manV / tot * 100).toFixed(0)}% of AUM`)}${tile('Managed · last session', hasD1 ? sgn(d1) : '—', hasD1 && manV ? pct(d1 / Math.max(1, manV - d1) * 100) : 'after the next price update', chgCls(d1))}${y1 != null ? tile('Managed · 1 year', pct(y1), g && g.y1 && g.y1.abs != null ? sgn(g.y1.abs) + ' gain' : '', chgCls(y1)) : tile('Managed · profit', manCost ? sgn(manUnreal + manReal) : '—', manCost ? `${sgn(manUnreal)} unrealised · ${sgn(manReal)} realised` : 'needs purchase prices', chgCls(manUnreal + manReal))}${tile('vs S&amp;P 500 · 1 year', y1 != null && sp1 != null ? `${y1 - sp1 >= 0 ? '+' : '−'}${Math.abs(y1 - sp1).toFixed(1)} pts` : '—', sp1 != null ? `S&amp;P ${pct(sp1)} in £` : '', y1 != null && sp1 != null ? chgCls(y1 - sp1) : '')}${tile('Yours', gbp(M.byOwner.You || 0), 'in your net worth')}</section>`;
  const chip = (id, label, v) => `<button class="tabchip ${S.sel === id ? 'on' : ''}" data-act="aumSel" data-arg="${esc(id)}" style="padding:0 14px">${label} <span class="mono muted">${gbp(v)}</span></button>`;
  const chips = `<div class="row g8 wrap">${S.man.length ? chip('managed', 'All managed', manV) : ''}${S.man.map((r) => chip(r.a.id, `${esc(r.owner)} · ${esc(r.a.type.replace(/ · .*$/, ''))}`, r.value)).join('')}${chip('everything', 'Everything incl. yours', M.total)}</div>`;
  let body;
  if (S.sel === 'everything') body = aumPnlHtml(S) + aumAllocation(S) + aumCombinedHtml(M);
  else {
    const perfParts = S.perf ? `${aumPerfChart(S.perf)}<div class="grid2">${aumPeriodTable(S.perf)}${aumMonthly(S.perf) || aumValueHistory(S.rows)}</div>` : `${aumValueHistory(S.rows)}<div class="help">Returns and the comparison with the S&amp;P 500 and other indices need this account's trade history: import its Trading 212 CSV (Settings → Accounts) or connect it with an API key and name the owner. Statements alone show holdings but not returns.</div>`;
    body = `${perfParts}${aumPnlHtml(S)}${aumAllocation(S)}`;
  }
  const stale = S.rows.filter((r) => statementNeedsReimport(r.a));
  const warn = stale.length ? `<div class="warnbox row between wrap g8"><span>⚠ ${stale.map((r) => esc(r.owner + '\'s ' + r.a.type.replace(/ · .*$/, ''))).join(', ')}: the statement was read by an older version that mixed up its columns. Import the PDF again (Settings → Accounts → Import statement) to get correct holdings, purchase dates and profit.</span></div>` : '';
  const intro = S.man.length ? '' : `<div class="help">No managed accounts yet. Add the accounts you look after for other people below — they're tracked here with their own returns and kept out of your net worth.</div>`;
  return `<div class="col g16 fade">${pageHead('AUM', 'Accounts you manage for other people — performance against the markets, what they hold and how it is split')}${hero}${warn}${intro}<span class="lbl">Clients</span>${aumClients(M, S)}${chips}${body}</div>`;
}

// ---------- Sector deep-dive (click a sector) ----------
const REGION_FLAG = { uk: 'UK', eu: 'Europe', us: 'US' };
function sectorModalHtml() {
  const key = UI.sector; const S = D.cache.sectors || {}; const row = (S.list || []).find((x) => x.key === key); if (!row) return '';
  const R = (D.cache.sectorDeep || {})[key]; const busy = UI.deepBusy === key; const g = row.sig || {};
  const X = sectorExposure(); const w = S.weights || {}; const wsum = Object.values(w).reduce((a, b) => a + b, 0);
  const you = X.inSectors ? (X.by[key] || 0) / X.inSectors * 100 : null, mkt = wsum && w[key] != null ? w[key] / wsum * 100 : null;
  const f1 = (v, d = 1) => (v == null || !isFinite(v) ? '—' : v.toFixed(d));
  const kv = (l, v, sub = '') => `<div class="col"><span class="lbl">${l}</span><span class="mono" style="font-size:16px">${v}</span>${sub ? `<span class="smuted" style="font-size:11px">${sub}</span>` : ''}</div>`;
  const head = `<div class="kvgrid">${kv('Signal', `<span class="sig ${String(g.stance || 'neutral').toLowerCase()}">${esc(g.stance || '—')}</span>`)}${kv('3M vs S&P', g.rs3 != null ? `${g.rs3 >= 0 ? '+' : '−'}${Math.abs(g.rs3).toFixed(1)} pts` : '—')}${kv('12M vs S&P', g.rs12 != null ? `${g.rs12 >= 0 ? '+' : '−'}${Math.abs(g.rs12).toFixed(1)} pts` : '—', 'excluding the last month')}${kv('Trend', g.trendUp ? '<span class="pos">▲ Up</span>' : '<span class="neg">▼ Down</span>', row.vs200 != null ? `${row.vs200 >= 0 ? '+' : '−'}${Math.abs(row.vs200).toFixed(1)}% vs 200-day` : '')}${kv('Valuation', esc(g.val || '—'), g.pe ? `P/E ${g.pe.toFixed(1)}` : '')}${kv('You vs market', you != null && mkt != null ? `${you.toFixed(1)}% / ${mkt.toFixed(1)}%` : '—', 'your holdings / S&P 500')}</div>${g.why ? `<div class="help" style="margin-top:-4px">${esc(g.why)}.${g.valWhy ? ' ' + esc(g.valWhy) + '.' : ''}</div>` : ''}`;
  let body;
  if (!R) body = `<div class="empty" style="padding:24px;text-align:center">${busy ? `<b>Analysing ${esc(row.name)}…</b><br><span class="smuted">${esc(((D.cache.status || {}).sectorDeep || {}).info || 'Loading prices, company reports and news')}</span>` : `<button class="btn primary" data-act="analyseSector" data-arg="${esc(key)}">Find the best UK, European and US stocks in ${esc(row.name)}</button><br><span class="smuted">Checks each company's financial reports, price trend and news — takes about a minute.</span>`}</div>`;
  else {
    const mode = R.mode === 'turnaround';
    const themes = (R.themes || []).length ? `<div class="themegrid2">${R.themes.map((t) => `<div class="card col g8 thm"><div class="row between"><b>${esc(t.name)}</b><span class="sig ${t.effect > 0 ? 'favour' : t.effect < 0 ? 'avoid' : t.focus ? 'watch' : 'neutral'}" title="${t.focus ? 'A lot of news on this — read it to judge whether it helps or hurts' : ''}">${t.effect > 0 ? 'Tailwind' : t.effect < 0 ? 'Headwind' : t.focus ? 'In the news' : 'Quiet'}</span></div><span class="smuted" style="font-size:12px">${esc(t.detail)}</span>${(t.stories || []).slice(0, 3).map((n) => `<a class="story" ${n.link ? `data-act="openExt" data-arg="${esc(n.link)}"` : ''}>${esc(n.title)}<small>${esc(n.source || '')}${n.at ? ' · ' + ago(n.at) : ''}</small></a>`).join('')}</div>`).join('')}</div>` : '';
    const chip = (l) => `<span class="valc ${String(l).replace(/\s/g, '').toLowerCase()}">${esc(l)}</span>`;
    const bar = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="scorebar"><i style="width:${v}%;background:${v >= 65 ? 'var(--pos)' : v <= 35 ? 'var(--neg)' : 'var(--txt2)'}"></i></span><small class="mono">${v}</small>`);
    const rows = R.list.slice(0, UI.deepAll ? 60 : 12).map((x, i) => {
      const f = x.f || {}; const open = UI.deepOpen === x.sym;
      const flags = [...(x.trap || []).map((t) => '⚠ ' + t), x.earningsIn != null && x.earningsIn <= 14 ? `Results in ${x.earningsIn}d` : ''].filter(Boolean);
      const detail = open ? `<tr class="deepdet"><td colspan="9">${investHtml(longInvestCtx(x, R.name))}<div class="grid2" style="margin-top:10px"><div class="col g8"><span class="lbl">Why it ranks here</span>${x.reasons.length ? `<ul class="rsn">${x.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '<span class="smuted">No standout strengths — ranked on the figures available.</span>'}
        ${(x.trap || []).length ? `<div class="warnbox">Possible value trap: ${esc(x.trap.join(', '))}. Cheap shares can stay cheap when the business is shrinking.</div>` : ''}
        <span class="lbl" style="margin-top:6px">Recent news</span>${(x.news || []).length ? x.news.map((n) => `<a class="story" ${n.link ? `data-act="openExt" data-arg="${esc(n.link)}"` : ''}>${esc(n.title)}<small>${esc(n.source || '')}${n.at ? ' · ' + ago(n.at) : ''}</small></a>`).join('') : '<span class="smuted">No recent headlines found.</span>'}</div>
        <div class="col g8"><span class="lbl">From its financial reports</span><table class="tt fin"><tbody>
          <tr><td>Forward P/E</td><td class="mono r">${f1(f.fpe)}</td><td class="smuted r">median ${f1(R.medians && R.medians.fpe)}</td></tr><tr><td>P/E (last 12 months)</td><td class="mono r">${f1(f.pe)}</td><td class="smuted r">median ${f1(R.medians && R.medians.pe)}</td></tr>
          <tr><td>EV / EBITDA</td><td class="mono r">${f1(f.evEbitda)}</td><td class="smuted r">median ${f1(R.medians && R.medians.ev)}</td></tr><tr><td>Price / book</td><td class="mono r">${f1(f.pb)}</td><td></td></tr>
          <tr><td>Dividend yield</td><td class="mono r">${f.divYield != null ? f1(f.divYield) + '%' : '—'}</td><td></td></tr><tr><td>Return on equity</td><td class="mono r">${f.roe != null ? f1(f.roe, 0) + '%' : '—'}</td><td></td></tr>
          <tr><td>Operating margin</td><td class="mono r">${f.opMargin != null ? f1(f.opMargin, 0) + '%' : '—'}</td><td></td></tr><tr><td>Debt / equity</td><td class="mono r">${f.de != null ? f1(f.de, 0) + '%' : '—'}</td><td></td></tr>
          <tr><td>Free cash flow</td><td class="mono r ${f.fcf != null ? chgCls(f.fcf) : ''}">${f.fcf != null ? (f.fcf >= 0 ? '' : '−') + (Math.abs(f.fcf) / 1e9).toFixed(2) + 'bn ' + esc(f.finCurrency || '') : '—'}</td><td></td></tr>
          <tr><td>Sales growth (yr)</td><td class="mono r ${chgCls(f.revGrowth)}">${f.revGrowth != null ? pct(f.revGrowth) : '—'}</td><td></td></tr><tr><td>Earnings growth (yr)</td><td class="mono r ${chgCls(f.epsGrowth)}">${f.epsGrowth != null ? pct(f.epsGrowth) : '—'}</td><td></td></tr>
          <tr><td>From 1-year high</td><td class="mono r">${x.t ? pct(x.t.fromHigh) : '—'}</td><td></td></tr><tr><td>1 month vs sector</td><td class="mono r ${x.t ? chgCls(x.t.rs1m) : ''}">${x.t && x.t.rs1m != null ? `${x.t.rs1m >= 0 ? '+' : '−'}${Math.abs(x.t.rs1m).toFixed(1)} pts` : '—'}</td><td></td></tr></tbody></table>
        <div class="row g8 wrap"><button class="btn sm primary" data-act="openExt" data-arg="${esc(tvUrl(x.sym))}">Chart in TradingView</button><button class="btn sm" data-act="pickSym" data-arg="${esc(x.sym)}">Chart in YASH</button><button class="btn sm" data-act="watchAdd" data-arg="${esc(x.sym)}">${(D.settings.watchlist || []).includes(x.sym) ? 'On watchlist' : 'Add to watchlist'}</button></div></div></div><div style="margin-top:12px">${streetHtml(x.sym, { days: 252, currency: x.currency || f.currency })}</div></td></tr>` : '';
      return `<tr class="click${open ? ' on' : ''}" data-act="deepOpen" data-arg="${esc(x.sym)}"><td class="mono smuted">${i + 1}</td><td><div class="col" style="min-width:0"><span class="row g8"><span class="t">${esc(x.name)}</span>${x.held ? '<b class="mine">HELD</b>' : ''}</span><span class="smuted" style="font-size:11px">${esc(x.sym)} · ${REGION_FLAG[x.region] || ''}${x.industry ? ' · ' + esc(x.industry) : ''}</span>${streetChip(x.street)}</div></td>
        <td class="mono r"><b style="font-size:15px">${x.score}</b></td><td>${chip(x.valueLabel)}<small class="mono">${f.fpe > 0 ? 'fwd P/E ' + f1(f.fpe) : f.evEbitda > 0 ? 'EV/EBITDA ' + f1(f.evEbitda) : ''}</small></td><td>${bar(x.quality)}</td><td>${bar(x.growth)}</td><td>${bar(mode ? x.turn : x.momentum)}</td>
        <td class="mono r ${chgCls(x.upside)}">${x.upside != null ? pct(x.upside) : '—'}</td><td class="flagcell">${flags.length ? `<span class="flag" title="${esc(flags.join(' · '))}">${esc(flags[0])}${flags.length > 1 ? ' +' + (flags.length - 1) : ''}</span>` : '<span class="smuted">—</span>'}</td></tr>${detail}`;
    }).join('');
    body = `${themes ? `<span class="lbl">Themes &amp; economy</span>${themes}` : ''}
      <div class="row between wrap g8"><div class="col g4"><span class="lbl">${mode ? 'Best turnaround candidates' : 'Strongest companies'} · ${R.count} UK, European &amp; US companies</span><span class="smuted" style="font-size:12px">${R.sig ? `Based on the sector's signal when checked (${esc(R.sig.stance)}, trend ${R.sig.trendUp ? 'up' : 'down'}). ` : ''}${mode ? 'The sector is weak, so this looks for good businesses that are cheap against their peers and starting to recover — and marks likely value traps.' : 'The sector is strong, so this favours companies leading it, with solid finances and reasonable prices.'} Click a company for the details.</span></div>${R.list.length > 12 ? `<button class="btn sm" data-act="deepAll">${UI.deepAll ? 'Top 12' : `All ${R.list.length}`}</button>` : ''}</div>
      <div style="overflow-x:auto"><table class="tt deeptab"><colgroup><col style="width:3%"><col style="width:27%"><col style="width:6%"><col style="width:14%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:8%"><col style="width:12%"></colgroup><thead><tr><th></th><th>Company</th><th class="r" title="Overall score out of 100">Score</th><th title="Valuation against the other companies in this sector: forward and trailing P/E, EV/EBITDA, price/book, free-cash-flow and dividend yields">Value vs peers</th><th title="Return on equity, operating margin, debt, free cash flow — against peers">Quality</th><th title="Sales and earnings growth against peers">Growth</th><th title="${mode ? 'Signs of a turn: back above the 50-day average, beating the sector this month, rising 20-day average, higher low' : '12-month strength against the sector, above the 200-day average'}">${mode ? 'Turning' : 'Momentum'}</th><th class="r" title="Analysts' average target vs the price">Analysts</th><th>Watch out</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="help">${R.fundNote ? `<b>${esc(R.fundNote)}.</b> ` : ''}Financial figures: Yahoo Finance (from company reports) for ${R.fundOk} of ${R.count} companies · news: Yahoo Finance and your news feeds · themes: recent news coverage and market data (US yields, Brent crude). Scores compare each company with its sector peers; checked ${ago(R.at)}. A research aid, not advice — read the company's own results before investing.</div>`;
  }
  return `<div class="scrim" data-act="sectorScrim"><div class="modal fade secmodal" role="dialog" aria-label="${esc(row.name)} sector">
    <div class="row between" style="padding:16px 20px;border-bottom:1px solid var(--line)"><div class="col g4"><span style="font:500 20px var(--head)">${esc(row.name)}</span><span class="smuted mono">${esc(row.sym)} · US sector fund · companies from the UK, Europe and the US</span></div>
    <div class="row g8">${R || busy ? `<button class="btn sm" data-act="analyseSector" data-arg="${esc(key)}" ${busy ? 'disabled' : ''}>${busy ? 'Checking…' : '↻ Refresh with latest data'}</button>` : ''}<button class="btn sm" data-act="pickSym" data-arg="${esc(row.sym)}">Sector chart</button><button class="btn iconbtn" data-act="closeSector" aria-label="Close">✕</button></div></div>
    <div class="col" style="padding:16px 20px;overflow:auto;gap:14px">${head}${body}</div></div></div>`;
}

// ---------- Street view: analysts, owners, insiders and data-based price ranges for one stock ----------
const PROJ_DAYS = [5, 10, 20, 40, 63, 126, 252];
function stockInfo(sym) { return (D.cache.stockInfo || {})[sym] || null; }
function ensureResearch(sym, force) {
  UI.resBusy = UI.resBusy || {};
  if (!window.yash.stockResearch) return;
  const have = stockInfo(sym);
  if (UI.resBusy[sym] || (!force && have && Date.now() - have.at < 12 * 3600e3)) return;
  if (!force && UI.resTried && UI.resTried[sym] && Date.now() - UI.resTried[sym] < 10 * 60e3) return;   // don't hammer after a failure
  UI.resBusy[sym] = true; UI.resTried = { ...(UI.resTried || {}), [sym]: Date.now() };
  setTimeout(async () => {
    const r = await window.yash.stockResearch(sym, !!force);
    UI.resBusy[sym] = false;
    if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; } else toast('Research not available: ' + r.error);
    // Keep anything typed into the "Have you invested?" form while the research loads.
    const ids = ['inv-units', 'inv-price', 'inv-date']; const kept = ids.map((id) => { const el = document.getElementById(id); return el ? el.value : null; }); const focus = document.activeElement && document.activeElement.id;
    renderOverlay();
    ids.forEach((id, i) => { const el = document.getElementById(id); if (el && kept[i] != null) el.value = kept[i]; });
    if (focus && ids.includes(focus)) { const el = document.getElementById(focus); if (el) el.focus(); }
  }, 0);
}
function nearDays(d) { return PROJ_DAYS.reduce((b, v) => (Math.abs(v - d) < Math.abs(b - d) ? v : b), PROJ_DAYS[0]); }
function streetHtml(sym, { days = 252, currency = '', label = '' } = {}) {
  const I = stockInfo(sym); ensureResearch(sym);
  if (!I) return `<section class="card col g8"><span class="lbl">Analysts, big investors &amp; price ranges</span><span class="smuted">${UI.resBusy && UI.resBusy[sym] ? 'Loading analyst forecasts, institutional holders, insider trades and five years of prices…' : 'Not loaded yet.'}</span></section>`;
  const st = I.street || {}; const f = I.f || {}; const ccy = currency || I.currency || f.currency || '';
  const P = (I.proj || {})[nearDays(days)] || {}; const A = P.analyst || {}; const px = P.price || I.price;
  const f1 = (v, d = 1) => (v == null || !isFinite(v) ? '—' : v.toFixed(d));
  const big = (n) => (n == null ? '—' : Math.abs(n) >= 1e9 ? (n / 1e9).toFixed(1) + 'bn' : Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1) + 'm' : Math.abs(n) >= 1e3 ? (n / 1e3).toFixed(0) + 'k' : String(Math.round(n)));
  const d = (ms) => (ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' }) : '');
  // Analysts
  const R = st.ratings; const seg = R && R.total ? [['strongBuy', 'Strong buy', 'var(--pos)'], ['buy', 'Buy', 'color-mix(in srgb, var(--pos) 55%, transparent)'], ['hold', 'Hold', 'var(--txt3)'], ['sell', 'Sell', 'color-mix(in srgb, var(--neg) 55%, transparent)'], ['strongSell', 'Strong sell', 'var(--neg)']] : [];
  const rbar = seg.length ? `<div class="ratebar">${seg.filter(([k]) => R[k]).map(([k, l, c]) => `<i style="flex:${R[k]};background:${c}" title="${l}: ${R[k]}"></i>`).join('')}</div><div class="row g12 wrap smuted" style="font-size:11px">${seg.map(([k, l]) => `<span>${l} <b class="mono">${R[k]}</b></span>`).join('')}</div>` : '';
  const est = (st.estimates || []).filter((e) => e.period === '0y' || e.period === '+1y');
  const estRows = est.map((e) => `<tr><td>${e.period === '0y' ? 'This yr' : 'Next yr'}${e.end ? ` <small class="smuted">to ${esc(e.end.slice(0, 7))}</small>` : ''}</td><td class="mono r">${f1(e.eps, 2)}</td><td class="mono r ${chgCls(e.epsGrowth)}">${e.epsGrowth != null ? pct(e.epsGrowth) : '—'}</td><td class="mono r ${chgCls(e.revGrowth)}">${e.revGrowth != null ? pct(e.revGrowth) : '—'}</td><td class="mono r">${e.epsAnalysts || '—'}</td></tr>`).join('');
  const up = (st.estimates || []).reduce((a, e) => a + (e.up30 || 0), 0), dn = (st.estimates || []).reduce((a, e) => a + (e.down30 || 0), 0);
  const analysts = `<section class="card col g8"><span class="lbl">What analysts expect${A.n ? ` · ${A.n} analysts` : ''}</span>
    ${A.consensus ? `<div class="row g8"><b style="font-size:16px">${esc(A.consensus)}</b>${A.recMean != null ? `<span class="smuted mono">average rating ${A.recMean.toFixed(1)} (1 = strong buy, 5 = strong sell)</span>` : ''}</div>` : '<span class="smuted">No analyst rating published.</span>'}
    ${rbar}
    ${A.mean != null ? `<div class="kvgrid three"><div class="col"><span class="lbl">Lowest target</span><span class="mono">${fmtCcy(A.low, ccy)}</span><span class="smuted mono ${chgCls(A.lowUp)}" style="font-size:11px">${A.lowUp != null ? pct(A.lowUp) : ''}</span></div><div class="col"><span class="lbl">Average target</span><span class="mono" style="font-size:16px">${fmtCcy(A.mean, ccy)}</span><span class="mono ${chgCls(A.upside)}" style="font-size:11px">${pct(A.upside)} from ${fmtCcy(px, ccy)}</span></div><div class="col"><span class="lbl">Highest target</span><span class="mono">${fmtCcy(A.high, ccy)}</span><span class="smuted mono ${chgCls(A.highUp)}" style="font-size:11px">${A.highUp != null ? pct(A.highUp) : ''}</span></div></div>` : ''}
    ${estRows ? `<table class="tt fin"><colgroup><col style="width:22%"><col><col style="width:20%"><col style="width:20%"><col></colgroup><thead><tr><th>Forecast</th><th class="r">EPS</th><th class="r">EPS growth</th><th class="r">Sales growth</th><th class="r">Analysts</th></tr></thead><tbody>${estRows}</tbody></table>` : ''}
    <div class="smuted" style="font-size:12px">${up || dn ? `Forecast changes in the last 30 days: <b class="pos">${up} raised</b> · <b class="neg">${dn} cut</b>. ` : ''}${st.beats ? `Beat the forecast in ${st.beats.beat} of the last ${st.beats.of} quarters (average surprise ${pct(st.beats.avgSurprise)}).` : ''}</div>
    ${(st.changes || []).length ? `<div class="col g4">${st.changes.slice(0, 4).map((c) => `<span class="smuted" style="font-size:12px"><b>${esc(c.firm)}</b> ${esc(c.action === 'up' ? 'upgraded' : c.action === 'down' ? 'downgraded' : c.action === 'init' ? 'started at' : 'rated')} ${c.from && c.action !== 'init' ? esc(c.from) + ' → ' : ''}${esc(c.to)} · ${d(c.at)}</span>`).join('')}</div>` : ''}
  </section>`;
  // Owners
  const N = st.insiderNet || {};
  const owners = `<section class="card col g8"><span class="lbl">Who owns it · banks, funds &amp; insiders</span>
    <div class="kvgrid three"><div class="col"><span class="lbl">Institutions</span><span class="mono" style="font-size:16px">${st.instPct != null ? f1(st.instPct) + '%' : '—'}</span><span class="smuted" style="font-size:11px">${st.instCount ? Math.round(st.instCount).toLocaleString('en-GB') + ' holders' : 'of shares'}</span></div><div class="col"><span class="lbl">Insiders</span><span class="mono" style="font-size:16px">${st.insiderPct != null ? f1(st.insiderPct) + '%' : '—'}</span><span class="smuted" style="font-size:11px">directors &amp; staff</span></div><div class="col"><span class="lbl">Top holders</span><span class="mono" style="font-size:16px">${st.holdersAdding != null ? `<span class="pos">${st.holdersAdding}↑</span> <span class="neg">${st.holdersCutting}↓</span>` : '—'}</span><span class="smuted" style="font-size:11px">added / cut last filing</span></div></div>
    ${(st.institutions || []).length ? `<table class="tt fin"><colgroup><col style="width:42%"><col><col><col style="width:18%"></colgroup><thead><tr><th>Largest institutions</th><th class="r">Stake</th><th class="r">Change</th><th class="r">As of</th></tr></thead><tbody>${st.institutions.slice(0, 6).map((h) => `<tr><td>${esc(h.name)}</td><td class="mono r">${h.pct != null ? f1(h.pct, 2) + '%' : '—'}</td><td class="mono r ${chgCls(h.change)}">${h.change != null ? pct(h.change) : '—'}</td><td class="smuted r">${h.asOf ? new Date(h.asOf).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) : ''}</td></tr>`).join('')}</tbody></table>` : '<span class="smuted">No institutional holder list published for this company.</span>'}
    ${N.buys != null || N.sells != null ? `<div class="smuted" style="font-size:12px">Insider trades, last 6 months: <b class="pos">${N.buys || 0} buy${N.buys === 1 ? '' : 's'}</b>${N.buyShares ? ` (${big(N.buyShares)} shares)` : ''} · <b class="neg">${N.sells || 0} sell${N.sells === 1 ? '' : 's'}</b>${N.sellShares ? ` (${big(N.sellShares)} shares)` : ''}${N.netPct != null ? ` · net ${pct(N.netPct)} of insider shares` : ''}.</div>` : ''}
    ${(st.insiderTrades || []).filter((t) => t.kind === 'Buy' || t.kind === 'Sell').slice(0, 4).map((t) => `<span class="smuted" style="font-size:12px"><b class="${t.kind === 'Buy' ? 'pos' : 'neg'}">${t.kind}</b> ${esc(t.who)}${t.role ? ` (${esc(t.role)})` : ''} · ${big(t.shares)} shares${t.value ? ' · ' + big(t.value) + ' ' + esc(ccy.replace('GBp', 'GBP')) : ''} · ${d(t.at)}</span>`).join('')}
    <span class="help">Holdings come from quarterly filings (13F in the US, shareholder notices in the UK and Europe), so they can be up to three months old. Insider sales are often for tax or planned reasons; buys are the rarer signal.</span>
  </section>`;
  // Ranges
  const rg = P.range; const H = P.hist; const lab = label || (P.days >= 252 ? '12 months' : P.days >= 126 ? '6 months' : P.days >= 63 ? '3 months' : `${P.days} trading days`);
  const ranges = `<section class="card col g8"><span class="lbl">Price ranges from the data · next ${esc(lab)}</span>
    ${rg ? `<div class="kvgrid three"><div class="col"><span class="lbl">Usual range (2 in 3)</span><span class="mono">${fmtCcy(rg.lo68, ccy)} – ${fmtCcy(rg.hi68, ccy)}</span><span class="smuted" style="font-size:11px">±${rg.movePct.toFixed(1)}% · from ${f1(P.annualVol, 0)}% yearly volatility</span></div><div class="col"><span class="lbl">Wide range (19 in 20)</span><span class="mono">${fmtCcy(rg.lo95, ccy)} – ${fmtCcy(rg.hi95, ccy)}</span></div><div class="col"><span class="lbl">Analysts' average</span><span class="mono">${A.mean != null ? fmtCcy(A.mean, ccy) : '—'}</span><span class="smuted" style="font-size:11px">${A.mean != null ? (A.mean > rg.hi68 ? 'above the usual range — optimistic' : A.mean < rg.lo68 ? 'below the usual range' : 'inside the usual range') : ''}</span></div></div>` : '<span class="smuted">Not enough price history.</span>'}
    ${H ? `<div class="smuted" style="font-size:12px">In the past ${H.years.toFixed(1)} years, over any ${esc(lab)} it rose <b>${Math.round(H.upPct)}%</b> of the time. Typical result ${pct(H.median)}; the middle half of outcomes ran from ${pct(H.p25)} to ${pct(H.p75)}.</div>` : ''}
    <span class="help">The ranges assume the price keeps moving as much as it has over the past year, with no up or down bias. They are estimates of spread, not predictions. The past results are this stock's own history.</span>
  </section>`;
  return `<div class="col g12"><div class="row between"><span class="lbl">Research · ${esc(sym)}</span><span class="row g8"><span class="smuted" style="font-size:11px">Yahoo Finance · ${ago(I.at)}</span><button class="btn sm" data-act="researchRefresh" data-arg="${esc(sym)}" ${UI.resBusy && UI.resBusy[sym] ? 'disabled' : ''}>${UI.resBusy && UI.resBusy[sym] ? 'Loading…' : '↻'}</button></span></div>
    ${(I.errors || []).length ? `<div class="help">Some data couldn't be loaded: ${esc(I.errors.join(' · '))}</div>` : ''}<div class="grid2">${analysts}${owners}</div>${flowCard(I)}${ranges}</div>`;
}

function streetChip(s) {
  if (!s) return '';
  const bits = [];
  if (s.instPct != null) bits.push(`Institutions ${s.instPct.toFixed(0)}%`);
  if (s.adding != null && (s.adding || s.cutting)) bits.push(`${s.adding} top holders added · ${s.cutting} cut`);
  const n = s.insiderNet || {}; if ((n.buys || 0) + (n.sells || 0)) bits.push((n.buys || 0) > (n.sells || 0) ? `Insiders buying (${n.buys})` : `Insiders selling (${n.sells})`);
  return bits.length ? `<span class="smuted" style="font-size:10.5px">${esc(bits.join(' · '))}</span>` : '';
}
function flowCard(I) {
  const F = I && I.flow; if (!F) return '';
  const f2 = (v) => (v == null ? '—' : (Math.abs(v) < 0.005 ? 0 : v).toFixed(2));
  const kv = (l, v, sub, cls = '') => `<div class="col"><span class="lbl">${l}</span><span class="mono ${cls}" style="font-size:16px">${v}</span><span class="smuted" style="font-size:11px">${sub}</span></div>`;
  const read = [];
  if (F.volTrend != null) read.push(F.volTrend > 1.3 ? 'trading much more than usual' : F.volTrend < 0.75 ? 'trading quietly' : 'normal volume');
  if (F.upDown != null) read.push(F.upDown > 1.25 ? 'heavier volume on up days (buyers in control)' : F.upDown < 0.8 ? 'heavier volume on down days (sellers in control)' : 'balanced up/down volume');
  if (F.rsi != null && (F.rsi > 70 || F.rsi < 30)) read.push(F.rsi > 70 ? 'overbought on RSI' : 'oversold on RSI');
  return `<section class="card col g8"><span class="lbl">Trading volume &amp; money flow · last 20 days</span>
    <div class="kvgrid">${kv('Volume vs norm', F.volTrend != null ? F.volTrend.toFixed(2) + '×' : '—', '20-day vs 100-day', F.volTrend > 1.15 ? 'pos' : '')}${kv('Up / down volume', f2(F.upDown), 'above 1 = buying pressure', F.upDown > 1.1 ? 'pos' : F.upDown < 0.9 ? 'neg' : '')}${kv('Money flow', f2(F.cmf), 'Chaikin, −1 to +1', F.cmf > 0.05 ? 'pos' : F.cmf < -0.05 ? 'neg' : '')}${kv('On-balance volume', F.obvTrend != null ? (F.obvTrend > 0 ? 'Rising' : 'Falling') : '—', '20-day direction', F.obvTrend > 0 ? 'pos' : F.obvTrend < 0 ? 'neg' : '')}${kv('RSI 14', F.rsi != null ? Math.round(F.rsi) : '—', '70+ stretched, 30− oversold')}${kv('Trend', `${F.above20 ? '▲' : '▼'} ${F.above50 ? '▲' : '▼'} ${F.above200 ? '▲' : '▼'}`, 'vs 20 · 50 · 200-day avg')}</div>
    ${read.length ? `<span class="smuted" style="font-size:12px">Reading: ${esc(read.join('; '))}.</span>` : ''}</section>`;
}
// ---------- "Have you invested?" and tracked trades ----------
const TRK = () => D.local.tracked || [];
function perOf(ccy) { const c = String(ccy || ''); return c === 'GBp' || c === 'GBX' ? 100 : (c.toUpperCase() === 'GBP' ? 1 : gbpPerCcy(c)); }
function unitWord(ccy) { return ccy === 'GBp' || ccy === 'GBX' ? 'pence' : (ccy || ''); }
// o: { sym, name, currency, price, kind: 'swing'|'long', source, plan, earnings }
function investHtml(o) {
  const mine = TRK().filter((t) => t.sym === o.sym && !t.closed);
  if (mine.length && UI.invest !== o.sym) {
    const t = mine[0]; const q = (D.cache.quotes || {})[o.sym]; const s = PJ.trackStatus(t, q && q.price);
    return `<div class="card row between wrap g8 invbox"><span><b>You're tracking this:</b> ${t.units} shares at ${fmtCcy(t.price, t.currency)}${s.ok ? ` · <span class="${chgCls(s.pnl)}">${pct(s.pnlPct)}</span>` : ''} · ${esc(s.status || '')}</span><span class="row g8"><button class="btn sm" data-act="investOpen" data-arg="${esc(o.sym)}">Add another buy</button><button class="btn sm" data-act="goTracked">Open tracked trades</button></span></div>`;
  }
  if (UI.invest !== o.sym) return `<div class="card row between wrap g8 invbox"><span><b>Have you invested in ${esc(o.name)}?</b> <span class="smuted">Tell YASH and it'll track your profit or loss at live prices against ${o.kind === 'swing' ? 'this trade plan' : 'a long-term plan'}.</span></span><span class="row g8"><button class="btn sm primary" data-act="investOpen" data-arg="${esc(o.sym)}">Yes, track it</button><button class="btn sm" data-act="investNo" data-arg="${esc(o.sym)}">Not yet</button></span></div>`;
  UI.investCtx = o;
  const today = new Date().toISOString().slice(0, 10);
  return `<div class="card col g8 invbox"><b>Track your ${esc(o.name)} position</b>
    <div class="row g8 wrap"><label class="col g4"><span class="smuted">Shares / units</span><input id="inv-units" type="number" min="0" step="any" placeholder="e.g. 25"></label>
    <label class="col g4"><span class="smuted">Price paid per share (${esc(unitWord(o.currency))})</span><input id="inv-price" type="number" min="0" step="any" value="${o.price ? +o.price.toFixed(4) : ''}"></label>
    <label class="col g4"><span class="smuted">Date bought</span><input id="inv-date" type="date" value="${today}" max="${today}"></label></div>
    <div class="smuted" style="font-size:12px">Plan: ${esc(planText(o.plan, o.currency))}</div>
    <div class="row g8"><button class="btn sm primary" data-act="investSave">Save and track</button><button class="btn sm" data-act="investCancel">Cancel</button></div>
    <span class="help">Stored only on this PC. Nothing is sent to your broker.</span></div>`;
}
function planText(p, ccy) {
  if (!p) return 'none';
  const bits = [];
  if (p.target) bits.push(`sell near ${fmtCcy(p.target, ccy)}${p.targetSource ? ` (${p.targetSource})` : ''}`);
  if (p.exit === 'ma5') bits.push('or on the first close above the 5-day average');
  if (p.stop) bits.push(`stop ${fmtCcy(p.stop, ccy)}`);
  if (p.review) bits.push(`review below ${fmtCcy(p.review, ccy)}`);
  if (p.holdDays) bits.push(p.holdDays >= 300 ? 'hold about 12 months' : `hold up to ${p.holdDays} days${p.holdTypical ? ` (usually ${p.holdTypical})` : ''}`);
  return bits.join(' · ') || 'none';
}
function swingInvestCtx(x) {
  return { sym: x.sym, name: x.name, currency: x.currency, price: x.price, kind: 'swing', source: 'Swing · ' + x.setup, earnings: x.earnings || null,
    plan: { target: x.exit === 'ma5' ? null : x.target, exit: x.exit, stop: x.stop, holdDays: Math.round(x.hold.max * 7 / 5), holdTypical: `${Math.round(x.hold.lo * 7 / 5)}–${Math.round(x.hold.hi * 7 / 5)} days` } };
}
function longInvestCtx(x, sectorName) {
  const I = stockInfo(x.sym); const f = x.f || {};
  const p = I && I.proj && I.proj[252] ? PJ.longPlan(I.proj[252]) : (f.target && f.analysts >= 3 ? { target: f.target, targetSource: `average of ${f.analysts} analyst targets`, holdDays: 365 } : { holdDays: 365 });
  // Guard against a target quoted in pounds for a share priced in pence (or the reverse).
  const px = x.price || f.price;
  if (p.target && px) { const k = p.target / px; if (k > 20) { p.target /= 100; if (p.review) p.review /= 100; } else if (k < 0.05) { p.target *= 100; if (p.review) p.review *= 100; } }
  return { sym: x.sym, name: x.name, currency: x.currency || f.currency, price: px, kind: 'long', source: 'Sector · ' + sectorName, earnings: (I && I.f && I.f.earnings) || f.earnings || null, plan: p };
}
function trackedHtml() {
  const all = TRK(); const open = all.filter((t) => !t.closed); const closed = all.filter((t) => t.closed);
  const q = D.cache.quotes || {};
  const right = `<button class="tpr linkbtn" data-act="trackedRefresh">${UI.trkBusy ? 'Updating…' : 'Update prices'}</button>`;
  if (!all.length) return panel('Tracked trades', `<div class="empty" style="padding:14px">When you buy a stock from <b>Swing setups</b> or a <b>Sector</b> deep-dive, click it and answer “Have you invested?”. It then shows here with live profit and loss, your target and stop, how long you've held it, and when results are due.</div>`, right);
  let totP = 0, totC = 0, missingFx = false;
  const rows = open.map((t) => {
    const px = q[t.sym] && q[t.sym].price; const s = PJ.trackStatus({ ...t, earnings: (((D.cache.research || {}).bySym || {})[t.sym] || {}).earnings || t.earnings }, px); const per = perOf(t.currency);
    if (s.ok && per) { totP += s.pnl / per; totC += s.cost / per; } else if (s.ok) missingFx = true;
    const cls = { 'Target reached': 'favour', 'Stop hit': 'avoid', 'Below review level': 'avoid', 'Past planned time': 'hold', 'On track': 'neutral' }[s.status] || 'neutral';
    const editing = UI.trkEdit === t.id, closing = UI.trkClose === t.id;
    const extra = closing ? `<tr class="deepdet"><td colspan="9"><div class="row g8 wrap"><span>Sold ${t.units} shares at</span><input id="trk-sell" type="number" step="any" min="0" value="${px ? +px.toFixed(4) : ''}" style="width:120px"><span class="smuted">${esc(unitWord(t.currency))}</span><input id="trk-sdate" type="date" value="${new Date().toISOString().slice(0, 10)}"><button class="btn sm primary" data-act="trkCloseSave" data-arg="${esc(t.id)}">Record sale</button><button class="btn sm" data-act="trkCancel">Cancel</button></div></td></tr>`
      : editing ? `<tr class="deepdet"><td colspan="9"><div class="row g8 wrap"><label class="col g4"><span class="smuted">Shares</span><input id="trk-units" type="number" step="any" value="${t.units}"></label><label class="col g4"><span class="smuted">Price paid (${esc(unitWord(t.currency))})</span><input id="trk-price" type="number" step="any" value="${t.price}"></label><label class="col g4"><span class="smuted">Target</span><input id="trk-target" type="number" step="any" value="${(t.plan || {}).target || ''}"></label><label class="col g4"><span class="smuted">Stop / review</span><input id="trk-stop" type="number" step="any" value="${(t.plan || {}).stop || (t.plan || {}).review || ''}"></label><button class="btn sm primary" data-act="trkEditSave" data-arg="${esc(t.id)}">Save</button><button class="btn sm" data-act="trkCancel">Cancel</button><button class="btn sm danger" data-act="trkRemove" data-arg="${esc(t.id)}">Remove</button></div></td></tr>` : '';
    const p = t.plan || {};
    return `<tr><td><div class="col" style="min-width:0"><span class="t">${esc(t.name || t.sym)}</span><span class="smuted" style="font-size:11px">${esc(t.sym)} · ${esc(t.source || (t.kind === 'swing' ? 'Swing' : 'Long term'))}</span></div></td>
      <td class="mono r">${t.units}<br><small class="smuted">@ ${fmtCcy(t.price, t.currency)}</small></td><td class="mono r">${px ? fmtCcy(px, t.currency) : '—'}</td>
      <td class="mono r ${s.ok ? chgCls(s.pnl) : ''}">${s.ok ? (per ? gbp(s.pnl / per, 0) : fmtCcy(s.pnl, t.currency)) : '—'}<br><small>${s.ok ? pct(s.pnlPct) : ''}</small></td>
      <td class="mono r">${p.target ? fmtCcy(p.target, t.currency) : (p.exit === 'ma5' ? '5-day avg' : '—')}<br><small class="smuted">${s.toTarget != null ? pct(s.toTarget) + ' away' : ''}</small></td>
      <td class="mono r">${p.stop || p.review ? fmtCcy(p.stop || p.review, t.currency) : '—'}<br><small class="smuted">${s.toStop != null ? pct(s.toStop) : ''}${p.review && !p.stop ? ' review' : ''}</small></td>
      <td class="mono r">${s.ok ? s.daysHeld + 'd' : '—'}<br><small class="smuted">${p.holdDays ? 'of ' + (p.holdDays >= 300 ? '12m' : p.holdDays + 'd') : ''}</small></td>
      <td><span class="sig ${cls}">${esc(s.status)}</span>${s.resultsIn != null ? `<br><small class="${s.resultsIn <= 7 ? 'neg' : 'smuted'}">Results in ${s.resultsIn}d</small>` : ''}</td>
      <td class="r"><span class="row g4" style="justify-content:flex-end"><button class="btn sm" data-act="trkClose" data-arg="${esc(t.id)}">Sold</button><button class="btn sm" data-act="trkEdit" data-arg="${esc(t.id)}" aria-label="Edit">✎</button></span></td></tr>${extra}`;
  }).join('');
  const cs = PJ.closedStats(closed);
  const real = closed.reduce((a, t) => { const per = perOf(t.currency); return a + (per ? (t.closed.price - t.price) * t.units / per : 0); }, 0);
  const sum = `<div class="row g16 wrap" style="padding:10px 12px"><span>Open P&amp;L <b class="mono ${chgCls(totP)}">${gbp(totP, 0)}</b>${totC ? ` <small class="mono ${chgCls(totP)}">${pct(totP / totC * 100)}</small>` : ''}</span><span class="smuted">${open.length} open</span>${cs ? `<span>Closed: <b class="mono ${chgCls(real)}">${gbp(real, 0)}</b> · won ${cs.wins} of ${cs.n} (${Math.round(cs.winRate)}%) · average ${pct(cs.avgPct)}</span>` : ''}${missingFx ? '<span class="smuted">Some exchange rates still loading</span>' : ''}</div>`;
  const closedList = closed.length ? `<details class="trkclosed" style="padding:0 12px"><summary class="smuted">Closed trades (${closed.length})</summary><table class="tt"><tbody>${closed.slice().sort((a, b) => b.closed.at - a.closed.at).slice(0, 20).map((t) => { const r = (t.closed.price / t.price - 1) * 100; return `<tr><td>${esc(t.name || t.sym)} <small class="smuted">${esc(t.source || '')}</small></td><td class="mono r">${fmtCcy(t.price, t.currency)} → ${fmtCcy(t.closed.price, t.currency)}</td><td class="mono r ${chgCls(r)}">${pct(r)}</td><td class="smuted r">${Math.max(0, Math.round((t.closed.at - t.at) / 864e5))} days</td><td class="r"><button class="btn sm" data-act="trkRemove" data-arg="${esc(t.id)}" aria-label="Delete">✕</button></td></tr>`; }).join('')}</tbody></table></details>` : '';
  return panel('Tracked trades', `${sum}${open.length ? `<div style="overflow-x:auto"><table class="tt trktab"><thead><tr><th>Stock</th><th class="r">Shares</th><th class="r">Price now</th><th class="r">P&amp;L</th><th class="r">Sell target</th><th class="r">Stop</th><th class="r">Held</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty" style="padding:10px 12px">No open trades.</div>'}${closedList}<div class="help" style="padding:8px 12px">Live prices from Yahoo Finance (about 15 minutes delayed on some exchanges). Targets come from the plan you tracked with — analyst targets and data-based ranges are estimates, not promises.</div>`, right);
}
async function saveTracked(list) { await saveLocal({ tracked: list }); render(); renderOverlay(); }
Object.assign(ACT, {
  researchRefresh: (sym) => ensureResearch(sym, true),
  investOpen: (sym) => { UI.invest = sym; renderOverlay(); setTimeout(() => { const el = document.getElementById('inv-units'); if (el) el.focus(); }, 30); },
  investNo: () => { toast('OK — click it again any time you buy.'); },
  investCancel: () => { UI.invest = null; renderOverlay(); },
  investSave: async () => {
    const o = UI.investCtx; if (!o) return;
    const units = Number(($('#inv-units') || {}).value), price = Number(($('#inv-price') || {}).value), date = ($('#inv-date') || {}).value;
    if (!(units > 0) || !(price > 0)) { toast('Enter the number of shares and the price you paid.'); return; }
    const at = date ? new Date(date + 'T12:00:00').getTime() : Date.now();
    const t = { id: 'trk' + Date.now().toString(36), sym: o.sym, name: o.name, currency: o.currency, kind: o.kind, source: o.source, units, price, at: Math.min(at, Date.now()), plan: o.plan || {}, earnings: o.earnings || null };
    UI.invest = null; await saveTracked([...TRK(), t]); toast(`Tracking ${units} ${o.name} shares`); window.yash.refreshQuotes().then(async () => { const st = await window.yash.getState(); if (st.ok) { D = st.data; render(); renderOverlay(); } });
  },
  goTracked: () => { UI.setup = null; UI.sector = null; renderOverlay(); ACT.go('home'); setTimeout(() => { const el = [...document.querySelectorAll('.tpt')].find((x) => x.textContent === 'Tracked trades'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60); },
  trackedRefresh: async () => { if (UI.trkBusy) return; UI.trkBusy = true; render(); await window.yash.refreshQuotes(); const st = await window.yash.getState(); if (st.ok) D = st.data; UI.trkBusy = false; render(); },
  trkClose: (id) => { UI.trkClose = id; UI.trkEdit = null; render(); },
  trkEdit: (id) => { UI.trkEdit = UI.trkEdit === id ? null : id; UI.trkClose = null; render(); },
  trkCancel: () => { UI.trkEdit = null; UI.trkClose = null; render(); },
  trkCloseSave: async (id) => {
    const p = Number(($('#trk-sell') || {}).value), dt = ($('#trk-sdate') || {}).value; if (!(p > 0)) { toast('Enter the price you sold at.'); return; }
    UI.trkClose = null; await saveTracked(TRK().map((t) => (t.id === id ? { ...t, closed: { price: p, at: dt ? new Date(dt + 'T12:00:00').getTime() : Date.now() } } : t)));
  },
  trkEditSave: async (id) => {
    const n = (s) => { const v = Number(($(s) || {}).value); return v > 0 ? v : null; };
    UI.trkEdit = null;
    await saveTracked(TRK().map((t) => { if (t.id !== id) return t; const plan = { ...(t.plan || {}) }; plan.target = n('#trk-target'); if (plan.review && !plan.stop) plan.review = n('#trk-stop'); else plan.stop = n('#trk-stop'); return { ...t, units: n('#trk-units') || t.units, price: n('#trk-price') || t.price, plan }; }));
  },
  trkRemove: async (id) => { if (!confirm('Remove this trade from tracking?')) return; UI.trkEdit = null; await saveTracked(TRK().filter((t) => t.id !== id)); }
});

// ---------- Themes: news & policy from many outlets, volume & money flow, big investors — long term and swing ----------
const TONE_CLS = (v) => (v == null ? 'neutral' : v >= 35 ? 'favour' : v >= 12 ? 'favour' : v > -12 ? 'neutral' : 'avoid');
const intelList = () => ((D.cache.themeIntel || {}).list) || [];
function themeBackdrop(sym) { return intelList().filter((t) => (t.members || []).some((m) => m.sym === sym)); }
function themeTags(sym) { const T = themeBackdrop(sym); return T.length ? ' · ' + T.slice(0, 2).map((t) => `<span class="${t.swing.score >= 10 ? 'pos' : t.swing.score <= -10 ? 'neg' : ''}" title="${esc(t.name)} — swing: ${esc(t.swing.label)}, long term: ${esc(t.long.label)}">${esc(t.name.split(/[ &(:,]/)[0])}</span>`).join(' · ') : ''; }
function scoreBar(v) { if (v == null) return '<span class="smuted">—</span>'; const w = Math.min(50, Math.abs(v) / 2); return `<span class="sbar"><span class="tbar"><i style="${v >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%;background:${v >= 0 ? 'var(--pos)' : 'var(--neg)'}"></i></span><small class="mono">${v > 0 ? '+' : ''}${v}</small></span>`; }
function verdictChip(v, label) { return `<span class="sig ${TONE_CLS(v)}">${esc(label)}</span>`; }
function themeBackdropHtml(sym) {
  const T = themeBackdrop(sym); if (!T.length) return '';
  return `<div class="card col g8"><span class="lbl">Theme backdrop</span>${T.map((t) => `<div class="row between wrap g8"><span><b class="click" data-act="openTheme" data-arg="${esc(t.id)}">${esc(t.name)}</b> <span class="smuted" style="font-size:12px">${esc((t.evidence.swing || []).slice(0, 2).join(' · '))}</span></span><span class="row g8"><span class="smuted" style="font-size:11px">Swing</span>${verdictChip(t.swing.score, t.swing.label)}<span class="smuted" style="font-size:11px">Long term</span>${verdictChip(t.long.score, t.long.label)}</span></div>`).join('')}<span class="help">The theme's news, volume and big-investor picture — context for this trade, not part of its backtested odds.</span></div>`;
}
function themesHtml() {
  const I = D.cache.themeIntel; const busy = UI.intelBusy;
  const right = `<button class="tpr linkbtn" data-act="themesRefresh">${busy ? 'Checking…' : 'Refresh'}</button>`;
  if (!I) return panel('Themes · long term & swing', `<div class="empty" style="padding:14px">Reads news from GOV.UK, the FT, Reuters, Bloomberg, Sky, BBC, the Guardian, CNBC and more, checks trading volume and money flow across each theme's companies and funds, and what banks, funds and company directors have been buying or selling — then gives a long-term and a swing view for defence, power grids, AI, property, banks and 9 more themes. Runs by itself every 6 hours. <button class="linkbtn" data-act="themesRefresh">${busy ? 'Checking… (about 2 minutes)' : 'Check now'}</button></div>`, right, '', 'THME');
  const sortK = UI.intelSort || 'long';
  const L = intelList().slice().sort((a, b) => ((b[sortK] || {}).score ?? -999) - ((a[sortK] || {}).score ?? -999));
  const f1 = (v) => (v == null ? '—' : v.toFixed(2) + '×');
  const rows = L.map((t) => { const B = t.basket || {}, N = t.news || {}, H = t.flows || {}; return `<tr class="click" data-act="openTheme" data-arg="${esc(t.id)}"><td><span class="t">${esc(t.name)}</span></td>
    <td>${verdictChip(t.long.score, t.long.label)}</td><td>${scoreBar(t.long.score)}</td><td>${verdictChip(t.swing.score, t.swing.label)}</td><td>${scoreBar(t.swing.score)}</td>
    <td class="mono r ${N.tone30 > 10 ? 'pos' : N.tone30 < -10 ? 'neg' : ''}" title="${N.buzz ? N.buzz.month + ' stories from ' + N.outlets + ' outlets in 30 days' : ''}">${N.tone30 != null ? (N.tone30 > 0 ? '+' : '') + N.tone30 : '—'}<small>${N.buzz ? N.buzz.month + ' · ' + N.outlets + ' src' + (N.official ? ' · ' + N.official + ' gov' : '') : ''}</small></td>
    <td class="mono r ${B.volTrend > 1.1 ? 'pos' : ''}">${f1(B.volTrend)}<small title="Volume on up days ÷ down days">${B.upDown != null ? 'up/down ' + B.upDown.toFixed(2) : ''}</small></td>
    <td class="mono r">${H.adding + H.cutting ? `<span class="pos">${H.adding}↑</span> <span class="neg">${H.cutting}↓</span>` : '—'}<small>${H.up30 + H.down30 ? `forecasts ${H.up30}↑ ${H.down30}↓` : ''}</small></td>
    <td class="mono r ${chgCls(B.rel1m)}">${B.rel1m != null ? pct(B.rel1m) : '—'}</td><td class="mono r ${chgCls(B.rel12m)}">${B.rel12m != null ? pct(B.rel12m) : '—'}</td></tr>`; }).join('');
  const sortBtn = (k, l) => `<button class="mchip ${sortK === k ? 'on' : ''}" data-act="themeSort" data-arg="${k}">${l}</button>`;
  return panel('Themes · long term & swing', `<div class="setbar">${sortBtn('long', 'Sort: long term')}${sortBtn('swing', 'Sort: swing')}</div>
    <div style="overflow-x:auto"><table class="tt themetab"><colgroup><col style="width:19%"><col style="width:10%"><col style="width:9%"><col style="width:13%"><col style="width:9%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:5%"><col style="width:5%"></colgroup>
    <thead><tr><th>Theme</th><th colspan="2">Long term · months</th><th colspan="2">Swing · days to weeks</th><th class="r" title="News tone, −100 to +100: stories weighted by how authoritative the outlet is, government policy, how many outlets carry it, and how recent">News tone</th><th class="r" title="Trading volume vs its 100-day norm, and volume on up days vs down days">Volume</th><th class="r" title="Top institutional holders (banks, funds, asset managers) that added vs cut in their last filing, and analyst forecast changes in 30 days">Big investors</th><th class="r">1M vs world</th><th class="r">12M vs world</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="help" style="padding:8px 12px">News from ${I.outlets} outlets incl. GOV.UK, FT, Reuters, Bloomberg, Sky, BBC, Guardian, CNBC · prices and volume: Yahoo Finance · holdings: quarterly filings (up to 3 months old) · checked ${ago(I.at)}. Click a theme for the evidence and its stocks. A research aid, not advice.</div>`, right, '', 'THME');
}
function themeModalHtml() {
  const t = intelList().find((x) => x.id === UI.intel); if (!t) return '';
  const N = t.news || {}, H = t.flows || {};
  const part = (p) => `<div class="row between g8" style="font-size:12px"><span>${esc(p.label)} <small class="smuted">${Math.round(p.w * 100)}%</small></span>${p.value == null ? '<span class="smuted">no data</span>' : scoreBar(Math.round(Math.max(-1, Math.min(1, p.value)) * 100))}</div>`;
  const side = (title, v, ev) => `<section class="card col g8"><div class="row between"><span class="lbl">${title}</span>${verdictChip(v.score, v.label)}</div><div class="row g8" style="align-items:baseline"><b class="mono" style="font-size:22px">${v.score == null ? '—' : (v.score > 0 ? '+' : '') + v.score}</b><span class="smuted" style="font-size:11px">of ±100 · ${Math.round((v.coverage || 0) * 100)}% of the evidence available</span></div>${(v.parts || []).map(part).join('')}<ul class="rsn">${ev.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></section>`;
  const story = (x) => `<a class="story" ${x.link ? `data-act="openExt" data-arg="${esc(x.link)}"` : ''}><span>${x.official ? '<b class="srcgov">OFFICIAL</b> ' : x.policy ? '<b class="srcpol">POLICY</b> ' : ''}${esc(x.title)} <span class="${x.tone > 0 ? 'pos' : x.tone < 0 ? 'neg' : 'smuted'}" title="Headline tone">${x.tone > 0 ? '▲' : x.tone < 0 ? '▼' : '•'}</span></span><small>${esc(x.sources.join(', '))}${x.sources.length > 1 ? ` · ${x.sources.length} outlets` : ''} · ${ago(x.at)}</small></a>`;
  const setups = ((D.cache.setups || {}).list || []).filter((x) => (t.members || []).some((m) => m.sym === x.sym));
  const f2 = (v) => (v == null ? '—' : (Math.abs(v) < 0.005 ? 0 : v).toFixed(2));
  const mrows = (t.members || []).filter((m) => m.flow).sort((a, b) => (b.flow.r1m ?? -999) - (a.flow.r1m ?? -999)).map((m) => { const F = m.flow, S = m.street; const su = setups.find((x) => x.sym === m.sym); return `<tr class="click" data-act="openStock" data-arg="${esc(m.sym)}"><td><div class="col" style="min-width:0"><span class="row g8"><span class="t">${esc(m.name)}</span>${su ? `<span class="chip ${SETUP_CLS[su.setup] || 'pb'}" title="Swing setup today">${esc(su.setup)}</span>` : ''}</span><span class="smuted" style="font-size:11px">${esc(m.sym)} · ${REGION_FLAG[m.region] || ''}</span></div></td>
    <td class="mono r ${chgCls(F.r1m)}">${F.r1m != null ? pct(F.r1m) : '—'}</td><td class="mono r ${chgCls(F.r12m)}">${F.r12m != null ? pct(F.r12m) : '—'}</td><td class="r">${F.above50 ? '<span class="pos">▲</span>' : '<span class="neg">▼</span>'}${F.above200 ? '<span class="pos">▲</span>' : '<span class="neg">▼</span>'}</td>
    <td class="mono r ${F.volTrend > 1.15 ? 'pos' : ''}">${F.volTrend != null ? F.volTrend.toFixed(2) + '×' : '—'}</td><td class="mono r ${F.upDown > 1.1 ? 'pos' : F.upDown < 0.9 ? 'neg' : ''}">${f2(F.upDown)}</td><td class="mono r ${F.cmf > 0.05 ? 'pos' : F.cmf < -0.05 ? 'neg' : ''}">${f2(F.cmf)}</td><td class="mono r">${Math.round(F.rsi)}</td>
    <td class="mono r">${S ? `${S.instPct != null ? S.instPct.toFixed(0) + '% ' : ''}<small><span class="pos">${S.adding}↑</span> <span class="neg">${S.cutting}↓</span></small>` : '<span class="smuted">—</span>'}</td></tr>`; }).join('');
  const erows = (t.etfs || []).filter((e) => e.flow).map((e) => `<tr><td>${esc(e.name)} <small class="smuted mono">${esc(e.sym)}</small></td><td class="mono r ${chgCls(e.flow.r1m)}">${pct(e.flow.r1m)}</td><td class="mono r ${chgCls(e.flow.r12m)}">${e.flow.r12m != null ? pct(e.flow.r12m) : '—'}</td><td class="mono r">${e.flow.volTrend != null ? e.flow.volTrend.toFixed(2) + '×' : '—'}</td><td class="mono r">${f2(e.flow.upDown)}</td><td class="mono r">${e.flow.dollarVol ? '$' + (e.flow.dollarVol / 1e6).toFixed(0) + 'm/day' : '—'}</td></tr>`).join('');
  const inst = (H.active || []).map((o) => `<tr><td>${esc(o.name)} <small class="smuted">${esc(o.kind)}</small></td><td class="mono r pos">${o.added}</td><td class="mono r neg">${o.cut}</td><td class="smuted" style="font-size:11px">${esc(o.names.slice(0, 6).join(' '))}</td></tr>`).join('');
  return `<div class="scrim" data-act="themeScrim"><div class="modal fade secmodal" role="dialog" aria-label="${esc(t.name)} theme">
    <div class="row between" style="padding:16px 20px;border-bottom:1px solid var(--line)"><div class="col g4"><span style="font:500 20px var(--head)">${esc(t.name)}</span><span class="smuted mono">${(t.members || []).length} UK, European &amp; US companies · ${(t.etfs || []).map((e) => e.sym).join(', ')} · checked ${ago((D.cache.themeIntel || {}).at)}</span></div>
    <div class="row g8">${(t.sectors || []).slice(0, 1).map((k) => `<button class="btn sm" data-act="openSector" data-arg="${esc(k)}">Sector deep-dive</button>`).join('')}<button class="btn iconbtn" data-act="closeTheme" aria-label="Close">✕</button></div></div>
    <div class="col" style="padding:16px 20px;overflow:auto;gap:14px">
      <div class="grid2">${side('Long term · months to years', t.long, (t.evidence || {}).long || [])}${side('Swing · days to weeks', t.swing, (t.evidence || {}).swing || [])}</div>
      <div class="grid2"><section class="card col g8"><span class="lbl">News &amp; policy · strongest stories first</span>${(N.stories || []).length ? N.stories.slice(0, 8).map(story).join('') : '<span class="smuted">No stories in the last 30 days.</span>'}<span class="help">Weighted: official sources (GOV.UK, NATO, central banks) ×3, FT / Reuters / Bloomberg / WSJ ×2, Sky / BBC / Guardian / CNBC ×1.5, company press releases ×0.5; government policy ×1.5; the same story in several outlets counts more; older stories fade (half-life 7 days). Tone is read from the headline.</span></section>
      <section class="card col g8"><span class="lbl">Banks, funds &amp; asset managers · last filings</span>${inst ? `<table class="tt fin"><colgroup><col style="width:42%"><col style="width:12%"><col style="width:12%"><col></colgroup><thead><tr><th>Investor</th><th class="r">Added</th><th class="r">Cut</th><th>Where</th></tr></thead><tbody>${inst}</tbody></table>` : '<span class="smuted">No holder changes found yet — filings load weekly.</span>'}
        <div class="smuted" style="font-size:12px">${H.covered ? `${H.covered} companies checked · directors ${H.insiderBuys} buys / ${H.insiderSells} sells (6 months) · analysts ${H.ratings.buy} buy, ${H.ratings.hold} hold, ${H.ratings.sell} sell` : ''}</div>
        <span class="help">From 13F filings (US) and shareholder notices — up to 3 months old, so this shows positioning, not today's trades.</span></section></div>
      ${erows ? `<section class="card col g8"><span class="lbl">Theme funds · where money is flowing</span><table class="tt fin"><thead><tr><th>Fund</th><th class="r">1 month</th><th class="r">12 months</th><th class="r">Volume vs norm</th><th class="r">Up/down volume</th><th class="r">Traded</th></tr></thead><tbody>${erows}</tbody></table></section>` : ''}
      <section class="col g8"><span class="lbl">Theme stocks · click one for research and to track it</span><div style="overflow-x:auto"><table class="tt themestk"><colgroup><col style="width:28%"><col><col><col><col><col><col><col><col style="width:14%"></colgroup><thead><tr><th>Company</th><th class="r">1M</th><th class="r">12M</th><th class="r" title="Above the 50-day and 200-day averages">50d 200d</th><th class="r" title="20-day volume vs 100-day">Volume</th><th class="r" title="Volume on up days ÷ volume on down days, 20 days. Above 1 = buying pressure">Up/down</th><th class="r" title="Chaikin money flow, 20 days: where each day closed in its range, weighted by volume. Above 0 = accumulation">Money flow</th><th class="r">RSI</th><th class="r">Institutions</th></tr></thead><tbody>${mrows}</tbody></table></div></section>
      <div class="help">The long-term view weights news &amp; policy 25%, big investors 25%, analysts 20%, the 12-month trend 20% and director buying 10%. The swing view weights the 1-month move 30%, volume &amp; money flow 30%, breadth 20% and this week's news 20%. Missing parts are left out, not guessed. Evidence to weigh up, not a recommendation.</div>
    </div></div></div>`;
}
function stockModalHtml() {
  const sym = UI.stock; const pk = [...((D.cache.picks || {}).list || []), ...((D.cache.picks || {}).held || [])].find((x) => x.sym === sym);
  const m = intelList().flatMap((t) => t.members || []).find((x) => x.sym === sym) || (pk ? { sym, name: pk.name, flow: pk.price ? { price: pk.price, currency: pk.currency } : null } : { sym, name: sym });
  const I = stockInfo(sym); ensureResearch(sym);
  const ccy = (I && I.currency) || (m.flow && m.flow.currency) || ''; const price = (I && I.price) || (m.flow && m.flow.price);
  const ctx = longInvestCtx({ sym, name: m.name, currency: ccy, price, f: (I && I.f) || {} }, themeBackdrop(sym).map((t) => t.name).join(', ') || 'Theme');
  ctx.source = pk && pk.final != null ? 'Model portfolio' : 'Theme · ' + ((themeBackdrop(sym)[0] || {}).name || '');
  if (pk && pk.target) { ctx.plan = { ...(ctx.plan || {}), target: pk.target, targetSource: pk.targetSource, review: pk.review, holdDays: 365 }; }
  return `<div class="scrim" data-act="stockScrim"><div class="modal fade setmodal" role="dialog" aria-label="${esc(m.name)}">
    <div class="row between" style="padding:16px 20px;border-bottom:1px solid var(--line)"><div class="col g4"><span style="font:500 19px var(--head)">${esc(m.name)}</span><span class="smuted mono">${esc(sym)}${price ? ' · ' + fmtCcy(price, ccy) : ''}</span></div><button class="btn iconbtn" data-act="closeStock" aria-label="Close">✕</button></div>
    <div class="col" style="padding:16px 20px;overflow:auto;gap:14px">${themeBackdropHtml(sym)}${investHtml(ctx)}${streetHtml(sym, { days: 252, currency: ccy })}
      <div class="row g8 wrap"><button class="btn primary" data-act="openExt" data-arg="${esc(tvUrl(sym))}">Chart in TradingView</button><button class="btn" data-act="pickSym" data-arg="${esc(sym)}">Chart in YASH</button><button class="btn" data-act="watchAdd" data-arg="${esc(sym)}">${(D.settings.watchlist || []).includes(sym) ? 'On your watchlist' : 'Add to watchlist'}</button></div></div></div></div>`;
}
Object.assign(ACT, {
  picksRefresh: async () => { if (UI.picksBusy) return; UI.picksBusy = true; render(); const r = await window.yash.syncPicks(); UI.picksBusy = false; if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; } else toast('Model: ' + r.error); render(); },
  recapRefresh: async () => { if (UI.recapBusy) return; UI.recapBusy = true; render(); const r = await window.yash.syncRecap(); UI.recapBusy = false; if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; } else toast('Couldn\'t update: ' + r.error); render(); },
  ecoK: (k) => { UI.ecoK = k; render(); },
  ecoDays: () => { UI.ecoDays = (UI.ecoDays || 14) < 60 ? 60 : 14; render(); },
  aumSel: (id) => { UI.aumSel = id; render(); },
  aumRange: (k) => { UI.aumRange = k; render(); },
  aumBench: (sym) => { const on = { ...(UI.aumBench || { '^GSPC': true, 'VWRL.L': true }) }; on[sym] = !on[sym]; UI.aumBench = on; render(); },
  aumAdd: () => { UI.aumAdd = true; render(); setTimeout(() => { const el = document.getElementById('aum-owner'); if (el) el.focus(); }, 30); },
  aumAddCancel: () => { UI.aumAdd = false; render(); },
  aumAddSave: async () => {
    const owner = (($('#aum-owner') || {}).value || '').trim(); const type = ($('#aum-type') || {}).value || 'Stocks & Shares ISA'; const prov = (($('#aum-prov') || {}).value || '').trim() || 'Trading 212'; const bal = Number(($('#aum-bal') || {}).value) || 0;
    if (!owner) { toast('Add whose account it is.'); return; }
    const logoFor = /trading ?212/i.test(prov) ? 'trading212.com' : /nutmeg/i.test(prov) ? 'nutmeg.com' : /hargreaves|\bhl\b/i.test(prov) ? 'hl.co.uk' : /vanguard/i.test(prov) ? 'vanguardinvestor.co.uk' : /aj bell/i.test(prov) ? 'ajbell.co.uk' : '';
    const a = { id: uid(), name: prov, type: `${owner} ${type}`, cat: /sipp|pension/i.test(type) ? 'Pension' : 'Investments', bal, logo: logoFor, owner, excludeNW: true, updated: Date.now() };
    UI.aumAdd = false; UI.aumSel = a.id; await saveLocal({ manual: [...(D.local.manual || []), a] }); toast(`Added ${owner}'s ${type}`); render();
  },
  openTheme: (id) => { UI.intel = id; UI.setup = null; UI.stock = null; renderOverlay(); },
  closeTheme: () => { UI.intel = null; renderOverlay(); },
  themeScrim: (a, el, e) => { if (e.target === el) { UI.intel = null; renderOverlay(); } },
  themeSort: (k) => { UI.intelSort = k; render(); },
  openStock: (sym) => { if (((D.cache.setups || {}).list || []).some((x) => x.sym === sym)) { ACT.openSetup(sym); return; } UI.stock = sym; UI.invest = null; renderOverlay(); },
  closeStock: () => { UI.stock = null; renderOverlay(); },
  stockScrim: (a, el, e) => { if (e.target === el) { UI.stock = null; renderOverlay(); } },
  themesRefresh: async () => { if (UI.intelBusy) return; UI.intelBusy = true; render(); toast('Checking themes — about 2 minutes'); const r = await window.yash.syncThemes(); UI.intelBusy = false; if (r.ok) { const st = await window.yash.getState(); if (st.ok) D = st.data; toast(`${r.data.count} themes checked · news from ${r.data.outlets} outlets`); } else toast('Couldn\'t check themes: ' + r.error); render(); renderOverlay(); }
});
