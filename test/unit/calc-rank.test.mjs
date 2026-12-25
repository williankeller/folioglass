// Places in an order, the day of an event, dividends put back in, and the short
// wordings of calc-ways.js. Every expected figure is added up here from the
// account's own lists, not taken from the calculator.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const acc = makeAccount(NOW);
const book = makeBook(acc);
const ask = (q, b = book) => calculate(q, b, null);
const says = (q, b = book) => ask(q, b).parts.map((p) => p.headline ?? p.reason).join(' ');
const v = (q, label, unit = null, b = book) => { const r = ask(q, b); assert.equal(r.status, 'answered', `${q}: ${says(q, b)}`); return r.parts[0].values.find((x) => x.label === label && (!unit || x.unit === unit))?.v; };
const near = (a, b, why, off = 0.011) => assert.ok(a != null && Math.abs(a - b) <= off, `${why}: ${a}, not ${b}`);

const pos = Object.fromEntries(acc.snap.positions.map((p) => [p.symbol, p]));
const details = acc.details.holdings;
const done = acc.details.activity.filter((a) => a.status === 'done');
const of = (kind, s = null) => done.filter((a) => a.kind === kind && (!s || a.symbol === s));
const total = (xs) => xs.reduce((n, a) => n + a.amount, 0);
const gain = (s) => (pos[s].price - details[s].averageCost) * pos[s].quantity;
const by = (f, dir = -1) => Object.keys(pos).sort((a, b) => dir * (f(a) - f(b)));
const value = (r) => r.accountValue;
const peak = acc.records.reduce((a, b) => (value(b) > value(a) ? b : a));
const ofDay = (t) => acc.records.filter((r) => new Date(r.readAt).toDateString() === new Date(t).toDateString()).at(-1);

test('the second, the third, by any measure', () => {
  const order = by(gain);
  near(v('What is my second best holding?', order[1], 'usd'), gain(order[1]), 'second by gain');
  near(v('What is my third worst holding?', by(gain, 1)[2], 'usd'), gain(by(gain, 1)[2]), 'third from below');
  // This month, from the last snapshot of November: price moves on the shares held then.
  const base = acc.records.filter((r) => r.readAt < new Date(2026, 11, 1).getTime()).at(-1);
  const month = base.positions.map((p) => [p.symbol, p.quantity * (pos[p.symbol].price - p.price)]).sort((a, b) => b[1] - a[1]);
  near(v('What was my second best holding this month?', month[1][0], 'usd'), month[1][1], 'second this month');
  const yields = Object.keys(pos).filter((s) => details[s].dividendYield > 0).sort((a, b) => details[b].dividendYield - details[a].dividendYield);
  near(v('Which holding has the second highest dividend yield?', yields[1]), details[yields[1]].dividendYield, 'yield');
  const prices = by((s) => pos[s].price, 1);
  near(v('Which holding has the third lowest share price?', prices[2]), pos[prices[2]].price, 'price');
  assert.match(says('Which holding has the second highest dividend yield this month?'), /as it is now/);
});

test('the top without one of them, and three against each other', () => {
  const top = Object.values(pos).filter((p) => p.symbol !== 'VOO').sort((a, b) => b.value - a.value).slice(0, 3).reduce((n, p) => n + p.value, 0);
  near(v('What percent of my account are my top 3 holdings without VOO?', 'Share'), (top / acc.snap.accountValue) * 100, 'top 3 without VOO');
  const stocks = Object.values(pos).filter((p) => p.kind !== 'etf').sort((a, b) => b.value - a.value).slice(0, 3).reduce((n, p) => n + p.value, 0);
  near(v('What percent of my account are my top 3 holdings without my ETFs?', 'Together'), stocks, 'top 3 without ETFs');
  const r = ask('Rank DIS, TSLA and AAPL by how much I made on each');
  assert.deepEqual(r.parts[0].values.map((x) => x.label), ['DIS', 'TSLA', 'AAPL'].sort((a, b) => gain(b) - gain(a)));
  for (const x of r.parts[0].values) near(x.v, gain(x.label), x.label);
  const y = new Date(2026, 0, 1).getTime();
  for (const s of ['KO', 'O', 'SCHD']) near(v('Rank KO, O and SCHD by dividends this year', s), total(of('dividend', s).filter((a) => a.date >= y)), s);
  assert.equal(v('Which did I buy most often, NVDA, AAPL or MSFT?', 'NVDA'), of('buy', 'NVDA').length);
  // All were there before the History starts: no guess.
  assert.equal(ask('Which did I buy first, NVDA, AAPL or MSFT?').status, 'declined');
});

test('the day of an event, and since it', () => {
  near(v('How much cash did I have on the day of my peak?', 'Cash'), peak.cash, 'cash at the peak');
  const nvda = peak.positions.find((p) => p.symbol === 'NVDA');
  near(v('How much was my NVDA worth on the day of my peak?', 'NVDA value'), nvda.quantity * nvda.price, 'NVDA at the peak');
  const last = of('deposit').reduce((a, b) => (b.date > a.date ? b : a));
  near(v('How much was my account worth on the day of my last deposit?', 'Account value'), value(ofDay(last.date)), 'at the last deposit');
  const first = of('deposit').reduce((a, b) => (b.date < a.date ? b : a));
  near(v('How much did I deposit since my first deposit?', 'Since then'), total(of('deposit')) - first.amount, 'since the first');
  near(v('How much did I deposit since my peak?', 'Since then'), total(of('deposit').filter((a) => a.date > peak.readAt)), 'since the peak');
  // The biggest deposit was in April, before the first snapshot.
  assert.match(says('How much was my account worth on the day of my biggest deposit?'), /snapshots only start Nov 6, 2026/);
});

test('dividends put back in', () => {
  assert.match(says('Were my AAPL dividends reinvested?'), /^It doesn’t look like it: none of your 5 AAPL/);
  const drip = makeAccount(NOW); const d = drip.details.activity.find((a) => a.kind === 'dividend' && a.symbol === 'AAPL');
  drip.details.activity.push({ kind: 'buy', symbol: 'AAPL', name: 'Apple', date: d.date + 86400e3, amount: d.amount, shares: d.amount / 260, price: 260, status: 'done' });
  assert.match(says('Were my AAPL dividends reinvested?', makeBook(drip)), /^Partly: 1 dividend of your 5 AAPL/);
  const start = new Date(2026, 10, 6).getTime(); const paid = details.VOO.dividends.filter((x) => x.date >= start);
  const more = paid.reduce((n, x) => n + x.amount / acc.records.find((r) => r.readAt >= x.date).positions.find((p) => p.symbol === 'VOO').price, 0);
  near(v('How much would my VOO be worth if its dividends had been reinvested?', 'Worth'), (pos.VOO.quantity + more) * pos.VOO.price, 'VOO');
  // O paid last before the first saved price.
  assert.equal(ask('How much would my O be worth if its dividends had been reinvested?').status, 'declined');
  const year = (s) => (pos[s].value * details[s].dividendYield) / 100;
  near(v('How much do SCHD and QQQM pay me a year together?', 'A year'), year('SCHD') + year('QQQM'), 'together', 0.02);
});

test('buys, sales and what didn’t happen', () => {
  const y = new Date(2026, 0, 1).getTime(); const mine = of('buy', 'NVDA').filter((a) => a.date >= y);
  near(v('How much am I up on the NVDA I bought this year?', 'Gain', 'usd'), mine.reduce((n, a) => n + a.shares * pos.NVDA.price - a.amount, 0), 'bought this year');
  const sold = of('sell', 'TSLA');
  near(v('How much would my account be worth if I had never sold TSLA?', 'Account'), acc.snap.accountValue + sold.reduce((n, a) => n + a.shares * pos.TSLA.price - a.amount, 0), 'never sold');
  near(v('How much would my account be worth if I had never withdrawn anything?', 'Account'), acc.snap.accountValue + 300, 'never withdrawn');
  assert.equal(v('Which holdings have I never sold any of?', 'Holdings'), Object.keys(pos).filter((s) => !of('sell', s).length).length);
  const down = Object.keys(pos).filter((s) => gain(s) < 0); const [cost, worth] = [down.reduce((n, s) => n + details[s].averageCost * pos[s].quantity, 0), down.reduce((n, s) => n + pos[s].value, 0)];
  near(v('How much do my losing holdings need to rise to break even?', 'Together'), (cost / worth - 1) * 100, 'losers');
  assert.match(says('Is a share of MSFT cheaper than a share of AAPL?'), /^No: .*\$212\.90 more/);
});

test('days, weeks and what is usual', () => {
  const recs = acc.records; const moves = [];
  for (let i = 1; i < recs.length; i += 1) moves.push(recs[i - 1].positions.reduce((n, p) => n + p.quantity * (recs[i].positions.find((x) => x.symbol === p.symbol).price - p.price), 0));
  const best = [...moves].sort((a, b) => b - a).slice(0, 5);
  ask('What were my 5 best days?').parts[0].values.forEach((x, i) => near(x.v, best[i], `day ${i + 1}`));
  // The best of them is the one "my best day" names.
  near(ask('What was my best day?').parts[0].values.find((x) => x.unit === 'usd').v, best[0], 'the same best day');
  const days = of('deposit').map((a) => a.date).sort((a, b) => a - b);
  near(v('How many days are there between my deposits on average?', 'Days'), Math.round((days.at(-1) - days[0]) / 86400e3) / (days.length - 1), 'between deposits');
  const full = of('deposit').filter((a) => a.date >= new Date(2026, 0, 1).getTime() && a.date < new Date(2026, 11, 1).getTime());
  assert.equal(v('At my usual deposits when do I reach $75,000?', 'Months'), Math.ceil((75000 - acc.snap.accountValue) / (total(full) / 11)));
  const buys = of('buy').filter((a) => a.date >= new Date(2026, 0, 1).getTime() && a.date < new Date(2026, 11, 1).getTime());
  near(v('How much do I spend on buys a month on average?', 'A month'), total(buys) / 11, 'buys a month');
  assert.match(says('How many weeks in a row have I been down?'), /^1 week in a row/);
});

test('what isn’t covered is declined', () => {
  const bare = makeAccount(NOW); bare.records = []; const b = makeBook(bare);
  for (const q of ['How much cash did I have on the day of my peak?', 'What were my 5 best days?', 'How many weeks in a row have I been down?', 'Which holdings did I have on November 30?', 'How much would my VOO be worth if its dividends had been reinvested?']) assert.equal(ask(q, b).status, 'declined', q);
  const noHistory = makeAccount(NOW); noHistory.details = null; const n = makeBook(noHistory);
  for (const q of ['Were my AAPL dividends reinvested?', 'Which holdings have I never sold any of?', 'How much am I up on the NVDA I bought this year?', 'At my usual deposits when do I reach $75,000?']) assert.equal(ask(q, n).status, 'declined', q);
});

test('short wordings, by rule alone', () => {
  for (const [q, id] of [
    ['best sale I ever made', 'sales-ranked'], ['worst sale I ever made', 'sales-ranked'], ['when is KO ex-dividend', 'ex-date'], ['KO ex-dividend date', 'ex-date'], ['upcoming ex-dividend dates', 'ex-dates'],
    ['TSLA gain including sold shares', 'gain-with-sold'], ['how much of my gain is dividends', 'dividends-of-gain'], ['what if I had put everything in VOO', 'all-in'], ['VOO instead of DIS', 'one-for-other'], ['NVDA weight a month ago', 'weight-then'],
    ['biggest holding a month ago', 'biggest-then'], ['first day over $57,000', 'first-over'], ['which stocks are at their highest', 'at-high'], ['how much did I make each week', 'each-period'], ['most volatile holding', 'swings'], ['oldest holding', 'held-longest'],
    ['stocks I bought once', 'bought-times'], ['where did my last deposit go', 'deposit-use'], ['what is left of my $750 deposit', 'deposit-left'], ['KO dividend payback', 'pays-back'], ['table of my holdings', 'that-table'], ['winners that are down today', 'that-list'], ['losers that are up today', 'that-list'],
    ['stocks with a yield above 3%', 'that-list'], ['value outside my top 5', 'that-worth'], ['highest day of the month', 'high-low'], ['holdings below cost', 'side-list'], ['second best holding', 'nth-best'], ['which is cheaper, KO or O', 'cheaper-share'], ['what have I never sold', 'never-sold'],
  ]) { const r = ask(q); assert.equal(r.status, 'answered', `${q}: ${says(q)}`); assert.equal(r.parts[0].id, id, q); }
  assert.ok(ask('highest day of the month').parts[0].values.some((x) => Math.abs(x.v - value(peak)) < 0.01));
});

test('by ticker is every holding, winners and losers', () => {
  for (const q of ['p&l by ticker today', 'returns by ticker today', 'p&l by ticker', 'each holding’s profit', 'profit by ticker all time', 'p&l by ticker this week', 'gain by ticker this month', 'p&l by ticker last 7 days']) for (const s of Object.keys(pos)) assert.match(says(q), new RegExp(`(?<![A-Z])${s} [+−]?`), `${q}: ${s}`);
  const today = Object.values(pos).reduce((n, p) => n + p.value - p.value / (1 + p.changePct / 100), 0);
  near(v('p&l by ticker today', 'Together'), today, 'together', 0.06);
});

test('a choice between two, and buttons for words without a question', () => {
  for (const q of ['dump DIS or O?', 'sell KO or TSLA?']) { const r = ask(q); assert.equal(r.status, 'declined'); assert.match(says(q), /choice I leave to you/); }
  const r = ask('KO, a sale');
  assert.equal(r.status, 'declined');
  assert.ok(r.suggestions.length > 0 && r.suggestions.every((q) => ask(q).status === 'answered'), JSON.stringify(r.suggestions));
});

test('since yesterday: both starts are explained', () => {
  const notes = (q) => ask(q).parts[0].notes.join(' ');
  assert.match(notes('how much did my account change since yesterday'), /“Since yesterday” on Snapshot goes back a full 24 hours, to the value saved on Dec 14, 2026 at 4:00 PM/);
  // Read at 5 pm: both start from yesterday, 4 pm.
  const b = makeBook(makeAccount(new Date(2026, 11, 16, 17).getTime()));
  assert.doesNotMatch(ask('how much did my account change since yesterday', b).parts[0].notes.join(' '), /full 24 hours/);
});

test('a neighbour of what was asked is not given as the answer', () => {
  for (const [q, not] of [['which place is fourth by value', /second largest/], ['how much KO makes a free share per payout', /a share at today’s yield/], ['gains week by week', /Your best week was/], ['Tesla gain with the ones I sold', /^You made \$259\.40/], ['red overall, green today', /^You’re down \$331\.74/], ['cash I had when my account was at its peak', /^The highest value/]]) assert.doesNotMatch(says(q), not, q);
});
