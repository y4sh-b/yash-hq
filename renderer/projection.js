/* global module */
(function (root) {
'use strict';
// Price ranges and plans built only from data: the stock's own price history (how far it usually moves,
// and what happened after past N-day spells) and the published analyst figures. These are estimates, not forecasts.

function logReturns(c) { const r = []; for (let i = 1; i < c.length; i++) if (c[i] > 0 && c[i - 1] > 0) r.push(Math.log(c[i] / c[i - 1])); return r; }
function stdev(a) { if (a.length < 2) return null; const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); }
function quantile(sorted, q) { if (!sorted.length) return null; const p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo); }

// Daily volatility from the last year of closes.
function dailyVol(closes, n = 252) { const s = stdev(logReturns((closes || []).slice(-(n + 1)))); return s && isFinite(s) ? s : null; }

// Where the price would land about 68% / 95% of the time if it keeps moving as much as it has over the past year (no drift assumed).
function volRange(price, sigma, days) {
  if (!(price > 0) || !(sigma > 0) || !(days > 0)) return null;
  const s = sigma * Math.sqrt(days);
  return { lo68: price * Math.exp(-s), hi68: price * Math.exp(s), lo95: price * Math.exp(-1.96 * s), hi95: price * Math.exp(1.96 * s), movePct: (Math.exp(s) - 1) * 100 };
}

// What happened over every past `days`-long spell in the history: how often it rose, and the typical result.
function histForward(closes, days, step = 1) {
  const c = (closes || []).filter((v) => v > 0); const out = [];
  for (let i = 0; i + days < c.length; i += step) out.push((c[i + days] / c[i] - 1) * 100);
  if (out.length < 20) return null;
  const s = out.slice().sort((a, b) => a - b);
  return { n: out.length, upPct: out.filter((v) => v > 0).length / out.length * 100, median: quantile(s, 0.5), p25: quantile(s, 0.25), p75: quantile(s, 0.75), years: c.length / 252 };
}

const REC = [[1.5, 'Strong buy'], [2.5, 'Buy'], [3.5, 'Hold'], [4.5, 'Sell'], [9, 'Strong sell']];
function consensus(recMean) { if (recMean == null) return null; for (const [v, l] of REC) if (recMean <= v) return l; return null; }

// The analysts' published numbers, with how far the average target is from today's price.
function analyst(f, price) {
  f = f || {}; price = price || f.price;
  if (f.target == null || !(price > 0)) return f.recMean != null ? { consensus: consensus(f.recMean), recMean: f.recMean, n: f.analysts || 0 } : null;
  return { mean: f.target, low: f.targetLow, high: f.targetHigh, n: f.analysts || 0, upside: (f.target / price - 1) * 100, lowUp: f.targetLow != null ? (f.targetLow / price - 1) * 100 : null, highUp: f.targetHigh != null ? (f.targetHigh / price - 1) * 100 : null, consensus: consensus(f.recMean), recMean: f.recMean };
}

// Everything for one stock and one horizon (trading days: a swing hold, or ~252 for a year).
function project(closes, f, { days = 252, price } = {}) {
  const px = price || (f && f.price) || (closes && closes[closes.length - 1]);
  const sigma = dailyVol(closes);
  return { days, price: px, annualVol: sigma ? sigma * Math.sqrt(252) * 100 : null, range: volRange(px, sigma, days), hist: histForward(closes, days, days > 60 ? 5 : 1), analyst: analyst(f, px) };
}

// A plan for a stock you bought on a long-term (sector) idea: the average analyst target when enough analysts cover it,
// otherwise the top of the one-year 68% range; review if it falls below the bottom of that range.
function longPlan(p) {
  if (!p) return null;
  const a = p.analyst;
  const useA = a && a.mean != null && a.n >= 3;
  return { target: useA ? a.mean : (p.range ? p.range.hi68 : null), targetSource: useA ? `average of ${a.n} analyst targets` : 'top of the usual one-year range', review: p.range ? p.range.lo68 : null, holdDays: 365 };
}

// How a tracked trade stands today. Prices in the stock's own currency.
function trackStatus(t, price, now = Date.now()) {
  const plan = t.plan || {};
  const units = Number(t.units) || 0, buy = Number(t.price) || 0;
  if (!(price > 0) || !(buy > 0)) return { ok: false, status: 'No price yet', flags: [] };
  const pnl = (price - buy) * units, pnlPct = (price / buy - 1) * 100;
  const daysHeld = Math.max(0, Math.floor((now - (t.at || now)) / 864e5));
  const planDays = plan.holdDays || null;
  const flags = [];
  let status = 'On track';
  if (plan.target && price >= plan.target) { status = 'Target reached'; flags.push('target'); }
  else if (plan.stop && price <= plan.stop) { status = 'Stop hit'; flags.push('stop'); }
  else if (plan.review && price <= plan.review) { status = 'Below review level'; flags.push('review'); }
  else if (planDays && daysHeld > planDays) { status = 'Past planned time'; flags.push('time'); }
  const eDays = t.earnings && t.earnings > now ? Math.ceil((t.earnings - now) / 864e5) : null;
  if (eDays != null && eDays <= 7) flags.push('results');
  return {
    ok: true, status, flags, pnl, pnlPct, value: price * units, cost: buy * units, daysHeld, daysLeft: planDays ? planDays - daysHeld : null, resultsIn: eDays,
    toTarget: plan.target ? (plan.target / price - 1) * 100 : null, toStop: plan.stop ? (plan.stop / price - 1) * 100 : (plan.review ? (plan.review / price - 1) * 100 : null),
    rMultiple: plan.stop && buy > plan.stop ? (price - buy) / (buy - plan.stop) : null
  };
}

// Closed trades: realised result and win rate.
function closedStats(list) {
  const c = (list || []).filter((t) => t.closed && t.closed.price > 0 && t.price > 0);
  if (!c.length) return null;
  const res = c.map((t) => (t.closed.price / t.price - 1) * 100);
  return { n: c.length, wins: res.filter((v) => v > 0).length, winRate: res.filter((v) => v > 0).length / c.length * 100, avgPct: res.reduce((a, v) => a + v, 0) / c.length };
}

const api = { dailyVol, volRange, histForward, analyst, consensus, project, longPlan, trackStatus, closedStats, quantile };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PJ = api;
})(typeof window !== 'undefined' ? window : this);
