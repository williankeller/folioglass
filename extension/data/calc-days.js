// Ask's calculations on the saved days: what something was worth on a date, highs
// and lows, best and worst days, streaks, and days above an amount.
// Pure functions; see calculator.js.

import { compare, splitsBetween } from './history.js';
import { calendar, shift } from './calc-time.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, date, day, needHome, heldOrSay, notHeld, Decline, periodText, recordTotal, daysApart,
  addsUp, r2, needActivity,
} from './calc-kit.js';
import { saved, lows, spanOf, when, needWhole, YES_NO, oneOf, down, endOf, cap, moveOver, whoseOf } from './calc-moves.js';

// ---- What something was worth on a day ------------------------------------------------------

/** What was asked for, in one snapshot: the account, its cash, or one holding. */
function reading(q, r, book) {
  const sym = q.syms[0]?.symbol;
  if (sym) {
    const was = r.positions.find((x) => x.symbol === sym);
    // After a split, "how many shares" and the price are in today's shares, like every other answer.
    const last = book.records.at(-1);
    const split = was && last !== r ? splitsBetween(r, last, book.records)[`${was.kind}:${sym}`] : null;
    if (split && !split.sure) throw new Decline('not-in-data', `It looks like ${sym} split its shares since then, but I can’t be sure how, so its price and shares then could mislead you.`);
    const p = split ? { ...was, quantity: was.quantity * split.factor, price: was.price / split.factor } : was;
    const note = split ? { note: `${sym} split its shares since then, so this is counted in today’s shares.` } : {};
    if (q.has('PRICE', 'CLOSE')) return p ? { ...note, text: `${sym} was at ${money(p.price)}`, short: money(p.price), values: [usd(`${sym} price`, p.price)] } : null;
    if (!p) return { text: `you held no ${sym}`, short: 'nothing', values: [usd(`${sym} value`, 0)] };
    const v = p.quantity * p.price;
    return { ...note, text: `your ${sym} was worth ${money(v)} (${qty(p.quantity)} at ${money(p.price)})`, short: `${money(v)} (${qty(p.quantity)} at ${money(p.price)})`, values: [usd(`${sym} value`, v), num('Shares', p.quantity), usd('Price', p.price)] };
  }
  if (q.has('CASH')) {
    if (!addsUp(r)) return null;
    return { text: `you had ${money(r.cash)} in cash`, short: money(r.cash), values: [usd('Cash', r.cash)] };
  }
  const v = r.accountValue ?? recordTotal(r);
  return { text: `your account was worth ${money(v)}`, short: money(v), values: [usd('Account value', v)] };
}

/** Shares held at a time: what you hold now, with every trade since undone. Null when the History page doesn't go back that far. */
function sharesAt(book, sym, t) {
  let items;
  try { items = needActivity(book, t, 'your trades'); } catch (e) { if (e instanceof Decline) return null; throw e; }
  const trades = items.filter((a) => a.kind === 'buy' || a.kind === 'sell');
  const since = trades.filter((a) => a.symbol === sym && a.date > t);
  if (since.some((a) => a.shares == null) || (!book.names[sym] && trades.some((a) => !a.symbol))) return null;
  const n = since.reduce((x, a) => x + (a.kind === 'buy' ? -a.shares : a.shares), book.held(sym)?.quantity ?? 0);
  return n < -1e-6 ? null : { n: Math.max(0, Number(n.toFixed(8))), since };
}
const NO_SPLIT = 'Worked back from what you hold now, undoing each buy and sale on your History page. A share split in between would change it.';
const undone = (since) => since.map((a) => `${day(a.date)} ${a.kind === 'buy' ? 'bought' : 'sold'} ${qty(a.shares)}`);

/** "How many shares did I have in March", before the snapshots start. Null when the trades don't reach that far. */
function sharesThen(book, sym, t) {
  const [a, b] = [sharesAt(book, sym, t.from - 1), sharesAt(book, sym, Math.min(t.to, book.now))];
  if (!a || !b) return null;
  const moves = a.since.filter((x) => !b.since.includes(x));
  return {
    headline: t.kind === 'point' || !moves.length ? `You had ${qty(b.n)} ${sym} ${periodText(t)}.` : `You had ${qty(a.n)} ${sym} at the start of that time and ${qty(b.n)} at the end: ${joinAnd(undone(moves))}.`,
    values: [num('Shares', b.n), ...(moves.length ? [num('Shares at the start', a.n)] : [])], steps: [`Now: ${qty(book.held(sym)?.quantity ?? 0)}`, ...undone(b.since)], notes: [NO_SPLIT], source: 'Your History page',
  };
}

/** "How much BTC did I have before my last buy". */
export function sharesBefore(q, book) {
  const { symbol } = q.syms[0];
  const { item } = q.time.event;
  const x = item.shares == null ? null : sharesAt(book, symbol, item.date - 1);
  if (!x) throw new Decline('not-in-data', `I can’t work out how many ${symbol} you had then: not every trade since is in the History I read.`);
  const now = book.held(symbol)?.quantity ?? 0;
  return {
    headline: `You had ${qty(x.n)} ${symbol} before you ${item.kind === 'buy' ? 'bought' : 'sold'} ${qty(item.shares)} on ${day(item.date)}${q.has('WORTH') && item.price > 0 ? `, worth ${money(x.n * item.price)} at the ${money(item.price)} of that trade` : ''}. You have ${qty(now)} now.`,
    values: [num('Shares before', x.n), num('Shares now', now), num('Traded', item.shares), ...(item.price > 0 ? [usd('Worth at that price', x.n * item.price)] : [])], steps: [`Now: ${qty(now)}`, ...undone(x.since)], notes: [NO_SPLIT], source: 'Your History page',
  };
}

export function valueOn(q, book) {
  needHome(book);
  const t = q.time;
  const sym = q.syms[0]?.symbol;
  if (sym && !book.held(sym) && !book.records.some((r) => r.positions.some((p) => p.symbol === sym))) return notHeld(sym);
  if (sym) oneOf(book, sym);
  // How many shares there were is in the History page, also without a snapshot.
  if (!book.records.length && sym && q.has('HOWMANY', 'SHARES') && !q.has('PRICE', 'WORTH')) { const then = sharesThen(book, sym, t); if (then) return then; }
  if (!book.records.length) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  const inside = book.records.filter((r) => r.readAt >= t.from && r.readAt <= t.to);
  const missing = 'I couldn’t read that in the snapshot from then.';
  if (!inside.length || (t.kind === 'span' && daysApart(t.from, inside[0].readAt) > Math.max(3, daysApart(t.from, t.to) * 0.1))) {
    const own = YES_NO.test(q.text) && q.has('HAVE');
    const then = sym && (own || q.has('HOWMANY', 'SHARES') || (t.edge && q.has('HAVE'))) && !q.has('PRICE', 'WORTH') ? sharesThen(book, sym, t) : null;
    if (then) return own ? { ...then, headline: `${then.values.some((v) => v.v > 0) ? 'Yes' : 'No'}: ${then.headline[0].toLowerCase()}${then.headline.slice(1)}` } : then;
  }
  if (!inside.length) {
    const [first] = book.records;
    // "At the start of November", days before the first snapshot: the first one is the nearest there is.
    if (t.edge && first.readAt > t.to && daysApart(t.to, first.readAt) <= 7 && !q.has('PRICE')) {
      const v = reading(q, first, book);
      if (v) return { headline: `My first snapshot is from ${day(first.readAt)}, ${plural(daysApart(t.from, first.readAt), 'day')} after ${day(t.from)}. Then, ${v.text}.`, values: v.values, steps: [`${day(first.readAt)}: ${v.short}`], notes: ['I save one each time you open Folioglass.'], source: saved };
    }
    const before = book.records.filter((r) => r.readAt < t.from).at(-1);
    const near = before && reading(q, before, book);
    throw new Decline('not-in-data', near ? `I didn’t save a snapshot ${periodText(t.kind === 'point' ? { ...t, label: day(t.from) } : t)}. In the closest one before it, on ${day(before.readAt)}, ${near.text}.` : `My saved snapshots only start ${day(book.records[0].readAt)}.`);
  }
  if (t.kind === 'point') {
    const r = inside.at(-1);
    const v = reading(q, r, book);
    if (!v) throw new Decline('not-in-data', missing);
    return { headline: `${cap(v.text)} on ${day(r.readAt)}.`, values: v.values, steps: [`Last snapshot saved that day, at ${new Date(r.readAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}: ${v.short}`], notes: [...(q.has('CLOSE') ? ['That’s the last price I saved that day, not the official closing price.'] : []), ...(v.note ? [v.note] : [])], source: saved };
  }
  // A week or a month has no single value: give its start and its end.
  const [a, b] = [inside[0], inside.at(-1)];
  if (daysApart(t.from, a.readAt) > Math.max(3, daysApart(t.from, t.to) * 0.1)) throw new Decline('not-in-data', `My saved snapshots for that time only start ${day(a.readAt)}.`);
  const [x, y] = [reading(q, a, book), reading(q, b, book)];
  if (!x || !y) throw new Decline('not-in-data', missing);
  const same = a === b || daysApart(a.readAt, b.readAt) === 0;
  return { headline: same ? `${cap(y.text)} on ${day(b.readAt)}, the only day I saved ${periodText(t)}.` : `${cap(x.text)} on ${day(a.readAt)} and ${y.short} on ${day(b.readAt)}.`, values: same ? y.values : [...y.values, ...x.values], steps: [`First snapshot ${periodText(t)}: ${day(a.readAt)}, ${x.short}`, `Last one: ${day(b.readAt)}, ${y.short}`], notes: [...(same ? [] : ['You asked about more than a day, so this is the start and the end of it.']), ...(x.note ?? y.note ? [x.note ?? y.note] : [])], source: saved };
}

// ---- Highs, lows and days ---------------------------------------------------------------------

export function highLow(asked, book) {
  const a = needHome(book);
  // "Did I hit a new high today": today is part of all the days, not the only one.
  const isNew = YES_NO.test(asked.text) && (!!asked.time?.today || /\b(?:hit|reach|reached|set|make|made|new)\b/i.test(asked.text));
  const q = isNew ? { ...asked, time: null, times: [] } : asked;
  const both = q.has('RANGED') || (q.has('PEAK', 'BIGGEST') && q.has('TROUGH', 'SMALLEST'));
  const rows = book.records.filter((r) => !q.time || (r.readAt >= q.time.from && r.readAt <= q.time.to)).map((r) => ({ at: r.readAt, v: r.accountValue ?? recordTotal(r) }));
  if (rows.length < 2) throw new Decline('not-in-data', 'I don’t have enough saved snapshots for that yet.');
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved snapshots only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const now = book.snap.accountValue ?? a.total;
  const one = (low) => {
    const best = rows.reduce((x, r) => ((low ? r.v < x.v : r.v > x.v) ? r : x));
    const diff = now - best.v;
    return {
      headline: `The ${low ? 'lowest' : 'highest'} value I’ve saved${q.time ? ` ${periodText(q.time)}` : ''} is ${money(best.v)}, on ${day(best.at)}${q.has('HOWLONG') ? `, ${plural(daysApart(best.at, book.now), 'day')} ago` : ''}. You’re ${Math.abs(diff) < 0.005 ? 'there now' : `${money(Math.abs(diff))} (${pct(Math.abs((diff / best.v) * 100))}) ${diff < 0 ? 'below' : 'above'} it now`}.`,
      values: [usd(low ? 'Low' : 'High', best.v), date('Date', best.at), ...(q.has('HOWLONG') ? [num('Days ago', daysApart(best.at, book.now))] : []), usd(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff)), per(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff / best.v) * 100)],
      steps: [`Now: ${money(now)}`, `${money(now)} − ${money(best.v)} = ${signed(diff)}`],
    };
  };
  const parts = both ? [one(false), one(true)] : [one(q.has('TROUGH') || (q.has('SMALLEST') && !q.has('PEAK')))];
  if (isNew && !both) {
    const best = parts[0].values.find((v) => v.unit === 'date').v;
    const hit = !asked.time ? daysApart(best, book.now) === 0 : best >= asked.time.from && best <= Math.max(asked.time.to, book.now);
    return { headline: `${hit ? 'Yes. ' : 'No. '}${parts[0].headline}`, values: parts[0].values, steps: parts[0].steps, notes: [`My snapshots start ${day(book.records[0].readAt)}, so this can’t see an earlier high or low. Deposits count too.`], source: saved };
  }
  const atIt = (/^\W*(am|is|are) .*\b(at|near)\b/i.test(q.text) || /^\W*is (this|it|that)\b/i.test(q.text)) && !both ? (parts[0].headline.includes('there now') ? 'Yes. ' : 'No. ') : '';
  return { headline: atIt + parts.map((p) => p.headline).join(' '), values: parts.flatMap((p) => p.values), steps: parts.flatMap((p) => p.steps), notes: [`My snapshots start ${day(book.records[0].readAt)}, so this can’t see an earlier high or low. Deposits count too.`], source: saved };
}

/** A holding's price in every snapshot of a period, in today's shares. */
function priceRows(q, book, symbol) {
  const last = book.records.at(-1);
  const rows = [];
  for (const r of book.records) {
    if (q.time && (r.readAt < q.time.from || r.readAt > q.time.to)) continue;
    const x = r.positions.find((y) => y.symbol === symbol);
    if (!x) continue;
    const split = r === last ? null : splitsBetween(r, last, book.records)[`${x.kind}:${symbol}`];
    if (split && !split.sure) throw new Decline('not-in-data', `It looks like ${symbol} split its shares, but I can’t be sure how, so its past prices could mislead you.`);
    rows.push({ at: r.readAt, v: x.price / (split?.factor ?? 1) });
  }
  return rows;
}

/** The highest or lowest price a holding had in the saved snapshots, in today's shares. */
export function priceHighLow(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  oneOf(book, symbol);
  const rows = priceRows(q, book, symbol);
  if (rows.length < 2) throw new Decline('not-in-data', `I don’t have enough saved prices of ${symbol} for that yet.`);
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved prices of ${symbol} only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  if (q.has('RANGED') || (q.has('PEAK', 'BIGGEST') && q.has('TROUGH', 'SMALLEST'))) {
    const [hi, lo] = [rows.reduce((x, r) => (r.v > x.v ? r : x)), rows.reduce((x, r) => (r.v < x.v ? r : x))];
    return { headline: `${symbol} ${q.time ? periodText(q.time) : `since ${day(rows[0].at)}`}: high ${money(hi.v)} on ${day(hi.at)}, low ${money(lo.v)} on ${day(lo.at)}. It’s at ${money(p.price)} now.`, values: [usd('High', hi.v), date('Date', hi.at), usd('Low', lo.v), date('Date of low', lo.at), usd('Price now', p.price)], steps: [`${money(hi.v)} − ${money(lo.v)} = ${money(hi.v - lo.v)}`], notes: ['Only prices from when I read your account, about once a day: the real high and low can be further out.'], source: saved };
  }
  const low = q.has('TROUGH', 'SMALLEST');
  const best = rows.reduce((x, r) => ((low ? r.v < x.v : r.v > x.v) ? r : x));
  // An all-time high is the market's, and the saved prices don't reach it.
  if (/\ball[- ]time\b|\bath\b|\brecord\b/i.test(q.text)) throw new Decline('not-in-data', `I don’t have ${symbol}’s all-time ${low ? 'low' : 'high'}, only the prices I saved. The ${low ? 'lowest' : 'highest'} since ${day(rows[0].at)} is ${money(best.v)}, on ${day(best.at)}.`);
  const diff = p.price - best.v;
  const there = Math.abs(diff) < 0.005;
  const yes = /^\W*(?:is|are)\b/i.test(q.text) && /\bat\b/i.test(q.text) ? (there ? 'Yes. ' : 'No. ') : '';
  return { headline: `${yes}The ${low ? 'lowest' : 'highest'} price of ${symbol} I’ve saved ${q.time ? periodText(q.time) : `since ${day(rows[0].at)}`} is ${money(best.v)}, on ${day(best.at)}. It’s ${there ? 'there now' : `at ${money(p.price)} now, ${money(Math.abs(diff))} (${pct(Math.abs((diff / best.v) * 100))}) ${diff < 0 ? 'below' : 'above'} that`}.`, values: [usd(low ? 'Low' : 'High', best.v), date('Date', best.at), usd('Price now', p.price), per(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff / best.v) * 100)], steps: [`${money(p.price)} − ${money(best.v)} = ${signed(diff)}`], notes: ['Only prices from when I read your account, about once a day: the real high or low can be further out.'], source: saved };
}

/** The biggest fall from a high to a later low, and how far below its high the account or a holding is now. */
export function drawdown(q, book) {
  needHome(book);
  const sym = q.syms[0]?.symbol ?? null;
  if (sym) { if (!heldOrSay(book, sym)) return notHeld(sym); oneOf(book, sym); }
  const rows = sym ? priceRows(q, book, sym) : dailyValues(q, book);
  if (rows.length < 2) throw new Decline('not-in-data', 'I don’t have enough saved snapshots for that yet.');
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved prices only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  let [top] = rows;
  let worst = { from: top, to: top, p: 0 };
  for (const r of rows) {
    if (r.v > top.v) top = r;
    const p = (r.v / top.v - 1) * 100;
    if (p < worst.p) worst = { from: top, to: r, p };
  }
  const end = rows.at(-1);
  const now = (end.v / top.v - 1) * 100;
  const who = sym ? `${sym}’s price` : 'your account';
  const span = q.time ? ` ${periodText(q.time)}` : ` since ${day(rows[0].at)}, when my snapshots start`;
  const big = worst.p < 0 ? `The biggest fall from a high${sym ? ` for ${sym}` : ''}${span} was ${pct(Math.abs(worst.p))} (${money(worst.from.v - worst.to.v)}): from ${money(worst.from.v)} on ${day(worst.from.at)} to ${money(worst.to.v)} on ${day(worst.to.at)}.` : `${cap(who)} never closed below an earlier day${span}.`;
  const cur = now < -0.005 ? `${cap(who)} ${!q.time || q.time.to >= book.now ? 'is now' : 'ended'} ${pct(Math.abs(now))} (${money(top.v - end.v)}) below its high of ${money(top.v)}, from ${day(top.at)}.` : `${cap(who)} ${!q.time || q.time.to >= book.now ? 'is at' : 'ended at'} its high${q.time ? ' of that time' : ''}, ${money(end.v)}.`;
  const nowFirst = !q.has('BIGGEST', 'SMALLEST') && /\bcurrent|\bam i\b|\bis\b|\bfrom (?:my |the |its )?(?:peak|high)|\bnow\b/i.test(q.text);
  const [a, b] = [[usd('Biggest fall', worst.from.v - worst.to.v), per('Biggest fall', Math.abs(worst.p)), date('From', worst.from.at), date('To', worst.to.at)], [usd('Below the high now', top.v - end.v), per('Below the high now', Math.abs(now))]];
  return { headline: nowFirst ? `${cur} ${big}` : `${big} ${cur}`, values: nowFirst ? [...b, ...a] : [...a, ...b], steps: [`${money(worst.to.v)} ÷ ${money(worst.from.v)} − 1 = ${spct(worst.p, 2)}`, `${money(end.v)} ÷ ${money(top.v)} − 1 = ${spct(now, 2)}`], notes: [`From one saved value a day${sym ? '' : '. Money you moved in or out counts too'}, so the real highs and lows can be further out.`], source: saved };
}

/** "Biggest one day loss": one day out of all of them, not the last one. */
export const oneDay = (q) => q.time?.rolling && q.time.unit === 'day' && q.time.n === 1 && /\b(one|1|single)[- ]day\b/i.test(q.text);

/** Whole days that can be compared: the last snapshot of each day against the last one of the day before. */
export function dayMoves(q, book) {
  needHome(book);
  const time = oneDay(q) ? null : q.time;
  const sym = q.syms[0]?.symbol;
  if (sym) oneOf(book, sym);
  const byDay = new Map();
  for (const r of [...book.records].sort((a, b) => a.readAt - b.readAt)) byDay.set(new Date(r.readAt).toDateString(), r);
  const days = [...byDay.values()];
  const rows = [];
  for (let i = 1; i < days.length; i++) {
    const [a, b] = [days[i - 1], days[i]];
    if (daysApart(a.readAt, b.readAt) !== 1 || (time && (b.readAt < time.from || b.readAt > time.to))) continue;
    const c = compare(a, b, book.records);
    if (c.holdings.some((h) => h.status === 'possible split' && (!sym || h.symbol === sym))) continue;
    const h = sym && c.holdings.find((x) => x.symbol === sym);
    if (sym ? h?.priceChangePct != null : c.totalBefore > 0) rows.push(sym ? { at: b.readAt, dollars: h.priceEffect, pct: h.priceChangePct } : { at: b.readAt, dollars: c.priceEffect, pct: (c.priceEffect / c.totalBefore) * 100 });
  }
  if (rows.length < 3) throw new Decline('not-in-data', 'I need snapshots from several days in a row for that. I save one each time you open Folioglass.');
  if (time && daysApart(time.from, rows[0].at) > Math.max(3, daysApart(time.from, time.to) * 0.1)) throw new Decline('not-in-data', `The days I can compare only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const open = daysApart(rows.at(-1).at, book.now) === 0;
  return { rows, note: `From ${plural(rows.length, 'day')} I can compare, ${day(rows[0].at)} to ${day(rows.at(-1).at)}: each day’s last snapshot against the day before. Price moves only, not deposits.${open ? ' Today isn’t over yet.' : ''}` };
}

export function bestDay(q, book) {
  const { rows, note } = dayMoves(q, book);
  const sym = q.syms[0]?.symbol;
  const end = endOf(q);
  const who = sym ? `for ${sym}` : 'in my saved snapshots';
  if (end === 'most') {
    const r = rows.reduce((x, y) => (Math.abs(y.dollars) > Math.abs(x.dollars) ? y : x));
    return { headline: `The biggest move in one day ${who}${q.time && !oneDay(q) ? ` ${periodText(q.time)}` : ''} was on ${day(r.at)}: ${signed(r.dollars)} (${spct(r.pct)}).`, values: [usd('Day’s price moves', r.dollars), per('Day’s price moves', r.pct), date('Date', r.at)], steps: rows.map((x) => `${day(x.at)}: ${signed(x.dollars)} (${spct(x.pct)})`), notes: [note], source: saved };
  }
  const one = (worst) => {
    const by = (k) => rows.reduce((x, r) => ((worst ? r[k] < x[k] : r[k] > x[k]) ? r : x));
    const [d, p] = [by('dollars'), by('pct')];
    if (worst ? d.dollars >= 0 : d.dollars <= 0) return { headline: `No day ${who} was ${worst ? 'down' : 'up'}.`, values: [] };
    const line = (r) => `${day(r.at)}: ${signed(r.dollars)} (${spct(r.pct)})`;
    return { headline: `Your ${worst ? 'worst' : 'best'} day ${who}${q.time && !oneDay(q) ? ` ${periodText(q.time)}` : ''} was ${line(d)}.${d === p ? '' : ` In percent it was ${line(p)}.`}`, values: [usd('Day’s price moves', d.dollars), per('Day’s price moves', d.pct), date('Date', d.at), ...(d === p ? [] : [per('In percent', p.pct), date('Date in percent', p.at)])] };
  };
  const parts = end === 'both' ? [one(false), one(true)] : [one(end === 'worst')];
  return { headline: parts.map((p) => p.headline).join(' '), values: parts.flatMap((p) => p.values), steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)} (${spct(r.pct)})`), notes: [note], source: saved };
}

/** The latest day that fits: "the last time I was down over 500". */
function lastHit(hits, what, rows, note) {
  const r = hits.at(-1);
  const base = { steps: rows.map((x) => `${day(x.at)}: ${signed(x.dollars)}`), notes: [note], source: saved };
  if (!r) return { ...base, headline: `There’s no day ${what} among the ${rows.length} I can compare.`, values: [num('Days', 0)] };
  return { ...base, headline: `The last day ${what} was ${day(r.at)}: ${signed(r.dollars)} (${spct(r.pct)}).`, values: [date('Date', r.at), usd('Day’s price moves', r.dollars), per('Day’s price moves', r.pct)] };
}

export function countDays(q, book) {
  const { rows, note } = dayMoves(q, book);
  const sym = q.syms[0]?.symbol;
  const [limit] = q.nums;
  if (limit) {
    // "How many days did I lose more than $500".
    const s = q.has('LOSS', 'FALL', 'BADDAYS') ? -1 : 1;
    const hits = rows.filter((r) => { const v = s * (limit.unit === 'pct' ? r.pct : r.dollars); return q.has('OVER') ? v > limit.v : v > 0 && v < limit.v; });
    const size = `${s < 0 ? 'down' : 'up'} ${q.has('OVER') ? 'more' : 'less'} than ${limit.unit === 'pct' ? `${limit.v}%` : money(limit.v)}`;
    if (q.has('LAST')) return lastHit(hits, `${sym ?? 'your account'} was ${size}`, rows, note);
    const yes = YES_NO.test(q.text) && !q.has('HOWMANY') ? (hits.length ? 'Yes: ' : 'No: ') : '';
    return { headline: `${yes}${sym ?? (yes ? 'your account' : 'Your account')} was ${size} on ${hits.length} of the ${rows.length} days I can compare${q.time ? ` ${periodText(q.time)}` : ''}${hits.length ? `: ${joinAnd(hits.slice(-10).map((r) => `${day(r.at)} (${signed(r.dollars)}, ${spct(r.pct)})`))}` : ''}.`, values: [num('Days', hits.length), num('Days compared', rows.length)], steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)}`), notes: [note], source: saved };
  }
  if (q.has('LAST') && q.has('BADDAYS', 'GOODDAYS') && !/\b(?:recent|recently|lately)\b/i.test(q.text)) { const s = q.has('BADDAYS') ? -1 : 1; return lastHit(rows.filter((r) => Math.sign(r2(r.dollars)) === s), `${sym ?? 'your account'} was ${s < 0 ? 'down' : 'up'}`, rows, note); }
  const n = (s) => rows.filter((r) => Math.sign(r2(r.dollars)) === s).length;
  const [ups, downs] = [n(1), n(-1)];
  const lows1 = q.has('BADDAYS', 'LOSS', 'FALL') && !q.has('GOODDAYS', 'GAIN', 'RISE');
  const both = q.has('BADDAYS', 'LOSS', 'FALL') && q.has('GOODDAYS', 'GAIN', 'RISE');
  // "Did I have more green days than red ones".
  const first = q.tokens.find((t) => ['BADDAYS', 'GOODDAYS', 'GAIN', 'LOSS', 'RISE', 'FALL'].includes(t.tag))?.tag;
  const more = both && YES_NO.test(q.text) && q.has('MORE', 'LESS') ? ((ups - downs) * (['BADDAYS', 'LOSS', 'FALL'].includes(first) ? -1 : 1) * (q.has('LESS') ? -1 : 1) > 0 ? 'Yes: ' : 'No: ') : '';
  // "Which days was I down": the days themselves.
  const side = rows.filter((r) => Math.sign(r2(r.dollars)) === (lows1 ? -1 : 1));
  const days = !both && !q.has('HOWMANY') && side.length ? ` ${lows1 ? 'Down' : 'Up'} on ${side.length > 12 ? `the latest of them, ${joinAnd(side.slice(-12).map((r) => day(r.at)))}` : joinAnd(side.map((r) => `${day(r.at)} (${signed(r.dollars)})`))}.` : '';
  const lead = down(q) || (q.has('BADDAYS') && !q.has('GOODDAYS')) ? `${plural(downs, 'day')} down and ${ups} up` : `${plural(ups, 'day')} up and ${downs} down`;
  return { headline: cap(`${more}${sym ? `${sym} had` : 'you had'} ${lead}${q.time ? ` ${periodText(q.time)}` : ''}, of the ${rows.length} I can compare${q.has('PCT', 'HOWOFTEN') ? `: ${lows1 ? 'down' : 'up'} on ${pct(((lows1 ? downs : ups) / rows.length) * 100)} of them` : ''}.${days}`), values: [num('Days up', ups), num('Days down', downs), num('Days compared', rows.length), ...(q.has('PCT', 'HOWOFTEN') ? [per('Share of days', ((lows1 ? downs : ups) / rows.length) * 100)] : [])], steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)}`), notes: [note], source: saved };
}

/** "Average daily gain", "how much do I make a day": the mean of the days (or weeks, or months) that can be compared. */
export function averageMove(q, book) {
  const unit = q.has('PERWEEK') ? 'week' : q.has('PERMONTH') ? 'month' : 'day';
  const got = unit === 'day' ? dayMoves(q, book) : periodMoves(q, book, unit);
  const only = q.has('GOODDAYS') ? 1 : q.has('BADDAYS') ? -1 : 0;
  const rows = unit === 'day' ? got.rows.filter((r) => !only || Math.sign(r2(r.dollars)) === only) : got.rows.filter((r) => !r.open);
  if (rows.length < 2) throw new Decline('not-in-data', `I don’t have two whole ${unit}s of snapshots to average yet.`);
  const mean = (f) => rows.reduce((n, r) => n + f(r), 0) / rows.length;
  const [d, p, size] = [mean((r) => r.dollars), mean((r) => r.pct), mean((r) => Math.abs(r.dollars))];
  const who = q.syms.length || q.groups.length ? `${cap(whoseOf(q))} moved` : 'You moved';
  return {
    headline: `${who} ${signed(d)} (${spct(p, 2)}) ${only ? `on ${only > 0 ? 'an up' : 'a down'} day` : `a ${unit}`} on average${q.time ? ` ${periodText(q.time)}` : ''}, from price moves on ${plural(rows.length, unit)}.${only ? '' : ` Up or down, a typical ${unit} is a move of ${money(size)}.`}`,
    values: [usd(`Average ${unit}`, d), per(`Average ${unit}`, p), usd('Average size', size), num(`${cap(unit)}s`, rows.length)], steps: [...rows.map((r) => `${day(r.at ?? r.from)}: ${signed(r.dollars)}`), `Added up and divided by ${rows.length} = ${signed(d)}`],
    notes: [got.note ?? `Whole ${unit}s from my snapshots. Price moves only, not deposits.`], source: saved,
  };
}

export function streak(q, book) {
  const { rows, note } = dayMoves(q, book);
  const sym = q.syms[0]?.symbol;
  const runs = [];
  for (const r of rows) {
    const s = Math.sign(r2(r.dollars));
    const run = runs.at(-1);
    if (run && run.s === s && daysApart(run.to, r.at) === 1) { run.n += 1; run.to = r.at; } else runs.push({ s, n: 1, from: r.at, to: r.at });
  }
  const longest = (s) => runs.filter((r) => r.s === s).reduce((a, b) => (b.n > (a?.n ?? 0) ? b : a), null);
  const side = /\b(losing|lost|lose|down|red|fell|fallen|dropped)\b/i.test(q.text) ? -1 : /\b(winning|up|green|gain\w*|made|make|rose|risen)\b/i.test(q.text) ? 1 : 0;
  const word = (s) => (s > 0 ? 'up' : 'down');
  const span = (r) => `${plural(r.n, 'day')} ${word(r.s)} in a row, ${day(r.from)} to ${day(r.to)}`;
  const base = { steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)}`), notes: [note], source: saved };
  // "Am I up 3 days in a row", "did I lose money 3 days in a row".
  const n = q.nums[0]?.v;
  if (n) {
    const run = runs.at(-1);
    const [s1, long] = [side || 1, longest(side || 1)];
    const past = /^\W*(?:did|were|was|have i ever|has it ever)\b/i.test(q.text) || q.has('EVER');
    const now = run.s === s1 && run.n >= n;
    const ok = now || (past && (long?.n ?? 0) >= n);
    const cur = run.s ? `${sym ?? 'Your account'} has been ${word(run.s)} ${run.n === 1 ? 'for one day' : `${run.n} days in a row`}, since ${day(run.from)}.` : 'Prices didn’t move on the last day I saved.';
    return { ...base, headline: `${YES_NO.test(q.text) ? (ok ? 'Yes. ' : 'No. ') : ''}${cur}${now ? '' : ` The longest run ${word(s1)} I’ve saved${long ? `: ${span(long)}` : ' is none'}.`}`, values: [num(`Days ${word(run.s || 1)} in a row`, run.n), ...(long ? [num(`Longest run ${word(s1)}`, long.n)] : [])] };
  }
  if (/\b(longest|most|biggest|best|worst)\b/i.test(q.text)) {
    const list = (side ? [side] : /\bworst\b/i.test(q.text) ? [-1] : [1, -1]).map(longest).filter(Boolean);
    if (!list.length) return { ...base, headline: `No day was ${word(side)}.`, values: [num('Days in a row', 0)] };
    return { ...base, headline: `The longest streak${sym ? ` for ${sym}` : ''} I’ve saved${list.length > 1 ? ' each way' : ''}: ${joinAnd(list.map(span))}.`, values: list.map((r) => num(`Days ${word(r.s)} in a row`, r.n)) };
  }
  if (daysApart(rows.at(-1).at, book.now) > 1) throw new Decline('not-in-data', `The last day I can compare is ${day(rows.at(-1).at)}, so I don’t know the streak now.`);
  const last = runs.at(-1);
  if (!last.s) return { ...base, headline: 'Prices didn’t move on the last day I saved, so there’s no streak now.', values: [num('Days in a row', 0)] };
  const right = !side || side === last.s;
  return { ...base, headline: `${right ? '' : `You’re not on a ${side < 0 ? 'losing' : 'winning'} streak. `}${sym ?? 'Your account'} has been ${word(last.s)} ${last.n === 1 ? 'for one day' : `${last.n} days in a row`}, since ${day(last.from)}.`, values: [num(`Days ${word(last.s)} in a row`, last.n)] };
}

/** "Today vs my worst day". */
export function againstDay(q, book) {
  const s = moveOver(q, book, q.time);
  const { time, times, ...rest } = q;
  const r = bestDay({ ...rest, time: null, times: [] }, book);
  return { ...r, headline: `Today is ${signed(s.dollars)} (${spct(s.pct)}). ${r.headline}`, values: [usd('Today', s.dollars), per('Today', s.pct), ...r.values] };
}

// ---- The account's value over many days -------------------------------------------------------

/** The last saved value of each day in a period. */
function valuesIn(q, book) {
  needHome(book);
  const byDay = new Map();
  for (const r of [...book.records].sort((a, b) => a.readAt - b.readAt)) if (!q.time || (r.readAt >= q.time.from && r.readAt <= q.time.to)) byDay.set(new Date(r.readAt).toDateString(), { at: r.readAt, v: r.accountValue ?? recordTotal(r) });
  return [...byDay.values()];
}
/** The same, checked to reach the start of the period. */
function dailyValues(q, book) {
  const rows = valuesIn(q, book);
  if (rows.length < 2) throw new Decline('not-in-data', `I don’t have enough saved snapshots for that. ${book.records.length ? `They start ${day(book.records[0].readAt)}.` : 'I save one each time you open Folioglass.'}`);
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved snapshots only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  return rows;
}
const savedDays = (rows) => `From the last snapshot of each of the ${plural(rows.length, 'day')} I saved, ${day(rows[0].at)} to ${day(rows.at(-1).at)}.`;

export function averageValue(q, book) {
  const rows = dailyValues(q, book);
  const avg = rows.reduce((n, r) => n + r.v, 0) / rows.length;
  return { headline: `Your account averaged ${money(avg)} ${q.time ? periodText(q.time) : `since ${day(rows[0].at)}`}, over the ${rows.length} days I saved.`, values: [usd('Average', avg), num('Days', rows.length)], steps: rows.map((r) => `${day(r.at)}: ${money(r.v)}`), notes: [savedDays(rows)], source: saved };
}

/** "Average NVDA price this month": over the days that were saved. */
export function averagePrice(q, book) {
  const { symbol } = q.syms[0];
  if (!heldOrSay(book, symbol)) return notHeld(symbol);
  oneOf(book, symbol);
  const rows = [...new Map(priceRows(q, book, symbol).map((r) => [new Date(r.at).toDateString(), r])).values()];
  if (rows.length < 2) throw new Decline('not-in-data', `I don’t have enough saved prices of ${symbol} for that yet.`);
  if (daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved prices of ${symbol} only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const avg = rows.reduce((n, r) => n + r.v, 0) / rows.length;
  return { headline: `${symbol} averaged ${money(avg)} ${periodText(q.time)}, over the last price of each of the ${rows.length} days I saved.`, values: [usd('Average price', avg), num('Days', rows.length)], steps: rows.map((r) => `${day(r.at)}: ${money(r.v)}`), notes: ['That’s its market price, not what you paid.'], source: saved };
}

export const CROSSED = /\b(cross|crossed|hit|reach|reached|pass|passed|surpass|surpassed|get to|got to|go over|went over|go above|went above|go below|went below|go under|went under|break|broke)\b/i;
/** Days above or below an amount: how many, the last one, whether there ever was one, or when it was first crossed. */
export function daysAbove(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  if (sym) { if (!heldOrSay(book, sym)) return notHeld(sym); oneOf(book, sym); }
  const yes = YES_NO.test(q.text) && !q.has('HOWMANY', 'LAST');
  // One day above it is enough for a yes, however much of the time was saved.
  const rows = sym || (yes && q.time) ? (sym ? priceRows(q, book, sym) : valuesIn(q, book)) : dailyValues(q, book);
  if (rows.length < 1) throw new Decline('not-in-data', `I didn’t save a snapshot ${periodText(q.time)}.${book.records.length ? ` They start ${day(book.records[0].readAt)}.` : ''}`);
  const late = q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1);
  const limit = q.nums[0].v;
  const under = q.has('UNDER') || /\b(below|under)\b/i.test(q.text);
  const hits = rows.filter((r) => (under ? r.v < limit : q.has('OVER') ? r.v > limit : r.v >= limit));
  const side = `${under ? 'under' : q.has('OVER') ? 'over' : 'at or over'} ${money(limit)}`;
  if (late && !(yes && hits.length)) throw new Decline('not-in-data', `My saved snapshots only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const base = { steps: hits.slice(-14).map((r) => `${day(r.at)}: ${money(r.v)}`), notes: [savedDays(rows)], source: saved };
  const who = sym ? `${sym}’s price` : 'your account';
  if (q.time?.kind === 'point') {
    const r = rows.at(-1);
    return { ...base, headline: `${hits.includes(r) ? 'Yes' : 'No'}: ${who} was ${money(r.v)} on ${day(r.at)}, ${r.v > limit ? 'over' : r.v < limit ? 'under' : 'exactly'} ${money(limit)}.`, values: [usd(sym ? 'Price' : 'Account value', r.v)] };
  }
  const span = q.time ? periodText(q.time) : `since ${day(rows[0].at)}, when my snapshots start`;
  const ends = rows.reduce((x, r) => ((under ? r.v < x.v : r.v > x.v) ? r : x));
  if (!hits.length) return { ...base, headline: `${YES_NO.test(q.text) ? 'No: ' : ''}${YES_NO.test(q.text) ? who : cap(who)} ${q.time && q.time.to < book.now ? 'wasn’t' : 'hasn’t been'} ${side} ${span}. Its ${under ? 'lowest' : 'highest'} was ${money(ends.v)}, on ${day(ends.at)}.`, values: [num('Days', 0), usd(under ? 'Lowest' : 'Highest', ends.v)] };
  if (q.has('HOWLONG')) {
    const last = rows.at(-1);
    if (!hits.includes(last)) return { ...base, headline: `${cap(who)} isn’t ${side} now: it’s at ${money(last.v)}. The last day it was: ${day(hits.at(-1).at)}.`, values: [num('Days', 0), date('Last day', hits.at(-1).at)] };
    let i = rows.length - 1;
    while (i > 0 && hits.includes(rows[i - 1])) i -= 1;
    const days = daysApart(rows[i].at, book.now);
    return { ...base, headline: `${cap(who)} has been ${side} since ${day(rows[i].at)}${i === 0 ? ', when my snapshots start' : ''}: ${plural(days, 'day')}.`, values: [num('Days', days), date('Since', rows[i].at)] };
  }
  if (q.has('HOWMANY')) return { ...base, headline: `${cap(who)} was ${side} on ${hits.length} of the ${rows.length} days I saved ${span}.`, values: [num('Days', hits.length), num('Days saved', rows.length)] };
  if (q.has('LAST')) {
    const r = hits.at(-1);
    return { ...base, headline: `The last day ${who} was ${side} was ${day(r.at)}: ${money(r.v)}.`, values: [date('Date', r.at), usd('Value', r.v)] };
  }
  if (YES_NO.test(q.text)) return { ...base, headline: `Yes: ${who} has been ${side} on ${hits.length} of the ${rows.length} days I saved ${span}. Its ${under ? 'lowest' : 'highest'} was ${money(ends.v)}, on ${day(ends.at)}.`, values: [num('Days', hits.length), usd(under ? 'Lowest' : 'Highest', ends.v), date('Date', ends.at)] };
  const [first] = hits;
  if (first === rows[0]) throw new Decline('not-in-data', `${cap(who)} was already ${side} on ${day(first.at)}, ${q.time ? 'the first day of that time I saved' : 'my first snapshot'}, so it crossed before I can see.`);
  return { ...base, headline: `The first saved day ${who} was ${side} was ${day(first.at)}: ${money(first.v)}. The day before that I saved ${money(rows[rows.indexOf(first) - 1].v)}.`, values: [date('Date', first.at), usd('Value', first.v)] };
}

/** "Last time I was this low". */
export function lastThis(q, book) {
  const all = dailyValues(q, book);
  const now = book.snap.accountValue ?? recordTotal(book.records.at(-1));
  const low = q.has('TROUGH', 'SMALLEST', 'LESS', 'UNDER');
  const rows = all.filter((r) => daysApart(r.at, book.now) > 0);
  const r = rows.filter((x) => (low ? x.v <= now : x.v >= now)).at(-1);
  const word = low ? 'low' : 'high';
  return { headline: r ? `Your account was last this ${word} on ${day(r.at)}: ${money(r.v)}, against ${money(now)} now.` : `Your account hasn’t been this ${word} (${money(now)}) since my snapshots start, on ${day(all[0].at)}.`, values: r ? [date('Date', r.at), usd('Value', r.v), usd('Now', now)] : [usd('Now', now)], steps: rows.slice(-10).map((x) => `${day(x.at)}: ${money(x.v)}`), notes: [`${savedDays(all)} Deposits count too.`], source: saved };
}

/** How far the account has to rise to be back at its high, or to make back a period's loss. */
export function backTo(q, book) {
  const a = needHome(book);
  const now = book.snap.accountValue ?? a.total;
  if (q.has('PEAK')) {
    const rows = dailyValues({ time: null }, book);
    const top = rows.reduce((x, r) => (r.v > x.v ? r : x));
    const gap = top.v - now;
    if (gap < 0.005) return { headline: `You’re at the highest value I’ve saved now: ${money(now)}.`, values: [usd('High', top.v)], steps: [], source: saved };
    return { headline: `Your account has to rise ${pct((gap / now) * 100, 2)} (${money(gap)}) to be back at the highest value I’ve saved: ${money(top.v)}, on ${day(top.at)}.`, values: [per('Rise needed', (gap / now) * 100), usd('Rise needed', gap), usd('High', top.v)], steps: [`${money(top.v)} − ${money(now)} = ${money(gap)}`, `${money(gap)} ÷ ${money(now)} = ${pct((gap / now) * 100, 2)}`], notes: [savedDays(rows)], source: saved };
  }
  const m = moveOver({ ...q, syms: [], groups: [] }, book, spanOf(q, book));
  const w = q.time.today ? 'today' : when(q);
  if (m.dollars >= 0) return { headline: `There’s nothing to make back: price moves made you ${money(m.dollars)} ${w}.`, values: [usd('Change', m.dollars)], steps: [], notes: m.notes };
  return { headline: `You’re down ${money(-m.dollars)} from price moves ${w}. To make that back, your account has to rise ${pct((-m.dollars / now) * 100, 2)} from here.`, values: [usd('To make back', -m.dollars), per('Rise needed', (-m.dollars / now) * 100)], steps: [`${money(-m.dollars)} ÷ ${money(now)} = ${pct((-m.dollars / now) * 100, 2)}`], notes: m.notes, ...(m.source ? { source: m.source } : {}) };
}

/** What prices did in each calendar week or month that was saved from start to end, newest first. */
function periodMoves(q, book, unit) {
  needHome(book);
  if (!book.records.length) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  if (book.analysis.state === 'uncovered') needWhole(null, book);
  const rows = [];
  let skipped = 0;
  const first = book.records[0].readAt;
  for (let [a, b] = calendar(book.now, unit); b >= first && rows.length < 400; [a, b] = calendar(shift(a, -1, 'day'), unit)) {
    if (q.time && (b < q.time.from || a > q.time.to)) continue;
    try { const m = moveOver(q, book, { kind: 'span', from: a, to: Math.min(b, book.now), unit, label: `the ${unit} of ${day(a)}` }); rows.push({ from: a, to: Math.min(b, book.now), open: b > book.now, ...m }); } catch (e) { if (!(e instanceof Decline)) throw e; if (a > first) skipped += 1; }
  }
  return { rows, skipped, first };
}

/** The best or worst calendar week or month among those saved from start to end. */
export function bestWeek(q, book) {
  const unit = lows(q, 'PERIODS')[0].replace(/s$/, '').replace('yr', 'year');
  const { rows, skipped, first } = periodMoves(q, book, unit);
  const have = rows.length ? ` All I have is ${joinAnd(rows.map((r) => `${day(r.from)} to ${day(r.to)}: ${signed(r.dollars)} (${spct(r.pct)})`))}.` : '';
  if (rows.length < 2) throw new Decline('not-in-data', `My snapshots start ${day(first)}, so I don’t have two whole ${unit}s to compare yet.${have}`);
  const one = (worst) => {
    const r = rows.reduce((x, y) => ((worst ? y.dollars < x.dollars : y.dollars > x.dollars) ? y : x));
    return { headline: `${q.syms.length || q.groups.length ? `The ${worst ? 'worst' : 'best'} ${unit} for ${whoseOf(q)}` : `Your ${worst ? 'worst' : 'best'} ${unit}`} was ${day(r.from)} to ${day(r.to)}${r.open ? ' (not over yet)' : ''}: ${signed(r.dollars)} (${spct(r.pct)}) from price moves.`, values: [usd('Price moves', r.dollars), per('Price moves', r.pct), date('From', r.from)] };
  };
  const end = endOf(q);
  const parts = end === 'both' ? [one(false), one(true)] : [one(end === 'worst')];
  // "Is this my worst week".
  const asked = q.text.match(/^\W*(?:is|was) (this|last)\b/i)?.[1].toLowerCase();
  if (asked && end !== 'both') { const r = rows.reduce((x, y) => ((end === 'worst' ? y.dollars < x.dollars : y.dollars > x.dollars) ? y : x)); parts[0].headline = `${r === rows[asked === 'this' ? 0 : 1] ? 'Yes. ' : 'No. '}${parts[0].headline}`; }
  return { headline: parts.map((p) => p.headline).join(' '), values: parts.flatMap((p) => p.values), steps: rows.map((r) => `${day(r.from)} to ${day(r.to)}: ${signed(r.dollars)} (${spct(r.pct)})`), notes: [`Of the ${rows.length} ${unit}s I have from start to end, since ${day(first)}.${skipped ? ` ${plural(skipped, unit)} had too few snapshots to count.` : ''}`], source: saved };
}

/** "Balance history", "NVDA price history": where it started and ended, its high and low, and the latest days. */
export function track(q, book) {
  needHome(book);
  const sym = q.syms[0]?.symbol ?? null;
  if (sym) { if (!heldOrSay(book, sym)) return notHeld(sym); oneOf(book, sym); }
  const byDay = new Map((sym ? priceRows(q, book, sym) : valuesIn(q, book)).map((r) => [new Date(r.at).toDateString(), r]));
  const rows = [...byDay.values()];
  if (rows.length < 2) throw new Decline('not-in-data', `I don’t have enough saved snapshots for that.${book.records.length ? ` They start ${day(book.records[0].readAt)}.` : ''}`);
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved snapshots only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const [a, b] = [rows[0], rows.at(-1)];
  const [hi, lo] = [rows.reduce((x, r) => (r.v > x.v ? r : x)), rows.reduce((x, r) => (r.v < x.v ? r : x))];
  return { headline: `${sym ? `${sym}’s price` : 'Your account'} went from ${money(a.v)} on ${day(a.at)} to ${money(b.v)} on ${day(b.at)} (${spct((b.v / a.v - 1) * 100)}). High ${money(hi.v)} on ${day(hi.at)}, low ${money(lo.v)} on ${day(lo.at)}. The latest days: ${rows.slice(-7).map((r) => `${day(r.at)} ${money(r.v)}`).join('; ')}.`, values: [usd('Start', a.v), usd('End', b.v), usd('High', hi.v), usd('Low', lo.v), ...rows.slice(-7).map((r) => usd(day(r.at), r.v))], steps: rows.map((r) => `${day(r.at)}: ${money(r.v)}`), notes: [sym ? 'The last price I saved each day.' : savedDays(rows)], source: saved };
}

/** "How many weeks have I been up". */
export function countWeeks(q, book) {
  const unit = lows(q, 'PERIODS')[0].replace(/s$/, '').replace('yr', 'year');
  const { rows, first } = periodMoves(q, book, unit);
  if (rows.length < 2) throw new Decline('not-in-data', `My snapshots start ${day(first)}, so I don’t have two whole ${unit}s to compare yet.`);
  const [ups, downs] = [rows.filter((r) => r2(r.dollars) > 0), rows.filter((r) => r2(r.dollars) < 0)];
  const lost = down(q);
  return { headline: `${q.syms.length || q.groups.length ? cap(whoseOf(q)) : 'You'} had ${lost ? `${plural(downs.length, unit)} down and ${ups.length} up` : `${plural(ups.length, unit)} up and ${downs.length} down`}, of the ${rows.length} I have from start to end since ${day(first)}${rows.some((r) => r.open) ? `, counting this ${unit} so far` : ''}.`, values: [num(`${cap(unit)}s up`, ups.length), num(`${cap(unit)}s down`, downs.length), num(`${cap(unit)}s`, rows.length)], steps: rows.map((r) => `${day(r.from)} to ${day(r.to)}: ${signed(r.dollars)} (${spct(r.pct)})`), notes: ['Price moves only, not deposits.'], source: saved };
}

/** "How far back does your history go". */
export function howFarBack(q, book) {
  const [first] = book.records;
  const read = book.details?.income?.reachedStart ? 'I read your History page back to the day you opened your account' : book.activitySince ? `I read your History page back to ${day(book.activitySince)}` : 'I haven’t read your History page yet';
  if (!first) return { headline: `I don’t have any saved snapshots yet. ${read}.`, values: [], steps: [] };
  return { headline: `My snapshots of your account start ${day(first.readAt)}, ${plural(daysApart(first.readAt, book.now), 'day')} ago. ${read}.`, values: [date('First snapshot', first.readAt), num('Days ago', daysApart(first.readAt, book.now)), ...(book.activitySince && !book.details.income.reachedStart ? [date('History page from', book.activitySince)] : [])], steps: [`${plural(book.records.length, 'snapshot')} saved`], notes: ['I save one each time you open Folioglass.'], source: saved };
}
