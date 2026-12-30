// Checks the Trading 212 CSV import. Run: npm test
const assert = require('assert');
const im = require('../src/imports');
const near = (a, b, m, tol = 0.01) => assert.ok(Math.abs(a - b) < tol, `${m}: ${a} vs ${b}`);
const csv = `Action,Time,ISIN,Ticker,Name,Notes,ID,No. of shares,Price / share,Currency (Price / share),Exchange rate,Result,Currency (Result),Total,Currency (Total),Withholding tax,Currency (Withholding tax),Currency conversion fee,Currency (Currency conversion fee)
Deposit,2025-01-06 09:00:00,,,,,D1,,,,,,,1000.00,GBP,,,,
Market buy,2025-01-07 10:00:00,GB00B03MLX29,RR.,Rolls-Royce Holdings,,B1,100,400.00,GBX,100.00,,,400.00,GBP,,,,
Market buy,2025-02-03 15:30:00,US0378331005,AAPL,Apple,,B2,2,180.00,USD,1.25,,,288.43,GBP,,,0.43,GBP
Market sell,2025-03-10 11:00:00,GB00B03MLX29,RR.,Rolls-Royce Holdings,,S1,40,500.00,GBX,100.00,40.00,GBP,200.00,GBP,,,,
Dividend (Dividend),2025-05-15 08:00:00,US0378331005,AAPL,Apple,,V1,2,0.25,USD,1.26,,,0.34,GBP,0.06,USD,,
Interest on cash,2025-06-01 00:00:00,,,,,I1,,,,,,,1.20,GBP,,,,
Stock split close,2025-06-10 00:00:00,US0378331005,AAPL,Apple,,X1,2,180.00,USD,1.25,,,0.00,GBP,,,,
Stock split open,2025-06-10 00:00:00,US0378331005,AAPL,Apple,,X2,4,90.00,USD,1.25,,,0.00,GBP,,,,
Currency conversion,2025-06-11 00:00:00,,,,,C1,,,,,,,5.00,GBP,,,,
Withdrawal,2025-07-01 09:00:00,,,,,W1,,,,,,,-100.00,GBP,,,,`;
const p = im.parseT212(csv);
assert.strictEqual(p.fills.length, 5, 'buys, sell and the 2 split rows');
assert.strictEqual(p.deposits.length, 2); near(p.deposits[1].amt, -100, 'withdrawal is negative');
assert.strictEqual(p.dividends.length, 1); assert.strictEqual(p.interest.length, 1); assert.strictEqual(p.skipped, 1, 'currency conversion skipped');
assert.strictEqual(im.ysymOf(p.fills[0]), 'RR.L', 'pence listing → .L'); assert.strictEqual(im.ysymOf(p.fills[1]), 'AAPL');
// Re-importing an overlapping export keeps each row once.
const m = im.mergeT212(im.mergeT212(null, p), im.parseT212(csv));
assert.strictEqual(m.fills.length, 5); assert.strictEqual(m.deposits.length, 2);
// Holdings at today's prices: RR 520p, AAPL $95 (after the 2-for-1 split), GBP/USD 1.30.
const prices = { 'RR.L': { price: 520, currency: 'GBp' }, AAPL: { price: 95, currency: 'USD' } };
const per = (c) => (c === 'GBp' || c === 'GBX' ? 100 : c === 'USD' ? 1.3 : 1);
const r = im.buildAccount({ id: 'sipp', name: 'Trading 212', type: 'SIPP', cat: 'Pension' }, m, (s) => prices[s], per);
const rr = r.positions.find((x) => x.ticker === 'RR.'), ap = r.positions.find((x) => x.ticker === 'AAPL');
assert.strictEqual(rr.acct, 'csv:sipp', 'holdings belong to the imported account'); near(rr.qty, 60, 'RR shares left'); near(rr.cost, 240, 'RR cost: 60% of £400'); near(rr.value, 312, 'RR 60 × £5.20');
near(ap.qty, 4, 'AAPL shares after split'); near(ap.cost, 288.43, 'split keeps the cost'); near(ap.value, 4 * 95 / 1.3, 'AAPL in £');
near(r.account.realized, 40, 'realised on the RR sale: £200 − £160');
near(r.account.cash, 1000 - 400 - 288.43 + 200 + 0.34 + 1.2 - 100, 'cash left');
near(r.account.bal, rr.value + ap.value + r.account.cash, 'value = holdings + cash');
assert.throws(() => im.parseT212('Date,Amount\n2025-01-01,10'), /not a Trading 212/);
console.log('All import tests passed');
