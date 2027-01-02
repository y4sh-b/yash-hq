'use strict';
// Recap of the last trading session: what moved, the numbers that usually explain it (yields, the dollar, oil,
// volatility, sector rotation, news and data releases), and what's on the calendar for the next session.
// Pure functions over daily bars so every figure can be tested. Statements about causes are phrased as what moved
// alongside what — the data shows coincidence, not proof.

const INDICES = [['^GSPC', 'S&P 500', 'us'], ['^IXIC', 'Nasdaq', 'us'], ['^DJI', 'Dow Jones', 'us'], ['^RUT', 'Russell 2000', 'us'], ['^FTSE', 'FTSE 100', 'uk'], ['^FTMC', 'FTSE 250', 'uk'], ['^STOXX50E', 'Euro Stoxx 50', 'eu'], ['^GDAXI', 'DAX', 'eu'], ['^FCHI', 'CAC 40', 'eu'], ['^N225', 'Nikkei 225', 'asia'], ['^HSI', 'Hang Seng', 'asia'], ['^NSEI', 'Nifty 50', 'asia']];
const SECTORS = [['XLK', 'Technology'], ['XLC', 'Communication'], ['XLY', 'Consumer discretionary'], ['XLP', 'Consumer staples'], ['XLF', 'Financials'], ['XLV', 'Healthcare'], ['XLE', 'Energy'], ['XLI', 'Industrials'], ['XLB', 'Materials'], ['XLU', 'Utilities'], ['XLRE', 'Real estate']];
const MACRO = [['^TNX', 'US 10-year yield', 'yield'], ['^IRX', 'US 3-month yield', 'yield'], ['DX-Y.NYB', 'US dollar index', 'level'], ['GBPUSD=X', 'GBP/USD', 'fx'], ['GBPEUR=X', 'GBP/EUR', 'fx'], ['BZ=F', 'Brent crude', 'price'], ['GC=F', 'Gold', 'price'], ['HG=F', 'Copper', 'price'], ['BTC-USD', 'Bitcoin', 'price'], ['^VIX', 'VIX (fear gauge)', 'level']];
const ALL = [...INDICES.map((x) => x[0]), ...SECTORS.map((x) => x[0]), ...MACRO.map((x) => x[0])];

const dayKey = (t, tz = 'Europe/London') => new Date(t).toLocaleDateString('en-CA', { timeZone: tz });
// Changes from daily closes: last session, 1 week (5 sessions), month to date, year to date.
function changes(bars, now = Date.now()) {
  const b = (bars || []).filter((x) => x && x.c > 0 && x.t <= now + 864e5);
  if (b.length < 2) return null;
  const last = b[b.length - 1], prev = b[b.length - 2];
  const d = new Date(last.t); const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const before = (t) => { let c = null; for (const x of b) { if (x.t < t) c = x; else break; } return c; };
  const monthBase = before(Date.UTC(y, m, 1)), yearBase = before(Date.UTC(y, 0, 1)), wk = b.length > 5 ? b[b.length - 6] : b[0];
  const pct = (base) => (base && base.c ? (last.c / base.c - 1) * 100 : null);
  return { t: last.t, close: last.c, prevClose: prev.c, d1: pct(prev), d1abs: last.c - prev.c, w1: pct(wk), mtd: pct(monthBase), ytd: pct(yearBase), high52: Math.max(...b.slice(-252).map((x) => x.c)), low52: Math.min(...b.slice(-252).map((x) => x.c)) };
}

const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}%`);
const bp = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}bp`;

// data: {sym: changes()}, movers: [{sym,name,changePct,region}], news: [{title, sources, official, at, tone}], events: calendar events.
function build({ data = {}, movers = [], news = [], events = [], now = Date.now() }) {
  const get = (s) => data[s] || null;
  const us = get('^GSPC'), uk = get('^FTSE');
  const session = Math.max(us ? us.t : 0, uk ? uk.t : 0) || null;
  const idx = INDICES.map(([s, n, r]) => ({ sym: s, name: n, region: r, ...(get(s) || {}) })).filter((x) => x.close);
  const sec = SECTORS.map(([s, n]) => ({ sym: s, name: n, ...(get(s) || {}) })).filter((x) => x.d1 != null).sort((a, b) => b.d1 - a.d1);
  const mac = MACRO.map(([s, n, k]) => ({ sym: s, name: n, kind: k, ...(get(s) || {}) })).filter((x) => x.close);
  const M = Object.fromEntries(mac.map((x) => [x.sym, x]));
  const lines = [];   // the story of the session, most important first
  const drivers = [];
  if (us && us.d1 != null) {
    const nq = get('^IXIC');
    lines.push(`US shares ${us.d1 > 0.15 ? 'rose' : us.d1 < -0.15 ? 'fell' : 'were flat'}: S&P 500 ${fmt(us.d1, 2)}${nq ? `, Nasdaq ${fmt(nq.d1, 2)}` : ''}${get('^DJI') ? `, Dow ${fmt(get('^DJI').d1, 2)}` : ''}.`);
  }
  if (uk && uk.d1 != null) lines.push(`In London the FTSE 100 ${uk.d1 > 0.15 ? 'gained' : uk.d1 < -0.15 ? 'lost' : 'closed little changed at'} ${fmt(uk.d1, 2)}${get('^FTMC') ? ` and the more UK-focused FTSE 250 ${fmt(get('^FTMC').d1, 2)}` : ''}; in Europe the Euro Stoxx 50 ${fmt((get('^STOXX50E') || {}).d1, 2)}.`);
  if (sec.length >= 4) {
    const top = sec.slice(0, 2), bot = sec.slice(-2).reverse(); const spread = top[0].d1 - bot[0].d1;
    lines.push(`Sector rotation (US): ${top.map((x) => `${x.name} ${fmt(x.d1)}`).join(', ')} led; ${bot.map((x) => `${x.name} ${fmt(x.d1)}`).join(', ')} lagged${spread > 2.5 ? ' — an unusually wide gap between sectors' : ''}.`);
    const def = ['XLU', 'XLP', 'XLV'].map(get).filter(Boolean), cyc = ['XLK', 'XLY', 'XLF', 'XLI'].map(get).filter(Boolean);
    if (def.length && cyc.length) { const dv = def.reduce((s, x) => s + x.d1, 0) / def.length, cv = cyc.reduce((s, x) => s + x.d1, 0) / cyc.length; if (dv - cv > 0.6) drivers.push({ k: 'defensive', text: `Defensive sectors (utilities, staples, healthcare) beat cyclical ones by ${(dv - cv).toFixed(1)} points — a risk-off pattern.` }); else if (cv - dv > 0.6) drivers.push({ k: 'risk-on', text: `Cyclical sectors (tech, consumer, financials, industrials) beat defensive ones by ${(cv - dv).toFixed(1)} points — a risk-on pattern.` }); }
  }
  const tnx = M['^TNX'];
  if (tnx && tnx.d1abs != null) { const chg = tnx.d1abs / 100 * 100; const tech = get('XLK'); if (Math.abs(chg) >= 0.04) drivers.push({ k: 'yields', text: `The US 10-year yield ${chg > 0 ? 'rose' : 'fell'} ${bp(chg)} to ${tnx.close.toFixed(2)}%${tech && Math.sign(tech.d1) === -Math.sign(chg) && Math.abs(tech.d1) > 0.5 ? `, with tech moving the other way (${fmt(tech.d1)}) — higher yields usually weigh on growth shares` : ''}.` }); }
  const oil = M['BZ=F']; if (oil && Math.abs(oil.d1) >= 1.5) { const en = get('XLE'); drivers.push({ k: 'oil', text: `Brent crude ${fmt(oil.d1)} to $${oil.close.toFixed(2)}${en ? `; energy shares ${fmt(en.d1)}` : ''}.` }); }
  const vix = M['^VIX']; if (vix) drivers.push({ k: 'vix', text: `VIX ${vix.close.toFixed(1)} (${fmt(vix.d1, 0)}): ${vix.close >= 25 ? 'stressed — expect big daily swings' : vix.close >= 18 ? 'elevated — nervous market' : vix.close >= 13 ? 'normal' : 'very calm'}.` });
  const dxy = M['DX-Y.NYB'], gbp = M['GBPUSD=X']; if (dxy && Math.abs(dxy.d1) >= 0.4) drivers.push({ k: 'dollar', text: `The dollar ${dxy.d1 > 0 ? 'strengthened' : 'weakened'} (${fmt(dxy.d1, 2)})${gbp ? `; GBP/USD ${gbp.close.toFixed(4)} (${fmt(gbp.d1, 2)}) — a ${gbp.d1 > 0 ? 'stronger pound lowers' : 'weaker pound lifts'} the value of US holdings in pounds` : ''}.` });
  const gold = M['GC=F']; if (gold && Math.abs(gold.d1) >= 1) drivers.push({ k: 'gold', text: `Gold ${fmt(gold.d1)} to $${Math.round(gold.close).toLocaleString('en-GB')}.` });
  const btc = M['BTC-USD']; if (btc && Math.abs(btc.d1) >= 3) drivers.push({ k: 'crypto', text: `Bitcoin ${fmt(btc.d1)} to $${Math.round(btc.close).toLocaleString('en-GB')}.` });
  // Data releases and central bank decisions on the session day (UK date).
  const sk = session ? dayKey(session) : null;
  const released = events.filter((e) => e.kind !== 'results' && sk && dayKey(e.t) === sk && (e.impact === 'High' || e.kind === 'central'));
  for (const e of released.slice(0, 4)) drivers.push({ k: 'data', text: `${e.ccy ? e.ccy + ' ' : ''}${e.title}${e.forecast ? ` (forecast ${e.forecast}${e.previous ? `, previous ${e.previous}` : ''})` : ''} was released that day.` });
  const mv = movers.filter((x) => x && isFinite(x.changePct));
  const gainers = mv.slice().sort((a, b) => b.changePct - a.changePct).slice(0, 6), losers = mv.slice().sort((a, b) => a.changePct - b.changePct).slice(0, 6);
  // Next session: the first weekday after the session with anything scheduled.
  const upcoming = events.filter((e) => e.t > now - 3600e3).sort((a, b) => a.t - b.t);
  const nextDay = upcoming.length ? dayKey(upcoming[0].t) : null;
  const next = upcoming.filter((e) => dayKey(e.t) === nextDay || e.t < now + 3 * 864e5).slice(0, 10);
  const mood = (() => { const v = [us && us.d1, uk && uk.d1].filter((x) => x != null); if (!v.length) return null; if (v.length === 2 && Math.abs(v[0]) > 0.2 && Math.abs(v[1]) > 0.2 && Math.sign(v[0]) !== Math.sign(v[1])) return 'Mixed day'; const a = v.reduce((s, x) => s + x, 0) / v.length; return a > 0.8 ? 'Strong up day' : a > 0.2 ? 'Up day' : a < -0.8 ? 'Sell-off' : a < -0.2 ? 'Down day' : 'Flat day'; })();
  return { session, mood, lines, drivers, indices: idx, sectors: sec, macro: mac, gainers, losers, news: news.slice(0, 8), next, built: now };
}

module.exports = { INDICES, SECTORS, MACRO, ALL, changes, build, fmt };
