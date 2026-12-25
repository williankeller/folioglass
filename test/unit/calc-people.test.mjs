// Shorthand, slang, a few figures at once, and what people say around a
// question. The numbers are the made-up account's, worked out by hand from its
// fixture: 24 VOO at $612.40 is $14,697.60, bought at $455.10; 52 NVDA at
// $186.50 is $9,698.00, bought at $71.24 for $3,704.48; the account is $58,951.90.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { withoutAsides, isAside } from '../../extension/data/calc-aside.js';
import { plain } from '../../extension/data/calc-phrase.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const account = makeAccount(NOW);
const book = makeBook(account);
const say = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' | ');
const near = (r, v) => r.parts.some((p) => p.values?.some((x) => Math.abs(x.v - v) < 0.006));
function answers(rows) {
  for (const [q, ...values] of rows) {
    const r = calculate(q, book);
    assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
    for (const v of values) assert.ok(v instanceof RegExp ? v.test(say(r)) : near(r, v), `${q}: wanted ${v}, got ${say(r)}`);
  }
}
const declines = (list) => { for (const q of list) { const r = calculate(q, book); assert.equal(r.status, 'declined', `${q}: ${say(r)}`); } };

test('day p&l, pl, port, qty', () => {
  answers([
    ['day p&l pltr', /^PLTR is up 3\.40% today/], ['my day p&l', -331.74], ['day pl', -331.74], ['p&l for the day', -331.74], ['total pl', 16682.02], ['nvda pl', 5993.52],
    ['biggest gainer in my port today', /^AAPL made you the most today/], ['worst performer in my portfolio', /^DIS/], ["how's my port", 16682.02],
    ['voo quantity', 24], ['number of shares of all ETFs', 152], ['how many shares of each do i have', /24 VOO, 52 NVDA/],
  ]);
  declines(['avg daily gain', 'p&l per day this month', 'biggest gainer in the market today', 'biggest gainer in my watchlist', 'port forwarding', 'total qty']);
});

test('a period with nothing but a name is the last one', () => {
  const same = (a, b) => assert.equal(say(calculate(a, book)), say(calculate(b, book)), a);
  same('1w nvda', 'nvda last week'.replace('last week', 'in the last week')); same('nvda 1 month', 'nvda in the last month'); same('2w p&l', 'p&l in the last 2 weeks');
  assert.equal(plain('dividends in the next 90 days'), 'dividends in the next 90 days');
  assert.equal(plain('my return in the last 30 days'), 'my return in the last 30 days');
  declines(['nvda 1m', '1 year target nvda', '200d moving average nvda']); // a month, or a million?
});

test('how many times your money', () => {
  answers([
    ['how many x is pltr', /7\.81 times what you paid: \$754\.40 against \$96\.60/], ['have i doubled my money on nvda', /^Yes.*2\.62 times/], ['did nvda 2x for me', /^Yes/], ['have i tripled my money on nvda', /^No/],
    ['am i up 2x on nvda', /^Your NVDA is worth 2\.62 times/], // worth twice as much, but not up by twice: no yes or no
    ['which of my stocks have doubled', /^PLTR .* and NVDA/], ['how many x is voo compared to nvda', 14697.6 / 9698],
    ['if nvda doubles what is it worth', 19396], ['how much to double my tesla position', 2406], // still what-ifs
  ]);
  declines(['how many x earnings is nvda', '3x etf', 'how many x leverage do i have']);
});

test('a few figures at once: each one asked for', () => {
  answers([
    ['nvda avg cost and qty', 52, 71.24], ['quantity and avg price of tesla', 5, 312.4], ['tsla cost basis and current value', 1562, 2406, 844], ['pltr qty and % of port', 4, 1.2797],
    ['VOO share price vs what I paid', 612.4, 455.1, 157.3], ['o avg price and current price', 57.3, 61.85, -4.55], ['nvda and aapl qty and avg cost', 52, 71.24, 28, 182.6], ['what did i pay for voo and what is it now', 10922.4, 14697.6],
  ]);
  answers([['nvda price vs aapl price', 84.8]]); // one figure of two holdings stays a comparison
  declines(['nvda price vs target', 'price vs earnings nvda', 'voo price vs last month']);
});

test('my stuff, and each one', () => {
  for (const q of ['show my stuff', 'list everything', 'whats in here', 'what do we own', 'how much of each do i own']) answers([[q, /^12 holdings worth \$57,633\.35/]]);
  answers([['coke money', 3156.75], ['how much each stock is worth', /^8 individual stocks/], ['how much each stock went up today', /AAPL \+\$63\.28/], ["what's our allocation", /^ETFs 37\.8%/], ['put my holdings in order of value', /^12 holdings/]]);
  declines(['fun money', 'put my stocks in order of gain']);
});

test('what is left of a holding, unless a sale is supposed', () => {
  answers([['how much disney do we have left', 9], ['remaining disney shares', 9], ["what's left of my disney", 9], ['how much nvda is left if i sell 10', 42], ['how much have i got left', 1318.55]]);
  declines(['how much time do i have left', 'how much is left of my deposits', 'how much dividend is left this year']);
});

test('an index, and an amount to get to', () => {
  answers([
    ["what's my s&p 500 exposure", /^You have \$14,697\.60 in VOO/, 24.9315], ['do i own the s&p 500', /^Yes/], ['nasdaq exposure', 4546.8],
    ['how close am I to 1 million', 941048.1], ['percent of the way to 100k', 58.9519, 41048.1], ['am i halfway to 100k', /^Yes/], ['am i halfway to 200k', /^Not yet/], ['have i hit 60k yet', /^Not now/], ['have i hit 59k yet', /It was there on/], ['how close is nvda to 200', 7.2386],
  ]);
  declines(['how did the s&p 500 do', 's&p 500 price', 'exposure to china', 'how close am i to retirement', 'how close is ko earnings']);
});

test('noise goes, a company called BRO stays', () => {
  answers([['how much $ am i up lol', 16682.02], ['bro whats my balance', 58951.9], ['haha whats my worst stock', /^DIS/], ['how much is tesla worth fam', 2406]]);
  assert.match(say(calculate('BRO price', book)), /You don’t hold BRO/);
  declines(['is my bro rich', 'how much is lol worth', 'yo mama stock']);
  const held = structuredClone(account);
  held.snap.positions.push({ symbol: 'BRO', kind: 'stock', quantity: 2, price: 100, changePct: 0, value: 200 });
  assert.match(say(calculate('bro price', makeBook(held))), /BRO is at \$100\.00/);
});

test('a side remark is left out, and the answer says so', () => {
  for (const [q, v, left] of [
    ['grandma sent 250, what can we buy in voo', 250 / 612.4, 'grandma sent 250'], ['if the market drops 35% how much is left for college', 40077.5, 'for college'], ['if we put a $2,000 gift in voo how many shares', 2000 / 612.4, 'gift'],
    ['got a $1,500 bonus, how much voo can i get', 1500 / 612.4], ['my wife wants to know how much we have in nvda', 9698, 'my wife wants to know'], ["i'm nervous, how much am i down today", -331.74, "i'm nervous"],
    ['my mom asked if nvda is up today', -2.35, 'my mom asked'], ['saving for a house, how much cash do i have', 1318.55, 'saving for a house'],
  ]) {
    const r = calculate(q, book);
    assert.equal(r.status, 'answered', `${q}: ${say(r)}`);
    assert.ok(near(r, v), `${q}: ${say(r)}`);
    assert.match(r.parts[0].notes[0], /^I left out “.+”\.$/, q);
    if (left) assert.deepEqual(r.parts[0].leftOut, [left]);
    assert.equal(r.parts[0].question, q);
  }
});

test('a word that could matter is never left out', () => {
  for (const s of ['for my wife not counting nvda', 'if i retire', 'except for the kids', "my wife's account", 'my son has 200 shares', 'for college this year', 'my dad thinks stocks fall', 'without my husband', 'my kids only', 'grandma sent 250']) assert.equal(isAside(s), false, s);
  for (const s of ['for college', "for my son's college fund", 'my wife wants to know', "i'm nervous", 'because i want to buy a house', "i'm new to this"]) assert.equal(isAside(s), true, s);
  for (const q of ['how much do i need for retirement', 'am i on track for retirement', 'do i have enough for a house']) assert.equal(withoutAsides(q), null, q);
  declines(['how much do i need for retirement', 'am i on track for retirement', "how much is in my wife's account", 'how much did i make for my wife not counting nvda', 'my boss gave me 10 nvda shares, how many do i have', 'grandma has 250 in voo']);
  // Kept for something: only that part may be meant, so the whole is offered, not given.
  const r = calculate('how much have i put in for college', book);
  assert.equal(r.status, 'declined'); assert.ok(r.suggestions.length > 0);
});

test('did you mean: questions that have an answer, and nothing answered before a choice', () => {
  for (const [q, ...list] of [
    ['how much moola do i have in nvda', 'How much NVDA do I have?'], ['whats my bodacious balance', 'How much is my account worth?'], ['can i buy tsla with 200', 'Can I buy TSLA with $200?', 'Can I buy 200 shares of TSLA?'],
    ['how much does nvidia make', 'How much am I up on NVDA?', 'How much did NVDA pay me in dividends?'], ["what's the closing price of apple", 'What was the price of AAPL yesterday?', 'What is the price of AAPL now?'],
  ]) {
    const r = calculate(q, book);
    assert.equal(r.status, 'declined', q);
    assert.deepEqual(r.parts[0].suggestions, list, q);
    assert.deepEqual(r.suggestions, list);
    for (const s of list) assert.equal(calculate(s, book).status, 'answered', s);
  }
  // Nothing to offer: advice, nonsense, a word that turns the question around, or no numbers yet.
  for (const q of ['should i sell nvda', 'whats the weather', 'how much am i up unless nvda', 'who is the ceo of apple']) assert.equal(calculate(q, book).parts[0].suggestions, undefined, q);
  assert.equal(calculate('how much moola do i have in nvda', makeBook({ now: NOW })).parts[0].suggestions, undefined);
  assert.ok(calculate('any blorp dividends in the past few weeks', book).suggestions.length <= 3);
});

test('up and down in slang, days and weeks, and sums toward a target', () => {
  answers([
    ['where do i stand', 58951.9, 1318.55, 16682.02], ['whats the damage today', -331.74], ["what's green today", /^5 holdings are up today/], ['whats red', /^2 holdings are down since you bought/], ['did my stocks have a good day', -125.42], ['how did yesterday go', /yesterday/],
    ['has palantir been good to me', 657.8], ['how much am i out on realty income', -136.5], ['is microsoft up since i purchased it', 895.95], ['are any of my positions over 10%', /^VOO .*NVDA .*AAPL/], ['nvda msft aapl today', -233.39, -24.08, 63.28],
    ["how's the week going", -381.69], ['how do my holdings split by type', /^ETFs 37\.8%/], ['what was my lowest balance', /^The lowest value I’ve saved/], ['next ko dividend date and amount', 22.95], ['tlh opportunities', /DIS is down \$327\.60/], ['how much have i put in vs what its worth', 57633.35, 40951.33],
    ['how much crypto should i sell to get to 5%', 758.91], ['a quarter of my portfolio', 14737.98], ['how many shares of voo is 5000', 5000 / 612.4], ['risk 1% of account how much is that', 589.52], ['how much could i withdraw a month at 4%', 196.51],
  ]);
  declines(['how much should i sell', 'should i sell nvda to get to 10%', 'withdraw 4% a month', 'do i have green energy']);
});

test('without what you paid, or with two things under one ticker, no guess', () => {
  const bare = makeBook({ ...account, details: null });
  assert.equal(calculate('nvda avg cost and qty', bare).status, 'declined');
  assert.equal(calculate('nvda avg cost and qty', bare).need?.details, true);
  assert.equal(calculate('nvda qty and value', bare).status, 'answered');
  assert.equal(calculate('how many x is pltr', bare).status, 'declined');
  const twin = structuredClone(account);
  twin.snap.positions.push({ symbol: 'BTC', kind: 'etf', quantity: 10, price: 40, changePct: 0, value: 400 });
  assert.equal(calculate('btc avg cost and price', makeBook(twin)).status, 'declined');
  assert.equal(calculate('how much do i have in the s&p', makeBook({ ...account, snap: { ...account.snap, positions: account.snap.positions.filter((p) => p.symbol !== 'VOO') } })).parts[0].values[0].v, 0);
});
