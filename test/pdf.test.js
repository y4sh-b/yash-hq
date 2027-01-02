// PDF statements: the reader finds the date, value, cash, holdings and payments in made-up Trading 212 and Nutmeg statements.
const assert = require('assert'); const fs = require('fs'); const path = require('path');
const S = require('../src/pdfstatement');
const day = (t) => new Date(t).toISOString().slice(0, 10);
(async () => {
  const now = new Date(2026, 11, 31).getTime();
  const t = await S.readStatement(fs.readFileSync(path.join(__dirname, 'fixtures/statement-t212.pdf')), now);
  assert.strictEqual(t.provider, 'Trading 212');
  assert.strictEqual(new Date(t.date).getDate(), 30); assert.strictEqual(new Date(t.date).getMonth(), 10);
  assert.strictEqual(t.value, 3240.5, 'closing value, not opening'); assert.strictEqual(t.cash, 135.5);
  assert.deepStrictEqual(t.holdings.map((h) => [h.isin, h.qty, h.value]), [['GB00B63H8491', 150, 1218], ['IE00B3XXRP09', 12.5, 1176.25], ['US67066G1040', 4.2, 710.75]]);
  assert.deepStrictEqual(t.rows.map((r) => [r.kind, r.amt]), [['contribution', 200], ['bonus', 50], ['income', 1.2]], 'a buy inside the account is not a payment in');
  const n = await S.readStatement(fs.readFileSync(path.join(__dirname, 'fixtures/statement-nutmeg.pdf')), now);
  assert.strictEqual(n.provider, 'Nutmeg'); assert.strictEqual(day(n.date + 12 * 36e5), '2026-09-30');
  assert.strictEqual(n.value, 21480.12, 'portfolio value, not total contributions');
  assert.deepStrictEqual(n.holdings.map((h) => h.value), [13317.67, 3866.42]);
  assert.deepStrictEqual(n.rows.map((r) => r.kind), ['contribution', 'contribution', 'bonus', 'contribution', 'fee']);
  assert.strictEqual(n.rows[4].amt, -11.2);
  assert.strictEqual(S.money('(£11.20)'), -11.2); assert.strictEqual(S.money('62.0%'), null); assert.strictEqual(S.money('30/09/2026'), null);
  assert.deepStrictEqual(t.sections, [], 'a single-account statement has no sections');
  assert.deepStrictEqual(n.sections, [], 'a Lifetime ISA-only statement has no sections');
  // Combined Nutmeg statement: ISA and Lifetime ISA read separately.
  const c = await S.readStatement(fs.readFileSync(path.join(__dirname, 'fixtures/statement-nutmeg-combined.pdf')), now);
  assert.strictEqual(c.sections.length, 2);
  const isa = c.sections.find((x) => x.kind === 'isa'), lisa = c.sections.find((x) => x.kind === 'lisa');
  assert.strictEqual(isa.value, 12310.55); assert.strictEqual(lisa.value, 21480.12);
  assert.deepStrictEqual(isa.holdings.map((h) => h.value), [8617.39, 3693.16]);
  assert.deepStrictEqual(lisa.holdings.map((h) => h.value), [13317.67, 8162.45]);
  assert.deepStrictEqual(isa.rows.map((r) => [r.kind, r.amt]), [['contribution', 500], ['contribution', 500], ['withdrawal', -200], ['fee', -8.1]]);
  assert.deepStrictEqual(lisa.rows.map((r) => [r.kind, r.amt]), [['contribution', 333.33], ['contribution', 333.33], ['bonus', 250], ['fee', -11.2]]);
  assert.ok(!isa.rows.some((r) => r.kind === 'bonus'), 'the Lifetime ISA bonus never lands in the ISA');
  assert.strictEqual(new Date(c.date).getMonth(), 8, 'statement date');
  // Another layout: values only in the front summary, sections list holdings and payments.
  const rows = [['Nutmeg statement', 'as at 31/12/2026'], ['Stocks and Shares ISA', '£5,000.00'], ['Lifetime ISA', '£9,000.00'],
    ['Stocks and Shares ISA'], ['Holding', 'Value'], ['Global equity fund', '£5,000.00'], ['02/12/2026', 'Bank transfer deposit', '£100.00'],
    ['Lifetime ISA'], ['Holding', 'Value'], ['Global equity fund', '£9,000.00'], ['03/12/2026', 'Government bonus', '£25.00']];
  const sec = S.splitSections(rows, now);
  assert.deepStrictEqual(sec.map((x) => [x.kind, x.value, x.valueFrom]), [['isa', 5000, 'summary'], ['lisa', 9000, 'summary']]);
  assert.deepStrictEqual(sec.map((x) => x.rows.map((r) => r.kind)), [['contribution'], ['bonus']]);
  assert.deepStrictEqual(S.wrapperKinds('Your ISA and Lifetime ISA statement'), ['lisa', 'isa'], 'a title naming both is not a section');
    // Trading 212 statement with one line per purchase and a trading-session column ("Regular hours"): lots, not holdings.
  const L = await S.readStatement(fs.readFileSync(path.join(__dirname, 'fixtures/statement-t212-lots.pdf')), now);
  assert.ok(!L.holdings.some((h) => /regular|pre-market/i.test(h.name)), 'session words are never holdings');
  const vw = L.holdings.find((h) => h.ticker === 'VWRP'); assert.strictEqual(vw.qty, 18); assert.strictEqual(vw.lots, 2);
  assert.strictEqual(vw.value, 2259); assert.strictEqual(vw.cost, 2060); assert.strictEqual(new Date(vw.firstAt).getFullYear(), 2025);
  const sg = L.holdings.find((h) => h.ticker === 'SGLN'); assert.strictEqual(sg.perGbp, 100, 'priced in pence'); assert.strictEqual(sg.value, 744);
  const nv = L.holdings.find((h) => h.ticker === 'NVDA'); assert.ok(Math.abs(nv.value - 422.18) < 0.01, 'USD converted with the statement\'s own exchange rate');
  assert.strictEqual(L.closed.length, 2); assert.strictEqual(Math.round(L.closed.reduce((s, c) => s + c.result, 0) * 100) / 100, 64.07, 'realised');
  assert.strictEqual(L.value, 4120.8);
console.log('pdf statement tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
