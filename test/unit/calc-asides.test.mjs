// What a second blind test showed: pay dates the dividend calendar doesn't use,
// the part of a question that asks, small talk, and words that say nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { smallTalk } from '../../extension/data/calc-refuse.js';
import { dividendCalendar } from '../../extension/data/dividends.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const acc = makeAccount(NOW);
const book = makeBook(acc);
const ask = (q, m = null, b = book) => calculate(q, b, m);
const says = (q, b = book) => ask(q, null, b).parts.map((p) => p.headline ?? p.reason).join(' ');

test('Ask counts dividends as the app’s calendar does, and says a pay date from the page that differs', () => {
  const end = new Date(2027, 0, 1).getTime();
  const due = dividendCalendar(acc.details.holdings, acc.details.income.pending, NOW).entries.filter((e) => e.date < end);
  const sum = due.reduce((n, e) => n + e.amount, 0);
  const text = says('What is still to come this month?');
  // What is still to come leads, and what came already follows.
  assert.match(text, new RegExp(`^About \\$${sum.toFixed(2).replace('.', '\\.')} in dividends is still to come this month`));
  assert.ok(text.indexOf('still to come') < text.indexOf('already received'));
  assert.match(text, /other pay dates: VOO Dec 25, 2026 and NVDA Dec 26, 2026/);
  assert.match(says('When is my next VOO dividend?'), /around Mar 8, 2027 \(an estimate\)\. Robinhood’s page of VOO gives another pay date: Dec 25, 2026/);
  assert.match(ask('When is my next VOO dividend?').parts[0].notes.join(' '), /calendar in Folioglass goes by past payments/);
  // KO's date on the page is the confirmed one: nothing to add.
  assert.doesNotMatch(says('When is my next KO dividend?'), /page/);
  // Without dates on the pages, nothing is said of them.
  const bare = makeAccount(NOW); for (const h of Object.values(bare.details.holdings)) h.payDate = null;
  assert.doesNotMatch(says('What is still to come this month?', makeBook(bare)), /pay date/);
});

test('the part of a "what if" that asks is answered, or nothing is', () => {
  // 42 of 52 NVDA left, the sale's money stays in the account.
  const share = (42 * 186.5) / acc.snap.accountValue * 100;
  assert.match(says('if I sell 10 shares of NVDA, how is its weight changed?'), new RegExp(`${share.toFixed(1)}% of your portfolio`));
  assert.doesNotMatch(says('Largest position relative to total equity excluding cash?'), /Without VOO/);
  assert.match(says('how much money nvidia give me'), /up \$5,993\.52/);
  assert.doesNotMatch(says('if i sell voo how many shares'), /^Selling all/);
  const both = ask('What is my account balance, and how has it changed since last month?');
  assert.deepEqual(both.parts.map((p) => p.id), ['account-value', 'account-change']);
});

test('what History has isn’t refused for want of snapshots', () => {
  const q3 = acc.details.activity.filter((a) => a.kind === 'dividend' && a.symbol === 'O' && a.date >= new Date(2026, 6, 1) && a.date < new Date(2026, 9, 1)).reduce((n, a) => n + a.amount, 0);
  assert.match(says('How much from Realty Income in Q3?'), new RegExp(`\\$${q3.toFixed(2).replace('.', '\\.')}`));
  const first = ask('dividends this year');
  assert.match(ask('Which quarter this year was the best?', first.memory).parts[0].headline, /^Q2 2026 paid you the most in dividends/);
  const none = makeAccount(NOW); none.records = [];
  assert.match(says('How many shares of NVDA did I have in September?', makeBook(none)), /48/);
});

test('not advice, and not a trade either', () => {
  assert.match(says('flex my best stock'), /NVDA made you the most/);
  assert.match(says('How much Realty Income should I own to get 100 dollars a month'), /^\$100\.00 a month takes/);
  assert.match(says('best stock to buy'), /choice I leave to you/);
  assert.match(says('You can sell tesla for me?'), /^I can’t trade for you/);
});

test('small talk gets a short line and no buttons; a question never does', () => {
  for (const q of ['ok dont worry', 'thank you darling', 'Thank you, that helps', 'damn', 'yay', 'Lord is good', 'kk', 'kinda tiny lol', 'ok good night', 'hi']) {
    const r = ask(q);
    assert.equal(r.status, 'declined', q); assert.equal((r.suggestions ?? []).length, 0, q); assert.match(r.parts[0].reason, /^(?:Got it|You’re welcome|Bye|Hello)/, q);
  }
  for (const q of ['is that good', 'what now', 'yes', 'no', 'sure', 'how was my day', 'ok and tesla', 'great, how much is that', 'nice, my cash?', 'today', 'thanks, and voo']) assert.equal(smallTalk(q), null, q);
  // What was asked before it still stands.
  const first = ask('how much is my KO worth');
  assert.equal(ask('thanks', first.memory).memory?.sym, 'KO');
});

test('a word that says nothing is left out, one that matters is not', () => {
  assert.match(says('interesting, how much is my KO worth'), /45 shares of KO/);
  assert.match(says('Give me the bottom line on this account.'), /worth \$58,951\.90/);
  assert.match(says('wedding is in june and we need 15k'), /\$1,318\.55 in cash.*\$13,681\.45/);
  for (const q of ['how much is my house worth', 'how much is my KO worth unless it splits', 'roughly half my KO sold how much', 'i need 500 a month in dividends']) assert.equal(ask(q).status === 'answered' && /58,951\.90/.test(says(q)), false, q);
});
