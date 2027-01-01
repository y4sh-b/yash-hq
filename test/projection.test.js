// Projections, tracked-trade status, ownership/analyst parsing and the sector company lists. Run: npm test
const assert = require('assert');
const P = require('../src/projection');
const { parseStreet } = require('../src/connectors/yahoo');
const { SECTOR_UNIVERSE, UNIVERSE } = require('../src/universe');
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);

// Volatility: alternating ±1% moves → daily stdev ≈ 1%.
const c = [100]; for (let i = 1; i < 300; i++) c.push(c[i - 1] * (i % 2 ? 1.01 : 1 / 1.01));
near(P.dailyVol(c), 0.00995, 0.0003, 'daily vol');
const r = P.volRange(100, 0.01, 25);
near(r.hi68, 100 * Math.exp(0.05), 1e-9, '68% top'); near(r.lo68, 100 * Math.exp(-0.05), 1e-9, '68% bottom');
assert.ok(r.lo95 < r.lo68 && r.hi95 > r.hi68, '95% range is wider');
assert.strictEqual(P.volRange(0, 0.01, 10), null);

// History: a steady riser went up over every 10-day spell.
const up = Array.from({ length: 200 }, (_, i) => 100 * 1.001 ** i);
const h = P.histForward(up, 10);
assert.strictEqual(Math.round(h.upPct), 100); near(h.median, (1.001 ** 10 - 1) * 100, 1e-6, 'median 10-day');
assert.strictEqual(P.histForward(up.slice(0, 20), 10), null, 'too little history');

// Analysts.
const a = P.analyst({ target: 120, targetLow: 90, targetHigh: 150, analysts: 12, recMean: 2.1 }, 100);
assert.strictEqual(Math.round(a.upside), 20); assert.strictEqual(a.consensus, 'Buy'); assert.strictEqual(Math.round(a.lowUp), -10);
assert.strictEqual(P.consensus(1.2), 'Strong buy'); assert.strictEqual(P.consensus(3), 'Hold'); assert.strictEqual(P.consensus(4.8), 'Strong sell');

// Long-term plan: analyst average with enough cover, else the top of the one-year range.
const pj = P.project(c, { target: 130, analysts: 8 }, { days: 252, price: 100 });
const lp = P.longPlan(pj); assert.strictEqual(lp.target, 130); assert.ok(/8 analyst/.test(lp.targetSource)); assert.ok(lp.review < 100);
const lp2 = P.longPlan(P.project(c, { target: 130, analysts: 1 }, { days: 252, price: 100 }));
assert.ok(lp2.target > 100 && lp2.target !== 130 && /range/.test(lp2.targetSource));

// Tracked trades.
const now = Date.UTC(2027, 0, 20);
const t = { units: 10, price: 100, at: now - 10 * 864e5, plan: { target: 110, stop: 95, holdDays: 14 }, earnings: now + 3 * 864e5 };
let s = P.trackStatus(t, 104, now);
assert.strictEqual(s.status, 'On track'); assert.strictEqual(s.pnl, 40); near(s.pnlPct, 4, 1e-9, 'pnl%'); assert.strictEqual(s.daysHeld, 10); assert.strictEqual(s.daysLeft, 4);
assert.ok(s.flags.includes('results')); assert.strictEqual(s.resultsIn, 3); near(s.rMultiple, 0.8, 1e-9, 'R');
assert.strictEqual(P.trackStatus(t, 111, now).status, 'Target reached');
assert.strictEqual(P.trackStatus(t, 94, now).status, 'Stop hit');
assert.strictEqual(P.trackStatus({ ...t, at: now - 20 * 864e5 }, 101, now).status, 'Past planned time');
assert.strictEqual(P.trackStatus({ ...t, plan: { review: 80, holdDays: 365 } }, 79, now).status, 'Below review level');
assert.strictEqual(P.trackStatus(t, null, now).ok, false);
const cs = P.closedStats([{ price: 100, closed: { price: 110 } }, { price: 100, closed: { price: 95 } }, { price: 50 }]);
assert.strictEqual(cs.n, 2); assert.strictEqual(cs.wins, 1); near(cs.avgPct, 2.5, 1e-9, 'avg closed');

// Ownership / analyst parsing (Yahoo's shape).
const R = (v) => ({ raw: v });
const NOW = Date.UTC(2027, 0, 1);
const st = parseStreet({
  majorHoldersBreakdown: { institutionsPercentHeld: R(0.72), insidersPercentHeld: R(0.012), institutionsCount: R(1500) },
  institutionOwnership: { ownershipList: [{ organization: 'Vanguard Group Inc', pctHeld: R(0.081), position: R(1e8), pctChange: R(0.02), reportDate: R(NOW / 1000 - 60 * 86400) }, { organization: 'BlackRock Inc.', pctHeld: R(0.07), pctChange: R(-0.03) }, { organization: 'JPMorgan Chase', pctHeld: R(0.01), pctChange: R(0.001) }] },
  fundOwnership: { ownershipList: [{ organization: 'Vanguard Total Stock Mkt', pctHeld: R(0.03), pctChange: R(0.01) }] },
  netSharePurchaseActivity: { period: '6m', buyInfoCount: R(4), buyInfoShares: R(20000), sellInfoCount: R(9), sellInfoShares: R(80000), netInfoShares: R(-60000), netPercentInsiderShares: R(-0.05) },
  insiderTransactions: { transactions: [{ filerName: 'SMITH JOHN', filerRelation: 'Director', transactionText: 'Purchase at price 101.00 per share.', shares: R(5000), value: R(505000), startDate: R(NOW / 1000 - 20 * 86400) }, { filerName: 'OLD ONE', transactionText: 'Sale', startDate: R(NOW / 1000 - 400 * 86400) }, { filerName: 'DOE JANE', filerRelation: 'CEO', transactionText: 'Stock Award(Grant)', startDate: R(NOW / 1000 - 5 * 86400) }] },
  recommendationTrend: { trend: [{ period: '0m', strongBuy: 5, buy: 10, hold: 6, sell: 1, strongSell: 0 }, { period: '-1m', strongBuy: 1 }] },
  earningsTrend: { trend: [{ period: '0y', endDate: '2027-12-31', earningsEstimate: { avg: R(5.2), numberOfAnalysts: R(20), growth: R(0.1) }, revenueEstimate: { growth: R(0.06) }, epsRevisions: { upLast30days: R(3), downLast30days: R(1) } }, { period: '+5y', growth: R(0.1) }] },
  upgradeDowngradeHistory: { history: [{ firm: 'Barclays', fromGrade: 'Equal-Weight', toGrade: 'Overweight', action: 'up', epochGradeDate: NOW / 1000 - 10 * 86400 }, { firm: 'Old', toGrade: 'Buy', action: 'main', epochGradeDate: NOW / 1000 - 300 * 86400 }] },
  earningsHistory: { history: [{ epsActual: R(1.1), epsEstimate: R(1.0), surprisePercent: R(0.1) }, { epsActual: R(0.9), epsEstimate: R(1.0), surprisePercent: R(-0.1) }] }
}, NOW);
near(st.instPct, 72, 1e-9, 'institutions %'); near(st.insiderPct, 1.2, 1e-9, 'insiders %');
assert.strictEqual(st.institutions.length, 3); assert.strictEqual(st.funds.length, 1); near(st.institutions[0].pct, 8.1, 1e-9, 'top stake');
assert.strictEqual(st.holdersAdding, 2, 'Vanguard and the fund added (JPM 0.1% is flat)'); assert.strictEqual(st.holdersCutting, 1);
assert.strictEqual(st.insiderNet.sells, 9); near(st.insiderNet.netPct, -5, 1e-9, 'insider net');
assert.deepStrictEqual(st.insiderTrades.map((x) => x.kind), ['Buy', 'Award'], 'old trades dropped, grants are not buys');
assert.strictEqual(st.ratings.total, 22); assert.strictEqual(st.ratings.buy, 10);
assert.strictEqual(st.estimates.length, 1); near(st.estimates[0].epsGrowth, 10, 1e-9, 'eps growth'); assert.strictEqual(st.estimates[0].up30, 3);
assert.strictEqual(st.changes.length, 1); assert.strictEqual(st.changes[0].firm, 'Barclays');
assert.strictEqual(st.beats.beat, 1); assert.strictEqual(st.beats.of, 2);
assert.doesNotThrow(() => parseStreet({}), 'empty response is fine');

// Sector deep-dive company lists: wider than the swing scan, companies only, every region covered.
for (const r of ['uk', 'eu', 'us']) {
  for (const k of Object.keys(UNIVERSE[r])) if (!['SGLN.L', 'GLD'].includes(k)) assert.ok(SECTOR_UNIVERSE[r][k], `${k} kept in the sector list`);
  assert.ok(Object.keys(SECTOR_UNIVERSE[r]).length > Object.keys(UNIVERSE[r]).length);
}
assert.ok(!SECTOR_UNIVERSE.uk['SGLN.L'] && !SECTOR_UNIVERSE.us.GLD, 'gold funds are not companies');
for (const k of ['LAND.L', 'BLND.L', 'SGRO.L', 'VNA.DE', 'URW.PA', 'PLD', 'AMT', 'O']) assert.ok(SECTOR_UNIVERSE.uk[k] || SECTOR_UNIVERSE.eu[k] || SECTOR_UNIVERSE.us[k], `real estate ${k}`);
const all = [...Object.keys(SECTOR_UNIVERSE.uk), ...Object.keys(SECTOR_UNIVERSE.eu), ...Object.keys(SECTOR_UNIVERSE.us)];
assert.strictEqual(new Set(all).size, all.length, 'no symbol in two regions');
console.log('projection tests passed');
