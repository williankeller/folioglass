#!/usr/bin/env node
// Recomputes every answer in test/fixtures/ask-60.mjs from the made-up account,
// with its own plain arithmetic, and fails if a literal there differs. It must
// not import the app's calculations (only the fund weights, which are data).
//   node scripts/ask-oracle.mjs

import { makeAccount } from '../test/fixtures/ask-account.mjs';
import { NOW, QUESTIONS } from '../test/fixtures/ask-60.mjs';
import { ETF_HOLDINGS } from '../extension/data/etfs.js';

const { snap, records, details, targets } = makeAccount(NOW);
const DAY = 86400e3;

const round = (x, d) => { const k = 10 ** d; const r = (Math.sign(x) * Math.round(Math.abs(x) * k + 1e-7)) / k; return r === 0 ? 0 : r; };
const usd = (x) => round(x, 2);
const pct = (part, whole) => round((part / whole) * 100, 1);
const sum = (xs) => xs.reduce((n, x) => n + x, 0);
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const date = (t) => { const d = new Date(t); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };

// ---- The account, from its parts
const held = snap.positions;
const pos = Object.fromEntries(held.map((p) => [p.symbol, p]));
const val = (s) => pos[s].quantity * pos[s].price;
const H = details.holdings;
const paid = (s) => H[s].averageCost * pos[s].quantity;
const gain = (s) => val(s) - paid(s);
const cash = snap.buyingPower;
const invested = sum(held.map((p) => val(p.symbol)));
const total = invested + cash;
const kind = (k) => sum(held.filter((p) => p.kind === k).map((p) => val(p.symbol)));
const etfs = kind('etf');
const stocks = kind('stock');
const crypto = kind('crypto');
const bySize = held.map((p) => p.symbol).sort((a, b) => val(b) - val(a));
const losers = held.map((p) => p.symbol).filter((s) => gain(s) < 0).sort((a, b) => gain(a) - gain(b));
const through = (fund, company) => (val(fund) * (ETF_HOLDINGS[fund]?.[company] ?? 0)) / 100;
const viaFunds = (company) => sum(held.filter((p) => p.kind === 'etf').map((p) => through(p.symbol, company)));

// ---- History
const done = details.activity.filter((a) => a.status === 'done');
const newYear = new Date(2026, 0, 1).getTime();
const only = (k, from = -Infinity, symbol = null) => done.filter((a) => a.kind === k && a.date >= from && (!symbol || a.symbol === symbol));
const amounts = (xs) => sum(xs.map((a) => a.amount));
const latest = (xs) => xs.reduce((a, b) => (b.date > a.date ? b : a));

// ---- Saved snapshots: "N days ago" is the last one saved on that calendar day
const worth = (r) => sum(r.positions.map((p) => p.quantity * p.price)) + r.cash;
const endOfDay = (n) => { const d = new Date(NOW); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n + 1).getTime() - 1; };
const daysBack = (n) => latest(records.filter((r) => r.readAt <= endOfDay(n)).map((r) => ({ ...r, date: r.readAt })));
const then = (r, s) => r.positions.find((p) => p.symbol === s);
// Yesterday's shares times the price change; shares bought since are not a gain.
const priceEffect = (r) => sum(r.positions.map((p) => p.quantity * (pos[p.symbol].price - p.price)));

// ---- Dividends in the next 90 days: pending ones, plus each holding's last
// payment repeated at its usual spacing (monthly 30.4 days, quarterly 91.3,
// semiannual 182.6), leaving out a repeat within 20 days of a pending one.
const upcoming = held.flatMap(({ symbol }) => {
  const past = H[symbol].dividends;
  if (!past.length) return [];
  const pending = details.income.pending.filter((p) => p.name === H[symbol].name).map((p) => ({ symbol, date: p.date, amount: p.amount }));
  const last = latest(past);
  const step = { O: 30.4, DIS: 182.6 }[symbol] ?? 91.3;
  const out = [...pending];
  for (let k = 1; k < 20; k++) {
    const t = last.date + k * step * DAY;
    if (t >= NOW && t <= NOW + 90 * DAY && !pending.some((p) => Math.abs(p.date - t) < 20 * DAY)) out.push({ symbol, date: t, amount: last.amount });
  }
  return out;
}).sort((a, b) => a.date - b.date);
const nextDividend = (s) => upcoming.find((d) => d.symbol === s);

const reports = held.filter((p) => H[p.symbol].earnings).map((p) => ({ symbol: p.symbol, date: H[p.symbol].earnings.date })).sort((a, b) => a.date - b.date);
const byFebruary = reports.filter((r) => r.date < new Date(2027, 1, 1).getTime());
const symbols = (xs) => xs.map((x) => x.symbol);
const calendarDays = (t, n) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };
const week = daysBack(7);
const month = daysBack(30);
const peak = records.reduce((a, b) => (worth(b) > worth(a) ? b : a));
// Money made today: each value less what it was before today's percent move.
const todayUsd = sum(held.map((p) => val(p.symbol) - val(p.symbol) / (1 + p.changePct / 100)));
const todayPct = (todayUsd / (total - todayUsd)) * 100;
const returnPct = (s) => (gain(s) / paid(s)) * 100;

const A = (values, text = []) => ({ values, text });
// For a declined question: true if the data really isn't there.
const missing = (test) => ({ missing: test });
const nowhere = (re) => !re.test(JSON.stringify({ snap, details }));

const ORACLE = {
  // shares x price of all 12, plus cash
  'bal-1': () => A([usd(total)]),
  // buying power; over holdings + cash
  'bal-2': () => A([usd(cash), pct(cash, total)]),
  // sum of value - value / (1 + change); over yesterday's total
  'bal-3': () => A([usd(todayUsd), round(todayPct, 1)]),
  // total less cash
  'bal-4': () => A([usd(invested)]),
  // shares; shares x price
  'hold-1': () => A([pos.NVDA.quantity, usd(val('NVDA'))]),
  // value / (holdings + cash)
  'hold-2': () => A([pct(val('MSFT'), total)], ['MSFT']),
  // sorted by value
  'hold-3': () => A([], bySize.slice(0, 3)),
  // coins; coins x price
  'hold-4': () => A([pos.BTC.quantity, usd(val('BTC'))], ['BTC']),
  // average cost; value - average cost x shares
  'cost-1': () => A([H.TSLA.averageCost, usd(gain('TSLA'))], ['TSLA']),
  // sum of every holding's value - cost
  'cost-2': () => A([usd(sum(held.map((p) => gain(p.symbol))))]),
  // lowest value - cost
  'cost-3': () => A([usd(gain(losers[0]))], [losers[0]]),
  // value - cost; over cost
  'cost-4': () => A([usd(gain('KO')), pct(gain('KO'), paid('KO'))], ['KO']),
  // -30% of the value held directly; over the total
  'if-1': () => A([usd(-0.3 * val('NVDA')), pct(-0.3 * val('NVDA'), total)], ['NVDA']),
  // total + the value of BTC once more
  'if-2': () => A([usd(total + val('BTC'))]),
  // (value + 1000) / the same total: paid from cash, which covers it
  'if-3': () => A([cash >= 1000 ? pct(val('SCHD') + 1000, total) : NaN], ['SCHD']),
  // -20% of stocks + ETFs
  'if-4': () => A([usd(-0.2 * (stocks + etfs))]),
  // 8 x price; that less cash
  'if-5': () => A([usd(8 * pos.AAPL.price), usd(8 * pos.AAPL.price - cash)]),
  // three values added; over the total
  'sum-1': () => { const v = val('AAPL') + val('MSFT') + val('NVDA'); return A([usd(v), pct(v, total)]); },
  // the difference in value, and the larger one
  'sum-2': () => A([usd(Math.abs(val('VOO') - val('NVDA')))], [val('VOO') > val('NVDA') ? 'VOO' : 'NVDA']),
  // values added by kind
  'sum-3': () => A([usd(etfs), usd(stocks)]),
  // no P/E in the data
  'sum-4': () => missing(nowhere(/peRatio|P\/E|"AMD"|"AVGO"/i)),
  // direct + each fund's value x its weight; over the total
  'fund-1': () => { const v = val('NVDA') + viaFunds('NVDA'); return A([usd(v), pct(v, total)], ['NVDA']); },
  // no direct holding; fund value x weight, for the funds that hold it
  'fund-2': () => A([pos.AMZN ? NaN : usd(viaFunds('AMZN'))], symbols(held.filter((p) => p.kind === 'etf' && through(p.symbol, 'AMZN') > 0))),
  // fund value x weight, for each fund
  'fund-3': () => A([usd(through('VOO', 'MSFT')), usd(through('QQQM', 'MSFT'))], ['VOO', 'QQQM']),
  // fund value x weight, all funds; shares x price
  'fund-4': () => A([usd(viaFunds('KO')), usd(val('KO'))]),
  // dividends paid since Jan 1
  'div-1': () => A([usd(amounts(only('dividend', newYear)))]),
  // everything in the 90-day list above
  'div-2': () => A([usd(amounts(upcoming))]),
  // first KO entry in that list (the pending one)
  'div-3': () => A([usd(nextDividend('KO').amount)], [date(nextDividend('KO').date)]),
  // O's payments in the last 365 days
  'div-4': () => A([usd(amounts(only('dividend', NOW - 365 * DAY, 'O')))]),
  // payments since Jan 1 by holding; the largest
  'div-5': () => {
    const [s, v] = held.map((p) => [p.symbol, amounts(only('dividend', newYear, p.symbol))]).sort((a, b) => b[1] - a[1])[0];
    return A([usd(v)], [s]);
  },
  // deposits since Jan 1
  'trade-1': () => A([usd(amounts(only('deposit', newYear)))]),
  // the newest buy
  'trade-2': () => { const b = latest(only('buy')); return A([b.shares, usd(b.price)], [b.symbol, date(b.date)]); },
  // sells since Sep 16 (three calendar months back)
  'trade-3': () => { const xs = only('sell', new Date(2026, 8, 16).getTime()); return A([usd(amounts(xs))], symbols(xs)); },
  // buys on record are fewer shares than are held, so the first is older
  'trade-4': () => missing(sum(only('buy', undefined, 'NVDA').map((b) => b.shares)) < pos.NVDA.quantity),
  // total now - total in the snapshot of 7 days ago; over the latter
  'time-1': () => A([usd(total - worth(week)), pct(total - worth(week), worth(week))]),
  // the same for 30 days; and shares held then x price change since
  'time-2': () => A([usd(total - worth(month)), usd(priceEffect(month))]),
  // price now / price in the 30-day snapshot - 1
  'time-3': () => A([pct(pos.KO.price - then(month, 'KO').price, then(month, 'KO').price)], ['KO']),
  // no snapshot from January
  'time-4': () => missing(Math.min(...records.map((r) => r.readAt)) > new Date(2026, 1, 1).getTime()),
  // the account's move today; VOO's (two decimals: see the note)
  'beat-1': () => A([round(todayPct, 2), pos.VOO.changePct], ['VOO']),
  // 30-day price effect over the total then; VOO's price change
  'beat-2': () => A([pct(priceEffect(month), worth(month)), pct(pos.VOO.price - then(month, 'VOO').price, then(month, 'VOO').price)], ['VOO']),
  // VOO's gain / cost; the stocks whose gain / cost is higher
  'beat-3': () => A([round(returnPct('VOO'), 1)], symbols(held.filter((p) => p.kind === 'stock' && returnPct(p.symbol) > returnPct('VOO')))),
  // some deposits are older than the first saved price
  'beat-4': () => missing(only('deposit').some((d) => d.date < Math.min(...records.map((r) => r.readAt)))),
  // each group's percent - its target
  'target-1': () => A([[etfs, 'ETFs'], [stocks, 'Stocks'], [crypto, 'Crypto'], [cash, 'Cash']].map(([v, g]) => round((v / total) * 100 - targets[g], 1)), ['ETFs', 'Stocks', 'Crypto', 'Cash']),
  // 50% of the total - ETFs now
  'target-2': () => A([usd((targets.ETFs / 100) * total - etfs)]),
  // crypto now - 5% of the total
  'target-3': () => A([usd(crypto - (targets.Crypto / 100) * total)]),
  // (ETFs + 2000) / (total + 2000)
  'target-4': () => A([pct(etfs + 2000, total + 2000)]),
  // the DIS sale (below its average cost) + 31 days
  'tax-1': () => { const s = latest(only('sell', undefined, 'DIS')); return A([], [s.price < H.DIS.averageCost ? date(calendarDays(s.date, 31)) : 'not a loss']); },
  // holdings worth less than they cost, added
  'tax-2': () => A([usd(sum(losers.map(gain)))], losers),
  // value - cost of DIS; no buys in the last 30 days
  'tax-3': () => A([only('buy', NOW - 30 * DAY, 'DIS').length ? NaN : usd(gain('DIS'))], ['DIS']),
  // no lots, and buys on record cover fewer shares than are held
  'tax-4': () => missing(nowhere(/"lots?"/i) && sum(only('buy', undefined, 'AAPL').map((b) => b.shares)) < pos.AAPL.quantity),
  // the date on its page
  'earn-1': () => A([], [date(H.AAPL.earnings.date)]),
  // the earliest date
  'earn-2': () => A([], [reports[0].symbol, date(reports[0].date)]),
  // the earnings date, and the first NVDA entry in the dividend list
  'earn-3': () => A([], [date(H.NVDA.earnings.date), date(nextDividend('NVDA').date), H.NVDA.earnings.date < nextDividend('NVDA').date ? 'before' : 'after']),
  // values of those reporting before Feb 1, added; over the total
  'earn-4': () => { const v = sum(byFebruary.map((r) => val(r.symbol))); return A([usd(v), pct(v, total)], symbols(byFebruary)); },
  // no betas
  'risk-1': () => missing(nowhere(/beta/i)),
  // no sectors
  'risk-2': () => missing(nowhere(/sector/i)),
  // QQQM's value x its yearly fee, 0.15% on invesco.com
  'risk-3': () => A([usd((val('QQQM') * 0.15) / 100)], ['QQQM']),
  // -10% of the largest holding
  'risk-4': () => A([usd(-0.1 * val(bySize[0]))], [bySize[0]]),
  // the two largest added; over the total
  'risk-5': () => A([pct(val(bySize[0]) + val(bySize[1]), total)], bySize.slice(0, 2)),
  // highest saved total - total now
  'risk-6': () => A([usd(worth(peak) - total)], [date(peak.readAt)]),
};

const problems = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
if (QUESTIONS.length !== 60) problems.push(`expected 60 questions, found ${QUESTIONS.length}`);
if (new Set(QUESTIONS.map((q) => q.id)).size !== QUESTIONS.length) problems.push('two questions share an id');
for (const id of Object.keys(ORACLE)) if (!QUESTIONS.some((q) => q.id === id)) problems.push(`${id}: no such question`);

for (const { id, q, expect } of QUESTIONS) {
  const fail = (why) => problems.push(`${id} "${q}": ${why}`);
  if (!ORACLE[id]) { fail('not recomputed here'); continue; }
  const o = ORACLE[id]();
  if (expect.status === 'declined') {
    if (o.missing !== true) fail('declined, but the data may be there');
    continue;
  }
  if (expect.status !== 'answered' || 'missing' in o) { fail(`status is ${expect.status}`); continue; }
  if (!same(o.values, expect.values)) fail(`values ${JSON.stringify(expect.values)}, recomputed ${JSON.stringify(o.values)}`);
  if (expect.units.length !== expect.values.length) fail('a unit is missing');
  if (!expect.values.length && !expect.text.length) fail('nothing to check');
  // A ranking keeps its order; other lists are compared as sets.
  const order = (xs) => (id === 'hold-3' ? xs : [...xs].sort());
  if (!same(order(o.text), order(expect.text))) fail(`text ${JSON.stringify(expect.text)}, recomputed ${JSON.stringify(o.text)}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
  process.exit(1);
}
const n = QUESTIONS.filter((q) => q.expect.status === 'answered').length;
console.log(`All 60 recomputed: ${n} answered, ${60 - n} declined.`);
