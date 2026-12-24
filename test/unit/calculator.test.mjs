// Questions with several parts, and questions that lean on the one before. The
// numbers are the made-up account's, worked out by scripts/ask-oracle.mjs or by
// hand: 52 NVDA at $186.50 is $9,698.00, 45 KO at $70.15 is $3,156.75.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook, CALCULATIONS, SENSITIVE } from '../../extension/data/calculator.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const say = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' | ');
/** values: one list per part. */
function parts(q, values, memory = null) {
  const r = calculate(q, book, memory);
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
