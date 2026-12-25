// Everyday wordings put plainly (calc-said.js), one row for each (calc-each.js),
// and what is offered when a word isn't known (calc-suggest.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { joined, said, withoutChat } from '../../extension/data/calc-said.js';
import { readQuestion } from '../../extension/data/calc-read.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const ask = (q) => calculate(q, book);
const says = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' ');
const answers = (list) => { for (const [q, want] of list) { const r = ask(q); assert.equal(r.status, 'answered', `${q}: ${says(r)}`); assert.match(says(r), want, q); } };

test('the price paid is the average cost, unless a period is named', () => answers([
  ['What was my buy in price on bitcoin', /\$61,400\.00/], ['What is the average price I have purchased Microsoft at', /\$402\.75/], ['QQQM buy price', /\$214\.30/], ['what price did I buy nvidia at', /\$71\.24/],
  ['at what price did I buy microsoft in may', /\$455\.60/], ['what price did i buy nvda at last', /\$178\.40/],
]));

test('a row for each', () => answers([
  ['Dividend income by quarter?', /Q1 2026 \$132\.72, Q2 2026 \$142\.19, Q3 2026 \$138\.41, Q4 2026 \(so far\) \$131\.43/], ['average cost for each position', /VOO \$455\.10/], ['my dividend history for Microsoft', /5 dividends .*\$48\.55/],
  ["Apple's earnings, before or after Microsoft's?", /^After: MSFT/], ['Is Apple a bigger part of VOO or of QQQM?', /7\.3% of QQQM .* 5\.9% of VOO/], ['how old is this info', /Dec 16, 2026 at 3:00/],
]));

test('idioms and other names for things', () => answers([
  ["How's Realty Income treating me", /^O is/], ['how much did nvidia take from me today', /−\$233\.39/], ['the biggest disappointment', /^DIS/], ['how much is my depot worth', /\$58,951\.90/], ['Coke stock, what did I give for it', /\$2,650\.50/],
  ['SCHD vs VOO, which made me more money', /^VOO has done better/], ['how much i got in stocks not etfs', /\$31,662\.95/], ['money in robinhood right now', /\$58,951\.90/], ['how much from schd so far in 2026', /\$111\.82/],
  ['How many shares of NVDA do I have, need 100 for covered calls', /52 shares/], ["Thanks! I'm not good with this. How much cash do I have?", /\$1,318\.55/], ['How much of my money is in that bitcoin nonsense', /BTC/],
  ['What percent of my portfolio is in NVDA, including what VOO and QQQM hold?', /19\.0%/], ['which stocks have at least doubled', /NVDA .* PLTR/],
]));

test('wordings that must stay as they are', () => {
  for (const q of ['how much did i have on dec 1', 'how much would i have if i sold tesla', 'whats in here', 'how much did NVDA cost me', 'if i have 800 dollars how many apple shares can i buy', 'which of my stocks have doubled']) assert.equal(said(q), q);
  assert.equal(withoutChat('how much is it, 5 shares?'), null);
  assert.equal(joined('If NVDA drops, how much do I lose', (t) => readQuestion(t, book)), null);
});

test('no button drops an exclusion, an inclusion, a condition or a comparison', () => {
  for (const [q, not] of [
    ['How much do I have in blorp including tesla', /including/], ['Do I have any open orders?', /orders/], ['Which of my holdings has been the biggest snafu', /biggest\?/], ['the best frobnication is what?', /./], ['dividends unless blorp from KO', /./], ['how much more blorp than apple do i have', /./],
  ]) for (const s of ask(q).suggestions ?? []) assert.doesNotMatch(s, not, q);
  // A word that isn't known is what is asked about, not one to leave out.
  for (const q of ['how much commission did i pay on my last trade', 'nvidia book value', 'what did i spend at the grocery store yesterday']) assert.equal(ask(q).status, 'declined', q);
});
