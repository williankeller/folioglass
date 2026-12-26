// Growth arithmetic: the rate and the time come from the question. Worked by
// hand from the made-up account: account 58,951.90, cash 1,318.55, NVDA
// 9,698.00, VOO 14,697.60, ETFs 22,263.90. "7% a year" paid into monthly grows
// 1.07 ^ (1/12) − 1 a month, so a lump sum and deposits agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tapping } from '../fixtures/tap.mjs';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { V } from '../fixtures/ask-variants.mjs';

const book = makeBook(V.default());
const ask = (q, memory = null) => tapping(q, book, memory);
const shown = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' | ');
const answers = (rows) => {
  for (const [q, values, re] of rows) {
    const r = ask(q);
    assert.equal(r.status, 'answered', `${q} -> ${shown(r)}`);
    for (const v of [values].flat()) assert.ok(r.parts.some((p) => p.values.some((x) => Math.abs(x.v - v) < 0.006)), `${q}: wanted ${v}, got ${JSON.stringify(r.parts[0].values)}`);
    if (re) assert.match(shown(r), re, q);
  }
};
const declines = (list, re) => { for (const q of list) { const r = ask(q); assert.equal(r.status, 'declined', `${q} -> ${shown(r)}`); if (re) assert.match(shown(r), re, q); } };

test('a sum growing at the rate given', () => {
  answers([
    ['if my account grows 7% a year for 10 years', [115967.31, 57015.41], /^At 7% a year/], // 58,951.90 x 1.07^10
    ['what will my account be worth in 10 years at 7%', 115967.31],
    ['with 7% each year how much in 10 years', 115967.31],
    ['my btc if it does 100% a year for 3 years', 29652], // 3,706.50 x 8
    ['invest 10000 at 5% for 3 years', 11576.25], // x 1.157625
    ['what will $5000 be in 1 year at 6%', 5300],
    ['if nvda falls 5% a year for 2 years', 8752.45], // 9,698 x 0.9025
    ['if voo grows 50% in 5 years', 22046.4, /\+50% in all/], // one rise of 50%, not 50% each year
    ['what would my cash earn at 4%', 52.74],
    ['if my account grows 1% a month for 12 months', 66428.48], // x 1.01^12 = 1.126825
  ]);
  const r = ask('if my account grows 7% a year for 10 years').parts[0];
  assert.match(r.notes.join(' '), /not a forecast/);
});

test('regular deposits and withdrawals', () => {
  answers([
    ['500/mo 8% 10 yr', [90062.14, 60000]],
    ['starting from zero, 500 a month at 8% for 10 years', 90062.14, /of which you put in \$60,000\.00\.$/],
    ['dca 50 a week into btc for a year how much would i put in', 2600], // 52 x 50: no rate needed
    ['required monthly contribution to reach 250k in 10 years at 7%', 783.58],
    ['if i take 1000 a month how long will it last at 5% a year', 67],
    ['how long to reach 1 million if i add 1000 a month at 8%', 263],
    ['If I withdraw 4% a year how much is that', [2358.08, 196.51]],
  ]);
});

test('the time or the rate a goal needs', () => {
  answers([
    ['years to double at 7%', 10.244768, /about 10\.2 years/],
    ['when will i hit 100k at 7% a year', Math.log(100000 / 58951.9) / Math.log(1.07)],
    ['what return do I need to hit 100k in 5 years with no deposits', ((100000 / 58951.9) ** 0.2 - 1) * 100],
    ['at 7% will i have 100k in 10 years', 115967.31, /^Nothing more is needed/],
  ]);
});

test('no rate, no answer: it asks for one and says what can be known', () => {
  declines(['how much will i have in 5 years', 'what will nvda be worth in 10 years', '100k when', 'how long until i have a million'], /Give me a yearly rate/);
  declines(['if i put in 100 a month for 10 years how much will i have'], /\$12,000\.00 of your own money.*Give me a yearly rate/);
  declines(['if my account grows 7% a year', 'if i invest 500 a month at 7%'], /For how long/);
});

test('sentences that only look like growth', () => {
  declines(['is 7% a year good', 'am i up 7% a year', 'dividends in 5 years', 'will nvda reach 200 in 2 years', 'should i invest 500 a month for 10 years', "if my account doesn't grow 7% a year for 10 years", 'if i had invested 500 a month for 10 years', 'yield 4% a year on my cash', 'if inflation is 3% for 10 years', 'my account 5 days ago']);
  answers([['if nvda goes up 10%', 969.8], ['how much is 10% of my account', 5895.19]]);
  // "That" is the sum, not the holding asked about before.
  assert.match(shown(ask('if i withdraw 4% a year how much is that', { sym: 'SCHD' })), /your account/);
  assert.match(shown(ask('if it grows 10% a year for 5 years', { sym: 'NVDA' })), /your NVDA/);
});

test('a "#1" in a question is no number from the question', () => { assert.ok(ask('#1 position by size').status); });
