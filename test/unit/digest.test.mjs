// Weekly digest (made-up snapshots and dividends).
import test from 'node:test';
import assert from 'node:assert/strict';
import { weekKey, weeklyDigest, digestDue } from '../../extension/data/digest.js';
import { toRecord } from '../../extension/data/history.js';

const DAY = 86400e3;
const now = new Date(2026, 11, 10, 20, 0).getTime(); // Thu Dec 10 2026
const rec = (t, cash, pos) => toRecord({ readAt: t, accountValue: null, today: null, buyingPower: cash, coverage: null,
  positions: pos.map(([symbol, kind, quantity, price]) => ({ symbol, kind, quantity, price, changePct: 0 })) });

const weekAgo = rec(now - 7 * DAY - 3600e3, 50, [['VOO', 'etf', 1, 500], ['KO', 'stock', 4, 70], ['LGE', 'stock', 0.5, 600]]);
const mid = rec(now - 3 * DAY, 50, [['VOO', 'etf', 1, 505], ['KO', 'stock', 4, 71], ['LGE', 'stock', 0.5, 590]]);
const today = rec(now, 0, [['VOO', 'etf', 1.1, 510], ['KO', 'stock', 4, 72], ['LGE', 'stock', 0.5, 570]]);

test('weekKey is the Monday of the week', () => {
  assert.equal(weekKey(now), '2026-12-07');
  assert.equal(weekKey(new Date(2026, 11, 7, 0, 1).getTime()), '2026-12-07');
  assert.equal(weekKey(new Date(2026, 11, 6, 23, 59).getTime()), '2026-11-30');
});

test('the week: change split, movers, trades, dividends received, drift', () => {
  const holdings = { KO: { dividends: [{ date: now - 2 * DAY, amount: 2.04, status: 'done' }, { date: now - 40 * DAY, amount: 2.0, status: 'done' }] } };
  const d = weeklyDigest([weekAgo, mid, today], { holdings });
  assert.equal(d.week, '2026-12-07');
  // before: 500 + 280 + 300 + 50 = 1130; after: 561 + 288 + 285 + 0 = 1134
  assert.equal(d.change, 4);
  assert.equal(d.priceEffect, 10 + 8 - 15); // VOO +$10, KO +$8, LGE -$15
  assert.equal(d.shareEffect, 51); // +0.1 VOO at $510
  assert.equal(d.cashChange, -50);
  assert.deepEqual(d.losers.map((h) => h.symbol), ['LGE']);
  assert.deepEqual(d.gainers.map((h) => h.symbol), ['VOO', 'KO']);
  assert.deepEqual(d.trades.map((h) => h.symbol), ['VOO']);
  assert.deepEqual([d.dividends.total, d.dividends.items.length], [2.04, 1]);
  assert.ok(d.drift.length >= 1);
});

test('no digest without a week of history; shown once per week', () => {
  assert.equal(weeklyDigest([mid, today]), null);
  const d = weeklyDigest([weekAgo, today]);
  assert.equal(digestDue(d, null, now), true);
  assert.equal(digestDue(d, '2026-12-07', now), false);
  assert.equal(digestDue(d, '2026-11-30', now), true);
  assert.equal(digestDue(null, null, now), false);
});
