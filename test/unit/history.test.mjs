// Snapshot history: retention, baselines and comparisons (made-up holdings).
import test from 'node:test';
import assert from 'node:assert/strict';
import { toPrune, pickBaseline, compare, toRecord, WINDOWS } from '../../extension/data/history.js';

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const now = new Date(2026, 11, 10, 15, 30).getTime(); // Dec 10 2026, 3:30 pm local

test('toPrune keeps every read for 48 h, hourly for a week, daily for a year', () => {
  const times = [];
  // Every 10 minutes for 10 days, plus a few very old ones.
  for (let t = now; t > now - 10 * DAY; t -= 10 * 60e3) times.push(t);
  times.push(now - 400 * DAY, now - 366 * DAY);
  const pruned = new Set(toPrune(times, now));
  const kept = times.filter((t) => !pruned.has(t));

  assert.ok(kept.filter((t) => now - t <= 48 * HOUR).length === times.filter((t) => now - t <= 48 * HOUR).length, 'all of the last 48 h kept');
  const hourly = kept.filter((t) => now - t > 48 * HOUR && now - t <= 7 * DAY);
  assert.equal(new Set(hourly.map((t) => Math.floor(t / HOUR))).size, hourly.length, 'at most one per hour in days 3-7');
  assert.ok(hourly.length >= 118 && hourly.length <= 121, `about 120 hourly kept, got ${hourly.length}`);
  const daily = kept.filter((t) => now - t > 7 * DAY);
  assert.equal(new Set(daily.map((t) => new Date(t).toDateString())).size, daily.length, 'at most one per day after a week');
  assert.ok(!kept.includes(now - 400 * DAY) && !kept.includes(now - 366 * DAY), 'older than a year is dropped');
  // The one kept for an hour is that hour's latest read.
  const h = Math.floor((now - 3 * DAY) / HOUR);
  const inHour = times.filter((t) => Math.floor(t / HOUR) === h);
  assert.deepEqual(kept.filter((t) => Math.floor(t / HOUR) === h), [Math.max(...inHour)]);
});

test('pickBaseline takes the latest snapshot at or before the target, and says how far off it is', () => {
  const recs = [{ readAt: now - 30 * HOUR }, { readAt: now - 26 * HOUR }, { readAt: now - 2 * HOUR }];
  const b = pickBaseline(recs, now, WINDOWS['24h'].ms);
  assert.equal(b.record.readAt, now - 26 * HOUR);
  assert.equal(b.gapMs, 2 * HOUR);
  assert.equal(pickBaseline(recs, now, WINDOWS['7d'].ms), null);
});

const snapAt = (readAt, cash, positions) => toRecord({
  readAt, accountValue: null, today: null, buyingPower: cash, coverage: null,
  positions: positions.map(([symbol, kind, quantity, price]) => ({ symbol, kind, quantity, price, changePct: 0 })),
});

test('compare splits the change into prices, shares and cash, exactly', () => {
  const base = snapAt(now - DAY, 100, [['VTI', 'etf', 2, 300], ['KO', 'stock', 4, 70], ['OLD', 'stock', 10, 5]]);
  const cur = snapAt(now, 20, [['VTI', 'etf', 3, 310], ['KO', 'stock', 4, 66.5], ['BTC', 'crypto', 0.001, 50000]]);
  const c = compare(base, cur);
  // before: 600 + 280 + 50 + 100 = 1030; after: 930 + 266 + 50 + 20 = 1266
  assert.equal(c.totalBefore, 1030);
  assert.equal(c.totalAfter, 1266);
  assert.equal(c.change, 236);
  assert.equal(c.priceEffect, 2 * 10 + 4 * -3.5); // VTI +20, KO -14 -> 6
  assert.equal(c.shareEffect, 310 + 50 - 50); // +1 VTI at 310, new BTC 50, sold OLD 50 -> 310
  assert.equal(c.cashChange, -80);
  assert.ok(Math.abs(c.priceEffect + c.shareEffect + c.cashChange - c.change) < 1e-9, 'parts add up');

  const by = Object.fromEntries(c.holdings.map((h) => [h.symbol, h]));
  assert.equal(by.VTI.status, 'shares changed');
  assert.equal(by.KO.status, 'same shares');
  assert.equal(by.KO.priceChangePct, -5);
  assert.equal(by.BTC.status, 'new');
  assert.equal(by.OLD.status, 'sold');
  assert.equal(c.holdings[0].symbol, 'VTI', 'biggest change first');

  const crypto = c.allocation.find((g) => g.group === 'Crypto');
  assert.equal(crypto.before, 0);
  assert.ok(Math.abs(crypto.after - (50 / 1266) * 100) < 1e-9);
  assert.ok(Math.abs(c.allocation.reduce((n, g) => n + g.drift, 0)) < 1e-9, 'drift sums to zero');
});

test('asOf says when something was read, relative to today', async () => {
  const { asOf } = await import('../../extension/data/history.js');
  const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
  assert.equal(asOf(at(10, 9, 5), now), 'today 9:05 AM');
  assert.equal(asOf(at(9, 21, 40), now), 'yesterday 9:40 PM');
  assert.equal(asOf(at(7, 8, 0), now), 'Mon 8:00 AM');
  assert.equal(asOf(at(1, 8, 0), now), 'Dec 1');
});
