'use strict';
// Theme intelligence: everything that points to whether a theme (defence, grids, AI…) is gaining or losing support,
// from four independent kinds of evidence, each shown separately so a decision can be checked:
//   1. News & policy — many outlets (GOV.UK, FT, Reuters, Bloomberg, Sky, BBC, Guardian, CNBC…), weighted by how
//      authoritative the source is, how recent, whether it's government policy, and how many outlets carry the story.
//   2. Price & breadth — how the basket of theme companies and theme funds is doing against world shares.
//   3. Volume & money flow — is trading volume rising, is it heavier on up days or down days (accumulation), Chaikin money flow.
//   4. Big investors & analysts — banks, funds and asset managers adding or cutting (quarterly filings), insider buying,
//      analysts raising or cutting forecasts.
// The long-term view leans on 1, 4 and the 12-month trend; the swing view on 1-month momentum, volume and fresh news.
// Pure functions (no network) so they can be tested. A research aid, not advice.

const NEWS_HALF_LIFE_DAYS = 7;

// ---------- the themes ----------
const THEMES = [
  { id: 'defence', name: 'Defence spending', sectors: ['industrials'],
    basket: ['BA.L', 'RR.L', 'QQ.L', 'CHG.L', 'BAB.L', 'RHM.DE', 'HO.PA', 'LDO.MI', 'SAAB-B.ST', 'KOG.OL', 'HAG.DE', 'SAF.PA', 'LMT', 'RTX', 'NOC', 'GD', 'LHX', 'HII'],
    etfs: ['ITA', 'XAR'], queries: ['UK defence spending', 'European defence budget', 'NATO defence spending', 'defence contract awarded'],
    gov: ['ministry-of-defence'], kw: /defen[cs]e|military|nato|rearm|missile|munition|armed forces|weapons|fighter jet|warship|frigate|submarine|pentagon/i },
  { id: 'grid', name: 'Power grids & electrification', sectors: ['utilities', 'industrials'],
    basket: ['NG.L', 'SSE.L', 'SIE.DE', 'ABBN.SW', 'SU.PA', 'PRY.MI', 'LR.PA', 'ETN', 'GEV', 'PWR', 'VRT', 'EMR', 'HUBB'],
    etfs: ['GRID'], queries: ['electricity grid investment', 'power grid upgrade', 'data centre power demand'],
    gov: ['department-for-energy-security-and-net-zero', 'ofgem'], kw: /\bgrids?\b|transmission|electricity demand|electrification|interconnector|substation|data cent(re|er)s?.{0,20}power|power demand|pylons?/i },
  { id: 'ai', name: 'AI & chips', sectors: ['technology', 'communication_services'],
    basket: ['NVDA', 'AMD', 'AVGO', 'TSM', 'ASML.AS', 'BESI.AS', 'MSFT', 'GOOGL', 'META', 'AMZN', 'ARM', 'IFX.DE', 'MU'],
    etfs: ['SMH'], queries: ['AI data centre spending', 'semiconductor demand', 'AI chips export'],
    gov: ['department-for-science-innovation-and-technology'], kw: /\bai\b|artificial intelligence|chips?\b|semiconductor|data cent(re|er)|gpu|nvidia/i },
  { id: 'glp', name: 'Drug innovation (GLP-1, biotech)', sectors: ['healthcare'],
    basket: ['NOVO-B.CO', 'LLY', 'AZN.L', 'GSK.L', 'ROG.SW', 'NOVN.SW', 'SAN.PA', 'VRTX', 'AMGN', 'REGN'],
    etfs: ['XBI'], queries: ['GLP-1 obesity drug', 'drug approval FDA', 'biotech trial results'],
    gov: ['medicines-and-healthcare-products-regulatory-agency'], kw: /glp-1|obesity|weight[- ]loss|approval|approved|biotech|trial|drug pric/i },
  { id: 'renew', name: 'Renewables & energy transition', sectors: ['utilities', 'industrials', 'energy'],
    basket: ['SSE.L', 'DRX.L', 'ORSTED.CO', 'VWS.CO', 'RWE.DE', 'IBE.MC', 'EDP.LS', 'NEE', 'ENPH', 'FSLR'],
    etfs: ['ICLN'], queries: ['offshore wind auction', 'renewable energy investment', 'clean energy subsidies'],
    gov: ['department-for-energy-security-and-net-zero'], kw: /renewable|offshore wind|wind farm|solar|clean energy|energy transition|net zero|hydrogen|battery storage|contracts for difference/i },
  { id: 'infra', name: 'Infrastructure & reshoring', sectors: ['industrials', 'basic_materials'],
    basket: ['HEI.DE', 'HOLN.SW', 'CRH', 'VMC', 'MLM', 'PWR', 'URI', 'CAT', 'WEIR.L', 'IMI.L'],
    etfs: ['PAVE'], queries: ['infrastructure spending plan', 'reshoring manufacturing', 'UK infrastructure strategy'],
    gov: ['hm-treasury', 'department-for-transport'], kw: /infrastructure|reshoring|onshoring|construction spending|public works|rail|roads? (project|scheme)|factory investment|national wealth fund/i },
  { id: 'cyber', name: 'Cybersecurity', sectors: ['technology'],
    basket: ['CRWD', 'PANW', 'FTNT', 'ZS', 'NET', 'OKTA'],
    etfs: ['CIBR'], queries: ['cybersecurity spending', 'cyber attack'],
    gov: ['national-cyber-security-centre'], kw: /cyber|ransomware|hack(ed|ers?)?\b|data breach|security software/i },
  { id: 'property', name: 'Property & housebuilding', sectors: ['realestate', 'consumer_cyclical'],
    basket: ['LAND.L', 'BLND.L', 'SGRO.L', 'BKG.L', 'PSN.L', 'TW.L', 'BTRW.L', 'VNA.DE', 'URW.PA', 'PLD', 'AMT', 'EQIX', 'O', 'SPG'],
    etfs: ['VNQ'], queries: ['UK house prices', 'housebuilding targets', 'commercial property values', 'REIT takeover'],
    gov: ['ministry-of-housing-communities-and-local-government'], kw: /property|real estate|reit|house ?prices|housing|housebuild|mortgage|planning reform|office vacanc|warehouse|landlord|new homes/i },
  { id: 'travel', name: 'Travel & leisure', sectors: ['consumer_cyclical', 'industrials'],
    basket: ['IAG.L', 'EZJ.L', 'IHG.L', 'WTB.L', 'AC.PA', 'BKNG', 'MAR', 'HLT', 'RCL', 'CCL'],
    etfs: ['JETS'], queries: ['airline passenger demand', 'travel bookings', 'hotel demand'],
    gov: [], kw: /airline|passenger|bookings|tourism|travel|hotel|cruise|holiday/i },
  { id: 'consumer', name: 'Cost of living & shopping', sectors: ['consumer_defensive', 'consumer_cyclical'],
    basket: ['TSCO.L', 'SBRY.L', 'MKS.L', 'NXT.L', 'ULVR.L', 'CA.PA', 'WMT', 'COST', 'PG'],
    etfs: ['XLP'], queries: ['UK retail sales', 'consumer confidence', 'food inflation'],
    gov: [], kw: /retail sales|consumer (confidence|spending)|cost of living|inflation|shoppers|supermarket|wages/i },
  { id: 'credit', name: 'Banks & credit', sectors: ['financial_services'],
    basket: ['HSBA.L', 'BARC.L', 'LLOY.L', 'NWG.L', 'BNP.PA', 'SAN.MC', 'ISP.MI', 'DBK.DE', 'JPM', 'BAC', 'C', 'WFC'],
    etfs: ['KBE', 'EUFN'], queries: ['bank profits interest rates', 'loan defaults', 'bank capital rules'],
    gov: ['hm-treasury', 'bank-of-england'], kw: /bank|loan|default|credit|capital rules|basel|interest rates?|lending|mortgage/i },
  { id: 'telco', name: 'Telecoms: 5G, fibre & mergers', sectors: ['communication_services'],
    basket: ['VOD.L', 'BT-A.L', 'ORA.PA', 'TEF.MC', 'DTE.DE', 'KPN.AS', 'T', 'VZ', 'TMUS'],
    etfs: ['XTL'], queries: ['telecom merger', '5G fibre rollout'],
    gov: ['ofcom'], kw: /telecom|5g|fibre|fiber|spectrum|broadband|mobile network/i },
  { id: 'metals', name: 'Mining & metals', sectors: ['basic_materials'],
    basket: ['RIO.L', 'AAL.L', 'GLEN.L', 'ANTO.L', 'FRES.L', 'EDV.L', 'BOL.ST', 'NHY.OL', 'FCX', 'NEM'],
    etfs: ['COPX', 'GDX'], queries: ['copper price', 'gold price', 'critical minerals'],
    gov: [], kw: /copper|gold|mining|miners?\b|lithium|critical minerals|metals?\b|iron ore/i },
  { id: 'oil', name: 'Oil & gas', sectors: ['energy'],
    basket: ['SHEL.L', 'BP.L', 'HBR.L', 'TTE.PA', 'ENI.MI', 'EQNR.OL', 'REP.MC', 'XOM', 'CVX', 'COP', 'OXY'],
    etfs: ['XLE'], queries: ['oil price OPEC', 'North Sea windfall tax', 'gas prices Europe'],
    gov: ['department-for-energy-security-and-net-zero'], kw: /\boil\b|opec|crude|brent|\bgas\b|lng|north sea|windfall tax|drilling/i }
];
const EXTRA_NAMES = { VRT: 'Vertiv', HUBB: 'Hubbell', ENPH: 'Enphase Energy', FSLR: 'First Solar', CRH: 'CRH', OKTA: 'Okta', BTRW: 'Barratt Redrow', 'BTRW.L': 'Barratt Redrow', REGN: 'Regeneron', ITA: 'iShares US Aerospace & Defense ETF', XAR: 'SPDR Aerospace & Defense ETF', GRID: 'First Trust Smart Grid ETF', SMH: 'VanEck Semiconductor ETF', XBI: 'SPDR Biotech ETF', ICLN: 'iShares Global Clean Energy ETF', PAVE: 'Global X US Infrastructure ETF', CIBR: 'First Trust Cybersecurity ETF', VNQ: 'Vanguard Real Estate ETF', JETS: 'US Global Jets ETF', XLP: 'Consumer Staples SPDR', KBE: 'SPDR Bank ETF', EUFN: 'iShares Europe Financials ETF', XTL: 'SPDR Telecom ETF', COPX: 'Global X Copper Miners ETF', GDX: 'VanEck Gold Miners ETF', XLE: 'Energy SPDR' };
const BENCH = 'ACWI';   // world shares

// General feeds scanned for every theme (headlines are matched by each theme's keywords).
const FEEDS = [
  { name: 'Sky News · Business', url: 'https://feeds.skynews.com/feeds/rss/business.xml' },
  { name: 'Sky News · Politics', url: 'https://feeds.skynews.com/feeds/rss/politics.xml' },
  { name: 'BBC · Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
  { name: 'BBC · Politics', url: 'https://feeds.bbci.co.uk/news/politics/rss.xml' },
  { name: 'Financial Times · Companies', url: 'https://www.ft.com/companies?format=rss' },
  { name: 'Financial Times · World', url: 'https://www.ft.com/world?format=rss' },
  { name: 'The Guardian · Business', url: 'https://www.theguardian.com/uk/business/rss' },
  { name: 'CNBC · Business', url: 'https://www.cnbc.com/id/10001147/device/rss/rss.html' },
  { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
  { name: 'Bank of England', url: 'https://www.bankofengland.co.uk/rss/news' },
  { name: 'U.S. Department of Defense', url: 'https://www.defense.gov/DesktopModules/ArticleCS/RSS.ashx?ContentType=1&Site=945&max=20' }
];
const govFeed = (org) => ({ name: 'GOV.UK', org, url: `https://www.gov.uk/search/news-and-communications.atom?organisations%5B%5D=${encodeURIComponent(org)}` });
// Google News search gathers Reuters, Bloomberg, FT, Sky, the Times, Telegraph and more for each theme question.
const googleNewsUrl = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:30d')}&hl=en-GB&gl=GB&ceid=GB:en`;

// ---------- news scoring ----------
const TIERS = [
  [3, 'Official', /gov\.uk|ministry of|department (of|for)|hm treasury|bank of england|nato|european commission|white house|u\.s\. department|pentagon|downing street|parliament|federal reserve|ecb|ofgem|ofcom|mhra/i],
  [2, 'Top financial', /financial times|\bft\b|reuters|bloomberg|wall street journal|\bwsj\b|the economist/i],
  [1.5, 'Major outlet', /\bbbc\b|sky news|guardian|the times|telegraph|cnbc|marketwatch|barron|associated press|\bap news|politico|independent|yahoo finance|forbes|nikkei|handelsblatt|les echos/i],
  [0.5, 'Company press release', /pr newswire|globe ?newswire|business wire|accesswire|press release/i]
];
function sourceTier(name) { const n = String(name || ''); for (const [w, label, re] of TIERS) if (re.test(n)) return { weight: w, label }; return { weight: 1, label: 'Other' }; }
const POS = /\b(increase[sd]?|boost(s|ed)?|rais(e|es|ed|ing)|ris(e|es|ing)|rose|record|approv(e|es|ed|al)|award(s|ed)?|wins?|won|contracts?|invest(s|ed|ment)?|expan(d|ds|ded|sion)|surg(e|es|ed)|jump(s|ed)?|soar(s|ed)?|beat(s)?|upgrade[sd]?|growth|grow(s|ing)?|strong|demand|orders?|deal|plans? to (spend|build|buy)|ramp(s|ed)? up|higher|gains?|rally|rallies|accelerat|backs?|commit(s|ted|ment))\b/i;
const NEG = /\b(cut(s|ting)?|delay(s|ed)?|scrap(s|ped)?|fall(s|ing)?|fell|slump(s|ed)?|cancel(s|led|ed)?|probe|fine[sd]?|warn(s|ed|ing)?|downgrade[sd]?|ban(s|ned)?|tariffs?|loss(es)?|plunge[sd]?|drop(s|ped)?|slow(s|ed|ing|down)?|weak(er|ness)?|shortfall|strike[s]?|halt(s|ed)?|lower|crisis|squeeze|collapse[sd]?|slash(es|ed)?|miss(es|ed)?|default(s|ed)?|layoffs?|job cuts|shrink)\b/i;
const POLICY = /government|minister|chancellor|budget|spending review|white paper|parliament|prime minister|downing street|nato|commission|congress|pentagon|treasury|strategy|legislation|bill\b|subsid/i;
function tone(title) {
  const t = String(title || '');
  const p = (t.match(new RegExp(POS.source, 'gi')) || []).length, n = (t.match(new RegExp(NEG.source, 'gi')) || []).length;
  if (!p && !n) return 0;
  return Math.max(-1, Math.min(1, (p - n) / Math.max(1, Math.max(p, n))));
}
const words = (t) => new Set(String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3));
function similar(a, b) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let i = 0; for (const w of A) if (B.has(w)) i++; return i / Math.min(A.size, B.size); }

// stories: [{title, link, source, publisher?, at, official?}] → scored summary for one theme.
function scoreNews(theme, stories, now = Date.now()) {
  const rel = stories.filter((s) => s && s.title && s.at && now - s.at < 45 * 864e5 && s.at <= now + 36e5 && (s.official || theme.kw.test(s.title)));
  // Group the same story carried by several outlets; more outlets = more weight.
  const clusters = [];
  for (const s of rel.sort((a, b) => b.at - a.at)) {
    const src = s.publisher || s.source;
    const c = clusters.find((k) => similar(k.title, s.title) >= 0.6);
    if (c) { if (!c.sources.includes(src)) c.sources.push(src); c.tier = Math.max(c.tier, sourceTier(src).weight); if (s.official) c.official = true; continue; }
    clusters.push({ title: s.title, link: s.link, at: s.at, sources: [src], tier: sourceTier(src).weight, tierLabel: sourceTier(src).label, official: !!s.official });
  }
  let t7 = 0, t30 = 0, prior = 0, w7 = 0, w30 = 0, wPrior = 0;
  for (const c of clusters) {
    c.tone = tone(c.title);
    c.policy = c.official || POLICY.test(c.title);
    if (c.official) { c.tier = Math.max(c.tier, 3); c.tierLabel = 'Official'; }
    const age = (now - c.at) / 864e5;
    c.weight = c.tier * (c.policy ? 1.5 : 1) * Math.min(2, 1 + 0.25 * (c.sources.length - 1)) * Math.pow(0.5, age / NEWS_HALF_LIFE_DAYS);
    if (age <= 30) { t30 += c.weight * c.tone; w30 += c.weight; }
    if (age <= 7) { t7 += c.tier * c.tone; w7 += c.tier; } else if (age <= 28) { prior += c.tier * c.tone; wPrior += c.tier; }
  }
  const month = clusters.filter((c) => now - c.at <= 30 * 864e5);
  const week = clusters.filter((c) => now - c.at <= 7 * 864e5);
  const outlets = new Set(month.flatMap((c) => c.sources));
  return {
    // −100…100: the weighted average direction of the coverage, scaled down when there's little of it (full confidence from ~8 weight points,
    // e.g. three recent FT/Reuters policy stories).
    tone30: w30 ? Math.round(t30 / w30 * Math.min(1, w30 / 8) * 100) : null,
    toneWeek: w7 ? Math.round(t7 / w7 * 100) : null, tonePrior: wPrior ? Math.round(prior / wPrior * 100) : null,
    buzz: { week: week.length, month: month.length, perWeekPrior: Math.round(clusters.filter((c) => now - c.at > 7 * 864e5 && now - c.at <= 35 * 864e5).length / 4 * 10) / 10 },
    outlets: outlets.size, official: month.filter((c) => c.official).length, policy: month.filter((c) => c.policy).length,
    stories: clusters.filter((c) => now - c.at <= 30 * 864e5).sort((a, b) => b.weight - a.weight).slice(0, 12)
      .map((c) => ({ title: c.title, link: c.link, at: c.at, sources: c.sources.slice(0, 5), tier: c.tierLabel, official: c.official, policy: c.policy, tone: c.tone }))
  };
}

// ---------- price, volume & money flow for one stock (daily bars {o,h,l,c,v}) ----------
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const med = (a) => { const s = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function flowStats(bars) {
  const b = (bars || []).filter((x) => x && x.c > 0);
  const n = b.length; if (n < 60) return null;
  const c = b.map((x) => x.c), last = c[n - 1];
  const ret = (d) => (n > d ? (last / c[n - 1 - d] - 1) * 100 : null);
  const sma = (d) => (n >= d ? avg(c.slice(-d)) : null);
  const vols = b.map((x) => x.v || 0); const hasVol = vols.slice(-20).some((v) => v > 0);
  let up = 0, down = 0, mfv = 0, vsum = 0, obv = 0; const obvS = [];
  for (let i = Math.max(1, n - 60); i < n; i++) {
    const x = b[i], d = x.c - b[i - 1].c, v = x.v || 0;
    obv += d > 0 ? v : d < 0 ? -v : 0; obvS.push(obv);
    if (i >= n - 20) { if (d > 0) up += v; else if (d < 0) down += v; const rng = (x.h || x.c) - (x.l || x.c); if (rng > 0) mfv += (((x.c - (x.l || x.c)) - ((x.h || x.c) - x.c)) / rng) * v; vsum += v; }
  }
  let g = 0, l = 0; for (let i = n - 14; i < n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  const avg20 = avg(vols.slice(-20)), avg100 = avg(vols.slice(-100));
  return {
    price: last, r1m: ret(21), r3m: ret(63), r12m: ret(252),
    above20: sma(20) != null ? last > sma(20) : null, above50: sma(50) != null ? last > sma(50) : null, above200: sma(200) != null ? last > sma(200) : null,
    rsi: l === 0 ? 100 : 100 - 100 / (1 + g / l),
    volTrend: hasVol && avg100 > 0 ? avg20 / avg100 : null,                           // >1: trading more than usual
    upDown: hasVol && down > 0 ? up / down : (hasVol && up > 0 ? 3 : null),            // >1: more volume on up days (accumulation)
    cmf: hasVol && vsum > 0 ? mfv / vsum : null,                                       // Chaikin money flow, −1…1
    obvTrend: hasVol && obvS.length > 21 && avg20 > 0 ? (obvS[obvS.length - 1] - obvS[obvS.length - 21]) / (avg20 * 20) : null,
    dollarVol: hasVol ? avg20 * last : null
  };
}

// ---------- big-investor flows across a theme (from each company's parsed filings, see yahoo.parseStreet) ----------
function holderFlows(streets) {
  const inst = {}; let adding = 0, cutting = 0, instPct = [], buys = 0, sells = 0, up30 = 0, down30 = 0, ratings = { buy: 0, hold: 0, sell: 0 }, covered = 0;
  for (const [sym, st] of Object.entries(streets || {})) {
    if (!st) continue; covered++;
    adding += st.holdersAdding || 0; cutting += st.holdersCutting || 0;
    if (st.instPct != null) instPct.push(st.instPct);
    const N = st.insiderNet || {}; buys += N.buys || 0; sells += N.sells || 0;
    for (const e of st.estimates || []) { up30 += e.up30 || 0; down30 += e.down30 || 0; }
    const R = st.ratings; if (R) { ratings.buy += R.strongBuy + R.buy; ratings.hold += R.hold; ratings.sell += R.sell + R.strongSell; }
    for (const h of [...(st.institutions || []), ...(st.funds || [])]) {
      if (h.change == null) continue;
      const k = h.name.replace(/,? (inc|llc|ltd|plc|corp|corporation|group|n\.a\.|l\.p\.)\.?$/i, '').trim();
      const o = inst[k] || (inst[k] = { name: k, kind: h.kind, added: 0, cut: 0, names: [] });
      if (h.change > 0.5) { o.added++; o.names.push('+' + sym); } else if (h.change < -0.5) { o.cut++; o.names.push('−' + sym); }
    }
  }
  const active = Object.values(inst).filter((o) => o.added + o.cut > 0).sort((a, b) => (b.added + b.cut) - (a.added + a.cut) || b.added - a.added).slice(0, 10);
  return { covered, adding, cutting, netHolders: adding + cutting ? (adding - cutting) / (adding + cutting) : null, instPct: med(instPct), insiderBuys: buys, insiderSells: sells, up30, down30, ratings, active };
}

// ---------- verdicts ----------
const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
function blend(parts) {
  const have = parts.filter((p) => p.value != null && isFinite(p.value));
  const w = have.reduce((s, p) => s + p.w, 0);
  if (!w) return { score: null, coverage: 0, parts };
  return { score: Math.round(have.reduce((s, p) => s + p.w * clamp(p.value), 0) / w * 100), coverage: w / parts.reduce((s, p) => s + p.w, 0), parts };
}
function labelLong(s) { return s == null ? 'Not enough data' : s >= 35 ? 'Strong' : s >= 12 ? 'Positive' : s > -12 ? 'Mixed' : s > -35 ? 'Weak' : 'Very weak'; }
function labelSwing(s) { return s == null ? 'Not enough data' : s >= 30 ? 'Momentum building' : s >= 10 ? 'Leaning up' : s > -10 ? 'Neutral' : s > -30 ? 'Fading' : 'Under pressure'; }

// members: [{sym, flow}], etfs: [{sym, flow}], bench: flow of world shares, news: scoreNews(), flows: holderFlows()
function assess({ members = [], etfs = [], bench = null, news = null, flows = null }) {
  const F = members.map((m) => m.flow).filter(Boolean);
  const E = etfs.map((m) => m.flow).filter(Boolean);
  const share = (k) => { const v = F.filter((f) => f[k] != null); return v.length ? v.filter((f) => f[k]).length / v.length : null; };
  const basket = {
    n: F.length, r1m: med(F.map((f) => f.r1m)), r3m: med(F.map((f) => f.r3m)), r12m: med(F.map((f) => f.r12m)),
    above20: share('above20'), above50: share('above50'), above200: share('above200'), rsi: med(F.map((f) => f.rsi)),
    volTrend: med(F.map((f) => f.volTrend)), upDown: med(F.map((f) => f.upDown)), cmf: med(F.map((f) => f.cmf)), accumulating: F.filter((f) => f.cmf != null).length ? F.filter((f) => f.cmf > 0.05).length / F.filter((f) => f.cmf != null).length : null,
    etfR1m: med(E.map((f) => f.r1m)), etfR12m: med(E.map((f) => f.r12m)), etfVolTrend: med(E.map((f) => f.volTrend)), etfUpDown: med(E.map((f) => f.upDown))
  };
  const rel = (k) => (basket[k] != null && bench && bench[k] != null ? basket[k] - bench[k] : null);
  basket.rel1m = rel('r1m'); basket.rel3m = rel('r3m'); basket.rel12m = rel('r12m');
  const acc = basket.upDown != null || basket.cmf != null ? ((basket.upDown != null ? clamp(Math.log2(basket.upDown)) : 0) + (basket.cmf != null ? clamp(basket.cmf * 6) : 0)) / ((basket.upDown != null) + (basket.cmf != null)) : null;
  const etfAcc = basket.etfUpDown != null ? clamp(Math.log2(basket.etfUpDown)) : null;
  const N = news || {}, H = flows || {};
  const analystV = H.up30 + H.down30 >= 4 ? (H.up30 - H.down30) / (H.up30 + H.down30) : null;
  const ratingV = H.ratings && H.ratings.buy + H.ratings.hold + H.ratings.sell >= 10 ? (H.ratings.buy - H.ratings.sell) / (H.ratings.buy + H.ratings.hold + H.ratings.sell) - 0.3 : null;   // most coverage is "buy"; 30% net is the usual baseline
  const insiderV = H.insiderBuys + H.insiderSells >= 3 ? clamp((H.insiderBuys - H.insiderSells / 3) / (H.insiderBuys + H.insiderSells / 3)) : null;   // directors sell routinely; buys are the signal
  const long = blend([
    { key: 'news', label: 'News & policy (30 days)', w: 0.25, value: N.tone30 != null && N.buzz && N.buzz.month >= 3 ? N.tone30 / 100 : null },
    { key: 'holders', label: 'Big investors adding vs cutting', w: 0.25, value: H.adding + H.cutting >= 8 ? H.netHolders : null },
    { key: 'analysts', label: 'Analyst forecast changes & ratings', w: 0.2, value: analystV != null || ratingV != null ? ((analystV ?? ratingV) + (ratingV ?? analystV)) / 2 : null },
    { key: 'trend', label: '12-month trend vs world shares', w: 0.2, value: basket.rel12m != null || basket.above200 != null ? ((basket.rel12m != null ? Math.tanh(basket.rel12m / 15) : 0) * 0.6 + (basket.above200 != null ? (basket.above200 - 0.5) * 2 : 0) * 0.4) / ((basket.rel12m != null) * 0.6 + (basket.above200 != null) * 0.4) : null },
    { key: 'insiders', label: 'Company directors buying', w: 0.1, value: insiderV }
  ]);
  const newsMom = N.toneWeek != null && N.buzz && N.buzz.week >= 2 ? clamp((N.toneWeek - (N.tonePrior || 0) * 0.5) / 100 + (N.buzz.week > 1.5 * Math.max(1, N.buzz.perWeekPrior) ? 0.2 * Math.sign(N.toneWeek || 0) : 0)) : null;
  const swing = blend([
    { key: 'momentum', label: '1-month move vs world shares', w: 0.3, value: basket.rel1m != null ? Math.tanh(basket.rel1m / 5) : (basket.r1m != null ? Math.tanh(basket.r1m / 6) : null) },
    { key: 'breadth', label: 'Share of theme stocks above 20 & 50-day averages', w: 0.2, value: basket.above50 != null ? ((basket.above50 - 0.5) * 2 + (basket.above20 != null ? (basket.above20 - 0.5) * 2 : (basket.above50 - 0.5) * 2)) / 2 : null },
    { key: 'volume', label: 'Volume & money flow (accumulation)', w: 0.3, value: acc != null ? clamp(acc * (basket.volTrend != null ? Math.min(1.5, Math.max(0.7, basket.volTrend)) : 1) * 0.8 + (etfAcc != null ? etfAcc * 0.2 : 0)) : null },
    { key: 'newsNow', label: 'Fresh news this week', w: 0.2, value: newsMom }
  ]);
  let swingLabel = labelSwing(swing.score);
  if (basket.rel1m != null && basket.rel1m < -5 && basket.rsi != null && basket.rsi < 38 && acc != null && acc > 0.1) swingLabel = 'Oversold, buyers stepping in';
  return { basket, long: { ...long, label: labelLong(long.score) }, swing: { ...swing, label: swingLabel } };
}

// Plain-English evidence lines for each part (shown under the verdicts).
function evidence(a, news, flows) {
  const B = a.basket, N = news || {}, H = flows || {}, out = { long: [], swing: [] };
  const p = (v, d = 1) => (v == null ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d) + '%');
  if (N.buzz) out.long.push(`${N.buzz.month} stories in 30 days from ${N.outlets} outlets${N.official ? `, ${N.official} official (GOV.UK, NATO, central banks…)` : ''}; tone ${N.tone30 == null ? '—' : (N.tone30 > 0 ? '+' : '') + N.tone30} on a −100…+100 scale, weighted by source and recency`);
  if (H.covered) out.long.push(`Across ${H.covered} companies' latest filings: ${H.adding} top holders added, ${H.cutting} cut${H.instPct != null ? `; institutions own a median ${H.instPct.toFixed(0)}%` : ''}`);
  if (H.up30 + H.down30) out.long.push(`Analysts raised ${H.up30} and cut ${H.down30} earnings forecasts in the last 30 days`);
  if (H.insiderBuys + H.insiderSells) out.long.push(`Company directors: ${H.insiderBuys} buys, ${H.insiderSells} sells in 6 months`);
  if (B.r12m != null) out.long.push(`Theme stocks ${p(B.r12m)} over 12 months (median)${B.rel12m != null ? `, ${p(B.rel12m)} vs world shares` : ''}${B.above200 != null ? `; ${Math.round(B.above200 * 100)}% above their 200-day average` : ''}`);
  if (B.r1m != null) out.swing.push(`1 month: ${p(B.r1m)} (median)${B.rel1m != null ? `, ${p(B.rel1m)} vs world shares` : ''}${B.above50 != null ? `; ${Math.round(B.above50 * 100)}% above the 50-day, ${Math.round((B.above20 || 0) * 100)}% above the 20-day` : ''}`);
  if (B.volTrend != null) out.swing.push(`Volume ${B.volTrend.toFixed(2)}× its 100-day norm; ${B.upDown != null ? B.upDown.toFixed(2) + '× as much volume on up days as down days' : ''}${B.accumulating != null ? `; ${Math.round(B.accumulating * 100)}% of stocks show buying pressure (money flow)` : ''}`);
  if (B.etfVolTrend != null) out.swing.push(`Theme funds: volume ${B.etfVolTrend.toFixed(2)}× normal, ${B.etfR1m != null ? p(B.etfR1m) + ' in a month' : ''}`);
  if (N.buzz) out.swing.push(`${N.buzz.week} stories this week (${N.buzz.perWeekPrior}/week before)${N.toneWeek != null ? `, tone ${N.toneWeek > 0 ? '+' : ''}${N.toneWeek}` : ''}`);
  if (B.rsi != null) out.swing.push(`Median RSI ${Math.round(B.rsi)}${B.rsi > 70 ? ' — stretched, pullbacks are common from here' : B.rsi < 30 ? ' — oversold' : ''}`);
  return out;
}

module.exports = { THEMES, EXTRA_NAMES, BENCH, FEEDS, govFeed, googleNewsUrl, sourceTier, tone, similar, scoreNews, flowStats, holderFlows, assess, evidence, labelLong, labelSwing, med };
