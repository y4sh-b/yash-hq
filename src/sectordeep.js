// Sector deep-dive: rank the UK, European and US companies in one sector.
// Every figure is compared with the other companies in the same sector (percentiles), so "cheap" means cheap
// for that kind of business. When the sector is falling we look for turnarounds (good businesses, cheap, starting
// to recover, not value traps); when it is rising we look for leaders. Themes (defence, grids, AI…) add evidence
// from recent news and market indicators. A research aid built on public data, not advice.

// ---------- helpers ----------
const fin = (v) => typeof v === 'number' && isFinite(v);
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a) => { const s = a.filter(fin).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Share of peers this value beats (0–100). lowerBetter: a lower value scores higher.
function pctRank(values, v, lowerBetter = false) {
  const vals = values.filter(fin);
  if (!fin(v) || vals.length < 3) return null;
  const below = vals.filter((x) => (lowerBetter ? x > v : x < v)).length, same = vals.filter((x) => x === v).length;
  return Math.round(((below + 0.5 * (same - 1)) / Math.max(1, vals.length - 1)) * 100);
}
const avg = (parts) => { const p = parts.filter((x) => fin(x.v)); if (!p.length) return null; const w = p.reduce((s, x) => s + (x.w || 1), 0); return Math.round(p.reduce((s, x) => s + x.v * (x.w || 1), 0) / w); };

// ---------- price trend for one stock (daily closes, oldest first) ----------
function technicals(closes, etfCloses) {
  const c = (closes || []).filter((v) => fin(v) && v > 0);
  if (c.length < 60) return null;
  const last = c[c.length - 1];
  const sma = (n) => (c.length >= n ? mean(c.slice(-n)) : null);
  const s20 = sma(20), s50 = sma(50), s200 = sma(200);
  const s20ago = c.length >= 30 ? mean(c.slice(-30, -10)) : null;
  const hi52 = Math.max(...c.slice(-252));
  const ret = (n) => (c.length > n ? c[c.length - 1] / c[c.length - 1 - n] - 1 : null);
  const e = (etfCloses || []).filter((v) => fin(v) && v > 0);
  const eret = (n) => (e.length > n ? e[e.length - 1] / e[e.length - 1 - n] - 1 : null);
  const rel = (n) => (ret(n) != null && eret(n) != null ? (ret(n) - eret(n)) * 100 : null);
  const m12x1 = c.length > 252 ? c[c.length - 22] / c[c.length - 253] - 1 : null;
  const e12x1 = e.length > 252 ? e[e.length - 22] / e[e.length - 253] - 1 : null;
  const low3m = Math.min(...c.slice(-63)), lowPrev = c.length > 126 ? Math.min(...c.slice(-126, -63)) : null;
  return {
    price: last, s50, s200, above50: s50 ? last > s50 : null, above200: s200 ? last > s200 : null, slope20: s20 && s20ago ? (s20 / s20ago - 1) * 100 : null,
    fromHigh: (last / hi52 - 1) * 100, r1m: ret(21) != null ? ret(21) * 100 : null, r3m: ret(63) != null ? ret(63) * 100 : null, r12: ret(252) != null ? ret(252) * 100 : null,
    rs1m: rel(21), rs3m: rel(63), rs12x1: m12x1 != null && e12x1 != null ? (m12x1 - e12x1) * 100 : null,
    higherLow: lowPrev != null ? low3m > lowPrev : null
  };
}

// ---------- scores against sector peers ----------
function fcfYield(f) { return f && fin(f.fcf) && fin(f.mcap) && f.mcap > 0 && f.finCurrency && f.currency && f.finCurrency.toUpperCase() === f.currency.toUpperCase() && f.currency !== 'GBp' ? f.fcf / f.mcap * 100 : null; }
function scorePeers(list) {
  const col = (f) => list.map((x) => f(x)).filter(fin);
  const posPE = (v) => (fin(v) && v > 0 ? v : null);   // a negative P/E (losses) isn't "cheap"
  const P = {
    fpe: col((x) => posPE(x.f && x.f.fpe)), pe: col((x) => posPE(x.f && x.f.pe)), ev: col((x) => (x.f && fin(x.f.evEbitda) && x.f.evEbitda > 0 ? x.f.evEbitda : null)), pb: col((x) => (x.f && x.f.pb > 0 ? x.f.pb : null)),
    fcfy: col((x) => fcfYield(x.f)), dy: col((x) => x.f && x.f.divYield), roe: col((x) => x.f && x.f.roe), opm: col((x) => x.f && x.f.opMargin), de: col((x) => x.f && x.f.de),
    rev: col((x) => x.f && x.f.revGrowth), eps: col((x) => x.f && x.f.epsGrowth), up: col((x) => x.upside), rs12: col((x) => x.t && x.t.rs12x1), rs1: col((x) => x.t && x.t.rs1m)
  };
  const med = { fpe: median(P.fpe), pe: median(P.pe), ev: median(P.ev), pb: median(P.pb) };
  for (const x of list) {
    const f = x.f || {};
    const valParts = [{ v: pctRank(P.fpe, posPE(f.fpe), true), w: 1.5 }, { v: pctRank(P.pe, posPE(f.pe), true) }, { v: pctRank(P.ev, f.evEbitda > 0 ? f.evEbitda : null, true), w: 1.5 }, { v: pctRank(P.pb, f.pb > 0 ? f.pb : null, true), w: 0.5 }, { v: pctRank(P.fcfy, fcfYield(f)) }, { v: pctRank(P.dy, f.divYield), w: 0.5 }];
    const have = valParts.filter((p) => fin(p.v)).length;
    x.value = have >= 2 ? avg(valParts) : null;
    x.valueLabel = x.value == null ? 'Not enough data' : x.value >= 65 ? 'Undervalued' : x.value <= 35 ? 'Overvalued' : 'Fair value';
    x.vsMedian = { fpe: posPE(f.fpe) && med.fpe ? (f.fpe / med.fpe - 1) * 100 : null, ev: f.evEbitda > 0 && med.ev ? (f.evEbitda / med.ev - 1) * 100 : null };
    x.quality = avg([{ v: pctRank(P.roe, f.roe), w: 1.5 }, { v: pctRank(P.opm, f.opMargin), w: 1.5 }, { v: pctRank(P.de, f.de, true) }, { v: fin(f.fcf) ? (f.fcf > 0 ? 75 : 15) : null }, { v: fin(f.currentRatio) ? Math.max(0, Math.min(100, f.currentRatio * 50)) : null, w: 0.5 }]);
    x.growth = avg([{ v: pctRank(P.rev, f.revGrowth) }, { v: pctRank(P.eps, f.epsGrowth) }]);
    const t = x.t || {};
    let turn = 0; if (t.above50) turn += 30; if (fin(t.rs1m) && t.rs1m > 0) turn += 25; if (fin(t.slope20) && t.slope20 > 0) turn += 20; if (t.higherLow) turn += 10;
    if (fin(t.fromHigh)) turn += t.fromHigh <= -15 && t.fromHigh >= -55 ? 15 : t.fromHigh < -55 ? 5 : 0;
    x.turn = x.t ? turn : null;
    x.momentum = avg([{ v: pctRank(P.rs12, t.rs12x1), w: 2 }, { v: t.above200 == null ? null : t.above200 ? 80 : 20 }, { v: pctRank(P.rs1, t.rs1m), w: 0.5 }]);
    x.upsideScore = pctRank(P.up, x.upside);
    // Value traps: cheap for a reason
    const trap = [];
    if (fin(f.opMargin) && f.opMargin < 0) trap.push('operating at a loss');
    if (fin(f.de) && f.de > 200 && fin(f.fcf) && f.fcf < 0) trap.push('heavy debt and cash burn');
    if (fin(f.revGrowth) && f.revGrowth < -10) trap.push(`sales shrinking ${Math.abs(f.revGrowth).toFixed(0)}%`);
    if (fin(f.epsGrowth) && f.epsGrowth < -40) trap.push('earnings falling sharply');
    x.trap = trap;
  }
  return med;
}

// ---------- themes: what's moving sectors now (UK, Europe, US) ----------
const THEMES = [
  { id: 'defence', name: 'Defence spending', sectors: ['industrials'], industry: /aerospace|defen[cs]e/i, queries: ['European defence spending', 'NATO defence budget increase', 'UK defence spending'], kw: /defen[cs]e|military|nato|rearm|missile|munition|armed forces|weapons/i },
  { id: 'grid', name: 'Power grids & electrification', sectors: ['utilities', 'industrials'], industry: /utilit|electric|grid|power|electrical equipment/i, queries: ['power grid investment Europe', 'electricity grid upgrade UK', 'data center power demand'], kw: /\bgrids?\b|transmission|electricity demand|electrification|interconnector|substation|data cent(re|er)s? power|nuclear|power demand/i },
  { id: 'ai', name: 'AI & chips', sectors: ['technology', 'communication_services'], industry: /semiconductor|software|information technology|internet|interactive media|communication equipment|computer/i, queries: ['AI data center spending', 'semiconductor demand'], kw: /\bai\b|artificial intelligence|chips?\b|semiconductor|data cent(re|er)|gpu/i },
  { id: 'glp', name: 'Drug innovation (GLP-1, biotech)', sectors: ['healthcare'], industry: /drug|biotech|pharma/i, queries: ['GLP-1 obesity drug sales', 'drug approval FDA EMA'], kw: /glp-1|obesity|weight[- ]loss drug|approval|biotech|trial results/i },
  { id: 'renew', name: 'Renewables & energy transition', sectors: ['utilities', 'industrials', 'energy'], industry: /renewable|solar|wind/i, queries: ['renewable energy investment Europe', 'offshore wind contracts', 'clean energy subsidies'], kw: /renewable|offshore wind|wind farm|solar|clean energy|energy transition|net zero|hydrogen|battery storage/i },
  { id: 'infra', name: 'Infrastructure & reshoring', sectors: ['industrials', 'basic_materials'], industry: /construction|building|engineering|aggregates|cement|machinery|rail|rental|infrastructure/i, queries: ['infrastructure spending bill', 'reshoring manufacturing investment', 'UK infrastructure projects'], kw: /infrastructure|reshoring|onshoring|construction spending|public works|rail project|factory investment/i },
  { id: 'cyber', name: 'Cybersecurity', sectors: ['technology'], industry: /software|infrastructure|security/i, queries: ['cybersecurity spending', 'major cyber attack companies'], kw: /cyber|ransomware|hack(ed|ers?)?\b|data breach|security software/i, focus: true },
  { id: 'property', name: 'Property values & REIT deals', sectors: ['realestate'], industry: null, queries: ['commercial property values UK', 'REIT takeover bid', 'house prices UK', 'office vacancy rates'], kw: /property|real estate|reit|house prices|housing market|office vacanc|warehouse|logistics space|rents?\b|landlord/i, focus: true },
  { id: 'travel', name: 'Travel & leisure demand', sectors: ['consumer_cyclical', 'industrials'], industry: /travel|lodging|resort|casino|airline|leisure|restaurant|cruise/i, queries: ['airline passenger demand', 'hotel bookings summer', 'travel spending'], kw: /airline|passenger|bookings|tourism|travel demand|hotel|cruise/i, focus: true },
  { id: 'consumer', name: 'Cost of living & shopping', sectors: ['consumer_defensive', 'consumer_cyclical'], industry: null, queries: ['UK retail sales', 'consumer confidence', 'food inflation supermarkets'], kw: /retail sales|consumer (confidence|spending)|cost of living|food inflation|shoppers|supermarket/i, focus: true },
  { id: 'credit', name: 'Bank results & credit quality', sectors: ['financial_services'], industry: /bank|credit|insurance|capital markets|asset management/i, queries: ['bank earnings', 'loan defaults rise', 'bank capital rules'], kw: /bank (results|earnings|profits?)|loan loss|defaults?|bad debt|credit quality|capital rules|basel/i, focus: true },
  { id: 'telco', name: 'Telecoms: 5G, fibre & mergers', sectors: ['communication_services'], industry: /telecom/i, queries: ['telecom merger Europe', '5G fibre rollout'], kw: /telecom|5g|fibre|fiber|spectrum|broadband/i, focus: true },
  { id: 'metals', name: 'Metal prices (copper, gold)', sectors: ['basic_materials'], macro: 'metals' },
  { id: 'mortgage', name: 'Mortgage & bond yields', sectors: ['realestate'], macro: 'rates' },
  { id: 'rates', name: 'Interest rates', sectors: ['utilities', 'consumer_cyclical'], macro: 'rates' },
  { id: 'oil', name: 'Oil price', sectors: ['energy'], macro: 'oil' },
  { id: 'curve', name: 'Yield curve (bank margins)', sectors: ['financial_services'], macro: 'curve' }
];
// newsByTheme: { id: [{title, at, link, source}] }, macro: { y10: [closes], y3m: [closes], brent: [closes] } (3 months, daily)
function themeReadings(sectorKey, { newsByTheme = {}, headlines = [], macro = {}, intel = {}, now = Date.now() } = {}) {
  const out = [];
  const chg = (a, n = 21) => (a && a.length > n ? a[a.length - 1] - a[a.length - 1 - n] : null);
  const pchg = (a, n = 21) => (a && a.length > n ? (a[a.length - 1] / a[a.length - 1 - n] - 1) * 100 : null);
  for (const th of THEMES.filter((t) => t.sectors.includes(sectorKey))) {
    if (th.macro) {
      let effect = 0, detail = '';
      if (th.macro === 'rates') { const d = chg(macro.y10); if (d != null) { effect = d < -0.15 ? 1 : d > 0.15 ? -1 : 0; detail = `US 10-year yield ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)} pts in a month — ${effect > 0 ? 'falling rates help' : effect < 0 ? 'rising rates weigh on' : 'little change for'} rate-sensitive shares`; } }
      if (th.macro === 'oil') { const d = pchg(macro.brent); if (d != null) { effect = d > 5 ? 1 : d < -5 ? -1 : 0; detail = `Brent crude ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}% in a month — ${effect > 0 ? 'supports' : effect < 0 ? 'squeezes' : 'steady for'} oil producers' profits`; } }
      if (th.macro === 'curve') { const a = macro.y10, b = macro.y3m; if (a && b && a.length > 21 && b.length > 21) { const now2 = a[a.length - 1] - b[b.length - 1], then = a[a.length - 22] - b[b.length - 22]; const d = now2 - then; effect = d > 0.1 ? 1 : d < -0.1 ? -1 : 0; detail = `10-year minus 3-month yield ${now2.toFixed(2)} pts (${d >= 0 ? 'steeper' : 'flatter'} by ${Math.abs(d).toFixed(2)} in a month) — ${effect > 0 ? 'wider lending margins for banks' : effect < 0 ? 'tighter bank margins' : 'little change'}`; } }
      if (th.macro === 'metals') { const cu = pchg(macro.copper), au = pchg(macro.gold); const parts = []; if (cu != null) parts.push(`copper ${cu >= 0 ? '+' : '−'}${Math.abs(cu).toFixed(1)}%`); if (au != null) parts.push(`gold ${au >= 0 ? '+' : '−'}${Math.abs(au).toFixed(1)}%`); const m = [cu, au].filter((v) => v != null); if (m.length) { const avg = m.reduce((a, v) => a + v, 0) / m.length; effect = avg > 4 ? 1 : avg < -4 ? -1 : 0; detail = `${parts.join(', ')} in a month — ${effect > 0 ? 'higher prices lift' : effect < 0 ? 'lower prices squeeze' : 'steady for'} miners' profits`; } }
      if (th.macro === 'rates' && th.id === 'mortgage' && detail) detail = detail.replace('rate-sensitive shares', 'property values and lending');
      if (detail) out.push({ id: th.id, name: th.name, effect, detail, stories: [], industry: null });
      continue;
    }
    // Weighted news from many outlets (see themeintel.js): the direction of the coverage, not just how much there is.
    const I = intel[th.id];
    if (I && I.buzz && I.buzz.month >= 3 && I.tone30 != null) {
      const effect = I.tone30 >= 25 ? 1 : I.tone30 <= -25 ? -1 : 0;
      out.push({ id: th.id, name: th.name, effect, focus: effect === 0, industry: th.industry,
        detail: `${I.buzz.month} stories from ${I.outlets} outlets in 30 days${I.official ? ` (${I.official} official)` : ''} · tone ${I.tone30 > 0 ? '+' : ''}${I.tone30} of ±100, weighted by source, recency and government policy`,
        stories: (I.stories || []).slice(0, 4).map((x) => ({ title: x.title, link: x.link, at: x.at, source: x.sources.join(', ') + (x.official ? ' · official' : '') })) });
      continue;
    }
    const items = [...(newsByTheme[th.id] || []), ...headlines.filter((h) => th.kw.test(h.title))];
    const seen = new Set(); const uniq = items.filter((h) => { const k = h.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return th.kw.test(h.title); });
    const week = uniq.filter((h) => h.at && now - h.at < 7 * 864e5), month = uniq.filter((h) => h.at && now - h.at < 30 * 864e5);
    const busy = week.length >= 4 ? 1 : month.length >= 3 ? 0.5 : 0;
    const effect = th.focus ? 0 : busy;
    out.push({ id: th.id, name: th.name, effect, focus: !!th.focus && busy > 0, detail: `${week.length} stor${week.length === 1 ? 'y' : 'ies'} this week, ${month.length} this month`, stories: uniq.sort((a, b) => b.at - a.at).slice(0, 4), industry: th.industry });
  }
  return out;
}

// ---------- ranking ----------
// list: [{ sym, name, region, industry, f (fundamentals) | null, t (technicals) | null, news: [], upside }]
// mode: 'turnaround' (sector falling) or 'leaders' (sector rising).
function rank(list, { mode = 'leaders', themes = [], now = Date.now() } = {}) {
  const med = scorePeers(list);
  for (const x of list) {
    const tail = themes.filter((th) => th.effect > 0 && (!th.industry || th.industry.test(x.industry || '')));
    const head = themes.filter((th) => th.effect < 0 && (!th.industry || th.industry.test(x.industry || '')));
    x.themes = [...tail.map((t) => ({ name: t.name, effect: t.effect })), ...head.map((t) => ({ name: t.name, effect: t.effect }))];
    const themeAdj = tail.reduce((s, t) => s + 6 * t.effect, 0) + head.reduce((s, t) => s + 6 * t.effect, 0);
    const parts = mode === 'turnaround'
      ? [{ v: x.value, w: 0.35 }, { v: x.quality, w: 0.3 }, { v: x.turn, w: 0.2 }, { v: x.upsideScore, w: 0.15 }]
      : [{ v: x.momentum, w: 0.3 }, { v: x.quality, w: 0.25 }, { v: x.value, w: 0.2 }, { v: x.growth, w: 0.15 }, { v: x.upsideScore, w: 0.1 }];
    // Missing figures count as neutral (50) — a company can't rank highly just because its weak numbers are unknown.
    const have = parts.filter((p) => fin(p.v));
    let s = parts.reduce((a, p) => a + (fin(p.v) ? p.v : 50) * p.w, 0) / parts.reduce((a, p) => a + p.w, 0);
    if (x.trap.length) s -= 12 * x.trap.length;
    if (mode === 'turnaround' && fin(x.quality) && x.quality < 35) s -= 10;
    // A turnaround pick should be cheap: expensive shares in a falling sector have further to fall.
    if (mode === 'turnaround') s += x.valueLabel === 'Overvalued' ? -12 : x.valueLabel === 'Undervalued' ? 5 : 0;
    else if (x.valueLabel === 'Overvalued') s -= 4;
    const eDays = x.f && x.f.earnings ? Math.ceil((x.f.earnings - now) / 864e5) : null;
    x.earningsIn = eDays != null && eDays >= 0 ? eDays : null;
    x.dataCoverage = have.length / parts.length;
    x.score = Math.max(0, Math.min(100, Math.round(s + themeAdj - (x.dataCoverage < 0.5 ? 15 : 0))));
    x.reasons = reasons(x, mode, med);
  }
  return { list: list.sort((a, b) => b.score - a.score), medians: med };
}
function reasons(x, mode, med) {
  const r = []; const f = x.f || {}, t = x.t || {};
  if (x.valueLabel === 'Undervalued') r.push(`Cheaper than most peers${fin(x.vsMedian.fpe) ? ` — forward P/E ${f.fpe.toFixed(1)} vs sector median ${med.fpe.toFixed(1)}` : fin(x.vsMedian.ev) ? ` — EV/EBITDA ${f.evEbitda.toFixed(1)} vs median ${med.ev.toFixed(1)}` : ''}`);
  if (x.valueLabel === 'Overvalued') r.push(`Priced above most peers${fin(x.vsMedian.fpe) ? ` — forward P/E ${f.fpe.toFixed(1)} vs median ${med.fpe.toFixed(1)}` : ''}`);
  if (fin(x.quality) && x.quality >= 65) r.push(`Strong business: ${[fin(f.roe) ? `return on equity ${f.roe.toFixed(0)}%` : '', fin(f.opMargin) ? `operating margin ${f.opMargin.toFixed(0)}%` : '', fin(f.fcf) && f.fcf > 0 ? 'positive free cash flow' : ''].filter(Boolean).join(', ')}`);
  if (fin(x.growth) && x.growth >= 65) r.push(`Growing faster than peers${fin(f.revGrowth) ? ` (sales ${f.revGrowth >= 0 ? '+' : ''}${f.revGrowth.toFixed(0)}%)` : ''}`);
  if (mode === 'turnaround' && fin(x.turn) && x.turn >= 55) r.push(`Early signs of a turn: ${[t.above50 ? 'back above its 50-day average' : '', fin(t.rs1m) && t.rs1m > 0 ? 'beating its sector this month' : '', t.higherLow ? 'making a higher low' : ''].filter(Boolean).join(', ')}`);
  if (mode === 'leaders' && fin(x.momentum) && x.momentum >= 65) r.push(`Leading its sector over 12 months${fin(t.rs12x1) ? ` (+${t.rs12x1.toFixed(0)} pts)` : ''}`);
  if (fin(x.upside) && x.upside > 15) r.push(`Analysts' average target ${x.upside.toFixed(0)}% above the price${fin(f.analysts) ? ` (${f.analysts} analysts)` : ''}`);
  for (const th of x.themes || []) r.push(`${th.effect > 0 ? 'Tailwind' : 'Headwind'}: ${th.name}`);
  return r;
}

module.exports = { pctRank, median, technicals, scorePeers, themeReadings, rank, THEMES, fcfYield };
