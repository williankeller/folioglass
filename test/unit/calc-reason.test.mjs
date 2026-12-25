// Why a question has no answer, said for that question (calc-reason.js), and
// the one question that is only half answerable: how much cash can be taken out.

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const because = (list) => { for (const [q, want] of list) { const r = calculate(q, book); assert.equal(r.status, 'declined', q); assert.match(r.parts[0].reason, want, q); assert.ok(!r.parts[0].suggestions?.length || r.memory.offered.length, q); } };

test('cash that can be taken out: the cash, and that the rest isn’t known', () => {
  for (const q of ['how much cash can I take out', 'How much can I withdraw?', 'how much could i take out without touching my shares', 'How much could I spend without selling anything?', "what's the most i can withdraw today"]) {
    const r = calculate(q, book);
    assert.equal(r.status, 'partial', q);
    assert.equal(r.parts[0].headline, 'You have $1,318.55 in cash.');
    assert.match(r.parts[0].notes[0], /buying power Robinhood shows/);
    assert.match(r.parts[1].reason, /can’t see how much of it Robinhood lets you withdraw today.*Transfers/);
  }
  assert.match(calculate('can i withdraw 5000 without selling anything', book).parts[0].headline, /^No/);
  assert.match(calculate('how much did i withdraw', book).parts[0].headline, /\$300\.00/);
});

test('the reason fits the subject', () => because([
  ['whats the weather', /isn’t something I can look up/], ['what is my salary', /Pay, bills and spending elsewhere/], ['what is my interest rate', /don’t see the interest rate/], ['export this to csv', /can’t do that/],
  ['How do I change my password on here?', /Only Robinhood can tell you/], ['Is my cash safe with Robinhood banking?', /protects accounts/], ['i deposited cash but it isnt showing up in my account', /still on its way/],
  ['when can i retire', /much more than this account/], ['best stonks to buy rn', /don’t give advice/], ['gme to the moon?', /don’t forecast/], ['how does my account compare to other people my age', /not what other people have/],
  ['Which of these dividends are qualified?', /taxes/], ['Correlation between BTC and NVDA in my account?', /don’t work out statistics/], ['cuanto dinero tengo', /only read English/], ['how much is it in zloty', /no exchange rates/],
  ['Who is the CEO of Palantir?', /what a company does/], ['Is the DOW up or down?', /don’t look up index levels/], ['How can I assess if my returns were decent?', /don’t explain terms or methods/], ['aight bet ty', /no question about your account/],
  ["If I'd put everything into VOO on Nov 6 instead would I have more now", /only have prices from the days I saved/],
]));

test('what was understood is said, and what to add', () => because([
  ['How much more bitcoin to get to 5% crypto?', /^I picked out BTC, your crypto and 5%/], ['what is the price of revient of my Coca-Cola', /“revient”.*Try it in other words/],
]));

test('a reason that names what is missing stays', () => because([
  ['how much tax do i owe', /tax lots/], ['how much do i have in tech', /which sector/], ['how much is amazon stock', /don’t hold AMZN/], ['Is my portfolio beating the S&P?', /Over what time/],
]));
