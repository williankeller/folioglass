// Ask's answers about targets, wash sales, earnings dates, what funds hold and
// what they charge. Expected numbers are worked by hand from the made-up account
// (see calc-holdings.test.mjs for its values): now is Dec 16, 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, makeBook } from '../../extension/data/calculator.js';
import { FUND_FEES, FEES_AS_OF } from '../../extension/data/fund-fees.js';
import { V } from '../fixtures/ask-variants.mjs';

const books = {};
const ask = (q, v = 'default') => calculate(q, books[v] ??= makeBook(V[v]()));
const said = (q, v) => ask(q, v).parts.map((p) => p.headline ?? `(${p.reason})`).join(' ');
const answers = (rows, v) => {
  for (const [q, re, ...values] of rows) {
    const r = ask(q, v);
    assert.equal(r.status, 'answered', `${q}: ${said(q, v)}`);
    assert.match(said(q, v), re, q);
    for (const x of values) assert.ok(r.parts.some((p) => p.values.some((y) => Math.abs(y.v - x) < 0.006)), `${q}: ${x} not in ${JSON.stringify(r.parts[0].values)}`);
  }
};
const declines = (qs, v, re = /./) => { for (const q of qs) { assert.equal(ask(q, v).status, 'declined', `${q}: ${said(q, v)}`); assert.match(said(q, v), re, q); } };

test('targets', () => {
  answers([
    // 50% of 58,951.90 is 29,475.95; 22,263.90 is held.
    ['how far off my targets am i', /ETFs are 12\.2 points under.*\$7,212\.05 too little.*Crypto is 1\.3 points over/, 7212.05],
    ['am I over on crypto vs what I set', /^Crypto is 1\.3 points over/, 758.91], // 3,706.50 − 2,947.595
    ['what am i overweight in', /^Stocks are .*Crypto is [^.]*\.\d points over/],
    ['is my cash on target', /^Cash is 2\.8 points under/],
    // Buying with new money: 7,212.05 / (1 − 0.5)
    ['how much to add to etfs to reach target', /with new money it would take \$14,424\.10/, 7212.05, 14424.1],
  ]);
  assert.doesNotMatch(said('what am i overweight in'), /ETFs|Cash/);
  declines(['am i over on nvda', 'what changed in my targets']);
});

test('money into a group, from outside or from cash', () => {
  answers([
    ['if i deposit $2000 into etfs what percent would etfs be', /39\.8%/, 24263.9 / 60951.9 * 100],
    ['if i put $1000 into crypto what percent is crypto', /8\.0%.*from your cash/, 4706.5 / 58951.9 * 100],
    // 5,000 − 1,318.55 = 3,681.45 is new.
    ['if i add 5000 dollars to etfs what % of my portfolio would they be', /43\.5%.*\$3,681\.45 of new money/, 27263.9 / 62633.35 * 100],
  ]);
});

test('losses to harvest, only in the group asked for', () => {
  answers([
    ['what losses can i harvest', /DIS is down \$327\.60 and O is down \$136\.50.*\$464\.10 together/, -464.1],
    ['tax loss harvest etfs', /^None of your ETFs/],
    ['tax loss harvesting nvda', /up \$5,993\.52.*no loss/],
  ]);
  declines(['how much can I deduct', 'how much tax do i owe on my losses', 'realized gains', 'how much tax will i owe']);
});

test('a wash sale: selling now, buying back, and never a verdict on the past', () => {
  answers([
    // Sold Nov 27: the 30th day after is Dec 27.
    ['I sold DIS on Nov 27, when can I buy it again', /^Dec 28, 2026/],
    ['when can i buy dis back', /^Dec 28, 2026/],
    ['when can I buy tesla again without a wash sale', /^You can buy TSLA now/], // sold Oct 19
    ['can I sell nvda without a wash sale', /^Selling NVDA now wouldn’t be a wash sale on average cost.*gain.*Dec 10, 2026/],
    ['can i sell disney without a wash sale', /^Selling DIS now wouldn’t be a wash sale, unless you buy it again/, -327.6],
    ['when can i sell nvda without a wash sale', /^Jan 10, 2027/], // bought Dec 10
  ]);
  declines(['did I do a wash sale on disney', 'was my tesla sale a wash sale'], 'default', /can’t see/);
  declines(['I sold DIS on Nov 20, when can I buy it again'], 'default', /don’t see a DIS sale/);
  declines(['when did i buy disney again', 'if i sell nvda when can i buy it back']);
  declines(['is it a wash sale if I sell nvda', 'when can i buy dis back'], 'stale-details', /Nov 26, 2026/);
});

test('company reports, not your own earnings', () => {
  answers([
    ['whens apple earnings', /Jan 22, 2027/],
    ['who reports first', /^TSLA reports first, on Jan 18, 2027/],
    ['does apple report this month', /^No: AAPL/],
    ['how many of my companies report in january', /^5 holdings/, 5],
    ['does nvda report before or after its dividend', /Feb 15, 2027, before its next dividend on Mar 3, 2027/],
  ]);
  declines(['what are my earnings', 'my earnings this year', 'what are my earnings on apple', 'apple last earnings', 'did apple beat earnings', 'when is voo earnings', 'which of my holdings reports last', 'earnings last month']);
  declines(['which stock reports next'], 'partial-details', /NVDA/);
});

test('what is inside a fund', () => {
  answers([
    ['what percent of voo is nvidia', /7\.3% of VOO/, 7.3, 1072.92], // 14,697.60 × 7.3%
    ['how much ko in schd', /4\.0% of SCHD/, 120.78], // 3,019.50 × 4%
    ['does voo have nvidia in it', /\$1,072\.92/],
    ['how much google is in voo', /GOOGL and GOOG.*3\.6%/, 3.6], // 2.0 + 1.6
    ['how much nvda through voo', /\$1,072\.92 of NVDA through VOO, on top of \$9,698\.00/],
    // 1,072.92 + 4,546.80 × 9%
    ['how much nvda do i own through my funds', /^You own about \$1,482\.14 of NVDA through VOO.*\$9,698\.00 directly, not counted/, 1482.14, 11180.14],
    ['how much nvda do i own counting my funds', /\$11,180\.14 of NVDA, 19\.0%/, 11180.14],
    ['do my etfs own bitcoin', /^You hold \$3,706\.50 of BTC directly/],
    ['whats in voo', /NVDA 7\.3%, MSFT 6\.8%/],
    ['how much amazon do i own', /directly\. Your funds hold some: about \$837\.98/],
  ]);
  // Two things you hold, not one inside the other.
  answers([['how much do i have in nvda and in voo', /together \$24,395\.60/], ['how much do i have in nvda and in my etfs', /together \$31,961\.90/]]);
  declines(['does voo hold rivian'], 'default', /largest holdings I have/);
});

test('fund fees come from the dated table, or not at all', () => {
  answers([
    ['how much is QQQM costing me a year in fees?', /\$6\.82 a year: it charges 0\.15%, as of Dec 24, 2026/, 6.82], // 4,546.80 × 0.15%
    // 14,697.60 × 0.03% = 4.41; with QQQM 11.23. Schwab's site couldn't be read.
    ['how much do my funds cost me a year', /about \$11\.23 a year.*don’t have the fee of SCHD/, 11.23, 4.41],
    ['which of my etfs has the highest expense ratio', /^QQQM charges the most of the funds I have fees for/],
  ]);
  declines(['schd expense ratio', 'nvda fees', 'how much have i paid in fees']);
  assert.match(FEES_AS_OF, /^\d{4}-\d\d-\d\d$/);
  const issuer = /^https:\/\/(investor\.vanguard\.com|www\.ishares\.com|www\.ssga\.com|www\.invesco\.com|am\.jpmorgan\.com)\//;
  for (const [s, f] of Object.entries(FUND_FEES)) assert.ok(f.pct > 0 && f.pct < 2 && issuer.test(f.source), s);
});
