// Sector deep-dive: valuation vs peers, quality, traps, rankings and themes. Run: npm test
const assert = require('assert');
const X = require('../src/sectordeep');
assert.strictEqual(X.pctRank([10, 20, 30, 40, 50], 10, true), 100, 'lowest P/E beats every peer');
assert.strictEqual(X.pctRank([10, 20, 30, 40, 50], 50, true), 0);
assert.strictEqual(X.pctRank([10, 20], 10, true), null, 'needs at least 3 peers');
assert.strictEqual(X.median([3, 1, 2, NaN]), 2);

const co = (sym, f, t, upside = null) => ({ sym, name: sym, region: 'uk', industry: 'Aerospace & Defense', f: { currency: 'USD', finCurrency: 'USD', mcap: 1e10, ...f }, t, news: [], upside });
const goodT = { above50: true, rs1m: 3, slope20: 1, higherLow: true, fromHigh: -25, rs12x1: -5, above200: false };
const badT = { above50: false, rs1m: -4, slope20: -2, higherLow: false, fromHigh: -30, rs12x1: -15, above200: false };
const peers = () => [
  co('CHEAP_GOOD', { fpe: 9, pe: 11, evEbitda: 6, pb: 1.2, fcf: 9e8, divYield: 4, roe: 22, opMargin: 18, de: 40, revGrowth: 6, epsGrowth: 8, currentRatio: 1.6 }, goodT, 30),
  co('CHEAP_TRAP', { fpe: 7, pe: 8, evEbitda: 5, pb: 0.6, fcf: -5e8, divYield: 6, roe: -12, opMargin: -4, de: 320, revGrowth: -18, epsGrowth: -60, currentRatio: 0.7 }, badT, 40),
  co('PRICEY', { fpe: 38, pe: 45, evEbitda: 28, pb: 9, fcf: 2e8, divYield: 0.3, roe: 30, opMargin: 25, de: 20, revGrowth: 25, epsGrowth: 30, currentRatio: 2 }, { ...goodT, rs12x1: 40, above200: true }, 5),
  co('MIDDLE', { fpe: 16, pe: 18, evEbitda: 11, pb: 2.5, fcf: 3e8, divYield: 2, roe: 14, opMargin: 12, de: 80, revGrowth: 4, epsGrowth: 5, currentRatio: 1.3 }, { ...badT, rs12x1: 5 }, 10),
  co('LOSSES', { fpe: -20, pe: -15, evEbitda: -3, pb: 3, fcf: -1e8, roe: -30, opMargin: -20, de: 150, revGrowth: 2, currentRatio: 1 }, badT, 0),
  co('NODATA', {}, goodT, null)
];
const L = peers(); const med = X.scorePeers(L); const by = Object.fromEntries(L.map((x) => [x.sym, x]));
assert.strictEqual(by.CHEAP_GOOD.valueLabel, 'Undervalued'); assert.strictEqual(by.PRICEY.valueLabel, 'Overvalued');
assert.notStrictEqual(by.LOSSES.valueLabel, 'Undervalued', 'a negative P/E is not cheap');
assert.strictEqual(by.NODATA.valueLabel, 'Not enough data');
assert.ok(by.CHEAP_TRAP.trap.length >= 3, 'trap found: ' + by.CHEAP_TRAP.trap);
assert.deepStrictEqual(by.CHEAP_GOOD.trap, []);
assert.ok(by.CHEAP_GOOD.quality > by.CHEAP_TRAP.quality);
assert.strictEqual(med.fpe, 12.5, 'median of 7, 9, 16, 38 — the negative P/E is left out');
// Turnaround: the good cheap business that's turning beats the cheaper trap.
let r = X.rank(peers(), { mode: 'turnaround' }).list.map((x) => x.sym);
assert.strictEqual(r[0], 'CHEAP_GOOD', 'turnaround order: ' + r);
assert.ok(r.indexOf('CHEAP_TRAP') > r.indexOf('MIDDLE'), 'trap ranks below an ordinary company: ' + r);
// Leaders: the strong grower leads despite its price.
r = X.rank(peers(), { mode: 'leaders' }).list.map((x) => x.sym);
assert.ok(r.indexOf('PRICEY') <= 1, 'leader near the top: ' + r);
const top = X.rank(peers(), { mode: 'turnaround' }).list[0];
assert.ok(top.reasons.some((s) => /Cheaper than most peers/.test(s)) && top.reasons.some((s) => /Early signs of a turn/.test(s)), JSON.stringify(top.reasons));
// FCF yield only when the report currency matches the price currency (and never for pence prices).
assert.strictEqual(X.fcfYield({ fcf: 1e9, mcap: 1e10, currency: 'USD', finCurrency: 'USD' }), 10);
assert.strictEqual(X.fcfYield({ fcf: 1e9, mcap: 1e10, currency: 'GBp', finCurrency: 'GBP' }), null);
assert.strictEqual(X.fcfYield({ fcf: 1e9, mcap: 1e10, currency: 'GBP', finCurrency: 'USD' }), null);
// Themes
const now = Date.UTC(2027, 0, 1); const D = 864e5;
const th = X.themeReadings('industrials', { now, newsByTheme: { defence: [1, 2, 3, 4, 5].map((k) => ({ title: `European defence spending rises ${k}`, at: now - k * D })) }, headlines: [{ title: 'National Grid plans £30bn grid upgrade', at: now - D }] });
const def = th.find((t) => t.id === 'defence'), grid = th.find((t) => t.id === 'grid');
assert.strictEqual(def.effect, 1, 'busy defence news = tailwind'); assert.strictEqual(grid.effect, 0, 'one grid story is not enough');
const withTheme = X.rank([...peers()], { mode: 'turnaround', themes: th });
assert.ok(withTheme.list.find((x) => x.sym === 'CHEAP_GOOD').themes.some((t) => t.name === 'Defence spending'), 'defence company gets the defence tailwind');
const rates = X.themeReadings('utilities', { now, macro: { y10: [...Array(30).fill(4.5), 4.1] } }).find((t) => t.id === 'rates');
assert.strictEqual(rates.effect, 1, 'falling yields help utilities'); assert.ok(/−0.40/.test(rates.detail), rates.detail);
const oil = X.themeReadings('energy', { now, macro: { brent: [...Array(30).fill(70), 63] } }).find((t) => t.id === 'oil');
assert.strictEqual(oil.effect, -1);
assert.strictEqual(X.themeReadings('healthcare', { now }).some((t) => t.id === 'defence'), false, 'themes stay in their sectors');
// Technicals against the sector fund
const up = Array.from({ length: 300 }, (_, i) => 100 + i * 0.5), flat = Array(300).fill(100);
const tt = X.technicals(up, flat);
assert.ok(tt.rs1m > 0 && tt.above50 && tt.above200 && tt.rs12x1 > 0);
{ // in a falling sector, an expensive high-quality share doesn't top the turnaround list
  const L2 = peers(); L2.find((x) => x.sym === 'PRICEY').t = { ...goodT }; L2.find((x) => x.sym === 'PRICEY').upside = 45;
  const o = X.rank(L2, { mode: 'turnaround' }).list; if (o[0].valueLabel === 'Overvalued') throw new Error('overvalued share leads a turnaround list');
}
console.log('All sector deep-dive tests passed');
// 1.20 themes: news-only themes are "in the news" but never counted as a tailwind; metals read copper and gold.
{
  const now = Date.now(); const st = (t) => ({ title: t, at: now - 864e5, link: '', source: '' });
  const re = X.themeReadings('realestate', { newsByTheme: { property: [st('UK commercial property values rise'), st('REIT takeover bid for landlord'), st('House prices climb'), st('Office vacancy falls')] }, macro: {} });
  const p = re.find((t) => t.id === 'property'); assert.strictEqual(p.effect, 0); assert.strictEqual(p.focus, true);
  const mats = X.themeReadings('basic_materials', { macro: { copper: Array.from({ length: 30 }, (_, i) => 4 + i * 0.02), gold: Array.from({ length: 30 }, () => 2000) } });
  const m = mats.find((t) => t.id === 'metals'); assert.strictEqual(m.effect, 1, 'copper +12% lifts miners'); assert.ok(/copper/.test(m.detail));
  assert.ok(X.themeReadings('realestate', { macro: { y10: Array.from({ length: 30 }, (_, i) => 4.5 - i * 0.01) } }).some((t) => t.id === 'mortgage' && t.effect === 1 && /property/.test(t.detail)));
  console.log('1.20 theme tests passed');
}
// 1.21: weighted multi-source news decides the theme's direction in the sector deep-dive.
{
  const intel = { defence: { tone30: 60, buzz: { month: 9 }, outlets: 7, official: 2, stories: [{ title: 'UK raises defence spending', link: '', at: Date.now(), sources: ['GOV.UK', 'Financial Times'], official: true }] } };
  const th = X.themeReadings('industrials', { intel }).find((t) => t.id === 'defence');
  assert.strictEqual(th.effect, 1); assert.ok(/7 outlets/.test(th.detail)); assert.ok(/official/.test(th.stories[0].source));
  const neg = X.themeReadings('industrials', { intel: { defence: { ...intel.defence, tone30: -40 } } }).find((t) => t.id === 'defence');
  assert.strictEqual(neg.effect, -1, 'negative coverage is a headwind');
  console.log('1.21 weighted-news theme test passed');
}
