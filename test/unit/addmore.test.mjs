// "Thinking of adding more?" (made-up holdings).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addMoreFacts, addMoreText } from '../../extension/data/addmore.js';
import { parseHome, analyze } from '../../extension/data/portfolio.js';
import { lookThrough } from '../../extension/data/etfs.js';

const now = new Date(2026, 11, 11, 10, 0).getTime();
// $1,000 account: VOO $400, KO $280, O $216, AAPL $100, cash $4.
const analysis = analyze(parseHome({
  url: 'x', value: '$1,000.00', today: null, todayDirection: null, buyingPower: '$4.00',
  rows: [
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n0.8 shares\n$500.00\n-1.00%' },
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n4 shares\n$70.00\n-0.20%' },
    { href: '/stocks/O?source=lists_section_position', text: 'O\n12 shares\n$18.00\n+1.30%' },
    { href: '/stocks/AAPL?source=lists_section_position', text: 'AAPL\n0.5 shares\n$200.00\n-0.50%' },
  ],
}));
const detail = {
  position: { shares: 12, average_cost: 17.5 },
  key_stats: { dividendYield: 4.74, low52: 17.5, high52: 21.9 },
  next_earnings: { date: '2026-12-20' },
  dividend_dates: { ex_dividend: '2026-12-30' },
};

test('adding $100 to O: shares of the portfolio, deposit, average cost, yield against the Treasury', () => {
  const r = addMoreFacts({ analysis, symbol: 'O', amount: 100, detail, treasury: { date: '2026-12-10', tenYear: 4.93 }, lookThrough: lookThrough(analysis), now });
  assert.equal(r.deposit, 96); // $4 of cash, the rest deposited
  assert.ok(Math.abs(r.after.pct - (316 / 1096) * 100) < 1e-9);
  assert.equal(r.before.rank, 3);
  assert.equal(r.after.rank, 2);
  assert.match(r.facts[0], /^O is 21\.6% of your portfolio now \(\$216\.00\); with \$100\.00 more it would be 28\.8% \(\$316\.00\)\.$/);
  assert.ok(r.facts.some((f) => /deposit of about \$96\.00/.test(f)));
  assert.ok(r.facts.some((f) => /average cost from \$17\.50 to \$17\.66/.test(f)), r.facts.join('\n'));
  assert.ok(r.facts.some((f) => /pay about \$4\.74 a year/.test(f)));
  assert.ok(r.cons.some((f) => /cross 25% of your portfolio \(28\.8%\)/.test(f)));
  assert.ok(r.cons.some((f) => /^The 10-year Treasury pays 4\.93% .*more than its 4\.74% dividend yield/.test(f)));
  assert.ok(r.timing.some((f) => /near the bottom of its 52-week range/.test(f)));
  assert.ok(r.timing.some((f) => /Earnings are due/.test(f)));
  assert.ok(r.timing.some((f) => /ex-dividend date/.test(f)));
  assert.ok(!r.pros.concat(r.cons, r.facts, r.timing).some((s) => /\b(you should|we recommend|buy now|sell now)\b/i.test(s)), 'no verdicts');
});

test('a small top-up into a fund: closer to target, under the concentration line', () => {
  const r = addMoreFacts({ analysis, symbol: 'VOO', amount: 4, targets: { ETFs: 50, Stocks: 45, Crypto: 0, Cash: 5 }, now });
  assert.equal(r.deposit, 0);
  assert.ok(r.facts.some((f) => /cash covers it, leaving \$0\.00/.test(f)));
  assert.ok(r.cons.some((f) => /already over 25%/.test(f)));
  assert.ok(r.pros.some((f) => /ETFs would go from 40\.0% to 40\.4%.*closer/.test(f)));
  assert.match(addMoreText(r, { market: { items: [{ title: 'Stocks slip', source: 'Example Wire', date: now }] } }), /Market news \(web headlines.*\n- "Stocks slip" \(Example Wire, 2026-12-11\)/);
});

test('nothing without a holding or an amount', () => {
  assert.equal(addMoreFacts({ analysis, symbol: 'ZZZ', amount: 50 }), null);
  assert.equal(addMoreFacts({ analysis, symbol: 'KO', amount: 0 }), null);
});
