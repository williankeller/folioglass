// ETF look-through (made-up holdings; static approximate fund weights).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookThrough, overlapFor, ETF_HOLDINGS, useFundsFile } from '../../extension/data/etfs.js';
import { sample } from './funds.sample.mjs';
import { openFunds } from '../../extension/data/funds.js';
import { parseHome, analyze, setFundTickers } from '../../extension/data/portfolio.js';

const analysis = analyze(parseHome({
  url: 'x', value: '$2,000.00', today: null, todayDirection: null, buyingPower: '$0.00',
  rows: [
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n2 shares\n$500.00\n0.00%' }, // $1,000
    { href: '/stocks/SCHD?source=lists_section_position', text: 'SCHD\n10 shares\n$30.00\n0.00%' }, // $300
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n4 shares\n$70.00\n0.00%' }, // $280
    { href: '/stocks/PEP?source=lists_section_position', text: 'PEP\n0.002 shares\n$700.00\n0.00%' }, // $1.40
    { href: '/stocks/ZZZ?source=lists_section_position', text: 'ZZZ\n1 shares\n$20.00\n0.00%' },
  ],
}));

test('look-through adds what your funds hold to what you hold directly', () => {
  const lt = lookThrough(analysis);
  assert.deepEqual(lt.funds, ['VOO', 'SCHD']);
  const nvda = lt.rows.find((r) => r.symbol === 'NVDA');
  assert.equal(nvda.direct, 0);
  assert.equal(Math.round(nvda.viaFunds * 100) / 100, 73); // 7.3% of $1,000
  const ko = overlapFor('KO', lt);
  assert.equal(Math.round(ko.viaFunds * 100) / 100, 4 + 12); // VOO 0.4% of 1000 + SCHD 4% of 300
  assert.equal(ko.fundsDwarfDirect, false);
  const pep = overlapFor('PEP', lt);
  assert.equal(Math.round(pep.viaFunds * 100) / 100, 3 + 12); // VOO 0.3% of $1,000 + SCHD 4% of $300
  assert.equal(pep.fundsDwarfDirect, true, 'your $1.40 of PEP is smaller than what your funds hold for you');
  assert.equal(overlapFor('ZZZ', lt), null);
});

test('the fund families share one list (VOO = SPY = IVV), and weights stay plausible', () => {
  assert.equal(ETF_HOLDINGS.VOO, ETF_HOLDINGS.SPY);
  for (const [fund, h] of Object.entries(ETF_HOLDINGS)) {
    const sum = Object.values(h).reduce((a, b) => a + b, 0);
    assert.ok(sum > 0 && sum <= 100, `${fund}: ${sum}`);
  }
});

test('SPYM (SPLG until October 2025) is a fund, not a single company', () => {
  const a = analyze(parseHome({
    url: 'x', value: '$1,000.00', today: null, todayDirection: null, buyingPower: '$0.00',
    rows: [{ href: '/stocks/SPYM?source=lists_section_position', text: 'SPYM\n10 shares\n$100.00\n0.00%' }],
  }));
  assert.equal(a.positions[0].kind, 'etf');
  assert.deepEqual(lookThrough(a).funds, ['SPYM']);
});

test('with the all-funds file loaded, look-through uses every holding and its dates', () => {
  const file = openFunds(sample());
  useFundsFile(file);
  setFundTickers(file.tickers());
  try {
    const a = analyze(parseHome({
      url: 'x', value: '$1,100.00', today: null, todayDirection: null, buyingPower: '$0.00',
      rows: [
        { href: '/stocks/OUTER', text: 'OUTER\n10 shares\n$100.00\n0.00%' },
        { href: '/stocks/AAA', text: 'AAA\n1 shares\n$100.00\n0.00%' },
      ],
    }));
    assert.equal(a.positions[0].kind, 'etf');
    const lt = lookThrough(a);
    const o = overlapFor('AAA', lt);
    assert.equal(Math.round(o.viaFunds), 700);
    assert.equal(Math.round(o.direct), 100);
    assert.equal(lt.asOf, '2026-09-30');
    assert.equal(lt.inside.fees.known, 1);
  } finally {
    useFundsFile(null);
    setFundTickers([]);
  }
});
