// Dividend calendar and yield on cost (made-up dividends).
import test from 'node:test';
import assert from 'node:assert/strict';
import { frequencyOf, dividendCalendar, yieldOnCost } from '../../extension/data/dividends.js';

const DAY = 86400e3;
const now = new Date(2026, 11, 10, 12, 0).getTime();
const d = (y, m, day) => new Date(y, m, day).getTime();

const KO = { // quarterly; Robinhood confirmed the Dec 15 one as pending
  dividends: [
    { name: 'Coca-Cola', date: d(2026, 3, 1), amount: 1.9, status: 'done' },
    { name: 'Coca-Cola', date: d(2026, 6, 1), amount: 2.0, status: 'done' },
    { name: 'Coca-Cola', date: d(2026, 9, 1), amount: 2.04, status: 'done' },
  ],
  dividendYield: 2.9, averageCost: 60, shares: 4,
};
const O = { // monthly (Realty Income pays monthly)
  dividends: [11, 10, 9, 8].map((m) => ({ name: 'Realty Income', date: d(2026, m - 1, 15), amount: 0.25, status: 'done' })),
  dividendYield: 4.8, averageCost: 16, shares: 12,
};

test('frequency from past payments', () => {
  assert.equal(frequencyOf(KO.dividends.map((x) => x.date)).name, 'quarterly');
  assert.equal(frequencyOf(O.dividends.map((x) => x.date)).name, 'monthly');
  assert.equal(frequencyOf([d(2026, 1, 1)]), null);
});

test('calendar: confirmed pending first-hand, then estimates from each holding’s pattern', () => {
  const pending = [{ name: 'Coca-Cola', date: d(2027, 0, 2), amount: 2.08 }, { name: 'Procter & Gamble', date: d(2026, 11, 20), amount: 0.3 }];
  const cal = dividendCalendar({ KO, O }, pending, now, 90);
  const ko = cal.entries.filter((e) => e.symbol === 'KO');
  assert.equal(ko.length, 1, 'the estimate near the confirmed date is not double-counted');
  assert.deepEqual([ko[0].status, ko[0].amount], ['confirmed', 2.08]);
  const ntst = cal.entries.filter((e) => e.symbol === 'O');
  assert.equal(ntst.length, 3, 'monthly: Dec, Jan, Feb within 90 days');
  assert.ok(ntst.every((e) => e.status === 'estimated' && e.amount === 0.25));
  assert.ok(cal.entries.some((e) => e.symbol === null && e.name === 'Procter & Gamble'), 'an untied pending payment still counts');
  assert.equal(cal.total, Math.round((2.08 + 0.75 + 0.3) * 100) / 100);
  assert.equal(cal.confirmed, 2.38);
  assert.ok(cal.entries.every((e, i, a) => i === 0 || a[i - 1].date <= e.date), 'sorted by date');
});

test('yield on cost: forward from today’s yield, trailing from what was received', () => {
  const rows = yieldOnCost({ KO, O }, { KO: 70, O: 18 }, now);
  const ko = rows.find((r) => r.symbol === 'KO');
  assert.ok(Math.abs(ko.onCost - (2.9 * 70) / 60) < 1e-9); // 3.38% on cost vs 2.9% now
  assert.ok(Math.abs(ko.trailingOnCost - ((1.9 + 2.0 + 2.04) / 240) * 100) < 1e-9);
  const ntst = rows.find((r) => r.symbol === 'O');
  assert.ok(Math.abs(ntst.onCost - (4.8 * 18) / 16) < 1e-9);
  assert.equal(rows[0].symbol, 'O', 'highest yield on cost first');
});
