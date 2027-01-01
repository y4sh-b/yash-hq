// Theme intelligence: source weighting, headline tone, story clustering, volume & money flow, big-investor flows, verdicts. Run: npm test
const assert = require('assert');
const T = require('../src/themeintel');
const { SECTOR_UNIVERSE } = require('../src/universe');
const D = 864e5, now = Date.UTC(2027, 0, 1, 12);
const def = T.THEMES.find((t) => t.id === 'defence');

// Sources.
assert.strictEqual(T.sourceTier('GOV.UK').weight, 3);
assert.strictEqual(T.sourceTier('Financial Times').weight, 2); assert.strictEqual(T.sourceTier('Reuters').weight, 2);
assert.strictEqual(T.sourceTier('Sky News').weight, 1.5); assert.strictEqual(T.sourceTier('BBC · Business').weight, 1.5);
assert.strictEqual(T.sourceTier('PR Newswire').weight, 0.5); assert.strictEqual(T.sourceTier('Some Blog').weight, 1);

// Tone.
assert.ok(T.tone('UK to increase defence spending to 3% of GDP') > 0);
assert.ok(T.tone('Government delays frigate order and cuts defence budget') < 0);
assert.strictEqual(T.tone('Defence secretary visits Portsmouth'), 0);
assert.ok(T.similar('UK to raise defence spending to 3% by 2030', 'UK will raise defence spending to 3% by 2030, PM says') >= 0.6);

// News: the same policy story from GOV.UK, FT and Sky outweighs a lone blog; older stories fade.
const s = (title, publisher, ageDays, extra = {}) => ({ title, publisher, source: publisher, link: 'https://x/' + title.length, at: now - ageDays * D, ...extra });
const N = T.scoreNews(def, [
  s('Government to increase defence spending to 3% of GDP', 'GOV.UK', 1, { official: true }),
  s('UK government to increase defence spending to 3% of GDP', 'Financial Times', 1),
  s('Government will increase defence spending to 3% of GDP', 'Sky News', 1.2),
  s('Defence stocks fall as investors take profits', 'Some Blog', 3),
  s('BAE wins £1bn frigate contract', 'Reuters', 5),
  s('Supermarket prices rise', 'BBC', 1),                       // not defence
  s('Old defence budget cut', 'Reuters', 60)                      // too old
], now);
assert.strictEqual(N.buzz.month, 3, 'three distinct defence stories (one carried by three outlets)');
assert.strictEqual(N.stories[0].sources.length, 3); assert.ok(N.stories[0].official && N.stories[0].policy);
assert.ok(N.tone30 > 40, 'policy story from official + top outlets dominates: ' + N.tone30);
assert.strictEqual(N.official, 1); assert.strictEqual(N.outlets, 5);
const neg = T.scoreNews(def, [s('NATO allies cut defence budgets as economy slows', 'Reuters', 1), s('Defence orders delayed and cancelled', 'Financial Times', 2), s('Missile maker warns on profits', 'Bloomberg', 2)], now);
assert.ok(neg.tone30 < -30, 'negative coverage reads negative: ' + neg.tone30);

// Volume & money flow: a rising stock with heavy volume on up days and closes near the highs.
const bars = []; let p = 100;
for (let i = 0; i < 260; i++) { const up = i % 3 !== 0; const o = p; p = p * (up ? 1.006 : 0.996); bars.push({ o, h: Math.max(o, p) * 1.002, l: Math.min(o, p) * 0.995, c: p, v: i > 240 ? (up ? 3e6 : 1e6) : 1e6 }); }
const F = T.flowStats(bars);
assert.ok(F.r12m > 20 && F.above50 && F.above200);
assert.ok(F.volTrend > 1.4, 'volume up: ' + F.volTrend); assert.ok(F.upDown > 2, 'up-day volume: ' + F.upDown); assert.ok(F.cmf > 0.2, 'money flow: ' + F.cmf); assert.ok(F.obvTrend > 0);
assert.strictEqual(T.flowStats(bars.slice(0, 30)), null, 'needs 60 days');
const noVol = T.flowStats(bars.map((b) => ({ ...b, v: 0 })));
assert.strictEqual(noVol.volTrend, null); assert.strictEqual(noVol.cmf, null, 'no volume data → no volume readings, not zeros');

// Holder flows across a theme.
const st = (adding, cutting, extra = {}) => ({ holdersAdding: adding, holdersCutting: cutting, instPct: 70, insiderNet: { buys: 1, sells: 2 }, estimates: [{ up30: 2, down30: 0 }], ratings: { strongBuy: 2, buy: 5, hold: 3, sell: 0, strongSell: 0 }, institutions: [{ name: 'Vanguard Group Inc', kind: 'Institution', change: 2 }, { name: 'BlackRock Inc.', kind: 'Institution', change: -1 }], funds: [], ...extra });
const H = T.holderFlows({ 'BA.L': st(6, 2), LMT: st(5, 3), 'RHM.DE': null });
assert.strictEqual(H.covered, 2); assert.strictEqual(H.adding, 11); assert.strictEqual(H.cutting, 5); assert.ok(H.netHolders > 0.3);
assert.strictEqual(H.up30, 4); assert.strictEqual(H.ratings.buy, 14);
const vg = H.active.find((o) => o.name === 'Vanguard Group'); assert.ok(vg && vg.added === 2 && vg.cut === 0, 'Vanguard added in both');

// Verdicts: everything pointing up → strong long term and building momentum; missing parts are left out, not guessed.
const bench = { r1m: 1, r3m: 2, r12m: 8 };
const members = Array.from({ length: 8 }, (_, i) => ({ sym: 'S' + i, flow: { ...F, r1m: 6 + i, r12m: 30 } }));
const A = T.assess({ members, etfs: [{ sym: 'ITA', flow: F }], bench, news: N, flows: { ...H, adding: 30, cutting: 8, netHolders: 22 / 38, insiderBuys: 4, insiderSells: 3 } });
assert.ok(A.long.score >= 35, 'long: ' + A.long.score); assert.strictEqual(A.long.label, 'Strong');
assert.ok(A.swing.score >= 30, 'swing: ' + A.swing.score); assert.strictEqual(A.swing.label, 'Momentum building');
const weak = T.assess({ members: members.map((m) => ({ ...m, flow: { ...m.flow, r1m: -8, r12m: -15, above20: false, above50: false, above200: false, upDown: 0.6, cmf: -0.2, rsi: 45 } })), bench, news: neg, flows: { adding: 3, cutting: 12, netHolders: -0.6, up30: 0, down30: 6, ratings: { buy: 2, hold: 8, sell: 4 }, insiderBuys: 0, insiderSells: 6 } });
assert.ok(weak.long.score <= -35 && weak.swing.score <= -30, `weak: ${weak.long.score} ${weak.swing.score}`);
const empty = T.assess({});
assert.strictEqual(empty.long.score, null); assert.strictEqual(empty.long.label, 'Not enough data');
const onlyPrice = T.assess({ members, bench });
assert.ok(onlyPrice.long.coverage < 0.5 && onlyPrice.long.score != null, 'partial evidence is scored on what exists and says how much');
const ev = T.evidence(A, N, H); assert.ok(ev.long.length >= 3 && ev.swing.length >= 2);

// Baskets: every theme has companies we can name, and funds.
for (const t of T.THEMES) {
  assert.ok(t.basket.length >= 6, t.id + ' basket'); assert.ok(t.etfs.length >= 1, t.id + ' funds'); assert.ok(t.queries.length >= 2);
  const all = { ...SECTOR_UNIVERSE.uk, ...SECTOR_UNIVERSE.eu, ...SECTOR_UNIVERSE.us, ...T.EXTRA_NAMES };
  for (const x of [...t.basket, ...t.etfs]) assert.ok(all[x], `${t.id}: name for ${x}`);
}
assert.ok(/news\.google\.com\/rss\/search\?q=UK%20defence/.test(T.googleNewsUrl('UK defence')));
assert.ok(/gov\.uk\/search\/news-and-communications\.atom\?organisations%5B%5D=ministry-of-defence/.test(T.govFeed('ministry-of-defence').url));
console.log('theme intelligence tests passed');
