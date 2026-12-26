// Ask's what-ifs. Every expected number is worked by hand from the made-up
// account: NVDA 52 x 186.50 = 9,698.00 (paid 3,704.48), AAPL 28 x 271.30 =
// 7,596.40, VOO 24 x 612.40 = 14,697.60, BTC 3,706.50, holdings 57,633.35,
// cash 1,318.55, account 58,951.90.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { V } from '../fixtures/ask-variants.mjs';

const books = {};
const bookOf = (name = 'default') => (books[name] ??= makeBook(V[name]()));
const ask = (q, account, memory = null) => calculate(q, bookOf(account), memory);
const shown = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' | ');
/** Each row: question, the numbers that must be among the values (signed), and words the headline must have. */
const answers = (rows, account) => {
  for (const [q, values, re] of rows) {
    const r = ask(q, account);
    assert.equal(r.status, 'answered', `${q} -> ${shown(r)}`);
    for (const v of [values].flat()) assert.ok(r.parts.some((p) => p.values.some((x) => Math.abs(x.v - v) < 0.006)), `${q}: wanted ${v}, got ${JSON.stringify(r.parts[0].values)}`);
    if (re) assert.match(shown(r), re, q);
  }
};
const declines = (list, account) => { for (const q of list) assert.equal(ask(q, account).status, 'declined', `${q} -> ${shown(ask(q, account))}`); };

test('one move, and several at once', () => {
  answers([
    ['if nvda drops 20% what happens to my account', [-1939.6, 57012.3]],
    ['NVDA drops 20% and AAPL rises 10%', [-1179.96, 57771.94]], // -1,939.60 + 759.64
    ['if nvda falls 20% and apple 10%', -2699.24], // -1,939.60 - 759.64
    ['if tesla doubles and nvidia halves', -2443], // +2,406 - 4,849
    ['if stocks drop 10% but nvda rises 5%', -1711.6], // -2,196.50 + 484.90
    ['if nvda drops 20% and everything else goes up 5% whats my account worth', [457.17, 59409.07], /^Your account would be worth \$59,409\.07/], // -1,939.60 + 5% of 47,935.35
    ['if everything drops 10% and nvda drops 20%', -6733.14], // -4,793.54 - 1,939.60: the closer word wins
    ['if my top 3 holdings drop 10%', -3199.2], // VOO + NVDA + AAPL = 31,992.00
    ['a 20% market crash', -10785.37], // 53,926.85 without crypto
    ['if nvda drops half', -4849],
    ['if my cash doubles', 1318.55],
  ]);
  declines(['how much would nvda have to fall to be 10% of my portfolio', 'if any of my stocks drop 10%', 'if nvda drops 10% or 20%', 'if nvda drops 10% and nvda drops 20%', 'what if nvda or voo falls 10%', 'what if nvda and voo fall 10% and 20%', 'if nvda drops 200%', 'if everything else drops 10%', 'if half my stocks drop 10%']);
});

test('what is left out stays put', () => {
  answers([
    ['if everything except nvda drops 10%', -4793.54, /leaving out NVDA/], // 47,935.35
    ['if everything else but nvda drops 10%', -4793.54],
    ['if everything drops 10% but nvda', -4793.54],
    ['if all but voo drops 10%', -4293.58],
    ['what if stocks drop 10% but not nvidia', -2196.5], // 31,662.95 - 9,698.00
    ['if everything drops 10% without crypto', -5392.69],
    ['if stocks fall 10% and crypto stays flat', -3166.3],
    ["stocks and etfs drop 20% but crypto and cash don't", -10785.37],
  ]);
  declines(["if nvda doesn't drop 10%", "if I don't buy 5 nvda", 'what if the dollar drops 10%', 'if my dividend doubles', 'if my nvda gain doubles', 'nvda fell 10%, how much did i lose', 'nvda dropped 10% today']);
});

test('the headline answers what was asked', () => {
  answers([
    ["if BTC goes to 100k what's my account worth", [59445.4, 4200], /^Your account would be worth \$59,445\.40/], // 0.042 x 100,000 is 493.50 more
    ['how much would my apple be worth if it went up 20%', 9115.68, /^Your AAPL would be worth \$9,115\.68/],
    ['if nvda is at 250 what is my position worth', 13000, /^Your NVDA would be worth \$13,000\.00/],
    ['if everything drops 10% how much is nvda worth', 8728.2, /^Your NVDA would be worth \$8,728\.20/],
    ['what percent of my portfolio would nvda be if it doubled', 28.2536, /^Your NVDA would be 28\.3% of your portfolio/], // 19,396 / 68,649.90
    ['if apple goes to 300 how much am i up overall', [3287.2, 17485.62]], // 16,682.02 + 803.60
    ['what would my total return be if everything dropped 20%', 5155.35], // 16,682.02 - 11,526.67
  ]);
});

test('a share price for one or several holdings', () => {
  answers([
    ['if nvda drops to $150 how much do i lose', [-1898, 4095.52]], // 7,800 - 9,698; 7,800 - 3,704.48
    ['if nvda hits 200 and aapl hits 300', 1505.6], // 702.00 + 803.60
    ['if nvda falls by $20', [-1040, 166.5]],
  ]);
  declines(['if nvda drops 20', 'if nvda drops 10% to 150', 'if voo hits 700 and it drops']);
});

test('"my account" moves with its cash; "everything" and "my portfolio" are the holdings, and say so', () => {
  answers([['if my account drops 10%', -5895.19], ['if everything drops 10%', -5763.34, /not cash/]]);
  const p = ask('if my portfolio drops 10%').parts[0];
  assert.match(p.headline, /\$5,763\.34/);
  assert.match(p.notes.join(' '), /−\$5,895\.19/);
});

test('one amount never shows two ways', () => {
  // 10% of 57,633.35 is 5,763.335: half a cent, rounded the same in every place.
  const p = ask('if everything drops 10%').parts[0];
  const all = [p.headline, ...p.steps].join(' ');
  assert.ok(!/5,763\.33|53,188\.57/.test(all), all);
  assert.ok(p.steps.includes('$58,951.90 − $5,763.34 = $53,188.56'));
  assert.equal(p.values[0].v, -5763.34);
});

test('buying: dollars or shares, and whether the cash is enough', () => {
  answers([
    ['put 500 into voo', [500, 818.55]],
    ['do I have enough cash to buy 3 shares of nvda', [559.5, 759.05], /^Yes/],
    ['can i afford 8 more shares of apple with the cash i have? if not how much am i short', [2170.4, 851.85], /^No/],
    ['how much do I need to buy 10 shares of nvda', [1865, 546.45]],
    ['put $1000 in voo and $500 in nvda', [1500, 181.45]],
    ['if i buy 10 more nvda what will my average cost be', 89.8303, /^Your average cost would be \$89\.83/], // (3,704.48 + 1,865) / 62
    ['how many nvda shares to buy to get my average to $100', 17.289], // (5,200 - 3,704.48) / 86.50
    ['put half my cash in voo', 659.28],
    ['how much is 10 shares of nvda', 1865],
    ['how many shares of voo can i buy with my cash', 2]
  ]);
  // Doubling a position is buying as much again, not the price doubling.
  answers([['if i double my nvda position', [9698, 52]]]);
  declines(['buy 1000 of nvda', 'buy 1000 nvda', 'add 10 to nvda', 'if i invest $1000 in amazon', 'did i buy 5 nvda', 'do i have enough cash']);
  assert.match(shown(ask('buy 1000 of nvda')), /\$1,000\.00 or 1,000 shares/);
});

test('"10 more" leans on the holding in the last answer, or asks which', () => {
  const q = 'what would my average cost be if I bought 10 more';
  assert.match(shown(ask(q)), /Which holding/);
  assert.match(shown(ask(q, 'default', { sym: 'NVDA' })), /^Your average cost would be \$89\.83/);
});

test('selling, at today’s price or a given one', () => {
  answers([
    ['sell nvda at $200', [10400, 6695.52]],
    ['if i sold 10 shares of nvda at 200 how much would i get', [2000, 1287.6]], // 2,000 - 712.40
    ['sell half my nvda', 4849],
    ['sell everything except nvda', [47935.35, 10688.5]], // 16,682.02 - 5,993.52
    ['if i sell nvda and aapl how much do i get', [17294.4, 8477.12]],
    ['how much cash would i have if i sold nvda', 11016.55, /^You’d have \$11,016\.55 in cash/],
    ['if i sell half my nvda what percent of my portfolio is it', 8.2253],
    ['sell 60 nvda', 52, /only have 52/],
  ]);
  declines(['sell all but 10 nvda', 'sell nvda and voo at 200', 'sell 150% of aapl', 'sell 0 aapl', 'how much tax if i sell nvda', 'if nvda drops 10% should i sell']);
});

test('trimming to a share, and selling one to buy another', () => {
  answers([
    ['trim nvda to 10% of my portfolio', [3802.81, 20.3904]], // 9,698.00 - 5,895.19
    ['trim nvda by 10%', 969.8],
    ['buy schd up to 6% of my portfolio', 517.61], // 3,537.11 - 3,019.50
    ['how much voo do i need to buy to make it 30% of my portfolio', 4268.53], // (17,685.57 - 14,697.60) / 0.7, more than the cash
    ['sell enough nvda to buy 5 voo', 16.41823], // 3,062.00 / 186.50
    ['sell nvda to buy voo', [9698, 15.836055]],
    ['sell 10 nvda and buy 5 aapl', [1865, 1356.5, 508.5]],
    ['how much aapl do i need to sell to buy 10 voo', 22.57279],
  ]);
});

test('break-even and goals', () => {
  answers([
    ['how much does disney have to rise to break even', 32.5581],
    ['how much do i need to break even', [16682.02, 32.5581, 7.9407], /already past break-even/],
    ['how far am I from $100k', 41048.1],
    ['how much more do I need to reach $100,000', 41048.1],
    ['how much does nvda have to rise to be worth $20,000', [106.228, 384.6154]],
    ['how much would nvda have to rise for my account to reach $65,000', [62.3644, 302.8096]], // 6,048.10 / 52 a share
    ['how much must nvda rise to hit $200', 7.2386],
  ]);
  declines(['how much does nvda have to rise to be worth $200', 'when will i break even on disney', "how much would i have if i hadn't bought tesla"]);
});

test('accounts whose numbers don’t add up', () => {
  // Buying power that is mostly margin: the account is still 58,951.90, and cash is unknown.
  answers([['if nvda drops 20% what happens to my account', 57012.3], ['can i buy 5 nvda', 932.5]], 'margin-buying-power');
  assert.ok(!/cash covers/.test(shown(ask('can i buy 5 nvda', 'margin-buying-power'))));
  declines(['do i have enough cash to buy 5 nvda', 'if my cash doubles'], 'margin-buying-power');
  answers([['if everything drops 10%', 46870.01]], 'negative-cash');
  answers([['if nvda drops 20% what happens to my account', 63060.4]], 'uncovered');
  declines(['can I buy 5 disney', 'break even on disney', 'if disney hits 100', 'how many shares of disney can I buy with $100'], 'to-zero');
  declines(['sell all my btc', 'if btc drops 10%'], 'same-ticker');
  assert.ok(!/gain|loss/.test(shown(ask('sell everything', 'same-ticker'))));
  answers([['if google drops 20%', -572]], 'goog-googl');
});

test('what-ifs without the small words', () => {
  answers([
    ['btc at 200k?', 4693.5], // 0.042 x (200,000 − 88,250)
    ['btc to 150000 profit', 2593.5],
    ['aapl to 300', [803.6, 8400]], // 28 x 28.70
    ['tesla to 1000', 2594], // 5 x 518.80
    ['nvda -10%', -969.8], ['all -10%', -5763.34], ['btc +25% new total', 59878.53], ['market down 10', -5392.69],
    ['if btc 10x', 33358.5], // nine times 3,706.50 more
    ['if btc goes up 5k', 210], ['if ko goes up 50 cents', 22.5], ['if nvda drops a dollar', -52],
    ['if nvda drops another 10% how much left', 8728.2, /^Your NVDA would be worth/],
  ]);
  declines(['if nvda drops 10', 'schd to 200', 'voo to 30', 'nvda down 10% today', 'is nvda down 10%', 'nvda was at 200', 'nvda dropped 10%', 'btc 0.1', 'nvda 52', '-10%']);
});

test('buying up to a number of shares, and down to one', () => {
  answers([
    ['how much I must buy to have 50 shares of KO', [5, 350.75], /^Buy 5 more KO/],
    ['buy enough voo to have 30', [6, 3674.4]], ['how much btc to have 0.1', [0.058, 5118.5]], ['how many more ko to get to 100', 55], ['buy apple until i have 30', [2, 542.6]],
    ['to have 100 shares of schd how many do i need', 0, /^You already have 110 SCHD, 10 more/],
    ['sell ko to have 20 shares', [25, 1753.75], /^Sell 25 KO/],
    ['buy 50 ko', 3507.5], // 50 more, as said
  ]);
  declines(['do i have 50 shares of ko', 'when did i have 50 shares of ko']);
});

test('another share, and money turned into shares', () => {
  answers([
    ['can i afford another share of voo', [612.4, 706.15], /^Yes/], ['can i buy a whole bitcoin', 88250, /^No/], ['do i have enough for another apple share', 271.3, /^Yes/], ['can i get another share of schd', 27.45, /^Yes/],
    ["two more shares of VOO, what's my average", 467.2], // (10,922.40 + 1,224.80) ÷ 26
    ['if i buy 500 of voo how many shares is that', 0.81646], ['how much btc can i buy with 1000', 0.011331], ['how much voo for 50 bucks', 0.081646],
    ['buy 500 of btc whats my new average', 64591.49], // 500 bitcoins would be $44 million: dollars
    ['AAPL cost basis after buying 5 @ 271.3', [196.04, 6469.3]], // (5,112.80 + 1,356.50) ÷ 33
  ]);
  declines(['buy 1000 of schd whats my average', 'how much nvda did i buy for 500', 'can i afford a house', 'how much nvda is in 1000 of voo', 'did i buy another share of voo']);
});

test('one holding for another', () => {
  answers([
    ['sell all my nvda for btc', [9698, 0.109892], /which buys 0\.109892 BTC/], ['sell half my tesla for voo', 1203], ['if i put my nvda money in btc how much btc', 0.109892], ['move all my dis into schd', 1006.2], ['convert my cash to btc', 0.014941],
    ['1 share of nvda in btc', 0.002113], ['0.01 btc in dollars', 882.5], ['msft 11 shares at 484.20 total', 5326.2],
    ['sell 10 NVDA and buy VOO with proceeds, new weights', [13.28738, 28.09511]], // 7,833.00 and 16,562.60 of 58,951.90
  ]);
  declines(['i swapped nvda for voo last week', 'swap voo', 'buy nvda and voo', 'which should i swap for voo']);
});

test('selling a side, for a sum, or for what was paid', () => {
  answers([
    ['sell all the losers how much cash', [2725.2, 4043.75]], ['if i get rid of all my winners', [54908.15, 17146.12]], ['if i dump dis and O how much loss do i realize', -464.1], ['sell 0.02 btc whats left', 0.022, /^You’d have 0\.022 BTC left/],
    ['how much btc should i sell to get my initial investment back', [2578.8, 1127.7]], ['sell enough nvda to get 2000', 10.723861], ['how much disney to sell to get my money back', 327.6, /wouldn’t get it back/],
  ]);
  declines(['what was the total gain from the TSLA sale', 'should i sell my losers', 'did i sell any losers', 'what did i realize on dis']);
});

test('weights: a group, a count of shares, and new money', () => {
  answers([
    ['how much would I have to sell of stocks to hit 40%', 8082.19], // 31,662.95 − 23,580.76
    ['get crypto to 10%', 2431.88], // (5,895.19 − 3,706.50) ÷ 0.9: more than the cash there is
    ['NVDA at 10% weight means how many shares', [3802.81, 31.609598]], ['shares of VOO to reach 30%', 4268.53],
    ['how much new money to bring NVDA under 15% without selling', 5701.43], // 9,698 ÷ 0.15 − 58,951.90
    ["if I add 5000 cash what's NVDA's weight", 15.164522], // 9,698 ÷ 63,951.90
  ]);
  declines(['nvda is 10% of my portfolio', 'voo at 10% off']);
});

test('money put in or taken out', () => {
  answers([['add 500', 59451.9], ['whats left in my account if i take out 1000', [57951.9, 318.55]], ['can i take out 2000', 681.45, /^Not from cash alone/], ['if i deposit 5000 whats my balance', 63951.9], ['to 60k', 1048.1], ['goal 100000', 41048.1]]);
  declines(['i added 500', 'did i add 500', 'i took out 300', 'invest 500', 'i put 500 in voo how much is it now', 'to 10%', 'my target is 10%']);
});

test('a price for the account, or for a gain', () => {
  answers([
    ['how much does nvda need to go up for me to have 60k', 206.66], // 186.50 + 1,048.10 ÷ 52
    ['how much do i need nvda to rise to make 1000', 205.73], // 186.50 + 1,000 ÷ 52
    ['what btc price makes my bitcoin worth 5000', 119047.62], ['btc needs to be what price for my stack to be worth 10k', 238095.24],
    ['how much does nvda need to reach 200', 7.238606],
  ]);
});

test('a dividend raised or cut, and an amount a share', () => {
  answers([
    ['What if SCHD cut its dividend in half?', [57.07, 114.14]], // 3,019.50 x 3.78%
    ['if realty income cut its dividend by 25% how much less would i get', -24.24], ['if ko raises its dividend 5%', 4.59],
    ['if ko raises its dividend by 5 cents a share', [2.25, 9]], ['ko pays 0.51 a share how much is that for me', 22.95], ['if apple rises by $5 a share how much do i gain', 140],
  ]);
  declines(['did schd cut its dividend', "if nvda's dividend goes to 10 cents a share"]);
});

test('a price and an amount with nothing named is no crash', () => { assert.ok(ask('what price gets me to $20k total').status); });
