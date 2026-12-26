// Ask's sentences read as a whole: several things happening in order, and
// sums solved for one number. Every expected number is worked by hand from the
// made-up account: VOO 24 x 612.40 = 14,697.60 (paid 455.10 each, 10,922.40),
// NVDA 52 x 186.50 = 9,698.00 (paid 71.24, 3,704.48), AAPL 28 x 271.30 =
// 7,596.40 (182.60), MSFT 11 x 484.20, KO 45 x 70.15 (58.90), SCHD 110 x 27.45,
// TSLA 5 x 481.20 = 2,406.00 (312.40), O 30 x 57.30 (61.85), DIS 9 x 111.80 =
// 1,006.20 (paid 148.20, 1,333.80), BTC 3,706.50, PLTR 4 x 188.60. Holdings
// 57,633.35, paid 40,951.33, cash 1,318.55, account 58,951.90.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { V } from '../fixtures/ask-variants.mjs';

const books = {};
const bookOf = (name = 'default') => (books[name] ??= makeBook(V[name]()));
const ask = (q, account, memory = null) => calculate(q, bookOf(account), memory);
const shown = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' | ');
const answers = (rows, account) => {
  for (const [q, values, re] of rows) {
    const r = ask(q, account);
    assert.equal(r.status, 'answered', `${q} -> ${shown(r)}`);
    for (const v of [values].flat()) assert.ok(r.parts.some((p) => p.values.some((x) => Math.abs(x.v - v) < 0.006)), `${q}: wanted ${v}, got ${JSON.stringify(r.parts.flatMap((p) => p.values))}`);
    if (re) assert.match(shown(r), re, q);
  }
};
const declines = (list, account) => { for (const q of list) assert.equal(ask(q, account).status, 'declined', `${q} -> ${shown(ask(q, account))}`); };

test('a holding at a price: its worth, the profit, and what is left', () => {
  answers([
    ['nvda at 150 whats my pl', [7800, 4095.52, 57053.9]], // 7,800 - 3,704.48; 58,951.90 - 1,898
    ['nvda 200 what am i up', 6695.52], ['how much would i be up on microsoft if it was 600', 2169.75],
    ['if NVDA fell 30% would i still be up', 3084.12, /Yes/], // 6,788.60 - 3,704.48
    ['if pltr drops 80% am i still in the green on it', 54.28, /Yes/], ['disney at 130 am i still down', -163.8],
    ['if tesla goes to 1000 how rich am i', 61545.9], ['if VOO drops 20% where am I', [56012.38, 835.68]],
    ['if my nvda position hits 10000', 192.31 * 52 - 0.12, /worth \$10,000\.00/], ['if btc is worth 100k', 4200], ['if my btc is worth 5000', 1293.5],
    ['stop loss at 150 on nvda how much do i keep', 7800],
  ]);
  declines(['will nvda go to 300', 'can nvda get to 300', 'is nvda going to drop 10%', 'when will nvda hit 150', 'let me know when apple hits 300', 'nvda at 150 when', 'if i had sold nvda at 150']);
});

test('back to what was paid', () => {
  answers([
    ['disney if it goes back to what i paid', [1333.8, 327.6]], ['if everything went back to what i paid', -16682.02], ['what if tsla dropped to my cost basis', -844],
    ['how much would VOO have to fall for me to break even', 455.1], // 455.10 / 612.40 - 1 = -25.7%
    ['at what VOO price am I at zero gain', 455.1], ['how much can msft fall and im still up', 402.75], ['how much disney needs to get back', 148.2],
  ]);
  declines(['if disney goes back to its high', 'when will dis break even', 'how low can voo go']);
});

test('one thing after another', () => {
  answers([
    ['if everything drops 20% and recovers 20%', -2305.33], // 57,633.35 x (0.8 x 1.2 - 1)
    ['tsla drops 20% then another 20%', 1539.84], ['if nvda goes up 20% two years in a row', 13965.12], ['if voo goes up 10% this year and 10% next year', 17784.1],
    ['if tsla doubles then drops 50%', 0], ['750 in schd up 5% then down 5%', 748.13], ['i put 5000 in and it goes up 15%', 5750],
    ['if I sell half my nvda whats left and how much profit do i lock', [26, 4849, 2996.76]], // 26 x (186.50 - 71.24)
    ['if voo drops 20% whats it worth and am i still up', [11758.08, 835.68]],
    ['if i sell nvda how much cash do i have and what percent is voo', [11016.55, 24.931512]],
    ['sell half my tsla and put it in voo how many voo do i end up with', 24 + 1203 / 612.4],
    ['if i sell half of nvda and split it between voo and schd', [2424.5 / 612.4, 2424.5 / 27.45]],
    ['sell all my tsla if it hits 600 how much do i make', [3000, 1438]], ['if i sell nvda at 200 and buy it back at 170 how many more shares do i get', 61.176471],
    ['i deposit 2000 and buy 3 voo, cash left?', 1481.35], ['if i put in 5000 and take out 1000', 62951.9],
    ['if nvda drops 20 percent and i buy 10 more whats my average', (3704.48 + 1492) / 62],
  ]);
  declines(['if nvda drops 10% and nvda drops 20%', 'if nvda drops 10% to 150', 'if voo drops and then goes up 10%']);
});

test('buying more: the new average, share and cash', () => {
  answers([
    ['breakeven dis after buying 9 more at 105', 126.6], // (1,333.80 + 945) / 18
    ['if i double down on dis whats my break even', 130], ['dis avg down 9 shares at 100', 124.1],
    ['if i add 1000 to voo, what percent will it be', 26.627809, /VOO would be 26\.6%/], // 15,697.60 of 58,951.90
    ['if i triple my pltr position whats it worth', 2263.2], ['if i buy 10% more nvda', 5.2],
    ['how much would 200 in nvda be if it doubles', 400], ['if i put 1000 in btc and btc goes to 120k what do i have', 1359.77],
    ['if i buy 10 nvda and nvda drops to 150 whats my average', [(3704.48 + 1865) / 62, -365]], // bought at today's price, not at 150
  ]);
  assert.match(ask('if i add 1000 to voo, what percent will it be').parts[0].notes.join(' '), /1,000 as dollars/);
  declines(['add 10 to nvda', 'buy 1000 of schd whats my average', 'get me 5 shares of apple', 'i want to get 10 shares of tesla', 'do i have 50 shares of ko', 'i bought 10 more ko what is my new average', 'if i add my brother to voo']);
});

test('some way off a price', () => {
  answers([
    ['stop loss at 10% below nvda price is what', 167.85], ['nvda 5% below current price', 177.18], ['take profit at 30% above ko price', 91.2], ['10% under my cost on dis', 133.38],
    ['what price would voo be down 20%', 489.92], ['20% profit on schd is what price', 31.06], ['at what price am i up 50% on aapl', 273.9], ['what does nvda need to be for me to be up 200%', 213.72],
    ['what price would double my money on ko', 117.8], ['what price do i need to sell nvda at to make 1000', 90.47], // (3,704.48 + 1,000) / 52
    ['how high does voo need to go for my account to be 70k', 1072.74], ['what price should aapl hit for my position to be worth 10k', 357.14],
  ]);
  declines(['is nvda 5% below its high', 'nvda minus 10%', '10% below 200', 'nvda is 5% below the analyst target']);
});

test('what money buys, and how much is needed', () => {
  answers([
    ['i have 200 how much pltr', 200 / 188.6], ['can i buy tsla with 200', 200 / 481.2], ['with 1000 how much nvda', 5.36193], ['how many shares of voo is 5000', 8.164598],
    ['max shares of pltr i can buy', 6.991251], ['all in on tsla with my cash how many shares', 1318.55 / 481.2],
    ['if i keep 1000 cash how much voo can i buy', 318.55 / 612.4], ['put all but 1k of my cash in nvda', 318.55 / 186.5],
    ['split 10,000 between voo and schd how many shares each', [5000 / 612.4, 5000 / 27.45]], ['70/30 split of 1000 between voo and btc', [700, 300]], ['split 1000 evenly between my etfs', 333.33], ['500 each into ko and o', [500 / 70.15, 500 / 57.3]],
    ['how much tesla do i need to have 10k', [7594, 10000 / 481.2 - 5]], ['buy up to 30 shares of voo, cost?', 3674.4], ['how much more apple do i need to get to 10000', 2403.6], ['i want 1000 dollars more of o how many shares', 1000 / 57.3],
    ['how much tsla should i hold for it to be 5%', 541.6], // 2,947.60 - 2,406.00
  ]);
  declines(['max shares i can buy', 'split 10000 between voo and rent', 'i have 200 shares how much pltr', 'how much pltr can i buy on margin', 'how much tesla do i need to retire']);
});

test('selling to raise a sum, and taking money out', () => {
  answers([
    ['what would I need to sell to get 10,000', 8681.45], ['sell VOO to raise 5000 how many shares', 8.164598], ['need 2000 from apple how many shares do i sell', 2000 / 271.3],
    ['if i cash out 1500 whats left', [57451.9, 181.45]], ['can I pull out 20k without selling VOO', 1318.55 + 57633.35 - 14697.6, /^Yes/], ['can i withdraw 5000 without selling anything', 1318.55, /^No/],
    ['offload 30 schd how much do i get', 823.5], ['sell down apple until i have 20 left', [8, 2170.4]], ['how much nvda to sell to make 1000 profit', 8.676037],
    ['buy 10 nvda at 150 sell at 200 whats my profit', 500], ['if i take 10% out of my account', 53056.71],
  ]);
  declines(['sell voo to raise my credit score', 'what if i sell nvda how much tax do i pay', 'if i sold everything will i regret it']);
});

test('a part of the account, and how much of it is gain', () => {
  answers([
    ['risk 1% of account how much is that', 589.52], ['whats a 3% position in dollars', 1768.56], ['what percent of my account is 5000', 8.481491], ['how many nvda shares is 5% of my account', 2947.595 / 186.5],
    ['if nvda moves 1% how much do i make or lose', 96.98], ['every 1 dollar move in nvda is how much to me', 52],
    ['how much of the 58k is gains', 16682.02], ['how much of my nvda is profit', 5993.52], ['VOO share price vs what I paid', [612.4, 455.1]],
    ['percent of the way to 100k', 58.9519], ['if my account falls 40% what gain do i need to get back', 66.666667],
  ]);
  declines(['how much of the 58k is dividends', 'how much of the 90k is gains', 'is 1% of account a lot', 'if i lose 20% in nvda what do i need to break even']);
});

test('growth of a sum, by age, and left alone', () => {
  answers([
    ['how much will 58,951 be in 18 years at 7 percent', 58951 * 1.07 ** 18], ['what does 5000 grow to in 20 years at 6%', 5000 * 1.06 ** 20], ['if i leave it alone for 15 years at 7% what do i have', 58951.9 * 1.07 ** 15],
    ['if i get 8 percent a year what will i have at 65 im 40', 58951.9 * 1.08 ** 25], ['if i never touch it at 7% for 30 years what do i get', 58951.9 * 1.07 ** 30],
  ]);
  declines(['how old will i be in 18 years at 7 percent', 'if the market goes down 10% a month for 3 months']);
});

test('a price that moves doesn’t move the dividend', () => {
  answers([['if voo drops 10% what will my dividends be', 164.61, /doesn’t change what VOO pays/], ['if ko cuts its dividend 10%', -9.19]]);
});

test('nothing read yet asks for a read, and what is missing is named', () => {
  const empty = makeBook({ now: Date.now(), snap: null, records: [], details: null, targets: null });
  assert.deepEqual(calculate('nvda at 150 whats my pl', empty).need, { home: true });
  assert.equal(calculate('bro what', empty).need, null);
  assert.deepEqual(ask('what price would double my money on ko', 'no-details').need, { details: true });
  assert.match(shown(ask('100 in amd if it doubles')), /don’t hold AMD/);
  assert.equal(ask('nvda at 150 whats my pl').memory.sym, 'NVDA');
});
