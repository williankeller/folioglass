// Dividend calendar and yield on cost, from what Robinhood shows: each
// holding's past dividends (its stock page's History), pending dividends
// (the account History page, with pay dates), the dividend yield and, where a
// page shows them, ex-dividend and pay dates. Future payments that Robinhood
// hasn't confirmed are ESTIMATES from each holding's own payment pattern.

const DAY = 86400e3;

/** Payment frequency from past payment dates: monthly, quarterly, semiannual, annual (or null). */
export function frequencyOf(dates) {
  const ds = [...new Set(dates)].sort((a, b) => a - b);
  if (ds.length < 2) return null;
  const gaps = ds.slice(1).map((d, i) => (d - ds[i]) / DAY).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (median < 45) return { name: 'monthly', days: 30.4 };
  if (median < 135) return { name: 'quarterly', days: 91.3 };
  if (median < 270) return { name: 'semiannual', days: 182.6 };
  return { name: 'annual', days: 365.25 };
}

const sameName = (a, b) => !!a && !!b && a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Expected payments in the next `days`. holdings: { SYM: { dividends: [{date, amount, status, name}], payDate?, exDate? } }.
 * pending: account-history pending dividends [{ name, date, amount }] (confirmed).
 * Returns { entries: [{ symbol, date, amount, status: 'confirmed'|'estimated', exDate? }], total, confirmed, estimated }.
 */
export function dividendCalendar(holdings = {}, pending = [], now = Date.now(), days = 90) {
  const end = now + days * DAY;
  const entries = [];
  const usedPending = new Set();
  for (const [symbol, h] of Object.entries(holdings)) {
    const paid = (h.dividends ?? []).filter((d) => d.status === 'done' && d.date);
    const names = new Set((h.dividends ?? []).map((d) => d.name).filter(Boolean));
    // Confirmed: pending dividends for this company (matched by the company name Robinhood uses).
    const mine = pending.map((p, i) => ({ ...p, i })).filter((p) => [...names].some((n) => sameName(n, p.name)));
    for (const p of mine) {
      if (p.date >= now - DAY && p.date <= end) {
        entries.push({ symbol, date: p.date, amount: p.amount, status: 'confirmed', exDate: h.exDate ?? null });
        usedPending.add(p.i);
      }
    }
    // Estimated: continue the holding's own pattern from its last payment.
    const freq = frequencyOf(paid.map((d) => d.date));
    if (!freq || !paid.length) continue;
    const last = paid.reduce((a, b) => (b.date > a.date ? b : a));
    for (let t = last.date + freq.days * DAY; t <= end; t += freq.days * DAY) {
      if (t < now) continue;
      if (entries.some((e) => e.symbol === symbol && Math.abs(e.date - t) < 20 * DAY)) continue; // already confirmed
      entries.push({ symbol, date: Math.round(t), amount: last.amount, status: 'estimated', frequency: freq.name });
    }
  }
  // Pending payments we couldn't tie to a holding still count (by company name).
  pending.forEach((p, i) => {
    if (!usedPending.has(i) && p.date >= now - DAY && p.date <= end) entries.push({ symbol: null, name: p.name, date: p.date, amount: p.amount, status: 'confirmed' });
  });
  entries.sort((a, b) => a.date - b.date);
  const sum = (xs) => Math.round(xs.reduce((n, e) => n + e.amount, 0) * 100) / 100;
  return {
    entries,
    total: sum(entries),
    confirmed: sum(entries.filter((e) => e.status === 'confirmed')),
    estimated: sum(entries.filter((e) => e.status === 'estimated')),
  };
}

/**
 * Yield on cost per holding: Robinhood's dividend yield at today's price,
 * divided by what you paid (forward), and the last 12 months of dividends
 * received over your cost basis (trailing). holdings: { SYM: { dividendYield, averageCost, shares, dividends } },
 * prices: { SYM: price }.
 */
export function yieldOnCost(holdings = {}, prices = {}, now = Date.now()) {
  const rows = [];
  for (const [symbol, h] of Object.entries(holdings)) {
    const price = prices[symbol];
    const cost = h.averageCost;
    if (!cost || !h.shares) continue;
    const forward = h.dividendYield != null && price ? ((h.dividendYield / 100) * price / cost) * 100 : null;
    const year = (h.dividends ?? []).filter((d) => d.status === 'done' && d.date >= now - 365 * DAY).reduce((n, d) => n + d.amount, 0);
    const trailing = year > 0 ? (year / (cost * h.shares)) * 100 : null;
    if (forward == null && trailing == null) continue;
    rows.push({ symbol, yieldNow: h.dividendYield ?? null, onCost: forward, trailingOnCost: trailing, received12m: Math.round(year * 100) / 100 });
  }
  return rows.sort((a, b) => (b.onCost ?? b.trailingOnCost ?? 0) - (a.onCost ?? a.trailingOnCost ?? 0));
}
