import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook, sameAnswer } from '../../extension/data/calculator.js';
import { changed } from '../../extension/data/calc-altered.js';
import { loadReader, useMatcher } from '../../extension/data/reader.js';
import { readFileSync } from 'node:fs';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const bytes = () => { const b = readFileSync(new URL('../../extension/data/reader.bin', import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const PAIRS = [
  ["how's nvda doing for me", 'what about pltr', 'How much have I made on PLTR?'],
  ['how much dividends did i get in october', 'and September?', 'How much did I get in dividends in September?'],
  ['If AAPL goes up 10% what happens to my account?', 'what about if it falls to 200', 'If AAPL goes to $200 how much do I make?'],
  ['If AAPL goes up 10% what happens to my account?', 'or 25', 'If AAPL goes up 25% what happens to my account?'],
  ['if tesla doubled', 'and if bitcoin did too', 'If TSLA and BTC doubled what is my account worth?'], // as well, not instead
  ['what is my average on schd', 'on voo', 'What is my average cost for VOO?'],
  ['dividends last month', 'this month so far', 'How much did I get in dividends this month?'],
  ['how much are my etfs worth', 'and crypto?', 'How much are my crypto worth?'],
  ['If I put $500 into VOO what happens?', '1000?', 'If I put $1,000 into VOO what happens?'],
];

test('one thing changed in the last question is the whole question, with the matcher or without', async () => {
  for (const on of [false, true]) {
    if (on) assert.equal(await loadReader(async () => bytes()), true); else useMatcher();
    for (const [first, then, means] of PAIRS) {
      const before = calculate(first, book);
      assert.equal(before.status, 'answered', first);
      const r = calculate(then, book, before.memory);
      assert.equal(r.status, 'answered', `${first} >> ${then}`);
      assert.ok(sameAnswer(r, calculate(means, book)), `${first} >> ${then}: ${r.parts[0].headline}`);
    }
  }
  useMatcher();
});

test('no change is made up where more than one is possible, or another word says something', () => {
  for (const [first, then] of [
    ['Is my TSLA worth more than my DIS?', 'and KO?'], // in place of which
    ['if i sell all my KO how much cash would i have', 'and disney'], // as well, or instead
    ['how much is my VOO worth', 'and how much is it'], // nothing new
    ['how much is my VOO worth', 'what did KO pay me'], // another question
    ['how much did I make last week', 'two weeks ago'], // a week, or since a day
    ['how much is my VOO worth', 'if it falls to 200'], // no "what if" before
    ['AAPL?', 'MSFT'], // itself only a piece
  ]) assert.equal(changed(then, first, book), null, `${first} >> ${then}`);
});

test('a button never repeats the question', async () => {
  await loadReader(async () => bytes());
  for (const chain of [['if i sell all my disney how much do i get', 'dividends this year'], ['how much nvda do i have', 'how much am i up'], ['show me my transactions on nvda'], ['what did i sell', 'total'], ['how much moola do I have in KO']]) {
    let memory = null; let r;
    for (const q of chain) { r = calculate(q, book, memory); memory = r.memory; }
    const bare = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
    for (const q of r.suggestions ?? []) assert.notEqual(bare(q), bare(chain.at(-1)), chain.join(' >> '));
  }
  useMatcher();
});

test('"it" with nothing before is nobody’s guess, the matcher’s neither', async () => {
  await loadReader(async () => bytes());
  assert.equal(calculate('how much is it up today', book).status, 'declined');
  useMatcher();
});
