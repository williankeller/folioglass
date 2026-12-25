// Conversations with Ask's calculator: every answer below was worked out by hand
// from the made-up account (test/fixtures/ask-account.mjs), as it is on Dec 16, 2026.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook, frameOf, applyFrame, kindOf } from '../../extension/data/calculator.js';
import { sceneOf, say } from '../../extension/data/calc-frame.js';
import { asOwner } from '../../extension/data/calc-owner.js';
import { makeAccount } from '../fixtures/ask-account.mjs';
import { tapping } from '../fixtures/tap.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));

// [shares, price, average cost, today %]
const H = { VOO: [24, 612.4, 455.1, -0.62], NVDA: [52, 186.5, 71.24, -2.35], AAPL: [28, 271.3, 182.6, 0.84], MSFT: [11, 484.2, 402.75, -0.45], QQQM: [18, 252.6, 214.3, -1.1], BTC: [0.042, 88250, 61400, -1.84], KO: [45, 70.15, 58.9, 0.31], SCHD: [110, 27.45, 25.88, 0.18], TSLA: [5, 481.2, 312.4, 1.92], O: [30, 57.3, 61.85, -0.21], DIS: [9, 111.8, 148.2, -0.74], PLTR: [4, 188.6, 24.15, 3.4] };
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const worth = (...s) => sum(s, (x) => H[x][0] * H[x][1]);
const paid = (...s) => sum(s, (x) => H[x][0] * H[x][2]);
const gain = (...s) => worth(...s) - paid(...s);
/** What today did: the value now, less what it was before today's percent. */
const today = (...s) => sum(s, (x) => worth(x) - worth(x) / (1 + H[x][3] / 100));
const CASH = 1318.55;
const ALL = worth(...Object.keys(H)) + CASH;
const ETFS = ['VOO', 'QQQM', 'SCHD'];
const pct = (x) => (x / ALL) * 100;

/** Asks the questions one after the other, each with what the one before left, and taps what is offered. */
export function talk(chain, b = book) {
  let memory = null;
  let r = null;
  for (const q of chain.split(' >> ')) { r = tapping(q, b, memory); memory = r.memory; }
  return r;
}
const said = (r) => r.parts.map((p) => p.headline ?? `(${p.reason})`).join(' | ');
/** [chain, the numbers the last answer must have, and what it must say]. */
function chains(list) {
  for (const [chain, want, text] of list) {
    const r = talk(chain);
    const values = r.parts.filter((p) => p.status === 'answered').flatMap((p) => p.values.map((v) => v.v));
    assert.notEqual(r.status, 'declined', `${chain}: ${said(r)}`);
    for (const x of [want].flat()) if (x != null) assert.ok(values.some((v) => Math.abs(Math.abs(v) - Math.abs(x)) < 0.006), `${chain}: wanted ${x}, got ${said(r)}`);
    if (text) assert.match(said(r), text, chain);
  }
}
const declines = (list) => { for (const c of list) { const r = talk(c); assert.equal(r.status, 'declined', `${c}: ${said(r)}`); } };
const reading = (chain) => talk(chain).parts.find((p) => p.status === 'answered').reading;

test('another holding, the same question', () => {
  chains([
    ['how much is my apple worth >> and tesla?', worth('TSLA')],
    ['how much is my apple worth >> and tesla? >> in percent', pct(worth('TSLA')), /TSLA/],
    ['how much is my apple worth >> and tesla? >> sum of the two', worth('AAPL', 'TSLA')],
    ['what did i pay for coke >> same for disney', paid('DIS')],
    ['average cost of nvidia >> what about palantir', 24.15],
    ['how much am i up on tesla >> no i meant microsoft', gain('MSFT')],
    ['how much am i up on tesla >> sorry, microsoft >> the other one', gain('TSLA')],
    ['how much am i up on tesla >> microsoft? >> both together', gain('TSLA', 'MSFT')],
    ['when is nvidia earnings >> and apple?', null, /AAPL.*Jan 22, 2027/],
    ['earnings for microsoft >> same for tesla and apple', null, /TSLA.*Jan 18, 2027.*AAPL.*Jan 22, 2027/],
    ['yield on cost for KO? >> Same for SCHD and O', null, /SCHD yields.*O yields/],
    ['what percent of my portfolio is apple >> microsoft >> all three with nvidia', pct(worth('AAPL', 'MSFT', 'NVDA'))],
    ['value of my apple and what was paid for it >> same for microsoft and tesla', null, /MSFT.*TSLA/],
    ['how is nvda doing today >> and voo', today('VOO')],
    ['share price of coke >> and o', 57.3],
    ['how many shares of schd do i have >> and voo?', 24],
  ]);
});

test('what "it", "that" and "those" are', () => {
  chains([
    ['how much is my tesla worth >> what did i pay for it', paid('TSLA')],
    ['how much have i made on nvidia >> avg cost on that?', 71.24],
    ['how much have i made on nvidia >> how many shares is that', 52],
    ['how much did tesla cost me >> per share?', 312.4],
    ["how much did tesla cost me >> per share? >> what's it at now", 481.2],
    ['how much did tesla cost me >> so what am i up', gain('TSLA')],
    ["what's nvidia at >> what did i pay", paid('NVDA')],
    ["what's nvidia at >> what did i pay >> gain on that", gain('NVDA')],
    ['is apple bigger than microsoft for me >> cost basis on both', [paid('AAPL'), paid('MSFT')]],
    ['is apple bigger than microsoft for me >> how much are they up today', null, /AAPL.*MSFT/],
    ['what is my biggest holding >> how much am i up on it', gain('VOO')],
    ['my worst stock >> what is it worth', worth('DIS')],
    ['my worst stock >> how much would i get if i sold it', worth('DIS')],
    ['which of my holdings are down >> how much are they worth together', worth('DIS', 'O')],
    ['which of my holdings are down >> what did i pay for them', paid('DIS', 'O')],
    ['which of my holdings pay no dividend >> how much do i have in those', worth('BTC', 'TSLA', 'PLTR')],
    ['which etfs are down today >> how much do i have in them', worth('VOO', 'QQQM')],
    ['what are my etfs worth >> what did i pay for them', paid(...ETFS)],
    ['what are my etfs worth >> which one is the biggest', worth('VOO'), /VOO/],
    ['aapl and tsla worth >> the first one in percent', pct(worth('AAPL'))],
    ['aapl and tsla worth >> the second one', worth('TSLA')],
    ['how much is my crypto worth >> how much is it up', gain('BTC')],
    ['how is my crypto doing >> how much is it as a percent of my portfolio', pct(worth('BTC'))],
  ]);
});

test('a few words: a figure, a count, an end', () => {
  chains([
    ['how much cash do i have >> in percent', pct(CASH)],
    ['how much did i make on apple >> % wise', (gain('AAPL') / paid('AAPL')) * 100],
    ['how much am i up overall >> as a percentage', (gain(...Object.keys(H)) / paid(...Object.keys(H))) * 100],
    ['how did i do today >> worst one', today('NVDA'), /NVDA lost you the most today/],
    ['how did i do today >> and the best?', today('AAPL'), /AAPL made you the most today/],
    ['am i up this week >> how about today >> which one hurt me the most', today('NVDA'), /NVDA lost/],
    ['which of my holdings are down today >> how many is that', null, /7 holdings are down/],
    ['which of my holdings are down today >> worst one >> what is it worth', worth('NVDA')],
    ['what do i own >> how many is that', 12],
    ['top holding >> percent?', pct(worth('VOO'))],
    ['top holding >> second one?', worth('NVDA'), /NVDA/],
    ['which of my holdings are up today >> and the ones that are down?', null, /7 holdings are down today/],
    ['are any of my stocks red today >> just the etfs', today('VOO', 'QQQM')],
    ['who pays me the most dividends this year >> and the least', null, /NVDA paid you the least/],
    ['how much did i deposit this year >> biggest one', 2000, /Apr 10, 2026/],
    ['how much did i deposit this year >> biggest one >> when was that', null, /Apr 10, 2026/],
  ]);
});

test('money coming in and going out', () => {
  chains([
    ['how much did coke pay me this year >> when is the next one', 22.95, /Dec 23, 2026/],
    ['how much did coke pay me this year >> when is the next one >> same for realty income', 8.1, /O’s next/],
    ['dividends this month >> from who', [41.28, 0.52]],
    ['dividends in november >> and in october?', 14.85],
    ['dividends in november >> october too >> which month was best', 81.52, /August 2026/],
    ['dividends this year >> just ko', 89.74],
    ['dividends from ko and o this year >> as a percent of all of it', 30.3405],
    ['ko dividends this year >> and o >> sum of the two', 165.28],
    ['income over the last 12 months >> as a monthly figure', 46.97],
    ['dividends this year >> split that by month', [81.52, 7.74]],
    ['dividends this year >> monthly average', 45.7227],
    ['how much did i deposit this year >> list them with the dates', null, /Dec 8, 2026 \$750\.00.*Jan 20, 2026 \$1,000\.00/],
    ['how much did i deposit this year >> on average per month', 636.3636],
    ['how much did i deposit since september 1 >> and before it, this year?', 5000],
    ['did i take any money out this year >> and how much did i put in', 7750],
    ['did i take any money out this year >> when', null, /Jul 17, 2026/],
    ['interest this year >> and dividends', 544.75],
    ['what dividends are coming in the next 90 days >> how much from coke', 45.9],
    ['how many shares of coke do i own >> what do they pay me a year', 91.8614],
    ['how many shares of coke do i own >> yield? >> on cost?', null, /3\.47% on what you paid/],
    ['what does realty income pay a year >> how much has it paid me this year', 75.54],
  ]);
});

test('a time that goes on, or changes', () => {
  chains([
    ['how much did i make on apple >> and this month?', null, /AAPL is up 3\.1% this month/],
    ['how did my account do this month >> on apple?', null, /AAPL is up 3\.1% this month/],
    ['how is nvidia doing today >> and since i bought?', gain('NVDA')],
    ['how is nvidia doing today >> overall', gain('NVDA')],
    ['how much was my account worth on Nov 30 >> and the cash?', 1511.35, /Nov 30, 2026/],
    ['how much was my account worth on Nov 30 >> how many nvidia shares did i have on that date', 48],
    ['how much was my account worth on Nov 30 >> how many nvidia shares did i have then >> and now?', 52],
    ['how much was my account worth on Nov 30 >> and now', ALL],
    ['btc price >> on dec 1? >> so up or down since', 1.2957],
    ['how did my account do last week >> since thanksgiving?', null, /since Nov 26, 2026/],
    ['how did my account do this month >> best day', 619.3, /Dec 7, 2026/],
    ['how did my account do this month >> without the deposits', 1152.59],
    ['how did my account do this month >> compared to the market', null, /VOO is \+2\.3%/],
    ['how did my account do this month >> vs last week?', null, /against last week/],
    ['voo vs qqqm this month >> and today?', null, /VOO is −0\.62% today and QQQM is −1\.10%/],
    ['how is my crypto doing >> since november 20? >> compared to my etfs', null, /your crypto is 2\.1 points behind/],
    ['whats the high for nvda >> how far off are we', 194.08, /\$7\.58 \(3\.9%\) below/],
    ['nvda high since nov 6 >> % off that', 3.9056],
    ['what did i buy this month >> and last month?', 598.75 + 2 * 264.2],
    ['what did i buy in september >> and in october', 344],
    ['last trade >> the one before that', null, /Dec 4, 2026 bought 10 SCHD/],
    ['when did i sell disney >> how has it done since then', null, /DIS is up/],
    ['what did i sell this year >> the disney one, when was that', null, /Nov 27, 2026 sold 3 DIS/],
  ]);
});

test('a what-if goes on', () => {
  const sold = CASH + worth('DIS');
  chains([
    ['if nvidia drops 20% how much do i lose >> and 30%?', -0.3 * worth('NVDA')],
    ['if nvidia drops 20% how much do i lose >> what would my account be worth then', ALL - 0.2 * worth('NVDA')],
    ['if nvidia drops 20% how much do i lose >> and tesla?', -0.2 * worth('TSLA')],
    ['how much do i lose if the whole thing drops 10% >> 20', -0.2 * (ALL - CASH)],
    ['if the market drops 10% what do i lose >> 20', -0.2 * (ALL - CASH - worth('BTC'))],
    ['if btc hits 100k how much is mine >> 1 mil', 42000],
    ['if tesla goes to 600 how much do i make >> 700 >> what percent would it be of my portfolio', (3500 / (ALL + 3500 - worth('TSLA'))) * 100],
    ['if i sell all my disney how much do i get >> how much cash would i have then', sold],
    ['if i sell all my disney how much do i get >> how much cash would i have then >> plus palantir', sold + worth('PLTR')],
    ['if i sell all my nvidia how much do i get >> how much of that is profit', gain('NVDA')],
    ['sell half my nvidia, what do i get >> all of it', worth('NVDA')],
    ['if i put $2,800 in cash how much is my account worth >> and the cash in percent?', null, /\$4,118\.55 in cash.*\$61,751\.90/],
    ['if i buy 3 more MSFT what is the new average >> do i have enough for that?', [1452.6, 134.05]],
    ['how much would 10 shares of schd cost >> can i afford that', [274.5, CASH - 274.5]],
    ['how much would 10 shares of schd cost >> how much would they pay me a year', 10.3761],
    ['can i afford 2 shares of voo >> 3?', [1837.2, 518.65]],
    ['if i put 500 in schd >> what about voo instead', 500 / 612.4],
    ['if i put 500 in schd >> what about voo instead >> 700', 700 / 612.4],
    ['if i put 1000 into microsoft whats my new average >> make it 2000', (paid('MSFT') + 2000) / (11 + 2000 / 484.2)],
    ['how much voo could i get if i sold all my disney >> what would my voo be then', worth('VOO') + worth('DIS')],
    ['whats the high for nvda >> if it gets back there how much do i make', 52 * (194.08 - 186.5)],
    ['how much did i make on nvidia >> what if it drops 10%', -0.1 * worth('NVDA')],
    ['how much cash do i have >> how many VOO shares can i buy with that', CASH / 612.4],
    ['how much is one share of voo >> with cash I have now how many can I buy', CASH / 612.4],
    ['should i sell nvidia >> how much would i get for it', worth('NVDA')],
    ['how far am i from 60k >> 65k?', 65000 - ALL],
  ]);
});

test('what was understood of a question that was declined still counts', () => {
  chains([
    ['what is the vibe of coca cola >> what did i pay for it', paid('KO')],
    ['is it wise at my age to hold bitcoin? >> how much of it do i hold', worth('BTC')],
    ['The dividend of VOO, is it always 41 dollars? >> When will the next arrive?', 41.28, /Mar 8, 2027/],
    ['the zebra dividends from schd in october >> and in november', 28.6],
    ['okay how much is there all together with the cash also >> and without the cash', ALL - CASH],
    ['why is my nvidia so silly >> how much is it up', gain('NVDA')],
    ['how much is apple worth >> thanks >> and microsoft', worth('MSFT')],
  ]);
  const r = calculate('should i sell disney', book);
  assert.equal(r.status, 'declined');
  assert.equal(r.memory.sym, 'DIS');
  assert.equal(r.memory.answered, false);
});

test('a part of the last question is never dropped without a word', () => {
  // What is kept is in the reading.
  assert.match(reading('how did i do today >> worst one'), /today/);
  assert.match(talk('if i put $2,800 in cash how much is my account worth >> how much cash do i have then').offered[0], /^If I add \$2800 cash, how much cash do I have\?$/);
  assert.match(reading('how much was my account worth on Nov 30 >> and the cash?'), /on Nov 30, 2026/);
  assert.match(reading('how much have i made on nvidia >> avg cost on that?'), /NVDA/);
  assert.deepEqual(talk('how did i do today >> worst one').offered, ['Worst holding today?']);
  assert.equal(talk('dividends this month >> just ko').parts[0].carried, 'this month');
  // What can't be kept means there is no answer, and not the answer without it.
  declines([
    'If I put 13º salary, 2.800, how much stays the total >> and the cash in percent?',
    'if nvidia drops 20% how much do i lose >> how much would it be worth',
    'if i sell all my disney how much do i get >> best day',
    'how much was my account worth on Nov 30 >> what percent was nvidia then',
    'how much did i deposit over the summer >> list them by month',
    'dividends this year >> from the blue ones',
    'how many of my shares would give me 50 a month >> and the cost?',
  ]);
});

test('a question of its own starts fresh', () => {
  chains([
    ['if nvidia drops 20% how much do i lose >> how much cash do i have', CASH],
    ['how did i do today >> how much am i up on tesla since i bought', gain('TSLA')],
    ['dividends this month >> how much is my account worth', ALL],
    ['how much was my account worth on Nov 30 >> how much is my tesla worth', worth('TSLA')],
    ['how much did i make on apple this month >> what is my biggest holding', worth('VOO')],
    ['what did i buy last month >> what did i sell this year', 884.2 + 327.75],
  ]);
  // On the holding, or on everything: both are offered.
  assert.deepEqual(talk('how much nvda do i have >> how much am i up').offered, ['How much am I up on NVDA?', 'How much am I up overall?']);
  assert.deepEqual(talk('if i sell all my disney how much do i get >> dividends this year').offered, ['Dividends from DIS this year?', 'Dividends this year?']);
  for (const c of ['if nvidia drops 20% how much do i lose >> how much cash do i have', 'dividends this month >> how much is my account worth']) assert.equal(talk(c).parts[0].carried, undefined, c);
});

test('near misses: what looks like a follow-up and can’t be one', () => {
  declines([
    'and tesla?', 'in percent', 'the other one', 'sum of the two', 'how much did i pay for that', 'and before it?', 'do i have enough for that?',
    'how much is my apple worth >> the other one',
    'how much is my apple worth >> sum of the three',
    'how much is my apple worth >> is that a lot',
    'how much is my apple worth >> will it go up',
    'how much is my apple worth >> should i sell it',
    'how much is my apple worth >> what about the weather',
    'how much did i deposit this year >> is that better than a savings account',
    'last trade >> the one before that >> how much is it up',
    'which of my holdings are down >> the best one',
    'dividends from the moon this year on pluto >> how much was that in euros',
    'how much did i make on apple >> did he do it',
    'what is my biggest holding >> how much am i up on it >> smallest?',
    'how much cash do i have >> per share',
    'when is nvidia earnings >> as a monthly figure',
  ]);
});

test('sentences that set the scene', () => {
  chains([
    ['I separated on September 1st. What did I deposit after that?', 2750, /since Sep 1, 2026/],
    ['I separated on September 1st. What did I deposit after that? >> And before it, this year?', 5000],
    ['I moved on September 1st. What did I buy after that?', 5 * 68.8 + 6 * 171.9 + 713.6 + 271 + 598.75 + 528.4],
    ['We got married on October 10. How much have we put in since?', 1750],
    ['Valuation date is November 30. What was it on that day?', 57049.31],
    ['Valuation date is November 30. What was it on that day? >> And the cash on the same day?', 1511.35],
    ['I bought some apple on November 13. How is it doing since then?', null, /AAPL is up 6\.5% since Nov 13, 2026/],
    ['He bought Coca-Cola because he worked there. How much is he up on it?', gain('KO')],
  ]);
  const scene = sceneOf('I separated on September 1st. What did I deposit after that?', book);
  assert.equal(scene.question, 'What did I deposit after that?');
  assert.equal(scene.frame.period.from, new Date(2026, 8, 1).getTime());
  assert.equal(sceneOf('How much cash do I have? What did I pay for apple?', book), null, 'two questions are not a scene');
  assert.equal(sceneOf('how much is apple worth', book), null);
});

test('someone asking for the owner', () => {
  chains([
    ["Dad wants to know how much money he's got in there", ALL],
    ["Dad wants to know how much money he's got in there >> does he own any apple >> how much is he up on it", gain('AAPL')],
    ['how much cash does mom have', CASH], ['how much cash does mom have >> can she buy 3 shares of coke with that', 3 * 70.15],
    ['how much does he have in tesla', worth('TSLA')], ['what did she pay for coke', paid('KO')], ['did he take any money out this year', 300],
    ['what are his biggest holdings', worth('VOO')], ['how much is his disney down', gain('DIS')],
  ]);
  declines(["how much is in my wife's account", "what is my son's portfolio worth", 'how much does he have in his own account', "how much did my dad's account make today"]);
  assert.match(talk('how much cash does mom have').parts[0].notes[0], /mom.*owner/);
  // Two people: "I" is the owner, and "he" is somebody else.
  assert.equal(asOwner('am i up more than he is'), null);
  assert.equal(asOwner('if I keep the funds and he takes the stocks, who has more'), null);
  assert.equal(asOwner('when do they pay me'), null);
  assert.equal(asOwner('how much is nvda worth'), null);
  assert.deepEqual(asOwner('how much does he have'), { text: 'how much do i have', as: 'he' });
});

test('since a day, and that day against now, are the same sum', () => {
  const [since, vs] = [talk('how much is my account up since Nov 30'), talk('account Nov 30 vs now')];
  const total = ALL - 57049.31; // saved on Nov 30, at 4 pm
  for (const r of [since, vs]) {
    assert.ok(r.parts[0].values.some((v) => Math.abs(v.v - total) < 0.006), said(r));
    assert.ok(r.parts[0].notes.some((n) => /starts from the last value I saved on Nov 30, 2026/.test(n)), r.parts[0].notes.join(' '));
  }
  // Nothing saved on the day: the last one before it, and it says so.
  const account = makeAccount(NOW);
  const gap = makeBook({ ...account, records: account.records.filter((x) => new Date(x.readAt).getDate() !== 30) });
  const r = calculate('how much is my account up since Nov 30', gap);
  assert.equal(r.status, 'answered');
  assert.match(r.parts[0].notes.join(' '), /saved nothing on Nov 30, 2026.*saved on Nov 29, 2026/);
});

test('frameOf and applyFrame, for a question read by rules or by a matcher', () => {
  const r = calculate('how much did i make on apple this month', book);
  const f = frameOf(r, 'how much did i make on apple this month', book);
  assert.equal(f.intent, r.parts[0].id);
  assert.deepEqual([f.sym, f.syms, f.topic, f.when, f.answered], ['AAPL', ['AAPL'], 'gain', 'this month', true]);
  assert.ok(f.values.length);
  assert.deepEqual(JSON.parse(JSON.stringify(f)), f, 'plain data');
  // A matcher's result: an id, and the question it was matched to.
  const matched = { status: 'answered', id: 'holding-return', headline: 'You paid $1,562.00 for your TSLA.', values: [{ label: 'TSLA cost', v: 1562, unit: 'usd' }], memory: { sym: 'TSLA', group: null, text: 'how much did i pay for TSLA' } };
  const g = frameOf(matched, 'the tesla purchase set me back how much', book);
  const went = applyFrame('and disney?', g, book);
  assert.equal(went.text, 'how much did i pay for DIS');
  assert.equal(kindOf('and disney?', went.text, g, book), 'swap');
  assert.equal(kindOf('and disney too', went.text, g, book), 'other');
  assert.equal(frameOf(matched, 'x').sym, 'TSLA', 'also without the book');
  assert.deepEqual(applyFrame('avg cost', f, book).used, ['AAPL']);
  assert.equal(applyFrame('how much cash do i have', f, book), null);
  assert.equal(applyFrame('avg cost', null, book), null);
  // The memory there was before.
  assert.equal(applyFrame('avg cost', { sym: 'KO', group: null, text: 'how much is KO worth' }, book).text, 'average cost of KO');
  assert.equal(calculate('and tesla?', book, { sym: 'KO', group: null, text: 'how much is KO worth' }).status, 'answered');
  assert.equal(calculate('how much is it worth', book, { sym: 'KO' }).status, 'answered');
  assert.match(said(tapping('which is best', book, { sym: null, group: 'ETFs', text: 'how are my etfs doing' })), /^VOO/);
});

test('what a frame says is a question the calculator answers', () => {
  const works = (m) => { const t = say(m); if (t == null) return; const r = calculate(t, book); assert.ok(r.status !== 'declined', `${t}: ${said(r)}`); };
  for (const topic of ['value', 'shares', 'price', 'gain', 'cost', 'avgcost', 'dividend', 'nextdiv', 'lastdiv', 'yield', 'oncost', 'earnings', 'breakeven', 'through']) {
    for (const syms of [['KO'], ['KO', 'AAPL']]) works({ topic, syms });
  }
  for (const topic of ['value', 'gain', 'cost', 'dividend', 'yield', 'deposit', 'withdraw', 'interest', 'buy', 'sell', 'trade', 'earnings', 'target', 'fees', 'high', 'low']) works({ topic, syms: [] });
  for (const topic of ['gain', 'dividend', 'deposit', 'buy', 'sell', 'value', 'yield']) for (const end of ['best', 'worst']) works({ topic, syms: [], end });
  for (const group of ['ETFs', 'Stocks', 'Crypto']) for (const topic of ['value', 'gain', 'cost']) works({ topic, syms: [], group });
  const time = { kind: 'span', from: new Date(2026, 11, 1).getTime(), to: NOW, label: 'this month' };
  for (const topic of ['gain', 'dividend', 'deposit', 'buy', 'sell', 'trade']) works({ topic, syms: [], time, when: 'this month' });
});

test('what the third blind test got wrong', () => {
  chains([
    ['anything green at all', null, /10 holdings are up since you bought/],
    ['Tell me the names of all, from the greatest to the least.', null, /VOO.*NVDA.*AAPL.*MSFT.*QQQM.*BTC.*KO.*SCHD.*TSLA.*O .*DIS.*PLTR/],
    ['what did the market do to me today >> worst one', today('NVDA')],
    ['how much voo could i get if i sold all my disney', worth('DIS') / 612.4],
    ['my apple is from what price', 182.6],
    ['What did I put in then, in total, purchases still held', paid(...Object.keys(H))],
    ['What did I pay for the purchases I still hold', paid(...Object.keys(H))],
    ['How much the Tesla was at when I sold, and now?', [442.1, 481.2]],
    ['My solicitor wants the value of the Apple holding and what was paid for it', [worth('AAPL'), paid('AAPL')]],
    ['Is any one share more than a fifth of the lot?', null, /VOO \(24\.9%\) is over 20%/],
    ['days til tsla er', null, /TSLA.*Jan 18, 2027/],
    ["How'd I come out last week", null, /last week/],
    ['The form asks for "current fair market value of brokerage account". What do I write?', ALL],
    ['so whats sitting there not doing anything', CASH],
    ['how much does nvda need to fall to reach one eighty', null, /\$186\.50 to \$180\.00/],
  ]);
  // It threw a TypeError.
  declines(['is this better than my old account', 'is that better than a savings account', 'which one pays the best like for what it costs >> is that better than a savings account']);
});

test('what fresh conversations got wrong or were refused at first', () => {
  chains([
    ['how did i do yesterday >> worst holding', null, /lost you the most yesterday/],
    ['what did i get paid in august >> which companies', null, /6 holdings paid you \$81\.52/],
    ['dividends from microsoft this year >> what about apple >> add them up', 39.14 + 28.46],
    ['my dividends last month >> how much of it was coke >> and schd', 28.6],
    ['dividends in the last 6 months >> who paid most', null, /in the last 6 months/],
    ['last buy >> price', 713.6], ['last buy >> price >> total', 713.6],
    ['if i take 500 out >> and 800 >> how much cash is left', CASH - 800],
    ['suppose bitcoin goes to 120k >> how much is mine worth', 0.042 * 120000],
    ['all my trades in december >> just the buys', 713.6 + 271],
    ['number of trades this year >> how many were buys', null, /11 trades this year/],
    ['how much have i spent buying voo this year >> how many shares did that get me', 3 * 512.2 + 598.75],
    ['how much of my gains are nvidia >> apple', (gain('AAPL') / gain(...Object.keys(H))) * 100],
    ["what's my split >> how far off target is that", null, /ETFs are 12\.2 points under/],
    ['i have 800 to invest >> how much schd is that', 800 / 27.45],
    ['did i sell apple this year >> did i buy any', 528.4],
    ['if i sold nvidia how much cash would i have >> and tesla on top', worth('NVDA', 'TSLA')],
    ['what was the best day last month >> how much did i make that day', null, /on Nov 7, 2026/],
    ['my worst day last week >> what caused it', null, /on Dec 9, 2026/],
    ['how much of apple is in voo >> in qqqm', null, /7\.3% of QQQM/],
    ['what did nvidia do yesterday >> and the day before', null, /on Dec 14, 2026/],
    ['how much was my account up on december 7 >> and the next day', null, /on Dec 8, 2026/],
    ['tell me my three biggest positions >> what do they add up to', worth('VOO', 'NVDA', 'AAPL')],
    ['how much dividend income did i have in q3 >> how does that compare to q2', null, /Q3 2026.*Q2 2026/],
    ['tell me about my disney position >> how much am i losing', gain('DIS')],
    ['if nvda goes up 15% >> down 15%', -0.15 * worth('NVDA')],
    ['if i sold apple and microsoft what would i get >> just apple', worth('AAPL')],
    ['total worth of apple microsoft and nvidia >> minus microsoft', worth('AAPL', 'NVDA')],
    ['if my account grows 8% a year for 5 years >> 10 years', ALL * 1.08 ** 10],
    ['price of voo >> 10 of those >> can i afford them', 6124],
    ['top 5 holdings >> bottom 5', worth('PLTR', 'DIS', 'O', 'TSLA', 'SCHD')],
    ['how much is my nvidia worth >> as a share of my stocks', 30.6289],
    ["what's my cash >> what if i put it all in schd", CASH / 27.45],
    ['how much was voo on november 20 >> and qqqm >> what are they now', [612.4, 252.6]],
    ['total deposits in 2026 >> withdrawals? >> so net?', 7450],
    ['if i sell all my disney >> and palantir too', worth('DIS', 'PLTR')],
    ['if voo drops 10% >> nvidia too', -0.1 * worth('VOO', 'NVDA')],
  ]);
  declines([
    'how much is my apple worth >> what about the moon >> total',
    'how much do i make from dividends a year >> from coke only >> a fortnight',
    'the first one i bought >> how much was it in total',
    'how much would a 5% drop cost me >> in just crypto',
    'last 3 trades >> the first one, is it up',
    'how many of the red ones would make 50 a month >> and the outlay?',
  ]);
});

test('a follow-up is answered only when its kind is reliable, and offered in full otherwise', () => {
  const last = (chain) => {
    let memory = null; let r;
    for (const q of chain.split(' >> ')) { r = calculate(q, book, memory); memory = r.memory; }
    return r;
  };
  for (const c of ['how much is my apple worth >> and tesla?', 'dividends this month >> last month', 'how much am i up on nvidia >> in percent', 'if nvidia falls 10% how much do i lose >> 25%',
    "what's my tesla worth >> what did i pay for it", 'I changed jobs on October 20. What did I buy after that?']) assert.equal(last(c).status, 'answered', c);
  // Each was answered wrong once, in a conversation written after the rule.
  for (const c of ['how much is my o position >> worth it?', 'what are my three smallest positions >> get rid of the lot, what do I pocket', 'am I beating voo last week >> and nvidia, is she beating it',
    'how much cash would i have if i sold all my coke >> and disney', 'What is my Vanguard fund worth? >> And the Schwab one? >> And as a percentage?', 'what if my account drops 5% >> 15%?',
    'dividends last month >> this month so far', 'what is my average on schd >> on voo',
    'do my etfs beat voo this month >> do my stocks', 'voo expense ratio >> qqqm >> what does that cost me']) assert.equal(last(c).status, 'declined', c);
  // What is offered is a whole question, and tapping it answers.
  const r = last('how much nvda do i have >> how much am i up');
  assert.equal(r.offered, true);
  for (const q of r.suggestions) assert.equal(calculate(q, book, r.memory).status, 'answered', q);
});
