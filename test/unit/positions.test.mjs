// Stock-page and History-page parsing (made-up text in Robinhood's Dec 2026 layout).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStockPage, parseAccountHistory, parseActivity, parseDay, returnsSummary, historyCoverage } from '../../extension/data/positions.js';

const now = new Date(2026, 11, 10, 15, 0).getTime(); // Thu Dec 10 2026

export const KO_PAGE = [
  'Coca-Cola', '$70.00', '1D', '1W',
  'Your market value', '$280.00', "Today's return", '\t\t-$1.20 (-0.43%)', 'Total return', '\t\t+$40.00 (+16.67%)',
  'Your average cost', '$60.00', 'Shares\t\t4', 'Portfolio diversity\t\t14.21%',
  'About', 'A beverage company.', 'Key statistics', 'Market cap', '300.00B', 'Price-Earnings ratio', '25.10',
  'Dividend yield', '2.90%', '52 Week high', '$75.00', '52 Week low', '$58.00',
  'News', 'Show more', 'Example Wire2h', 'Coca-Cola raises its outlook', 'KO', '0.40%',
  'Earnings', '$0.70', '$0.68', 'Q1 FY26', 'Q2 FY26', 'Estimated', '$0.72 per share', 'Actual', 'Expected Feb 10, Pre-Market',
  'History', 'Show more',
  'Coca-Cola Stock Lending Payment', 'Individual · Dec 2', '+$0.01',
  'Dividends from Coca-Cola', 'Individual · Dec 1', '+$2.04',
  'Dividends from Coca-Cola', 'Individual · Sep 15', '+$1.98',
  'People also own', 'PepsiCo', '$150.00', '-1.00%',
].join('\n');

export const HISTORY_PAGE = [
  'HistorySettings', 'Pending',
  'Dividend from Johnson & Johnson', 'Individual · Jan 8, 2027', '+$0.50', 'Pending',
  'Dividend from Realty Income', 'Individual · Dec 15, 2026', '+$1.20', 'Pending',
  'Recent',
  'Microsoft market buy', 'Individual · Dec 5', '$10.00', '0.055000 shares at $181.82',
  'Dividend from Procter & Gamble', 'Individual · Dec 4', '+$0.30',
  'Coca-Cola Stock Lending Payment', 'Individual · Dec 3', '+$0.02',
  'Early Dividends from Coca-Cola', 'Individual · Dec 1', '+$2.04',
  'Deposit to individual from Checking - 1234', 'Individual · Dec 1', '+$50.00',
  'Instant deposit to individual from Checking - 1234', 'Individual · Nov 20', '  ·  Expired', '+$25.00',
  'Older',
  'Microsoft market buy', 'Individual · Nov 3', '$20.00', '0.110000 shares at $181.82',
  'Dividend from Coca-Cola', 'Individual · Apr 1', '+$1.90',
  'Dividend from Coca-Cola', 'Individual · Dec 15, 2025', '+$1.85',
].join('\n');

test('parseDay infers the year for dates without one', () => {
  assert.equal(new Date(parseDay('Dec 4', now)).getFullYear(), 2026);
  assert.equal(new Date(parseDay('Dec 25', now)).getFullYear(), 2025); // later in the year -> last year
  assert.equal(new Date(parseDay('Jan 8, 2027', now)).getFullYear(), 2027);
});

test('parseStockPage reads the position, stats, next earnings and the holding’s own history', () => {
  const p = parseStockPage(KO_PAGE, { now });
  assert.deepEqual(p.position, {
    marketValue: 280, todayReturn: { amount: -1.2, pct: -0.43 }, totalReturn: { amount: 40, pct: 16.67 },
    averageCost: 60, shares: 4, diversity: 14.21,
  });
  assert.equal(p.stats.peRatio, '25.10');
  assert.equal(p.stats.dividendYield, 2.9);
  assert.equal(p.stats.high52, 75);
  const e = new Date(p.earnings.date);
  assert.deepEqual([e.getFullYear(), e.getMonth(), e.getDate(), p.earnings.timing, p.earnings.estimatePerShare], [2027, 1, 10, 'Pre-Market', 0.72]);
  assert.deepEqual(p.activity.map((i) => [i.kind, i.amount]), [['lending', 0.01], ['dividend', 2.04], ['dividend', 1.98]]);
  assert.deepEqual(p.warnings, []);
});

test('parseStockPage warns when an owned holding has no position section (layout change)', () => {
  const p = parseStockPage('Coca-Cola\n$70.00\nAbout\nA company.', { now, owned: true });
  assert.equal(p.position, null);
  assert.match(p.warnings[0], /layout may have changed/);
  assert.deepEqual(parseStockPage('Coca-Cola\n$70.00', { now, owned: false }).warnings, []);
});

test('parseAccountHistory: income this month and year, pending dividends, trades, expired items skipped', () => {
  const { items, summary, warnings } = parseAccountHistory(HISTORY_PAGE, now);
  assert.equal(items.length, 11);
  assert.deepEqual(warnings, []);
  assert.equal(summary.dividendsThisMonth, 2.34); // Procter & Gamble 0.30 + Coca-Cola 2.04 (pending Realty Income excluded)
  assert.equal(summary.dividendsThisYear, 4.24); // + Apr 1.90; Dec 2025 excluded
  assert.equal(summary.lendingThisYear, 0.02);
  assert.deepEqual(summary.pending.map((p) => [p.name, p.amount]), [['Johnson & Johnson', 0.5], ['Realty Income', 1.2]]);
  assert.deepEqual(summary.trades.map((t) => [t.kind, t.name, t.shares, t.price]), [['buy', 'Microsoft', 0.055, 181.82], ['buy', 'Microsoft', 0.11, 181.82]]);
  assert.deepEqual(summary.deposits.map((d) => d.amount), [50]); // the expired instant deposit doesn't count
  const expired = items.find((i) => i.title.startsWith('Instant deposit'));
  assert.equal(expired.status, 'Expired');
});

test('parseAccountHistory warns when sections exist but nothing parses', () => {
  const r = parseAccountHistory('History\nRecent\nSomething new\nOlder', now);
  assert.equal(r.items.length, 0);
  assert.match(r.warnings[0], /layout may have changed/);
});

test('returnsSummary totals cost and return across holdings', () => {
  const ko = parseStockPage(KO_PAGE, { now });
  const r = returnsSummary({ KO: ko, ZZZ: { position: { marketValue: 125, totalReturn: { amount: -35, pct: -21.88 }, averageCost: 16, shares: 10 } } });
  assert.deepEqual(r.rows.map((x) => [x.symbol, x.cost, x.totalReturn]), [['KO', 240, 40], ['ZZZ', 160, -35]]);
  assert.equal(r.cost, 400);
  assert.equal(r.totalReturn, 5);
  assert.equal(r.totalReturnPct, 1.25);
  assert.equal(parseActivity('', now).length, 0);
});

test('History coverage: the oldest day may be cut off, unless the list reached the first deposit', () => {
  const at = (m, d) => new Date(2026, m, d).getTime();
  const items = [
    { kind: 'dividend', date: at(0, 2), status: 'Pending' }, // old but pending: listed on top, proves nothing
    { kind: 'buy', date: at(5, 9), status: 'done' },
    { kind: 'buy', date: at(3, 1), status: 'done' },
  ];
  assert.deepEqual(historyCoverage(items, { ended: true }), { completeSince: at(3, 2), reachedStart: false });
  const start = [...items, { kind: 'deposit', date: at(3, 1), status: 'done' }];
  assert.deepEqual(historyCoverage(start, { ended: true }), { completeSince: at(3, 1), reachedStart: true });
  assert.deepEqual(historyCoverage(start), { completeSince: at(3, 2), reachedStart: false }, 'more may load');
  assert.deepEqual(historyCoverage([]), { completeSince: null, reachedStart: false });
});

test('an account younger than the period: its whole History counts as complete', async () => {
  const { calculate, makeBook } = await import('../../extension/data/calculator.js');
  const now = new Date(2026, 11, 11, 15).getTime();
  const snap = { readAt: now, accountValue: 100, buyingPower: 20, coverage: 1, today: null, positions: [{ symbol: 'KO', kind: 'stock', quantity: 1, price: 80, value: 80, changePct: 0 }] };
  const since = new Date(2026, 9, 1).getTime();
  const details = (reachedStart) => ({ readAt: now, holdings: {}, warnings: [], income: { coversSince: since, reachedStart, pending: [] }, activity: [{ kind: 'deposit', symbol: null, name: null, date: since, amount: 100, status: 'done' }] });
  const ask = (d) => calculate('how much did I deposit this year', makeBook({ snap, details: d, now }));
  assert.match(ask(details(true)).parts[0].headline, /\$100\.00/);
  assert.equal(ask(details(false)).status, 'declined');
});
