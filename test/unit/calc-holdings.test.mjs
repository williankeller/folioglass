// Ask's answers about what you hold now. Expected numbers are worked by hand
// from the made-up account: VOO 24 × $612.40 = $14,697.60, NVDA 52 × $186.50 =
// $9,698.00, AAPL $7,596.40, MSFT $5,326.20, QQQM $4,546.80, BTC $3,706.50,
// KO $3,156.75, SCHD $3,019.50, TSLA $2,406.00, O $1,719.00, DIS $1,006.20,
// PLTR $754.40: $57,633.35, plus $1,318.55 in cash = $58,951.90.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { cashState } from '../../extension/data/calc-book.js';
import { needActivity, needAllReturns, needWhole, costOf } from '../../extension/data/calc-kit.js';
import { V, NOW } from '../fixtures/ask-variants.mjs';

const books = {};
const bookOf = (v) => (books[v] ??= makeBook(V[v]()));
const ask = (q, v = 'default') => calculate(q, bookOf(v));
const said = (q, v) => ask(q, v).parts.map((p) => p.headline ?? `(${p.reason})`).join(' ');
/** [question, a regex for the whole answer, ...values it must give] */
const answers = (rows, v) => {
  for (const [q, re, ...values] of rows) {
    const r = ask(q, v);
    assert.equal(r.status, 'answered', `${q}: ${said(q, v)}`);
    assert.match(said(q, v), re, q);
    for (const x of values) assert.ok(r.parts.some((p) => p.values.some((y) => Math.abs(y.v - x) < 0.006)), `${q}: ${x} not in ${JSON.stringify(r.parts[0].values)}`);
  }
};
const declines = (qs, v, re = /./) => { for (const q of qs) { assert.equal(ask(q, v).status, 'declined', `${q}: ${said(q, v)}`); assert.match(said(q, v), re, q); } };

test('the account, cash and what is invested', () => {
  answers([
    ['whats my balance', /^Your account is worth \$58,951\.90\.$/, 58951.90],
    ['how much do i have', /\$58,951\.90/],
    ['cash', /\$1,318\.55 in cash, 2\.2%/, 1318.55],
    ['how much cash is not invested', /\$1,318\.55 in cash/], // not the holdings
    ['how much do i have not counting cash', /holdings are worth \$57,633\.35/, 57633.35],
    ['how much of my portfolio is invested', /97\.8%/], // 57,633.35 / 58,951.90
    ['how much do i have invested', /\$57,633\.35\. You paid \$40,951\.33/],
  ]);
  declines(['cash value of my account', 'how much is my portfolio worth in cash', 'how is my portfolio', 'how much of my own money is in here', 'portfolio today', 'how much cash is in etfs', 'how much is my cash worth in bitcoin']);
});

test('a price, and what you have, are told apart', () => {
  answers([
    ['how much does nvda cost', /^NVDA is at \$186\.50 a share\.$/, 186.5],
    ['one share of apple', /^AAPL is at \$271\.30 a share\.$/],
    ['whats the cost of a share of nvda', /^NVDA is at \$186\.50/],
    ['how much is a bitcoin', /^BTC is at \$88,250\.00\.$/],
    ['how much is nvda', /\$186\.50 a share\. You have 52 shares of NVDA, worth \$9,698\.00/],
    ['how much is my nvda worth', /^You have 52 shares/, 9698],
    ['how much are 5 shares of nvda worth', /\$932\.50/, 932.5],
    ['price of nvda and voo', /NVDA \$186\.50 and VOO \$612\.40/],
    ['price of my biggest holding', /VOO.*\$612\.40/],
    ['which stock has the highest price', /^VOO/],
  ]);
  declines(['rivian price', 'nvda today percent', 'cash value of nvda']);
});

test('a share of the portfolio, of a group, and of the holding itself', () => {
  answers([
    ['what percent of my portfolio is nvda', /16\.5%/, 16.4507],
    ['percentage of voo in my account', /24\.9%/],
    ['what percent of my stocks is nvda', /30\.6% of your individual stocks/, 9698 / 31662.95 * 100],
    ['what percent of my etfs is voo', /66\.0%/, 14697.6 / 22263.9 * 100],
    ["what's 10% of my portfolio", /\$5,895\.19/, 5895.19],
    ['half my nvda', /\$4,849\.00 \(26 shares\)/, 4849],
    ['25 percent of my cash', /\$329\.64/],
  ]);
  // How much of the company you own, and how much of your stocks are ETFs, are other questions.
  declines(['what percent of apple do I own', 'what percent of my stocks is voo', 'what percent of my stocks are etfs', 'nvda as a percent of voo', 'what percent of my portfolio']);
});

test('comparing two or more, whichever way round', () => {
  answers([
    ['is voo bigger than nvda', /^Yes, VOO/, 4999.6],
    ['is nvda bigger than voo', /^No, VOO/, 4999.6],
    ['is nvda smaller than voo', /^Yes, VOO/],
    ['is apple worth less than tesla', /^No, AAPL/, 5190.4],
    ['which stock is bigger, NVDA or AAPL', /^NVDA is worth more/, 2101.6],
    // 9,698.00 + 7,596.40 = 17,294.40, against 14,697.60
    ['is voo worth more than nvda and apple together', /^No, NVDA and AAPL are worth more/, 2596.8, 17294.4],
    ['are apple and microsoft together worth more than voo', /^No, VOO/, 1775],
    ['apple or microsoft or nvda', /^NVDA is worth the most: NVDA \$9,698\.00, AAPL \$7,596\.40, MSFT \$5,326\.20/],
    ['which is worth the least, apple, tesla or disney', /^DIS is worth the least/],
    ['do i own more shares of apple than nvda', /^No, NVDA.*52 against 28/, 24],
    ['do i have more cash than crypto', /^No, Crypto/],
    ['nvda vs my etfs', /ETFs are worth more/, 22263.9, 9698],
    ['is the price of nvda higher than apple', /^No, AAPL.*\$271\.30/],
  ]);
  declines(['which is better nvda or apple', 'what percent more is voo than nvda', 'is nvda bigger today than voo', 'nvda minus apple', 'is nvda worth more than rivian']);
});

test('adding up only what sits side by side, and nothing twice', () => {
  answers([
    ['nvda + aapl + msft', /together \$22,620\.60, 38\.4%/, 22620.6],
    ['how much is my apple worth? what about microsoft?', /AAPL \$7,596\.40 and MSFT \$5,326\.20/],
    ['how much in nvda and etfs', /\$31,961\.90/],
    ['how many shares of nvda and aapl do i have', /^52 NVDA and 28 AAPL\.$/],
  ]);
  declines(['how much in nvda and my stocks'], 'default', /count it twice/);
  declines(['how many voo is nvda worth', 'how much is my nvda worth in apple shares']);
});

test('lists give names, and only the group asked for', () => {
  for (const q of ['what do I own', "what's in my portfolio", 'list my holdings', 'list everything I own', 'what am i invested in']) answers([[q, /VOO \$14,697\.60.*PLTR \$754\.40.*\$1,318\.55 in cash/]]);
  answers([
    ['what etfs do I have', /^3 ETFs worth \$22,263\.90: VOO.*QQQM.*SCHD/],
    ['do i own any crypto', /BTC \$3,706\.50/],
    ['portfolio breakdown', /^ETFs 37\.8%, Stocks 53\.7%, Crypto 6\.3% and Cash 2\.2%\.$/],
    ['how many etfs do i have', /^You hold 3 ETFs\.$/, 3],
  ]);
  declines(['what do i own other than etfs', 'stock split', 'etfs today']);
});

test('biggest is by value, best is by return (calc-returns.js)', () => {
  answers([
    ['top 3 holdings', /VOO.*NVDA.*AAPL.*54\.3%/],
    ['biggest individual stock', /NVDA/],
    ['my biggest and smallest holding', /largest holding is VOO.*smallest holding is PLTR/],
    ['is nvda my biggest holding', /^No, NVDA is number 2 of 12/],
    ['is apple in my top 3', /^Yes, AAPL is number 3/],
    ['which stock do i have the most shares of', /SCHD: 110/],
    ['which stock is best', /^NVDA made you the most/, 5993.52], // 52 × (186.50 − 71.24)
    ['which etf is best', /VOO.*\+\$3,775\.20/, 3775.2], // 24 × (612.40 − 455.10)
    ['two worst stocks', /DIS −\$327\.60.*O −\$136\.50/, -327.6, -136.5],
  ]);
  declines(['top stocks today', 'top 3 holdings excluding voo', 'biggest holding last month']);
});

test('over and under', () => {
  answers([
    ['which holdings are over 10% of my portfolio', /^VOO \(24\.9%\), NVDA \(16\.5%\) and AAPL \(12\.9%\) are over 10%/],
    ['stocks under $100', /By share price, KO.*SCHD.*O.*under \$100\.00\. By what you have in each, none/],
    ['positions under $1000', /^PLTR/],
    ['is nvda over 10% of my portfolio', /^Yes/],
    ['is nvda over $200', /By price, no.*together, yes/],
    ['do i have more than $1000 in cash', /^Yes/],
    ['is crypto less than 5%', /^No/],
  ]);
});

test('leaving something out', () => {
  answers([
    ['how much do i have without nvda', /\$49,253\.90/, 49253.9],
    ['value of my holdings without etfs', /\$35,369\.45/, 35369.45],
    ['how much do i have in etfs excluding voo', /\$7,566\.30/, 7566.3],
    ['how much is my average position', /\$4,802\.78/], // 57,633.35 / 12
  ]);
  declines(['how much nvda do i have not counting voo', 'how much is my crypto without voo', 'how much are my etfs worth not']);
});

test('buying power that can’t be cash is never called cash', () => {
  assert.equal(cashState({ accountValue: 100, buyingPower: 10, invested: 90 }), 'ok');
  assert.equal(cashState({ accountValue: 1000, buyingPower: 500, invested: 900 }), 'margin');
  assert.equal(cashState({ accountValue: 1000, buyingPower: 10, invested: 900 }), 'uncovered');
  assert.equal(cashState({ accountValue: 850, buyingPower: -50, invested: 900 }), 'borrowed');
  assert.equal(cashState({ accountValue: 1000, buyingPower: null, invested: 900 }), 'no-cash');
  const m = 'margin-buying-power';
  declines(['how much cash do I have', 'split of my portfolio', 'how far off my targets am i', 'cash and crypto'], m, /margin/);
  answers([['how much is my account worth', /\$58,951\.90/], ['what percent of my portfolio is nvda', /16\.5%/], ['buying power', /\$41,318\.55 of buying power.*margin/], ['value of my holdings without cash', /\$57,633\.35/]], m);
  // 57,633.35 − 5,000 = 52,633.35; 9,698 of it is 18.4%.
  answers([['how much cash do i have', /borrowed \$5,000\.00/, -5000], ['how much is my account worth', /\$52,633\.35/], ['what percent of my portfolio is nvda', /18\.4%/]], 'negative-cash');
});

test('cash or holdings that were not read are not counted as zero', () => {
  declines(['cash', 'portfolio breakdown', 'how far off my targets am i'], 'no-buying-power', /couldn’t find your buying power/);
  answers([['what percent is nvda', /16\.5%/], ['how much is my account worth', /\$58,951\.90/]], 'no-buying-power');
  // 9,698 of the real 65,000.
  answers([['what percent is nvda', /14\.9%/], ['list my holdings', /may not be all of it/]], 'uncovered');
  declines(['portfolio breakdown', 'how far off my targets am i'], 'uncovered', /\$6,048\.10/);
  assert.throws(() => needWhole(bookOf('margin-buying-power')), /margin/);
});

test('a Returns & income read only counts while it matches the home page', () => {
  const stale = bookOf('stale-details'); // 40 NVDA on Nov 26, 52 now
  assert.throws(() => costOf(stale, 'NVDA'), /40 NVDA.*Nov 26, 2026.*52 now/);
  assert.throws(() => needAllReturns(stale), (e) => e.need.details === true);
  assert.equal(stale.returnOf('KO').shares, 45);
  // Priced as of now, not of the read: 52 × 186.50 − 52 × 71.24.
  assert.equal(needAllReturns(bookOf('default')).rows.find((r) => r.symbol === 'NVDA').totalReturn, 5993.52);
  // KO was sold: 16,682.02 − 506.25.
  assert.equal(needAllReturns(bookOf('sold-out')).totalReturn, 16175.77);
  assert.throws(() => needAllReturns(bookOf('partial-details')), /NVDA/);
});

test('History is only complete up to the day it was read', () => {
  const stale = bookOf('stale-details');
  const day = (m, d) => new Date(2026, m, d).getTime();
  assert.throws(() => needActivity(stale, day(11, 1), 'x'), (e) => e.need.details === true && /Nov 26/.test(e.message));
  assert.ok(needActivity(stale, day(9, 1), 'x', day(9, 31)).length > 0); // October is over and was read
  assert.ok(needActivity(bookOf('default'), day(11, 1), 'x').length > 0);
  assert.throws(() => needActivity(bookOf('history-2-months'), day(0, 1), 'x', NOW), /only read back to/);
});

test('one ticker for a coin and a fund, and two share classes for one name', () => {
  answers([['how much bitcoin do I have', /0\.042 BTC, worth \$3,706\.50/, 3706.5]], 'same-ticker');
  declines(['btc price', 'how much btc do i have'], 'same-ticker', /both BTC/);
  answers([['how much google do i have', /GOOGL \$1,900\.00 and GOOG \$960\.00: together \$2,860\.00/, 2860]], 'goog-googl');
});

test('two questions in one get two answers', () => {
  answers([
    ['how much NVDA do I have and how much is it up', /worth \$9,698\.00.*\$5,993\.52/],
    ['whats my balance, and am I up this month?', /\$58,951\.90.*\$1,074\.89/],
  ]);
  assert.equal(ask('How much cash do I have sitting around, and what % of everything is that?').parts.length, 1);
});

test('sectors are declined with the reason', () => declines(['how much do i have in tech', 'what sector am i heaviest in'], 'default', /which sector/));
