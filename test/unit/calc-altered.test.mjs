import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook, sameAnswer } from '../../extension/data/calculator.js';
import { changed } from '../../extension/data/calc-altered.js';
import { against, loadReader, useMatcher } from '../../extension/data/reader.js';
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

const talk = (...turns) => { let memory = null; let r; for (const q of turns) { r = calculate(q, book, memory); memory = r.memory; } return r; };

test('one holding swapped for another in a comparison, a period told from the last, and an amount taken from the cash', async () => {
  await loadReader(async () => bytes());
  assert.ok(sameAnswer(talk('Which did better for me, NVDA or MSFT?', 'Swap MSFT for AAPL'), calculate('Which did better for me, NVDA or AAPL?', book)));
  assert.ok(sameAnswer(talk('What dividends did I get this month?', 'And the month before that?'), calculate('How much did I get in dividends last month?', book)));
  assert.match(talk('how many days of dividends is $300', 'what if i just use the cash whats left').parts[0].headline, /\$1,018\.55 in cash/);
  // After one holding by itself a swap may be a trade.
  assert.match(talk('How much is KO worth?', 'switch my VOO to NVDA').parts[0].headline, /^Selling/);
  useMatcher();
});

test('what may mean two things after the last question is offered, not picked', async () => {
  await loadReader(async () => bytes());
  const fifteen = talk('If I withdraw $10,000 what is my account worth?', 'Fifteen');
  assert.equal(fifteen.status, 'declined');
  assert.ok(fifteen.suggestions.some((q) => /15,000/.test(q)), fifteen.suggestions.join(' / '));
  assert.equal(talk('nvda today', 'ugh. everything but nvda?').status, 'declined');
  // A question of its own is still answered on its own.
  assert.match(talk('how much did i make this month', 'how much cash do I have').parts[0].headline, /\$1,318\.55 in cash/);
  useMatcher();
});

test('a plain question that says the contrary is not what was meant', () => {
  for (const [text, plain] of [
    ["if I close this house I'm putting in 5k. where does that leave the account", 'If I withdraw $5,000 what is my account worth?'],
    ['how much did 1 pltr share cost me', 'How much are 1 shares of PLTR?'],
    ['What is everything worth if it were all sold today?', 'How much would everything I sold be worth now?'],
    ['give me tomorrows winners', 'Which holdings are up today?'],
  ]) assert.ok(against(text, plain), text);
  for (const [text, plain] of [
    ['if i take out 5k what is left', 'If I withdraw $5,000 what is my account worth?'],
    ['what would my tesla be worth if i hadnt sold', 'How much would the TSLA I sold be worth now?'],
    ['how much are 3 shares of voo', 'How much are 3 shares of VOO?'],
  ]) assert.equal(against(text, plain), null, text);
});

test('a pressed button leaves what its question asked by itself leaves', async () => {
  await loadReader(async () => bytes());
  const first = calculate('How much is my KO worth?', book);
  const offered = calculate('How many did I buy this year?', book, first.memory);
  assert.equal(offered.status, 'declined');
  for (const q of offered.suggestions) {
    const pressed = calculate(q, book, offered.memory); const typed = calculate(q, book);
    assert.ok(sameAnswer(pressed, typed), q);
    for (const k of ['text', 'sym', 'topic', 'intent', 'answered']) assert.deepEqual(pressed.memory[k], typed.memory[k], `${q}: ${k}`);
    assert.ok(!pressed.memory.missed && !pressed.memory.lost && !pressed.memory.offered, q);
  }
  useMatcher();
});

test('a word that points at what the last answer named is put in full, and said', async () => {
  await loadReader(async () => bytes());
  for (const [first, then, means] of [
    ['what is my biggest holding', 'how much of it do i have', 'How many shares of VOO do I have?'],
    ['what is my biggest holding', 'it is what percent of my portfolio ?', 'What percent of my account is VOO?'],
    ['what is my biggest holding', 'is it losing money', 'How much have I made on VOO?'],
    ['What was my best day?', 'What drove it?', 'What moved my account on November 7?'],
    ['what was my last buy', 'how much am i up on it', 'Is my last NVDA buy up?'],
    ['When did I last buy SCHD?', 'is it up since then', 'Is my last SCHD buy up?'],
  ]) {
    const r = talk(first, then);
    assert.equal(r.status, 'answered', `${first} >> ${then}`);
    assert.ok(sameAnswer(r, calculate(means, book)), `${first} >> ${then}: ${r.parts[0].headline}`);
    assert.ok(r.readAs, `${then}: what it was taken for is said`);
  }
  useMatcher();
});

test('a pointing word that the reading leaves unused is offered, and a remark is no question', async () => {
  await loadReader(async () => bytes());
  // Yesterday against today, and not today alone.
  assert.match(talk('how am i doing today', 'was yesterday better').parts[0].headline, /^Yes\. Yesterday .* against today/);
  assert.match(talk('how am i doing today', 'was yesterday worse').parts[0].headline, /^No\. Yesterday /);
  assert.notEqual(talk('how is nvda doing today', 'was yesterday better').status, 'answered');
  const whole = talk('price of QQQM', 'whole position up or down');
  assert.equal(whole.status, 'declined');
  assert.ok(whole.suggestions.some((q) => /QQQM/.test(q)), whole.suggestions.join(' / '));
  for (const remark of ['yay', 'nice', 'oh wow', 'lol ok']) {
    const r = talk('how am i doing today', remark);
    assert.equal(r.status, 'declined', remark);
    assert.ok(!r.suggestions?.length, remark);
  }
  // It leaves what was spoken of as it was.
  assert.match(talk('how much is my KO worth', 'nice', 'and DIS?').parts[0].headline, /DIS/);
  useMatcher();
});

test('a statement about something else is not answered from the day or the sum in it', async () => {
  await loadReader(async () => bytes());
  const remarks = ['got my hair done today', 'paid 60 for gas this morning', 'my boss was down today', 'my kid turned 12 yesterday', 'we moved house in october', 'spent 200 on groceries this week', 'my husband lost 10 pounds this month', 'up since 5 this morning', 'bought a sofa for 800 last month', 'worked 12 hours today'];
  for (const q of remarks) for (const r of [calculate(q, book), talk('how is nvda doing', q)]) assert.notEqual(r.status, 'answered', q);
  assert.match(talk('how is nvda doing', 'got my hair done today', 'and yesterday').parts[0].headline, /NVDA/);
  for (const q of ['today?', 'down today', 'up today', 'lost today', 'red today', 'my account was down today', 'so today was bad?', 'cash?', 'made today?']) assert.equal(calculate(q, book).status, 'answered', q);
  assert.match(calculate("who's my MVP", book).parts[0].headline, /^NVDA made you the most/);
  useMatcher();
});
