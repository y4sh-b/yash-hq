// Free, keyless sources used alongside Yahoo:
//  - Nasdaq's public earnings calendar (US companies) — a fallback when Yahoo won't give earnings dates.
//  - The Bank of England's statistical database (Bank Rate and gilt yields), published as CSV.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// US earnings dates for the given symbols over the next `days` days. Returns { SYM: ms }.
async function nasdaqEarnings(symbols, { days = 21, now = Date.now(), fetchImpl = fetch } = {}) {
  const want = new Set(symbols.map((s) => String(s).toUpperCase().replace(/-/g, '.')));
  const out = {};
  if (!want.size) return out;
  for (let k = 0; k <= days; k++) {
    const t = now + k * 864e5; const wd = new Date(t).getDay();
    if (wd === 0 || wd === 6) continue;
    try {
      const r = await fetchImpl(`https://api.nasdaq.com/api/calendar/earnings?date=${ymd(t)}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) continue;
      const j = await r.json();
      for (const row of ((j && j.data && j.data.rows) || [])) {
        const s = String(row.symbol || '').toUpperCase();
        if (want.has(s)) { const day = new Date(ymd(t) + 'T12:00:00').getTime(); const ys = s.replace(/\./g, '-'); if (!out[ys]) out[ys] = day; }
      }
    } catch (e) { /* skip that day */ }
    if (Object.keys(out).length >= want.size) break;
  }
  return out;
}

// Bank of England: Bank Rate (IUDBEDR), 5-year (IUDSNPY) and 10-year (IUDMNPY) gilt yields.
const BOE_SERIES = { IUDBEDR: 'bank', IUDSNPY: 'g5', IUDMNPY: 'g10' };
function parseBoe(csv) {
  const lines = String(csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hi = lines.findIndex((l) => /^DATE\b/i.test(l));
  if (hi < 0) throw new Error('Bank of England data not recognised');
  const head = lines[hi].split(',').map((h) => h.trim().toUpperCase());
  const out = {};
  for (const [code, key] of Object.entries(BOE_SERIES)) {
    const col = head.indexOf(code); if (col < 0) continue;
    const pts = [];
    for (const l of lines.slice(hi + 1)) { const c = l.split(','); const v = parseFloat(c[col]); const t = Date.parse(c[0]); if (isFinite(v) && isFinite(t)) pts.push({ t, v }); }
    pts.sort((a, b) => a.t - b.t);
    if (pts.length) out[key] = { v: pts[pts.length - 1].v, at: pts[pts.length - 1].t, prev: pts.length > 1 ? pts[pts.length - 2].v : null };
  }
  if (!Object.keys(out).length) throw new Error('No Bank of England values found');
  return out;
}
async function boeRates({ now = Date.now(), fetchImpl = fetch } = {}) {
  const from = new Date(now - 40 * 864e5); const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][from.getMonth()];
  const url = `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${String(from.getDate()).padStart(2, '0')}/${mon}/${from.getFullYear()}&Dateto=now&SeriesCodes=${Object.keys(BOE_SERIES).join(',')}&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`;
  const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'text/csv,*/*' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Bank of England HTTP ' + r.status);
  return parseBoe(await r.text());
}

module.exports = { nasdaqEarnings, boeRates, parseBoe };
