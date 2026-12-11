// Event, returns and target-allocation flags (made-up numbers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { extraFlags, targetPlan, targetFlags, validTargets } from '../../extension/data/extras.js';
import { parseHome, analyze } from '../../extension/data/portfolio.js';

const now = new Date(2026, 11, 10, 15, 0).getTime();
const analysis = analyze(parseHome({
  url: 'x', value: '$1,000.00', today: null, todayDirection: null, buyingPower: '$100.00',
  rows: [
    { href: '/stocks/VOO?source=lists_section_position', text: 'VOO\n1 shares\n$500.00\n0.00%' },
    { href: '/stocks/KO?source=lists_section_position', text: 'KO\n4 shares\n$75.00\n0.00%' },
    { href: '/crypto/BTC', text: 'BTC\n0.002\n$50,000.00\n0.00%' },
  ],
}));
// total = 500 + 300 + 100 + 100 cash = 1000: ETFs 50, Stocks 30, Crypto 10, Cash 10

test('extraFlags: earnings soon, pending dividends, big losses vs cost', () => {
  const details = {
    KO: { earnings: { date: now + 5 * 86400e3, timing: 'Pre-Market' }, position: { totalReturn: { amount: 40, pct: 16.67 }, averageCost: 65 } },
    VOO: { earnings: null, position: { totalReturn: { amount: -150, pct: -23.08 }, averageCost: 650 } },
    ZZZ: { earnings: { date: now + 40 * 86400e3 } },
  };
  const income = { pending: [{ name: 'Realty Income', amount: 1.2, date: now + 5 * 86400e3 }] };
  const f = extraFlags(analysis, details, income, now);
  assert.deepEqual(f.map((x) => x.kind), ['event', 'event', 'return']);
  assert.match(f[0].title, /^KO reports earnings Tue, Dec 15 \(pre-market\)$/);
  assert.match(f[0].text, /30\.0% of your portfolio/);
  assert.equal(f[1].title, 'Dividend coming: Realty Income $1.20');
  assert.equal(f[2].title, 'VOO is −23.1% from what you paid');
});

test('targets: validation, plan arithmetic, drift flags', () => {
  assert.equal(validTargets({ ETFs: 60, Stocks: 30, Crypto: 10, Cash: 0 }), true);
  assert.equal(validTargets({ ETFs: 60, Stocks: 30 }), false);
  const plan = targetPlan(analysis, { ETFs: 60, Stocks: 30, Crypto: 5, Cash: 5 });
  assert.deepEqual(plan.rows.map((r) => [r.group, r.target, Math.round(r.drift), r.dollars]), [
    ['ETFs', 60, -10, 100], ['Stocks', 30, 0, 0], ['Crypto', 5, 5, -50], ['Cash', 5, 5, -50],
  ]);
  const flags = targetFlags(plan);
  assert.deepEqual(flags.map((f) => f.title), ['ETFs 10.0 points under your target', 'Crypto 5.0 points over your target', 'Cash 5.0 points over your target']);
  assert.match(flags[0].text, /about \$100\.00 more in ETFs/);
  assert.equal(targetPlan(analysis, null), null);
});
