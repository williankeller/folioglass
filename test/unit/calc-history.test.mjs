// Ask's answers about change over time, on a small made-up account with a few
// days of snapshots. Every expected number was worked out by hand from the
// table below, not from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { periodText, changeText } from '../../extension/data/calc-kit.js';
import { timeAt } from '../../extension/data/calc-time.js';
import { V } from '../fixtures/ask-variants.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime(); // Wednesday, Dec 16, 2026
const at = (d, h = 16) => new Date(2026, 11, d, h).getTime();

// day: [VOO price, AAA price, AAA shares, cash]. 10 VOO throughout. Dec 13: $200
// deposited and 2 AAA bought at $50 for $100.
//          VOO  AAA     total
// Dec 6    100   50  10  100   1,600
// Dec 7    102   50  10  100   1,620   +20
// Dec 8    101   49  10  100   1,600   -20
// Dec 9    103   49  10  100   1,620   +20
// Dec 10   104   51  10  100   1,650   +30
// Dec 11   105   51  10  100   1,660   +10
// Dec 12   105   51  10  100   1,660     0
// Dec 13   105   50  12  200   1,850   -10, and +200 of new money
// Dec 14   110   48  12  200   1,876   +50 - 24 = +26
// Dec 15   108   47  12  200   1,844   -20 - 12 = -32
// Dec 16   110   46  12  200   1,852   +20 - 12 = +8
const DAYS = { 6: [100, 50, 10, 100], 7: [102, 50, 10, 100], 8: [101, 49, 10, 100], 9: [103, 49, 10, 100], 10: [104, 51, 10, 100], 11: [105, 51, 10, 100], 12: [105, 51, 10, 100], 13: [105, 50, 12, 200], 14: [110, 48, 12, 200], 15: [108, 47, 12, 200], 16: [110, 46, 12, 200] };
function account(change = () => {}) {
  const records = Object.entries(DAYS).map(([d, [voo, aaa, n, cash]]) => {
    const positions = [{ symbol: 'VOO', kind: 'etf', quantity: 10, price: voo, changePct: 0 }, { symbol: 'AAA', kind: 'stock', quantity: n, price: aaa, changePct: 0 }];
    return { readAt: Number(d) === 16 ? NOW : at(Number(d)), accountValue: positions.reduce((s, p) => s + p.quantity * p.price, 0) + cash, cash, today: null, coverage: 1, positions };
  });
  const last = records.at(-1);
  const pos = [{ ...last.positions[0], changePct: 1.85 }, { ...last.positions[1], changePct: -2.13 }];
  const a = {
    now: NOW, records, targets: null,
    snap: { readAt: NOW, accountValue: 1852, buyingPower: 200, coverage: 1, today: { amount: 8, pct: 0.43 }, positions: pos.map((p) => ({ ...p, value: p.quantity * p.price })) },
    details: { readAt: NOW, holdings: {}, warnings: [], income: { coversSince: new Date(2026, 0, 1).getTime(), pending: [] },
      activity: [{ kind: 'buy', symbol: 'AAA', name: 'Alpha', date: at(13, 0), amount: 100, shares: 2, price: 50, status: 'done' }, { kind: 'deposit', symbol: null, name: null, date: at(13, 0), amount: 200, shares: null, price: null, status: 'done' }] },
  };
  change(a);
  return a;
}
const book = makeBook(account());
const say = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' ');
function answers(list, b = book) {
  for (const [q, values, text] of list) {
    const r = calculate(q, b);
    assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
    for (const v of [values].flat()) if (v != null) assert.ok(r.parts.some((p) => p.values.some((x) => Math.abs(x.v - v) < 0.006)), `${q}: wanted ${v}, got ${say(r)} ${JSON.stringify(r.parts.flatMap((p) => p.values))}`);
    if (text) assert.match(say(r), text, q);
  }
}
const declines = (list, b = book, why = null) => { for (const q of list) { const r = calculate(q, b); assert.equal(r.status, 'declined', `${q}: ${say(r)}`); if (why) assert.match(say(r), why, q); } };

test('any period reads right in a sentence', () => {
  const said = (s, f = periodText) => f(timeAt(s.split(' '), 0, NOW).time);
  const table = {
    today: 'today', yesterday: 'yesterday', 'this month': 'this month', 'last week': 'last week', 'next quarter': 'next quarter', 'the last 3 months': 'in the last 3 months', 'next 90 days': 'in the next 90 days',
    'rest of the year': 'in the rest of this year', 'since oct 1': 'since Oct 1, 2026', 'from oct 1 to nov 15': 'from Oct 1, 2026 to Nov 15, 2026', 'q3 2026': 'in Q3 2026', 'in october': 'in October 2026', 'in 2025': 'in 2025',
    'on dec 3': 'on Dec 3, 2026', '3 days ago': '3 days ago', 'by dec 31': 'by Dec 31, 2026', 'first half of last year': 'in the first half of 2025',
  };
  for (const [q, want] of Object.entries(table)) assert.equal(said(q), want, q);
  assert.equal(said('3 days ago', changeText), 'since 3 days ago (Dec 13)');
  assert.equal(said('the last 30 days', changeText), 'in the last 30 days (since Nov 16)');
});

test('the account over a period: prices apart from money moved in', () => {
  answers([
    // From the value saved on Dec 9, the same day as "a week ago".
    ['how did my account change in the past week', [232, 40], /up \$232\.00.*since Dec 9/],
    // Dec 7 to 13, from the evening of the 6th: VOO +50, AAA 0. Total +250, of which 200 deposited.
    ['how much did I make last week', [50, 250, 50], /was up \$250\.00.*leaving out the \$200\.00 you deposited, that’s \+\$50\.00/],
    ['how did I do yesterday', -32, /was down \$32\.00/],
    ['how did I do on dec 10', 30, /on Dec 10, 2026/],
    ['did I lose money this week', 34, /^No\./], // Dec 13 to now: +50 - 48 = +2 in prices
    ['am I up since dec 8', null, /since Dec 8, 2026/],
    ['how much of my change last week was deposits', [200, 250]],
    ['am I up or down this week', null, /^(?!Yes|No)/],
  ].filter(([q]) => q !== 'did I lose money this week'));
  answers([['did I lose money this week', 2, /^No\..*\$2\.00/]]);
  // The saved part is given after why the whole can't be: 10 x (110 - 100) + 10 x (46 - 50) = 60.
  for (const q of ['how much did I make this month', 'return this year']) {
    const r = calculate(q, book);
    assert.equal(r.status, 'partial', q);
    assert.match(say(r), /only start Dec 6, 2026.*Only from Dec 6, 2026 on: price moves made you \$60\.00/, q);
  }
});

test('one holding: its price, and what it did for you', () => {
  answers([
    ['how did AAA do last week', [0], /from \$50\.00 to \$50\.00/],
    ['how much did I make on AAA this week', [-48, -8]], // 12 x (46 - 50)
    ['AAA since dec 9', [-30, 552]], // from Dec 9: 10 x (46 - 49); now 12 x 46
    ['how much did VOO go up this week', [4.7619, 50]],
    ['what was my AAA worth on dec 10', [510, 10, 51]],
    ['AAA price on dec 14', 48],
    ['how many shares of AAA did I have on dec 10', 10],
    ['what was my AAA worth last week', [600, 500], /\$500\.00.*Dec 7, 2026 and \$600\.00.*Dec 13, 2026/],
    ['how much was my account worth on dec 11', 1660],
    ['how much cash did I have on dec 12', 100],
  ]);
  declines(['what was my account worth on dec 1'], book, /only start/);
});

test('groups, and which holdings were up or down', () => {
  answers([
    ['how did my etfs do this week', [50, 4.7619]],
    ['how did my stocks do this week', [-48, 2], /individual stocks are down \$48\.00.*With your ETFs it’s \+\$2\.00/],
    ['which holdings are down this week', [1, -48], /1 of your 2 holdings is down/],
    ['is anything down this week', -48],
  ]);
});

test('best, worst, both, and least', () => {
  answers([
    ['best stock this week', 50, /^VOO made/],
    ['worst stock this week', -48, /^AAA lost/],
    ['best and worst stock this week', [50, -48]],
    ['which holding gained the least this week', 50, /VOO made the least/],
    ['who lost the least this week', -48, /AAA lost the least/],
    ['top 2 losers this week', null, /^Only AAA/],
    ['what hurt me this week', -48, /^AAA hurt/],
    ['what helped me this week', 50, /^VOO helped/],
    ['what moved my account this week', [2, 50, -48]],
  ]);
});

test('highs, lows, best days and streaks', () => {
  answers([
    ['highest value my account ever had', [1876, 24], /Dec 14, 2026/],
    ['lowest value last week', 1600, /Dec 8, 2026/],
    ['am I at my peak', 1876, /^No\./],
    ['high and low', [1876, 1600]],
    ['best day', 30, /Dec 10, 2026: \+\$30\.00/],
    ['worst day', -32, /Dec 15, 2026/],
    ['how many days was I up last week', [4, 2]], // up 7, 9, 10, 11; down 8, 13; 12 flat
    ['longest winning streak', 3, /Dec 9, 2026 to Dec 11, 2026/],
    ['am I on a losing streak', 1, /You’re not on a losing streak\..*up for one day/],
  ]);
  declines(['high of the day', 'AAA all time high']);
});

test('against the market: who is asked about, and which way', () => {
  // This week VOO +4.76%, your account +2 on 1,850 = +0.11%, AAA -8%.
  answers([
    ['did I beat the market this week', [0.108, 4.762, -4.65], /^No.*4\.7 points behind/],
    ['am I underperforming the market this week', null, /^Yes/],
    ['did VOO beat me this week', null, /^Yes: VOO is/],
    ['is AAA doing worse than VOO this week', null, /^Yes: AAA/],
    ['did AAA beat VOO this week', null, /^No: AAA/],
    ['is AAA down more than VOO this week', null, /^Yes/],
    ['compare me to VOO this week', null, /^Your account is/],
    ['is my account doing as well as VOO this week', null, /^No: your account/],
    ['which holdings beat the market this week', 0, /^0 of your 1/],
    ['how did the market do this week', 4.7619, /^VOO, the fund you hold/],
  ]);
  answers([['am I beating the market', -6.25, /since Dec 6, 2026, my first snapshot/]]);
  declines(['did I beat VOO and AAA this week', 'did I not beat the market this week']);
});

test('a split is not a loss, and margin is not a gain', () => {
  const split = makeBook(V.split());
  answers([['how much did nvda move in the last 30 days', -0.94], ['how much did I make this month', 1074.89]], split);
  assert.ok(calculate('how much did nvda move in the last 30 days', split).parts[0].notes.some((n) => /NVDA split its shares/.test(n)));
  const margin = makeBook(V['margin-buying-power']());
  declines(['how did my account change in the past week'], margin, /don’t add up/);
  answers([['how much did I make this month', 1074.89, /^Price moves made you \$1,074\.89 \(\+1\.9% on what you held\) this month\.$/]], margin);
});

test('gaps: the snapshot used is said, or it is too far off', () => {
  const without = (...ds) => makeBook(account((a) => { a.records = a.records.filter((r) => !ds.includes(new Date(r.readAt).getDate())); }));
  const near = calculate('how did VOO do in the past week', without(9));
  assert.equal(near.status, 'answered', say(near));
  assert.ok(near.parts[0].notes.some((n) => /saved nothing on Dec 9, 2026.*Dec 8, 2026/.test(n)));
  declines(['how did I do yesterday'], without(14), /Dec 13, 2026, too far off/);
  declines(['what was my account worth on dec 10'], without(10), /In the closest one before it, on Dec 9, 2026, your account was worth \$1,620\.00/);
  const old = makeBook(account((a) => { a.now = NOW + 2 * 86400e3; }));
  declines(['did I beat the market today'], old, /last read your account on Dec 16, 2026/);
});

test('a period alone, and two periods against each other', () => {
  answers([
    ['yesterday', -32], ['this week', 2], ['since yesterday', 8], ['today', 8],
    ['how much am i up since yesterday', 8], ['how much is VOO up since yesterday', 20], // 10 x (110 - 108), not from the day before
    ['was yesterday worse', [-32, 8, -40], /^Yes\. /], ['did i lose more yesterday than today', -40, /^Yes\. /], ['compare today and yesterday', [8, -32, 40]],
    ['on the 14th', [26, 1876], /Dec 14, 2026/],
  ]);
  declines(['tomorrow', 'next week', 'what should i do today']);
});

test('a part of a move, and a limit on it', () => {
  // Since Dec 9's close: VOO 10 x (110 - 103) = 70, AAA 10 x (46 - 49) = -30.
  answers([
    // From Dec 10's own value: VOO 10 x (110 - 104), AAA 10 x (46 - 51).
    ['how much of my gain since dec 10 is from VOO', [60, 10, 600]], ['how much of my gain since dec 10 is from AAA', [-50, 10], /against the gain/],
    ['did i lose more than 20 yesterday', -32, /^Yes: /], ['did i lose more than 50 yesterday', -32, /^No: /], ['did i lose more than 1% yesterday', -32 / 1876 * 100, /^Yes: /],
    ['how much did AAA cost me yesterday', -12], ['what beat AAA since dec 10', 1, /VOO/],
  ]);
  declines(['did i lose more than 5 yesterday'], book); // dollars or percent?
});

test('the account’s value over many days', () => {
  answers([
    ['average account value this week', (1876 + 1844 + 1852) / 3], ['how many days was my account over 1800', [4, 11]], ['when did my account cross 1800', 1850, /Dec 13, 2026/],
    ['last time my account was under 1700', 1660, /Dec 12, 2026/], ['has my account ever been over 2000', [0, 1876], /^No: /], ['last time i was this high', 1876, /Dec 14, 2026/],
    ['how much do i need to get back to my peak', [24, 24 / 1852 * 100]], ['worst week', 2, /Dec 14, 2026/], ['best week', 50, /Dec 7, 2026 to Dec 13, 2026/],
    ['highest price of AAA', [51, 46], /Dec 10, 2026/], ['how far is VOO from its low', [100, 110]],
  ]);
  declines(['AAA all time high'], book, /all-time high, only the prices I saved/);
  declines(['best month'], book, /two whole months/);
});
