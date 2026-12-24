// Weekly digest: the week in one card, from saved snapshots (and dividends from
// the last Returns & income read). Shown on the first panel open of a week;
// no notifications, no extra permissions.

import { WINDOWS, pickBaseline, compare } from './history.js';

const DAY = 86400e3;

/** Monday-based week key, e.g. "2026-12-07" (the Monday's local date). */
export function weekKey(t = Date.now()) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The digest for the 7 days up to the latest snapshot, or null when there's
 * no snapshot about a week old yet. holdings: Returns & income holdings (for
 * dividends received), optional.
 */
export function weeklyDigest(records, { holdings = null } = {}) {
  if (!records?.length) return null;
  const latest = records.reduce((a, b) => (b.readAt > a.readAt ? b : a));
  const base = pickBaseline(records, latest.readAt, WINDOWS['7d'].ms);
  if (!base) return null;
  const c = compare(base.record, latest, records);
  const byPrice = c.holdings.filter((h) => Math.abs(h.priceEffect) >= 0.01).sort((a, b) => a.priceEffect - b.priceEffect);
  const losers = byPrice.filter((h) => h.priceEffect < 0).slice(0, 3);
  const gainers = byPrice.filter((h) => h.priceEffect > 0).reverse().slice(0, 3);
  const trades = c.holdings.filter((h) => Math.abs(h.shareEffect) >= 0.01 && h.status !== 'possible split');
  const received = [];
  for (const [symbol, h] of Object.entries(holdings ?? {})) {
    for (const d of h.dividends ?? []) {
      if (d.status === 'done' && d.date > base.record.readAt - DAY / 2 && d.date <= latest.readAt) received.push({ symbol, date: d.date, amount: d.amount });
    }
  }
  received.sort((a, b) => a.date - b.date);
  return {
    week: weekKey(latest.readAt),
    from: base.record.readAt,
    to: latest.readAt,
    gapMs: base.gapMs,
    change: c.change,
    changePct: c.changePct,
    priceEffect: c.priceEffect,
    shareEffect: c.shareEffect,
    cashChange: c.cashChange,
    losers,
    gainers,
    trades,
    dividends: { total: Math.round(received.reduce((n, d) => n + d.amount, 0) * 100) / 100, items: received, known: !!holdings },
    drift: c.allocation.filter((g) => Math.abs(g.drift) >= 0.5),
  };
}

/** Whether to show the digest now: one exists and this week's hasn't been seen. */
export function digestDue(digest, seenWeek, now = Date.now()) {
  return !!digest && seenWeek !== weekKey(now);
}
