// Ask's answers on cost, gains and losses. Expected numbers are worked by hand
// from the made-up account: total return 16,682.02 on 40,951.33 paid; up:
// NVDA 5,993.52, VOO 3,775.20, AAPL 2,483.60, BTC 1,127.70, MSFT 895.95, TSLA
// 844.00, QQQM 689.40, PLTR 657.80, KO 506.25, SCHD 172.70 (17,146.12);
// down: DIS 327.60, O 136.50 (464.10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { r2 } from '../../extension/data/calc-kit.js';
import { V } from '../fixtures/ask-variants.mjs';

const books = {};
const bookOf = (name = 'default') => (books[name] ??= makeBook(V[name]()));
const ask = (q, account, memory = null) => calculate(q, bookOf(account), memory);
const shown = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' | ');
const answers = (rows, account) => {
  for (const [q, values, re] of rows) {
    const r = ask(q, account);
    assert.equal(r.status, 'answered', `${q} -> ${shown(r)}`);
    for (const v of [values].flat()) assert.ok(r.parts.some((p) => p.values.some((x) => Math.abs(x.v - v) < 0.006)), `${q}: wanted ${v}, got ${JSON.stringify(r.parts[0].values)}`);
    if (re) assert.match(shown(r), re, q);
  }
};
const declines = (list, account) => { for (const q of list) assert.equal(ask(q, account).status, 'declined', `${q} -> ${shown(ask(q, account))}`); };

test('half a cent rounds the same way up and down', () => {
  assert.equal(r2(5763.335), 5763.34);
  assert.equal(r2(-5763.335), -5763.34);
  assert.equal(r2(0), 0);
  assert.ok(Number.isNaN(r2(undefined)), 'a missing number is not $0');
});

test('one holding, several together, and compared', () => {
  answers([
    ['how much am i up on nvda', [5993.52, 161.79]],
    ['how much NVDA do I have and how much is it up', [9698, 5993.52]],
    ['nvda average', 71.24],
    ['how much am i up on nvda and aapl', 8477.12],
    ['total cost of nvda and voo', 14626.88],
    ['which made me more money, tesla or apple', 1639.6, /AAPL has done better.*in dollars.*TSLA in percent/],
    ['how far is disney from my cost', -36.4, /below/],
    ['is nvda above what i paid', 115.26, /above/],
    ['how much is my apple stock up today and overall', [63.28, 2483.6]],
  ]);
  declines(['how much does KO pay per share', 'how much am i up on nvda after taxes', 'what is my return with dividends', 'how much am i up today and overall']);
});

test('a loss that isn’t one is said plainly, with what is down', () => {
  answers([
    ['how much have I lost', [-464.1, 16682.02], /haven’t lost money.*DIS/],
    ['did I lose everything', 16682.02, /^No/],
    ['am i down on anything', -464.1, /^Overall you haven’t lost money/],
    ['how much have i lost on nvda', 5993.52, /haven’t lost money on NVDA/],
    ['how much have i made on disney', -327.6, /haven’t made money on DIS/],
  ]);
});

test('leaving holdings out of the total', () => {
  answers([['how much am i up without nvda', 10688.5], ['total gain excluding crypto', 15554.32], ['what have i made on everything but nvda', 10688.5]]);
  declines(['my gains but nvda', 'how much am i not up']);
});

test('best, worst, most and least', () => {
  answers([
    ['which stock is best', 5993.52, /^NVDA/],
    ['two worst stocks', [-327.6, -136.5]],
    ['smallest loss', -136.5, /O −\$136\.50/],
    ['smallest winner', 172.7, /SCHD/],
    ['which stock lost the least today', -3.62],
    ['which stock gained the least today', 5.43, /7 holdings are down/],
    ['least profitable stock', -327.6],
    ["what's my best and worst holding", [5993.52, -327.6]],
    ['biggest losers', -136.5, /^Your 2 worst/],
  ]);
  // The size of the holding, not of the gain.
  answers([['how much is my biggest position up', 3775.2, /VOO/], ['how much is my biggest position down today', -91.69, /VOO/], ['biggest stock gain', 5993.52, /NVDA/]]);
  answers([['which holding did i pay the most for', 10922.4]]);
});

test('today: what moved, hurt or helped', () => {
  answers([
    ['what moved my portfolio today', -233.39, /NVDA/],
    ['what hurt me today', -233.39, /hurt/],
    ['what helped me today', 63.28, /helped.*AAPL/],
    ['did my portfolio go up today', -331.74, /down/],
    ['how are nvda and aapl doing today', -170.11],
  ]);
  assert.ok(!/AAPL/.test(shown(ask('what hurt me today'))));
  declines(['what did i do today']);
});

test('lists keep to the group, the side and the limit', () => {
  answers([
    ['which of my individual stocks are down today', 4],
    ['which etfs are down', 0, /None of your ETFs/],
    ['how much have my winners made', 17146.12],
    ['how much have my losers lost', -464.1],
    ['which stocks are up more than 50%', 3, /NVDA.*TSLA.*PLTR/],
    ['how many etfs are up less than 10%', 1, /SCHD/],
    ['how much am i up on each holding', [16682.02, -327.6, 172.7]],
    ['my gains and losses', [17146.12, -464.1]],
  ]);
  assert.ok(!/VOO|BTC/.test(shown(ask('which of my individual stocks are down today'))));
  // "Stocks" may mean every holding: the answer also gives individual stocks alone.
  assert.match(ask('which stocks are up').parts[0].notes.join(' '), /Individual stocks only: 6/);
});

test('shares of the gains, and averages', () => {
  answers([
    ['what percent of my portfolio is gains', 28.2977], // 16,682.02 / 58,951.90
    ['how much of my nvda is profit', 61.8016], // 5,993.52 / 9,698.00
    ['what percent of my gains is from nvda', 35.928], // 5,993.52 / 16,682.02
    ['what percent of my losses is disney', 70.5882], // 327.60 / 464.10
    ['what percent of my holdings are up', 83.3333], // 10 of 12
    ['average gain', 1390.17], // 16,682.02 / 12
    ['average return of my etfs', [1545.77, 26.3086]], // 4,637.30 / 3; over 17,626.60 paid
    ['weighted return of my etfs', 26.3086],
  ]);
  declines(['what percent of my portfolio is up', 'nvda gain as a percent of my portfolio', 'whats my annualized return', 'realized gains', 'return my money']);
});

test('incomplete or odd accounts', () => {
  answers([['how much have I made', 16175.77], ['what is my cost basis', 38300.83]], 'sold-out'); // without KO's 506.25 and 2,650.50
  assert.ok(!/KO/.test(shown(ask('which stocks are up', 'sold-out'))));
  declines(['how much have I made', 'biggest winner', 'which stocks are down'], 'partial-details');
  declines(['how is disney doing today', 'how are my stocks doing today', 'worst stock today'], 'to-zero');
  declines(['how much am i up on btc', 'is btc up today'], 'same-ticker');
  declines(['how much am i up'], 'no-details');
});

test('every dollar figure in a headline is in its values or its steps', () => {
  const dollars = (t) => t.match(/\$[\d,]+\.\d\d/g) ?? [];
  for (const q of ['if everything drops 10%', 'NVDA drops 20% and AAPL rises 10%', 'can i buy 5 nvda', 'sell half my nvda', 'how much have i lost', 'what hurt me today', 'average gain', 'which stocks are up', 'trim nvda to 10% of my portfolio', 'sell nvda to buy voo', 'if i double my nvda position', 'how much of my portfolio is profit']) {
    const p = ask(q).parts[0];
    const known = new Set([...dollars(p.steps.join(' ')), ...p.values.map((v) => `$${Math.abs(v.v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)]);
    for (const x of dollars(p.headline)) assert.ok(known.has(x), `${q}: ${x} in "${p.headline}"`);
  }
});

test('what a company paid is never what you paid', () => {
  for (const q of ['how much did KO pay', 'has ko paid', 'what does realty income pay', 'who paid the most', 'total paid by O all time']) assert.doesNotMatch(shown(ask(q)), /You paid/, q);
  answers([['how much did i pay for ko', 2650.5], ['total paid for apple', 5112.8], ['i paid how much for disney', 1333.8]]);
});

test('each or every, but only one side', () => {
  for (const q of ['every loser i own', 'each of my losers', 'every stock im down on', 'every holding at a loss', 'how much did each loser lose', 'which of my stocks have I made a loss on', 'what stocks did i lose money on', 'losses excluding winners']) { answers([[q, -464.1]]); assert.doesNotMatch(shown(ask(q)), /NVDA/, q); }
  answers([['each winner', 17146.12], ['every stock that is up today', 148.6], ['total unrealized gains excluding losers', 17146.12], ['is there anything thats not down today', 148.6]]);
  // All of them: the question asks for each one's number.
  answers([['how much is each stock up', [16682.02, -327.6]], ['each holding up or down today', [-331.73, 63.28]]]);
});

test('a share of today', () => {
  answers([["what % of today's loss is from NVDA", 70.355409], ["contribution of NVDA to today's change", 70.355409], ["what percent of today's drop came from nvda", 70.355409], ["how much of my loss today is from my etfs", -136.83], ['how much do i need to make back what i lost today', 331.74], ["contribution to today's P&L by position", [63.28, -233.39]]]);
  assert.match(shown(ask('what portion of my gain today is apple')), /^None of it/);
});

test('yes or no, with a limit or a place', () => {
  for (const [q, re] of [['did i lose more than 1% today', /^No/], ['am i down less than 1% today', /^Yes/], ['did i lose more than 500 today', /^No/], ['is nvda up more than 100%', /^Yes/], ['have i made more than 10000 overall', /^Yes/], ['did apple go up more than 1% today', /^No/],
    ['is btc my best performer', /^No: BTC is 4th best of 12 in dollars .* 5th best/], ['is disney my worst stock', /^Yes/], ['is nvda my best stock', /^In dollars yes, in percent no/]]) assert.match(shown(ask(q)), re, q);
  declines(['did i spend more than 500 today', 'am i up more than 3 stocks']);
});

test('one against another, a part of the gain, the last buy, a share', () => {
  answers([
    ['btc or voo who did better for me', [3775.2, 1127.7]], ['did crypto do better than stocks today', [-69.48, -125.42]], ['return % on stocks vs ETFs', [10917.02, 4637.3]],
    ['what is 15% of my total gain', 2502.3], ['what is 20% of my nvda gain', 1198.7],
    ['how much is my last nvda buy down', 32.4], // 4 x (186.50 − 178.40)
    ['gain per share on AAPL', 88.7], ['AAPL cost basis per share', 182.6], ['unrealized on btc', 1127.7], ['I am winning or losing?', 16682.02], ['how much has nvda cost me today', -233.39], ['today', -331.74],
    ['why am i down', [-233.39, -327.6]],
  ]);
  declines(['which is better nvda or apple', 'which is better to buy nvda or voo']);
});
