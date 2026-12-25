// Ask's answers about one thing against another: the account measured in a
// holding, ratios, shares without cash, targets, what funds share, wash-sale
// checks, and the near misses beside each. Worked by hand from the made-up
// account (values at the top of calc-holdings.test.mjs): $58,951.90 in all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { V } from '../fixtures/ask-variants.mjs';

const books = {};
const ask = (q, v = 'default') => calculate(q, books[v] ??= makeBook(V[v]()));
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
const declines = (qs, re = /./, v) => { for (const q of qs) { assert.equal(ask(q, v).status, 'declined', `${q}: ${said(q, v)}`); assert.match(said(q, v), re, q); } };

test('cash, in the words people use for it', () => {
  for (const q of ['how much cash do i have left', 'cash left', 'money available', 'how much is free for buy', 'how much cash is sitting idle', 'how much can i spend', 'how much do i have to invest', 'how much is left in cash', 'cash position']) answers([[q, /^You have \$1,318\.55 in cash/, 1318.55]]);
  // "Money left" can mean all of it.
  answers([['how much money do i have left', /1,318\.55/]]);
  declines(['how much of my cash is in nvda', 'how much do i have left to pay', 'what did i have available last month']);
  answers([['how much cash left if i buy 1 voo', /\$706\.15 left/]]); // 1,318.55 − 612.40
});

test('the account, or a holding, measured in another one', () => {
  answers([
    ['how many btc is my whole account', /worth 0\.66801 BTC/, 58951.9 / 88250],
    ['my portfolio in voo shares', /worth 96\.2637 VOO/, 58951.9 / 612.4],
    ['what would my entire portfolio be in bitcoin', /0\.66801 BTC/],
    ['how many shares of apple could my whole account buy', /217\.2941 AAPL/], // ÷ 271.30
    ['convert my cash to btc', /0\.014941 BTC/], // 1,318.55 ÷ 88,250
    ['how many voo is my nvda worth', /15\.8361 VOO/], // 9,698 ÷ 612.40
    ['1 share of nvda in btc', /0\.002113 BTC/], // 186.50 ÷ 88,250
    ['how much btc is 5% of my portfolio', /0\.033401 BTC/], // 2,947.595 ÷ 88,250
    ['200 in nvda how much is that', /1\.072386 shares/, 200],
    ['how much apple is 500 dollars', /1\.842978 shares/],
    ['0.01 btc in dollars', /\$882\.50/, 882.5],
    ['how many sats do i have', /4,200,000 sats/],
  ]);
  // How much of it you have, not what the account would buy.
  for (const q of ['how much of my account is in nvda', 'is my whole account in nvda', 'how much is my position in nvda', 'everything i have in nvda', 'my nvda in my account']) answers([[q, /You have 52 shares of NVDA, worth \$9,698\.00/]]);
  declines(['nvda to apple', 'how many btc did i get from my nvda', 'i have 200 in nvda', 'my account in eth']);
});

test('one against the other: times, minus, percent more', () => {
  answers([
    ['how many times bigger is voo than nvda', /VOO is 1\.52 times NVDA/, 14697.6 / 9698],
    ['is voo twice nvda', /^No: VOO is 1\.52 times/],
    ['ratio of stocks to ETFs', /1\.42 times your ETFs.*59% to 41%/],
    ['NVDA / total', /16\.45% of your account/],
    ['what percent bigger is voo than nvda', /51\.6% more/],
    ['NVDA value minus AAPL value', /\$2,101\.60/, 2101.6],
    ['aapl minus nvda', /−\$2,101\.60/, -2101.6],
    ['difference in value between VOO and NVDA', /\$4,999\.60/, 4999.6],
    ['cash plus crypto', /together \$5,025\.05/, 5025.05],
  ]);
  answers([['how many times did i buy nvda', /2 buys/], ['how many times my money did i make on nvda', /2\.62 times what you paid/, 9698 / 3704.48]]);
  declines(['ratio of gains to losses', 'nvda minus 10%', 'nvda minus 5 shares']);
});

test('shares of what is left when something is taken out', () => {
  answers([
    ['weight of NVDA excluding cash', /NVDA is 16\.8% of your holdings.*16\.5%/, 9698 / 57633.35 * 100],
    ['nvda % ex-cash', /16\.8%/],
    ['my allocation without cash', /ETFs 38\.6%, Stocks 54\.9% and Crypto 6\.4%/, 22263.9 / 57633.35 * 100],
    ['total without cash', /\$57,633\.35/],
    ['make me the total of all without bitcoin', /\$55,245\.40/, 55245.4], // 58,951.90 − 3,706.50
    ['everything but crypto, how much is it worth', /\$55,245\.40/],
    ['top 3 holdings excluding voo', /NVDA.*AAPL.*MSFT.*\$22,620\.60/, 22620.6],
    ['what percent of my account is in dividend stocks', /86\.1%.*9 holdings/, 50766.45],
  ]);
  // With margin the cash isn't known, but the holdings are.
  answers([['weight of nvda excluding cash', /16\.8%/]], 'margin-buying-power');
  assert.match(said('gains without nvda'), /up \$10,688\.50/);
});

test('place and size, with little said', () => {
  answers([
    ['biggest', /VOO: \$14,697\.60/], ['smallest', /PLTR: \$754\.40/], ['the most big position', /VOO/], ['my most little position', /PLTR/],
    ['btc rank in my portfolio', /BTC is number 6 of your 12/, 6], ['whats my second biggest', /NVDA/], ['top 3 weights combined', /54\.3%/],
    ['which company I have more shares', /NVDA: 52/], ['how many different things do i have', /12 positions/, 12], ['how many etfs and stocks', /11 in all/, 11],
    ['how many shares do i own in total', /336 shares/, 336], // 24+52+28+11+18+45+110+5+30+9+4
    ['cheapest stock i own', /SCHD is the cheapest, at \$27\.45/],
    ['how many holdings are under 1000', /1 holding \(PLTR/],
  ]);
  declines(['second biggest loser', 'third biggest dividend payer', 'which stock is up more']);
});

test('how much is too much is never decided, only measured', () => {
  answers([
    ['is nvda too big a part of my account', /16\.5% of your portfolio.*25% or more, and this is under.*your call/],
    ['do i have too much crypto', /6\.3%.*target for it is 5%, so that’s 1\.3 points over/],
    ['do i have too much in one stock', /VOO is 24\.9%/],
    ['HHI concentration', /out of 10,000/],
  ]);
  declines(['is that a lot', 'is 16% a lot', 'is it good', 'is 58000 a good amount to have', 'is nvda safe', 'is apple expensive'], /yours to judge/);
  declines(['did i pay too much for nvda']);
});

test('percents of the account by the year, and of a gain', () => {
  answers([
    ['If I withdraw 4% a year how much is that', /\$2,358\.08.*\$196\.51 a month/, 2358.08, 196.51],
    ['4% rule on my portfolio', /\$2,358\.08/],
    ['what would my cash earn at 4%', /\$52\.74 a year/, 52.74], // 1,318.55 × 4%
    ['what is 15% of my total gain', /\$2,502\.30/, 2502.3], // 16,682.02 × 15%
    ['msft 11 shares at 484.20 total', /\$5,326\.20/, 5326.2],
  ]);
});

test('getting to a share of the portfolio', () => {
  answers([
    // 10% is 5,895.19; 3,706.50 is held. With new money: 2,188.69 ÷ 0.9.
    ['get crypto to 10%', /\$2,188\.69 more.*\$2,431\.88/, 2188.69, 2431.88],
    ['how much would I have to sell of stocks to hit 40%', /\$8,082\.19 less/, 8082.19],
    ['NVDA at 10% weight means how many shares', /31\.6096 shares.*20\.3904 shares/, 3802.81],
    ['shares of VOO to reach 30%', /4\.8791 shares/, 2987.97],
    // 9,698 ÷ 15% = 64,653.33, less 58,951.90.
    ['how much new money to bring NVDA under 15% without selling', /\$5,701\.43 of new money/, 5701.43],
    ['get nvda under 20%', /already under 20\.0%/],
    ['if I add 5000 cash what’s NVDA’s weight', /15\.2%/, 9698 / 63951.9 * 100],
    ['rebalance to 50/40/5/5', /\$7,212\.05 more in ETFs, \$8,082\.19 less in Stocks/, 7212.05],
    ['rebalance to 60% etfs 30% stocks 5% crypto 5% cash', /\$13,107\.24 more in ETFs/],
    // Stocks at 40% need an account of 31,662.95 ÷ 0.4 = 79,157.38.
    ['how to rebalance with 1000 new money', /into ETFs.*into cash.*\$20,205\.48/, 20205.48, 1000 * 7712.05 / (7712.05 + 1679.05)],
    ['what do I need to buy to hit my targets', /^ETFs are 12\.2 points under/, 7212.05],
    ['how do i rebalance', /ETFs are 12\.2 points under/],
    ['which class is most off target', /^Stocks are 13\.7 points over/],
  ]);
  assert.doesNotMatch(said('what do I need to buy to hit my targets'), /Stocks/);
  declines(['rebalance to 60/40', 'nvda up to 10%', 'voo is off 10%', 'should i rebalance']);
});

test('what two funds share, and which one holds more of a company', () => {
  answers([
    // The smaller weight of HD, ABBV, KO, CSCO, CVX and PEP: .6 + .6 + .4 + .4 + .4 + .3.
    ['do voo and schd overlap', /2\.7% of VOO and SCHD/, 2.7, 6],
    ['VOO + QQQM overlap', /VOO and QQQM is the same/],
    ['do my funds overlap', /VOO and QQQM.*VOO and SCHD.*QQQM and SCHD/],
    ['which stocks are in both voo and qqqm', /NVDA, MSFT, AAPL/],
    ['how much nvda is in my etfs', /^You own about \$1,482\.14 of NVDA through VOO \(\$1,072\.92, 7\.3% of the fund\)/, 1482.14],
    ['biggest company once you look through my funds', /NVDA: about \$11,180\.14/],
    ['top 5 in voo', /META 3\.0%\.$/],
    ['whats my blended expense ratio', /0\.058%/, 11.23], // 11.23 ÷ 19,244.40
    ['which is cheaper voo or qqqm', /^VOO charges the least.*By share price, QQQM/],
  ]);
  declines(['are my dividends similar to last year', 'is my account the same as yesterday', 'what does robinhood charge']);
});

test('buys near a sale, without a verdict it can’t give', () => {
  answers([
    ['did I buy DIS within 30 days of selling', /^No: you didn’t buy.*DIS up to Dec 27, 2026/, 1, 0],
    ['any wash sales', /^No: .*any of your 2 sales/, 2, 0],
    ['how much can i write off', /only write off a loss once you sell.*\$464\.10 together/, -464.1],
  ]);
  // Oct 18 is where that History starts: a buy before the Oct 19 sale could be missing.
  assert.match(said('any wash sales', 'history-2-months'), /your sale \(DIS on Nov 27, 2026\)/);
});

test('earnings dates in other words, and past ones said to be out of reach', () => {
  answers([['earnings', /TSLA reports first/], ['when microsoft publish results', /MSFT is expected to report/], ['what day apple announce', /AAPL is expected/], ['days until apple earnings', /in 37 days/, new Date(2027, 0, 22).getTime()]]);
  declines(['did apple report yet', 'when did nvda last report'], /only see the dates of coming reports/);
  declines(['my results this month']);
});

test('capitals that are not tickers, and things the pages never show', () => {
  answers([['Q1 dividends', /\$132\.72/, 132.72], ['H1 dividends', /first half|H1|2026/], ['how much O do i have', /30 shares of O/], ['o down how much', /\$136\.50/]]);
  for (const q of ['IRR', 'XIRR', 'CAGR of my account', 'what’s my IRR since november']) assert.match(said(q), /weighted.*(?:too short to turn into a yearly rate|a year)|saved snapshots/, q);
  declines(['CAGR of nvda'], /for your whole account/);
  declines(['how much is my account in euros', 'how much I have in pesos'], /no exchange rates/);
  assert.match(said('how much do i have in bonds'), /^No bond funds among your holdings/);
  declines(['how much I have in american companies'], /which country/);
  for (const q of ['IRR', 'EOY balance', 'ZZQ', 'PDA, what are the stock prices', 'ZZQ of my account']) assert.doesNotMatch(said(q), /You don’t hold any/, q);
  assert.equal(said('do i own any RDDT'), 'You don’t hold any RDDT.');
});
