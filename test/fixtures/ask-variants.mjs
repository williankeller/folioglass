// Awkward versions of the made-up account: margin, a stock split, a sold-out holding, stale reads and so on.
import { makeAccount } from './ask-account.mjs';
export const NOW = new Date(2026, 11, 16, 15).getTime();
const DAY = 86400e3, r2 = (x) => Math.round(x * 100) / 100;
const at = (ago, h = 0) => new Date(2026, 11, 16 - ago, h).getTime();
const edit = (f) => () => { const a = structuredClone(makeAccount(NOW)); return f(a) ?? a; };
/** Recomputes the snapshot's totals and the last record after editing positions. */
const resync = (a) => {
  for (const p of a.snap.positions) p.value = p.quantity * p.price;
  a.snap.accountValue = r2(a.snap.positions.reduce((n, p) => n + p.value, 0) + (a.snap.buyingPower ?? 0));
  const t = r2(a.snap.positions.reduce((n, p) => n + (p.changePct > -100 ? p.value - p.value / (1 + p.changePct / 100) : 0), 0));
  a.snap.today = { amount: t, pct: r2(t / (a.snap.accountValue - t) * 100) };
  if (a.records.length) a.records[a.records.length - 1] = { readAt: a.now, accountValue: a.snap.accountValue, today: a.snap.today, cash: a.snap.buyingPower, coverage: 1, positions: a.snap.positions.map(({ value, ...p }) => p) };
  for (const p of a.snap.positions) { const h = a.details?.holdings[p.symbol]; if (!h) continue; h.shares = h.position.shares = p.quantity; h.position.marketValue = r2(p.value); const c = h.averageCost * p.quantity; h.position.totalReturn = { amount: r2(p.value - c), pct: r2((p.value - c) / c * 100) }; }
  return a;
};
const holding = (sym, kind, q, price, cost, name) => ({ position: { marketValue: r2(q * price), shares: q, averageCost: cost, totalReturn: { amount: r2(q * (price - cost)), pct: r2((price / cost - 1) * 100) }, todayReturn: null }, earnings: null, incomeThisYear: 0, dividends: [], exDate: null, payDate: null, dividendYield: null, averageCost: cost, shares: q, name });
const addPos = (a, sym, kind, q, price, chg, cost, name) => {
  a.snap.positions.push({ symbol: sym, kind, quantity: q, price, changePct: chg, value: q * price });
  a.details.holdings[sym] = holding(sym, kind, q, price, cost, name);
  for (const r of a.records) r.positions.push({ symbol: sym, kind, quantity: q, price: r2(price * 0.95), changePct: 0.1 });
};
const keep = (a, syms) => {
  const k = new Set(syms);
  a.snap.positions = a.snap.positions.filter((p) => k.has(p.symbol));
  for (const r of a.records) { r.positions = r.positions.filter((p) => k.has(p.symbol)); r.accountValue = r2(r.positions.reduce((n, p) => n + p.quantity * p.price, 0) + r.cash); }
  a.details.holdings = Object.fromEntries(Object.entries(a.details.holdings).filter(([s]) => k.has(s)));
  a.details.activity = a.details.activity.filter((x) => !x.symbol || k.has(x.symbol));
};
export const V = {
  default: edit((a) => a),
  'no-snapshots': edit((a) => { a.records = []; }),
  'one-snapshot': edit((a) => { a.records = a.records.slice(-1); }),
  'gaps': edit((a) => { a.records = a.records.filter((r) => { const d = Math.round((NOW - r.readAt) / DAY); return d === 0 || d === 1 || d === 12 || d >= 36; }); }),
  'no-details': edit((a) => { a.details = null; }),
  'partial-details': edit((a) => { delete a.details.holdings.NVDA; }),
  'partial-details-no-cost': edit((a) => { a.details.holdings.NVDA.averageCost = null; a.details.holdings.NVDA.position.averageCost = null; }),
  'history-2-months': edit((a) => { const s = at(60); a.details.activity = a.details.activity.filter((x) => x.date >= s); a.details.income.coversSince = Math.min(...a.details.activity.map((x) => x.date)); for (const h of Object.values(a.details.holdings)) h.dividends = h.dividends.filter((x) => x.date >= s); }),
  'no-cash': edit((a) => { a.snap.buyingPower = 0; for (const r of a.records) r.cash = 0; resync(a); }),
  // Margin borrowed: buying power below zero, so the account is worth less than its holdings.
  'negative-cash': edit((a) => { a.snap.buyingPower = -5000; for (const r of a.records) { r.accountValue = r2(r.accountValue - r.cash - 5000); r.cash = -5000; } resync(a); }),
  // Margin available: buying power is mostly a loan offer; account value is holdings + real cash 1,318.55.
  'margin-buying-power': edit((a) => { const v = a.snap.accountValue; a.snap.buyingPower = 41318.55; a.snap.coverage = (v + 40000) / v; const l = a.records.at(-1); l.cash = 41318.55; }),
  'no-buying-power': edit((a) => { a.snap.buyingPower = null; a.records.at(-1).cash = null; }),
  // 10% of the account isn't in the rows (options, or a row not read).
  'uncovered': edit((a) => { a.snap.accountValue = 65000; a.snap.coverage = 58951.9 / 65000; a.records.at(-1).accountValue = 65000; }),
  '30-holdings': edit((a) => { ['AMZN', 'GOOGL', 'META', 'AMD', 'AVGO', 'JPM', 'V', 'MA', 'COST', 'HD', 'PEP', 'MCD', 'SBUX', 'NFLX', 'F', 'T', 'BAC', 'SOFI'].forEach((s, i) => addPos(a, s, 'stock', 3 + i, 40 + 17 * i, r2(((i * 7) % 5) - 2.1), 35 + 18 * i, s)); resync(a); }),
  'one-holding': edit((a) => { keep(a, ['VOO']); resync(a); }),
  'only-crypto': edit((a) => { keep(a, ['BTC']); addPos(a, 'ETH', 'crypto', 1.5, 3200, 2.2, 3500, 'Ethereum'); resync(a); }),
  'goog-googl': edit((a) => { addPos(a, 'GOOGL', 'stock', 10, 190, 1, 150, 'Alphabet Class A'); addPos(a, 'GOOG', 'stock', 5, 192, 1.1, 160, 'Alphabet Class C'); resync(a); }),
  'to-zero': edit((a) => { const p = a.snap.positions.find((x) => x.symbol === 'DIS'); p.price = 0; p.changePct = -100; resync(a); }),
  // Sold out of KO 3 days ago: gone from home, still in records and details.
  'sold-out': edit((a) => { a.snap.positions = a.snap.positions.filter((p) => p.symbol !== 'KO'); a.snap.buyingPower = r2(1318.55 + 45 * 70); a.details.activity.unshift({ kind: 'sell', symbol: 'KO', name: 'Coca-Cola', date: at(3), amount: 3150, shares: 45, price: 70, status: 'done' }); for (const r of a.records) if (r.readAt > at(3)) { r.positions = r.positions.filter((p) => p.symbol !== 'KO'); r.cash = r2(r.cash + 3150); } resync(a); }),
  // NVDA split 4-for-1 five days ago: earlier snapshots hold 1/4 the shares at 4x the price.
  'split': edit((a) => { for (const r of a.records) if (r.readAt < at(5)) for (const p of r.positions) if (p.symbol === 'NVDA') { p.quantity /= 4; p.price = r2(p.price * 4); } }),
  // A stock with the same ticker as a coin.
  'same-ticker': edit((a) => { a.snap.positions.push({ symbol: 'BTC', kind: 'etf', quantity: 20, price: 39, changePct: 1, value: 780 }); a.snap.accountValue = r2(a.snap.accountValue + 780); const l = a.records.at(-1); l.positions.push({ symbol: 'BTC', kind: 'etf', quantity: 20, price: 39, changePct: 1 }); l.accountValue = a.snap.accountValue; }),
  // Returns & income read 20 days ago; since then NVDA rose from 150 and 12 shares were bought.
  'stale-details': edit((a) => { a.details.readAt = at(20, 12); const h = a.details.holdings.NVDA; h.shares = h.position.shares = 40; h.averageCost = h.position.averageCost = 60; h.position.marketValue = 6000; h.position.totalReturn = { amount: 3600, pct: 150 }; a.details.activity = a.details.activity.filter((x) => x.date < at(20)); }),
};
export const book = async (name) => (await import('/home/user/folioglass/extension/data/calculator.js')).makeBook(V[name]());
