// What shares cost at the time they were bought or sold, worked out from the
// average cost Robinhood shows now and the trades on the History page. A sale
// doesn't change the average cost and a buy does, so undoing each trade since,
// newest first, gives the average there was before it. For shares no longer
// held, the same is done forward from the first buy, which needs every buy on
// record. Where the trades don't add up to the shares held, there is no answer.
// This is the average, not tax lots. Pure functions; see calculator.js.

import { splitsBetween } from './history.js';
import { money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, date, day, costOf, heldOrSay, Decline, daysApart, r2, DAY_MS } from './calc-kit.js';
import { sum, list, newest, nameOf, historySource, onRecord, onAll, periodOf, periodNotes, readBack, tradeText } from './calc-ledger.js';

const TINY = 1e-6;
const isTrade = (a) => a.kind === 'buy' || a.kind === 'sell';
const line = (t) => `${day(t.date)} ${tradeText(t)}`;
const AVERAGE = 'Measured with your average cost at the time, not tax lots: which exact shares Robinhood counts as sold can differ.';

/** How many shares today one share of a past day is, after any split the snapshots show: { factor, seen }. */
function splitSince(book, sym, t) {
  const last = book.records.at(-1);
  if (!last) return { factor: 1, seen: false };
  const base = book.records.filter((r) => r.readAt < t + DAY_MS).at(-1) ?? book.records[0];
  const split = Object.entries(splitsBetween(base, last, book.records)).find(([k]) => k.endsWith(`:${sym}`))?.[1];
  if (split && !split.sure) throw new Decline('not-in-data', `It looks like ${sym} split its shares since then, but I can’t be sure how, so I’d rather not compare prices across it.`);
  return { factor: split?.factor ?? 1, seen: book.records[0].readAt < t + DAY_MS };
}
/** Whether the trades on record add up, as they are, to the shares held: then no split came after them. */
function noSplit(book, sym) {
  const n = (book.activity ?? []).filter((a) => a.status === 'done' && a.symbol === sym && isTrade(a)).reduce((x, a) => x + (a.kind === 'buy' ? 1 : -1) * (a.shares ?? NaN), 0);
  return Math.abs(n - (book.held(sym)?.quantity ?? 0)) < 1e-4;
}
/**
 * A trade in today's shares: { ...trade, n, at (price paid or received for one) }.
 * The price must fit the snapshot of that time. Before the snapshots start, a
 * price far above today's can be a fall or a split, and which one isn't known.
 */
function inTodaysShares(book, t) {
  if (!(t.shares > 0) || !(t.amount > 0)) throw new Decline('not-in-data', `Your History doesn’t show how many shares the ${nameOf(t)} trade on ${day(t.date)} was for.`);
  const { factor, seen } = splitSince(book, t.symbol, t.date);
  const at = t.amount / (t.shares * factor);
  const near = book.records.filter((r) => Math.abs(daysApart(r.readAt, t.date)) <= 1).map((r) => ({ r, p: r.positions.find((p) => p.symbol === t.symbol) })).find((x) => x.p?.price > 0);
  const off = near && (near.p.price / splitSince(book, t.symbol, near.r.readAt).factor) / at;
  const now = book.held(t.symbol)?.price;
  if ((off && (off > 1.6 || off < 0.6)) || (!seen && now > 0 && at > now * 1.8 && !noSplit(book, t.symbol))) throw new Decline('not-in-data', `You ${t.kind === 'buy' ? 'bought' : 'sold'} ${t.symbol} at ${money(t.price ?? t.amount / t.shares)} on ${day(t.date)}, and I can’t tell whether its price fell since or its shares were split, so I’d rather not compare the two.`);
  return { ...t, n: t.shares * factor, at, seen, factor };
}
/** Said when a split between a trade and the first snapshot wouldn't show. */
const splitNote = (trades) => [...new Set(trades.filter((t) => t.factor > 0 && t.factor !== 1).map((t) => t.symbol))].map((s) => `${s} split its shares since, so its trades are counted in today’s shares.`).concat(trades.some((t) => t.seen === false) ? ['My snapshots don’t reach back to all of those trades. If a company split its shares before they start, this would be off.'] : []);

const unnamed = (book, sym, trades) => { if (!book.names[sym] && trades.some((a) => !a.symbol)) throw new Decline('not-in-data', `Some trades on your History page name a company I can’t match to a ticker, so I can’t be sure about ${sym}.`); };
/** A trade that can't be read is only a problem for what needs it: ok() says why then. */
const ok = (t) => { if (t.why) throw t.why; return t; };
/** Every trade of a holding on record, newest first, in today's shares. */
export function tradesOf(book, sym) {
  const all = onRecord(book, onAll(book), `your ${sym} trades`).filter(isTrade).sort(newest);
  unnamed(book, sym, all);
  return all.filter((a) => a.symbol === sym).map((t) => { try { return inTodaysShares(book, t); } catch (e) { if (!(e instanceof Decline)) throw e; return { ...t, why: e }; } });
}

/** The snapshots must show the shares the trades say there were. A transfer, or a split I can't see, breaks that. */
function checkShares(book, sym, trades, after) {
  let n = book.held(sym)?.quantity ?? 0;
  const days = new Set(trades.map((t) => new Date(t.date).toDateString()));
  const recs = book.records.filter((r) => r.readAt >= after && !days.has(new Date(r.readAt).toDateString())).sort((a, b) => b.readAt - a.readAt);
  let i = 0;
  for (const r of recs) {
    while (i < trades.length && trades[i].date > r.readAt) { n += trades[i].kind === 'buy' ? -ok(trades[i]).n : ok(trades[i]).n; i += 1; }
    const was = (r.positions.find((p) => p.symbol === sym)?.quantity ?? 0) * splitSince(book, sym, r.readAt).factor;
    if (Math.abs(was - n) > Math.max(1e-4, Math.abs(n) * 0.002)) throw new Decline('not-in-data', `On ${day(r.readAt)} you had ${qty(was)} ${sym}, but the trades on your History page make it ${qty(n)}. Something else changed your shares, like a transfer or a split, so I can’t work out your average cost before it.`);
  }
}

/** Undoes the trades since, from the average cost shown now: { n, cost } right after `trade`, or null when it can't be done that way. */
function backTo(book, sym, trades, trade) {
  const r = costOf(book, sym);
  let [n, cost] = [r.shares, r.shares * r.averageCost];
  for (const t of trades) {
    ok(t);
    if (t === trade) {
      // The average on the page is to the cent. With few shares left of many, that cent is worth too much.
      const off = (0.005 * r.shares) / n;
      if (n > TINY && off > (cost / n) * 0.02) throw new Decline('not-in-data', `You held so few ${sym} then, against what you hold now, that I can’t work back to the average cost you had.`);
      return n > TINY ? { n, cost } : null;
    }
    if (t.kind === 'buy') { n -= t.n; cost -= t.amount; } else { if (!(n > TINY)) return null; cost *= (n + t.n) / n; n += t.n; }
    if (n < -1e-4 || cost < -0.01 * r.shares - 0.01) throw new Decline('not-in-data', `The ${sym} trades on your History page don’t add up to the average cost Robinhood shows, so I can’t work out what it was then.`);
  }
  return null;
}
/** The same from the first buy on: only when the trades on record are all there were. */
function forwardTo(book, sym, trades, trade) {
  let [n, cost] = [0, 0];
  let found = null;
  const short = () => new Decline('not-in-data', `Not every ${sym} buy is on your History page, ${readBack(book)}, so I don’t know what the shares you sold on ${day(trade.date)} cost you.`);
  for (const t of [...trades].reverse()) {
    ok(t);
    if (t.kind === 'buy') { n += t.n; cost += t.amount; } else { if (n + 1e-4 < t.n) throw short(); cost *= Math.max(0, n - t.n) / n; n = Math.max(0, n - t.n); }
    if (t === trade) found = { n, cost, sold: t.kind === 'sell' && n < TINY };
  }
  if (Math.abs(n - (book.held(sym)?.quantity ?? 0)) > 1e-4) throw short();
  return found;
}

/** Shares held and what they cost on average just before and just after one trade: { before, after }, each { n, avg }. */
export function averageAround(book, sym, trades, trade) {
  ok(trade);
  const held = heldOrSay(book, sym);
  checkShares(book, sym, trades, trade.date);
  const back = held ? backTo(book, sym, trades, trade) : null;
  if (back) {
    const avg = back.cost / back.n;
    if (trade.kind === 'sell') return { before: { n: back.n + trade.n, avg }, after: { n: back.n, avg } };
    const [n, cost] = [back.n - trade.n, back.cost - trade.amount];
    if (n < -1e-4) throw new Decline('not-in-data', `The ${sym} trades on your History page don’t add up to the shares you hold, so I can’t work out the average cost you had then.`);
    return { before: n > 1e-4 ? { n, avg: cost / n } : { n: 0, avg: null }, after: { n: back.n, avg } };
  }
  const end = forwardTo(book, sym, trades, trade);
  // Right before a sale the average is what it was after the trade before it.
  const at = trades.indexOf(trade);
  let [n, cost] = [0, 0];
  for (const t of trades.slice(at + 1).reverse()) { if (t.kind === 'buy') { n += t.n; cost += t.amount; } else { cost *= Math.max(0, n - t.n) / n; n = Math.max(0, n - t.n); } }
  const before = { n, avg: n > TINY ? cost / n : null };
  return { before, after: { n: end.n, avg: end.n > TINY ? end.cost / end.n : before.avg } };
}

/** What one sale made against the average cost at the time. */
function madeOn(book, sym, trades, t) {
  const { avg } = averageAround(book, sym, trades, t).before;
  return { t, avg, cost: r2(avg * t.n), gain: r2(t.amount - avg * t.n) };
}
const madeStep = (m) => `${day(m.t.date)} ${qty(m.t.n)} ${m.t.symbol}: sold for ${money(m.t.amount)} − ${qty(m.t.n)} × ${money(m.avg)} average cost = ${signed(m.gain)}`;
const verb = (g) => (g < 0 ? 'lost' : 'made');

/** What you made on the shares of one holding you sold, against its average cost at the time of each sale. */
export function madeOnSym(symbol, book, one = false) {
  const trades = tradesOf(book, symbol);
  const sales = trades.filter((t) => t.kind === 'sell').slice(0, one ? 1 : Infinity);
  if (!sales.length) throw new Decline('not-in-data', `I don’t see a sale of ${symbol} in your History, ${readBack(book)}.`);
  const rows = sales.map((t) => madeOn(book, symbol, trades, t));
  const gain = sum(rows.map((m) => ({ amount: m.gain })));
  const [got, cost] = [sum(sales), sum(rows.map((m) => ({ amount: m.cost })))];
  const n = sales.reduce((x, t) => x + ok(t).n, 0);
  return {
    about: symbol,
    headline: `You ${verb(gain)} ${money(Math.abs(gain))} (${spct((gain / cost) * 100)}) on the ${qty(n)} ${symbol} you sold ${rows.length > 1 ? `in ${plural(rows.length, 'sale')}` : `on ${day(sales[0].date)}`}, against your average cost at the time: ${money(got)} received for shares that cost you ${money(cost)} on average.`,
    values: [usd('Gain', gain), per('Gain', (gain / cost) * 100), usd('Sold', got), usd('Average cost of those shares', cost), ...(rows.length === 1 ? [usd('Average cost', rows[0].avg)] : [])],
    steps: rows.map(madeStep), notes: [AVERAGE, ...splitNote(trades.slice(0, trades.indexOf(sales.at(-1)) + 1)), ...periodNotes(book, onAll(book)), 'Its dividends aren’t in this.'], source: historySource(book),
  };
}
function saleGain(q, book) {
  if (q.syms.length) return madeOnSym(q.syms[0].symbol, book, true);
  const [last] = onRecord(book, onAll(book), 'your last sale').filter((a) => a.kind === 'sell').sort(newest);
  if (!last) throw new Decline('not-in-data', `I don’t see a sale in your History, ${readBack(book)}.`);
  if (!last.symbol) throw new Decline('not-in-data', `Your last sale, on ${day(last.date)}, names a company I can’t match to a ticker.`);
  return madeOnSym(last.symbol, book, true);
}

/** Every sale in a period. One that can't be worked out means no total, but what is known is said. */
export function salesGain(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book);
  const sales = onRecord(book, time, `your sales ${time.when}`).filter((a) => a.kind === 'sell').sort(newest);
  if (!sales.length) return { headline: `You sold nothing ${time.when}.`, values: [num('Sales', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const rows = []; const out = []; const used = [];
  for (const s of new Set(sales.map((t) => t.symbol))) {
    const mine = sales.filter((t) => t.symbol === s);
    try {
      if (!s) throw new Decline('not-in-data', 'Your History names a company I can’t match to a ticker.');
      const trades = tradesOf(book, s);
      used.push(...trades.slice(0, trades.findLastIndex((t) => t.kind === 'sell') + 1));
      rows.push(...trades.filter((t) => mine.some((m) => m.date === t.date && m.amount === t.amount && t.kind === 'sell')).map((t) => madeOn(book, s, trades, t)));
    } catch (e) { if (!(e instanceof Decline) || e.need) throw e; out.push([nameOf(mine[0]), e.message]); }
  }
  const gain = sum(rows.map((m) => ({ amount: m.gain })));
  const by = [...new Set(rows.map((m) => m.t.symbol))].map((s) => [s, sum(rows.filter((m) => m.t.symbol === s).map((m) => ({ amount: m.gain })))]).sort((a, b) => b[1] - a[1]);
  const each = joinAnd(by.map(([s, v]) => `${s} ${signed(v)}`));
  if (out.length) throw new Decline('not-in-data', `I can’t give you a total: ${out[0][1].replace(/^(?:Not|You|It|The|Some|Your) /, (w) => w.toLowerCase())}${out.length > 1 ? ` The same goes for ${joinAnd(out.slice(1).map(([s]) => s))}.` : ''}${rows.length ? ` What I can work out, against your average cost at the time: ${each}.` : ''}`);
  const [got, cost] = [sum(rows.map((m) => m.t)), sum(rows.map((m) => ({ amount: m.cost })))];
  return {
    headline: `You ${verb(gain)} ${money(Math.abs(gain))} (${spct((gain / cost) * 100)}) on ${rows.length > 1 ? `your ${plural(rows.length, 'sale')}` : 'the one sale you made'} ${time.when}, against your average cost at the time${by.length > 1 ? `: ${each}` : ` (${by[0][0]})`}.`,
    values: [usd('Gain', gain), per('Gain', (gain / cost) * 100), usd('Sold', got), usd('Average cost of those shares', cost), ...by.map(([s, v]) => usd(s, v)), num('Sales', rows.length)], sales: rows,
    steps: [...rows.map(madeStep), `${money(got)} − ${money(cost)} = ${signed(gain)}`], notes: [AVERAGE, ...splitNote(used), ...periodNotes(book, time), 'Dividends aren’t in this.'], source: historySource(book), assumed: !!time.assumed,
  };
}

/** What the shares sold would be worth at today's price: only for holdings whose price is on the home page. */
function soldWorth(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const all = onRecord(book, time, `your sales ${time.when}`).filter((a) => a.kind === 'sell').sort(newest);
  if (sym) unnamed(book, sym, all);
  const sales = all.filter((a) => !sym || a.symbol === sym);
  if (!sales.length) { if (sym) throw new Decline('not-in-data', `I don’t see a sale of ${sym} ${time.when}.`); return { headline: `You sold nothing ${time.when}.`, values: [num('Sales', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) }; }
  const gone = [...new Set(sales.filter((t) => !t.symbol || !(heldOrSay(book, t.symbol)?.price > 0)).map(nameOf))];
  const rows = sales.filter((t) => t.symbol && book.held(t.symbol)?.price > 0).map((t) => inTodaysShares(book, t)).map((t) => ({ t, now: r2(t.n * book.held(t.symbol).price) }));
  const [then, now] = [sum(rows.map((r) => r.t)), sum(rows.map((r) => ({ amount: r.now })))];
  const gap = r2(now - then);
  const against = (g) => (g === 0 ? 'the same as you got' : `${money(Math.abs(g))} ${g > 0 ? 'more' : 'less'} than you got`);
  if (gone.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(gone)} any more, so I don’t have ${gone.length > 1 ? 'their prices' : 'its price'} now.${rows.length ? ` The rest you sold ${time.when} (${joinAnd([...new Set(rows.map((r) => r.t.symbol))])}) would be worth ${money(now)}, ${against(gap)}.` : ''}`);
  const by = [...new Set(rows.map((r) => r.t.symbol))].map((s) => { const xs = rows.filter((r) => r.t.symbol === s); return { s, n: xs.reduce((x, r) => x + r.t.n, 0), then: sum(xs.map((r) => r.t)), now: sum(xs.map((r) => ({ amount: r.now }))) }; });
  return {
    headline: `The ${joinAnd(by.map((r) => `${qty(r.n)} ${r.s}`))} you sold ${time.when} would be worth ${money(now)} now, ${against(gap)} (${money(then)}).${by.length > 1 ? ` ${by.map((r) => `${r.s}: ${money(r.now)} now, ${money(r.then)} then`).join('; ')}.` : ''}`,
    values: [usd('Worth now', now), usd('Difference', gap), usd('Sold for', then), ...(by.length > 1 ? by.map((r) => usd(`${r.s} now`, r.now)) : [])],
    steps: rows.map(({ t, now: v }) => `${line(t)}. Now ${qty(t.n)} × ${money(book.held(t.symbol).price)} = ${money(v)}`),
    notes: ['It leaves out what you did with the money since, and any dividends.', ...splitNote(rows.map((r) => r.t)), ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed,
  };
}

// ---- Purchases ---------------------------------------------------------------------------------

/** Each purchase by how far its price has moved since, best or worst first. Only for what is still held: the rest has no price here. */
export function buysRanked({ worst, sym = null, time }, book) {
  const all = onRecord(book, time, `your buys ${time.when}`).filter((a) => a.kind === 'buy').sort(newest);
  if (sym) unnamed(book, sym, all);
  const buys = all.filter((a) => !sym || a.symbol === sym);
  const of = sym ? ` of ${sym}` : '';
  if (!buys.length) return { headline: `You made no buy${of} ${time.when}.`, values: [num('Buys', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const gone = [...new Set(buys.filter((t) => !t.symbol || !(heldOrSay(book, t.symbol)?.price > 0)).map(nameOf))];
  // A buy that can't be compared could be the worst one, but not the best.
  const unsure = [];
  const usable = buys.filter((t) => t.symbol && book.held(t.symbol)?.price > 0).flatMap((t) => { try { return [inTodaysShares(book, t)]; } catch (e) { if (worst || !(e instanceof Decline)) throw e; unsure.push(e.message); return []; } });
  const rows = usable.map((t) => { const { price } = book.held(t.symbol); return { t, pct: (price / t.at - 1) * 100, gain: r2(t.n * price - t.amount), price }; }).sort((a, b) => (worst ? a.pct - b.pct : b.pct - a.pct));
  if (!rows.length && unsure.length) throw new Decline('not-in-data', unsure[0]);
  if (!rows.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(gone)} any more, so I don’t have a price to measure ${gone.length > 1 ? 'those buys' : 'that buy'} by.`);
  const [top] = rows;
  const money1 = rows.reduce((a, b) => ((worst ? b.gain < a.gain : b.gain > a.gain) ? b : a));
  const said = (r) => `${qty(r.t.shares)} ${r.t.symbol} bought on ${day(r.t.date)} at ${money(r.t.price ?? r.t.at)}`;
  return {
    about: top.t.symbol,
    headline: `Your ${worst ? 'worst' : 'best'} buy${of} ${time.when} by percent is the ${said(top)}: ${spct(top.pct)} to today’s ${money(top.price)}, ${signed(top.gain)} on those shares.${money1 !== top ? ` In dollars it’s the ${said(money1)}: ${signed(money1.gain)} (${spct(money1.pct)}).` : ''}`,
    values: [per('Since that buy', top.pct), usd('On those shares', top.gain), date('Bought', top.t.date), ...(money1 !== top ? [usd('Most in dollars', money1.gain)] : [])],
    steps: rows.map((r) => `${line(r.t)}: ${spct(r.pct)}, ${signed(r.gain)}`),
    notes: ['The price since each buy, whether or not you’ve sold some of those shares. Dividends aren’t in it.', ...(gone.length ? [`Buys of ${joinAnd(gone)} aren’t compared: you don’t hold ${gone.length > 1 ? 'them' : 'it'} now, so I have no price.`] : []), ...unsure, ...splitNote(rows.map((r) => r.t)), ...periodNotes(book, time)],
    source: historySource(book), assumed: !!time.assumed,
  };
}
const ranked = (q, book) => buysRanked({ worst: q.ask.end === 'worst', sym: q.syms[0]?.symbol, time: q.time ? periodOf(q, book) : onAll(book) }, book);

/** The last buy of a holding, with the average cost before and after it. */
function lastBuy(q, book) {
  const { symbol } = q.syms[0];
  if (!heldOrSay(book, q.syms[0])) throw new Decline('not-in-data', `You don’t hold ${symbol} now, so I don’t have an average cost for it.`);
  const trades = tradesOf(book, symbol);
  const t = trades.find((x) => x.kind === 'buy');
  if (!t) throw new Decline('not-in-data', `I don’t see a buy of ${symbol} in your History, ${readBack(book)}.`);
  const { before, after } = averageAround(book, symbol, trades, t);
  const now = costOf(book, symbol).averageCost;
  const steps = [`Average cost now: ${money(now)}`, ...list(trades.slice(0, trades.indexOf(t) + 1), (x) => `Undoing ${line(x)}`)];
  if (before.avg != null) steps.push(`(${qty(after.n)} × ${money(after.avg)} − ${money(t.amount)}) ÷ ${qty(before.n)} = ${money(before.avg)}`);
  return { symbol, t, before, after, now, base: { about: symbol, steps, notes: ['Worked back from the average cost Robinhood shows now. A sale doesn’t change it.', ...splitNote([t])], source: historySource(book) } };
}
const boughtAs = (t) => `${qty(t.shares)} at ${money(t.price ?? t.at)} on ${day(t.date)}`;

function averageBefore(q, book) {
  const { symbol, t, before, after, base } = lastBuy(q, book);
  if (before.avg == null) return { ...base, headline: `You held no ${symbol} before your last buy, ${boughtAs(t)}, so there was no average cost. After it, it was ${money(after.avg)}.`, values: [usd('Average cost after', after.avg)] };
  return { ...base, headline: `Your average cost for ${symbol} was ${money(before.avg)} before your last buy (${boughtAs(t)}). After it, it was ${money(after.avg)}.`, values: [usd('Average cost before', before.avg), usd('Average cost after', after.avg), num('Shares before', before.n)] };
}
function averageMoved(q, book) {
  const { symbol, t, before, after, base } = lastBuy(q, book);
  if (before.avg == null) return averageBefore(q, book);
  const d = r2(after.avg) - r2(before.avg);
  const p = (d / before.avg) * 100;
  return { ...base, headline: Math.abs(d) < 0.005 ? `Your last ${symbol} buy (${boughtAs(t)}) left your average cost at ${money(after.avg)}.` : `Your last ${symbol} buy (${boughtAs(t)}) ${d > 0 ? 'raised' : 'lowered'} your average cost by ${money(Math.abs(d))} (${pct(Math.abs(p))}), from ${money(before.avg)} to ${money(after.avg)}.`, values: [usd('Change', d), per('Change', p), usd('Average cost before', before.avg), usd('Average cost after', after.avg)] };
}
function buyAgainstAverage(q, book) {
  const { symbol } = q.syms[0];
  if (!heldOrSay(book, q.syms[0])) throw new Decline('not-in-data', `You don’t hold ${symbol} now, so I don’t have an average cost for it.`);
  const t = tradesOf(book, symbol).find((x) => x.kind === 'buy');
  if (!t) throw new Decline('not-in-data', `I don’t see a buy of ${symbol} in your History, ${readBack(book)}.`);
  ok(t);
  const { averageCost } = costOf(book, symbol);
  const gap = r2(t.at) - averageCost;
  const { price } = book.held(symbol);
  return {
    about: symbol,
    headline: `${Math.abs(gap) < 0.005 ? 'Neither' : (gap < 0) === (q.ask.side === 'below') ? 'Yes' : 'No'}: you last bought ${symbol} at ${money(t.at)} on ${day(t.date)}, ${Math.abs(gap) < 0.005 ? 'the same as' : `${money(Math.abs(gap))} (${pct(Math.abs(gap / averageCost) * 100)}) ${gap < 0 ? 'below' : 'above'}`} your average cost of ${money(averageCost)}. It’s at ${money(price)} now.`,
    values: [usd('Difference', gap), usd('Last buy', t.at), usd('Average cost', averageCost), usd('Price', price)], steps: [line(t), `${money(t.at)} − ${money(averageCost)} = ${signed(gap)}`], notes: ['Your average cost already has that buy in it.', ...splitNote([t])], source: historySource(book),
  };
}

export const BASIS = {
  'sale-gain': [(q) => (q.syms[0] ? `what you made on your last ${q.syms[0].symbol} sale` : 'what you made on your last sale'), saleGain],
  'sales-gain': [() => 'what you made on your sales, against your average cost then', salesGain],
  'sold-worth': [(q) => `what the ${q.syms[0]?.symbol ?? 'shares'} you sold would be worth now`, soldWorth],
  'buys-ranked': [(q) => `your ${q.ask.end} buy by how its price has moved since`, ranked],
  'average-before': [(q) => `your average cost for ${q.syms[0].symbol} before your last buy`, averageBefore],
  'average-moved': [(q) => `how your last ${q.syms[0].symbol} buy changed your average cost`, averageMoved],
  'buy-against-average': [(q) => `your last ${q.syms[0].symbol} buy against your average cost`, buyAgainstAverage],
};
