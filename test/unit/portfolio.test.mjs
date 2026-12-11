// Unit tests for the portfolio numbers (made-up holdings in Robinhood's layout).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, parseRow, parseHome, analyze, flagsFor, parseNews, moveOf } from '../../extension/data/portfolio.js';

const raw = {
  url: 'https://robinhood.com/?classic=1',
  value: '$1,000.00',
  today: '$20.00 (1.96%) Today',
  todayDirection: 'down',
  buyingPower: '$10.00',
  rows: [
    { href: '/crypto/BTC', text: 'BTC\n0.002\n$50,000.00\n-4.00%' },
    { href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n4 shares\n$100.00\n-1.00%' },
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n0.5 shares\n$600.00\n+0.50%' },
    { href: '/stocks/BBB?source=lists_section_position', text: 'BBB\n1 shares\n$80.00\n-6.00%' },
    { href: '/stocks/CCC?source=lists_section_position', text: 'CCC\n0.01 shares\n$100.00\n0.00%' },
    { href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n4 shares\n$100.00\n-1.00%' },
    { href: '/crypto/', text: 'Crypto' },
  ],
};

test('parseMoney and parseRow read Robinhood formats', () => {
  assert.equal(parseMoney('$2,450.00'), 2450);
  assert.equal(parseMoney('-$51.25'), -51.25);
  assert.equal(parseMoney(null), null);
  assert.deepEqual(parseRow(raw.rows[1]), { symbol: 'AAA', kind: 'stock', quantity: 4, price: 100, changePct: -1, value: 400 });
  assert.equal(parseRow(raw.rows[0]).kind, 'crypto');
  assert.equal(parseRow(raw.rows[2]).kind, 'etf');
  assert.equal(parseRow(raw.rows[6]), null);
});

test('parseHome: signs today from the arrow, drops duplicate rows', () => {
  const s = parseHome(raw);
  assert.equal(s.accountValue, 1000);
  assert.deepEqual(s.today, { amount: -20, pct: -1.96 });
  assert.equal(s.buyingPower, 10);
  assert.deepEqual(s.positions.map((p) => p.symbol), ['BTC', 'AAA', 'VOO', 'BBB', 'CCC']);
  // No arrow: fall back to the direction of the holdings.
  assert.ok(parseHome({ ...raw, todayDirection: null }).today.amount < 0);
  assert.equal(parseHome({ url: 'x', rows: [] }), null);
});

test('analyze: allocation by group, concentration, biggest group move', () => {
  const a = analyze(parseHome(raw));
  const total = 100 + 400 + 300 + 80 + 1 + 10;
  assert.equal(a.total, total);
  assert.deepEqual(a.groups.map((g) => g.name), ['ETFs', 'Stocks', 'Crypto', 'Cash']);
  assert.ok(Math.abs(a.groups.reduce((n, g) => n + g.pct, 0) - 100) < 1e-9);
  assert.equal(a.largest.symbol, 'AAA');
  assert.deepEqual(a.topTwo.symbols, ['AAA', 'VOO']);
  assert.equal(a.biggestGroupMove.name, 'Crypto');
  assert.ok(Math.abs(moveOf([{ value: 96, changePct: -4 }]) - -4) < 1e-9);
});

test('flagsFor: rules fire on the computed numbers only', () => {
  const flags = flagsFor(analyze(parseHome(raw)));
  const titles = flags.map((f) => f.title);
  assert.ok(titles.some((t) => /^AAA is 44\.\d% of your portfolio$/.test(t)), titles.join(' | '));
  assert.ok(titles.some((t) => /^Two holdings make up 78\.\d%$/.test(t)));
  assert.ok(titles.includes('Crypto down 4.0% today'));
  assert.ok(titles.includes('BBB down 6.0% today'));
  assert.ok(flags.every((f) => ['warn', 'info'].includes(f.level)));
  assert.deepEqual(flagsFor(null), []);
});

test('parseNews reads headlines from a stock page', () => {
  const text = ['About', 'Some company.', 'News', 'Show more', 'Example Wire20m', 'Company opens a new plant in Ohio',
    'AAA', '0.86%', 'Daily Markets7h', 'Is AAA fully valued after the rally?', 'A longer blurb about the stock and its valuation…',
    'AAA', '0.86%', 'BRK.A', '1.53%', 'Trading Trends', 'Robinhood'].join('\n');
  const items = parseNews(text);
  assert.deepEqual(items.map((n) => [n.source, n.time, n.headline, n.tickers]), [
    ['Example Wire', '20m', 'Company opens a new plant in Ohio', ['AAA']],
    ['Daily Markets', '7h', 'Is AAA fully valued after the rally?', ['AAA', 'BRK.A']],
  ]);
  assert.deepEqual(parseNews('no news here'), []);
});

test('rowsSettled waits for the row count to hold steady', async () => {
  const { rowsSettled } = await import('../../extension/data/portfolio.js');
  const stocks = { value: '$1.00', rows: [{}, {}] };
  const withCrypto = { value: '$1.00', rows: [{}, {}, {}] };
  assert.equal(rowsSettled(null, stocks), false);
  assert.equal(rowsSettled(stocks, withCrypto), false);
  assert.equal(rowsSettled(withCrypto, { ...withCrypto }), true);
  assert.equal(rowsSettled({ rows: [] }, { value: '$1.00', rows: [] }), false);
});

test('parseHome reports how much of the account value the holdings explain', () => {
  const s = parseHome(raw);
  assert.ok(Math.abs(s.coverage - (100 + 400 + 300 + 80 + 1 + 10) / 1000) < 1e-9);
});

test('unsigned two-digit percentages keep their first digit', () => {
  const r = parseRow({ href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n1 shares\n$10.00\n12.50%' });
  assert.equal(r.changePct, 12.5);
  assert.equal(parseRow({ href: '/stocks/AAA?source=lists_section_position', text: 'AAA\n1 shares\n$10.00\n−12.50%' }).changePct, -12.5);
});
