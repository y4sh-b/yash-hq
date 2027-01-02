// Reads a broker statement PDF (Trading 212 SIPP, Nutmeg ISA / Lifetime ISA, or similar) into what YASH HQ needs:
// the statement date, the account value, cash, the holdings list and any payments in or out.
// Nothing leaves the computer: the PDF is read locally with pdf.js.
'use strict';

let pdfjs = null;
function lib() {
  if (!pdfjs) pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
  return pdfjs;
}

// Rebuilds the table rows of each page from the positions of the text pieces.
async function extractRows(bytes) {
  const data = new Uint8Array(bytes instanceof ArrayBuffer ? bytes.slice(0) : Uint8Array.from(bytes));   // a plain copy; pdf.js refuses Node Buffers
  const doc = await lib().getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const rows = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 40); n++) {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width || i.str.length * 4, h: Math.abs(i.transform[3]) || 9 }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const it of items) {
        const ln = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(2, it.h * 0.35));
        if (ln) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
      }
      lines.sort((a, b) => b.y - a.y);
      for (const l of lines) {
        l.items.sort((a, b) => a.x - b.x);
        const cells = []; let cur = null;
        for (const it of l.items) {
          const gap = cur ? it.x - (cur.x + cur.w) : Infinity;
          if (cur && gap < Math.max(4, it.h * 0.9)) { cur.s += (gap > 1 ? ' ' : '') + it.s; cur.w = it.x + it.w - cur.x; } else { cur = { s: it.s, x: it.x, w: it.w }; cells.push(cur); }
        }
        const r = cells.map((c) => c.s.replace(/\s+/g, ' ').trim()).filter(Boolean);
        if (r.length) rows.push(r);
      }
      page.cleanup();
    }
  } finally { await doc.destroy(); }
  return rows;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
function parseDate(s) {
  s = String(s || '').trim(); let m;
  if ((m = s.match(/(\d{4})-(\d{2})-(\d{2})/))) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  if ((m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/))) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; if (+m[2] >= 1 && +m[2] <= 12) return new Date(y, +m[2] - 1, +m[1]).getTime(); }
  if ((m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/))) { const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo != null) return new Date(+m[3], mo, +m[1]).getTime(); }
  if ((m = s.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/))) { const mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; if (mo != null) return new Date(+m[3], mo, +m[2]).getTime(); }
  return NaN;
}
const isDateCell = (s) => isFinite(parseDate(s)) && String(s).replace(/[^A-Za-z]/g, '').length < 12;
// "£1,234.56", "(12.00)", "-£5", "1,234.56 GBP" → number; plain words → null.
function money(s) {
  s = String(s || '').trim();
  if (!/\d/.test(s) || /[A-Za-z]{4,}/.test(s.replace(/\b(GBP|GBX|USD|EUR|DR|CR)\b/gi, ''))) return null;
  if (isDateCell(s)) return null;
  const t = s.replace(/\b(GBP|GBX|USD|EUR|CR)\b/gi, '').trim();
  if (!/^[-−(]?\s*[£$€]?\s*[-−]?\d[\d,]*(\.\d+)?\s*\)?\s*(DR)?$/i.test(t)) return null;
  const neg = /^[-−(]/.test(t) || /[-−]\d/.test(t) || /DR$/i.test(t);
  const n = parseFloat(t.replace(/[^0-9.]/g, ''));
  return isFinite(n) ? (neg ? -n : n) : null;
}
const isMoneyCell = (s) => money(s) != null && /[£.,]/.test(s);
const ISIN = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/;
// Trading 212 statements list each purchase ("lot") with a direction, a time and the trading session it was filled in.
const DIRECTION = /^\s*(buy|sell|bought|sold)\s*$/i;
const SESSION = /^\s*(regular hours?|regular|pre-?market|after-?hours|post-?market|extended hours|overnight|market|limit|stop|stop limit|value)\s*$/i;
const NOT_NAME = /^\s*(gbp|gbx|usd|eur|chf|page \d.*|total.*|subtotal.*)\s*$/i;

function classify(desc, amt) {
  const d = desc.toLowerCase();
  if (/bonus|government|hm ?treasury|\bhmrc\b|top[- ]?up from/.test(d)) return 'bonus';
  if (/tax relief|relief at source/.test(d)) return 'bonus';
  if (/fee|charge|commission/.test(d)) return 'fee';
  if (/withdraw|payment out|paid out|money out|transfer out|closure/.test(d)) return 'withdrawal';
  if (/contribut|deposit|payment in|paid in|money in|transfer in|direct debit|lump ?sum|\bdd\b|card payment|bank transfer|subscription|isa transfer/.test(d)) return amt < 0 ? 'withdrawal' : 'contribution';
  if (/dividend|interest|income/.test(d)) return 'income';
  return 'other';
}

const VALUE_LABELS = [
  /closing (portfolio |account )?(value|balance)/i, /total (portfolio |account |pot )?value/i, /portfolio value/i, /account value/i,
  /current value/i, /pot value/i, /total (holdings|investments)/i, /valuation/i, /^total$/i
];
const NOT_VALUE = /opening|start|contribut|paid in|deposit|withdraw|fee|charge|bonus|gain|return|growth|change|tax/i;

function parse(rows, now = Date.now()) {
  const text = rows.map((r) => r.join(' ')).join('\n');
  const provider = /nutmeg|j\.?\s?p\.?\s?morgan personal investing/i.test(text) ? 'Nutmeg' : /trading ?212/i.test(text) ? 'Trading 212' : '';
  const lastMoney = (r) => { for (let i = r.length - 1; i >= 0; i--) { const v = money(r[i]); if (v != null && isMoneyCell(r[i])) return v; } return null; };

  // Statement date: a date on a line that says what the statement is "as at"; otherwise the latest date in it.
  let date = NaN;
  for (const r of rows) {
    const line = r.join(' ');
    if (/as at|as of|valuation date|statement date|period end|closing|statement period|to\s+\d/i.test(line)) {
      const ds = r.map(parseDate).concat([parseDate(line.replace(/^.*?\bto\b\s*/i, ''))]).filter((t) => isFinite(t) && t <= now + 864e5);
      if (ds.length) date = Math.max(isFinite(date) ? date : 0, ...ds);
    }
  }
  const allDates = rows.flatMap((r) => r.map(parseDate)).filter((t) => isFinite(t) && t <= now + 864e5 && t > Date.UTC(2000, 0, 1));
  if (!isFinite(date) && allDates.length) date = Math.max(...allDates);

  // Account value
  let value = null, valueLabel = '';
  for (const re of VALUE_LABELS) {
    for (const r of rows) {
      const label = r.find((c) => money(c) == null) || '';
      if (!re.test(label) || NOT_VALUE.test(label)) continue;
      const v = lastMoney(r); if (v != null && v > 0) { value = v; valueLabel = label; }
    }
    if (value != null) break;
  }
  // Cash
  let cash = null;
  for (const r of rows) {
    const label = r.find((c) => money(c) == null) || '';
    if (/^(cash|free funds|uninvested cash|cash balance|available cash|cash \(.*\))$/i.test(label.trim())) { const v = lastMoney(r); if (v != null) cash = v; }
  }

  // Holdings: rows naming an ISIN, or rows inside a table headed "holding / investment / fund … value".
  const holdings = [];
  let inTable = false;
  for (const r of rows) {
    const line = r.join(' ');
    const isHeader = /(holding|instrument|investment|security|fund|stock|asset)/i.test(line) && /value/i.test(line) && r.filter((c) => money(c) != null).length === 0;
    if (isHeader) { inTable = true; continue; }
    if (inTable && (/^total\b/i.test(r[0] || '') || /cash|transactions|activity|payments|contributions/i.test(r[0] || '') && r.length <= 2)) { inTable = false; }
    const isin = (line.match(ISIN) || [])[1];
    const nums = r.map(money).filter((v) => v != null);
    if (!isin && !(inTable && (nums.length >= 2 || r.some(isMoneyCell)))) continue;
    if (/(^|\s)(buy|sell|bought|sold)(\s|$)/i.test(line) || r.some(isDateCell) || r.some((c) => isFinite(parseDate(c)) && /\d{1,2}:\d{2}/.test(c))) continue;   // a trade or a dated lot, not a holdings line
    const names = r.filter((c) => money(c) == null && !ISIN.test(c) && !isDateCell(c) && !SESSION.test(c) && !NOT_NAME.test(c) && /[A-Za-z]{3,}/.test(c));
    if (!names.length || /^total|^cash$/i.test(names[0])) continue;
    const name = names.sort((a, b) => b.length - a.length)[0];
    const moneyCells = r.filter(isMoneyCell).map(money);
    const val = moneyCells.length ? moneyCells[moneyCells.length - 1] : nums[nums.length - 1];
    if (!(val > 0)) continue;
    const plain = r.filter((c) => money(c) != null && !/£/.test(c)).map(money);
    const qty = plain.length ? plain[0] : null;
    const ticker = (r.find((c) => c !== name && /^[A-Z][A-Z0-9.]{0,5}$/.test(c) && !ISIN.test(c) && !/^(GBP|GBX|USD|EUR)$/.test(c)) || '');
    holdings.push({ name, isin: isin || '', ticker, qty: qty && qty !== val ? qty : null, value: Math.round(val * 100) / 100 });   // value is in pounds
  }
  // Same holding listed twice (summary + detail page): keep one.
  const seen = new Set(); const uniq = holdings.filter((h) => { const k = (h.isin || h.name.toLowerCase()) + '|' + h.value; if (seen.has(k)) return false; seen.add(k); return true; });

  // Payments in and out, dividends, fees and bonuses (dated rows with an amount).
  const moneyRows = [];
  for (const r of rows) {
    const dc = r.find(isDateCell); if (!dc) continue;
    const at = parseDate(dc); if (!isFinite(at) || at > now + 864e5) continue;
    const desc = r.filter((c) => c !== dc && money(c) == null).join(' · ').trim();
    if (!desc || /as at|as of|statement|period|valuation date|page \d/i.test(desc)) continue;
    const amts = r.filter(isMoneyCell).map(money);
    if (!amts.length) continue;
    const amt = amts[0];
    const kind = classify(desc, amt);
    if (kind === 'other') continue;
    moneyRows.push({ at, desc, amt: kind === 'withdrawal' || kind === 'fee' ? -Math.abs(amt) : Math.abs(amt), kind });
  }
  // Lots (Trading 212 style): one line per purchase in "open positions", and per sale in "closed positions".
  const lots = [];
  let section = 'open';
  for (const r of rows) {
    const line = r.join(' ');
    if (r.length <= 4 && /closed (positions|transactions|trades)|realised|realized|sold positions/i.test(line)) { section = 'closed'; continue; }
    if (r.length <= 4 && /open (positions|transactions|trades)|holdings|portfolio/i.test(line)) { section = 'open'; continue; }
    // Cells can run together in the PDF ("2026-06-02 14:03:10 Buy"), so work on the line's words.
    const dm = line.match(/(^|\s)(buy|sell|bought|sold)(?=\s|$)/i); if (!dm) continue;
    const cut = dm.index + dm[0].length;
    const before = line.slice(0, dm.index), afterTxt = line.slice(cut);
    const at = (() => { const t = parseDate(before); return isFinite(t) ? t : parseDate(afterTxt); })();
    const isin = (line.match(ISIN) || [])[1] || '';
    const words = before.split(/\s+/).filter((w) => w && !ISIN.test(w) && !isFinite(parseDate(w)) && !/^\d{1,2}:\d{2}/.test(w) && !/^\d{4}-\d{2}-\d{2}$/.test(w) && money(w) == null);
    const ticker = words.find((w) => /^[A-Z][A-Z0-9.]{0,7}$/.test(w) && !/^(GBP|GBX|USD|EUR)$/.test(w)) || '';
    const name = r.filter((c) => !ISIN.test(c) && money(c) == null && !isDateCell(c) && !/\b(buy|sell)\b/i.test(c) && c !== ticker && /[A-Za-z]{3,}/.test(c) && !SESSION.test(c)).sort((a, b) => b.length - a.length)[0] || ticker;
    if (!name && !ticker && !isin) continue;
    const after = afterTxt.split(/\s+/).filter((w) => w && !/^\d{1,2}:\d{2}/.test(w) && !/^\d{4}-\d{2}-\d{2}$/.test(w)).map(money).filter((v) => v != null);
    if (after.length < 2) continue;
    const side = /sell|sold/i.test(dm[2]) ? 'SELL' : 'BUY';
    const qty = Math.abs(after[0]), price = Math.abs(after[1]);
    const mkt = after.length >= 4 ? Math.abs(after[2]) : null;
    const result = after.length >= 3 ? after[after.length - 1] : null;   // floating (open) or realised (closed) result, in pounds
    if (!(qty > 0) || !(price > 0)) continue;
    if (mkt != null && (mkt / price > 20 || price / mkt > 20)) continue;   // not a price pair: misread line
    lots.push({ section, side, name: name.trim(), ticker: ticker.trim(), isin, at: isFinite(at) ? at : null, qty, price, mkt, result });
  }
  // Holdings built from open lots: quantity, first purchase date and cost. The pounds value is worked out from the
  // statement's own numbers: (market price − purchase price) × quantity, in the share's currency, against the result in pounds.
  const lotHoldings = [];
  const groups = {};
  for (const l of lots.filter((x) => x.section === 'open' && x.side === 'BUY')) (groups[l.isin || l.ticker || l.name] = groups[l.isin || l.ticker || l.name] || []).push(l);
  for (const [k, ls] of Object.entries(groups)) {
    const qty = ls.reduce((s2, l) => s2 + l.qty, 0);
    const costCcy = ls.reduce((s2, l) => s2 + l.qty * l.price, 0);
    const mkt = ls.find((l) => l.mkt) ? ls.find((l) => l.mkt).mkt : null;
    const result = ls.every((l) => l.result != null) ? ls.reduce((s2, l) => s2 + l.result, 0) : null;
    let perGbp = null;   // share-currency units per £1
    if (mkt != null && result != null && Math.abs(result) > 0.05) { const moveCcy = qty * mkt - costCcy; const f = moveCcy / result; if (f > 0.5 && f < 250) perGbp = f; }
    if (perGbp == null && mkt != null && result != null && Math.abs(qty * mkt - costCcy) < 0.01 * costCcy) perGbp = null;
    const value = mkt != null && perGbp ? (qty * mkt) / perGbp : null;
    lotHoldings.push({ key: k, name: ls[0].ticker || ls[0].name, longName: ls[0].name, ticker: ls[0].ticker, isin: ls[0].isin, qty: Math.round(qty * 1e6) / 1e6, avgPrice: costCcy / qty, mkt, perGbp,
      value: value != null ? Math.round(value * 100) / 100 : null, cost: value != null && result != null ? Math.round((value - result) * 100) / 100 : null, result, firstAt: Math.min(...ls.map((l) => l.at || Infinity)), lots: ls.length });
  }
  const closed = lots.filter((x) => x.section === 'closed' && x.result != null).map((l) => ({ name: l.ticker || l.name, isin: l.isin, at: l.at, qty: l.qty, price: l.price, exit: l.mkt, result: l.result }));
  let finalHoldings = uniq;
  if (lotHoldings.length) {
    // Lots are the reliable source when present: they replace holdings lines built from the same instruments.
    const keys = new Set(lotHoldings.flatMap((h) => [h.isin, h.ticker, h.name].filter(Boolean)));
    finalHoldings = [...uniq.filter((h) => !keys.has(h.isin) && !keys.has(h.ticker) && !keys.has(h.name)), ...lotHoldings.filter((h) => h.value != null || h.qty)];
  }
  return { provider, date: isFinite(date) ? date : null, value, valueLabel, cash, holdings: finalHoldings, lots, closed, rows: moneyRows };
}

// ---- Statements that cover several accounts (e.g. Nutmeg's combined ISA + Lifetime ISA statement) ----
// Which tax wrapper a line is about. Lifetime ISA is checked before plain ISA; a line naming two wrappers (a document title
// like "Your ISA and Lifetime ISA statement") is neutral and doesn't start a section.
function wrapperKinds(text) {
  const t = String(text || ''); const kinds = [];
  if (/\blifetime\s+isa\b|\blisa\b/i.test(t)) kinds.push('lisa');
  if (/junior\s+isa|\bjisa\b/i.test(t)) kinds.push('jisa');
  const rest = t.replace(/\blifetime\s+isa\b|\blisa\b|junior\s+isa|\bjisa\b/gi, ' ');
  if (/stocks?\s*(and|&)\s*shares\s+isa|\bs&s\s+isa\b|\bisa\b/i.test(rest)) kinds.push('isa');
  if (/\bpension\b|\bsipp\b/i.test(t)) kinds.push('pension');
  if (/general investment account|\bgia\b/i.test(t)) kinds.push('gia');
  return kinds;
}
const WRAPPER_LABEL = { isa: 'Stocks & Shares ISA', lisa: 'Lifetime ISA', jisa: 'Junior ISA', pension: 'Pension', gia: 'General investment account' };
const NOT_HEADER = /allowance|subscription limit|limit|bonus|contribut|transfer|withdraw|interest|fee|charge|tax year|deposit|payment|page \d/i;

function splitSections(rows, now = Date.now()) {
  const summary = {}; const secs = []; let cur = null;
  for (const r of rows) {
    const line = r.join(' ');
    const kinds = wrapperKinds(line);
    const hasDate = r.some(isDateCell);
    const moneyCells = r.filter(isMoneyCell);
    if (kinds.length === 1 && !hasDate && line.length <= 90 && moneyCells.length <= 1 && !NOT_HEADER.test(line)) {
      const k = kinds[0];
      if (moneyCells.length === 1) { const v = money(moneyCells[0]); if (v > 0) (summary[k] = summary[k] || []).push(v); }   // a summary line: "Lifetime ISA  £21,480"
      cur = secs.find((x) => x.kind === k) || { kind: k, rows: [] };
      if (!secs.includes(cur)) secs.push(cur);
      cur.rows.push(r);                                   // keep the heading: "Lifetime ISA value £x" style lines hold the value
      continue;
    }
    if (cur) cur.rows.push(r);
  }
  const out = secs.map((x) => {
    const p = parse(x.rows, now);
    const fromSummary = (summary[x.kind] || []).length ? summary[x.kind][summary[x.kind].length - 1] : null;
    return { kind: x.kind, label: WRAPPER_LABEL[x.kind] || x.kind, value: p.value != null ? p.value : fromSummary, valueFrom: p.value != null ? 'section' : fromSummary != null ? 'summary' : null, cash: p.cash, holdings: p.holdings, rows: p.rows, lines: x.rows.length };
  }).filter((x) => x.value != null || x.holdings.length || x.rows.length);
  return out.length >= 2 ? out : [];
}

async function readStatement(bytes, now) {
  const rows = await extractRows(bytes);
  if (!rows.length) throw new Error('No text found in this PDF — if it is a scan or photo it can\'t be read; download the statement from the provider instead');
  const whole = parse(rows, now);
  const sections = splitSections(rows, now);
  return { ...whole, sections, lines: rows.length };
}

module.exports = { extractRows, parse, readStatement, splitSections, wrapperKinds, money, parseDate, classify };
