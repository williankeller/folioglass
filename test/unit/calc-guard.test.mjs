// The last look at an answer (calc-guard.js), what isn't in the account at all
// (calc-refuse.js), and buttons that always lead to an answer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { asksFor, misses } from '../../extension/data/calc-guard.js';
import { isMeant, wants } from '../../extension/data/calc-refuse.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const ask = (q, memory = null) => calculate(q, book, memory);
const says = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' ');
const answers = (list) => { for (const [q, want] of list) { const r = ask(q); assert.equal(r.status, 'answered', `${q}: ${says(r)}`); assert.match(says(r), want, q); } };
const declines = (list, why) => { for (const q of list) { const r = ask(q); assert.equal(r.status, 'declined', `${q}: ${says(r)}`); assert.match(says(r), why, q); } };
const then = (first, q, want) => { const r = ask(q, ask(first).memory); assert.equal(r.status, 'answered', `${first} >> ${q}: ${says(r)}`); assert.match(says(r), want, `${first} >> ${q}`); };

test('what kind of thing a question asks for', () => {
  for (const [q, ...kinds] of [
    ['how much of my account would it be', 'share'], ['what percent of my portfolio is cash', 'share'], ['what percent am i up', 'percent'], ['when did i buy apple', 'date'], ['how many dividend payments did i get', 'count'],
    ['which stock is up the most', 'name'], ['how much cash would i end up with', 'cash'], ['how much is apple worth'],
  ]) assert.deepEqual([...asksFor(q)], kinds, q);
});

test('an answer of another kind, or without a condition of the question, is not one', () => {
  const r = (headline, readAs) => ({ status: 'answered', readAs, parts: [{ status: 'answered', headline, values: [] }] });
  assert.equal(misses('how much of my account would voo be', r('You’d gain $14,697.60 (+24.9%).'), null, book), 'share');
  assert.equal(misses('how much of my account would voo be', r('VOO would be 39.9% of your portfolio.'), null, book), null);
  assert.equal(misses('when did i buy apple', r('You bought 2 AAPL for $500.00.'), null, book), 'date');
  assert.equal(misses('when will i have 100k at 7%', r('You’d get there in about 7.8 years.'), null, book), null);
  assert.equal(misses('my gain leaving out nvidia', r('You’re up $16,682.02.', 'How much have I made in total?'), null, book), 'without');
  assert.equal(misses('how did it do since november 20', r('You’re down $331.74.', 'How did my account do today?'), null, book), 'since');
  assert.equal(misses('my last 7 buys', r('You bought 4 NVDA.', 'What did I last buy?'), null, book), 'a number');
  // "Since I bought" and "plus or minus" are no conditions.
  assert.equal(misses('how much is it up since i got it', r('You’re up $657.80.', 'How much have I made on PLTR?'), null, book), null);
  assert.equal(misses('is it plus or minus', r('You’re down $136.50.', 'How much have I made on O?'), null, book), null);
});

test('another account, companies, orders and terms are not in the data', () => {
  declines(["what's in my fidelity account", 'show me my coinbase balance', 'how much is in my 401k', 'whats my visa balance', 'total across all my accounts'], /only see your Robinhood/);
  declines(['our combined net worth', 'my son has 5 nvidia, what did he gain'], /not someone else’s/);
  declines(['any pending orders', 'did my limit order fill'], /don’t see open orders/);
  declines(['cancel my last order', 'place a limit order on nvda at 150', 'set a stop loss at 150 on nvda'], /can’t place, change or cancel/);
  declines(['what did nvidia earn last quarter', 'does nvidia hold any voo', "what's nvidia's revenue"], /as a company/);
  declines(['what is an etf', 'what are dividends exactly'], /don’t explain terms/);
  declines(['will nvidia bounce back', 'is there going to be a crash soon'], /don’t forecast/);
  // The same words about what is in the account.
  answers([['how much vanguard etf do i have', /VOO/], ['my robinhood account value', /\$58,951\.90/], ['what are my dividends', /\$544\.75/], ['what does voo hold', /^The largest holdings/], ['stop loss at 150 on nvda how much do i keep', /\$/], ['dividends in the next 90 days', /\$/]]);
});

test('an order or a choice still gets its sums, and is told what this can’t do', () => {
  answers([
    ['SELL ALL MY DISNEY NOW', /^I can’t trade for you.*\$1,006\.20/], ['please buy 5 apple', /^I can’t trade for you.*\$1,356\.50/], ['hold or dump Realty Income', /^That choice is yours.*\$1,719\.00/],
    ['sell 2 tesla', /^Selling 2 TSLA/], ['what should i trim to hit my targets', /^Stocks are/],
  ]);
  assert.match(ask('sell 2 tesla').parts[0].notes[0], /can’t trade/);
  for (const q of ['how much do i get if i sell apple', 'sell history', 'nvda up since my last buy', 'put my holdings in order']) assert.equal(wants(q), null, q);
  assert.equal(wants('can you sell my apple'), 'order');
  assert.ok(isMeant('sell it now') && !isMeant('sell 2 tesla'));
});

test('part of a month, and from one day to another', () => {
  answers([
    ['how did voo do since mid november', /since Nov 15, 2026/], ['what did i buy in early december', /Dec 1, 2026 to Dec 10, 2026/], ['how did apple do in mid december', /Dec 11, 2026/], ['trades since mid-october', /since Oct 15, 2026/],
    ['how is nvidia since early december', /since the start of December 2026/], ['Between November 15 and December 15, how did the account change?', /\$3,193\.26/],
    ['how did my account do from the start of Nov 30 to Dec 6', /\$413\.16/],
  ]);
  declines(['how is nvidia since late november'], /could start on different days/);
});

test('both halves of a question, and only what each asks', () => {
  answers([
    ['What did I sell the Teslas for, and what are they at now?', /\$884\.20.*\$481\.20/], ['When did I buy Microsoft this year and what did I pay?', /May 15, 2026.*\$911\.20/], ['when did i sell tesla and how much did i get', /Oct 19, 2026.*\$884\.20/],
    ['What was the last thing I bought and is it up?', /Dec 10, 2026.*\$32\.40/], ['the last thing i sold and did i make money on it', /\$327\.75.*\$116\.85/],
  ]);
  assert.doesNotMatch(says(ask('When did I buy Microsoft this year and what did I pay?')), /4,430/);
});

test('a share, the cash there would be, a fund that isn’t a stock, and the S&P 500 by another fund', () => answers([
  ['if apple triples what share of my account would that be', /30\.7%/], ['suppose bitcoin doubles, how much of my portfolio would crypto be', /11\.8%/], ['if i dump nvidia how much cash will i be sitting on', /\$11,016\.55 in cash/],
  ['which stock pays me the most dividends', /VOO is a fund\. Of your individual stocks: KO/], ['am i beating SPY this month', /VOO is \+2\.3%.*stands in for SPY/], ['nvda vs ivv this month', /stands in for IVV/],
  ['if I sell all my Disney what is my gain', /a loss of \$327\.60/],
]));

test('a follow-up keeps what was asked before it', () => {
  then('how many dividends this year', 'which was the biggest', /\$41\.28 from VOO/);
  then('am I ahead or behind?', 'By how much if you forget Nvidia?', /\$10,688\.50/);
  then('which holding is up the most this month', 'and which is down', /NVDA/);
  then('how did i do last week', 'and the week before', /\$413\.16/);
});

test('every button leads to an answer, with the memory the panel will have', () => {
  let n = 0;
  for (const talk of [['how much moola do i have in nvda'], ['how much does nvidia make'], ['any pending orders'], ['if i sold all my funds, what would be left'], ['how is apple doing', 'how much would that be with the other one'], ['how much is my account worth', 'any blorp dividends in the past few weeks']]) {
    let memory = null; let r;
    for (const q of talk) { r = ask(q, memory); memory = r.memory; }
    for (const b of r.suggestions ?? []) { n++; const x = ask(b, memory); assert.notEqual(x.status, 'declined', `${talk.join(' >> ')} [${b}]: ${says(x)}`); }
  }
  assert.ok(n >= 4, String(n));
});
