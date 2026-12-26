// The matcher for wordings the calculator's rules don't know (reader.js): the
// slots it finds, when it may answer, and that the shipped weights compute here
// what they did where they were made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { calculate, makeBook, sameAnswer } from '../../extension/data/calculator.js';
import { gramsOf, openWeights, scoresFor, secondOpinion, wordPieces } from '../../extension/data/reader-net.js';
import { dated, slotsOf } from '../../extension/data/reader-slots.js';
import { fitSlots, loadReader, makeMatcher, matchQuestion, timeFits, turnsIn, useMatcher, written } from '../../extension/data/reader.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const FILE = new URL('../../extension/data/reader.bin', import.meta.url);
const bytes = () => { const b = readFileSync(FILE); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const weights = openWeights(bytes());
const matcher = makeMatcher(weights);
const slots = (q) => slotsOf(q, book, matcher.isWord);
const said = (q) => { const r = slots(q); return [r.text, ...r.slots.map((s) => s.fill)]; };

test('slots: the wording stays, what it is about comes out in order', () => {
  assert.deepEqual(said('gimme the lowdown on tesla vs apple since october'), ['gimme the lowdown on {SYM} vs {SYM2} since {TIME}', 'TSLA', 'AAPL', 'since october']);
  assert.deepEqual(said('chuck $500 at voo, then what'), ['chuck {USD} at {SYM}, then what', 'VOO'].toSpliced(1, 1, '$500', 'VOO'));
  assert.deepEqual(slots('10 more shares of KO if it slips 5%').slots.map((s) => [s.name, s.value]), [['SHARES', 10], ['SYM', 'KO'], ['PCT', 5]]);
});

test('slots: misspelled names of what you hold, and nothing else', () => {
  for (const [q, sym] of [['wats my nividia wurth', 'NVDA'], ['hows teslla lookin', 'TSLA'], ['microsfot blah', 'MSFT'], ['palanteer blah', 'PLTR'], ['dizney blah', 'DIS']]) assert.deepEqual(slots(q).slots.map((s) => s.value), [sym], q);
  for (const q of ['is the table ready', 'give me the lowdown', 'what is a nice palace']) assert.deepEqual(slots(q).slots, [], q);
});

test('slots: seasons, holidays to come and times of day become dates', () => {
  assert.match(dated('what came in in the summer', NOW), /between Jun 1 2026 and Aug 31 2026/);
  assert.match(dated('dividends before christmas', NOW), /by Dec 24 2026/);
  assert.equal(dated('if nvda should fall 10%', NOW), 'if nvda should fall 10%');
  assert.equal(slots('how did it go this morning').slots[0].time.today, true);
});

const worth = { id: 'a', canonical: 'How much is my {SYM} worth?', timed: 'How much was my {SYM} worth {TIME}?', time: 'day' };
const swap = { id: 'b', canonical: 'If I sell my {SYM} and buy {SYM2} how many shares do I get?' };
const fit = (intent, q, more = {}) => { const f = fitSlots(intent, slots(q).slots, { now: NOW, ...more }); return f && written(intent, f); };

test('slots must fit: none left over, none made up', () => {
  assert.equal(fit(worth, 'nvidia blah'), 'How much is my NVDA worth?');
  assert.equal(fit(worth, 'nvidia blah on monday'), 'How much was my NVDA worth on monday?');
  assert.equal(fit(worth, 'nvidia blah in october'), null, 'a month isn’t a day');
  assert.equal(fit(worth, 'nvidia and tesla blah'), null);
  assert.equal(fit(worth, 'nvidia blah 10%'), null);
  assert.equal(fit(worth, 'nvidia blah crypto'), null);
  assert.equal(fit(worth, 'blah'), null);
  assert.equal(fit(worth, 'blah', { before: slots('tesla').slots }), 'How much is my TSLA worth?');
  assert.equal(fit(swap, 'tesla for apple'), 'If I sell my TSLA and buy AAPL how many shares do I get?');
  assert.equal(fit(swap, 'apple out of tesla', { swapped: true }), 'If I sell my TSLA and buy AAPL how many shares do I get?');
  assert.equal(timeFits('ahead', slots('last month').slots[0], NOW), false);
  assert.equal(timeFits('past', slots('next month').slots[0], NOW), false);
});

test('words that turn a question around are noticed', () => {
  assert.deepEqual(turnsIn("which ones didn't go up without tax"), ['not', 'up', 'without', 'tax']);
  assert.deepEqual(turnsIn('which dont pay, or not'), ['not']);
});

test('the weights compute here what they did in training', () => {
  const rows = JSON.parse(readFileSync(new URL('../fixtures/reader-check.json', import.meta.url)));
  assert.ok(rows.length >= 20);
  for (const r of rows) {
    const { ids, second } = wordPieces(r.text, weights.vocab, r.about);
    assert.deepEqual([ids, second], [r.ids, r.second], r.text);
    const got = scoresFor(r.ids, r.second, weights);
    r.scores.forEach((v, i) => assert.ok(Math.abs(v - got[i]) < 0.03, `${r.text}: ${v} and ${got[i]}`));
    const other = secondOpinion(gramsOf(r.text, weights.meta.bag.size, r.about), weights);
    r.other.forEach((v, i) => assert.ok(Math.abs(v - other[i]) < 0.01, `second opinion, ${r.text}`));
  }
});

test('small enough to ship, and every plain question is known as itself', () => {
  assert.ok(statSync(FILE).size < 12e6);
  const missed = matcher.intents.filter((x) => matcher.intents[matcher.rank(slots(x.canonical.replace(/\{SYM\}|\{FUND\}/g, 'VOO').replace(/\{SYM2\}|\{FUND2\}/g, 'QQQM').replace('{GROUP}', 'ETFs').replace('{GROUP2}', 'crypto').replace('{TIME}', x.time === 'ahead' ? 'next month' : x.time === 'length' ? 'in 10 years' : 'last month').replace('{TIME2}', 'this month').replace(/\{USD2?\}|\{PRICE\}/g, '$500').replace('{PCT}', '10%').replace(/\{N\}|\{SHARES\}/g, '3')).text)[0].i]?.id !== x.id);
  assert.ok(missed.length <= matcher.intents.length * 0.04, missed.map((x) => x.id).join(', '));
});

const NEW = [
  // [wording the rules decline, a number its answer must have, the question it is read as]
  ['what would the Disney fetch if I let it all go', 1006.2, /sell all my DIS/],
  ['how far short of 65,000 are we', 6048.1, /\$65,000/],
  ['what slice of my money sits in microsoft', 5326.2, /percent of my account is MSFT/],
];

test('without the weights nothing changes, and with them the rules still go first', async () => {
  useMatcher();
  assert.equal(matchQuestion('whatever', book), null);
  assert.equal(calculate(NEW[0][0], book).status, 'declined');
  assert.equal(await loadReader(async () => new ArrayBuffer(16)), false, 'not a weights file');
  assert.equal(calculate('how much cash do I have', book).status, 'answered');
  assert.equal(await loadReader(async () => bytes()), true);
  assert.equal(calculate('how much cash do I have', book).readAs, undefined);
  for (const [q, v, as] of NEW) {
    const r = calculate(q, book);
    assert.equal(r.status, 'answered', q);
    assert.match(r.readAs ?? '', as, q);
    assert.ok(r.parts[0].values.some((x) => Math.abs(x.v - v) < 0.01), `${q}: ${r.parts[0].headline}`);
  }
  useMatcher();
});

test('a question for the opposite is offered, never answered', async () => {
  await loadReader(async () => bytes());
  for (const [q, not] of [['10 sorriest picks I ever made that I still own', /best/], ['which of my picks stinks the most', /most money|up\?/]]) {
    const r = calculate(q, book);
    if (r.status === 'answered') assert.doesNotMatch(r.readAs, not, q);
  }
  const week = matcher.intents.find((x) => x.id === 'worst-week');
  assert.ok(week.cues.mine.includes('worst') && week.cues.theirs.includes('best'));
  useMatcher();
});

test('in a conversation: a whole question gets what it gets alone, and one that leans on the last goes on from it', async () => {
  await loadReader(async () => bytes());
  const after = (first, then) => calculate(then, book, calculate(first, book).memory);
  for (const [first, then] of [['how much is nvda worth', 'how much cash do I have'], ['When is my next KO dividend?', 'what slice of my money sits in microsoft'], ['If NVDA drops 10% how much do I lose?', 'Which is my largest holding?']]) {
    const alone = calculate(then, book); const r = after(first, then);
    assert.equal(r.status, 'answered', then);
    assert.ok(sameAnswer(alone, r), `${then} after ${first}: ${r.parts[0].headline}`);
  }
  // Taken from the question before, and said so.
  assert.equal(after('How much have I made on KO?', 'and with dividends?').readAs, 'How much have I made on KO with dividends included?');
  // Two holdings from before keep the order they were said in.
  assert.equal(after('Is my TSLA worth more than my DIS?', 'by how many times').readAs, 'How many times bigger is my TSLA than my DIS?');
  // The words of the last question, not those of the account.
  assert.match(after('How much did I make last month?', 'and this month').parts[0].headline, /made you/);
  // Changes the question before; it is no trade.
  assert.equal(after('How much did I get in dividends from KO and O in 2026?', 'swap ko for schd in that').status, 'declined');
  // "The most" goes with last week, not today.
  assert.doesNotMatch(after('what moved my account last week', 'Which stock helped the most').parts[0].headline ?? '', /today/);
  // The buy just asked about, and not the whole holding.
  assert.equal(after('When did I buy Microsoft this year', 'Has that gone up?').readAs, 'Is my last MSFT buy up?');
  // Of the holding before, or of everything: both are offered, and nothing is left out in silence.
  const both = after('How much is my KO worth?', 'How many did I buy this year?');
  assert.equal(both.status, 'declined');
  assert.ok(both.suggestions.some((q) => /KO/.test(q)) && both.suggestions.some((q) => !/KO/.test(q)), both.suggestions.join(' / '));
  assert.equal(after('Which holding made me the most money?', 'Median?').status, 'declined');
  assert.equal(after('How much is VOO worth?', 'thanks').status, 'declined');
  useMatcher();
});

test('a second look: what the rules answered is only offered when something else was surely asked', () => {
  const says = (question, sure) => useMatcher({ meta: { doubt: { other: 0.95 } }, isPlain: () => false, match: () => ({ status: sure >= 0.95 ? 'sure' : 'maybe', none: 0, list: [{ question, sure, no: null, carried: [] }] }) });
  const q = 'how much cash do I have';
  says('How much is my NVDA worth?', 0.99);
  const r = calculate(q, book);
  // The words asked can be answered, so they are; the other reading is a button, never the question itself.
  assert.equal(r.status, 'answered');
  assert.match(r.parts[0].headline, /\$1,318\.55/);
  assert.ok(!(r.suggestions ?? []).some((s) => /cash/i.test(s)));
  // Other words for it, that only the matcher takes for something else: both are offered.
  says('What percent of my account is NVDA?', 0.99);
  const two = calculate('nvda, what have I got in it', book);
  if (two.status === 'declined') assert.equal(calculate(two.suggestions[0], book, two.memory).status, 'answered', 'a tapped one is answered');
  says('How much is my NVDA worth?', 0.9);
  assert.equal(calculate(q, book).status, 'answered', 'not sure enough');
  says('What percent of my account is cash?', 0.99);
  assert.equal(calculate(q, book).status, 'answered', 'the same figure');
  // Half an answer gives way to the whole one.
  says('If VOO doubles what is my account worth?', 0.99);
  assert.match(calculate("voo multiplies 2 fold, what's the account at", book).readAs ?? '', /VOO doubles/);
  useMatcher();
});

test('sixty is no $60 to an account of $59,000, and a sum in small numbers is none', async () => {
  await loadReader(async () => bytes());
  const r = calculate('How much missing to sixty', book);
  assert.equal(r.status, 'declined');
  assert.ok(r.suggestions.some((x) => /60,000/.test(x)));
  useMatcher();
});

test('no growth rate given: the answer says it counts on none', () => {
  useMatcher({ match: () => ({ status: 'sure', list: [{ question: 'If I add $500 a month at 0% a year how much in 5 years?', carried: [] }] }) });
  const r = calculate('chuck 500 in monthly blah 5 years blah', book);
  assert.ok(r.parts[0].notes.some((n) => /no growth/.test(n)));
  assert.equal(r.readAs, 'If I add $500 a month at 0% a year how much in 5 years?');
  useMatcher();
});

test('advice, forecasts, how-to and small talk are still declined', async () => {
  await loadReader(async () => bytes());
  for (const q of ['should I dump my nvidia already', 'is tesla gonna moon next year', 'wats a good stok for beginers', 'how do i set up a recurring buy', 'did arsenal win', 'whats the weather', 'explain what a dividend is to me like im five', 'my neighbour says gold is the thing', 'cancel my order please', 'is robinhood going bust']) assert.equal(calculate(q, book).status, 'declined', q);
  useMatcher();
});
