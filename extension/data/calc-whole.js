// The whole story of a holding or the account: gains with what was sold, the
// return over the saved days, another past, one part of the account some time
// ago, the days, weeks and months one by one, what a deposit went into. All in
// one plain wording each (see calc-asked.js). Where the History page or the
// saved days don't reach, it says from when. Pure functions; see calculator.js.

import { splitsBetween } from './history.js';
import { frequencyOf } from './dividends.js';
import { calendar, shift } from './calc-time.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, date, day, needHome, needDetails, needWhole, needActivity, costOf, heldOrSay, notHeld, Decline, r2, daysApart, addsUp, changeOver,
  recordOn, recordSince, wholeRecord, recordTotal, periodText, changeText, DAY_MS,
} from './calc-kit.js';
import { sum, list, newest, cap, tradeText, historySource, onRecord, onAll, periodOf, periodNotes, fromStart, monthName } from './calc-ledger.js';
import { account } from './calc-whatif.js';
import { rowsIn, sumOf } from './calc-returns.js';
import { everPaid } from './calc-dividends.js';
import { yieldNow, yieldSource } from './calc-yield.js';
import { saved, spanOf, needSure } from './calc-moves.js';
import { madeOnSym, salesGain } from './calc-basis.js';

const U = '(?:@u|@n)';
export const WHOLE = [
  // Gains with what was sold
  ['gain-with-sold', 'how much have i made on @s including the shares i sold( and (?:its )?dividends)?', ['divs']],
  ['gain-of-everything', 'how much have i made in total with sales dividends and interest'],
  ['dividends-of-gain', 'what percent of my gains? is from dividends'],
  ['better-with-dividends', 'which made me more with dividends included @s or @s'],
  ['sales-ranked', 'which of my sales(?: @t)? did (best|worst)', ['end']],
  // The return over the saved days
  ['return-rate', 'what is my (time|money|yearly)(?:[- ]weighted)? return(?: @t)?', ['kind']],
  ['all-in', 'how much would i have if my whole account had been in @s(?: @t)?'],
  ['deposits-in', 'how much would my deposits be worth if they had all gone into @s'],
  ['one-for-other', 'how much would i have if i had held @s instead of @s(?: @t)?'],
  // Then and now
  ['weight-then', 'what percent of my account was @s @t'],
  ['biggest-then', 'what (?:was|were) my (?:biggest holding|@n biggest holdings) @t'],
  ['values-then', 'how much was each holding worth @t and now'],
  ['first-over', `when did my account first go over ${U}`],
  ['cash-low', 'what was my (lowest|highest) cash(?: @t)?', ['end']],
  ['at-high', 'which holdings are at their highest price'],
  // One by one
  ['each-period', 'how much did my account make each (day|week|month)(?: @t)?', ['unit']],
  ['best-period', 'which (month|quarter) was my (best|worst)(?: @t)?', ['unit', 'end']],
  ['swings', 'which holding moves the (most|least) from day to day', ['end']],
  ['days-down', 'which holding was (down|up) on the most days(?: @t)?', ['side']],
  // Buys, deposits and how long
  ['held-longest', 'which holding have i held the longest'],
  ['bought-times', 'which holdings did i buy (only once|more than once)(?: @t)?', ['times']],
  ['deposit-use', `what did i do with (?:my|the) (?:(last|first|biggest) deposit|${U} deposit)`, ['which']],
  ['deposit-left', `how much of (?:my|the) (?:(last|first|biggest) deposit|${U} deposit) is left`, ['which']],
  ['deposits-spent', 'how much of what i deposited(?: @t)? did i spend on buys'],
  ['first-buys', 'what were my first @n buys(?: @t)?'],
  ['sold-out', 'which holdings did i sell completely(?: @t)?'],
  ['new-holdings', 'which holdings did i buy for the first time(?: @t)?'],
  ['gone-since', 'which holdings did i have @t that i no longer have'],
  ['gain-of-top', 'what percent of my gains? is from my top @n holdings'],
  // Dividends
  ['yield-on-cost-rank', 'which holding has the (highest|lowest) yield on cost', ['end']],
  ['ex-date', 'when is the ex dividend date of @s'],
  ['ex-dates', 'which ex dividend dates are coming up(?: @t)?'],
  ['pays-a-share', 'how many shares of @s do i need so (?:its|the|a) dividend buys (?:another share|@h)'],
  ['pays-back', 'how many years until the @s dividends pay back what i paid'],
  // The rest
  ['pending-money', 'do i have (?:a|any) pending (deposit|withdrawal|transfer)s?', ['what']],
  ['price-for-gain', `what price does @s need for me to make ${U} on it`],
  ['shares-in-all', 'how many shares do i have in all'],
  ['bonds', 'do i own any (bonds|gold)', ['what']],
];

const last = (book) => { const { snap } = book; const r = book.records.at(-1); return snap && (!r || r.readAt < snap.readAt) ? { readAt: snap.readAt, accountValue: snap.accountValue, cash: snap.buyingPower, positions: snap.positions } : r; };
/** A holding's price in a snapshot, in today's shares, or null. */
export function priceIn(book, r, symbol) {
  const p = r.positions.find((x) => x.symbol === symbol);
  if (!(p?.price > 0)) return null;
  const split = r === last(book) ? null : splitsBetween(r, last(book), book.records)[`${p.kind}:${symbol}`];
  if (split && !split.sure) throw new Decline('not-in-data', `It looks like ${symbol} split its shares in that time, but I can’t be sure how, so I’d rather not compare prices across it.`);
  return p.price / (split?.factor ?? 1);
}
const valueIn = (r) => r.accountValue ?? recordTotal(r);
const needRecords = (book) => { needHome(book); if (!book.records.length) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.'); return book.records; };
const verb = (v) => (v < 0 ? 'lost' : 'made');

// ---- Gains with what was sold -----------------------------------------------------------------------

function gainWithSold(q, book) {
  const [s] = q.syms; const { symbol } = s;
  const p = heldOrSay(book, s);
  const r = p ? costOf(book, symbol) : null;
  const now = r ? r2(p.value - r.averageCost * p.quantity) : 0;
  const any = onRecord(book, onAll(book), `your ${symbol} sales`).some((a) => a.kind === 'sell' && a.symbol === symbol);
  if (!p && !any) return notHeld(symbol);
  const sold = any ? madeOnSym(symbol, book) : null;
  const gone = sold ? sold.values[0].v : 0;
  const items = q.ask.divs ? everPaid(book, symbol) : [];
  const divs = sum(items);
  const all = r2(now + gone + divs);
  const parts = [...(p ? [`${signed(now)} on the ${qty(p.quantity)} you hold`] : []), ...(sold ? [`${signed(gone)} on what you sold`] : []), ...(q.ask.divs ? [divs ? `${money(divs)} in dividends I can see` : 'no dividends that I can see'] : [])];
  return {
    about: symbol, headline: `You ${verb(all)} ${money(Math.abs(all))} on ${symbol} in all: ${joinAnd(parts)}.${sold ? '' : ` I see no ${symbol} sale in your History, ${fromStart(book) ? 'which I read back to the start' : `which goes back to ${day(book.activitySince)}`}.`}`,
    values: [usd('In all', all), ...(p ? [usd('On what you hold', now)] : []), ...(sold ? [usd('On what you sold', gone)] : []), ...(q.ask.divs ? [usd('Dividends', divs)] : [])],
    steps: [...(p ? [`${money(p.value)} − ${qty(p.quantity)} × ${money(r.averageCost)} = ${signed(now)}`] : []), ...(sold?.steps ?? []), `${[now, ...(sold ? [gone] : []), ...(divs ? [divs] : [])].map(signed).join(' ')} = ${signed(all)}`],
    notes: [...(sold?.notes ?? []).filter((n) => !/dividends aren’t/.test(n)), ...(q.ask.divs ? [] : ['Its dividends aren’t in this.']), ...(fromStart(book) ? [] : ['Sales from before my History starts aren’t in it.'])], source: historySource(book),
  };
}
function gainOfEverything(q, book) {
  const now = sumOf(rowsIn(book), 'totalReturn');
  const time = onAll(book);
  const items = onRecord(book, time, 'your History');
  const sales = items.some((a) => a.kind === 'sell') ? salesGain({ time: null }, book) : null;
  const gone = sales ? sales.values[0].v : 0;
  const of = (k) => sum(items.filter((a) => a.kind === k));
  const [divs, interest, lending] = ['dividend', 'interest', 'lending'].map(of);
  const all = r2(now + gone + divs + interest + lending);
  return {
    headline: `${signed(all)} in all: ${signed(now)} on what you hold, ${sales ? `${signed(gone)} on what you sold` : 'nothing sold'}, ${money(divs)} in dividends, ${money(interest)} in interest${lending ? ` and ${money(lending)} from stock lending` : ''}.${fromStart(book) ? '' : ` Sales and income are ${time.when}, as far back as the History I read.`}`,
    values: [usd('In all', all), usd('On what you hold', now), usd('On what you sold', gone), usd('Dividends', divs), usd('Interest', interest), usd('Stock lending', lending)],
    steps: [`${[now, gone, divs, interest, lending].map(signed).join(' ')} = ${signed(all)}`], notes: [...(sales?.notes ?? []).filter((n) => !/^Dividends aren’t/.test(n))], source: historySource(book),
  };
}
function dividendsOfGain(q, book) {
  const now = sumOf(rowsIn(book), 'totalReturn');
  const divs = sum(rowsIn(book).flatMap((r) => everPaid(book, r.symbol)));
  const all = r2(now + divs);
  if (now < 0 || all <= 0) throw new Decline('not-in-data', `A share only makes sense of a gain: prices made you ${signed(now)} and dividends ${money(divs)}.`);
  return { headline: `${pct((divs / all) * 100)} of it: ${money(divs)} in dividends I can see, and ${money(now)} (${pct((now / all) * 100)}) from the price, ${money(all)} together on what you hold.`, values: [per('Dividends', (divs / all) * 100), usd('Dividends', divs), usd('From the price', now), usd('Together', all)], steps: [`${money(divs)} ÷ ${money(all)} = ${pct((divs / all) * 100, 2)}`], notes: fromStart(book) ? [] : ['Dividends paid before the first one I can see aren’t in it, so the real share may be higher.'], source: historySource(book) };
}
function betterWithDividends(q, book) {
  const rows = q.syms.map((s) => { const p = heldOrSay(book, s); if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I can’t compare the two.`); const r = costOf(book, s.symbol); const gain = r2(p.value - r.averageCost * p.quantity); const divs = sum(everPaid(book, s.symbol)); return { s: s.symbol, gain, divs, all: r2(gain + divs), p: ((gain + divs) / (r.averageCost * p.quantity)) * 100 }; });
  const [x, y] = [...rows].sort((a, b) => b.all - a.all);
  return { headline: `${x.s}: ${signed(x.all)} (${spct(x.p)}) with dividends, against ${signed(y.all)} (${spct(y.p)}) for ${y.s}.${x.p < y.p ? ` In percent ${y.s} did better.` : ''}`, values: rows.flatMap((r) => [usd(r.s, r.all), per(r.s, r.p)]), steps: rows.map((r) => `${r.s}: ${signed(r.gain)} from the price + ${money(r.divs)} in dividends = ${signed(r.all)}`), notes: ['On the shares you hold now, with the dividends I can see.'], source: historySource(book) };
}
function salesRanked(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book);
  const x = salesGain(q, book);
  const rows = x.sales ?? [];
  if (!rows.length) return x;
  const all = [...rows].sort((a, b) => (q.ask.end === 'best' ? b.gain - a.gain : a.gain - b.gain));
  const [m, ...rest] = all;
  return { headline: `Your ${q.ask.end} sale ${time.when}: ${tradeText(m.t).replace(/^sold/, 'you sold')} on ${day(m.t.date)}, ${m.gain < 0 ? 'a loss' : 'a gain'} of ${money(Math.abs(m.gain))} (${spct((m.gain / m.cost) * 100)}) against your average cost then.${rest.length ? ` The ${rest.length > 1 ? `other ${rest.length}` : 'other one'}: ${joinAnd(rest.slice(0, 5).map((r) => `${r.t.symbol} ${signed(r.gain)}`))}.` : ' It’s the only one I see.'}`, values: [usd('Gain', m.gain), usd('Sold for', m.t.amount), date('Sold', m.t.date)], steps: x.steps, notes: x.notes, source: x.source };
}

// ---- The return over the saved days ------------------------------------------------------------------

/** Deposits and withdrawals in a time, as signed amounts, oldest first. */
const flowsIn = (book, from, to) => needActivity(book, from, 'your deposits').filter((a) => ['deposit', 'withdrawal'].includes(a.kind) && a.date > from && a.date <= to).map((a) => ({ at: a.date, v: a.kind === 'deposit' ? a.amount : -a.amount })).sort((a, b) => a.at - b.at);
/** The saved days a return is measured over. */
function daysOf(q, book) {
  const all = needRecords(book).filter((r) => r.readAt < last(book).readAt).concat(last(book));
  const t = q.time;
  if (t?.future) throw new Decline('unclear', 'That time hasn’t come yet.');
  const rows = t ? (() => { const c = changeOver(book, spanOf(q, book)); return all.filter((r) => r.readAt >= c.base.readAt && r.readAt <= c.end.readAt); })() : all;
  if (rows.length < 2) throw new Decline('not-in-data', 'I need at least two saved days for that. I save one each time you open Folioglass.');
  return rows;
}
function returnRate(q, book) {
  const rows = daysOf(q, book);
  const [a, b] = [rows[0], rows.at(-1)];
  const flows = flowsIn(book, a.readAt, b.readAt);
  const [v0, v1] = [valueIn(a), valueIn(b)];
  const net = r2(flows.reduce((n, f) => n + f.v, 0));
  const days = daysApart(a.readAt, b.readAt);
  // Time-weighted: each stretch between two saved days on its own, so that money coming in doesn't count.
  let grown = 1;
  for (let i = 1; i < rows.length; i += 1) {
    const [x, y] = [rows[i - 1], rows[i]];
    const mine = flows.filter((f) => f.at > x.readAt && f.at <= y.readAt);
    const f = mine.reduce((n, m) => n + m.v, 0);
    const base = valueIn(x) + mine.reduce((n, m) => n + m.v * ((y.readAt - m.at) / (y.readAt - x.readAt)), 0);
    if (!(base > 0)) throw new Decline('not-in-data', 'Your account was at zero on one of the saved days, so a return over them has no meaning.');
    grown *= 1 + (valueIn(y) - valueIn(x) - f) / base;
  }
  const twr = (grown - 1) * 100;
  // Money-weighted: the one rate that turns the start and every deposit into the value at the end.
  const span = b.readAt - a.readAt;
  const ends = (r) => v0 * (1 + r) + flows.reduce((n, f) => n + f.v * (1 + r) ** ((b.readAt - f.at) / span), 0) - v1;
  let [lo, hi] = [-0.9999, 10];
  for (let i = 0; i < 200; i += 1) { const m = (lo + hi) / 2; if (ends(m) > 0) hi = m; else lo = m; }
  const mwr = lo * 100;
  const money1 = q.ask.kind === 'money';
  const [main, other] = money1 ? [mwr, twr] : [twr, mwr];
  const year = (p) => ((1 + p / 100) ** (365.25 / days) - 1) * 100;
  const long = days >= 365;
  const names = money1 ? ['Money-weighted', 'time-weighted'] : ['Time-weighted', 'money-weighted'];
  const gaps = rows.slice(1).some((r, i) => daysApart(rows[i].readAt, r.readAt) > 7 && flows.some((f) => f.at > rows[i].readAt && f.at <= r.readAt));
  return {
    headline: `${names[0]}, your return is ${spct(main, 2)} from ${day(a.readAt)} to ${day(b.readAt)}, the ${plural(days, 'day')} I have${long ? `: ${spct(year(main), 2)} a year` : ''}. ${cap(names[1])} it’s ${spct(other, 2)}${long ? ` (${spct(year(other), 2)} a year)` : ''}.${long ? '' : ' That’s too short to turn into a yearly rate: it would only blow up a few good or bad weeks.'}`,
    values: [per(names[0], main), per(cap(names[1]), other), ...(long ? [per('A year', year(main))] : []), num('Days', days), usd('Deposited, less withdrawn', net)],
    steps: [`${day(a.readAt)}: ${money(v0)}`, ...flows.map((f) => `${day(f.at)}: ${f.v < 0 ? 'withdrew' : 'deposited'} ${money(Math.abs(f.v))}`), `${day(b.readAt)}: ${money(v1)}`],
    notes: ['Time-weighted takes your deposits and withdrawals out; money-weighted counts how long each was in. Dividends and interest are in both.', ...(gaps ? ['On some days with a deposit nearby I saved nothing, so this is an estimate.'] : [])], source: `${saved}. ${historySource(book)}`,
  };
}

/** Money put into one holding at the prices saved on each day, against what it became. */
function pastIn(q, book, { symbol, from, mode }) {
  if (!heldOrSay(book, symbol)) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I haven’t saved its prices.`);
  const rows = from; const [a, b] = [rows[0], rows.at(-1)];
  const flows = flowsIn(book, a.readAt, b.readAt);
  const at = (t) => { const r = rows.find((x) => x.readAt >= t && priceIn(book, x, symbol)); if (!r || daysApart(t, r.readAt) > 3) throw new Decline('not-in-data', `I saved no ${symbol} price close to ${day(t)}, so I can’t say what that money would have bought.`); return priceIn(book, r, symbol); };
  const end = priceIn(book, b, symbol);
  const start = mode === 'all' ? [{ at: a.readAt, v: valueIn(a), p: at(a.readAt) }] : [];
  const puts = [...start, ...flows.map((f) => ({ ...f, p: at(f.at) }))];
  const shares = puts.reduce((n, x) => n + x.v / x.p, 0);
  return { a, b, puts, shares, end, then: r2(shares * end), put: r2(puts.reduce((n, x) => n + x.v, 0)) };
}
const NOT_IN = (s) => `From prices alone: the dividends ${s} paid in that time aren’t in it.`;
function allIn(q, book) {
  const { symbol } = q.syms[0];
  const rows = daysOf(q, book);
  const x = pastIn(q, book, { symbol, from: rows, mode: 'all' });
  const now = valueIn(x.b); const d = r2(x.then - now);
  return {
    about: symbol, headline: `You’d have ${money(x.then)}, ${Math.abs(d) < 0.005 ? 'the same as' : `${money(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than`} the ${money(now)} you have, if everything had been in ${symbol} since ${day(x.a.readAt)}${q.time ? '' : ', the first day I saved prices'}.`,
    values: [usd(`All in ${symbol}`, x.then), usd('Difference', d), usd('Your account', now)], steps: [...x.puts.map((p, i) => `${day(p.at)}: ${i ? (p.v < 0 ? 'withdrew' : 'deposited') : 'the account'} ${money(Math.abs(p.v))} ÷ ${money(p.p)} = ${qty(Number((p.v / p.p).toFixed(4)))} ${symbol}`), `${qty(Number(x.shares.toFixed(4)))} × ${money(x.end)} = ${money(x.then)}`],
    notes: ['Deposits and withdrawals since are counted on their day.', NOT_IN(symbol), ...(q.time ? [] : ['I have no prices from before, so I can’t say it for the time since you opened the account.'])], source: `${saved}. ${historySource(book)}`,
  };
}
function depositsIn(q, book) {
  const { symbol } = q.syms[0];
  const rows = daysOf({ time: null }, book);
  const x = pastIn(q, book, { symbol, from: rows, mode: 'deposits' });
  if (!x.puts.length) throw new Decline('not-in-data', `I only have ${symbol}’s price since ${day(x.a.readAt)}, and you deposited nothing since.`);
  const d = r2(x.then - x.put);
  const before = (book.activity ?? []).filter((a) => a.status === 'done' && a.kind === 'deposit' && a.date <= x.a.readAt).length;
  return {
    about: symbol, headline: `The ${money(x.put)} you put in since ${day(x.a.readAt)} would be worth ${money(x.then)} in ${symbol}: ${signed(d)}.${before ? ` I can’t say it for ${before > 1 ? `the ${before} deposits` : 'the deposit'} before that, because I have no ${symbol} price from then.` : ''}`,
    values: [usd(`In ${symbol}`, x.then), usd('Difference', d), usd('Put in', x.put)], steps: [...x.puts.map((p) => `${day(p.at)}: ${money(p.v)} ÷ ${money(p.p)} = ${qty(Number((p.v / p.p).toFixed(4)))} ${symbol}`), `${qty(Number(x.shares.toFixed(4)))} × ${money(x.end)} = ${money(x.then)}`], notes: [NOT_IN(symbol)], source: `${saved}. ${historySource(book)}`,
  };
}
function oneForOther(q, book) {
  const [to, from] = q.syms;
  for (const s of [to, from]) if (!heldOrSay(book, s)) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I haven’t saved its prices.`);
  const rows = daysOf(q, book); const [a, b] = [rows[0], rows.at(-1)];
  const [p0, p1] = [a, b].map((r) => priceIn(book, r, to.symbol)); const [f0, f1] = [a, b].map((r) => priceIn(book, r, from.symbol));
  if (!p0 || !p1 || !f0 || !f1) throw new Decline('not-in-data', `I haven’t saved both prices on ${day(a.readAt)}, so I can’t compare the two.`);
  const v = r2(heldOrSay(book, from).quantity * f0);
  const [alt, now] = [r2((v / p0) * p1), r2((v / f0) * f1)];
  const d = r2(alt - now);
  return { about: to.symbol, headline: `Your ${from.symbol} was worth ${money(v)} on ${day(a.readAt)}. In ${to.symbol} that would be ${money(alt)} now, ${d === 0 ? 'the same as' : `${money(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than`} the ${money(now)} it is.`, values: [usd(`In ${to.symbol}`, alt), usd('Difference', d), usd(from.symbol, now)], steps: [`${money(v)} ÷ ${money(p0)} × ${money(p1)} = ${money(alt)}`, `${money(v)} ÷ ${money(f0)} × ${money(f1)} = ${money(now)}`], notes: [...(q.time ? [] : [`I have prices since ${day(a.readAt)} only, so it can’t start from the day you bought.`]), `For the ${qty(heldOrSay(book, from).quantity)} ${from.symbol} you hold now, from prices alone.`], source: saved };
}

// ---- Then and now ------------------------------------------------------------------------------------

function weightThen(q, book) {
  const [s] = q.syms; const { symbol } = s;
  const p = heldOrSay(book, s);
  const r = wholeRecord(recordOn(book, q.time));
  const was = r.positions.find((x) => x.symbol === symbol);
  if (!p && !was) return notHeld(symbol);
  const { value } = account(book);
  const [w0, w1] = [was ? ((was.quantity * was.price) / valueIn(r)) * 100 : 0, p ? (p.value / value) * 100 : 0];
  const [n0, n1] = [was?.quantity ?? 0, p?.quantity ?? 0]; const d = w1 - w0;
  const [t0, t1] = [was?.price ?? null, p?.price ?? null];
  const why = t0 && t1 ? ` You had ${qty(n0)} at ${money(t0)} then, and ${n1 === n0 ? 'the same number' : qty(n1)} at ${money(t1)} now.` : '';
  return { about: symbol, headline: `${symbol} was ${pct(w0)} of your account on ${day(r.readAt)}, and it’s ${pct(w1)} now: ${Math.abs(d) < 0.05 ? 'about the same' : `${Math.abs(d).toFixed(1)} points ${d > 0 ? 'more' : 'less'}`}.${why}`, values: [per('Then', w0), per('Now', w1), num('Points', d)], steps: [...(was ? [`${day(r.readAt)}: ${money(was.quantity * was.price)} ÷ ${money(valueIn(r))} = ${pct(w0, 2)}`] : []), ...(p ? [`Now: ${money(p.value)} ÷ ${money(value)} = ${pct(w1, 2)}`] : [])], source: saved };
}
const worthIn = (r) => r.positions.map((p) => ({ s: p.symbol, v: r2(p.quantity * p.price) })).sort((a, b) => b.v - a.v);
function biggestThen(q, book) {
  const r = recordOn(book, q.time);
  const rows = worthIn(r); const n = Math.min(rows.length, Math.max(1, q.nums[0]?.v ?? 1));
  if (!rows.length) return { headline: `You held nothing on ${day(r.readAt)}.`, values: [num('Holdings', 0)], steps: [] };
  const now = [...needHome(book).positions].sort((a, b) => b.value - a.value);
  const share = (v) => pct((v / valueIn(r)) * 100);
  return { headline: `On ${day(r.readAt)}, ${n > 1 ? `your ${n} biggest were ${joinAnd(rows.slice(0, n).map((x) => `${x.s} ${money(x.v)} (${share(x.v)})`))}` : `your biggest holding was ${rows[0].s}: ${money(rows[0].v)}, ${share(rows[0].v)} of your account`}. ${n === 1 ? (now[0]?.symbol === rows[0].s ? `It still is, at ${money(now[0].value)}.` : `Now it’s ${now[0]?.symbol}, ${money(now[0]?.value ?? 0)}.`) : `Now they’re ${joinAnd(now.slice(0, n).map((p) => `${p.symbol} ${money(p.value)}`))}.`}`, values: rows.slice(0, n).map((x) => usd(x.s, x.v)), steps: rows.map((x) => `${x.s}: ${money(x.v)}`), source: saved };
}
function valuesThen(q, book) {
  const r = recordSince(book, q.time);
  const { positions } = needHome(book);
  const was = new Map(worthIn(r).map((x) => [x.s, x.v]));
  const rows = [...new Set([...positions.map((p) => p.symbol), ...was.keys()])].map((s) => ({ s, then: was.get(s) ?? 0, now: r2(positions.find((p) => p.symbol === s)?.value ?? 0) })).sort((a, b) => b.now - a.now);
  return { headline: `On ${day(r.readAt)} and now: ${rows.map((x) => `${x.s} ${money(x.then)} and ${money(x.now)} (${signed(x.now - x.then)})`).join('; ')}.`, values: rows.flatMap((x) => [usd(`${x.s} then`, x.then), usd(`${x.s} now`, x.now)]), steps: rows.map((x) => `${x.s}: ${money(x.now)} − ${money(x.then)} = ${signed(x.now - x.then)}`), notes: ['Buys and sales since count too, not only prices.'], source: saved };
}
function firstOver(q, book) {
  const goal = q.nums[0].v; const rows = needRecords(book).concat(last(book));
  const [first] = rows; const hit = rows.find((r) => valueIn(r) > goal);
  if (!hit) { const top = rows.reduce((a, b) => (valueIn(b) > valueIn(a) ? b : a)); return { headline: `It hasn’t been over ${money(goal)} since ${day(first.readAt)}, when my snapshots start. The highest was ${money(valueIn(top))}, on ${day(top.readAt)}.`, values: [usd('Highest', valueIn(top))], steps: [], source: saved }; }
  if (hit === first) return { headline: `Before ${day(first.readAt)}: at my first snapshot your account was already at ${money(valueIn(first))}, over ${money(goal)}. I can’t see the day itself.`, values: [date('Already over on', first.readAt), usd('Then', valueIn(first))], steps: [], source: saved };
  const prev = rows[rows.indexOf(hit) - 1];
  return { headline: `On ${day(hit.readAt)}: ${money(valueIn(hit))}, the first time I saved it over ${money(goal)}. The time before, on ${day(prev.readAt)}, it was ${money(valueIn(prev))}.`, values: [date('First over', hit.readAt), usd('Then', valueIn(hit))], steps: [], notes: [`Since ${day(first.readAt)}, when my snapshots start.`], source: saved };
}
function cashLow(q, book) {
  const rows = daysOf(q, book).filter(addsUp);
  if (!rows.length) throw new Decline('not-in-data', 'I couldn’t read your cash in the snapshots from then.');
  const low = q.ask.end === 'lowest';
  const x = rows.reduce((a, b) => ((low ? b.cash < a.cash : b.cash > a.cash) ? b : a));
  return { headline: `The ${q.ask.end} cash I saved ${q.time ? periodText(q.time) : `since ${day(rows[0].readAt)}`} is ${money(x.cash)}, on ${day(x.readAt)}. You have ${money(rows.at(-1).cash)} ${rows.at(-1) === last(book) ? 'now' : `on ${day(rows.at(-1).readAt)}`}.`, values: [usd(cap(q.ask.end), x.cash), date('On', x.readAt)], steps: [`From ${plural(rows.length, 'snapshot')}, ${day(rows[0].readAt)} to ${day(rows.at(-1).readAt)}`], source: saved };
}
function atHigh(q, book) {
  const { positions } = needHome(book); const rows = needRecords(book);
  const all = positions.map((p) => { const seen = rows.map((r) => priceIn(book, r, p.symbol)).filter(Boolean); const top = Math.max(p.price, ...seen); return { s: p.symbol, price: p.price, top, off: (p.price / top - 1) * 100 }; }).sort((a, b) => b.off - a.off);
  const at = all.filter((x) => x.off > -0.005); const near = all.filter((x) => !at.includes(x)).slice(0, 3);
  return { headline: `${at.length ? `${joinAnd(at.map((x) => x.s))} ${at.length > 1 ? 'are' : 'is'} at the highest price` : 'None of your holdings is at the highest price'} I’ve saved since ${day(rows[0].readAt)}.${near.length ? ` Closest ${at.length ? 'after that' : 'to it'}: ${joinAnd(near.map((x) => `${x.s} (${spct(x.off)} from ${money(x.top)})`))}.` : ''}`, values: [num('At their high', at.length), ...at.map((x) => usd(x.s, x.price)), ...near.map((x) => per(x.s, x.off))], steps: all.map((x) => `${x.s}: ${money(x.price)}, highest ${money(x.top)}`), notes: ['Prices when I saved them, not every price of the day, and nothing from before my first snapshot.'], source: saved };
}

// ---- One by one ---------------------------------------------------------------------------------------

/** What prices made in each day, week, month or quarter of a time, oldest first. */
export function periods(q, book, unit) {
  const [first] = needRecords(book); const end = last(book);
  const t = q.time;
  if (t?.future) throw new Decline('unclear', 'That time hasn’t come yet.');
  const from = t ? t.from : unit === 'day' ? shift(book.now, -6, 'day') : first.readAt;
  const to = Math.min(t?.to ?? book.now, book.now);
  const rows = []; let early = false;
  for (let [a, b] = calendar(from, unit); a <= to; [a, b] = calendar(b + 1, unit)) {
    const recs = book.records.filter((r) => r.readAt < end.readAt).concat(end);
    const base = recs.filter((r) => r.readAt < a).at(-1) ?? (first.readAt <= b && daysApart(first.readAt, b) > 0 ? first : null);
    const till = recs.filter((r) => r.readAt <= Math.min(b, book.now)).at(-1);
    if (!base) { early = true; continue; }
    if (!till || till === base || till.readAt < a) continue;
    let c; try { c = changeOver(book, { from: base.readAt, to: till.readAt, kind: 'span', label: 'then' }); } catch (e) { if (!(e instanceof Decline)) throw e; c = null; }
    if (!c || c.unsure.length) continue;
    const name = unit === 'day' ? day(a) : unit === 'week' ? `week of ${day(a)}` : unit === 'month' ? monthName(a) : `Q${Math.floor(new Date(a).getMonth() / 3) + 1} ${new Date(a).getFullYear()}`;
    const total = c.change?.amount ?? r2(valueIn(till) - valueIn(base));
    rows.push({ name, v: r2(c.priceEffect), pct: c.pricePct, days: daysApart(base.readAt, till.readAt), all: total, cut: b > book.now ? 'so far' : base === first && first.readAt >= a ? `from ${day(first.readAt)}` : null });
  }
  if (!rows.length) throw new Decline('not-in-data', `My saved snapshots only start ${day(first.readAt)}, so I can’t compare those ${unit}s.`, { historyStart: first.readAt });
  return { rows, early, first };
}
export const named = (r) => `${r.name}${r.cut ? ` (${r.cut})` : ''}`;
const FROM_PRICES = 'From price moves. Deposits, withdrawals and dividends aren’t in it.';
function eachPeriod(q, book) {
  const { unit } = q.ask; const { rows, early, first } = periods(q, book, unit);
  const shown = rows.slice(-31); const total = r2(shown.reduce((n, r) => n + r.v, 0));
  return { headline: `Price moves each ${unit}: ${shown.map((r) => `${named(r)} ${signed(r.v)}`).join(', ')}. That’s ${signed(total)} together.${early ? ` My snapshots start ${day(first.readAt)}, so nothing before that.` : ''}`, values: [usd('Together', total), ...shown.map((r) => usd(r.name, r.v))], steps: shown.map((r) => `${named(r)}: ${signed(r.v)} (${spct(r.pct)}). In all the account changed ${signed(r.all)}`), notes: [FROM_PRICES], source: saved };
}
function bestPeriod(q, book) {
  const { unit, end } = q.ask; const { rows, early, first } = periods(q, book, unit);
  if (rows.length < 2) throw new Decline('not-in-data', `My snapshots start ${day(first.readAt)}, so I don’t have two whole ${unit}s to compare yet. All I have is ${named(rows[0])}: ${signed(rows[0].v)} from price moves.`, { historyStart: first.readAt });
  const all = [...rows].sort((a, b) => (end === 'best' ? b.v - a.v : a.v - b.v)); const [x, ...rest] = all;
  return { headline: `${cap(named(x))}: ${signed(x.v)} (${spct(x.pct)}) from price moves. ${rest.slice(0, 5).map((r) => `${named(r)} ${signed(r.v)}`).join(', ')}.${early || first.readAt > calendar(book.now, 'year')[0] ? ` My snapshots start ${day(first.readAt)}, so I can’t see any ${unit} before that.` : ''}`, values: [usd(x.name, x.v), per(x.name, x.pct)], steps: rows.map((r) => `${named(r)}: ${signed(r.v)} (${spct(r.pct)})`), notes: [FROM_PRICES], source: saved };
}
/** Each holding's move from one saved day to the next: { s, moves: [percent] }. */
function dayMoves(book, time = null) {
  const byDay = new Map(); for (const r of needRecords(book).concat(last(book))) byDay.set(calendar(r.readAt, 'day')[0], r);
  const rows = [...byDay.values()].filter((r) => !time || (r.readAt >= time.from - DAY_MS && r.readAt <= time.to));
  return needHome(book).positions.map((p) => {
    const moves = [];
    for (let i = 1; i < rows.length; i += 1) {
      if (daysApart(rows[i - 1].readAt, rows[i].readAt) !== 1 || (time && rows[i].readAt < time.from)) continue;
      const [a, b] = [priceIn(book, rows[i - 1], p.symbol), priceIn(book, rows[i], p.symbol)];
      if (a && b) moves.push((b / a - 1) * 100);
    }
    return { s: p.symbol, moves };
  }).filter((x) => x.moves.length);
}
function swings(q, book) {
  const rows = dayMoves(book).filter((x) => x.moves.length >= 10).map((x) => ({ s: x.s, n: x.moves.length, avg: x.moves.reduce((n, m) => n + Math.abs(m), 0) / x.moves.length, top: x.moves.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) })).sort((a, b) => (q.ask.end === 'most' ? b.avg - a.avg : a.avg - b.avg));
  if (rows.length < 2) throw new Decline('not-in-data', 'I need at least ten days in a row with a saved price to compare how much holdings move.');
  const [x, ...rest] = rows;
  return { headline: `${x.s} moves the ${q.ask.end}: ${pct(x.avg, 2)} a day on average, up or down, over the ${x.n} days I can compare. Then ${joinAnd(rest.slice(0, 3).map((r) => `${r.s} ${pct(r.avg, 2)}`))}.`, values: rows.map((r) => per(r.s, r.avg)), steps: rows.map((r) => `${r.s}: ${pct(r.avg, 2)} a day, biggest move ${spct(r.top, 2)}`), notes: ['From the last price I saved each day, on days that follow each other.'], source: saved };
}
function daysDown(q, book) {
  const down = q.ask.side === 'down'; const time = q.time ?? null;
  const rows = dayMoves(book, time).map((x) => ({ s: x.s, all: x.moves.length, n: x.moves.filter((m) => (down ? m < 0 : m > 0)).length })).sort((a, b) => b.n - a.n);
  if (!rows.length) throw new Decline('not-in-data', `I didn’t save enough days ${time ? periodText(time) : ''} for that.`);
  const top = rows.filter((r) => r.n === rows[0].n); const rest = rows.filter((r) => r.n !== rows[0].n);
  return { headline: `${joinAnd(top.map((r) => r.s))} ${top.length > 1 ? 'were' : 'was'} ${q.ask.side} on the most days ${time ? periodText(time) : `since ${day(book.records[0].readAt)}`}: ${rows[0].n} of ${rows[0].all}.${rest.length ? ` Then ${joinAnd(rest.slice(0, 3).map((r) => `${r.s} ${r.n}`))}.` : ''}`, values: rows.map((r) => num(r.s, r.n)), steps: rows.map((r) => `${r.s}: ${r.n} of ${r.all} days`), notes: ['From the last price I saved each day.'], source: saved };
}

// ---- Buys, deposits and how long ------------------------------------------------------------------------

function heldLongest(q, book) {
  const { positions } = needHome(book);
  const items = onRecord(book, onAll(book), 'your buys').filter((a) => ['buy', 'sell'].includes(a.kind));
  const whole = fromStart(book); const start = book.activitySince;
  const rows = positions.map((p) => {
    const mine = items.filter((a) => a.symbol === p.symbol);
    const net = mine.reduce((n, a) => n + (a.kind === 'buy' ? 1 : -1) * (a.shares ?? 0), 0);
    // Out and in again: held since it was last bought from nothing.
    let n = p.quantity; let since = null;
    for (const a of [...mine].sort(newest)) { if (a.kind === 'buy') { n -= a.shares ?? 0; since = a.date; if (n < 1e-4) break; } else n += a.shares ?? 0; }
    return { s: p.symbol, before: !whole && p.quantity - net > 1e-4 && n >= 1e-4, since };
  });
  const before = rows.filter((r) => r.before || !r.since); const known = rows.filter((r) => !before.includes(r)).sort((a, b) => a.since - b.since);
  const base = { notes: whole ? [] : [`Your History page was read back to ${day(start)}. Anything before that I can’t see.`], source: historySource(book) };
  const line = (r) => `${r.s} since ${day(r.since)}`;
  if (!before.length) return { headline: `${known[0].s}: you’ve held it since ${day(known[0].since)}.${known.length > 1 ? ` Then ${joinAnd(known.slice(1, 4).map(line))}.` : ''}`, values: [date(known[0].s, known[0].since)], steps: known.map(line), ...base };
  if (whole) throw new Decline('not-in-data', `I see no buy of ${joinAnd(before.map((r) => r.s))} in your History, so I can’t tell how long you’ve had ${before.length > 1 ? 'them' : 'it'}.`);
  return { headline: before.length === 1 ? `${before[0].s}: you had it before ${day(start)}, where the History I read starts.${known.length ? ` Then ${joinAnd(known.slice(0, 3).map(line))}.` : ''}` : `I can’t tell which was first: you had ${before.length === rows.length ? `all ${rows.length}` : joinAnd(before.map((r) => r.s))} before ${day(start)}, where the History I read starts.${known.length ? ` You bought the others later: ${joinAnd(known.map(line))}.` : ''}`, values: [num('Held since before', before.length), date('History starts', start)], steps: known.map(line), ...base };
}
function boughtTimes(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book); const once = q.ask.times === 'only once';
  const items = onRecord(book, time, `your buys ${time.when}`).filter((a) => a.kind === 'buy');
  if (items.some((i) => !i.symbol)) throw new Decline('not-in-data', 'One of your buys names a company I can’t match to a ticker, so the list could be wrong.');
  const by = new Map(); for (const i of items) by.set(i.symbol, [...(by.get(i.symbol) ?? []), i]);
  const rows = [...by].filter(([, xs]) => (once ? xs.length === 1 : xs.length > 1)).sort((a, b) => b[1].length - a[1].length);
  return { headline: rows.length ? `You bought ${joinAnd(rows.map(([s, xs]) => `${s} (${once ? day(xs[0].date) : `${xs.length} times`})`))} ${once ? 'once' : 'more than once'} ${time.when}: ${rows.length} of the ${by.size} you bought.` : `You bought nothing ${once ? 'only once' : 'more than once'} ${time.when}.`, values: [num('Holdings', rows.length), ...rows.map(([s, xs]) => num(s, xs.length))], steps: items.sort(newest).map((t) => `${day(t.date)} ${tradeText(t)}`), notes: periodNotes(book, time), source: historySource(book) };
}
/** The deposit that is meant, and what was bought between it and the next one. */
function depositMeant(q, book) {
  const items = onRecord(book, onAll(book), 'your deposits');
  const all = items.filter((a) => a.kind === 'deposit').sort((a, b) => a.date - b.date);
  if (!all.length) throw new Decline('not-in-data', 'I don’t see a deposit in your History.');
  const { which } = q.ask; const v = q.nums[0]?.v;
  const same = which ? null : all.filter((d) => Math.abs(d.amount - v) < 0.005);
  if (same && !same.length) throw new Decline('not-in-data', `I don’t see a deposit of ${money(v)} in your History. Your last was ${money(all.at(-1).amount)}, on ${day(all.at(-1).date)}.`);
  const d = which === 'first' ? all[0] : which === 'biggest' ? all.reduce((a, b) => (b.amount > a.amount ? b : a)) : same ? same.at(-1) : all.at(-1);
  const next = all.find((x) => x.date > d.date) ?? null;
  const buys = items.filter((a) => a.kind === 'buy' && a.date >= d.date && (!next || a.date < next.date)).sort((a, b) => a.date - b.date);
  return { d, next, buys, spent: sum(buys), more: same && same.length > 1 ? same.length : 0 };
}
function depositUse(q, book) {
  const { d, next, buys, spent, more } = depositMeant(q, book);
  const left = Math.max(0, r2(d.amount - spent)); const { cash } = account(book);
  const from = next ? `Between the ${money(d.amount)} you deposited on ${day(d.date)} and the next one on ${day(next.date)}` : `Since the ${money(d.amount)} you deposited on ${day(d.date)}`;
  const priced = buys.length && buys.every((t) => t.shares > 0 && book.held(t.symbol)?.price > 0) ? r2(buys.reduce((n, t) => n + t.shares * book.held(t.symbol).price, 0)) : null;
  const what = `the ${money(d.amount)} you deposited on ${day(d.date)}`;
  const did = buys.length ? `${joinAnd(buys.map((t) => `${tradeText(t)} on ${day(t.date)}`))}` : null;
  const head = q.ask.id === 'deposit-left'
    ? `${money(left)} of ${what} didn’t go into a buy: you ${did ?? 'bought nothing'}${next ? `, before the next deposit on ${day(next.date)}` : ' since'}.`
    : `${from}, you ${did ?? 'bought nothing'}.${spent ? ` That’s ${money(spent)}${left ? `, ${money(left)} less than the deposit` : spent > d.amount ? `, ${money(spent - d.amount)} more than the deposit` : ', all of it'}.` : ''}${priced != null && buys.length ? ` What you bought is worth ${money(priced)} now, ${signed(priced - spent)}.` : ''}`;
  return { headline: head, values: q.ask.id === 'deposit-left' ? [usd('Left', left), usd('Deposit', d.amount), usd('Spent on buys', spent)] : [usd('Spent on buys', spent), usd('Deposit', d.amount), usd('Not spent', left), ...(priced != null && buys.length ? [usd('Worth now', priced), usd('Change', priced - spent)] : [])], steps: [`${day(d.date)} deposited ${money(d.amount)}`, ...buys.map((t) => `${day(t.date)} ${tradeText(t)}`)], notes: ['Money has no label: this is what you bought between that deposit and the next, whatever else was in your cash.', ...(cash == null ? [] : [`You have ${money(cash)} in cash now.`]), ...(more ? [`You made ${more} deposits of that amount. This is the last.`] : [])], source: historySource(book) };
}
function depositsSpent(q, book) {
  const time = periodOf(q, book); const items = onRecord(book, time, `your deposits and buys ${time.when}`);
  const [put, bought] = ['deposit', 'buy'].map((k) => sum(items.filter((a) => a.kind === k)));
  if (!put) return { headline: `You deposited nothing ${time.when}, and bought for ${money(bought)}.`, values: [usd('Deposits', 0), usd('Buys', bought)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const left = r2(put - bought);
  return { headline: `You deposited ${money(put)} ${time.when} and bought for ${money(bought)}: ${left > 0 ? `${money(left)} (${pct((left / put) * 100)}) of it wasn’t spent on buys` : left < 0 ? `${money(-left)} more than you deposited` : 'exactly as much'}.`, values: [usd('Buys', bought), usd('Deposits', put), usd('Difference', left)], steps: [`${money(put)} − ${money(bought)} = ${signed(left)}`], notes: ['Buys can also be paid from sales, dividends or cash you had already.', ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed };
}

/** The first buys on record, oldest first. */
function firstBuys(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book); const n = Math.max(1, Math.floor(q.nums[0].v));
  const rows = onRecord(book, time, `your buys ${time.when}`).filter((a) => a.kind === 'buy').sort((a, b) => a.date - b.date).slice(0, n);
  if (!rows.length) return { headline: `You bought nothing ${time.when}.`, values: [num('Buys', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  return { headline: `Your first ${rows.length > 1 ? `${rows.length} buys` : 'buy'} ${time.when}: ${rows.map((t) => `${day(t.date)} ${tradeText(t)}`).join('; ')}.`, values: [usd('Together', sum(rows)), ...rows.map((t) => usd(day(t.date), t.amount))], steps: rows.map((t) => `${day(t.date)} ${tradeText(t)}`), notes: periodNotes(book, time), source: historySource(book) };
}
const NO_NAME = 'One of those trades names a company I can’t match to a ticker, so the list could be wrong.';
function soldOut(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book); needHome(book);
  const items = onRecord(book, time, `your sales ${time.when}`).filter((a) => a.kind === 'sell');
  if (items.some((i) => !i.symbol)) throw new Decline('not-in-data', NO_NAME);
  const sold = [...new Set(items.map((i) => i.symbol))]; const gone = sold.filter((s) => !book.held(s)); const kept = sold.filter((s) => book.held(s));
  const got = (s) => sum(items.filter((i) => i.symbol === s));
  return { headline: `${gone.length ? `You sold ${joinAnd(gone.map((s) => `${s} (${money(got(s))})`))} ${time.when} and hold none now.` : `None ${time.when}.`}${kept.length ? ` You also sold some ${joinAnd(kept)}, and still hold the rest.` : ''}`, values: [num('Holdings', gone.length), ...gone.map((s) => usd(s, got(s)))], steps: items.sort(newest).map((t) => `${day(t.date)} ${tradeText(t)}`), notes: periodNotes(book, time), source: historySource(book) };
}
function newHoldings(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book); needHome(book);
  const all = onRecord(book, onAll(book), 'your trades').filter((a) => ['buy', 'sell'].includes(a.kind));
  if (all.some((i) => !i.symbol)) throw new Decline('not-in-data', NO_NAME);
  const bought = [...new Set(all.filter((a) => a.kind === 'buy' && a.date >= time.from && a.date <= time.to).map((a) => a.symbol))];
  // Shares you had before the first buy in that time: what you hold now, less every trade since.
  const rows = bought.map((s) => { const mine = all.filter((a) => a.symbol === s); const first = Math.min(...mine.filter((a) => a.kind === 'buy' && a.date >= time.from).map((a) => a.date)); if (mine.some((a) => a.date >= first && a.shares == null)) throw new Decline('not-in-data', `Your History doesn’t show the shares of every ${s} trade.`); return { s, first, had: (book.held(s)?.quantity ?? 0) - mine.filter((a) => a.date >= first).reduce((n, a) => n + (a.kind === 'buy' ? 1 : -1) * a.shares, 0), older: mine.some((a) => a.date < first) }; });
  const fresh = rows.filter((r) => r.had < 1e-4 && !r.older); const old = rows.filter((r) => !fresh.includes(r));
  return { headline: `${fresh.length ? `New ${time.when}: ${joinAnd(fresh.map((r) => `${r.s} (${day(r.first)})`))}.` : `You bought nothing new ${time.when}.`}${old.length ? ` You bought more of ${joinAnd(old.map((r) => r.s))}, which you already had.` : ''}`, values: [num('New holdings', fresh.length)], steps: rows.map((r) => `${r.s}: ${qty(Math.max(0, Number(r.had.toFixed(6))))} before ${day(r.first)}`), notes: ['A share split in between would change this.', ...periodNotes(book, time)], source: historySource(book) };
}
function goneSince(q, book) {
  const r = recordOn(book, q.time); const gone = r.positions.filter((p) => !book.held(p.symbol));
  return { headline: gone.length ? `On ${day(r.readAt)} you had ${joinAnd(gone.map((p) => `${qty(p.quantity)} ${p.symbol} (${money(p.quantity * p.price)})`))}, and none now.` : `None: you still have every one of the ${r.positions.length} holdings you had on ${day(r.readAt)}.`, values: [num('Holdings', gone.length)], steps: [`${day(r.readAt)}: ${joinAnd(r.positions.map((p) => p.symbol))}`], source: saved };
}
function gainOfTop(q, book) {
  const rows = [...rowsIn(book)].sort((a, b) => b.value - a.value); const all = sumOf(rows, 'totalReturn'); const top = rows.slice(0, Math.max(1, Math.floor(q.nums[0].v))); const v = r2(top.reduce((n, r) => n + r.totalReturn, 0));
  if (!(all > 0) || v < 0) throw new Decline('not-in-data', `A share only makes sense of a gain: those are at ${signed(v)}, and everything you hold is at ${signed(all)}.`);
  return { headline: `${pct((v / all) * 100)}: your ${top.length} biggest holdings made ${money(v)} of the ${money(all)} you’re up since you bought: ${joinAnd(top.map((r) => `${r.symbol} ${signed(r.totalReturn)}`))}.`, values: [per('Share', (v / all) * 100), usd('Together', v), usd('Total', all)], steps: [`${money(v)} ÷ ${money(all)} = ${pct((v / all) * 100, 2)}`], notes: ['Your biggest holdings by what they’re worth now.'] };
}

// ---- Dividends ---------------------------------------------------------------------------------------------

const exOf = (book, s) => { const h = book.holdings[s]; return h?.exDate ? { s, ex: h.exDate, pay: h.payDate ?? null } : null; };
const today = (book) => calendar(book.now, 'day')[0];
function exDate(q, book) {
  const [s] = q.syms; const { symbol } = s;
  const p = heldOrSay(book, s); if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I haven’t read its ex-dividend date.`);
  const d = needDetails(book, 'ex-dividend dates');
  const x = exOf(book, symbol);
  if (!x) throw new Decline('not-in-data', p.kind === 'crypto' || !(book.holdings[symbol]?.dividendYield > 0) ? `${symbol} pays no dividend, so it has no ex-dividend date.` : `Robinhood’s page showed no ex-dividend date for ${symbol} when I read it on ${day(d.readAt)}.`);
  const over = x.ex < today(book);
  return { about: symbol, headline: `${symbol}’s ${over ? 'last ex-dividend date I read was' : 'ex-dividend date is'} ${day(x.ex)}${over ? '' : daysApart(book.now, x.ex) ? `, in ${plural(daysApart(book.now, x.ex), 'day')}` : ', today'}.${x.pay ? ` ${x.pay < today(book) ? 'It paid' : 'It pays'} on ${day(x.pay)}.` : ''} ${over ? 'Robinhood doesn’t show the next one yet.' : 'Shares you hold before that day get the dividend.'}`, values: [date('Ex-dividend date', x.ex), ...(x.pay ? [date('Paid on', x.pay)] : [])], steps: [], source: `Your Robinhood pages, read ${day(d.readAt)}` };
}
function exDates(q, book) {
  const d = needDetails(book, 'ex-dividend dates'); const t = q.time;
  const [from, to] = t ? [t.from, t.calendarTo ?? t.to] : [today(book), Infinity];
  const all = needHome(book).positions.map((p) => exOf(book, p.symbol)).filter(Boolean).sort((a, b) => a.ex - b.ex);
  const rows = all.filter((x) => x.ex >= from && x.ex <= to);
  const none = needHome(book).positions.filter((p) => book.holdings[p.symbol]?.dividendYield > 0 && !exOf(book, p.symbol)).map((p) => p.symbol);
  if (!all.length) throw new Decline('not-in-data', `Robinhood’s pages showed no ex-dividend dates when I read them on ${day(d.readAt)}.`);
  const say = (x) => `${x.s} ${day(x.ex)}${x.pay ? ` (${x.pay < today(book) ? 'paid' : 'pays'} ${day(x.pay)})` : ''}`;
  return { headline: rows.length ? `Ex-dividend dates ${t ? periodText(t) : 'coming up'}: ${joinAnd(rows.map(say))}.` : `I see no ex-dividend date ${t ? periodText(t) : 'coming up'}.`, values: [num('Dates', rows.length), ...rows.map((x) => date(x.s, x.ex))], steps: all.map(say), notes: none.length ? [`Robinhood showed no date for ${joinAnd(none)}.`] : [], source: `Your Robinhood pages, read ${day(d.readAt)}` };
}
function yieldOnCostRank(q, book) {
  needDetails(book, 'your dividend yields');
  const rows = rowsIn(book).filter((r) => r.cost > 0 && book.holdings[r.symbol]?.dividendYield > 0).map((r) => ({ s: r.symbol, y: (r.value * book.holdings[r.symbol].dividendYield) / r.cost, now: book.holdings[r.symbol].dividendYield })).sort((a, b) => (q.ask.end === 'highest' ? b.y - a.y : a.y - b.y));
  if (!rows.length) return { headline: 'None of your holdings pays a dividend.', values: [per('Yield on cost', 0)], steps: [] };
  const [x, ...rest] = rows;
  return { headline: `${x.s}: ${pct(x.y, 2)} a year on what you paid, against ${pct(x.now, 2)} at today’s price.${rest.length ? ` Then ${joinAnd(rest.slice(0, 3).map((r) => `${r.s} ${pct(r.y, 2)}`))}.` : ''}`, values: rows.map((r) => per(r.s, r.y)), steps: rows.map((r) => `${r.s}: ${pct(r.y, 2)} on cost, ${pct(r.now, 2)} now`), notes: q.ask.end === 'lowest' ? ['Of the holdings that pay a dividend.'] : [], source: yieldSource(book) };
}
const perYear = (book, symbol) => { const f = frequencyOf(everPaid(book, symbol).map((x) => x.date)); if (!f) throw new Decline('not-in-data', `I haven’t seen enough dividends from ${symbol} to tell how often it pays.`); return Math.round(365 / f.days); };
function paysAShare(q, book) {
  const { symbol } = q.syms[0]; const { p, y } = yieldNow(book, q.syms[0]);
  if (!(y > 0)) return { headline: `${symbol} pays no dividend, so it never will.`, values: [num('Shares', 0)], steps: [] };
  const n = perYear(book, symbol); const each = (p.price * y) / 100 / n; const need = Math.ceil(p.price / each - 1e-9);
  const more = Math.max(0, need - p.quantity);
  return { about: symbol, headline: `About ${qty(need)} ${symbol}, worth ${money(need * p.price)}: each pays about ${money(each)} a time and costs ${money(p.price)}. You have ${qty(p.quantity)}${more ? `, so ${qty(Number(more.toFixed(4)))} more` : ', enough already'}.`, values: [num('Shares', need), num('More', more), usd('Worth', need * p.price)], steps: [`${money(p.price)} × ${pct(y, 2)} ÷ ${n} = ${money(each)} a share each time`, `${money(p.price)} ÷ ${each.toFixed(4)} = ${qty(need)}`], notes: ['An estimate: it assumes today’s price and yield.'], source: yieldSource(book) };
}
function paysBack(q, book) {
  const { symbol } = q.syms[0]; const { p, y } = yieldNow(book, q.syms[0]);
  if (!(y > 0)) return { headline: `${symbol} pays no dividend, so they never will.`, values: [usd('A year', 0)], steps: [] };
  const r = costOf(book, symbol); const cost = r2(r.averageCost * p.quantity); const year = r2((p.value * y) / 100); const got = sum(everPaid(book, symbol)); const left = Math.max(0, r2(cost - got));
  return { about: symbol, headline: `About ${(left / year).toFixed(1)} years more: your ${symbol} cost ${money(cost)}, has paid you ${money(got)} that I can see, and pays about ${money(year)} a year now.`, values: [num('Years', left / year), usd('A year', year), usd('Paid so far', got), usd('Cost', cost)], steps: [`(${money(cost)} − ${money(got)}) ÷ ${money(year)} = ${(left / year).toFixed(1)}`], notes: ['An estimate: it assumes today’s yield and price hold, and that you don’t reinvest.'], source: yieldSource(book) };
}

// ---- The rest ------------------------------------------------------------------------------------------------

function priceForGain(q, book) {
  const { symbol } = q.syms[0]; const p = heldOrSay(book, q.syms[0]); if (!p) return notHeld(symbol);
  const v = q.nums[0].v; const r = costOf(book, symbol); const at = r.averageCost + v / p.quantity; const move = (at / p.price - 1) * 100;
  return { about: symbol, headline: `${money(at)}${at <= p.price ? `, which it’s already past at ${money(p.price)}` : `, ${pct(move)} above today’s ${money(p.price)}`}: then your ${qty(p.quantity)} ${symbol} would be ${money(v)} over the ${money(r.averageCost)} a share you paid on average.`, values: [usd('Price', at), per('Move', move)], steps: [`${money(v)} ÷ ${qty(p.quantity)} = ${money(v / p.quantity)} a share`, `${money(r.averageCost)} + ${money(v / p.quantity)} = ${money(at)}`], notes: ['Before tax.'] };
}
function sharesInAll(q, book) {
  const { positions } = needHome(book); const mine = positions.filter((p) => p.kind !== 'crypto'); const coins = positions.filter((p) => p.kind === 'crypto');
  const n = mine.reduce((x, p) => x + p.quantity, 0);
  return { headline: `${qty(Number(n.toFixed(6)))} shares, across your ${plural(mine.length, 'stock and ETF', 'stocks and ETFs')}.${coins.length ? ` Plus ${joinAnd(coins.map((p) => `${qty(p.quantity)} ${p.symbol}`))}.` : ''}`, values: [num('Shares', n)], steps: mine.map((p) => `${p.symbol}: ${qty(p.quantity)}`) };
}
const FUNDS_OF = { bonds: ['BND', 'BNDX', 'AGG', 'TLT', 'IEF', 'SHY', 'SGOV', 'BIL'], gold: ['GLD', 'IAU'] };
/** Funds whose name I know to hold neither: every other fund is one I can't place. */
const SHARES_ONLY = new Set('VTI VOO SPY IVV SPLG QQQ QQQM SCHD SCHB SCHX SCHG SCHA SCHF VYM VIG VUG VTV VXUS VEA VWO VT VNQ VGT VHT ITOT IEFA IEMG IJH IJR IWM IWF IWD DIA RSP MDY JEPI JEPQ DGRO HDV NOBL XLK XLF XLE XLV XLY XLP XLI XLU XLB XLRE XLC SMH SOXX ARKK VOOG VONG'.split(' '));
function bonds(q, book) {
  const a = needHome(book); const { what } = q.ask;
  const rows = a.positions.filter((p) => FUNDS_OF[what].includes(p.symbol));
  const odd = a.positions.filter((p) => p.kind === 'etf' && !rows.includes(p) && !SHARES_ONLY.has(p.symbol) && !Object.values(FUNDS_OF).flat().includes(p.symbol)).map((p) => p.symbol);
  if (odd.length) throw new Decline('not-in-data', `I don’t know what ${joinAnd(odd)} hold${odd.length > 1 ? '' : 's'}, so I can’t say whether you own ${what}.${rows.length ? ` You do have ${joinAnd(rows.map((p) => p.symbol))}.` : ''}`);
  const v = r2(rows.reduce((n, p) => n + p.value, 0));
  const funds = a.positions.filter((p) => p.kind === 'etf').map((p) => p.symbol);
  return { headline: rows.length ? `Yes: ${joinAnd(rows.map((p) => `${p.symbol} ${money(p.value)}`))}, ${pct((v / a.total) * 100)} of your account.` : `No ${what === 'bonds' ? 'bond' : 'gold'} funds among your holdings.${funds.length ? ` Your ${funds.length > 1 ? 'ETFs hold' : 'ETF holds'} stocks: ${joinAnd(funds)}.` : ''}`, values: [usd(cap(what), v)], steps: [], notes: ['By what I know of each fund’s name. A single bond wouldn’t be on the page I read.'] };
}

/** Money on its way, as the History page listed it. */
function pendingMoney(q, book) {
  const d = needDetails(book, 'your History page'); const { what } = q.ask;
  const kinds = what === 'transfer' ? ['deposit', 'withdrawal'] : [what];
  const rows = (book.activity ?? []).filter((a) => /^pending$/i.test(a.status ?? '') && kinds.includes(a.kind));
  return { headline: rows.length ? `Yes, pending when I read your History on ${day(d.readAt)}: ${joinAnd(rows.map((a) => `${a.kind} of ${money(a.amount)}${a.date ? ` from ${day(a.date)}` : ''}`))}.` : `No: your History listed no pending ${what} when I read it on ${day(d.readAt)}.`, values: [num('Pending', rows.length), ...rows.map((a) => usd(cap(a.kind), a.amount))], steps: [], source: historySource(book) };
}

const span = (q) => (q.time ? changeText(q.time) : 'since my first snapshot');
const sym = (q) => q.syms[0]?.symbol;
export const WHOLE_ANSWERS = {
  'gain-with-sold': [(q) => `your gain on ${sym(q)}, with what you sold${q.ask.divs ? ' and its dividends' : ''}`, gainWithSold],
  'gain-of-everything': [() => 'your gain on everything, with sales, dividends and interest', gainOfEverything],
  'dividends-of-gain': [() => 'the part of your gain that is dividends', dividendsOfGain],
  'better-with-dividends': [(q) => `${q.syms.map((s) => s.symbol).join(' or ')}, dividends included`, betterWithDividends],
  'sales-ranked': [(q) => `your ${q.ask.end} sale`, salesRanked],
  'return-rate': [(q) => `your ${q.ask.kind === 'yearly' ? 'return per year' : `${q.ask.kind}-weighted return`} ${span(q)}`, returnRate],
  'all-in': [(q) => `your account, all in ${sym(q)} ${span(q)}`, allIn],
  'deposits-in': [(q) => `your deposits, all in ${sym(q)}`, depositsIn],
  'one-for-other': [(q) => `${sym(q)} in place of your ${q.syms[1].symbol} ${span(q)}`, oneForOther],
  'weight-then': [(q) => `${sym(q)}’s part of your account ${periodText(q.time)} and now`, weightThen],
  'biggest-then': [(q) => `your biggest holdings ${periodText(q.time)}`, biggestThen],
  'values-then': [(q) => `each holding ${periodText(q.time)} and now`, valuesThen],
  'first-over': [(q) => `the first day your account was over ${money(q.nums[0].v)}`, firstOver],
  'cash-low': [(q) => `your ${q.ask.end} cash ${span(q)}`, cashLow],
  'at-high': [() => 'holdings at their highest saved price', atHigh],
  'each-period': [(q) => `price moves each ${q.ask.unit} ${q.time ? periodText(q.time) : ''}`.trim(), eachPeriod],
  'best-period': [(q) => `your ${q.ask.end} ${q.ask.unit}`, bestPeriod],
  swings: [(q) => `the holding that moves the ${q.ask.end} a day`, swings],
  'days-down': [(q) => `the holding ${q.ask.side} on the most days`, daysDown],
  'held-longest': [() => 'the holding you’ve had the longest', heldLongest],
  'bought-times': [(q) => `holdings you bought ${q.ask.times}`, boughtTimes],
  'deposit-use': [() => 'what you bought after a deposit', depositUse],
  'deposit-left': [() => 'what is left of a deposit', depositUse],
  'deposits-spent': [() => 'deposits against buys', depositsSpent],
  'first-buys': [() => 'your first buys on record', firstBuys],
  'sold-out': [() => 'holdings you sold all of', soldOut],
  'new-holdings': [() => 'holdings you didn’t have before', newHoldings],
  'gone-since': [(q) => `what you held ${periodText(q.time)} and don’t now`, goneSince],
  'gain-of-top': [(q) => `the part of your gain from your top ${qty(q.nums[0].v)}`, gainOfTop],
  'yield-on-cost-rank': [(q) => `the ${q.ask.end} yield on cost`, yieldOnCostRank],
  'ex-date': [(q) => `the ex-dividend date of ${sym(q)}`, exDate],
  'ex-dates': [() => 'coming ex-dividend dates', exDates],
  'pays-a-share': [(q) => `the ${sym(q)} it takes for a dividend to buy one more`, paysAShare],
  'pays-back': [(q) => `the years until ${sym(q)}’s dividends cover its cost`, paysBack],
  'price-for-gain': [(q) => `the ${sym(q)} price for a gain of ${money(q.nums[0].v)}`, priceForGain],
  'pending-money': [(q) => `a pending ${q.ask.what}`, pendingMoney],
  'shares-in-all': [() => 'all your shares added up', sharesInAll],
  bonds: [(q) => `whether you own ${q.ask.what}`, bonds],
};
