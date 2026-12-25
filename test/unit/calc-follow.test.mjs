// Follow-ups that go on from the last sum, list, trade, dividend or fund
// (calc-follow.js), sums on the last answers (calc-last.js), and which of them
// are answered and which only offered (calc-kinds.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const talk = (chain) => { let memory = null; let r; for (const q of chain.split(' >> ')) { r = calculate(q, book, memory); memory = r.memory; } return r; };
const says = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' ');
const answers = (list) => { for (const [chain, want] of list) { const r = talk(chain); assert.equal(r.status, 'answered', `${chain}: ${says(r)}`); assert.match(says(r), want, chain); } };
const offers = (list) => { for (const [chain, want] of list) { const r = talk(chain); assert.equal(r.status, 'declined', chain); if (want) assert.match(r.suggestions.join(' / '), want, chain); } };

test('which one, when, how many, after money in and out, trades and dividends', () => answers([
  ['deposits this year >> and which one was the biggest', /\$2,000\.00, on Apr 10, 2026/], ['deposits this year >> which one was the biggest >> when was that', /Apr 10, 2026/],
  ['how much did i withdraw this year >> when was that', /Jul 17, 2026 \$300\.00/], ['deposits this year >> how many were there', /^8 deposits/], ["deposits this year >> what's the average", /\$968\.75/],
  ['dividends this year >> who paid the most', /^VOO/], ['dividends this year >> by quarter?', /Q1 2026 \$132\.72/], ['dividends this year >> how does that split by company', /^9 holdings paid you/],
  ['last buy >> and before that', /last 2 buys/], ['last dividend >> the one before', /last 2 dividend payments/], ['when is my next dividend >> who is it from', /from O: \$8\.10/],
  ['how much did i withdraw this year >> the biggest deposit', /\$2,000\.00/],
]));

test('one holding, asked about further', () => answers([
  ['how much is tesla >> what did i pay >> so am i up', /\+\$844\.00|up \$844\.00/], ['how much is tesla >> if i sell 2 of them', /\$962\.40/], ['worst stock >> how much have i lost on it', /down \$327\.60 .* on DIS/],
  ['how much is my schd worth >> what does it pay a year', /\$114\.14 a year/], ['do i own microsoft >> when do they report', /Jan 19, 2027/], ['what did i pay for disney >> what price do i need to break even', /\$148\.20/],
  ['how is qqqm doing >> how much nvidia is inside it', /9\.0% of QQQM/], ['nvidia and apple this month >> since i bought them', /NVDA/], ['msft worth >> what percentage of my stocks is it', /16\.8%/],
]));

test('several, together and each', () => answers([
  ['biggest holding >> second biggest >> what are they together', /together \$24,395\.60/], ['which holdings are down >> how much together', /−14\.6%/], ['what are my losers >> what are they worth', /together \$2,725\.20/],
  ['apple and tesla together >> cost of both', /\$6,674\.80/], ['top 3 holdings >> bottom 3', /^Your smallest 3/], ['my winners >> and the losers', /^2 holdings are down/],
]));

test('sums on the last answers', () => answers([
  ["what's my account worth >> half of that", /\$29,475\.95/], ["nvda price >> what's 52 times that", /\$9,698\.00/], ['how much do i get in dividends a year >> per month', /\$47\.92 a month/],
  ['interest this year >> lending this year >> together', /\$12\.00/], ['nvidia worth >> cost >> difference', /\$5,993\.52/], ['my winners >> my losers >> net', /\$16,682\.02/],
  ['what was my account worth on dec 1 >> and now >> difference', /\$1,360\.37/],
]));

test('sums only on figures that go together', () => {
  // A price and a sum of dividends, or a figure from two questions back, are nothing to add up.
  for (const c of ['nvda price >> dividends this year >> together', 'nvidia worth >> cost >> how much interest did i get this year >> difference']) assert.notEqual(talk(c).parts[0].id, 'on-last', c);
});

test('after a what-if: with it, and not without', () => answers([
  ['if everything goes up 5% >> how much is my account worth', /\$61,833\.57/], ['if i add 5000 >> what percent is cash', /\$6,318\.55/], ['if i sell my microsoft >> how much cash would that leave', /\$6,644\.75/],
  ['what if tesla doubles >> what if it halves', /TSLA −50%/], ['if i sell all my tesla >> only half', /2\.5 TSLA/], ['what if i sell all my tesla >> and put it in schd', /buys 87\.65/],
  ['if i buy 5 coke >> what would my average be', /\$60\.03/], ['if coke goes to 80 >> what would mine be worth', /\$3,600\.00/],
]));

test('a question that got no answer does not break the next one', () => {
  // The question before it still stands, and what goes on from a guess is offered.
  answers([['how much is my apple worth >> thanks >> what did i pay for it', /\$5,112\.80/], ['deposits this year >> in march?', /nothing in March 2026/]]);
  offers([['how much is my apple worth >> what about the blue one >> what did i pay for it', /AAPL/]]);
});

test('only offered: what could mean two things', () => offers([
  ['how much is my o position >> worth it?'], ['how much is apple of my stocks >> and microsoft'], ['how much is nvidia worth >> how much am i up', /NVDA.*overall/], ['schd price a month ago >> so all of it'],
]));
