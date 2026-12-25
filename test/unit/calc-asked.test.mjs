// The sentences Ask reads as a whole, on a small made-up account whose sums are
// easy to do by hand. Every expected number was worked out from the lists
// below, not from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculate, makeBook } from '../../extension/data/calculator.js';

const NOW = new Date(2026, 11, 16, 15).getTime(); // Wednesday, Dec 16, 2026
const at = (y, m, d, h = 0) => new Date(y, m - 1, d, h).getTime();
const NAMES = { AAA: 'Alpha Corp', FND: 'Broad Fund', ZIP: 'Zip Inc', QRS: 'Quarry Systems', GON: 'Gone Ltd' };
const item = (kind, date, amount, more = {}) => ({ kind, date, amount, symbol: null, name: null, shares: null, price: null, status: 'done', ...more });
const pays = (sym, date, amount) => item('dividend', date, amount, { symbol: sym, name: NAMES[sym] });
const trade = (kind, sym, date, shares, price) => item(kind, date, shares * price, { symbol: sym, name: NAMES[sym], shares, price });

// This year $77: AAA 10 + 10 + 12 = 32, FND 20 + 25 = 45.
const DIVIDENDS = [pays('AAA', at(2026, 6, 1), 10), pays('AAA', at(2026, 9, 1), 10), pays('AAA', at(2026, 12, 1), 12), pays('FND', at(2026, 7, 15), 20), pays('FND', at(2026, 10, 15), 25)];
const OTHER = [
  item('interest', at(2026, 10, 1), 2), item('interest', at(2026, 11, 2), 3),
  trade('sell', 'AAA', at(2026, 11, 10), 2, 25), trade('buy', 'AAA', at(2026, 12, 1), 4, 55),
  trade('buy', 'FND', at(2026, 6, 11), 1, 110), trade('sell', 'ZIP', at(2026, 12, 10), 5, 18),
  trade('buy', 'QRS', at(2026, 2, 2), 3, 100), trade('sell', 'QRS', at(2026, 5, 5), 3, 120),
];
const position = ([symbol, kind, quantity, price]) => ({ symbol, kind, quantity, price, changePct: 0 });
const day = (d, aaa, fnd, zip, cash) => { const positions = [['AAA', 'stock', 10, aaa], ['FND', 'etf', 4, fnd], ['ZIP', 'stock', d < 10 ? 10 : 5, zip]].map(position); return { readAt: at(2026, 12, d, 16), accountValue: positions.reduce((n, p) => n + p.quantity * p.price, 0) + cash, cash, coverage: 1, today: null, positions }; };

/** AAA 10 x $60 = 600, FND 4 x $100 = 400, ZIP 5 x $20 = 100, cash 100: $1,200. */
function account(change = () => {}) {
  const positions = [['AAA', 'stock', 10, 60, -2], ['FND', 'etf', 4, 100, 1], ['ZIP', 'stock', 5, 20, -0.5]].map(([symbol, kind, quantity, price, changePct]) => ({ symbol, kind, quantity, price, changePct, value: quantity * price }));
  const cost = { AAA: 40, FND: 125, ZIP: 10 }; // $400, $500 and $50
  const yields = { AAA: 2, FND: 5 }; // $12 and $20 a year
  const reports = { AAA: at(2027, 1, 19), ZIP: at(2027, 1, 25) };
  const holdings = Object.fromEntries(positions.map((p) => {
    const [value, paid] = [p.value, cost[p.symbol] * p.quantity];
    return [p.symbol, { name: NAMES[p.symbol], shares: p.quantity, averageCost: cost[p.symbol], dividendYield: yields[p.symbol] ?? null, dividends: DIVIDENDS.filter((x) => x.symbol === p.symbol).reverse(), earnings: reports[p.symbol] ? { date: reports[p.symbol], timing: 'After-Hours' } : null, exDate: null, payDate: null, incomeThisYear: 0,
      position: { marketValue: value, shares: p.quantity, averageCost: cost[p.symbol], totalReturn: { amount: value - paid, pct: (value / paid - 1) * 100 }, todayReturn: null } }];
  }));
  // Price moves: Dec 13 +20, Dec 14 +10, Dec 15 -10 - 4 + 5.50 = -8.50, Dec 16 -20 + 4 - 0.50 = -16.50.
  const records = [day(9, 58, 101, 17, 60), day(12, 60, 100, 19, 100), day(13, 62, 100, 19, 100), day(14, 63, 100, 19, 100), day(15, 62, 99, 20.1, 100), { ...day(16, 60, 100, 20, 100), readAt: NOW }];
  const a = {
    now: NOW, records, targets: null,
    snap: { readAt: NOW, accountValue: 1200, buyingPower: 100, coverage: 1, today: { amount: -8.79, pct: -0.7 }, positions, url: 'https://robinhood.com/?classic=1' },
    details: { readAt: NOW, holdings, warnings: [], income: { pending: [], coversSince: at(2025, 12, 20) }, activity: [...DIVIDENDS, ...OTHER].sort((x, y) => y.date - x.date) },
  };
  change(a);
  return a;
}
const book = makeBook(account());
const say = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' | ');
/** [question, the values its answer must have, in any order, or a pattern for what it says]. */
function answers(list, b = book) {
  for (const [q, values, match] of list) {
    const r = calculate(q, b);
    assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
    const got = r.parts.flatMap((p) => p.values.map((v) => v.v));
    for (const v of [].concat(values)) assert.ok(got.some((x) => Math.abs(x - v) < 0.006), `${q}: no ${v} in ${got.join(', ')}. ${say(r)}`);
    if (match) assert.match(say(r), match, q);
  }
}
function declines(list, match, b = book) {
  for (const q of list) { const r = calculate(q, b); assert.equal(r.status, 'declined', `${q}: ${say(r)}`); if (match) assert.match(say(r), match, q); }
}

test('sales against the average cost at the time', () => {
  // AAA now: 10 at $40, $400. Before the buy of 4 at $55 it was 6 for $180, $30 each, and a sale doesn't change that.
  answers([
    ['How much did I make on the AAA I sold?', [-10, 50, 60, 30], /^You lost.*against your average cost at the time/], // 2 x (25 - 30)
    ['How much did I make on the ZIP I sold?', [40, 90, 50], /^You made/], // 5 x (18 - 10)
    ['How much did I make on my last sale?', 40, /ZIP/],
    ['How much did I make on the QRS I sold?', 60, /bought for \$300\.00 and sold for \$360\.00/], // all of it on record, so exact
    ['How much did I make on everything I sold?', [90, 40, 60, -10, 500, 410, 90 / 410 * 100], /your 3 sales/],
    ['How much did I make on everything I sold this month?', [40, 1]],
    ['How much did I make on everything I sold in October?', 0, /You sold nothing/],
  ]);
});

test('a sale whose cost isn’t on record gives no total, but says what is known', () => {
  const gone = makeBook(account((a) => { a.details.activity.push(trade('sell', 'GON', at(2026, 1, 10), 2, 30)); }));
  declines(['How much did I make on everything I sold?'], /not every GON buy is on your History page.*ZIP \+\$40\.00 and AAA −\$10\.00/, gone);
  declines(['How much did I make on the GON I sold?'], /Not every GON buy/, gone);
  answers([['How much did I make on everything I sold this month?', 40]], gone);
  declines(['How much did I make on the FND I sold?'], /don’t see a sale of FND/);
});

test('trades that don’t explain the shares held give no average cost', () => {
  // A snapshot from Dec 9 with 20 AAA, where the trades say 10.
  const moved = makeBook(account((a) => { a.records[0].positions[0].quantity = 13; a.records[0].accountValue += 174; }));
  declines(['How much did I make on the AAA I sold?', 'What was my average cost for AAA before my last buy?'], /Something else changed your shares/, moved);
  // Bought at $400, before the snapshots, and $60 now: a fall or a split, which isn't known.
  const split = makeBook(account((a) => { a.details.activity.push(trade('buy', 'AAA', at(2026, 3, 3), 1, 400)); }));
  declines(['Which of my purchases did worst?'], /can’t tell whether its price fell since or its shares were split/, split);
  answers([['Which of my purchases did best?', 5 / 55 * 100], ['How much did I make on the AAA I sold?', -10]], split); // neither needs that buy
});

test('what was sold, at today’s prices', () => {
  answers([
    ['How much would the AAA I sold be worth now?', [120, 70, 50], /more than you got/], // 2 x 60
    ['How much would the ZIP I sold be worth now?', [100, 10, 90]], // 5 x 20
    ['How much would everything I sold this month be worth now?', [100, 10]],
  ]);
  declines(['How much would everything I sold be worth now?'], /don’t hold QRS any more.*\$220\.00/);
  declines(['How much would the QRS I sold be worth now?'], /don’t have its price now/);
});

test('purchases, and what one did to the average cost', () => {
  answers([
    ['Which of my purchases did best?', [5 / 55 * 100, 20], /4 AAA bought on Dec 1, 2026 at \$55\.00/],
    ['Which of my purchases did worst?', [-10 / 110 * 100, -10], /1 FND bought/],
    ['which purchase did best this year', 5 / 55 * 100, /AAA/],
    ['Which of my FND purchases did best?', -10],
    ['What was my average cost for AAA before my last buy?', [30, 40, 6]],
    ['How much did my last AAA buy change my average cost?', [10, 10 / 30 * 100], /raised/],
    ['Was my last AAA buy below my average cost?', [15, 55, 40], /^No:/],
    ['Was my last FND buy below my average cost?', -15, /^Yes:/],
    ['biggest buy this year', 300], // by size still means by size
  ]);
  declines(['my 2 best trades this year'], /by size, or by how they turned out/);
});

test('purchases that weren’t made', () => {
  answers([
    ['If I had bought 2 shares of AAA on Dec 9 how much would they be worth now?', [120, 4, 116]],
    ['If I had put $116 into AAA on Dec 9 how much would it be worth now?', [120, 4]],
    ['If I had bought 5 more shares of AAA at my average cost how much would I be up on them?', 100], // 5 x (60 - 40)
  ]);
  declines(['If I had bought 2 shares of AAA on Dec 11 how much would they be worth now?'], /Dec 9, 2026 and Dec 12, 2026/);
  declines(['If I had bought 2 shares of AAA on Nov 3 how much would they be worth now?'], /snapshots only start/);
  declines(['If I had put $100 into QRS on Dec 9 how much would it be worth now?'], /don’t hold QRS/);
});

test('bills, dividends and income', () => {
  answers([
    ['How many months of $16 do my dividends cover?', [2, 32]], // 12 + 20 a year
    ['How many months of $11 did my dividends this year cover?', [7, 77]],
    ['How many months of $30 does my cash cover?', [3, 10]],
    ['How many months of $150 does my cash cover?', [0, 50], /short/],
    ['How big does my account need to be for $8 a month in dividends?', [3300, 2200]], // 96 / (32 / 1100)
    ['What is 10% of my dividends this year?', [7.7, 77]],
    ['What is 10% of my income this year?', [8.2, 82]], // and $5 of interest
    ['What is 10% of my dividends this year minus $5?', 2.7],
    ['How did the AAA dividend change from payment to payment?', [2, 20, 12, 10]],
    ['Which holding pays me $25?', 25, /FND, on Oct 15, 2026/],
    ['Which holding pays me $24?', 25, /No dividend was exactly/],
    ['How do my dividends this quarter with what is still expected compare to last quarter?', [7, 37, 30, 0]],
    ['If I split my cash between AAA and FND how much more dividends a year?', [3.5, 1, 2.5]],
    ['List my interest payments', [5, 2, 3]],
  ]);
});

test('gains with dividends, by side and by group', () => {
  // AAA +200, FND -100, ZIP +50: $150 on $950.
  answers([
    ['How much have I made on AAA with dividends included?', [232, 200, 32, 58]],
    ['How much have I made in total with dividends included?', [227, 150, 77]],
    ['How much are my losing holdings worth?', [400, 500, -100]],
    ['How much did I pay for my losing holdings?', [500, 400]],
    ['How much are my winning holdings worth?', [700, 450, 250]],
    ['How much did I pay for my winning holdings?', 450],
    ['How much have I made on each group?', [250, -100, 150]],
  ]);
});

test('the account after money moves, and split between people', () => {
  answers([
    ['If I deposit $300 what percent of my account is cash?', [400 / 1500 * 100, 400]],
    ['If I deposit $300 what percent of my account are ETFs?', 400 / 1500 * 100],
    ['If I move $100 from ETFs to stocks what percent would each be?', [25, 800 / 1200 * 100]],
    ['If I move $60 from cash to stocks what percent would each be?', [40 / 1200 * 100, 760 / 1200 * 100]],
    ['If I buy $60 of AAA what percent of my account is cash?', 40 / 1200 * 100],
    ['If I sell $60 of AAA what percent of my account is cash?', 160 / 1200 * 100],
    ['If I keep my ETFs and someone takes my stocks how much evens it out?', 150, /from them to you/], // (700 - 400) / 2
    ['If someone takes my ETFs how much more do they need for half my account?', 200],
    ['What is my account divided by 4?', 300],
    ['What is $5,000 divided by 8?', 625],
    ['What is my median holding?', 400, /FND/],
    ['What price does AAA need to be 60% of my account?', [90, 50]], // 600 others are 40%, so AAA is 900
  ]);
  declines(['If I move $500 from ETFs to stocks what percent would each be?', 'If I move $500 from cash to stocks what percent would each be?'], /You only have/);
});

test('a past day, today and the losing streak', () => {
  answers([
    ['How much was each group worth on Dec 9 and now?', [404, 400, 750, 700, 60, 100]],
    ['How much were my ETFs worth on Dec 9?', [404, 400]],
    ['How much were my investments worth without cash on Dec 9?', [1154, 1100]],
    ['How much did I lose in my current losing streak?', [-25, 2]],
    ['Which holdings are down today without AAA?', [1, -0.5], /ZIP/],
    ['Which holdings are up today without FND?', 0, /None/],
    ['Which holdings moved less than 1% today?', 1, /ZIP/],
    ['AAA average price this week', 185 / 3, /its market price|averaged/], // 63, 62 and 60, not the $40 paid
  ]);
});

test('the name behind a ticker', () => {
  answers([['What company is AAA?', 600, /^AAA is Alpha Corp\./], ['What company is NVDA?', [], /^NVDA is Nvidia\. You don’t hold it/], ['What company is FND?', 400, /a fund, not one company/]]);
  declines(['What company is ZZZQ?']);
});

test('a share price, a monthly amount without a rate, and reports between two days', () => {
  answers([
    ['how far is AAA from $75', [25, 75]],
    ['how much do I need to add a month to reach $1,800 in 1 year', [50, 600], /no growth at all, since you gave no rate/],
    ['Which of my holdings report earnings between Jan 18 and Jan 25?', [], /AAA.*and ZIP/],
    ['Which of my holdings report earnings the week of Jan 20?', [], /^AAA \(Jan 19, 2027\) reports from Jan 18, 2027 to Jan 24, 2027/],
  ]);
  assert.doesNotMatch(say(calculate('Which of my holdings report earnings the week of Jan 20?', book)), /ZIP/);
});

test('nothing read yet says what to read', () => {
  const b = makeBook(account((a) => { a.details = null; }));
  for (const q of ['How much did I make on everything I sold?', 'How many months of $16 do my dividends cover?', 'How much are my losing holdings worth?', 'Which of my purchases did best?']) assert.ok(calculate(q, b).need, q);
});

test('every plain question in intents.json reads as the calculation it names', () => {
  const all = JSON.parse(readFileSync(new URL('../../scripts/ask-reader/intents.json', import.meta.url), 'utf8'));
  const ids = new Set(all.map((x) => x.id));
  assert.equal(ids.size, all.length);
  for (const x of all) { assert.equal(x.examples.length, 8, x.id); for (const n of x.not) assert.ok(ids.has(n), `${x.id}: ${n}`); }
  const FILL = { SYM: 'AAA', SYM2: 'FND', GROUP: 'stocks', GROUP2: 'ETFs', USD: '$20', PCT: '10%', N: '3', SHARES: '2' };
  const TIME = { day: 'on Dec 9', flow: 'this month', length: '5 years' };
  // Each is read by one of the whole sentences, whatever the answer turns out to be.
  const WHOLE = 'bill-dividends bill-cash sales-gain last-sale-gain cash-share-deposit group-share-deposit move-between-groups move-cash-to-group sold-worth-sym sold-worth-all company-name gain-div-sym percent-of-dividends percent-of-dividends-less average-before-buy losers-value split-groups buys-best account-divided if-bought-then if-put-then groups-then price-for-weight direct-and-funds div-with-expected'.split(' ');
  for (const id of WHOLE) {
    const x = all.find((y) => y.id === id);
    for (const text of [x.canonical, x.with?.TIME].filter(Boolean)) {
      const q = text.replace(/\{(\w+)\}/g, (_, k) => (k === 'TIME2' ? 'last month' : k === 'TIME' ? TIME[x.time] : FILL[k]));
      const [p] = calculate(q, book).parts;
      assert.ok(p.id && !/^(?:what-if-suppose|what-if-solve)$/.test(p.id), `${q}: ${p.headline ?? p.reason}`);
    }
  }
});
