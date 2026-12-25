// What prices did to an account between two snapshots, or today: the pieces
// Ask's calculations over time share. Pure functions; see calculator.js.

import { contributions } from './moves.js';
import { calendar, forChange, timeAt } from './calc-time.js';
import {
  money, signed, spct, joinAnd, usd, per, day, needHome, heldOrSay, Decline, changeOver, changeText, spanText, daysApart, addsUp, r2,
} from './calc-kit.js';

/** Over already. "Before my last buy" is a moment, not a time something happened in. */
export const past = (t) => !t.future && !t.today && !t.event?.before;
export const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
export const NAMED = { ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' };
export const saved = 'Snapshots Folioglass saved each time it read your home page';
export const source = (c) => `${saved} (${spanText(c)})`;
export const lows = (q, tag) => q.tokens.filter((t) => t.tag === tag).map((t) => t.low);
/** "A week ago" and "vs Dec 1" mean from then to now. A day on its own is that day. */
const sinceThen = (q) => q.time.kind === 'point' && (q.time.ago || q.has('THAN'));
/** "Lower than on Monday": from Monday's own value, not from the evening before it. */
const thatDay = (q) => (!q.time.ago && !q.time.yesterday && !q.time.edge && q.times.length === 1 ? { from: calendar(q.time.from, 'day')[1] + 1 } : {});
export const spanOf = (q, book) => forChange(sinceThen(q) ? { ...q.time, ...thatDay(q), to: book.now, label: `since ${q.time.label}`, ...(q.time.yesterday ? { close: true } : {}) } : q.time);
export const when = (q) => (sinceThen(q) && !q.time.ago ? `since ${q.time.label}` : changeText(q.time));

/** "Is up this month", but "was up last week". */
export const is = (c, many = false) => (c.now ? (many ? 'are' : 'is') : many ? 'were' : 'was');

/** Deposits and shares can't be told from gains when the snapshot's parts don't add up to the account. */
export function needWhole(c, book) {
  if (c && addsUp(c.base) && addsUp(c.end)) return;
  if (c && (c.end.cash == null || c.base.cash == null)) throw new Decline('missing', 'I couldn’t read your buying power in one of the snapshots, so the change in your account would be wrong.', { need: { home: true } });
  throw new Decline('not-in-data', `Your holdings and buying power don’t add up to your account value (${money(book.snap?.accountValue ?? 0)}), which happens with margin or something I can’t read. So I can’t say how the account as a whole changed.`);
}
export function needSure(c, sym = null) {
  const list = sym ? c.unsure.filter((s) => s === sym) : c.unsure;
  if (list.length) throw new Decline('not-in-data', `It looks like ${joinAnd(list)} split its shares in that time, but I can’t be sure how, so a gain or loss would be a guess.`);
}
export const YES_NO = /^\W*(?:(?:and|so|but|ok) )*(?:am|is|are|did|do|does|has|have|was|were)\b/i;
/** "Did I lose money" gets a No when the prices say otherwise. asked: 1 up, -1 down. */
export function yesNo(q, amount) {
  if (!YES_NO.test(q.text)) return '';
  if (lows(q, 'GAIN').some((w) => / or |\//.test(w))) return ''; // "am I up or down"
  const [up, down] = [q.has('GAIN', 'RISE'), q.has('LOSS', 'FALL')];
  if (up === down || r2(amount) === 0) return '';
  return (amount > 0) === up ? 'Yes. ' : 'No. ';
}

/** Price moves of a set of holdings, and the percent of what they were worth at the start. */
export function priceMove(holdings) {
  const before = holdings.reduce((n, h) => n + h.sharesBefore * (h.priceBefore ?? 0), 0);
  const dollars = holdings.reduce((n, h) => n + h.priceEffect, 0);
  return { before, dollars, pct: before > 0 ? (dollars / before) * 100 : null };
}

/** Today's changes, from a page read today, with a change for every holding. */
export function todayMoves(book) {
  needHome(book);
  if (daysApart(book.snap.readAt, book.now) > 0) throw new Decline('missing', `I last read your account on ${day(book.snap.readAt)}, so I don’t have today’s changes.`, { need: { home: true } });
  const bad = book.snap.positions.filter((p) => p.changePct == null || p.changePct <= -100).map((p) => p.symbol);
  if (bad.length) throw new Decline('missing', `Robinhood didn’t show a usable change today for ${joinAnd(bad)}.`, { need: { home: true } });
  return contributions(book.snap, { mode: 'today' }).items;
}
/** A stock and a coin can share a ticker: then it isn't clear which one is meant. */
export function oneOf(book, symbol) {
  if (new Set([...book.records, ...(book.snap ? [book.snap] : [])].flatMap((r) => r.positions.filter((p) => p.symbol === symbol).map((p) => p.kind))).size > 1) throw new Decline('unclear', `You hold two different things called ${symbol}, so I can’t tell which one you mean.`);
}

/** Each holding's price move over a period, or today: { symbol, kind, dollars, pct }. */
export function movesIn(q, book) {
  if (!q.time || q.time.today) return { items: todayMoves(book).map(({ symbol, kind, dollars, pct: p }) => ({ symbol, kind, dollars, pct: p })), when: 'today', now: true, extra: {} };
  const c = changeOver(book, spanOf(q, book));
  needSure(c);
  return { items: c.holdings.filter((h) => h.priceChangePct != null).map((h) => ({ symbol: h.symbol, kind: h.kind, dollars: h.priceEffect, pct: h.priceChangePct })), when: when(q), now: c.now, extra: { source: source(c), notes: c.notes } };
}
export const said = (i) => `${i.symbol} ${signed(i.dollars)} (${spct(i.pct)})`;
export const itemValues = (xs) => xs.flatMap((i) => [usd(i.symbol, i.dollars), per(i.symbol, i.pct)]);

export const down = (q) => q.has('LOSS', 'FALL', 'WORSTS');
export const up = (q) => q.has('GAIN', 'RISE', 'WINNERS');
/** Which end is asked for: 'best', 'worst', 'both', 'least up', 'least down', 'most' (either way) or 'still'. */
export function endOf(q) {
  const best = q.has('WINNERS') || lows(q, 'BIGGEST').includes('best');
  const worst = q.has('WORSTS') || lows(q, 'SMALLEST').includes('worst');
  if ((up(q) && down(q)) || (q.has('BIGGEST') && q.has('SMALLEST')) || (best && worst)) return 'both';
  if (q.has('SMALLEST')) {
    if (lows(q, 'SMALLEST').some((w) => /^(worst|bottom|lowest)$/.test(w))) return 'worst';
    return down(q) ? 'least down' : up(q) ? 'least up' : 'still';
  }
  if (down(q)) return 'worst';
  if (up(q)) return 'best';
  return lows(q, 'BIGGEST').some((w) => /^(best|top)$/.test(w)) ? 'best' : 'most';
}

export const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
export const periodName = (t) => (t.today ? 'today' : t.label);

/** What prices did in a period to the account, a holding or a group: { dollars, pct, items, notes, source? }. today: from the page itself. */
export function moveOver(q, book, time) {
  const sym = q.syms[0]?.symbol;
  const g = q.groups[0];
  if (sym) { if (!heldOrSay(book, sym)) throw new Decline('not-in-data', `You don’t hold ${sym}, so I don’t have its price change.`); oneOf(book, sym); }
  const mine = (i) => (sym ? i.symbol === sym : g ? i.kind === KIND[g] : true);
  if (time.today) {
    const items = todayMoves(book);
    const own = items.filter(mine);
    const before = own.reduce((n, i) => n + i.before, 0);
    const dollars = own.reduce((n, i) => n + i.dollars, 0);
    // Robinhood's own figure for the account, so every answer about today agrees.
    if (!sym && !g && book.snap.today) return { dollars: book.snap.today.amount, pct: book.snap.today.pct, items, notes: [] };
    return { dollars, pct: before ? (dollars / before) * 100 : null, items: own, notes: [] };
  }
  const c = changeOver(book, forChange(time));
  needSure(c, sym);
  const own = c.holdings.filter(mine);
  const m = priceMove(own);
  if (sym && own[0]?.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${sym} for all of that time, so I don’t have both prices.`);
  if (g && m.pct == null) throw new Decline('not-in-data', `You didn’t hold any ${NAMED[g]} at the start of that time, so there’s nothing to compare.`);
  if (!sym && !g && book.analysis.state === 'uncovered') needWhole(c, book);
  return { dollars: m.dollars, pct: sym || g ? m.pct : c.pricePct, items: own.filter((h) => h.priceChangePct != null).map((h) => ({ symbol: h.symbol, kind: h.kind, dollars: h.priceEffect, pct: h.priceChangePct })), notes: c.notes, source: source(c), change: sym || g ? null : c.change };
}
export const whoseOf = (q) => q.syms[0]?.symbol ?? (q.groups[0] ? `your ${NAMED[q.groups[0]]}` : 'your account');

export const rule = (words, now) => timeAt(words.split(' '), 0, now)?.time ?? null;
