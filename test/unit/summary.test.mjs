// Summary facts (written by code) and the number check on the model's wording.
// Holdings are the made-up ones from test/fixtures/home.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHome, analyze, summaryPoints, checkSummary } from '../../extension/data/portfolio.js';

const raw = {
  url: 'https://robinhood.com/?classic=1',
  value: '$2,450.00',
  today: '$51.25 (2.05%) Today',
  todayDirection: 'down',
  buyingPower: '$45.00',
  rows: [
    { href: '/crypto/BTC', text: 'BTC\n0.004\n$50,000.00\n-3.10%' },
    { href: '/stocks/VTI?source=lists_section_position', text: 'VTI\n2.5 shares\n$300.00\n-2.40%' },
    { href: '/stocks/AAPL?source=lists_section_position', text: 'AAPL\n3 shares\n$190.12\n-1.20%' },
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n4 shares\n$70.00\n+0.40%' },
    { href: '/stocks/ZZZ?source=lists_section_position', text: 'ZZZ\n10 shares\n$12.50\n-6.50%' },
  ],
};
const snap = parseHome(raw);
const a = analyze(snap);

test('summaryPoints: short sentences with the exact numbers', () => {
  const pts = summaryPoints(snap, a);
  assert.deepEqual(pts, [
    'You hold 5 positions worth $1,925.36, plus $45.00 in cash.',
    'By group: Stocks 49.5%, ETFs 38.1%, Crypto 10.2% and Cash 2.3%.',
    'Your largest holdings are VTI (38.1%), AAPL (28.9%) and KO (14.2%).',
    'VTI and AAPL together are 67.0% of the portfolio.',
    'Today your account is down $51.25 (2.05%).',
    'Biggest moves today: ZZZ −6.5%, BTC −3.1% and VTI −2.4%.',
    'By group today: ETFs −2.4%, Stocks −1.5% and Crypto −3.1%.',
  ]);
});

test('checkSummary: the facts themselves always pass', () => {
  const r = checkSummary(summaryPoints(snap, a).join(' '), snap, a);
  assert.deepEqual(r.problems, []);
});

test('checkSummary: a faithful rewording passes, with rounding and signs dropped', () => {
  const text = 'You hold five positions plus **$45.00** in cash. Stocks are about 50% of the portfolio, ETFs 38.1% and crypto 10.2%. '
    + 'Your largest holding is VTI at 38.1%, and together with AAPL it makes up 67.0%.\n\n'
    + 'Today your account fell $51.25, or 2.05%. ZZZ dropped the most at 6.5%, followed by BTC (3.1%) and VTI (2.4%); stocks fell 1.5% as a group.';
  const r = checkSummary(text, snap, a);
  assert.deepEqual(r.problems, []);
});

test('checkSummary: catches the 1.7B model’s real mistakes', () => {
  // Written by Qwen3 1.7B from these numbers during testing (Dec 10).
  const text = 'You hold ETFs, Stocks, Crypto, and Cash, with ETFs accounting for 38.1% of your portfolio and Stocks for 49.5%. '
    + 'Today, your portfolio decreased by 2.05%, with the largest declines in ETFs (38.1%) and Stocks (28.9%). '
    + 'VTI and BTC were the biggest losers, each down by 6.5% and 3.1% respectively. Cash remained stable at 2.3%.';
  const r = checkSummary(text, snap, a);
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems.map((p) => `${p.number}@${p.near}`), ['28.9%@stocks', '6.5%@btc']);
});

test('checkSummary: invented numbers fail', () => {
  assert.equal(checkSummary('Your account is worth $3,100.00.', snap, a).ok, false);
  assert.equal(checkSummary('KO is up 4%.', snap, a).ok, false);
  assert.equal(checkSummary('AAPL is 28.9% of the portfolio.', snap, a).ok, true);
});
