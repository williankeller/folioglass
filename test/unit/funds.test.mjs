// The all-funds file: reading it and opening funds up (made-up funds and weights).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openFunds, fileProblems, lookInside, unfold, overlap, normTicker } from '../../extension/data/funds.js';

export const sample = () => ({
  v: 1, built: '2026-12-20', countries: ['US', 'TW'], sectors: ['Tech', 'Energy'],
  sec: {
    t: ['AAA', 'BBB.A', 'BBB.B', '', 'INNER', 'TWN', 'LOOP'],
    n: ['Aaa Inc', 'Bbb Inc', 'Bbb Inc', 'Cash', 'Inner Fund', 'Taiwan Co', 'Loop Fund'],
    c: [0, 0, 0, -1, 0, 1, 0], s: [0, 1, 1, -1, -1, 0, -1], k: 'EEECFEF', g: [0, 1, 1, 3, 4, 5, 6],
  },
  funds: [
    { t: 'OUTER', n: 'Outer Fund', d: '2026-09-30', f: 0.1, k: 'stock', src: 'sec', h: [0, 4], w: [50000, 50000] },
    { t: 'INNER', n: 'Inner Fund', d: '2026-10-31', f: 0.2, k: 'stock', src: 'sec', h: [0, 1, 1, 1, 2], w: [40000, 20000, 10000, 10000, 20000] },
    { t: 'LOOP', n: 'Loop Fund', d: '2026-10-31', f: null, k: 'stock', src: 'sec', h: [6], w: [100000], x: [['Nasdaq-100', 300, 'swap']], note: ['Uses swaps'] },
  ],
});
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('decodes holdings, dates and weights', () => {
  const f = openFunds(sample()).fund('INNER');
  assert.deepEqual(f.holdings.map((h) => [h.ticker, h.weight]), [['AAA', 40], ['BBB.A', 20], ['TWN', 20], ['BBB.B', 10], [null, 10]]);
  assert.equal(f.date, '2026-10-31');
  near(f.covered, 100);
});

test('a broken or newer file is refused, with the reason', () => {
  assert.deepEqual(fileProblems(sample()), []);
  assert.match(fileProblems({ ...sample(), v: 2 })[0], /version 2/);
  const cut = sample(); cut.funds[0].w.pop();
  assert.throws(() => openFunds(cut), /without weights/);
  assert.equal(fileProblems(null).length, 1);
});

test('funds inside funds are opened, share classes are one company, and loops end', () => {
  const file = openFunds(sample());
  const lt = lookInside([{ symbol: 'OUTER', kind: 'etf', value: 1000 }, { symbol: 'BBB-B', kind: 'stock', value: 100 }, { symbol: 'NEWFUND', kind: 'etf', value: 50 }], 2000, file);
  const by = Object.fromEntries(lt.rows.map((r) => [r.symbol, r]));
  near(by.AAA.total, 500 + 200);
  near(by['BBB-B'].total, 100 + 150);
  near(by['BBB-B'].pct, 12.5);
  near(by.TWN.viaFunds, 100);
  assert.deepEqual(lt.missing, ['NEWFUND']);
  near(lt.countries.find((c) => c.code === 'TW').value, 100);
  near(lt.kinds.find((k) => k.name === 'Cash and equivalents').value, 50);
  near(lt.fees.perYear, 1);
  assert.equal(unfold(file, 'LOOP').length, 1);
});

test('overlap adds the smaller weight of each shared company', () => {
  const o = overlap(openFunds(sample()), 'OUTER', 'INNER');
  near(o.percent, 40 + 15 + 10);
  assert.equal(o.companies, 3);
});

test('tickers are compared in one form', () => {
  assert.equal(normTicker('brk b'), 'BRK.B');
  assert.equal(normTicker('BF/B'), 'BF.B');
});
