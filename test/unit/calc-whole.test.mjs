// Gains with what was sold, another past, parts of the account some time ago,
// filters, and what the pages don't show. Every expected figure is worked out
// here from the account itself, not taken from the calculator.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { complete, terse } from '../../extension/data/calc-terse.js';
import { readQuestion } from '../../extension/data/calc-read.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const acc = makeAccount(NOW);
const book = makeBook(acc);
const says = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' ');
const ask = (q, memory = null) => calculate(q, book, memory);
const v = (r, label) => r.parts.flatMap((p) => p.values ?? []).find((x) => x.label === label)?.v;
const close = (a, b, why, off = 0.011) => assert.ok(Math.abs(a - b) <= off, `${why}: ${a}, not ${b}`);
const pos = Object.fromEntries(acc.snap.positions.map((p) => [p.symbol, p]));
const cost = (s) => acc.details.holdings[s].averageCost;
const day = (r) => new Date(r.readAt).toDateString();
const recordOn = (y, m, d) => acc.records.find((r) => day(r) === new Date(y, m, d).toDateString());
const priceIn = (r, s) => r.positions.find((p) => p.symbol === s).price;
const flows = (from) => acc.details.activity.filter((a) => a.status === 'done' && ['deposit', 'withdrawal'].includes(a.kind) && a.date > from).map((a) => ({ at: a.date, v: a.kind === 'deposit' ? a.amount : -a.amount }));

test('a holding with the shares that were sold', () => {
  const held = (s) => (pos[s].price - cost(s)) * pos[s].quantity;
  // TSLA: 2 sold at 442.10, DIS: 3 at 109.25; no buys since, so the average cost was the same.
  close(v(ask('How much have I made on TSLA including the shares I sold?'), 'In all'), held('TSLA') + 2 * (442.1 - cost('TSLA')), 'TSLA');
  close(v(ask('How much have I made on DIS including the shares I sold?'), 'In all'), held('DIS') + 3 * (109.25 - cost('DIS')), 'DIS');
  const paid = acc.details.holdings.DIS.dividends.reduce((n, d) => n + d.amount, 0);
  close(v(ask('How much have I made on DIS including the shares I sold and its dividends?'), 'In all'), held('DIS') + 3 * (109.25 - cost('DIS')) + paid, 'DIS with dividends');
  assert.match(says(ask('How much have I made on NVDA including the shares I sold?')), /no NVDA sale in your History/);
  const income = acc.details.activity.filter((a) => a.status === 'done' && ['dividend', 'interest', 'lending'].includes(a.kind)).reduce((n, a) => n + a.amount, 0);
  const open = Object.keys(pos).reduce((n, s) => n + held(s), 0);
  close(v(ask('How much have I made in total with sales, dividends and interest?'), 'In all'), open + 2 * (442.1 - cost('TSLA')) + 3 * (109.25 - cost('DIS')) + income, 'everything', 0.06);
});

test('the return over the saved days, and why it is no yearly rate', () => {
  const rows = acc.records; let grown = 1;
  for (let i = 1; i < rows.length; i += 1) {
    const mine = flows(rows[i - 1].readAt).filter((f) => f.at <= rows[i].readAt);
    const f = mine.reduce((n, x) => n + x.v, 0);
    const base = rows[i - 1].accountValue + mine.reduce((n, x) => n + x.v * ((rows[i].readAt - x.at) / (rows[i].readAt - rows[i - 1].readAt)), 0);
    grown *= 1 + (rows[i].accountValue - rows[i - 1].accountValue - f) / base;
  }
  const r = ask('What is my time-weighted return?');
  close(v(r, 'Time-weighted'), (grown - 1) * 100, 'time-weighted', 1e-6);
  assert.match(says(r), /too short to turn into a yearly rate/);
  // The rate found gives back the value at the end.
  const p = v(ask('irr'), 'Money-weighted') / 100; const [a, b] = [rows[0], rows.at(-1)]; const span = b.readAt - a.readAt;
  close(a.accountValue * (1 + p) + flows(a.readAt).reduce((n, f) => n + f.v * (1 + p) ** ((b.readAt - f.at) / span), 0), b.accountValue, 'money-weighted');
  assert.match(says(ask('What is my yearly return?')), /too short/);
});

test('another past, from the first saved price on', () => {
  const [a] = acc.records; const end = pos.VOO.price;
  const later = flows(a.readAt);
  const put = (f) => f.v / priceIn(acc.records.find((r) => r.readAt >= f.at), 'VOO');
  close(v(ask('How much would I have if my whole account had been in VOO?'), 'All in VOO'), (a.accountValue / priceIn(a, 'VOO') + later.reduce((n, f) => n + put(f), 0)) * end, 'all in');
  const d = ask('How much would my deposits be worth if they had all gone into VOO?');
  close(v(d, 'In VOO'), later.reduce((n, f) => n + put(f), 0) * end, 'deposits');
  assert.match(says(d), /can’t say it for the 6 deposits before that/);
  close(v(ask('How much would I have if I had held VOO instead of DIS?'), 'In VOO'), (9 * priceIn(a, 'DIS') / priceIn(a, 'VOO')) * end, 'in place of', 0.02);
});

test('then and now', () => {
  const r = recordOn(2026, 10, 16); const n = r.positions.find((p) => p.symbol === 'NVDA');
  close(v(ask('What percent of my account was NVDA a month ago?'), 'Then'), (n.quantity * n.price / r.accountValue) * 100, 'weight');
  assert.match(says(ask('What was my biggest holding a month ago?')), /was VOO/);
  assert.match(says(ask('When did my account first go over $40,000?')), /^Before Nov 6, 2026/);
  const hit = acc.records.find((x) => x.accountValue > 57000);
  close(v(ask('When did my account first go over $57,000?'), 'Then'), hit.accountValue, 'first over');
  assert.match(says(ask('When did my account first go over $70,000?')), /hasn’t been over/);
  close(v(ask('What was my lowest cash this month?'), 'Lowest'), Math.min(...acc.records.filter((x) => x.readAt >= new Date(2026, 10, 30).getTime()).map((x) => x.cash)), 'cash');
});

test('holdings that fit one or two conditions', () => {
  const up = (s) => pos[s].price > cost(s);
  const want = Object.keys(pos).filter((s) => up(s) && pos[s].changePct < 0);
  assert.equal(v(ask('Which holdings are down today but up since I bought?'), 'Holdings'), want.length);
  for (const s of want) assert.match(says(ask('Which holdings are down today but up since I bought?')), new RegExp(`\\b${s}\\b`));
  const small = Object.values(pos).sort((a, b) => b.value - a.value).slice(5);
  close(v(ask('How much are my holdings that are outside my top 5 worth together?'), 'Worth'), small.reduce((n, p) => n + p.value, 0), 'outside the top');
  close(v(ask('How much are my holdings that pay no dividend worth together?'), 'Worth'), ['BTC', 'TSLA', 'PLTR'].reduce((n, s) => n + pos[s].value, 0), 'no dividend');
  assert.match(says(ask('Which holdings yield more than 3%?')), /SCHD \(3\.78%\) and O \(5\.64%\)/);
  assert.match(says(ask('Which holdings are down since I bought and pay no dividend?')), /^None/);
});

test('deposits, ex-dividend dates, and what the pages don’t show', () => {
  close(v(ask('How much of my $750 deposit is left?'), 'Left'), 750 - 4 * 178.4, 'left');
  assert.match(says(ask('What did I do with my $123 deposit?')), /don’t see a deposit of \$123/);
  assert.match(says(ask('When is the ex-dividend date of O?')), /is Dec 31, 2026/);
  assert.match(says(ask('When is the ex-dividend date of KO?')), /last ex-dividend date I read was Nov 28, 2026/);
  assert.match(says(ask('When is the ex-dividend date of TSLA?')), /pays no dividend/);
  assert.match(says(ask('Do I have any open orders?')), /don’t see open orders/);
  assert.match(says(ask('How much of my cash is not settled yet?')), /can’t see which part of your cash has settled/);
  assert.match(says(ask('How many day trades did I make?')), /don’t count day trades/);
  assert.match(says(ask('Were any fees charged to my account?')), /don’t see fees Robinhood charged/);
  assert.match(says(ask('Do I have a pending deposit?')), /^No: your History listed no pending deposit/);
});

test('interest and lending of a month are not its dividends', () => {
  const r = ask('How much did I get from interest and stock lending last month?');
  const want = acc.details.activity.filter((a) => a.status === 'done' && ['interest', 'lending'].includes(a.kind) && new Date(a.date).getMonth() === 10 && new Date(a.date).getFullYear() === 2026).reduce((n, a) => n + a.amount, 0);
  close(v(r, 'Together'), want, 'together');
  assert.doesNotMatch(says(r), /dividends/);
});

test('a few words with no verb', () => {
  const read = (t) => readQuestion(t, book);
  for (const [q, want] of [['market value of realty income', 'how much is O worth'], ['palantir gain %', 'how much have i made on PLTR in percent'], ['p&l by ticker today', 'how much is each holding up or down today'], ['avg cost msft', 'what is my average cost for MSFT']]) assert.equal(terse(q, read), want, q);
  for (const q of ['voo vs qqqm gain', 'gain without nvda', 'best gain', 'and the gain', 'allocation by asset class']) assert.equal(terse(q, read), null, q);
  assert.equal(complete('how much is my qqqm up', read, true), true);
  for (const q of ['how much is it up', 'and tesla', 'what about my etfs', 'dividends this year']) assert.equal(complete(q, read, true), false, q);
});

test('a button is never the question itself, and a complete question is answered in a conversation', () => {
  const first = ask('What do I own?');
  for (const q of ['how much is my qqqm up', 'What’s my average deposit', 'Which of my holdings are worth under 2000 dollars']) {
    const r = ask(q, first.memory);
    assert.equal(r.status, 'answered', `${q}: ${says(r)}`);
    assert.ok(!(r.suggestions ?? []).some((s) => s.toLowerCase().replace(/\W/g, '') === q.toLowerCase().replace(/\W/g, '')), q);
  }
});
