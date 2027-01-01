// Sector signals for the Command Centre. Built on the evidence that sector (industry) performance persists over
// 3 to 12 months but not over 1 month: strength is measured over 3 months and over 12 months excluding the latest
// month ("12-1"), relative to the S&P 500, with a trend check (200-day average) and a "stretched" check for timing.
// P/E is compared with the market and, once enough daily readings are saved, with the sector's own history.

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
function rsi(c, n = 14) {
  if (c.length <= n) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(0, d)) / n; l = (l * (n - 1) + Math.max(0, -d)) / n; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
const ret = (c, from, to = 0) => (c.length > from ? (c[c.length - 1 - to] / c[c.length - 1 - from] - 1) * 100 : null);

// Measures from daily closes (oldest first, at least ~260 for the 12-month figures).
function measures(closes) {
  const c = closes.filter((v) => isFinite(v) && v > 0);
  if (c.length < 60) return null;
  const last = c[c.length - 1];
  const s50 = c.length >= 50 ? mean(c.slice(-50)) : null, s200 = c.length >= 200 ? mean(c.slice(-200)) : null;
  // How far above/below its 50-day average it is, compared with how far it usually sits over the past year
  // (so a steady trend doesn't count as stretched — only an unusual gap does).
  let z50 = null;
  if (c.length >= 120) {
    const dist = []; let sum = 0;
    for (let i = 0; i < c.length; i++) { sum += c[i]; if (i >= 50) sum -= c[i - 50]; if (i >= 49) dist.push(c[i] / (sum / 50) - 1); }
    const hist = dist.slice(-250, -1); const sdv = sd(hist);
    if (sdv > 0) z50 = (dist[dist.length - 1] - mean(hist)) / sdv;
  }
  return {
    price: last, w1: ret(c, 5), m1: ret(c, 21), m3: ret(c, 63), m6: ret(c, 126), m12: ret(c, 252), m12x1: c.length > 252 ? (c[c.length - 22] / c[c.length - 253] - 1) * 100 : null,
    s50, s200, vs200: s200 ? (last / s200 - 1) * 100 : null, z50, rsi: rsi(c.slice(-120)),
    fromHigh: (last / Math.max(...c.slice(-252)) - 1) * 100
  };
}

// Where today's value sits within a saved history (0 = cheapest seen, 100 = dearest).
function percentile(hist, v) {
  const h = (hist || []).filter((x) => isFinite(x));
  if (h.length < 60 || v == null) return null;
  return Math.round(h.filter((x) => x <= v).length / h.length * 100);
}

// One sector's stance. s, spy: measures(); pe / spyPe: P/E ratios (optional); pePct: P/E percentile in its own history.
function signal(s, spy, { pe = null, spyPe = null, pePct = null } = {}) {
  if (!s || !spy) return null;
  const rs3 = s.m3 != null && spy.m3 != null ? s.m3 - spy.m3 : null;
  const rs12 = s.m12x1 != null && spy.m12x1 != null ? s.m12x1 - spy.m12x1 : null;
  const trendUp = s.vs200 != null ? s.vs200 > 0 && (s.s50 == null || s.s50 >= s.s200) : (s.m3 || 0) > 0;
  // Stretched / washed out only when the gap to the 50-day average is unusual for this sector (RSI alone stays
  // extreme all through a smooth trend, so it only counts alongside an unusual gap).
  const extended = s.z50 != null ? s.z50 > 2 || (s.rsi != null && s.rsi > 75 && s.z50 > 1) : (s.rsi != null && s.rsi > 80);
  const washed = s.z50 != null ? s.z50 < -2 || (s.rsi != null && s.rsi < 25 && s.z50 < -1) : (s.rsi != null && s.rsi < 20);
  // Momentum score: 12-1 month counts most, 3 months next (both relative to the S&P 500).
  const mom = (rs12 != null ? rs12 * 0.6 : 0) + (rs3 != null ? rs3 * (rs12 != null ? 0.4 : 1) : 0);
  let stance, why;
  if (trendUp && mom > 0 && rs12 != null && rs12 > 0 && rs3 != null && rs3 < -2) { stance = 'Neutral'; why = 'Strong over 12 months but lagging the market over the last 3 — its leadership may be fading'; }
  else if (trendUp && mom > 0 && !extended) { stance = 'Favour'; why = 'Leading the market over 3–12 months and in an uptrend'; }
  else if (trendUp && mom > 0 && extended) { stance = 'Hold'; why = 'Leading, but stretched well above its recent average — better to add on a pullback than chase'; }
  else if (!trendUp && rs3 != null && rs3 > 0 && (rs12 == null || rs12 < 0)) { stance = 'Watch'; why = 'Still below its 200-day average but has started beating the market over 3 months — a possible turn'; }
  else if (!trendUp && mom < 0) { stance = washed ? 'Watch' : 'Avoid'; why = washed ? 'Weak and lagging, but sharply oversold — wait for it to turn before buying' : 'Lagging the market and in a downtrend'; }
  else { stance = 'Neutral'; why = trendUp ? 'Uptrend, but not beating the market' : 'No clear trend or leadership'; }
  // Valuation: against its own history when we have it, otherwise just its premium or discount to the market.
  let val = null, valWhy = '';
  if (pePct != null) { val = pePct >= 80 ? 'Expensive' : pePct <= 20 ? 'Cheap' : 'Fair'; valWhy = `P/E is at the ${pePct}th percentile of its own recent history`; }
  else if (pe && spyPe) { const prem = (pe / spyPe - 1) * 100; val = prem >= 25 ? 'Premium' : prem <= -25 ? 'Discount' : 'In line'; valWhy = `P/E ${pe.toFixed(1)} vs ${spyPe.toFixed(1)} for the S&P 500 (${prem >= 0 ? '+' : ''}${prem.toFixed(0)}%) — sectors normally differ, so read it alongside the trend`; }
  return { stance, why, rs3, rs12, mom, trendUp, extended, washed, val, valWhy, pe, pePrem: pe && spyPe ? (pe / spyPe - 1) * 100 : null, pePct };
}

// Yahoo's sector keys and the names used in company profiles, mapped to one set of names.
const KEYS = {
  technology: 'Technology', communication_services: 'Communication', consumer_cyclical: 'Consumer discretionary', financial_services: 'Financials',
  industrials: 'Industrials', healthcare: 'Health care', energy: 'Energy', basic_materials: 'Materials', consumer_defensive: 'Consumer staples', utilities: 'Utilities', realestate: 'Real estate'
};
const ETF_KEY = { XLK: 'technology', XLC: 'communication_services', XLY: 'consumer_cyclical', XLF: 'financial_services', XLI: 'industrials', XLV: 'healthcare', XLE: 'energy', XLB: 'basic_materials', XLP: 'consumer_defensive', XLU: 'utilities', XLRE: 'realestate' };
function keyOfProfileSector(s) {
  const t = String(s || '').toLowerCase();
  if (!t) return null;
  if (/tech/.test(t)) return 'technology';
  if (/communic|telecom|media/.test(t)) return 'communication_services';
  if (/cyclical|discretionary/.test(t)) return 'consumer_cyclical';
  if (/defensive|staples/.test(t)) return 'consumer_defensive';
  if (/financ|bank|insur/.test(t)) return 'financial_services';
  if (/industr/.test(t)) return 'industrials';
  if (/health/.test(t)) return 'healthcare';
  if (/energy/.test(t)) return 'energy';
  if (/material/.test(t)) return 'basic_materials';
  if (/utilit/.test(t)) return 'utilities';
  if (/real estate/.test(t)) return 'realestate';
  return null;
}

module.exports = { measures, signal, percentile, KEYS, ETF_KEY, keyOfProfileSector, rsi };
