// Questions with several parts, and questions that lean on the one before. The
// numbers are the made-up account's, worked out by scripts/ask-oracle.mjs or by
// hand: 52 NVDA at $186.50 is $9,698.00, 45 KO at $70.15 is $3,156.75.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook, CALCULATIONS, SENSITIVE } from '../../extension/data/calculator.js';
import { tapping } from '../fixtures/tap.mjs';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const say = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' | ');
/** values: one list per part. */
function parts(q, values, memory = null) {
  const r = tapping(q, book, memory);
  assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
  assert.equal(r.parts.length, values.length, `${q}: ${say(r)}`);
  values.forEach((vs, i) => { for (const v of [vs].flat()) assert.ok(r.parts[i].values.some((x) => Math.abs(x.v - v) < 0.006), `${q}, part ${i + 1}: wanted ${v}, got ${say(r)}`); });
  return r;
}

test('no part is dropped', () => {
  parts('whats my balance, and am I up this month?', [58951.9, 1074.89]);
  parts('whats my balance? how much cash? dividends this year?', [58951.9, 1318.55, 544.75]);
  parts('last trade? and last deposit?', [713.6, 750]);
  parts('last dividend and last trade', [41.28, 713.6]);
  parts('how much did I deposit this month and is my account up', [750, 16682.02]);
  // One answer with all of it stays one answer.
  parts('What did I pay for Tesla on average, and how much am I up on it?', [[312.4, 844]]);
  parts('how much NVDA do I have and how much is it up', [[9698, 5993.52]]);
  parts('when is my next dividend and how much', [8.1]);
  parts('am I beating the market this month and by how much', [-0.44]);
});

test('what a part leaves out comes from the part before', () => {
  parts('how much KO do I have and when does it pay', [3156.75, 22.95]);
  parts('dividends last month and this month', [74.78, 41.8]);
  parts('dividends last month? what about this month?', [74.78, 41.8]);
  assert.match(say(parts('how\'s apple? and its dividend?', [2483.6, 28.46])), /AAPL paid you/);
  // The same month for both.
  const r = calculate('how much did I make last month and how much did I deposit', book);
  assert.equal(r.status, 'partial'); // no snapshot from before Nov 6
  assert.match(say(r), /only start Nov 6, 2026.*You deposited \$500\.00 last month/);
});

test('a part that can’t be answered is said so', () => {
  const r = calculate('whats my balance and whats the weather', book);
  assert.equal(r.status, 'partial');
  assert.match(say(r), /worth \$58,951\.90\. \| \(I don’t know what to do with “weather”/);
  // "It" can't be found in a part that failed.
  assert.equal(calculate('how much is it worth and what did i pay for nvda', book).status, 'partial');
});

test('an "if" holds for the parts after it', () => {
  // 20% of 9,698 is 1,939.60; 58,951.90 less that is 57,012.30.
  for (const q of ['if nvda drops 20% whats my account worth and how much would i lose', 'if nvda drops 20% how much would i lose? whats my account worth then?']) {
    const r = calculate(q, book);
    assert.ok(!/16,682|worth \$58,951\.90/.test(say(r)), `${q}: ${say(r)}`);
    assert.match(say(r), /57,012\.30/, q);
  }
  // A dividend date doesn't depend on it.
  parts('if nvda drops 20% how much do i lose, and when is my next dividend?', [1939.6, 8.1].map((v, i) => (i ? v : -v)));
  assert.equal(calculate('nvda fell 10%, how much did i lose', book).status, 'declined');
});

test('follow-ups lean on the answer before', () => {
  const after = (q, first) => parts(q[0], [q[1]], calculate(first, book).memory);
  after(['what about microsoft', 5326.2], 'how much is my apple worth');
  after(['and this month?', 41.8], 'dividends last month');
  after(['how much of that is from KO', 89.74], 'dividends this year');
  after(['whats its dividend yield', 0.02], 'how much nvda do i have');
  after(['how did it do this month', -75.84], 'how much nvda do i have');
  assert.equal(calculate('whats its dividend', book).status, 'declined');
});

test('a word that changes the answer is only accepted where it is acted on', () => {
  for (const c of CALCULATIONS) {
    const needed = new Set(c.need.flat());
    const promised = new Set((c.uses ?? '').split(' '));
    for (const tag of c.allowed) if (SENSITIVE.has(tag)) assert.ok(needed.has(tag) || promised.has(tag), `${c.id} takes ${tag}`);
  }
});

/** What a follow-up comes to, tapping what is offered where it isn't answered at once. */
const then = (first, q) => tapping(q, book, calculate(first, book).memory);
test('a short follow-up keeps the period, the group and the side', () => {
  for (const [first, q, want] of [
    ['best stock this month', 'and worst', /NVDA lost you the most this month/], ['best stock this month', 'what about last week', /most last week/], ['top 3 stocks this month', 'and the bottom 3', /this month/],
    ['how are my etfs doing', 'which is best', /^VOO made you the most since you bought/], ['how is nvda today', 'and overall', /\$5,993\.52.*since you bought/],
    ['how much did i make on apple', 'and this month?', /^AAPL is up 3\.1% this month/], ['how much did i make this month', 'and on apple', /^AAPL is up 3\.1% this month/],
    ['dividends this year', 'and interest', /\$11\.86 in interest this year/], ['dividends this year', 'and from ko', /KO paid you \$89\.74/], ['what did i buy this month', 'and sell', /sold nothing this month/],
    ['if nvda drops 20% how much do i lose', 'what about 50%', /\$4,849\.00/], ['largest deposit', 'when was it', /Apr 10, 2026/], ['what’s my best stock', 'when did i buy it', /^NVDA buys/],
  ]) assert.match(say(then(first, q)), want, `${first} -> ${q}`);
  // A question of its own isn't changed by the one before it.
  assert.match(say(then('best stock this month', 'how much cash do i have')), /1,318\.55/);
  assert.match(say(then('dividends this year', 'whats my balance')), /58,951\.90/);
});

test('a second part is about what the first one was about', () => {
  parts('VOO, SCHD and QQQM how much total and how much gain', [22263.9, 4637.3]);
  parts('how much is in stocks, and how much am i up', [31662.95, 10917.02]);
  parts('which stock is my worst and how much is it worth', [-327.6, 1006.2]);
  parts('two more shares of VOO, what’s my average', [467.2]); // (24 x 455.10 + 2 x 612.40) / 26
  parts('5 shares of nvda, what’s that worth', [932.5]);
  // What a sale made isn't what everything you hold made.
  for (const q of ['what did i sell last month and did i make money', 'what did i buy last month and how much am i up']) {
    const r = calculate(q, book);
    assert.equal(r.status, 'partial', q);
    assert.ok(!/16,682/.test(say(r)), say(r));
  }
  assert.match(say(calculate('when did i sell disney and did i make money', book)), /You lost \$116\.85/); // 3 x (109.25 - 148.20), on the average cost
});

test('a period older than the snapshots: why, and the part that was saved', () => {
  const r = calculate('did i beat the market this year', book);
  assert.equal(r.status, 'partial');
  assert.match(say(r), /only start Nov 6, 2026.*Only from Nov 6, 2026 on: your account is/);
  assert.ok(!/\b(Yes|No)\b/.test(say(r)), 'a part gets no verdict on the whole');
  const none = calculate('how much did i make last month', makeBook({ ...makeAccount(NOW), records: [] }));
  assert.equal(none.status, 'partial');
  assert.match(say(none), /The income from then I can see: you earned \$77\.65/); // 74.78 + 2.80 + 0.07
  assert.equal(calculate('how much did i make in 2024', book).status, 'declined');
});

test('pending, received and paid', () => {
  parts('what dividends are pending', [22.95]);
  assert.match(say(parts('have i received the ko dividend yet', [[22.95, 89.74]])), /^Not yet.*due Dec 23, 2026/);
  assert.match(say(parts('is the ko dividend still pending', [22.95])), /^Yes/);
  assert.match(say(calculate('pending trades', book)), /No trade is pending/);
});

test('a follow-up that says very little', () => {
  for (const [first, q, want] of [
    ['how much is my voo worth', 'and cost', /^You paid \$10,922\.40 for your VOO/], ['did i beat the market this month', 'by how much', /0\.4 points behind/],
    ['dividends this year', 'how much from schd', /^SCHD paid you \$111\.82/], ['how is my account doing this month', 'what about without tesla', /\$936\.09/], ['whats my balance', 'today?', /331\.74/],
  ]) assert.match(say(then(first, q)), want, `${first} -> ${q}`);
  // On NVDA, or on everything you hold: both are offered.
  assert.deepEqual(then('how much nvda do i have', 'how much am i up').offered, ['How much am I up on NVDA?', 'How much am I up overall?']);
  parts('nvda price a month ago and now', [186.5 - 190.59]);
  assert.match(say(calculate('my etfs vs my stocks this month and today', book)), /this month.*today: individual stocks −0\.39%/);
});
