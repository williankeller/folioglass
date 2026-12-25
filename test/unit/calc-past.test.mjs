// Questions about the past as people type them: shorthand periods, highs and
// falls from them, runs of days, money in and out, what a trade was for. Every
// expected number was worked out by hand from the table below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tapping } from '../fixtures/tap.mjs';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { plainPast } from '../../extension/data/calc-past.js';
import { timeAt } from '../../extension/data/calc-time.js';

const NOW = new Date(2026, 11, 16, 15).getTime(); // Wednesday, Dec 16, 2026
const on = (m, d, h = 0) => new Date(2026, m - 1, d, h).getTime();

// day: [VOO price, AAA price, AAA shares, cash]. 10 VOO throughout. Dec 13: $200
// deposited and 2 AAA bought at $50 for $100.
//          VOO  AAA     total   price moves
// Dec 6    100   50  10  100   1,600
// Dec 7    102   50  10  100   1,620   +20
// Dec 8    101   49  10  100   1,600   -20
// Dec 9    103   49  10  100   1,620   +20
// Dec 10   104   51  10  100   1,650   +30
// Dec 11   105   51  10  100   1,660   +10
// Dec 12   105   51  10  100   1,660     0
// Dec 13   105   50  12  200   1,850   -10
// Dec 14   110   48  12  200   1,876   +26
// Dec 15   108   47  12  200   1,844   -32
// Dec 16   110   46  12  200   1,852    +8
const DAYS = { 6: [100, 50, 10, 100], 7: [102, 50, 10, 100], 8: [101, 49, 10, 100], 9: [103, 49, 10, 100], 10: [104, 51, 10, 100], 11: [105, 51, 10, 100], 12: [105, 51, 10, 100], 13: [105, 50, 12, 200], 14: [110, 48, 12, 200], 15: [108, 47, 12, 200], 16: [110, 46, 12, 200] };
const item = (kind, date, amount, more = {}) => ({ kind, symbol: null, name: null, date, amount, shares: null, price: null, status: 'done', ...more });
const ACTIVITY = [
  item('buy', on(12, 13), 100, { symbol: 'AAA', name: 'Alpha', shares: 2, price: 50 }),
  item('deposit', on(12, 13), 200),
  item('dividend', on(12, 2), 6, { symbol: 'VOO', name: 'Vanguard S&P 500 ETF' }),
  item('withdrawal', on(11, 3), 40),
  item('sell', on(10, 20), 90, { symbol: 'AAA', name: 'Alpha', shares: 3, price: 30 }),
  item('deposit', on(10, 5), 100),
  item('buy', on(8, 4), 260, { symbol: 'AAA', name: 'Alpha', shares: 13, price: 20 }),
];
const records = Object.entries(DAYS).map(([d, [voo, aaa, n, cash]]) => {
  const positions = [{ symbol: 'VOO', kind: 'etf', quantity: 10, price: voo, changePct: 0 }, { symbol: 'AAA', kind: 'stock', quantity: n, price: aaa, changePct: 0 }];
  return { readAt: Number(d) === 16 ? NOW : on(12, Number(d), 16), accountValue: positions.reduce((s, p) => s + p.quantity * p.price, 0) + cash, cash, today: null, coverage: 1, positions };
});
const now = records.at(-1).positions.map((p, i) => ({ ...p, changePct: [1.85, -2.13][i], value: p.quantity * p.price }));
const book = makeBook({
  now: NOW, records, targets: null,
  snap: { readAt: NOW, accountValue: 1852, buyingPower: 200, coverage: 1, today: { amount: 8, pct: 0.43 }, positions: now },
  details: { readAt: NOW, holdings: {}, warnings: [], income: { coversSince: on(1, 1), pending: [] }, activity: ACTIVITY },
});

const near = (values, x) => values.some((v) => Math.abs(Math.abs(v.v) - Math.abs(x)) < 0.006);
function answers(rows) {
  for (const [q, want, text] of rows) {
    let memory = null;
    let r;
    for (const part of q.split(' >> ')) { r = tapping(part, book, memory); memory = r.memory ?? memory; }
    const parts = r.parts.filter((p) => p.status === 'answered');
    const said = r.parts.map((p) => p.headline ?? p.reason).join(' | ');
    assert.ok(parts.length, `${q}: ${said}`);
    for (const x of [want].flat()) assert.ok(near(parts.flatMap((p) => p.values), x), `${q}: wanted ${x}, got ${said}`);
    if (text) assert.match(said, text, q);
  }
}
const declines = (qs) => { for (const q of qs) { const r = calculate(q, book); assert.equal(r.status, 'declined', `${q}: ${r.parts.map((p) => p.headline ?? p.reason).join(' | ')}`); } };

test('the biggest fall from a high, and how far below it the account is now', () => {
  // 1,876 to 1,844 is 32, or 1.7058%; 1,620 to 1,600 was only 1.23%. Now 24 below 1,876, or 1.2793%.
  answers([
    ['max drawdown', [32, 32 / 18.76], /^The biggest fall from a high .*Dec 14, 2026 to \$1,844\.00 on Dec 15/],
    ['drawdown from peak', [24, 24 / 18.76], /^Your account is now 1\.3% \(\$24\.00\) below/],
    ['how much have i fallen from my top', 24],
    ['AAA drawdown', 5], // $51 on Dec 10 to $46 now
    ['am i at all time high', 1876, /^No\. /],
    ['how close am i to my all time high', 24],
    ['did i hit a new high this week', 1876, /^Yes\. /],
  ]);
  declines(['what is a drawdown', 'voo max drawdown in 2008', 'if nvda has a 20% drawdown']);
});

test('days up and down, what a day is worth, and days in a row', () => {
  // Up on Dec 7, 9, 10, 11, 14 and 16; down on Dec 8, 13 and 15. In all +52 over ten days.
  answers([
    ['red days this month', [3, 6], /Down on Dec 8, 2026 \(−\$20\.00\), Dec 13, 2026 \(−\$10\.00\) and Dec 15/],
    ['which days was i up this week', 2, /Up on Dec 14, 2026 \(\+\$26\.00\) and Dec 16/],
    ['did i have more green days than red days', [6, 3], /^Yes: /],
    ['how many days did i lose more than 15', 2, /Dec 8.*Dec 15/],
    ['avg daily gain', 5.2],
    ['how much am i making a day', 5.2],
    ['am i up 3 days in a row', 1, /^No\. .*longest run up.*3 days/],
    ['did i go up 3 days in a row', 3, /^Yes\. /],
    ['did i lose money 2 days in a row', 1, /^No\. /],
    ['biggest swing in a single day', 32, /Dec 15/],
  ]);
  declines(['if AAA falls 3 days in a row', 'what are the odds of 5 red days in a row', 'days until green']);
});

test('levels: over or under an amount, in a period or on a day', () => {
  answers([
    ['were we over 1,850 this week', 2, /^Yes: .*2 of the 3 days/], // 1,876, 1,844, 1,852
    ['did we drop below 1,840 this week', 1844, /^No: /],
    ['was the account over 1,650 on dec 10', 1650, /^No: .*exactly/],
    ['did AAA go above 50 last week', 51, /^Yes: /],
    ['how long have i been over 1,800', 3, /since Dec 13/],
    ['how much lower am i than on monday', 24], // 1,876 on Monday
    ['balance at the beginning of december', 1600, /first snapshot is from Dec 6, 2026, 5 days after Dec 1/],
  ]);
});

test('periods measured from something on record', () => {
  // AAA was bought at $50 and is at $46: -8%, or -$8 on those 2 and -$48 on all 12.
  answers([
    ['AAA up since my last buy?', [8, 48], /^AAA is down 8\.0% since your last buy/],
    ['is AAA down since i last bought it', 8, /^Yes\. /],
    ['how much AAA did i have before my last buy', [10, 12]],
    ['how many AAA did i have before i sold', 13], // 12 - 2 + 3
    ['how many AAA shares did i have in september', 13],
    // Prices on the shares of Dec 6: 10 x 10 - 10 x 4 = +60. In all +252, less the $200 deposited.
    ['return since I first saved', [60, 252, 52]],
    ['how far back does your history go', 10, /start Dec 6, 2026.*back to Jan 1, 2026/],
  ]);
  declines(['AAA since earnings', 'since the pandemic', 'should i buy more AAA since my last buy']);
});

test('the last buy is only the last one when the History page was read today', () => {
  const old = makeBook({ now: NOW, records, targets: null, snap: book.snap, details: { ...book.details, readAt: on(12, 14, 12) } });
  const r = calculate('AAA up since my last buy?', old);
  assert.equal(r.status, 'declined');
  assert.match(r.parts[0].reason, /last read your History page on Dec 14/);
  assert.deepEqual(r.need, { details: true });
});

test('money in and out, and the months without a deposit', () => {
  answers([
    ['money in and out this year', [306, 40, 266]],
    ['did we take anything out', 40],
    ['when did I take out the 40', 40, /Nov 3, 2026/],
    ['how much came in this month dividends and deposits', [206, 6, 200]],
    ['how much did we get in december so far', 206],
    ['all the money that came in this year', 306],
    ['how many months did i miss a deposit', [10, 2], /10 of the 12 months/],
    ['did i deposit every month', 10, /^No\. /],
    ['have i deposited 250 this year', 300, /^Yes: /],
    ['have i deposited 400 yet this year', 300, /^No: /],
    ['i sent how many money in october', 100],
  ]);
  declines(['how do i move money out', 'how much did i send to my friend', 'will i miss the deposit deadline']);
});

test('trades by what they cost, and what is asked right after', () => {
  answers([
    ['what did i pay for the last AAA lot', [50, 100]],
    ['AAA sale price', 30],
    ['did i sell AAA above 25', 30, /^Yes: /],
    ['purchases over 150', [1, 260]],
    ['did i buy more than i sold this year', [360, 90, 270], /^Yes\. /],
    ['when did i last buy AAA >> at what price', 50],
    ['when did i last buy AAA >> how much did i pay', 100],
    ['how much did i deposit this year >> when was the last one', 200, /Dec 13/],
    ['did i spend more than 500 this year', 360, /^No: /],
    ['did i spend more than 90 this month', 100, /^Yes: /],
    ['AAA price >> what did i last pay', 50, /last buy of AAA/],
  ]);
  declines(['tax lots for AAA', 'what price should i sell AAA', 'which shares get sold first']);
});

test('several things in one question, each on its own', () => {
  answers([
    ['balance, cash, and deposits this year', [1852, 200, 300]],
    ['cash and dividends', [200, 6]],
    ['AAA price, shares and cash', [46, 12, 200]],
  ]);
  declines(['balance, trust and dividends', 'cash and carry']);
});

test('the same things in fewer or stranger words', () => {
  answers([
    ['was last week a good week for me', 50], // Dec 7 to 13: +20 -20 +20 +30 +10 +0 -10
    ['where was i at on december 10', 1650],
    ['when was the last time i was at 1,850', 1852], // today
    ['AAA high and low this month', [51, 46]],
    ["what's the most AAA has been worth", 51],
    ['my daily average', 5.2],
    ['did i own AAA in october', [13, 10], /^Yes: /], // 13 until 3 were sold on Oct 20
    ['which month did i deposit the most', 200, /^Dec 2026/],
    ['have i put in more than i took out', 260, /^Yes\. /], // 300 - 40
    ['three biggest buys this year', [260, 100]],
    ['trades by month', [3, 450]], // 260 in August, 90 in October, 100 in December
    ['what paid me this month', 6],
    ['balance now and a week ago', [1852, 1620]],
    ['my last buy >> and before that', [100, 260]],
    ['when did i last buy AAA >> how is it doing since', 8],
  ]);
  declines(["what haven't i bought this year", 'was AAA a good buy']);
});

test('histories, shares of days, and what one trade or period says about another', () => {
  answers([
    ['balance history this month', [1600, 1852, 1876], /High \$1,876\.00 on Dec 14, 2026, low \$1,600\.00/],
    ['AAA price history', [50, 46, 51]],
    ['percentage of days i was up', [60, 6]], // 6 of 10
    ['how often am i up', 60],
    ['average gain on up days', 19], // 20 + 20 + 30 + 10 + 26 + 8 = 114, over 6
    ['how many days since my peak', 2],
    ['did my account hit 1,870 yet', 1876, /^Yes: /],
    ['did everything go down yesterday', [2, 32], /2 of your 2 holdings were down/], // -20 and -12
    ['difference between my balance on dec 9 and today', [232, 1620]],
    ['cheapest i ever bought AAA', 20, /Aug 4, 2026/],
    ['how many different stocks have i bought this year', 1, /different/],
    ['net buys this year', 270],
    ['what was my worst day >> what happened', 32, /Dec 15, 2026/],
    ['did i get paid this month >> by who', 6, /VOO/],
  ]);
});

test('averages, ranks and pairs', () => {
  answers([
    ['rank my stocks by gain this week', [48, 8], /^This week, by holding/], // AAA 50 to 46 on 12
    ['average AAA price this week', 47], // 48, 47, 46
    ['average purchase size', [180, 360]], // 260 and 100
    ['how many buys vs sells this year', [2, 1]],
    ['deposit history', [], /Dec 13, 2026 \$200\.00; Oct 5, 2026 \$100\.00/],
    ['did i have more money on dec 14 than now', 24, /^Yes\. /],
    ['how much is my account up this week >> which stock helped most', 50, /this week/], // VOO 105 to 110 on 10
    ['did i sell any VOO >> any AAA', 90],
  ]);
});

test('ends of a period named by a weekday, a week or an event', () => {
  answers([
    ['how much did i lose between monday and today', 24, /Dec 14, 2026 to Dec 16/], // from Monday's own value: -32 + 8
    ['balance two mondays ago', 1620, /Dec 7/],
    ['a week before today what was my balance', 1620],
    ['deposits after dec 10', 200, /after Dec 10, 2026/],
    ['how did last week compare to this one', [50, 2]],
    ['is this my worst week', [], /^Yes\. /], // +2 against +50
    ['did my account ever drop more than 2% in a day', 0, /^No: /],
    ['last time i was down over 15', 32, /Dec 15/],
    ['when did i last have a red day', 32, /Dec 15/],
    ['longest stretch of green days', 3],
    ['day p&l AAA', 2.13],
    ['was yesterday a red day', 32],
    ['how many up days in the last 7', 5],
  ]);
});

test('shorthand becomes a period only when it can be nothing else', () => {
  answers([
    ['1w AAA', 6.12], // $49 on Dec 9 to $46
    ['AAA 7 days', 6.12],
  ]);
  declines(['AAA 5', 'buy AAA 1 week']);
  assert.equal(plainPast('how much has my account grown in one month'), 'how much has my account grown in the last 1 month');
  assert.equal(plainPast('how much will my account grow in one month'), 'how much will my account grow in one month');
  assert.equal(plainPast('did I buy it within 30 days of selling'), 'did I buy it within 30 days of selling');
  assert.equal(plainPast('which fund is better to buy this month'), 'which fund is better to buy this month');
});

test('holidays are the latest one that has come', () => {
  const at = (s) => new Date(timeAt(s.split(' '), 0, NOW).time.from).toDateString();
  assert.equal(at('since thanksgiving'), 'Thu Nov 26 2026');
  assert.equal(at('on black friday'), 'Fri Nov 27 2026');
  assert.equal(at('labor day'), 'Mon Sep 07 2026');
  assert.equal(at('since christmas'), 'Thu Dec 25 2025');
});
