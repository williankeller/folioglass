// How Ask's calculator reads a question: words that would change the answer are
// never skipped, real words are never "corrected", and tickers, names, numbers
// and "it" are what the person meant or the question is declined.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { readQuestion, correct, edits } from '../../extension/data/calc-read.js';
import { FILLER, FIXABLE, TYPOS } from '../../extension/data/calc-words.js';
import { tapping } from '../fixtures/tap.mjs';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const read = (q, memory = null, b = book) => readQuestion(q, b, memory);
const tags = (q, memory, b) => read(q, memory, b).tags;
const syms = (q, memory, b) => read(q, memory, b).syms.map((s) => s.symbol);
const nums = (q) => read(q).nums.map((n) => [n.v, n.unit]);
const declines = (list, memory = null, b = book) => { for (const q of list) assert.equal(calculate(q, b, memory).status, 'declined', `${q} -> ${calculate(q, b, memory).parts.map((p) => p.headline).join(' | ')}`); };
const answers = (list, memory = null, b = book) => { for (const [q, value] of list) { const r = tapping(q, b, memory); assert.equal(r.status, 'answered', q); assert.ok(r.parts.some((p) => p.values.some((v) => Math.abs(v.v - value) < 0.006)), `${q}: ${JSON.stringify(r.parts.map((p) => p.values))}`); } };

/** The made-up account with more holdings: symbol -> [company, price], 10 shares each. */
function withHoldings(extra) {
  const a = makeAccount(NOW);
  for (const [symbol, [name, price]] of Object.entries(extra)) {
    a.snap.positions.push({ symbol, kind: 'stock', quantity: 10, price, changePct: 1, value: 10 * price });
    a.details.holdings[symbol] = { position: { marketValue: 10 * price, shares: 10, averageCost: price, totalReturn: { amount: 0, pct: 0 }, todayReturn: null }, dividends: [], averageCost: price, shares: 10, name };
  }
  return makeBook(a);
}

test('a past or a "could" is not the present', () => {
  declines([
    'how much cash did i have', 'what was my account worth', 'what was the price of NVDA', 'how much was my apple', 'what was my biggest position',
    'how much could i lose', 'how much can i withdraw', 'how much would i have', 'how much might NVDA be worth',
    'if i had 100 shares of NVDA how much would that be', "if i'd sold NVDA last month how much would i have made", 'what would i have made on NVDA',
  ]);
  // The same words where they change nothing. 10 x 186.50 and 30% of 9,698.
  answers([['what were my dividends', 544.75], ['how much would i get if i sold 10 shares of NVDA', 1865], ['how much would i lose if NVDA fell 30%', -2909.4], ['if NVDA fell 30% would i still be up', 3084.12], ['can you tell me how much cash i have', 1318.55], ['can i see my cash', 1318.55], ["I'd like to know how much cash I have", 1318.55]]);
});

test('small words that change the question are not skipped', () => {
  declines([
    'if i sell some NVDA how much do i get', // not all of it
    'how much am i out', 'how much have i saved', 'is my account too high', 'stocks like NVDA worth',
    'how much do i have in US stocks', 'how much is robinhood worth', 'amount of stocks i own',
    'i want to have 10% in NVDA', 'what is my return with dividends',
  ]);
  // "Ever" is not just this year; one payment is not the largest payer.
  answers([['how much have i ever received in dividends', 619.52], ["what's my single largest dividend payment", 41.28]]);
  // Still to come this year: $22.95 from KO on Dec 23 and $8.10 from O on Dec 22, not what was already paid.
  answers([['how much in dividends is yet to come this year', 31.05], ['how much is KO still down', 506.25], ['how much do i have in robinhood', 58951.9]]);
  for (const w of ['had', 'would', 'could', 'can', 'ever', 'still', 'yet', 'number', 'amount', 'single', 'out', 'some', 'like', 'that', 'this', 'work', 'saved', 'before', 'was', 'too']) assert.ok(!FILLER.has(w), w);
});

test('a "not" is never dropped', () => {
  declines(['if NVDA doesn’t fall 10% how much do i lose', 'if NVDA does not drop 10%', 'which stocks are not up today', 'what did i not sell this month', 'which stocks don’t i own']);
  answers([['stocks and etfs all drop 20% but crypto and cash dont move. how much do i lose', -10785.37]]);
});

test('what a word means is not a question about your numbers', () => {
  declines(['how do dividends work', 'what is a dividend', 'what is an ETF?', 'what are dividends', 'what does cost basis mean', 'explain dividends', 'how do etfs pay dividends', 'what is a wash sale']);
  assert.equal(calculate('how is KO’s dividend yield', book).status, 'answered');
});

test('"how did I do" asks for the gain', () => {
  assert.equal(tags('how did NVDA do today'), 'SYM GAIN TIME');
  assert.equal(tags('how have i done this month'), 'HAVE GAIN TIME');
  assert.equal(tags('what did i do today'), 'TIME');
});

test('a company’s own results, prices and costs are told apart', () => {
  declines(['how much does nvidia make', 'how much did tesla make last quarter']);
  answers([['how much did NVDA make me', 5993.52], ['how much does NVDA cost', 186.5], ['how much did NVDA cost me', 3704.48], ['how much is a share of NVDA', 186.5], ['how much is a NVDA share', 186.5], ['how much is one bitcoin', 88250], ['what did i pay a share for NVDA', 71.24]]);
});

test('the spelling fixer never changes a real word', () => {
  for (const w of ['different', 'line', 'match', 'leading', 'mouth', 'prime', 'stick', 'shape', 'connected', 'stuck', 'precious', 'correctly', 'scare', 'earning', 'socks', 'cooperation', 'hardest', 'portions', 'reality', 'modern', 'boring', 'given', 'means', 'works', 'county', 'court', 'peace', 'radio', 'charge', 'training', 'though', 'world', 'goggle', 'tensile']) assert.equal(correct(w), null, w);
  assert.equal(correct('ture'), null);
});

test('it fixes money words, and says so', () => {
  const fixed = {
    dividnd: 'dividend', portoflio: 'portfolio', portfolo: 'portfolio', ividends: 'dividends', ortfolio: 'portfolio', precentage: 'percentage', holdigs: 'holdings', microsfot: 'microsoft',
    tehsla: 'tesla', wroth: 'worth', recieved: 'received', loose: 'lose', stcok: 'stock', whta: 'what', diversifed: 'diversified', rebalnce: 'rebalance', decmber: 'december', withdrwal: 'withdrawal',
    protfoilo: 'portfolio', // two slips in a long word
  };
  for (const [typo, word] of Object.entries(fixed)) assert.equal(correct(typo), word, typo);
  assert.deepEqual(read('whats my portoflio worth').corrections, [['portoflio', 'portfolio']]);
  answers([['whats my portoflio wroth', 58951.9], ['how much did i loose on disney', -327.6]]);
  assert.equal(edits('ab', 'ba'), 1);
  assert.equal(edits('kitten', 'sitting'), 3);
  for (const words of Object.values(TYPOS)) for (const w of words.split(' ')) assert.ok(!FIXABLE.has(w) && !FILLER.has(w), w);
});

test('tickers in any case, with $, possessive, and in an all-capitals question', () => {
  for (const q of ['nvda price', 'NVDA price', '$NVDA price', "$nvda's price", "NVDA's price", 'HOW MUCH NVDA DO I HAVE', 'nvidia price', 'nividia price']) assert.deepEqual(syms(q), ['NVDA'], q);
  assert.deepEqual(syms('btc and $BTC'), ['BTC']);
  assert.deepEqual(syms('voo vs qqqm'), ['VOO', 'QQQM']);
});

test('one-letter and wordy tickers need capitals or a $', () => {
  assert.deepEqual(syms('how much O do i have'), ['O']);
  assert.deepEqual(syms('$O price'), ['O']);
  assert.deepEqual(syms('is O up'), ['O']);
  // A lone "o" is no word, so it's the holding when you have it. "F" isn't held here.
  assert.deepEqual(syms('how much o do i have'), ['O']);
  assert.deepEqual(syms('HOW MUCH O DO I HAVE'), ['O']);
  declines(['do i own any F', 'goes to o']);
  assert.deepEqual(syms('A 10% drop in NVDA'), ['NVDA']);
  assert.deepEqual(syms('it is so low now, is it a buy'), []);
  assert.deepEqual(syms('snow cat shop ups'), []);
  // Not held: the word, or Costco? What it cost would be a wrong answer.
  declines(['how much COST do i own']);
});

test('capitals that are not tickers', () => {
  declines(['how much is my HSA worth', 'NVDA CEO', 'what is the CPI', 'how much do i have in MY RRSP']);
  assert.deepEqual(syms('how MUCH is my nvda WORTH'), ['NVDA']);
  assert.equal(calculate('do i own any RDDT', book).parts[0].headline, 'You don’t hold any RDDT.');
});

test('class shares, however they are written', () => {
  const b = withHoldings({ 'BRK.B': ['Berkshire Hathaway', 500] });
  for (const q of ['BRK.B worth', 'brk.b worth', 'brk b worth', 'BRK-B worth', 'brk/b worth', 'brkb worth', 'berkshire class b worth', 'berkshire worth']) { assert.deepEqual(syms(q, null, b), ['BRK.B'], q); answers([[q, 5000]], null, b); }
  // Class A is another holding, never answered with class B.
  assert.deepEqual(syms('how much BRK.A do i have', null, b), ['BRK.A']);
});

test('a name two holdings share means both, or is unclear', () => {
  const b = withHoldings({ GOOG: ['Alphabet Class C', 200], GOOGL: ['Alphabet Class A', 199] });
  answers([['how much google do i have', 3990], ['if google falls 10%', -399], ['how much GOOG do i have', 2000], ['how much googl do i have', 1990]], null, b);
  declines(['is google up', 'sell google', 'did google beat the market this month', 'is google worth more than apple'], null, b);
  const fox = withHoldings({ FOX: ['Fox Corp', 50], FOXA: ['Fox Corp', 52] });
  declines(['is fox corp up'], null, fox);
  // Holding only one class: the other's ticker is not it.
  const one = withHoldings({ GOOG: ['Alphabet Class C', 200] });
  answers([['how much google do i have', 2000]], null, one);
  assert.match(calculate('how much googl do i have', one).parts[0].headline, /don’t hold/);
});

test('company names that are also words here', () => {
  assert.deepEqual(syms('how much Target do i own'), ['TGT']);
  assert.equal(tags('how far off my target am i'), 'OFF TARGET');
  const b = withHoldings({ TGT: ['Target', 100], BBY: ['Best Buy', 80] });
  answers([['how much Target do i have', 1000], ['target shares worth', 1000], ['how much best buy do i have', 800]], null, b);
  declines(['how much target do i have'], null, b);
  assert.equal(tags('how far off my target am i', null, b), 'OFF TARGET');
});

test('names inside other names', () => {
  assert.deepEqual(syms('how much bitcoin cash do i have'), ['BCH']);
  assert.deepEqual(syms('how much bitcoin etf do i have'), ['IBIT']);
  assert.deepEqual(syms('ethereum classic price'), ['ETC']);
  assert.equal(tags('money market yield'), 'ODD YIELD');
  declines(['whats under the hood', 'is my NVDA fund up', 'gold worth']);
  assert.equal(tags('is my VOO fund up'), 'SYM GAIN');
  // "NVDA and crypto" is two things; "BTC crypto" is one.
  assert.equal(tags('how much in nvda and crypto'), 'HOWMUCH SYM GROUP');
  assert.equal(tags('btc crypto worth'), 'SYM WORTH');
});

test('numbers', () => {
  const table = {
    'NVDA $1.5k': [[1500, 'usd']], 'NVDA $2K': [[2000, 'usd']], 'NVDA 10,000': [[10000, 'plain']], 'NVDA $1,234.50': [[1234.5, 'usd']], 'NVDA 100$': [[100, 'usd']], 'NVDA 1.2 million dollars': [[1200000, 'usd']],
    'NVDA ten percent': [[10, 'pct']], 'NVDA twenty-five percent': [[25, 'pct']], 'NVDA 0.5%': [[0.5, 'pct']], 'NVDA 7 per cent': [[7, 'pct']],
    'NVDA a hundred bucks': [[100, 'usd']], 'NVDA two hundred and fifty dollars': [[250, 'usd']], 'NVDA ten grand': [[10000, 'usd']], 'NVDA five thousand': [[5000, 'plain']],
    'sell one NVDA': [[1, 'plain']], 'sell a share of NVDA': [[1, 'shares']], 'NVDA 10 more shares': [[10, 'shares']],
    'put 500 into VOO': [[500, 'usd']], 'buy 10 NVDA': [[10, 'plain']],
    'NVDA 10-20%': [[10, 'plain'], [20, 'pct']],
  };
  for (const [q, want] of Object.entries(table)) assert.deepEqual(nums(q), want, q);
});

test('things with digits that are not numbers, or not one number', () => {
  for (const q of ['is my 401k up', 'my 401(k) balance', 'my 1099 dividends', 'the 10-K', 'constructor', 'over 3,5%', 'over $1.500', 'sell 1/3 of NVDA']) assert.deepEqual(nums(q), [], q);
  declines(['if NVDA falls 25 basis points', 'if NVDA falls 10-20%', 'if NVDA drops 3,5% how much do i lose', 'the 10-year yield', 'add 10 to NVDA', 'if NVDA goes up 5x', 'if i sell a few shares of NVDA', 'which holdings are over 10%+']);
  assert.equal(tags('sell 1/2 of my NVDA'), 'SELL HALF SYM');
  assert.equal(tags('if NVDA 2x'), 'IF SYM DOUBLE');
});

test('a minus sign is a fall', () => {
  // 10% of $9,698.00.
  answers([['what if NVDA -10%', -969.8], ['if NVDA drops -10%', -969.8], ['what if NVDA +10%', 969.8]]);
  declines(['if NVDA goes up -10%']);
});

test('"it" and "that"', () => {
  const NVDA = { sym: 'NVDA' };
  // Named in the question, or in the answer before it.
  answers([['how much is it worth', 9698], ['what percent of my portfolio is it', 16.4507], ['how much of my portfolio is that', 9698], ['how much would i lose if it fell 20%', -1939.6]], NVDA);
  assert.deepEqual(syms('what dividends does it pay', NVDA), ['NVDA']);
  assert.deepEqual(syms('how much has it made vs VOO this month', NVDA), ['NVDA', 'VOO']);
  assert.deepEqual(syms('what would it do to my account if AAPL fell 10%', NVDA), ['AAPL']);
  // With nothing to refer to, it isn't the whole account.
  declines(["what's that worth", 'what percent of my portfolio is it', 'how much is the stock worth', 'how much of that stock do i have', 'how much is this etf worth', 'what dividends does it pay']);
  // "They" is more than the one holding.
  declines(['how much are they worth', 'how much are those stocks worth'], NVDA);
  assert.equal(tags('how much of everything is cash and what percent is that'), 'HOWMUCH PORTFOLIO CASH PCT');
});

test('two periods are both read, and an unclear one is declined', () => {
  assert.equal(read('dividends this month vs last month').times.length, 2);
  assert.match(calculate('dividends this month vs last month', book).parts[0].headline, /this month.*last month/);
  declines(['dividends since last year', 'dividends feb 30', 'dividends over the summer', 'dividends next friday', 'dividends last march']);
  assert.match(calculate('dividends feb 30', book).parts[0].reason, /doesn’t exist/);
});

test('any text at all is read without failing', () => {
  for (const q of ['', '   ', '???', '$', '%', "'", '-', '+', '$$$ 1,2,3 %%', '1/2/3/4', 'NVDA'.repeat(50), '😀 how much cash', 'a '.repeat(200), 'constructor toString __proto__ valueOf', '$constructor', '10 20 30 40', "it's it's it's", 'one one one']) assert.ok(['answered', 'partial', 'declined'].includes(calculate(q, book).status), q);
});
