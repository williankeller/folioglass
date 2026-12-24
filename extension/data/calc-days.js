// Ask's calculations on the saved days: what something was worth on a date, highs
// and lows, best and worst days, streaks, and days above an amount.
// Pure functions; see calculator.js.

import { compare, splitsBetween } from './history.js';
import { calendar, shift } from './calc-time.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, date, day, needHome, heldOrSay, notHeld, Decline, periodText, recordTotal, daysApart,
  addsUp, r2,
} from './calc-kit.js';
import { saved, lows, spanOf, when, needWhole, YES_NO, oneOf, down, endOf, moveOver, whoseOf } from './calc-moves.js';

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

export function valueOn(q, book) {
  needHome(book);
  const t = q.time;
  const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
  const sym = q.syms[0]?.symbol;
  if (sym && !book.held(sym) && !book.records.some((r) => r.positions.some((p) => p.symbol === sym))) return notHeld(sym);
  if (sym) oneOf(book, sym);
  if (!book.records.length) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  const inside = book.records.filter((r) => r.readAt >= t.from && r.readAt <= t.to);
  const missing = 'I couldn’t read that in the snapshot from then.';
  if (!inside.length) {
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

export function highLow(q, book) {
  const a = needHome(book);
  const both = q.has('RANGED') || (q.has('PEAK', 'BIGGEST') && q.has('TROUGH', 'SMALLEST'));
  const rows = book.records.filter((r) => !q.time || (r.readAt >= q.time.from && r.readAt <= q.time.to)).map((r) => ({ at: r.readAt, v: r.accountValue ?? recordTotal(r) }));
  if (rows.length < 2) throw new Decline('not-in-data', 'I don’t have enough saved snapshots for that yet.');
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved snapshots only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const now = book.snap.accountValue ?? a.total;
  const one = (low) => {
    const best = rows.reduce((x, r) => ((low ? r.v < x.v : r.v > x.v) ? r : x));
    const diff = now - best.v;
    return {
      headline: `The ${low ? 'lowest' : 'highest'} value I’ve saved${q.time ? ` ${periodText(q.time)}` : ''} is ${money(best.v)}, on ${day(best.at)}. You’re ${Math.abs(diff) < 0.005 ? 'there now' : `${money(Math.abs(diff))} (${pct(Math.abs((diff / best.v) * 100))}) ${diff < 0 ? 'below' : 'above'} it now`}.`,
      values: [usd(low ? 'Low' : 'High', best.v), date('Date', best.at), usd(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff)), per(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff / best.v) * 100)],
      steps: [`Now: ${money(now)}`, `${money(now)} − ${money(best.v)} = ${signed(diff)}`],
    };
  };
  const parts = both ? [one(false), one(true)] : [one(q.has('TROUGH') || (q.has('SMALLEST') && !q.has('PEAK')))];
  const atIt = (/^\W*(am|is|are) .*\b(at|near)\b/i.test(q.text) || /^\W*is (this|it|that)\b/i.test(q.text)) && !both ? (parts[0].headline.includes('there now') ? 'Yes. ' : 'No. ') : '';
  return { headline: atIt + parts.map((p) => p.headline).join(' '), values: parts.flatMap((p) => p.values), steps: parts.flatMap((p) => p.steps), notes: [`My snapshots start ${day(book.records[0].readAt)}, so this can’t see an earlier high or low. Deposits count too.`], source: saved };
}

/** The highest or lowest price a holding had in the saved snapshots, in today's shares. */
export function priceHighLow(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  oneOf(book, symbol);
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
  if (rows.length < 2) throw new Decline('not-in-data', `I don’t have enough saved prices of ${symbol} for that yet.`);
  if (q.time && daysApart(q.time.from, rows[0].at) > Math.max(3, daysApart(q.time.from, q.time.to) * 0.1)) throw new Decline('not-in-data', `My saved prices of ${symbol} only start ${day(rows[0].at)}, so I can’t see all of that time.`, { historyStart: rows[0].at });
  const low = q.has('TROUGH', 'SMALLEST');
  const best = rows.reduce((x, r) => ((low ? r.v < x.v : r.v > x.v) ? r : x));
  // An all-time high is the market's, and the saved prices don't reach it.
  if (/\ball[- ]time\b|\bath\b|\brecord\b/i.test(q.text)) throw new Decline('not-in-data', `I don’t have ${symbol}’s all-time ${low ? 'low' : 'high'}, only the prices I saved. The ${low ? 'lowest' : 'highest'} since ${day(rows[0].at)} is ${money(best.v)}, on ${day(best.at)}.`);
  const diff = p.price - best.v;
  const there = Math.abs(diff) < 0.005;
  const yes = /^\W*(?:is|are)\b/i.test(q.text) && /\bat\b/i.test(q.text) ? (there ? 'Yes. ' : 'No. ') : '';
  return { headline: `${yes}The ${low ? 'lowest' : 'highest'} price of ${symbol} I’ve saved ${q.time ? periodText(q.time) : `since ${day(rows[0].at)}`} is ${money(best.v)}, on ${day(best.at)}. It’s ${there ? 'there now' : `at ${money(p.price)} now, ${money(Math.abs(diff))} (${pct(Math.abs((diff / best.v) * 100))}) ${diff < 0 ? 'below' : 'above'} that`}.`, values: [usd(low ? 'Low' : 'High', best.v), date('Date', best.at), usd('Price now', p.price), per(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff / best.v) * 100)], steps: [`${money(p.price)} − ${money(best.v)} = ${signed(diff)}`], notes: ['Only prices from when I read your account, about once a day: the real high or low can be further out.'], source: saved };
}

/** "Biggest one day loss": one day out of all of them, not the last one. */
export const oneDay = (q) => q.time?.rolling && q.time.unit === 'day' && q.time.n === 1 && /\b(one|1|single)[- ]day\b/i.test(q.text);

/** Whole days that can be compared: the last snapshot of each day against the last one of the day before. */
function dayMoves(q, book) {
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

export function countDays(q, book) {
  const { rows, note } = dayMoves(q, book);
  const sym = q.syms[0]?.symbol;
  const n = (s) => rows.filter((r) => Math.sign(r2(r.dollars)) === s).length;
  const [ups, downs] = [n(1), n(-1)];
  const lead = down(q) || (q.has('BADDAYS') && !q.has('GOODDAYS')) ? `${plural(downs, 'day')} down and ${ups} up` : `${plural(ups, 'day')} up and ${downs} down`;
  return { headline: `${sym ? `${sym} had` : 'You had'} ${lead}${q.time ? ` ${periodText(q.time)}` : ''}, of the ${rows.length} I can compare.`, values: [num('Days up', ups), num('Days down', downs), num('Days compared', rows.length)], steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)}`), notes: [note], source: saved };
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
  const side = /\b(losing|lost|down|red)\b/i.test(q.text) ? -1 : /\b(winning|up|green|gain\w*)\b/i.test(q.text) ? 1 : 0;
  const word = (s) => (s > 0 ? 'up' : 'down');
  const span = (r) => `${plural(r.n, 'day')} ${word(r.s)} in a row, ${day(r.from)} to ${day(r.to)}`;
  const base = { steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)}`), notes: [note], source: saved };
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

/** The last saved value of each day in a period, checked to reach its start. */
function dailyValues(q, book) {
  needHome(book);
  const byDay = new Map();
  for (const r of [...book.records].sort((a, b) => a.readAt - b.readAt)) if (!q.time || (r.readAt >= q.time.from && r.readAt <= q.time.to)) byDay.set(new Date(r.readAt).toDateString(), { at: r.readAt, v: r.accountValue ?? recordTotal(r) });
  const rows = [...byDay.values()];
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

export const CROSSED = /\b(cross|crossed|hit|reach|reached|pass|passed|surpass|surpassed|get to|got to|go over|went over|go above|went above|go below|went below|go under|went under|break|broke)\b/i;
/** Days above or below an amount: how many, the last one, whether there ever was one, or when it was first crossed. */
export function daysAbove(q, book) {
  const rows = dailyValues(q, book);
  const limit = q.nums[0].v;
  const under = q.has('UNDER') || /\b(below|under)\b/i.test(q.text);
  const hits = rows.filter((r) => (under ? r.v < limit : q.has('OVER') ? r.v > limit : r.v >= limit));
  const side = `${under ? 'under' : q.has('OVER') ? 'over' : 'at or over'} ${money(limit)}`;
  const base = { steps: hits.slice(-14).map((r) => `${day(r.at)}: ${money(r.v)}`), notes: [savedDays(rows)], source: saved };
  const span = q.time ? periodText(q.time) : `since ${day(rows[0].at)}, when my snapshots start`;
  const ends = rows.reduce((x, r) => ((under ? r.v < x.v : r.v > x.v) ? r : x));
  if (!hits.length) return { ...base, headline: `${YES_NO.test(q.text) ? 'No: y' : 'Y'}our account hasn’t been ${side} ${span}. Its ${under ? 'lowest' : 'highest'} was ${money(ends.v)}, on ${day(ends.at)}.`, values: [num('Days', 0), usd(under ? 'Lowest' : 'Highest', ends.v)] };
  if (q.has('HOWMANY')) return { ...base, headline: `Your account was ${side} on ${hits.length} of the ${rows.length} days I saved ${span}.`, values: [num('Days', hits.length), num('Days saved', rows.length)] };
  if (q.has('LAST')) {
    const r = hits.at(-1);
    return { ...base, headline: `The last day your account was ${side} was ${day(r.at)}: ${money(r.v)}.`, values: [date('Date', r.at), usd('Value', r.v)] };
  }
  if (YES_NO.test(q.text)) return { ...base, headline: `Yes: your account has been ${side} on ${hits.length} of the ${rows.length} days I saved ${span}. Its ${under ? 'lowest' : 'highest'} was ${money(ends.v)}, on ${day(ends.at)}.`, values: [num('Days', hits.length), usd(under ? 'Lowest' : 'Highest', ends.v), date('Date', ends.at)] };
  const [first] = hits;
  if (first === rows[0]) throw new Decline('not-in-data', `Your account was already ${side} on ${day(first.at)}, ${q.time ? 'the first day of that time I saved' : 'my first snapshot'}, so it crossed before I can see.`);
  return { ...base, headline: `The first saved day your account was ${side} was ${day(first.at)}: ${money(first.v)}. The day before that I saved ${money(rows[rows.indexOf(first) - 1].v)}.`, values: [date('Date', first.at), usd('Value', first.v)] };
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

/** The best or worst calendar week or month among those saved from start to end. */
export function bestWeek(q, book) {
  needHome(book);
  const unit = lows(q, 'PERIODS')[0].replace(/s$/, '').replace('yr', 'year');
  if (!book.records.length) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  if (book.analysis.state === 'uncovered') needWhole(null, book);
  const rows = [];
  let skipped = 0;
  const first = book.records[0].readAt;
  for (let [a, b] = calendar(book.now, unit); b >= first && rows.length < 400; [a, b] = calendar(shift(a, -1, 'day'), unit)) {
    if (q.time && (b < q.time.from || a > q.time.to)) continue;
    try { const m = moveOver(q, book, { kind: 'span', from: a, to: Math.min(b, book.now), unit, label: `the ${unit} of ${day(a)}` }); rows.push({ from: a, to: Math.min(b, book.now), open: b > book.now, ...m }); } catch (e) { if (!(e instanceof Decline)) throw e; if (a > first) skipped += 1; }
  }
  const have = rows.length ? ` All I have is ${joinAnd(rows.map((r) => `${day(r.from)} to ${day(r.to)}: ${signed(r.dollars)} (${spct(r.pct)})`))}.` : '';
  if (rows.length < 2) throw new Decline('not-in-data', `My snapshots start ${day(first)}, so I don’t have two whole ${unit}s to compare yet.${have}`);
  const one = (worst) => {
    const r = rows.reduce((x, y) => ((worst ? y.dollars < x.dollars : y.dollars > x.dollars) ? y : x));
    return { headline: `${q.syms.length || q.groups.length ? `The ${worst ? 'worst' : 'best'} ${unit} for ${whoseOf(q)}` : `Your ${worst ? 'worst' : 'best'} ${unit}`} was ${day(r.from)} to ${day(r.to)}${r.open ? ' (not over yet)' : ''}: ${signed(r.dollars)} (${spct(r.pct)}) from price moves.`, values: [usd('Price moves', r.dollars), per('Price moves', r.pct), date('From', r.from)] };
  };
  const end = endOf(q);
  const parts = end === 'both' ? [one(false), one(true)] : [one(end === 'worst')];
  return { headline: parts.map((p) => p.headline).join(' '), values: parts.flatMap((p) => p.values), steps: rows.map((r) => `${day(r.from)} to ${day(r.to)}: ${signed(r.dollars)} (${spct(r.pct)})`), notes: [`Of the ${rows.length} ${unit}s I have from start to end, since ${day(first)}.${skipped ? ` ${plural(skipped, unit)} had too few snapshots to count.` : ''}`], source: saved };
}
