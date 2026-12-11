// Snapshot history: the record format, the retention rules and the comparisons.
// Pure functions (no browser APIs) so the unit tests run them in Node; the
// IndexedDB side lives in store.js.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** How long snapshots are kept, at what resolution. */
export const RETENTION = {
  allFor: 48 * HOUR, // every read
  hourlyFor: 7 * DAY, // then the last read of each hour
  dailyFor: 365 * DAY, // then the last read of each day; older ones go
};

/** A parsed snapshot (portfolio.js parseHome) -> the compact record that's stored. */
export function toRecord(snap) {
  return {
    readAt: snap.readAt,
    accountValue: snap.accountValue ?? null,
    today: snap.today ?? null,
    cash: snap.buyingPower ?? null,
    coverage: snap.coverage ?? null,
    positions: snap.positions.map((p) => ({
      symbol: p.symbol, kind: p.kind, quantity: p.quantity, price: p.price, changePct: p.changePct ?? null,
    })),
  };
}

/** A stored record -> the snapshot shape the panel renders (portfolio.js parseHome). */
export function fromRecord(r) {
  return {
    readAt: r.readAt,
    accountValue: r.accountValue,
    today: r.today,
    buyingPower: r.cash,
    coverage: r.coverage,
    positions: r.positions.map((p) => ({ ...p, value: p.quantity * p.price })),
  };
}

const localDay = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
const hourOf = (t) => Math.floor(t / HOUR);

/**
 * Which stored snapshots to delete, given all their times (any order).
 * Keeps every read for 48 h, the last of each hour for 7 days and the last of
 * each local day for a year.
 */
export function toPrune(times, now = Date.now()) {
  const sorted = [...times].sort((a, b) => b - a); // newest first
  const seenHour = new Set();
  const seenDay = new Set();
  const prune = [];
  for (const t of sorted) {
    const age = now - t;
    if (age <= RETENTION.allFor) continue;
    if (age > RETENTION.dailyFor) {
      prune.push(t);
      continue;
    }
    if (age <= RETENTION.hourlyFor) {
      const h = hourOf(t);
      if (seenHour.has(h)) prune.push(t);
      else seenHour.add(h);
      continue;
    }
    const d = localDay(t);
    if (seenDay.has(d)) prune.push(t);
    else seenDay.add(d);
  }
  return prune;
}

/** Comparison windows offered in the panel and over the bridge. */
export const WINDOWS = {
  '24h': { label: 'Since yesterday', ms: DAY },
  '7d': { label: '1 week', ms: 7 * DAY },
  '30d': { label: '30 days', ms: 30 * DAY },
};

/**
 * The baseline for "since <window>": the latest snapshot at or before the
 * target time. Snapshots only exist when Folioglass read the account, so it may be
 * older than the target; `gapMs` says by how much. Null if there is none.
 */
export function pickBaseline(records, now, windowMs) {
  const target = now - windowMs;
  let best = null;
  for (const r of records) if (r.readAt <= target && (!best || r.readAt > best.readAt)) best = r;
  return best && { record: best, gapMs: target - best.readAt };
}

const r2 = (x) => Math.round(x * 100) / 100;
const valueOf = (p) => p.quantity * p.price;
const totalOf = (rec) => rec.positions.reduce((n, p) => n + valueOf(p), 0) + Math.max(0, rec.cash ?? 0);
const groupOf = (p) => ({ etf: 'ETFs', stock: 'Stocks', crypto: 'Crypto' })[p.kind];

function groupShares(rec) {
  const total = totalOf(rec);
  const out = { ETFs: 0, Stocks: 0, Crypto: 0, Cash: Math.max(0, rec.cash ?? 0) };
  for (const p of rec.positions) out[groupOf(p)] += valueOf(p);
  return Object.fromEntries(Object.entries(out).map(([g, v]) => [g, total > 0 ? (v / total) * 100 : 0]));
}

/**
 * What changed between two snapshots, in holdings + cash. The change splits
 * exactly into:
 *   price effect     yesterday's shares x (today's price - yesterday's price)
 *   share changes    (today's shares - yesterday's shares) x today's price
 *   cash change      buying power now - then
 * so a deposit or a buy doesn't look like a gain.
 */
export function compare(base, cur) {
  const before = new Map(base.positions.map((p) => [`${p.kind}:${p.symbol}`, p]));
  const after = new Map(cur.positions.map((p) => [`${p.kind}:${p.symbol}`, p]));
  const holdings = [];
  let priceEffect = 0;
  let shareEffect = 0;
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(key);
    const a = after.get(key);
    const qb = b?.quantity ?? 0;
    const qa = a?.quantity ?? 0;
    const pa = a?.price ?? b.price; // sold: value it at its last price
    const pb = b?.price ?? a.price;
    const price = qb * (pa - pb);
    const shares = a ? (qa - qb) * pa : -qb * pb;
    priceEffect += price;
    shareEffect += shares;
    const status = !b ? 'new' : !a ? 'sold' : Math.abs(qa - qb) > 1e-9 ? 'shares changed' : 'same shares';
    holdings.push({
      symbol: (a ?? b).symbol,
      kind: (a ?? b).kind,
      status,
      sharesBefore: qb,
      sharesAfter: qa,
      priceBefore: b?.price ?? null,
      priceAfter: a?.price ?? null,
      priceChangePct: a && b && b.price ? ((a.price - b.price) / b.price) * 100 : null,
      valueChange: r2(price + shares),
      priceEffect: r2(price),
      shareEffect: r2(shares),
    });
  }
  holdings.sort((x, y) => Math.abs(y.valueChange) - Math.abs(x.valueChange));
  const totalBefore = totalOf(base);
  const totalAfter = totalOf(cur);
  const cashChange = Math.max(0, cur.cash ?? 0) - Math.max(0, base.cash ?? 0);
  const sb = groupShares(base);
  const sa = groupShares(cur);
  return {
    from: base.readAt,
    to: cur.readAt,
    totalBefore: r2(totalBefore),
    totalAfter: r2(totalAfter),
    change: r2(totalAfter - totalBefore),
    changePct: totalBefore > 0 ? ((totalAfter - totalBefore) / totalBefore) * 100 : null,
    priceEffect: r2(priceEffect),
    shareEffect: r2(shareEffect),
    cashChange: r2(cashChange),
    holdings,
    allocation: Object.keys(sa).map((g) => ({ group: g, before: sb[g], after: sa[g], drift: sa[g] - sb[g] }))
      .filter((g) => g.before > 0 || g.after > 0),
  };
}

const ago = (ms) => {
  const h = ms / HOUR;
  if (h < 1) return `${Math.max(1, Math.round(ms / 60000))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} days`;
};
export const describeAge = ago;

/** "today 9:40 PM", "yesterday 9:40 PM", "Mon 9:40 PM" (this week) or "Dec 3": when something was read. */
export function asOf(t, now = Date.now()) {
  const d = new Date(t);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const startOfDay = (x) => { const y = new Date(x); y.setHours(0, 0, 0, 0); return y.getTime(); };
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days <= 0) return `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  if (days < 7) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
