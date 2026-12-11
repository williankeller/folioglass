// "What moved your money": contributions, market context, trends, facts and
// the facts-based number check. Made-up holdings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lastVisit, contributions, marketContext, trend, moveFacts } from '../../extension/data/moves.js';
import { toRecord } from '../../extension/data/history.js';
import { checkAgainstFacts } from '../../extension/data/portfolio.js';

const HOUR = 3600e3;
const now = new Date(2026, 11, 10, 15, 0).getTime(); // Thu Dec 10, 3 pm local
const pos = (symbol, kind, quantity, price, changePct) => ({ symbol, kind, quantity, price, changePct, value: quantity * price });
const snapOf = (readAt, cash, positions) => ({ readAt, accountValue: null, today: null, buyingPower: cash, coverage: null, positions });

// Now: the market (VOO) fell 2%, XYZ fell 10%, O rose 5%, BTC fell 4%.
const current = snapOf(now, 10, [
  pos('VOO', 'etf', 2, 490, -2), pos('XYZ', 'stock', 10, 90, -10), pos('O', 'stock', 20, 21, 5), pos('BTC', 'crypto', 0.002, 48000, -4),
]);

test('contributions today rank holdings by dollars, not percent', () => {
  const m = contributions(current);
  // XYZ: 900 - 900/0.9 = -100; VOO: 980 - 1000 = -20; O: 420 - 400 = +20; BTC: 96 - 100 = -4
  assert.deepEqual(m.items.map((i) => [i.symbol, i.dollars]), [['XYZ', -100], ['VOO', -20], ['O', 20], ['BTC', -4]]);
  assert.equal(m.total, -104);
});

test('marketContext: how much a held broad fund explains', () => {
  const m = contributions(current);
  const c = marketContext(current, m);
  // Non-crypto start value: 1000 + 1000 + 400 = 2400; at -2% -> -48 expected; actual -100 - 20 + 20 = -100
  assert.equal(c.fund, 'VOO');
  assert.equal(c.expected, -48);
  assert.equal(c.actual, -100);
  assert.ok(Math.abs(c.share - 0.48) < 1e-9);
  assert.equal(marketContext(current, { ...m, items: m.items.filter((i) => i.symbol !== 'VOO') }), null);
});

test('lastVisit is the latest snapshot from before today', () => {
  const recs = [{ readAt: now - 50 * HOUR }, { readAt: now - 20 * HOUR }, { readAt: now - 2 * HOUR }];
  assert.equal(lastVisit(recs, now).readAt, now - 20 * HOUR); // yesterday 7 pm
  assert.equal(lastVisit([{ readAt: now - 2 * HOUR }], now), null);
});

test('since last visit separates price moves from buys', () => {
  const base = toRecord(snapOf(now - 20 * HOUR, 110, [
    pos('VOO', 'etf', 2, 500, 0), pos('XYZ', 'stock', 10, 100, 0), pos('O', 'stock', 10, 20, 0), pos('BTC', 'crypto', 0.002, 50000, 0),
  ]));
  const f = moveFacts(current, [base], { mode: 'since', now });
  // price: VOO 2x-10 = -20, XYZ 10x-10 = -100, O 10x+1 = +10, BTC 0.002x-2000 = -4 -> -114
  // shares: +10 O at 21 = +210; cash -100
  assert.equal(f.moves.split.price, -114);
  assert.equal(f.moves.split.shares, 210);
  assert.equal(f.moves.split.cash, -100);
  assert.deepEqual(f.trades.map((t) => t.symbol), ['O']);
  assert.match(f.facts[0], /^Holdings plus cash changed −\$4\.00 .* since your last visit \(Wed .*\): −\$114\.00 from price moves, \+\$210\.00 from your buys and sells, and −\$100\.00 from cash\.$/);
  assert.match(f.facts.join(' '), /added to O \(\+\$210\.00\)/);
  assert.equal(moveFacts(current, [], { mode: 'since', now }), null);
});

test('trend from saved days: change, streak, each mover', () => {
  const days = [4, 3, 2, 1].map((d, k) => toRecord(snapOf(now - d * 24 * HOUR, 10, [
    pos('VOO', 'etf', 2, 500 - k * 2, 0), pos('XYZ', 'stock', 10, 120 - k * 8, 0), pos('O', 'stock', 20, 20, 0), pos('BTC', 'crypto', 0.002, 48000, 0),
  ])));
  const t = trend(days, current, ['XYZ', 'O']);
  assert.equal(t.days, 4);
  assert.ok(t.streak <= -2, `streak ${t.streak}`);
  assert.equal(t.end, t.low.value);
  const skhy = t.movers.find((m) => m.symbol === 'XYZ');
  assert.equal(Math.round(skhy.pct), -25); // 120 -> 90
  const f = moveFacts(current, days, { mode: 'today', now });
  assert.ok(f.facts.some((s) => /days down in a row/.test(s)));
  assert.ok(f.facts.some((s) => /XYZ −25\.0%/.test(s)));
});

test('the facts pass their own check; a faithful rewording passes; misattribution fails', () => {
  const f = moveFacts(current, [], { mode: 'today', now });
  const symbols = current.positions.map((p) => p.symbol);
  assert.ok(checkAgainstFacts(f.facts.join(' '), f.facts, symbols).ok);
  const good = 'You lost $104.00 today, mostly from XYZ (−$100.00, −10.0%). About 48% of the stocks-and-ETFs drop matches the market: VOO fell 2.0%. O helped with +$20.00.';
  assert.deepEqual(checkAgainstFacts(good, f.facts, symbols).problems, []);
  const bad = 'O lost $100.00 today while XYZ gained 5%.';
  assert.deepEqual(checkAgainstFacts(bad, f.facts, symbols).problems.map((p) => `${p.number}@${p.near}`), ['$100.00@o', '5%@xyz']);
});

test('draftNarrative: readable, impact first, and always passes the number check', async () => {
  const { draftNarrative } = await import('../../extension/data/moves.js');
  const symbols = current.positions.map((p) => p.symbol);
  const today = moveFacts(current, [], { mode: 'today', now });
  const d = draftNarrative(today);
  assert.match(d, /^Price moves cost you \$104\.00 today\. The biggest price losses were XYZ \(−\$100\.00\) and VOO \(−\$20\.00\), while O \(\+\$20\.00\) helped\. VOO moved −2\.0% over the same time, so about 48% of your stocks-and-ETFs move was market-wide\.$/);
  assert.deepEqual(checkAgainstFacts(d, today.facts, symbols).problems, []);

  const base = toRecord(snapOf(now - 20 * HOUR, 110, [
    pos('VOO', 'etf', 2, 500, 0), pos('XYZ', 'stock', 10, 100, 0), pos('O', 'stock', 10, 20, 0), pos('BTC', 'crypto', 0.002, 50000, 0),
  ]));
  const since = moveFacts(current, [base], { mode: 'since', now });
  const ds = draftNarrative(since);
  assert.match(ds, /^You're down \$4\.00 \(−0\.\d\d%\) since your last visit \(Wed [^)]+\): −\$114\.00 from price moves, \+\$210\.00 from your buys and sells and −\$100\.00 from cash\./);
  assert.deepEqual(checkAgainstFacts(ds, since.facts, symbols).problems, []);
});

test('a flat period reads as flat, and the baseline is relative to the snapshot shown', async () => {
  const { draftNarrative } = await import('../../extension/data/moves.js');
  const flat = snapOf(now, 10, [pos('KO', 'stock', 4, 70, 0)]);
  assert.equal(draftNarrative(moveFacts(flat, [], { mode: 'today', now })), 'Prices haven’t moved your holdings today.');
  // Yesterday's snapshot shown before today's read: its "last visit" is the day before, not itself.
  const yesterday = toRecord(snapOf(now - 20 * HOUR, 10, [pos('KO', 'stock', 4, 70, 0)]));
  const dayBefore = toRecord(snapOf(now - 44 * HOUR, 10, [pos('KO', 'stock', 4, 69, 0)]));
  const shown = { ...yesterday, buyingPower: 10, positions: yesterday.positions.map((p) => ({ ...p, value: p.quantity * p.price })) };
  const f = moveFacts(shown, [dayBefore, yesterday], { mode: 'since', now: shown.readAt });
  assert.equal(f.base.readAt, dayBefore.readAt);
  assert.equal(f.moves.split.change, 4);
});
