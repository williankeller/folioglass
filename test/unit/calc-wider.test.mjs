// More sums (calc-wider.js), the everyday ways to ask for them (calc-plainly.js)
// and small repairs to spelling, names and periods (calc-tidy.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { plainly } from '../../extension/data/calc-plainly.js';
import { tidied } from '../../extension/data/calc-tidy.js';
import { makeAccount } from '../fixtures/ask-account.mjs';

const NOW = new Date(2026, 11, 16, 15).getTime();
const book = makeBook(makeAccount(NOW));
const says = (r) => r.parts.map((p) => p.headline ?? p.reason).join(' ');
const answers = (list) => { for (const [q, want] of list) { const r = calculate(q, book); assert.equal(r.status, 'answered', `${q}: ${says(r)}`); assert.match(says(r), want, q); } };

test('every new plain question has an answer', () => {
  const fill = { SYM: 'NVDA', SYM2: 'AAPL', SYM3: 'VOO', TIME: 'this month', TIME2: 'on Dec 10', USD: '$1,000', USD2: '$75,000', PCT: '10%', PCT2: '20%', N: '3', SHARES: '100', GROUP: 'individual stocks', GROUP2: 'ETFs' };
  // Those not trained on yet are in a file of their own until they are.
  const at = (f) => new URL(`../../scripts/ask-reader/${f}`, import.meta.url);
  const all = [...JSON.parse(readFileSync(new URL('../../scripts/ask-reader/intents.json', import.meta.url))), ...['intents-new.json', 'intents-new2.json'].filter((f) => existsSync(at(f))).flatMap((f) => JSON.parse(readFileSync(at(f))))];
  const known = new Set(all.map((x) => x.id));
  const wordings = ['data/new.jsonl', 'data/new2.jsonl'].filter((f) => existsSync(at(f))).flatMap((f) => readFileSync(at(f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
  for (const w of wordings) assert.ok(known.has(w.i), w.i);
  const intents = all.filter((x) => wordings.some((w) => w.i === x.id));
  assert.ok(intents.length >= 56);
  for (const x of intents) {
    assert.ok(wordings.filter((w) => w.i === x.id).length + x.examples.length >= 25, x.id);
    const more = { ...(x.time === 'day' ? { TIME: 'a month ago' } : {}), ...(x.id === 'shares-two-days' ? { TIME: 'on Dec 8' } : {}), ...(x.time === 'ahead' ? { TIME: 'next month' } : {}), ...(['sold-and-now', 'if-not-sold-sym'].includes(x.id) ? { SYM: 'TSLA' } : {}) };
    const q = x.canonical.replace(/\{(\w+)\}/g, (_, k) => ({ ...fill, ...more })[k]);
    assert.equal(calculate(q, book).status, 'answered', q);
  }
});

test('the sums themselves', () => answers([
  ['Which holding moved the least today?', /^SCHD moved the least today: \+0\.18%/], ['How many holdings are up and how many are down today?', /^5 up .* and 7 down/],
  ['Is my account closer to $50,000 or $75,000?', /^Closer to \$50,000.*\$8,951\.90 above.*\$16,048\.10 below/], // 58,951.90
  ['If I give $400 to each of 3 people do I have enough cash?', /^Yes.*\$118\.55 would be left/], ['If I give $1,000 to each of 3 people do I have enough cash?', /^No.*\$1,681\.45 short/],
  ['What percent of my account is in holdings that are down?', /^4\.6%.*\$2,725\.20/], ['How much is my account worth without my biggest holding?', /\$44,254\.30/], // less 14,697.60
  ['If I move all my individual stocks into ETFs how much would I have there?', /\$53,926\.85/], ['How far are my dividends from $1,000 a year?', /\$425\.01 a year short/],
  ['How much would my account be worth if I had never bought DIS?', /\$59,279\.50, \$327\.60 more/], ['Which yields more, SCHD or KO?', /^SCHD: it yields 3\.78% against 2\.91%/],
  ['How many shares of NVDA did I have on Dec 9 and on Dec 10?', /48 NVDA.*52 on.*4 more/], ['Which holdings pay me every month?', /^O pays you every month.*\$1,719\.00/],
  ['How much do I have in the Magnificent 7?', /\$31,684\.64.*53\.7%/], ['Which holding is closest to break even?', /^SCHD.*O: −\$136\.50/], ['If my dividends go up 5% how much more a year?', /\$28\.75/],
  ['What percent of my gains is from my crypto?', /6\.8%.*\$1,127\.70 of \$16,682\.02/], ['Which holdings have I not bought this year?', /TSLA, DIS and PLTR/], ['What is the price of TSLA now compared to my last sale?', /\$442\.10.*\$481\.20 now: 8\.8% higher/],
]));

test('the same, in everyday words', () => {
  assert.equal(plainly('am i closer to 50k or 75k'), 'is my account closer to 50k or 75k');
  assert.equal(plainly('how much is my account worth'), 'how much is my account worth');
  answers([
    ['which stock barely moved this month', /^BTC moved the least this month/], ['do i have enough shares of anything for a covered call', /SCHD \(110\)/], ['how much would i have if i never bought disney', /\$59,279\.50/],
    ["I'd like $1,000 a year from dividends. How close am I?", /\$425\.01/], ['what does Realty Income pay me each month', /last one was \$8\.10/], ['score for today, winners vs losers', /^5 up/], ['lowkey how exposed am I to the mag 7', /53\.7%/],
    ['In plain English, what is my biggest holding?', /^Your largest holding is VOO/], ['I want my account at 75,000. How far off am I?', /\$16,048\.10/], ['my palintir is how much of my hole thing', /^PLTR is 1\.3%/],
    ['how much is Schwab up since I bought more of it this month', /\$3\.50 \(\+1\.3%\)/], ['did i get paid anything on thanksgiving weekend', /\$7\.28 .*Nov 26, 2026 to Nov 29, 2026/],
  ]);
});

test('spelling, names and periods', () => {
  for (const [a, b] of [
    ['the last fortnight', 'the last 2 weeks'], ['on December first', 'on December 1'], ['dividends in june, july and august', 'dividends between june and august'], ['how much is S C H D', 'how much is SCHD'], ['the Schwab fund', 'the SCHD'],
    ['1.500,00', '1,500.00'], ['0,042 bitcoin', '0.042 bitcoin'], ['how muhc is thier', 'how much is there'], ['all three combined', 'all combined'], ['my 12 holdings', 'my holdings'],
  ]) assert.equal(tidied(a, book), b, a);
  // Left as they are: an account, a word that is right, a count that isn't all of them.
  for (const s of ['my schwab account', 'how much do i have at schwab', 'a weak market', 'my 3 holdings', 'my first of many buys', 'the start of Nov 30']) assert.equal(tidied(s, book), s);
  answers([['what was my account at on december first', /\$57,591\.53/], ['how many shares of the schwab fund', /110 shares/], ['value of my funds, all three combined', /\$22,263\.90/], ['what did i spend between the first of october and the end of november', /\$1,471\.15/]]);
});
