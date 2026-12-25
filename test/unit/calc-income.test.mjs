// Ask's answers about money in and out, on a small made-up account whose sums
// are easy to do by hand. Every expected number was worked out from the lists
// below, not from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';

const NOW = new Date(2026, 11, 16, 15).getTime(); // Wednesday, Dec 16, 2026
const at = (y, m, d) => new Date(y, m - 1, d).getTime();
const item = (kind, date, amount, more = {}) => ({ kind, date, amount, symbol: null, name: null, shares: null, price: null, status: 'done', ...more });
const pays = (sym, date, amount) => item('dividend', date, amount, { symbol: sym, name: NAMES[sym] });
const trade = (kind, sym, date, shares, price) => item(kind, date, shares * price, { symbol: sym, name: NAMES[sym], shares, price });
const NAMES = { AAA: 'Alpha Corp', FND: 'Broad Fund', ZIP: 'Zip Inc', QRS: 'Quarry Systems' };

// AAA pays $10 every three months, FND $20, ZIP nothing.
const DIVIDENDS = [
  pays('AAA', at(2025, 12, 1), 8), pays('AAA', at(2026, 3, 2), 10), pays('AAA', at(2026, 6, 1), 10), pays('AAA', at(2026, 9, 1), 10), pays('AAA', at(2026, 12, 1), 12),
  pays('FND', at(2026, 1, 15), 20), pays('FND', at(2026, 4, 15), 20), pays('FND', at(2026, 7, 15), 20), pays('FND', at(2026, 10, 15), 25),
];
const OTHER = [
  item('deposit', at(2026, 1, 5), 1000), item('deposit', at(2026, 6, 10), 500), item('deposit', at(2026, 11, 3), 300), item('withdrawal', at(2026, 8, 20), 200),
  item('interest', at(2026, 10, 1), 2), item('interest', at(2026, 11, 2), 3),
  trade('buy', 'AAA', at(2026, 1, 6), 4, 50), trade('buy', 'AAA', at(2026, 11, 4), 6, 60), trade('buy', 'FND', at(2026, 6, 11), 2, 200), trade('sell', 'ZIP', at(2026, 8, 19), 5, 30),
  trade('buy', 'QRS', at(2026, 2, 2), 3, 100), trade('sell', 'QRS', at(2026, 5, 5), 3, 120),
];
function account(change = () => {}) {
  // AAA 20 x $70 = 1,400; FND 5 x $240 = 1,200; ZIP 10 x $20 = 200; cash 200. In all $3,000.
  const positions = [['AAA', 'stock', 20, 70], ['FND', 'etf', 5, 240], ['ZIP', 'stock', 10, 20]].map(([symbol, kind, quantity, price]) => ({ symbol, kind, quantity, price, changePct: 1, value: quantity * price }));
  const cost = { AAA: 50, FND: 200, ZIP: 25 };
  const yields = { AAA: 3, FND: 7 }; // percent: $42 and $84 a year
  const activity = [...DIVIDENDS, ...OTHER, pays('FND', at(2027, 1, 14), 25)].map((a, i, all) => (i === all.length - 1 ? { ...a, status: 'Pending' } : a)).sort((a, b) => b.date - a.date);
  const holdings = Object.fromEntries(positions.map((p) => [p.symbol, {
    name: NAMES[p.symbol], shares: p.quantity, averageCost: cost[p.symbol], dividendYield: yields[p.symbol] ?? null, dividends: DIVIDENDS.filter((d) => d.symbol === p.symbol), earnings: null,
    position: { shares: p.quantity, averageCost: cost[p.symbol], marketValue: p.value, totalReturn: { amount: p.value - cost[p.symbol] * p.quantity, pct: 0 } },
  }]));
  const a = {
    now: NOW, records: [], targets: null,
    snap: { readAt: NOW, accountValue: 3000, buyingPower: 200, coverage: 1, today: { amount: 0, pct: 0 }, positions },
    details: { readAt: NOW, holdings, warnings: [], activity, income: { coversSince: at(2025, 11, 20), pending: [{ name: 'Broad Fund', amount: 25, date: at(2027, 1, 14) }] } },
  };
  change(a);
  return a;
}
const book = makeBook(account());
const ask = (q, b = book, memory = null) => calculate(q, b, memory);
const say = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' ');
const has = (r, v) => r.parts.some((p) => (p.values ?? []).some((x) => Math.abs(x.v - v) < 0.006));
function answers(list, b = book) {
  for (const [q, values, text] of list) {
    const r = ask(q, b);
    assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
    for (const v of [values].flat()) if (v != null) assert.ok(has(r, v), `${q}: wanted ${v}, got ${say(r)}`);
    if (text) assert.match(say(r), text, q);
  }
}
const declines = (list, b = book, why = null) => { for (const q of list) { const r = ask(q, b); assert.equal(r.status, 'declined', `${q}: ${say(r)}`); if (why) assert.match(say(r), why, q); } };

test('dividends received, and the period said right', () => {
  answers([
    ['how much did I get in dividends this year', 127], // 10 + 10 + 10 + 12 + 20 + 20 + 20 + 25
    ['dividends last quarter', 30, /last quarter/], // Jul 15 and Sep 1
    ['dividends in Q3 2026', 30, /in Q3 2026/],
    ['dividends from Oct 1 to Nov 15', 25, /from Oct 1, 2026 to Nov 15, 2026/],
    ['dividends since september', 47, /since the start of September 2026/], // 10 + 25 + 12
    ['dividends on dec 1', 12, /on Dec 1, 2026/],
    ['dividends in the last 3 months', 37, /in the last 3 months/], // since Sep 16
    ['did I get any dividends last month', 0, /no dividends last month/],
    ['how much has AAA paid me this year', 42],
    ['how much have I made from dividends', 127],
  ]);
});

test('"ever" goes back as far as History was read, and says where that is', () => {
  answers([['how much have I ever received in dividends', 135, /since Nov 20, 2025/], ['total dividends all time', 135], ['how much have I ever deposited', 1800, /since Nov 20, 2025/]]);
  // Read back to the first day: no date to warn about.
  answers([['dividends all time', 135, /since you opened your account/]], makeBook(account((a) => { a.details.income.reachedStart = true; })));
  assert.match(say(ask('dividends in 2025')), /only read back to Nov 20, 2025/);
});

test('this year holds what came and what is still expected', () => {
  // Nothing more is due before Dec 31: AAA next pays about Mar 2, FND on Jan 14.
  answers([
    ['how much will I get in dividends this year', 127, /already received \$127\.00/],
    ['dividends next month', 25, /\$25\.00 in dividends next month, confirmed by Robinhood/],
    ['dividends in the next 90 days', 37], // FND 25 on Jan 14, AAA 12 on about Mar 2
    ['when is my next dividend', 25, /FND.*Jan 14, 2027/],
    ['when does AAA pay next', 12, /around Mar 2, 2027/], // 91.3 days after Dec 1
    ['next 2 dividends', [25, 12]],
    ['will ZIP pay me a dividend', 0],
  ]);
  // $126 a year at today's yields, three times: said as an estimate that assumes nothing changes.
  answers([['dividends in the next 3 years', [378, 126], /if nothing changes/], ['dividends over 10 years if they stay the same', 1260]]);
  declines(['dividends in 3 years', 'dividend growth', 'dividends after tax', 'total return with dividends', 'how much have I made with dividends']);
});

test('a forecast is only given when every payer was read', () => {
  const missing = makeBook(account((a) => { delete a.details.holdings.FND; }));
  declines(['dividends in the next 90 days', 'dividend yield', 'yield on cost'], missing, /FND/);
  answers([['when does AAA pay next', 12]], missing);
  const short = makeBook(account((a) => { a.details.holdings.AAA.dividends = a.details.holdings.AAA.dividends.slice(-1); }));
  declines(['next AAA dividend', 'dividends in the next 90 days'], short, /enough past dividends/);
  // Sold since the read: it can't pay again.
  const sold = makeBook(account((a) => { a.snap.positions = a.snap.positions.filter((p) => p.symbol !== 'AAA'); a.snap.accountValue = 1600; }));
  answers([['dividends in the next 90 days', 25]], sold);
});

test('by month, over whole months', () => {
  answers([
    // Jan to Nov: 127 - 12 = 115 over 11 months. December isn't over.
    ['average monthly dividends this year', [10.45, 115, 11]],
    // Sep 16 to Dec 16: 25 + 12.
    ['average monthly dividends last 3 months', [12.33, 37, 3]],
    ['how much did I get in dividends each month for the last 3 months', [12.33, 25, 12], /Sep 2026 \(from Sep 16, 2026\) \$0\.00, Oct 2026 \$25\.00, Nov 2026 \$0\.00, Dec 2026 \(so far\) \$12\.00/],
    ['deposits per month this year', [163.64, 1800]], // over 11
    ['how much do I make a month in dividends', 10.5], // (42 + 84) / 12
  ]);
  declines(['average monthly dividends this month'], book, /full month/);
});

test('who paid the most, and the biggest single payment, are different questions', () => {
  answers([
    ['who paid me the most in dividends this year', 85, /^FND/], // 20 + 20 + 20 + 25, against 42
    ['biggest dividend payment this year', 25, /FND, on Oct 15, 2026/],
    ['biggest dividend', [85, 25]],
    ['smallest dividend payment this year', 10, /Mar 2, 2026|Sep 1, 2026/],
    ['dividends by holding this year', [85, 42, 127]],
    ['which of my holdings pay dividends', [85, 42]], // Dec 16, 2025 on: the $8 is older
    ['average dividend payment this year', 15.88], // 127 / 8
    ['how many dividends did I get this year', 8],
    ['when did I last get a dividend', [12, 15], /AAA on Dec 1, 2026, 15 days ago/],
  ]);
});

test('yield, on today’s value and on what you paid', () => {
  answers([
    ['dividend yield', [126, 4.5]], // 126 / 2,800
    ['yield on cost', [126, 5.6], /on what you paid/], // 126 / (1,000 + 1,000 + 250)
    ['AAA yield on cost', 4.2], // 3% x 70 / 50
    ['which holding has the highest yield', 7, /^FND/],
  ]);
});

test('income is dividends, interest and lending', () => {
  answers([['how much income did I get this year', [132, 127, 5]], ['my monthly income', 11]]); // 132 / 12
});

test('deposits, withdrawals and what is left of them', () => {
  answers([
    ['how much did I deposit this year', [1800, 1600]],
    ['how much did I deposit in Q3', 0],
    ['net deposits this year', 1600],
    ['how much did I deposit and withdraw this year', [1800, 200, 1600]],
    ['when did I last deposit', [300, 43], /Nov 3, 2026, 43 days ago/],
    ['biggest deposit', 1000],
    ['how many deposits this year', 3],
    ['how much did I put in this year', 1800],
    ['last withdrawal', 200],
  ]);
  declines(['how much can I withdraw', 'how much can I contribute this year', 'can I deposit more this year']);
});

test('what you made on the money you put in, only when all of it is on record', () => {
  declines(['am I up on what I deposited'], book, /doesn’t account for everything you hold/);
  const whole = makeBook(account((a) => { a.details.income.reachedStart = true; }));
  answers([['am I up on what I deposited', 1400]], whole); // 3,000 - (1,800 - 200)
});

test('trades: when, how many, at what price', () => {
  answers([
    ['what was the last thing I bought', [360, 6, 60, 42], /AAA/],
    ['when did I last sell', 150, /ZIP/],
    ['how many days since my last trade', 42], // Nov 4 to Dec 16
    ['when did I buy AAA', null, /Nov 4, 2026.*Jan 6, 2026/],
    ['how much AAA did I buy this year', [560, 10]], // 200 + 360
    ['average price I paid for AAA this year', 56],
    ['how much did I spend on ETFs this year', 400],
    ['how much did I spend on stocks this year', [860, 400]], // AAA 560 and QRS 300; the fund apart
    ['how many trades this year', 6],
    ['biggest buy this year', 400, /FND/],
    ['did I buy anything last week', 0, /bought nothing last week/],
    ['how much did I spend last month', 360],
  ], makeBook(account((a) => { a.records = [{ readAt: at(2026, 4, 1), accountValue: 300, cash: 0, today: null, coverage: 1, positions: [{ symbol: 'QRS', kind: 'stock', quantity: 3, price: 100, changePct: 0 }] }]; })));
  declines(['what should I buy this month', 'what stocks to buy this week', 'AAA buy or sell today', 'what did I not sell this month']);
  declines(['how much did I spend on stocks this year'], book, /can’t tell whether QRS/);
});

test('transactions are everything, trades are buys and sells', () => {
  answers([
    ['recent transactions', [12, 360, 300, 3], /newest first: Dec 1, 2026 dividend from AAA \$12\.00; Nov 4, 2026 bought 6 AAA/],
    ['my last 2 trades', [360, 150]],
    ['transactions last month', 3], // buy, deposit, interest
  ]);
});

test('a first buy or a realized gain needs both ends on record', () => {
  // 20 AAA held, 10 bought on record.
  declines(['when did I first buy AAA', 'when was my first trade'], book, /older than I can see/);
  // 5 of 15 ZIP sold: which ones isn't known, so it is measured with the $25 average cost, and says so. 150 - 125.
  answers([['how much did I make on the ZIP I sold', [25, 150, 125], /against your average cost at the time/], ['how much did I make on the QRS I sold', 60]]); // 360 - 300
});

test('an old read of History is not an empty period', () => {
  const old = makeBook(account((a) => { a.details.readAt = at(2026, 11, 26); }));
  declines(['what did I buy this month', 'dividends this month', 'how much did I deposit this year', 'last trade', 'trades today'], old, /last read your History page on Nov 26, 2026/);
  answers([['dividends last quarter', 30], ['dividends in october', 25]], old);
});

test('dividends and income, cut other ways', () => {
  // This year: AAA 10 + 10 + 10 + 12 = 42, FND 20 + 20 + 20 + 25 = 85, together 127. Interest 2 + 3 = 5.
  answers([
    ['interest and dividends together this year', [132, 127, 5]],
    ['what percent of my dividends come from AAA', [42 / 127 * 100, 42, 127]],
    ['how much of my dividends is from etfs', [85, 127]],
    ['dividends without AAA this year', [85, 42]],
    ['dividends from etfs vs stocks this year', [85, 42, 43], /ETFs paid \$43\.00 more/],
    ['which month paid me the most', 25, /October 2026 paid you the most/],
    ['best dividend month this year', 25],
    ['is my dividend income over 100', 127, /^Yes/],
    ['is my dividend income over $400', 127, /^No/],
    ['do i make more than 30 a quarter in dividends', 31.5, /^Yes/], // 126 a year at today's yields
    ['which holdings don’t pay a dividend', 1, /ZIP/],
    ['what percent of my account is in dividend stocks', [2600 / 3000 * 100, 2600]],
    ['if i sell AAA how much income do i lose', [42, 84]],
    ['are my dividends growing', [50, 12, 8], /^Yes/], // AAA's 12 against its 8 a year before; FND has no payment that old
    ['how often does AAA pay', 4, /every three months/],
    ['does AAA pay monthly', 4, /^No/],
    ['how much does AAA pay me per quarter', [42, 10.5]],
    ['dividend per share AAA', 2.1], // 3% of 70
    ['annual dividend on 100 shares of AAA', 210],
  ]);
  // Near misses: a price, a purchase, or something that isn't known.
  declines(['dividend growth', 'what if AAA cut its dividend', 'will my dividends grow', 'how often should i check']);
});

test('a holding that pays isn’t one you paid for', () => {
  answers([
    ['how much did AAA pay', 42, /^AAA paid you/], ['AAA paid how much', 42, /^AAA paid you/], ['total paid by AAA', 42, /^AAA paid you/], ['who paid the most', 85, /^FND/],
    ['what did i pay for AAA', 1000, /^You paid/], ['how much have i paid for AAA', 1000, /^You paid/],
    ['when did AAA last pay', 12, /Dec 1, 2026/], ['who paid me last', 12, /AAA/], ['did AAA pay me yet', [12, 42], /last dividend came Dec 1, 2026/],
  ]);
});

test('trades, asked other ways', () => {
  // The last buy: 6 AAA at $60, at $70 now.
  answers([
    ['is my last AAA buy up', [60, 60, 70]], ['is my last buy down', 60],
    ['highest price i paid for AAA', 60, /Nov 4, 2026/], ['lowest price i bought AAA at', 50, /Jan 6, 2026/],
    ['list my AAA buys', [560, 10], /Nov 4, 2026 bought 6 AAA at \$60\.00.*Jan 6, 2026 bought 4 AAA at \$50\.00/],
    ['number of AAA buys', 2], ['how many sales did i make', 2], ['proceeds from the ZIP sale', 150], ['sold ZIP at what price', 30],
    ['how much did i pay for the QRS i sold', 300],
    ['first deposit this year', 1000, /Jan 5, 2026/], ['days since my last deposit', [300, 43]], ['did i withdraw more than i deposited this year', [1800, 200], /^No/],
  ]);
  declines(['did i buy AAA at the top', 'did i sell ZIP at the bottom'], book, /You (bought|sold) at \$/);
  declines(['how much did i pay for the ZIP i sold'], book, /which lots/);
  answers([['proceeds of selling all my AAA', 1400]]); // a what-if, not a sale that happened
});

test('what money would pay in dividends', () => {
  // AAA is $70 and yields 3%, $2.10 a share; FND yields 7%.
  answers([
    ['how many shares of AAA would I need to get $21 a month', [120, 8400, 100, 7000]], // 252 a year / 2.10
    ['how much AAA do i need for 21 a year in dividends', [10, 700, 0], /already there/],
    ['put 1000 into AAA how much dividend is that a year', 30], ['if i moved all my cash into AAA what would it pay a year', 6],
    ['if i sell AAA and buy FND how much more in dividends', [56, 98, 42]],
    ['how many AAA shares can i buy with this years dividends', 127 / 70],
    ['AAA monthly', 3.5],
  ]);
  declines(['invest 500 a month in AAA', 'how many shares of AAA for $100 a month', 'how much did 100 shares of AAA pay me']);
});
