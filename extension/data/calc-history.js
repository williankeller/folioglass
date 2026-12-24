// Ask's calculations over time, from saved snapshots (and Robinhood's own chart
// periods when they were read): change, highs and lows, movers, days, and how
// you did against a broad fund. Deposits and trades are never counted as gains.
// Pure functions; see calculator.js.

import { compare, splitsBetween } from './history.js';
import { contributions, BROAD_FUNDS } from './moves.js';
import { calendar, forChange, shift, timeAt } from './calc-time.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, upDown, usd, per, num, date, day, needHome, needDetails, needActivity, needAllReturns, heldOrSay, notHeld,
  Decline, changeOver, changeText, periodText, spanText, recordTotal, chartPeriod, daysApart, addsUp, r2, DAY_MS as DAY,
} from './calc-kit.js';

const past = (t) => !t.future && !t.today;
const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
const NAMED = { ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto' };
const saved = 'Snapshots Folioglass saved each time it read your home page';
const source = (c) => `${saved} (${spanText(c)})`;
const lows = (q, tag) => q.tokens.filter((t) => t.tag === tag).map((t) => t.low);
/** "A week ago" and "vs Dec 1" mean from then to now. A day on its own is that day. */
const sinceThen = (q) => q.time.kind === 'point' && (q.time.ago || q.has('THAN'));
const spanOf = (q, book) => forChange(sinceThen(q) ? { ...q.time, to: book.now, label: `since ${q.time.label}`, ...(q.time.yesterday ? { close: true } : {}) } : q.time);
const when = (q) => (sinceThen(q) ? `since ${q.time.label}` : changeText(q.time));

/** "Is up this month", but "was up last week". */
const is = (c, many = false) => (c.now ? (many ? 'are' : 'is') : many ? 'were' : 'was');

/** Deposits and shares can't be told from gains when the snapshot's parts don't add up to the account. */
function needWhole(c, book) {
  if (c && addsUp(c.base) && addsUp(c.end)) return;
  if (c && (c.end.cash == null || c.base.cash == null)) throw new Decline('missing', 'I couldn’t read your buying power in one of the snapshots, so the change in your account would be wrong.', { need: { home: true } });
  throw new Decline('not-in-data', `Your holdings and buying power don’t add up to your account value (${money(book.snap?.accountValue ?? 0)}), which happens with margin or something I can’t read. So I can’t say how the account as a whole changed.`);
}
function needSure(c, sym = null) {
  const list = sym ? c.unsure.filter((s) => s === sym) : c.unsure;
  if (list.length) throw new Decline('not-in-data', `It looks like ${joinAnd(list)} split its shares in that time, but I can’t be sure how, so a gain or loss would be a guess.`);
}
const YES_NO = /^\W*(?:(?:and|so|but|ok) )*(?:am|is|are|did|do|does|has|have|was|were)\b/i;
/** "Did I lose money" gets a No when the prices say otherwise. asked: 1 up, -1 down. */
function yesNo(q, amount) {
  if (!YES_NO.test(q.text)) return '';
  if (lows(q, 'GAIN').some((w) => / or |\//.test(w))) return ''; // "am I up or down"
  const [up, down] = [q.has('GAIN', 'RISE'), q.has('LOSS', 'FALL')];
  if (up === down || r2(amount) === 0) return '';
  return (amount > 0) === up ? 'Yes. ' : 'No. ';
}

// ---- The whole account ------------------------------------------------------------------

function accountChange(q, book) {
  const c = changeOver(book, spanOf(q, book));
  needSure(c);
  const w = when(q);
  const gain = q.has('GAIN', 'LOSS', 'PRICEGAIN') && !q.has('CHANGE');
  if (gain && !q.has('DEPOSIT') && !(addsUp(c.base) && addsUp(c.end))) {
    // What prices did to your shares doesn't depend on the cash, so margin doesn't stop this part.
    const m = priceMove(c.holdings);
    return { headline: `${yesNo(q, m.dollars)}Price moves ${m.dollars < 0 ? 'cost you' : 'made you'} ${money(Math.abs(m.dollars))} (${spct(m.pct)} on what you held) ${w}.`, values: [usd('From price moves', m.dollars), per('From price moves', m.pct)], steps: [...c.holdings.map((h) => `${h.symbol}: ${signed(h.priceEffect)}`), `Added up: ${signed(m.dollars)} ÷ ${money(m.before)} at the start = ${spct(m.pct, 2)}`], notes: [...c.notes, 'Your holdings and buying power don’t add up to your account value, as happens with margin, so I left out how the whole account changed.'], source: source(c) };
  }
  needWhole(c, book);
  const quiet = Math.abs(c.shareEffect) < 0.01 && Math.abs(c.cashChange) < 0.01;
  const parts = `${signed(c.priceEffect)} from price moves, ${signed(c.shareEffect)} from buys and sells, ${signed(c.cashChange)} in cash`;
  const values = [usd('Change', c.change), per('Change', c.changePct), usd('From price moves', c.priceEffect), per('From price moves', c.pricePct), usd('Buys and sells', c.shareEffect), usd('Cash', c.cashChange)];
  const steps = [`${day(c.from)}: ${money(c.totalBefore)}`, `${c.now ? 'Now' : day(c.to)}: ${money(c.totalAfter)}`, `Difference: ${signed(c.change)}`, `Split: ${parts}`];
  const base = { values, steps, notes: [...c.notes, ...(quiet ? [] : ['A deposit isn’t a gain, so price moves are shown on their own.'])], source: source(c) };
  const total = `your account ${is(c)} ${upDown(c.change)} ${money(Math.abs(c.change))} (${spct(c.changePct)})`;
  const prices = `price moves ${c.priceEffect < 0 ? 'cost you' : 'made you'} ${money(Math.abs(c.priceEffect))} (${spct(c.pricePct)})`;
  const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;

  // "How much of that is deposits": what the History page says came in and went out.
  if (q.has('DEPOSIT') && !q.has('NOT')) {
    const items = needActivity(book, c.from, 'your deposits').filter((a) => a.date > c.from && a.date <= c.to);
    if (book.details.readAt < c.to - DAY) throw new Decline('missing', `I last read your History page on ${day(book.details.readAt)}, so newer deposits would be missing.`, { need: { details: true } });
    const sum = (k) => r2(items.filter((a) => a.kind === k).reduce((n, a) => n + a.amount, 0));
    const [put, out] = [sum('deposit'), sum('withdrawal')];
    return { ...base, headline: `${cap(total)} ${w}. You deposited ${money(put)}${out ? ` and withdrew ${money(out)}` : ''} in that time, and ${prices}.`, values: [usd('Deposits', put), ...(out ? [usd('Withdrawals', out)] : []), ...values], notes: [...c.notes, 'The rest is dividends, interest, and trades at other prices than today’s.'], source: `${base.source}, and your History page` };
  }
  const { extra, ...inAll } = gain && !quiet ? madeInAll(c, book, total, values) : {};
  if (gain && !quiet) return { ...base, ...inAll, headline: `${yesNo(q, c.priceEffect)}${cap(prices)} ${w}. ${extra ?? `In total ${total}, including money and shares moved in or out.`}` };
  return { ...base, headline: `${yesNo(q, c.change)}${cap(total)} ${w}${quiet ? '' : `: ${parts}`}.` };
}

/**
 * What you made counting everything: the change less the money you moved in or
 * out. Only when the History page covers the time; {} otherwise.
 */
function madeInAll(c, book, total, values) {
  let items;
  try { items = needActivity(book, c.from, 'your deposits', c.to); } catch (e) { if (e instanceof Decline) return {}; throw e; }
  const sum = (k) => items.filter((a) => a.kind === k && a.date > c.from && a.date <= c.to).reduce((n, a) => n + a.amount, 0);
  const net = r2(sum('deposit') - sum('withdrawal'));
  if (!net) return {};
  const made = r2(c.change - net);
  return { extra: `In total ${total}; leaving out the ${money(Math.abs(net))} you ${net > 0 ? 'deposited' : 'withdrew'}, that’s ${signed(made)}, with dividends and trades.`, values: [...values, usd('Without deposits', made)], notes: [...c.notes, 'Price moves are counted on the shares you held at the start. What you made on newer shares, dividends and interest are in the figure without deposits.'] };
}

/** Your cash, or everything but your cash, then and now. */
function cashChange(q, book) {
  const c = changeOver(book, spanOf(q, book));
  needWhole(c, book);
  if (!q.has('NOT')) {
    return { headline: `Your cash went from ${money(c.base.cash)} to ${money(c.end.cash)} ${when(q)}: ${signed(c.cashChange)}.`, values: [usd('Change in cash', c.cashChange), usd('Before', c.base.cash), usd('After', c.end.cash)], steps: [`${money(c.end.cash)} − ${money(c.base.cash)} = ${signed(c.cashChange)}`], notes: [...c.notes, 'Deposits, trades and dividends all move it.'], source: source(c) };
  }
  needSure(c);
  const [a, b] = [c.totalBefore - c.base.cash, c.totalAfter - c.end.cash];
  const p = (c.priceEffect / a) * 100;
  return { headline: `Without your cash, price moves ${c.priceEffect < 0 ? 'cost you' : 'made you'} ${money(Math.abs(c.priceEffect))} (${spct(p)}) ${when(q)}. Your holdings went from ${money(a)} to ${money(b)}, including what you bought and sold.`, values: [usd('From price moves', c.priceEffect), per('From price moves', p), usd('Holdings before', a), usd('Holdings after', b)], steps: [`${signed(c.priceEffect)} ÷ ${money(a)} = ${spct(p, 2)}`, `${money(b)} − ${money(a)} = ${signed(b - a)}`], notes: c.notes, source: source(c) };
}

// ---- One holding, or one group ------------------------------------------------------------

/** Robinhood's own figure for a chart period, asked for once if the panel can read it. */
function chartFor(book, symbol, time) {
  const period = chartPeriod(time);
  if (!period) return null;
  const c = book.charts[`${symbol}:${period}`];
  if (c) return { ...c, period };
  if (book.charts.canRead && !(`${symbol}:${period}` in book.charts)) throw new Decline('missing', `I need ${symbol}’s ${period} change from its Robinhood chart.`, { need: { chart: { symbol, period } } });
  return null;
}

function symbolChange(q, book) {
  // "NVDA and Apple this week": each on its own.
  if (q.syms.length > 1) {
    const missing = q.syms.filter((s) => !heldOrSay(book, s)).map((s) => s.symbol);
    if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}.`);
    const each = q.syms.map((s) => symbolChange({ ...q, syms: [s] }, book));
    return { headline: each.map((r) => r.headline.replace(/^(Yes|No)\. /, '')).join(' '), values: each.flatMap((r) => r.values), steps: each.flatMap((r) => r.steps), notes: [...new Set(each.flatMap((r) => r.notes))], ...(each[0].source ? { source: each[0].source } : {}) };
  }
  const { symbol } = q.syms[0];
  const time = spanOf(q, book);
  if (!heldOrSay(book, symbol)) return notHeld(symbol);
  oneOf(book, symbol);
  // "How much did I make on it" is about your shares, which the chart knows nothing of.
  const mine = q.has('WORTH', 'HOLDINGS', 'HAVE') || (q.has('GAIN', 'LOSS') && /\b(i|me|we|us)\b|\b(make|made|lose|lost|gain|gained|earn|earned)\b/i.test(q.text));
  const chart = mine ? null : chartFor(book, symbol, time);
  if (chart) {
    return { headline: `${yesNo(q, chart.pct)}${symbol}’s price is ${upDown(chart.pct)} ${pct(Math.abs(chart.pct), 2)} (${signed(chart.amount)} a share) ${when(q)}.`, values: [per(`${symbol} price`, chart.pct), usd('Per share', chart.amount)], steps: [`Robinhood’s ${chart.period} chart for ${symbol}: ${signed(chart.amount)} (${spct(chart.pct, 2)})`], notes: ['That’s the share price, not your own return since you bought.'] };
  }
  const c = changeOver(book, time);
  needSure(c, symbol);
  const h = c.holdings.find((x) => x.symbol === symbol);
  if (!h || h.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${symbol} for all of that time, so I don’t have both prices.`);
  const traded = Math.abs(h.sharesAfter - h.sharesBefore) > 1e-9;
  const [before, after] = [h.sharesBefore * h.priceBefore, h.sharesAfter * h.priceAfter];
  const shares = `Your ${symbol} went from ${money(before)} to ${money(after)}${traded ? `, counting the ${qty(Math.abs(h.sharesAfter - h.sharesBefore))} you ${h.sharesAfter > h.sharesBefore ? 'added' : 'sold'}` : ''}.`;
  return {
    headline: `${yesNo(q, h.priceChangePct)}${symbol} ${is(c)} ${upDown(h.priceChangePct)} ${pct(Math.abs(h.priceChangePct))} ${when(q)}, from ${money(h.priceBefore)} to ${money(h.priceAfter)}: ${signed(h.priceEffect)} on the ${traded ? `${qty(h.sharesBefore)} shares you held at the start` : 'shares you held'}.${q.has('WORTH', 'HOLDINGS') || traded ? ` ${shares}` : ''}`,
    values: [per(`${symbol} price`, h.priceChangePct), usd(`${symbol} on your shares`, h.priceEffect), usd('Per share', h.priceAfter - h.priceBefore), usd('Change in value', h.valueChange), usd('Value before', before), usd('Value after', after)],
    steps: [`${money(h.priceAfter)} ÷ ${money(h.priceBefore)} − 1 = ${spct(h.priceChangePct, 2)}`, `${qty(h.sharesBefore)} shares × (${money(h.priceAfter)} − ${money(h.priceBefore)}) = ${signed(h.priceEffect)}`, ...(traded ? [`Shares ${h.sharesAfter > h.sharesBefore ? 'added' : 'sold'}: ${signed(h.shareEffect)} at the latest price`] : [])], notes: c.notes, source: source(c),
  };
}

/** Price moves of a set of holdings, and the percent of what they were worth at the start. */
function priceMove(holdings) {
  const before = holdings.reduce((n, h) => n + h.sharesBefore * (h.priceBefore ?? 0), 0);
  const dollars = holdings.reduce((n, h) => n + h.priceEffect, 0);
  return { before, dollars, pct: before > 0 ? (dollars / before) * 100 : null };
}

function groupChange(q, book) {
  const g = q.groups[0];
  const c = changeOver(book, spanOf(q, book));
  const mine = c.holdings.filter((h) => h.kind === KIND[g]);
  if (!mine.length) return { headline: `You didn’t hold any ${NAMED[g]} ${when(q)}.`, values: [], steps: [] };
  for (const h of mine) needSure(c, h.symbol);
  const m = priceMove(mine);
  if (m.pct == null) throw new Decline('not-in-data', `You didn’t hold any ${NAMED[g]} at the start of that time, so there’s nothing to compare.`);
  // "My stocks" often means the funds too, so say both.
  const wide = g === 'Stocks' && !/individual|single/i.test(q.text) ? c.holdings.filter((h) => h.kind !== 'crypto') : [];
  const both = wide.length > mine.length ? priceMove(wide) : null;
  return {
    headline: `${yesNo(q, m.dollars)}Your ${NAMED[g]} ${is(c, g !== 'Crypto')} ${upDown(m.dollars)} ${money(Math.abs(m.dollars))} (${spct(m.pct)}) from price moves ${when(q)}.${both ? ` With your ETFs it’s ${signed(both.dollars)} (${spct(both.pct)}).` : ''}`,
    values: [usd(NAMED[g], m.dollars), per(NAMED[g], m.pct), ...(both ? [usd('With ETFs', both.dollars), per('With ETFs', both.pct)] : [])],
    steps: [...mine.map((h) => `${h.symbol}: ${signed(h.priceEffect)}${h.priceChangePct != null ? ` (${spct(h.priceChangePct)})` : ''}`), `Added up: ${signed(m.dollars)} ÷ ${money(m.before)} at the start = ${spct(m.pct, 2)}`],
    notes: [...c.notes, 'Counted on the shares you held at the start, so buys aren’t gains.'], source: source(c),
  };
}

// ---- Best, worst, and what moved -----------------------------------------------------------

/** Today's changes, from a page read today, with a change for every holding. */
function todayMoves(book) {
  needHome(book);
  if (daysApart(book.snap.readAt, book.now) > 0) throw new Decline('missing', `I last read your account on ${day(book.snap.readAt)}, so I don’t have today’s changes.`, { need: { home: true } });
  const bad = book.snap.positions.filter((p) => p.changePct == null || p.changePct <= -100).map((p) => p.symbol);
  if (bad.length) throw new Decline('missing', `Robinhood didn’t show a usable change today for ${joinAnd(bad)}.`, { need: { home: true } });
  return contributions(book.snap, { mode: 'today' }).items;
}
/** A stock and a coin can share a ticker: then it isn't clear which one is meant. */
function oneOf(book, symbol) {
  if (new Set([...book.records, ...(book.snap ? [book.snap] : [])].flatMap((r) => r.positions.filter((p) => p.symbol === symbol).map((p) => p.kind))).size > 1) throw new Decline('unclear', `You hold two different things called ${symbol}, so I can’t tell which one you mean.`);
}

/** Each holding's price move over a period, or today: { symbol, kind, dollars, pct }. */
function movesIn(q, book) {
  if (!q.time || q.time.today) return { items: todayMoves(book).map(({ symbol, kind, dollars, pct: p }) => ({ symbol, kind, dollars, pct: p })), when: 'today', now: true, extra: {} };
  const c = changeOver(book, spanOf(q, book));
  needSure(c);
  return { items: c.holdings.filter((h) => h.priceChangePct != null).map((h) => ({ symbol: h.symbol, kind: h.kind, dollars: h.priceEffect, pct: h.priceChangePct })), when: when(q), now: c.now, extra: { source: source(c), notes: c.notes } };
}
const said = (i) => `${i.symbol} ${signed(i.dollars)} (${spct(i.pct)})`;
const itemValues = (xs) => xs.flatMap((i) => [usd(i.symbol, i.dollars), per(i.symbol, i.pct)]);

/** The n best or worst, by dollars and by percent, naming both when they differ. */
function rankText(items, worst, w, n) {
  const sort = (k) => [...items].sort((x, y) => (worst ? x[k] - y[k] : y[k] - x[k])).slice(0, n);
  const [byD, byP] = [sort('dollars'), sort('pct')];
  const same = byD.map((x) => x.symbol).join() === byP.map((x) => x.symbol).join();
  const word = worst ? 'worst' : 'best';
  const real = items.filter((i) => (worst ? i.dollars < 0 : i.dollars > 0)).length;
  // "Top 3 losers" when only one fell: the other two aren't losers.
  if (n > 1 && real < n) {
    const [on, off] = [byD.slice(0, real), byD.slice(real)];
    return { headline: `${real ? `Only ${joinAnd(on.map(said))} ${worst ? 'lost' : 'made'} money ${w}` : `None of them ${worst ? 'lost' : 'made'} money ${w}`}. The ${real ? 'next ' : ''}${worst ? 'weakest' : 'strongest'}: ${joinAnd(off.map(said))}.`, values: itemValues(byD) };
  }
  if (n > 1) return { headline: `Your ${n} ${word} ${w}${same ? '' : ', in dollars'}: ${joinAnd(byD.map(said))}.${same ? '' : ` In percent: ${joinAnd(byP.map(said))}.`}`, values: itemValues([...byD, ...(same ? [] : byP)]) };
  const [d] = byD; const [p] = byP;
  const none = worst ? d.dollars >= 0 : d.dollars <= 0;
  const lead = none ? `None of them ${worst ? 'lost' : 'made'} money ${w}. The ${worst ? 'weakest' : 'strongest'} is ${said(d)}.` : `${d.symbol} ${worst ? 'lost' : 'made'} you the most ${w}: ${signed(d.dollars)} (${spct(d.pct)}).`;
  return { headline: same ? lead : `${lead} In percent it’s ${p.symbol}: ${spct(p.pct)} (${signed(p.dollars)}).`, values: itemValues(same ? [d] : [d, p]) };
}
/** "Gained the least", "smallest loss": the one closest to zero on that side. */
function leastText(items, down, w, n) {
  const side = items.filter((i) => (down ? i.dollars < 0 : i.dollars > 0)).sort((x, y) => Math.abs(x.dollars) - Math.abs(y.dollars)).slice(0, n);
  if (!side.length) return { headline: `None of them ${down ? 'lost' : 'made'} money ${w}.`, values: [] };
  const rest = items.filter((i) => (down ? i.dollars >= 0 : i.dollars <= 0)).length;
  return { headline: `Of the ones that ${down ? 'lost' : 'made'} money ${w}, ${side.length > 1 ? `these ${down ? 'lost' : 'made'} the least: ${joinAnd(side.map(said))}` : `${side[0].symbol} ${down ? 'lost' : 'made'} the least: ${signed(side[0].dollars)} (${spct(side[0].pct)})`}.${rest ? ` ${plural(rest, 'holding')} ${rest === 1 ? 'was' : 'were'} ${down ? 'up' : 'down'} or flat.` : ''}`, values: itemValues(side) };
}

const down = (q) => q.has('LOSS', 'FALL', 'WORSTS');
const up = (q) => q.has('GAIN', 'RISE', 'WINNERS');
/** Which end is asked for: 'best', 'worst', 'both', 'least up', 'least down', 'most' (either way) or 'still'. */
function endOf(q) {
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

function movers(q, book) {
  needHome(book);
  const { items: all, when: w, extra } = movesIn(q, book);
  const g = q.groups[0];
  const strict = g && (g !== 'Stocks' || /individual|single/i.test(q.text));
  const items = strict ? all.filter((i) => i.kind === KIND[g]) : all;
  if (!items.length) return { headline: g ? `You didn’t hold any ${NAMED[g]} ${w}.` : 'None of your holdings has a price change for that time.', values: [], steps: [] };
  const end = endOf(q);
  const write = (xs) => {
    const n = Math.min(q.nums[0]?.v ?? 1, xs.length);
    if (end === 'both') { const [a, b] = [rankText(xs, false, w, n), rankText(xs, true, w, n)]; return { headline: `${a.headline} ${b.headline}`, values: [...a.values, ...b.values] }; }
    if (end === 'least up' || end === 'least down') return leastText(xs, end === 'least down', w, n);
    if (end === 'most' || end === 'still') {
      const by = [...xs].sort((x, y) => (Math.abs(y.pct) - Math.abs(x.pct)) * (end === 'most' ? 1 : -1)).slice(0, n);
      return { headline: `${joinAnd(by.map((i) => `${i.symbol} (${spct(i.pct)}, ${signed(i.dollars)})`))} moved the ${end === 'most' ? 'most' : 'least'} ${w}, in percent.`, values: itemValues(by) };
    }
    return rankText(xs, end === 'worst', w, n);
  };
  const out = write(items);
  const notes = [...(extra.notes ?? [])];
  if (g === 'Stocks' && !strict) {
    // "Which stock": the answer covers every holding; say so if individual stocks alone would differ.
    const only = items.filter((i) => i.kind === 'stock');
    const alone = only.length ? write(only) : null;
    if (alone && alone.headline !== out.headline) notes.push(`Individual stocks only: ${alone.headline}`);
  }
  if (extra.source) notes.push('Counted from price moves on the shares you held at the start, not from buys.');
  return { ...out, notes, steps: [...items].sort((a, b) => b.dollars - a.dollars).map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct)})`), ...(extra.source ? { source: extra.source } : {}) };
}

/** What moved the account: everything, or only what hurt or helped. */
function whatMoved(q, book) {
  needHome(book);
  const { items: all, when: w, extra } = movesIn(q, book);
  const g = q.groups[0];
  const items = g && g !== 'Stocks' ? all.filter((i) => i.kind === KIND[g]) : all;
  if (!items.length) return { headline: g ? `You didn’t hold any ${NAMED[g]} ${w}.` : 'None of your holdings has a price change for that time.', values: [], steps: [] };
  const words = lows(q, 'MOVERS').join(' ');
  const bad = down(q) || /hurt|drag|back|weigh|pulled/.test(words);
  const good = !bad && (up(q) || /help|boost|lift|contributed/.test(words));
  const total = items.reduce((n, i) => n + i.dollars, 0);
  const side = [...items].filter((i) => (bad ? i.dollars < 0 : good ? i.dollars > 0 : i.dollars)).sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars));
  const top = side.slice(0, Math.min(q.nums[0]?.v ?? 3, side.length));
  const sum = `Price moves ${total < 0 ? 'cost you' : 'made you'} ${money(Math.abs(total))}${g && g !== 'Stocks' ? ` on your ${NAMED[g]}` : ''} ${w}.`;
  const headline = !top.length ? `Nothing ${bad ? 'lost' : 'made'} you money ${w}. ${sum}`
    : bad || good ? `${top[0].symbol} ${bad ? 'hurt' : 'helped'} you the most ${w}: ${signed(top[0].dollars)} (${spct(top[0].pct)}).${top.length > 1 ? ` Then ${joinAnd(top.slice(1).map(said))}.` : ''} Altogether, price moves ${total < 0 ? 'cost you' : 'made you'} ${money(Math.abs(total))}.`
      : `${sum} The biggest ${top.length === 1 ? 'was' : 'were'} ${joinAnd(top.map(said))}.`;
  return { headline, values: [usd('Price moves', total), ...itemValues(top)], steps: items.map((i) => `${i.symbol}: ${signed(i.dollars)}`), notes: [...(extra.notes ?? []), ...(q.has('WHY') ? ['This shows what moved, not the reasons behind it.'] : [])], ...(extra.source ? { source: extra.source } : {}) };
}

/** Which holdings were up, or down, over a period. */
function sideOver(q, book) {
  const { items: all, when: w, now, extra } = movesIn(q, book);
  const lost = down(q);
  const g = q.groups[0];
  const inGroup = all.filter((i) => !g || i.kind === KIND[g]);
  const on = (xs) => xs.filter((i) => (lost ? i.dollars < 0 : i.dollars > 0)).sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars));
  const rows = on(inGroup);
  const others = g === 'Stocks' && !/individual|single/i.test(q.text) ? on(all.filter((i) => i.kind === 'etf')) : [];
  const total = rows.reduce((n, i) => n + i.dollars, 0);
  const noun = g ? NAMED[g] : 'holdings';
  return {
    headline: `${rows.length ? `${rows.length} of your ${inGroup.length} ${noun} ${is({ now }, rows.length !== 1)} ${lost ? 'down' : 'up'} ${w}: ${joinAnd(rows.map(said))}` : `None of your ${noun} ${is({ now })} ${lost ? 'down' : 'up'} ${w}`}.${others.length ? ` Of your ETFs: ${joinAnd(others.map(said))}.` : ''}`,
    values: [num('Holdings', rows.length), usd('Together', total), ...itemValues([...rows, ...others])], steps: all.map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct, 2)})`), notes: extra.notes ?? [], ...(extra.source ? { source: extra.source } : {}),
  };
}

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

function valueOn(q, book) {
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

function highLow(q, book) {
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
function priceHighLow(q, book) {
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
const oneDay = (q) => q.time?.rolling && q.time.unit === 'day' && q.time.n === 1 && /\b(one|1|single)[- ]day\b/i.test(q.text);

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

function bestDay(q, book) {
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

function countDays(q, book) {
  const { rows, note } = dayMoves(q, book);
  const sym = q.syms[0]?.symbol;
  const n = (s) => rows.filter((r) => Math.sign(r2(r.dollars)) === s).length;
  const [ups, downs] = [n(1), n(-1)];
  const lead = down(q) || (q.has('BADDAYS') && !q.has('GOODDAYS')) ? `${plural(downs, 'day')} down and ${ups} up` : `${plural(ups, 'day')} up and ${downs} down`;
  return { headline: `${sym ? `${sym} had` : 'You had'} ${lead}${q.time ? ` ${periodText(q.time)}` : ''}, of the ${rows.length} I can compare.`, values: [num('Days up', ups), num('Days down', downs), num('Days compared', rows.length)], steps: rows.map((r) => `${day(r.at)}: ${signed(r.dollars)}`), notes: [note], source: saved };
}

function streak(q, book) {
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

// ---- Against the market -----------------------------------------------------------------

const benchOf = (q, book) => q.syms.find((s) => BROAD_FUNDS.includes(s.symbol))?.symbol ?? BROAD_FUNDS.find((s) => book.held(s)?.kind === 'etf') ?? null;
const benchNote = (f) => `I use ${f}, a fund you hold that follows the market, as the yardstick. Its price change leaves out its dividends.`;
const NO_FUND = 'I don’t have a market yardstick: you don’t hold a broad fund like VOO or VTI, and I don’t look up index prices.';

/**
 * Whether the question asks if its subject did better (1) or worse (-1) than
 * the other side, or only for both numbers (0). "Down more than" is worse.
 * Null when it asks about size.
 */
function direction(q) {
  const flip = q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') ? -1 : 1;
  const beat = lows(q, 'BEAT')[0];
  if (beat) return /under|lag|trail|worse/.test(beat) ? -1 : 1;
  if (lows(q, 'MORE').concat(lows(q, 'LESS')).some((w) => /^(bigger|larger|smaller|fewer)$/.test(w))) return null; // size, not how it did
  for (const w of [...lows(q, 'MORE'), ...lows(q, 'LESS')]) { if (w === 'better') return 1; if (w === 'worse') return -1; }
  if (q.has('MORE', 'OVER')) return flip;
  if (q.has('LESS', 'UNDER')) return -flip;
  if (/\bbehind\b|\blosing (to|against)\b/i.test(q.text)) return -1;
  if (/\bahead\b|\bwinning (vs|against)\b/i.test(q.text)) return 1;
  return 0;
}

/** The two sides, in the order of the question: { key: 'me' | 'group' | 'market' | a ticker }. */
function sides(q) {
  const named = q.tokens.filter((t) => ['SYM', 'BENCH', 'GROUP', 'OTHER'].includes(t.tag)).map((t) => (t.tag === 'SYM' ? t.symbol : t.tag === 'BENCH' ? 'market' : t.tag === 'OTHER' ? 'rest' : `group:${t.group}`));
  if (named.length > 2) return null;
  if (named.length === 2) return named;
  // One is named, so the other is you. "Did VOO beat me": the fund is asked about.
  const at = q.tokens.findIndex((t) => ['BEAT', 'THAN', 'OVER', 'UNDER'].includes(t.tag));
  const it = q.tokens.findIndex((t) => ['SYM', 'BENCH'].includes(t.tag));
  if (/^group:|^rest$/.test(named[0])) return null;
  return at >= 0 && it < at && /\b(beat|beats|beating|outperform\w*|underperform\w*|than|vs|versus|to|with|against|of|trailing|lagging)( the)? (me|mine|us|my|our)\b/i.test(q.text) ? [named[0], 'me'] : ['me', named[0]];
}

function versus(q, book) {
  needHome(book);
  const two = sides(q);
  if (!two) throw new Decline('unclear', 'I can only compare two things at a time.');
  const fund = benchOf(q, book);
  if (two.includes('market') && !fund) throw new Decline('not-in-data', NO_FUND);
  const [a, b] = two.map((k) => (k === 'market' ? fund : k));
  if (a === b) throw new Decline('unclear', `${a} is the fund I’d use as the market, so there’s nothing to compare it with.`);
  const single = (k) => k !== 'me' && k !== 'rest' && !k.startsWith('group:');
  for (const k of [a, b]) if (single(k) && !heldOrSay(book, k)) throw new Decline('not-in-data', `You don’t hold ${k}, so I don’t have its price change.`);
  for (const k of [a, b]) if (single(k)) oneOf(book, k);
  const today = !!q.time.today;
  // A group, or every holding but the one it's compared with.
  const inside = (k) => {
    if (k !== 'rest') return (i) => i.kind === KIND[k.slice(6)];
    const x = a === 'rest' ? b : a;
    return (i) => i.symbol !== x && `group:${Object.keys(KIND).find((g) => KIND[g] === i.kind)}` !== x;
  };
  const label = (k) => (k === 'me' ? 'your account' : k === 'rest' ? 'the rest of your holdings' : single(k) ? k : `your ${NAMED[k.slice(6)]}`);
  const Label = (k) => `${label(k)[0].toUpperCase()}${label(k).slice(1)}`;
  const steps = [];
  let of; let src; let now = true; const notes = [];
  if (today) {
    if (daysApart(book.snap.readAt, book.now) > 0) todayMoves(book);
    of = (k) => {
      if (k === 'me') return book.snap.today?.pct;
      if (single(k)) return book.held(k).changePct;
      const xs = todayMoves(book).filter(inside(k));
      const before = xs.reduce((n, i) => n + i.before, 0);
      return before ? (xs.reduce((n, i) => n + i.dollars, 0) / before) * 100 : null;
    };
  } else {
    const c = changeOver(book, spanOf(q, book));
    of = (k) => {
      if (k === 'me') { needSure(c); if (!addsUp(c.base) || book.analysis.state === 'uncovered') needWhole(c, book); steps.push(`Your price moves: ${signed(c.priceEffect)} ÷ ${money(c.totalBefore)} at the start = ${spct(c.pricePct, 2)} (deposits left out)`); return c.pricePct; }
      if (!single(k)) { const xs = c.holdings.filter(inside(k)); for (const h of xs) needSure(c, h.symbol); return priceMove(xs).pct; }
      needSure(c, k);
      const h = c.holdings.find((x) => x.symbol === k);
      if (h?.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${k} for all of that time, so I can’t compare.`);
      steps.push(`${k}: ${money(h.priceBefore)} to ${money(h.priceAfter)} = ${spct(h.priceChangePct, 2)}`);
      return h.priceChangePct;
    };
    now = c.now;
    src = source(c);
    notes.push(...c.notes);
  }
  const [x, y] = [of(a), of(b)];
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Decline('missing', today ? 'Robinhood didn’t show today’s change.' : 'I don’t have both changes for that time.', today ? { need: { home: true } } : {});
  if (today) steps.push(`${Label(a)} today: ${spct(x, 2)}`, `${Label(b)} today: ${spct(y, 2)}`);
  const gap = x - y;
  const digits = Math.abs(gap) < 0.1 || (today && Math.abs(gap) < 0.5) ? 2 : 1;
  const even = Math.abs(gap) < 0.005;
  const dir = direction(q);
  const ask = YES_NO.test(q.text) && dir;
  // Even is a yes only for "keep up with".
  const verdict = !ask ? '' : even ? (/keep|as well|as good/.test(lows(q, 'BEAT')[0] ?? '') ? 'Yes: ' : 'No, they’re even: ') : Math.sign(gap) === dir ? 'Yes: ' : 'No: ';
  const be = (k) => is({ now }, k === 'rest' || (k.startsWith('group:') && k !== 'group:Crypto'));
  const lead = `${label(a)} ${be(a)} ${spct(x, digits)} ${today ? 'today' : when(q)} and ${label(b)} ${be(b)} ${spct(y, digits)}`;
  const me = a === 'me' || b === 'me';
  const mine = a === 'me' ? gap : -gap; // how far you are ahead
  steps.push(`${spct(x, 2)} − ${spct(y, 2)} = ${gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(2)} points`);
  const tail = even ? 'so they match' : me ? `so you’re ${Math.abs(gap).toFixed(digits)} points ${mine < 0 ? 'behind' : 'ahead'}` : `so ${label(a)} ${be(a)} ${Math.abs(gap).toFixed(digits)} points ${gap < 0 ? 'behind' : 'ahead'}`;
  return {
    headline: `${verdict || lead[0].toUpperCase()}${verdict ? lead : lead.slice(1)}, ${tail}.`,
    values: [per(Label(a), x), per(Label(b), y), num('Points', r2(gap))], steps,
    notes: [...(two.includes('market') ? [benchNote(fund)] : []), ...notes, ...(!today && me ? ['Your cash counts in your total, which holds you back when prices rise.'] : [])], ...(src ? { source: src } : {}),
  };
}

/** Which holdings did better, or worse, than one of them or the market fund: over a period, or since you bought. */
function betterThanFund(q, book) {
  if (q.syms.length && !heldOrSay(book, q.syms[0])) throw new Decline('not-in-data', `You don’t hold ${q.syms[0].symbol}, so I don’t have its price change.`);
  const f = q.syms[0]?.symbol ?? benchOf(q, book);
  if (!f || !heldOrSay(book, f)) throw new Decline('not-in-data', NO_FUND);
  const g = q.groups[0];
  let rows; let w; let notes; let src;
  if (q.time) {
    const m = movesIn(q, book);
    rows = m.items.map((i) => ({ symbol: i.symbol, kind: i.kind, p: i.pct }));
    w = m.when; notes = m.extra.notes ?? []; src = m.extra.source;
  } else {
    rows = needAllReturns(book).rows.filter((r) => book.held(r.symbol)).map((r) => ({ symbol: r.symbol, kind: book.held(r.symbol).kind, p: r.totalReturnPct }));
    w = 'since you bought'; notes = ['Each figure is since you bought that holding, so the periods differ.']; src = `From each holding’s Robinhood page, read ${day(book.details.readAt)}`;
  }
  const b = rows.find((r) => r.symbol === f)?.p;
  if (b == null) throw new Decline('not-in-data', `You didn’t hold ${f} for all of that time, so I can’t compare.`);
  const worse = direction(q) < 0;
  const pool = rows.filter((r) => r.symbol !== f && (!g || r.kind === KIND[g]));
  const list = pool.filter((r) => (worse ? r.p < b : r.p > b)).sort((x, y) => (worse ? x.p - y.p : y.p - x.p));
  const noun = g ? NAMED[g] : 'other holdings';
  if (!pool.length) return { headline: `${f} is up against nothing here: you don’t hold any ${g ? `other ${NAMED[g]}` : noun}.`, values: [num('Holdings', 0)], steps: [] };
  return {
    headline: `${list.length} of your ${pool.length} ${noun} did ${worse ? 'worse' : 'better'} than ${f} (${spct(b)}) ${w}${list.length ? `: ${joinAnd(list.map((r) => `${r.symbol} (${spct(r.p)})`))}` : ''}.`,
    values: [per(f, b), num('Holdings', list.length), ...list.map((r) => per(r.symbol, r.p))], steps: rows.map((r) => `${r.symbol}: ${spct(r.p, 2)}`),
    notes: [...(q.has('BENCH') ? [benchNote(f)] : []), ...notes], ...(src ? { source: src } : {}),
  };
}

/** "How did the market do": the broad fund you hold stands in for it. */
function marketChange(q, book) {
  const f = benchOf(q, book);
  if (!f || !heldOrSay(book, f)) throw new Decline('not-in-data', NO_FUND);
  let p; let extra = {}; let verb = 'is';
  if (q.time.today) p = todayMoves(book).find((i) => i.symbol === f)?.pct;
  else {
    const c = changeOver(book, spanOf(q, book));
    needSure(c, f);
    p = c.holdings.find((h) => h.symbol === f)?.priceChangePct;
    verb = is(c);
    extra = { source: source(c) };
  }
  if (!Number.isFinite(p)) throw new Decline('not-in-data', `You didn’t hold ${f} for all of that time, so I don’t have both prices.`);
  return { headline: `${yesNo(q, p)}${f}, the fund you hold that follows the market, ${verb} ${upDown(p)} ${pct(Math.abs(p), q.time.today ? 2 : 1)} ${q.time.today ? 'today' : when(q)}.`, values: [per(f, p)], steps: [`${f}: ${spct(p, 2)}`], notes: ['I don’t look up the index itself. This is the fund’s price, without its dividends.'], ...extra };
}

// ---- What a period did, by itself or against another --------------------------------------

const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
const periodName = (t) => (t.today ? 'today' : t.label);

/** What prices did in a period to the account, a holding or a group: { dollars, pct, items, notes, source? }. today: from the page itself. */
function moveOver(q, book, time) {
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
const whoseOf = (q) => q.syms[0]?.symbol ?? (q.groups[0] ? `your ${NAMED[q.groups[0]]}` : 'your account');

/** "This month", "yesterday": the period alone asks how the account did in it. */
function justPeriod(q, book) {
  if (!q.time.today) {
    let r;
    try { r = accountChange(q, book); } catch (e) {
      // With margin the whole account can't be compared, but what prices did still can.
      if (!(e instanceof Decline) || e.historyStart || e.need) throw e;
      return accountChange({ ...q, has: (...t) => t.includes('GAIN') || q.has(...t) }, book);
    }
    if (q.time.kind !== 'point') return r;
    const { totalAfter } = changeOver(book, q.time);
    return { ...r, headline: `${r.headline} It ended that day at ${money(totalAfter)}.`, values: [...r.values, usd('Value then', totalAfter)] };
  }
  needHome(book);
  const s = book.snap.today;
  if (!s || daysApart(book.snap.readAt, book.now) > 0) { todayMoves(book); throw new Decline('missing', 'I couldn’t find today’s change on the home page.', { need: { home: true } }); }
  const top = todayMoves(book).slice(0, 2);
  const v = q.has('PORTFOLIO') ? book.snap.accountValue ?? book.analysis.total : null;
  return { headline: `${v == null ? '' : `Your account is worth ${money(v)}. `}Today ${v == null ? 'your account' : 'it'} is ${upDown(s.amount)} ${money(Math.abs(s.amount))} (${spct(s.pct, 2)}).${top.length ? ` The biggest moves: ${joinAnd(top.map(said))}.` : ''}`, values: [usd('Today', s.amount), per('Today', s.pct), ...(v == null ? [] : [usd('Account value', v)])], steps: [`Robinhood’s own figure on your home page: ${signed(s.amount)} (${spct(s.pct, 2)})`] };
}

function groupPeriod(q, book) {
  if (!q.time.today) return groupChange(q, book);
  const m = moveOver(q, book, q.time);
  const g = NAMED[q.groups[0]];
  if (!m.items.length) return { headline: `You don’t hold any ${g}.`, values: [], steps: [] };
  return { headline: `Your ${g} ${q.groups[0] === 'Crypto' ? 'is' : 'are'} ${upDown(m.dollars)} ${money(Math.abs(m.dollars))} (${spct(m.pct, 2)}) today${m.items.length > 1 ? `: ${joinAnd(m.items.slice(0, 6).map(said))}` : ''}.`, values: [usd('Today', m.dollars), per('Today', m.pct), ...itemValues(m.items)], steps: m.items.map((i) => `${i.symbol}: ${signed(i.dollars)}`) };
}

/** The period a comparison leaves out: "was yesterday worse" is against today, "is this week better" against last week. */
function otherPeriod(t, now) {
  if (t.today) return { ...rule('yesterday', now) };
  if (t.yesterday) return rule('today', now);
  if (!t.unit || t.rolling || !/^(this|last) (week|month|quarter|year)$/.test(t.label)) return null;
  return rule(t.label.startsWith('this') ? `last ${t.unit}` : `this ${t.unit}`, now);
}
const rule = (words, now) => timeAt(words.split(' '), 0, now)?.time ?? null;
const pairOf = (q, now) => (q.times.length === 2 ? q.times : [q.time, otherPeriod(q.time, now)]);
/** "My value 30 days ago vs today": one amount then and one now, not two moves. */
const thenAndNow = (q) => q.times.length === 2 && q.times.some((t) => t.today) && q.times.some((t) => t.kind === 'point' && !t.today && !t.future) && !q.has('GAIN', 'LOSS', 'RISE', 'FALL') && q.has('WORTH', 'PORTFOLIO', 'HAVE', 'PRICE', 'DIFF', 'SYM', 'CASH');

function comparePeriods(q, book) {
  if (thenAndNow(q)) {
    const then = q.times.find((t) => !t.today);
    const time = { ...then, to: book.now, kind: 'span', ago: false, label: `since ${then.label}`, ...(then.yesterday ? { close: true } : {}) };
    const one = { ...q, time, times: [time], has: (...t) => q.has(...t.filter((x) => x !== 'THAN' && x !== 'DIFF')) };
    if (q.syms.length) return symbolChange(one, book);
    if (q.has('CASH')) return cashChange(one, book);
    const r = accountChange(one, book);
    const c = changeOver(book, forChange(time));
    return { ...r, headline: `${r.headline} It was worth ${money(c.totalBefore)} then and ${money(c.totalAfter)} now.`, values: [...r.values, usd('Then', c.totalBefore), usd('Now', c.totalAfter)] };
  }
  const [t1, t2] = pairOf(q, book.now);
  if (!t2) throw new Decline('unclear', `What should I compare ${periodName(t1)} with? Name both periods.`);
  const [a, b] = [moveOver(q, book, t1), moveOver(q, book, t2)];
  const line = (m, t) => `${periodName(t)} ${signed(m.dollars)} (${spct(m.pct)})`;
  const [gap, gapPct] = [r2(a.dollars) - r2(b.dollars), a.pct - b.pct];
  const split = Math.sign(gap) !== Math.sign(gapPct) && Math.abs(gapPct) >= 0.05;
  const better = gap === 0 ? null : gap > 0 ? t1 : t2;
  // Which way was asked: "was yesterday worse", "did I lose more today".
  const low = [...lows(q, 'MORE'), ...lows(q, 'LESS'), ...lows(q, 'BEAT').map((w) => w.replace(/.*\b(better|worse)\b.*/, '$1'))];
  const dir = low.includes('worse') ? -1 : low.includes('better') ? 1 : q.has('MORE', 'OVER') ? (q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') ? -1 : 1) : q.has('LESS', 'UNDER') ? (q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') ? 1 : -1) : 0;
  // "Lost more" isn't so when nothing was lost.
  const holds = Math.sign(gap) === dir && !(q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') && a.dollars >= 0);
  const verdict = YES_NO.test(q.text) && dir && !split ? (holds ? 'Yes. ' : 'No. ') : '';
  const who = q.syms.length || q.groups.length ? `, for ${whoseOf(q)}` : '';
  const same = [t1, t2].some((t) => t.today || t.to >= book.now) ? ` ${cap(periodName([t1, t2].find((t) => t.today || t.to >= book.now)))} isn’t over yet.` : '';
  return {
    headline: `${verdict}${cap(line(a, t1))} against ${line(b, t2)}, from price moves${who}. ${better ? `${cap(periodName(better))} ${better.today || better.to >= book.now ? 'is' : 'was'} ${money(Math.abs(gap))} better` : 'They’re the same'}${split ? ' in dollars, but not in percent' : ''}.`,
    values: [usd(cap(periodName(t1)), a.dollars), per(cap(periodName(t1)), a.pct), usd(cap(periodName(t2)), b.dollars), per(cap(periodName(t2)), b.pct), usd('Difference', gap)],
    steps: [`${line(a, t1)}`, `${line(b, t2)}`, `${signed(a.dollars)} − ${signed(b.dollars)} = ${signed(gap)}`], notes: [...new Set([...a.notes, ...b.notes, `Price moves only, not deposits.${same}`])], ...(a.source || b.source ? { source: a.source ?? b.source } : {}),
  };
}

/** "Today vs my worst day". */
function againstDay(q, book) {
  const s = moveOver(q, book, q.time);
  const { time, times, ...rest } = q;
  const r = bestDay({ ...rest, time: null, times: [] }, book);
  return { ...r, headline: `Today is ${signed(s.dollars)} (${spct(s.pct)}). ${r.headline}`, values: [usd('Today', s.dollars), per('Today', s.pct), ...r.values] };
}

/** "Did I lose more than 500 today": a yes or no, with the figure. */
function overAmount(q, book) {
  const [n] = q.nums;
  const m = moveOver(q, book, spanOf(q, book));
  const w = q.time.today ? 'today' : when(q);
  const inPct = n.unit === 'pct';
  const losing = q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE');
  const over = q.has('OVER');
  const [x, whole] = [inPct ? m.pct : m.dollars, inPct ? null : m.change];
  const side = (v) => (losing ? -v : q.has('GAIN', 'RISE') ? v : Math.abs(v));
  const ok = (v) => (over ? side(v) > n.v : side(v) < n.v && side(v) >= 0);
  const limit = inPct ? `${n.v}%` : money(n.v);
  const more = whole != null && Math.abs(whole - m.dollars) >= 0.01 ? ` In total it’s ${signed(whole)}, with the money and shares you moved.` : '';
  const both = whole != null && ok(whole) !== ok(x);
  const who = whoseOf(q);
  const line = `${who} ${q.groups.length && q.groups[0] !== 'Crypto' ? 'are' : is({ now: q.time.today || q.time.to >= book.now })} ${upDown(m.dollars)} ${money(Math.abs(m.dollars))} (${spct(m.pct, inPct ? 2 : 1)}) ${w}`;
  return { headline: `${both ? '' : ok(x) ? 'Yes: ' : 'No: '}${both ? cap(line) : line}${q.time.today && !q.syms.length ? '' : ' from price moves'}${both ? '' : `, ${Math.abs(x) > n.v ? 'more' : 'less'} than ${limit}`}.${more}`, values: [usd('Change', m.dollars), per('Change', m.pct), ...(more ? [usd('In total', whole)] : [])], steps: [`${inPct ? spct(x, 2) : signed(x)} against ${limit}`], notes: m.notes, ...(m.source ? { source: m.source } : {}) };
}

/** "What % of today's loss is from NVDA": its price move as a part of all of them. */
function shareOfMove(q, book) {
  const all = moveOver({ ...q, syms: [], groups: [] }, book, spanOf(q, book));
  const total = all.items.reduce((n, i) => n + i.dollars, 0);
  const names = new Set(q.syms.map((s) => s.symbol));
  for (const s of names) if (!heldOrSay(book, s)) return notHeld(s);
  const part = all.items.filter((i) => names.has(i.symbol) || q.groups.some((g) => i.kind === KIND[g]));
  if (!part.length) throw new Decline('not-in-data', 'I don’t have its price change for that time.');
  const mine = part.reduce((n, i) => n + i.dollars, 0);
  const who = names.size ? joinAnd([...names]) : `your ${NAMED[q.groups[0]]}`;
  const w = q.time.today ? 'today' : when(q);
  const share = (mine / total) * 100;
  const same = mine * total > 0;
  return {
    headline: `${cap(who)} moved ${signed(mine)} ${w}, and all your holdings together ${signed(total)}, from price moves. ${same ? `That’s ${pct(share)} of it${share > 100 ? ': more than all of it, because others went the other way' : ''}.` : r2(mine) === 0 || r2(total) === 0 ? '' : `So it went against the ${total < 0 ? 'loss' : 'gain'}, not part of it.`}`.trim(),
    values: [usd(cap(who), mine), usd('All holdings', total), ...(same ? [per('Share', share)] : [])],
    steps: [...all.items.map((i) => `${i.symbol}: ${signed(i.dollars)}`), `${signed(mine)} ÷ ${signed(total)} = ${pct(share, 2)}`], notes: all.notes, ...(all.source ? { source: all.source } : {}),
  };
}

/** Each holding's part of the move, all of them. */
function byHolding(q, book) {
  const m = moveOver({ ...q, syms: [] }, book, spanOf(q, book));
  const items = [...m.items].sort((a, b) => b.dollars - a.dollars);
  const total = items.reduce((n, i) => n + i.dollars, 0);
  return { headline: `${cap(q.time.today ? 'today' : when(q))}, by holding: ${joinAnd(items.map(said))}. Together ${signed(total)} from price moves.`, values: [usd('Together', total), ...itemValues(items)], steps: items.map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct, 2)})`), notes: m.notes, ...(m.source ? { source: m.source } : {}) };
}

/** "How much has NVDA cost me today": what its price took, unless you bought some in that time. */
function costMe(q, book) {
  const time = spanOf(q, book);
  const w = q.time.today ? 'today' : when(q);
  const m = moveOver(q, book, time);
  const sym = q.syms[0]?.symbol;
  const bought = (book.activity ?? []).filter((a) => a.kind === 'buy' && a.status === 'done' && a.date >= q.time.from && a.date <= q.time.to && (!sym || a.symbol === sym));
  if (sym && bought.length) throw new Decline('unclear', `Do you mean what you paid for the ${sym} you bought ${w}, or what its price did? You bought ${money(bought.reduce((n, a) => n + a.amount, 0))}, and its price moved ${signed(m.dollars)} on your shares.`);
  const who = whoseOf(q);
  return { headline: m.dollars < 0 ? `${cap(who)} cost you ${money(-m.dollars)} ${w}: ${q.groups.length && q.groups[0] !== 'Crypto' ? 'they’re' : 'it’s'} down ${pct(Math.abs(m.pct), 2)}.` : `${cap(who)} didn’t cost you anything ${w}: ${q.groups.length && q.groups[0] !== 'Crypto' ? 'they’re' : 'it’s'} up ${money(m.dollars)} (${spct(m.pct, 2)}).`, values: [usd('Change', m.dollars), per('Change', m.pct)], steps: m.items.map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct, 2)})`), notes: m.notes, ...(m.source ? { source: m.source } : {}) };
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

function averageValue(q, book) {
  const rows = dailyValues(q, book);
  const avg = rows.reduce((n, r) => n + r.v, 0) / rows.length;
  return { headline: `Your account averaged ${money(avg)} ${q.time ? periodText(q.time) : `since ${day(rows[0].at)}`}, over the ${rows.length} days I saved.`, values: [usd('Average', avg), num('Days', rows.length)], steps: rows.map((r) => `${day(r.at)}: ${money(r.v)}`), notes: [savedDays(rows)], source: saved };
}

const CROSSED = /\b(cross|crossed|hit|reach|reached|pass|passed|surpass|surpassed|get to|got to|go over|went over|go above|went above|go below|went below|go under|went under|break|broke)\b/i;
/** Days above or below an amount: how many, the last one, whether there ever was one, or when it was first crossed. */
function daysAbove(q, book) {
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
function lastThis(q, book) {
  const all = dailyValues(q, book);
  const now = book.snap.accountValue ?? recordTotal(book.records.at(-1));
  const low = q.has('TROUGH', 'SMALLEST', 'LESS', 'UNDER');
  const rows = all.filter((r) => daysApart(r.at, book.now) > 0);
  const r = rows.filter((x) => (low ? x.v <= now : x.v >= now)).at(-1);
  const word = low ? 'low' : 'high';
  return { headline: r ? `Your account was last this ${word} on ${day(r.at)}: ${money(r.v)}, against ${money(now)} now.` : `Your account hasn’t been this ${word} (${money(now)}) since my snapshots start, on ${day(all[0].at)}.`, values: r ? [date('Date', r.at), usd('Value', r.v), usd('Now', now)] : [usd('Now', now)], steps: rows.slice(-10).map((x) => `${day(x.at)}: ${money(x.v)}`), notes: [`${savedDays(all)} Deposits count too.`], source: saved };
}

/** How far the account has to rise to be back at its high, or to make back a period's loss. */
function backTo(q, book) {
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
function bestWeek(q, book) {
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

/** "What did I own a month ago" asks for a list, which I don't give for the past. */
const ownedWhat = (q) => !q.syms.length && !q.has('HOWMUCH', 'WORTH', 'CASH', 'PORTFOLIO') && lows(q, 'HAVE').some((w) => /^(own|owned|hold|held)$/.test(w));
/** "Am I worse off than a month ago". */
function worseOff(q, book) {
  const c = changeOver(book, spanOf(q, book));
  const r = accountChange(q, book);
  const worse = lows(q, 'WORSEOFF')[0] === 'worse off';
  return { ...r, headline: `${r2(c.change) === 0 ? '' : (c.change < 0) === worse ? 'Yes. ' : 'No. '}${r.headline}` };
}
/** Without a period there's no one answer: ask for it, with the last 30 days as an example when they were saved. */
const noPeriod = (q, book) => {
  let example = '';
  try { const time = rule('last 30 days', book.now); example = ` Over the last 30 days: ${versus({ ...q, time, times: [time] }, book).headline}`; } catch (e) { if (!(e instanceof Decline)) throw e; }
  throw new Decline('unclear', `Over what time? Say “today”, “this month” or “since Dec 1”.${example}`);
};

// ---- The calculations ------------------------------------------------------------------------

const T = 'HOWMUCH PORTFOLIO HOLDINGS TOTAL HAVE WORTH GAIN LOSS CHANGE RISE FALL TIME ALL';
const n1 = (q) => !q.nums[0] || (q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v > 0 && q.nums[0].v <= 50);
/** The "or" of "up or down" compares nothing. */
const onlyOr = (q) => up(q) && down(q) && lows(q, 'THAN').every((w) => w === 'or') && !q.has('BEAT', 'DIFF', 'MORE', 'LESS', 'OVER', 'UNDER');
const versusIs = (q) => (q.has('COMPARED') && !!two(q)) || direction(q) !== null && !onlyOr(q) && (q.has('BEAT', 'THAN', 'DIFF', 'MORE', 'LESS', 'OVER', 'UNDER') || (q.has('BENCH') && direction(q) !== 0));
const two = (q) => q.syms.length + new Set(q.groups).size + (q.has('BENCH') ? 1 : 0) + (q.has('OTHER') ? 1 : 0);
/** "How much did I make on NVDA vs VOO": you and two holdings, so it isn't clear which two are compared. */
const meToo = (q) => /\b(i|me|my (account|portfolio|investments|money))\b/i.test(q.text);
/** "From" a day to now, or the day itself: comparing with a whole month in the past has no single start. */
const thanOk = (q) => !q.has('THAN') || q.time.kind === 'point' || (up(q) && down(q) && lows(q, 'THAN').every((w) => w === 'or'));
/** "Is anything down" asks about each holding, not the total. */
const anything = (q) => /\b(anything|any of|any (stock|holding|position|etf|fund|coin)s?)\b/i.test(q.text);

const YES = (q) => YES_NO.test(q.text);
/** "What % of today's loss is from NVDA": a part of a move, not NVDA's own. */
const MOVE = '(?:gains?|loss|losses|change|moves?|profits?|drop|fall|dip|decline|rise|returns?|p&l|pnl|growth|performance|down|up)';
const PART = new RegExp(`(?:\\b(?:how much|percent|percentage|pct|share|part|portion|fraction|slice|proportion)|%) of\\b.*\\b${MOVE}\\b`);
const partOfMove = (q) => (q.has('SHAREOF') || PART.test(q.lower)) && !(q.syms.length && q.groups.length) && !q.tokens.some((t, i) => ['SYM', 'GROUP'].includes(t.tag) && ['GAIN', 'LOSS', 'CHANGE'].includes(q.tokens[i + 1]?.tag));
/** Whose side a comparison is on: "who did better, me or VOO" is about you, not your holdings. */
const meSide = (q) => /\b(?:me|i|my (?:whole |entire |total )?(?:account|portfolio))\b (?:or|vs\.?|versus|against|and|than)\b|\b(?:or|vs\.?|versus|against|than) (?:me|i|my (?:whole |entire |total )?(?:account|portfolio))\b/.test(q.lower);
/** "What beat VOO", "did anything beat the market": which holdings did. */
const whatBeat = (q) => /^(?:so |and |but |ok )?(?:(?:did|does|do|has|have|is|are) )?(?:what|whats|what else|which|who|anything|any|any of|something|everything|all)\b/.test(q.lower) && !/^what (?:if|percent|percentage|share|did i|did my|has my|have i)\b/.test(q.lower);
const onlyTags = (q, ...tags) => q.tokens.every((t) => tags.includes(t.tag));
const amountIsMoney = (n) => n.unit === 'usd' || (n.unit === 'plain' && n.v >= 20);
const hasOther = (t) => !!t && (t.today || t.yesterday || /^(this|last) (week|month|quarter|year)$/.test(t.label));

export const HISTORY = [
  // A period as the whole question: "today", "this month", "how was last week".
  { id: 'just-period', need: 'TIME', may: 'PORTFOLIO', time: (t) => !t.future, read: (q) => `how your account changed ${q.time.today ? 'today' : when(q)}`, run: justPeriod, if: (q) => q.tokens.length <= 2 && !(q.time.ago && q.has('PORTFOLIO')) && !/\b(?:do|did|does|should|can|will)\b/.test(q.lower) },
  // "Crypto this month", "what did my ETFs do yesterday".
  { id: 'group-period', need: 'GROUP TIME', time: (t) => !t.future, read: (q) => `how your ${NAMED[q.groups[0]]} did ${q.time.today ? 'today' : when(q)}`, run: groupPeriod, if: (q) => q.tokens.length === 2 && !/\b(?:should|can|will|buy)\b/.test(q.lower) },
  { id: 'compare-periods', need: 'TIME', may: `${T} PRICE SYM GROUP`, uses: 'THAN DIFF MORE LESS OVER UNDER LAST WHICH PCT DAY BEAT CASH', syms: [0, 1], groups: [0, 1], maxTimes: 2, time: (t) => !t.future, rank: 6, read: (q) => (q.times.length === 2 ? `${periodName(q.times[0])} against ${periodName(q.times[1])}` : `${periodName(q.time)} against the ${q.time.today ? 'day' : q.time.unit ?? 'day'} ${q.time.label.startsWith('last') || q.time.yesterday ? 'after' : 'before'}`), run: comparePeriods,
    if: (q) => q.times.every((t) => !t.future) && (!q.has('CASH') || (thenAndNow(q) && !q.syms.length && !q.groups.length)) && !(q.syms.length && (q.groups.length || q.has('PORTFOLIO'))) && !q.has('NOT') && lows(q, 'BEAT').every((w) => /better than|worse than/.test(w)) && (!q.has('LAST') || /\b(?:than|vs|versus|to|with|or) last\W*$/.test(q.lower))
      && (q.times.length === 2 ? q.has('THAN', 'DIFF', 'MORE', 'LESS', 'BEAT') : hasOther(q.time) && !q.syms.length && !q.groups.length && !q.has('OVER', 'UNDER', 'DIFF') && (q.has('LAST') ? q.has('THAN', 'BEAT') : !q.has('THAN') && lows(q, 'MORE').concat(lows(q, 'LESS')).some((w) => /^(better|worse)$/.test(w)))) },
  { id: 'today-vs-day', need: 'TIME DAY BIGGEST|SMALLEST', may: 'PORTFOLIO', uses: 'THAN DAY BIGGEST SMALLEST', time: (t) => !!t.today, rank: 6, read: () => 'today against your best or worst day', run: againstDay, if: (q) => ['best', 'worst'].includes(endOf(q)) && (q.has('THAN') || /^\W*(is|was) today\b/.test(q.lower)) },
  { id: 'worse-off', need: 'WORSEOFF TIME', may: 'PORTFOLIO', uses: 'THAN', time: past, rank: 2, read: (q) => `how your account changed ${when(q)}`, run: worseOff, if: (q) => q.has('THAN') && q.time.kind === 'point' },
  { id: 'over-amount', need: 'TIME NUM OVER|UNDER GAIN|LOSS|CHANGE|RISE|FALL', may: `${T} SYM GROUP`, uses: 'OVER UNDER PCT', syms: [0, 1], groups: [0, 1], time: past, rank: 4, read: (q) => `whether ${whoseOf(q)} moved ${q.has('OVER') ? 'more' : 'less'} than that ${q.time.today ? 'today' : when(q)}`, run: overAmount,
    if: (q) => YES(q) && (q.nums[0].unit === 'pct' || amountIsMoney(q.nums[0])) && q.has('OVER') !== q.has('UNDER') && !(q.syms.length && q.groups.length) && !anything(q) },
  { id: 'share-of-move', need: 'TIME SYM|GROUP', may: T, uses: 'PCT SHAREOF', syms: [0, 5], groups: [0, 1], time: past, rank: 7, read: (q) => `how much of the move ${q.time.today ? 'today' : when(q)} came from ${q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : `your ${NAMED[q.groups[0]]}`}`, run: shareOfMove,
    if: (q) => partOfMove(q) && q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'SHAREOF') },
  { id: 'by-holding', need: 'TIME LIST CHANGE|SHAREOF|GAIN', may: `${T} SHAREOF COMPANY`, uses: 'LIST', time: past, rank: 4, read: (q) => `each holding’s move ${q.time.today ? 'today' : when(q)}`, run: byHolding, if: (q) => q.has('CHANGE', 'SHAREOF') || (up(q) && down(q)) },
  { id: 'cost-me', need: 'COST TIME', may: 'HOWMUCH SYM GROUP HAVE HOLDINGS TOTAL', syms: [0, 1], groups: [0, 1], time: past, rank: 4, read: (q) => `what ${whoseOf(q)} lost you ${q.time.today ? 'today' : when(q)}`, run: costMe,
    if: (q) => /\bcost me\b/.test(q.lower) && !(q.syms.length && q.groups.length) && (q.syms.length || q.groups.length || /\b(?:today|yesterday|week|month) (?:has |have |had |did )?cost me\b|\bdid (?:today|yesterday|this week|last week|this month|last month) cost me\b/.test(q.lower)) },
  { id: 'average-value', need: 'AVG PORTFOLIO|WORTH', may: 'PORTFOLIO WORTH TIME TOTAL HOWMUCH EVER', uses: 'DAY', time: (t) => past(t) && t.kind === 'span', rank: 2, read: (q) => `your account’s average value ${q.time ? periodText(q.time) : 'in my snapshots'}`, run: averageValue, if: (q) => q.has('WORTH') || !!q.time },
  { id: 'days-above', need: 'NUM', may: 'PORTFOLIO WORTH TIME HAVE IT EVER REACH CROSS TOTAL', uses: 'OVER UNDER HOWMANY DAY LAST WHEN FIRST', time: (t) => past(t) && t.kind === 'span', rank: 4, read: (q) => `days your account was ${q.has('UNDER') ? 'under' : 'over'} ${money(q.nums[0].v)}`, run: daysAbove,
    if: (q) => (q.nums[0].unit === 'usd' || (q.nums[0].unit === 'plain' && q.nums[0].v >= 1000)) && !(q.has('OVER') && q.has('UNDER')) && (
      (q.has('HOWMANY') && q.has('DAY') && q.has('OVER', 'UNDER')) || (q.has('LAST') && q.has('OVER', 'UNDER') && /\blast time\b|\blast (?:over|under|above|below)\b/.test(q.lower))
      || (YES(q) && q.has('EVER') && (q.has('OVER', 'UNDER') || CROSSED.test(q.text))) || (q.has('WHEN') && !q.has('LAST') && CROSSED.test(q.text) && /\b(?:did|was|were|first|date|have)\b/.test(q.lower))) },
  { id: 'price-high-low', need: 'SYM PEAK|TROUGH|BIGGEST|SMALLEST', may: 'PRICE HOWMUCH PEAK TROUGH EVER HAVE REACH OFF TIME CHANGE', uses: 'BIGGEST SMALLEST WHEN OVER UNDER PCT', time: (t) => past(t) && t.kind === 'span', rank: 3, read: (q) => `the ${q.has('TROUGH', 'SMALLEST') ? 'lowest' : 'highest'} price of ${q.syms[0].symbol} I’ve saved`, run: priceHighLow,
    if: (q) => (q.has('PEAK', 'TROUGH') || ((q.has('PRICE') || /\b(?:has|have) (?:been|gone)\b/.test(q.lower)) && /\b(?:highest|lowest)\b/.test(q.lower))) && !(q.has('PEAK', 'BIGGEST') && q.has('TROUGH', 'SMALLEST')) && !/\b(?:i|we)\b/.test(q.lower) },
  { id: 'last-this', need: 'LAST PEAK|TROUGH', may: 'PORTFOLIO WORTH PEAK TROUGH HAVE', uses: 'WHEN', rank: 3, read: (q) => `when your account was last this ${q.has('TROUGH') ? 'low' : 'high'}`, run: lastThis, if: (q) => /\bthis (?:low|high)\b/.test(q.lower) && !(q.has('PEAK') && q.has('TROUGH')) },
  { id: 'back-to-peak', need: 'PEAK NEED|REBALANCE|RISE|REACH|BREAKEVEN|GAIN|OFF', may: 'HOWMUCH PORTFOLIO WORTH GAIN EVER REBALANCE NEED RISE REACH BREAKEVEN HAVE', uses: 'PCT MORE', rank: 3, read: () => 'how far your account is from its highest saved value', run: backTo, if: (q) => /\bback\b|\bneed|\bhave to\b|\bmust\b|\brecover\b/.test(q.lower) },
  { id: 'make-back', need: 'BREAKEVEN|NEED LOSS|FALL TIME', may: 'HOWMUCH PORTFOLIO BREAKEVEN NEED GAIN LOSS RISE', uses: 'PCT', time: past, rank: 4, read: (q) => `what it takes to make back ${q.time.today ? 'today' : when(q)}`, run: backTo, if: (q) => /\b(?:back|recover|even)\b/.test(q.lower) },
  { id: 'best-week', need: 'PERIODS BIGGEST|SMALLEST', may: 'PORTFOLIO SYM GROUP GAIN LOSS CHANGE TIME EVER HAVE HOWMUCH', uses: 'BIGGEST SMALLEST WHICH WHEN', syms: [0, 1], groups: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 3, read: (q) => `your ${endOf(q)} ${lows(q, 'PERIODS')[0]}`, run: bestWeek, if: (q) => ['best', 'worst', 'both'].includes(endOf(q)) && !(q.syms.length && q.groups.length) && lows(q, 'PERIODS').length === 1 },
  { id: 'what-beat', need: 'BENCH|SYM BEAT|THAN|OVER|UNDER', may: `${T} HOLDINGS GROUP COMPANY BENCH SYM BEAT SINCEBUY`, uses: 'THAN MORE LESS OVER UNDER WHICH LIST', syms: [0, 1], groups: [0, 1], time: (t) => !t.future, rank: 5, read: (q) => `holdings against ${q.syms[0]?.symbol ?? 'the market fund you hold'}, ${q.time ? (q.time.today ? 'today' : when(q)) : 'since you bought'}`, run: betterThanFund,
    if: (q) => whatBeat(q) && !meSide(q) && !q.has('WORTH', 'PORTFOLIO') && (q.has('BEAT') || (direction(q) !== null && q.has('GAIN', 'RISE', 'FALL', 'LOSS'))) },
  { id: 'account-change', need: 'TIME', may: `${T} PRICEGAIN DEPOSIT`, uses: 'NOT THAN DIFF PCT', rank: 2, time: past, read: (q) => `how your account changed ${when(q)}`, run: accountChange,
    if: (q) => (q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'PRICEGAIN') || (q.has('THAN') && q.has('PORTFOLIO', 'WORTH', 'HAVE')) || (q.has('PORTFOLIO') && /^\W*(how'?s|how (is|are|was|has))\b/i.test(q.text) && !q.has('WORTH', 'HAVE', 'HOWMUCH'))) && (!q.has('DIFF') || q.has('THAN')) && !anything(q) && thanOk(q) && (!q.has('NOT') || (q.has('DEPOSIT') && !lows(q, 'NOT').some((w) => /never|don|didn|isn|aren/.test(w)) ))
      && (!q.has('PCT') || !q.has('DEPOSIT') || q.has('NOT')) && !lows(q, 'GAIN').some((w) => /^(earned|earn)$/.test(w)) },
  { id: 'cash-change', need: 'TIME CASH GAIN|LOSS|CHANGE|RISE|FALL', may: T, uses: 'CASH NOT THAN PCT', time: past, read: (q) => `how your ${q.has('NOT') ? 'holdings' : 'cash'} changed ${when(q)}`, run: cashChange, if: (q) => thanOk(q) && (!q.has('PCT') || q.has('NOT')) && !/\b(don|didn|isn|aren|never)/i.test(lows(q, 'NOT').join(' ')) && (q.has('NOT') || !lows(q, 'GAIN').some((w) => /^(made|make|making|earned|earn)$/.test(w))) },
  { id: 'symbol-change', need: 'SYM TIME', may: `${T} PRICE SHARES`, uses: 'PCT THAN', syms: [1, 6], time: past, rank: 2, read: (q) => `how ${joinAnd(q.syms.map((s) => s.symbol))} moved ${when(q)}`, run: symbolChange,
    // "NVDA this month" alone asks how it did.
    // "Is my account doing as well as VOO" isn't about VOO alone.
    if: (q) => thanOk(q) && (!q.has('PORTFOLIO') || /\bin my (portfolio|account)\b/i.test(q.text)) && (q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL') || q.tokens.length === q.syms.length + 1) && (q.syms.length === 1 || !q.has('THAN', 'TOTAL', 'PORTFOLIO')) },
  { id: 'group-change', need: 'GROUP TIME GAIN|LOSS|CHANGE|RISE|FALL', may: T, uses: 'PCT THAN', time: past, read: (q) => `how your ${NAMED[q.groups[0]]} did ${when(q)}`, run: groupChange, if: thanOk },
  { id: 'movers', need: 'TIME BIGGEST|SMALLEST|WINNERS|WORSTS', may: `${T} WHICH GROUP COMPANY WINNERS WORSTS`, uses: 'BIGGEST SMALLEST PCT NUM LIST', groups: [0, 1], nums: [0, 1], time: past, rank: 1, read: (q) => `which holdings moved ${when(q)}, ${endOf(q)} first`, run: movers,
    if: (q) => n1(q) && (q.has('GAIN', 'LOSS', 'WINNERS', 'WORSTS', 'CHANGE', 'RISE', 'FALL') || (!q.has('WORTH', 'PORTFOLIO') && [...lows(q, 'BIGGEST'), ...lows(q, 'SMALLEST')].every((w) => /^(best|worst)$/.test(w) || (/^(top|bottom)$/.test(w) && q.has('GROUP', 'COMPANY'))))) && !biggestHolding(q) && (!q.has('PCT') || !q.has('PORTFOLIO')) },
  { id: 'what-moved', need: 'MOVERS|CHANGE|WHY', may: `PORTFOLIO HOLDINGS TIME WHICH HOWMUCH GROUP GAIN LOSS RISE FALL ALL COMPANY WORTH WHY`, uses: 'MOVERS BIGGEST NUM LIST', groups: [0, 1], nums: [0, 1], time: (t) => !t.future, rank: 3, read: (q) => `what moved your money ${q.time ? (q.time.today ? 'today' : when(q)) : 'today'}`, run: whatMoved,
    if: (q) => n1(q) && (q.has('MOVERS') || (q.has('WHY') && !!q.time && q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL')) || (/^\W*what('?s)?\b/i.test(q.text) && q.has('CHANGE') && !q.has('HOWMUCH', 'BIGGEST') && !q.groups.length)) },
  { id: 'side-over', need: 'TIME GAIN|LOSS|RISE|FALL', may: 'SHARES GAIN LOSS RISE FALL HAVE HOLDINGS GROUP COMPANY PORTFOLIO ALL', uses: 'HOWMANY LIST WHICH', groups: [0, 1], time: (t) => !t.future, rank: 3, read: (q) => `which holdings are ${down(q) ? 'down' : 'up'} ${q.time.today ? 'today' : when(q)}`, run: sideOver, if: (q) => up(q) !== down(q) && (anything(q) || (!q.time.today && q.has('WHICH', 'HOWMANY', 'LIST') && q.has('GROUP', 'HOLDINGS', 'COMPANY', 'WHICH'))) },
  { id: 'value-on', need: 'TIME WORTH|HOWMUCH|HAVE|PRICE|SHARES|CASH|CLOSE', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL PRICE SHARES HOLDINGS SYM IT', uses: 'CASH HOWMANY CLOSE', syms: [0, 1], time: (t) => !t.today && !t.future, read: (q) => `what ${q.syms[0] ? q.syms[0].symbol : q.has('CASH') ? 'your cash' : 'your account'} was ${periodText(q.time)}`, run: valueOn,
    if: (q) => !ownedWhat(q) && (q.syms.length ? q.has('WORTH', 'HAVE', 'PRICE', 'SHARES', 'HOWMUCH') || (q.has('CLOSE') && q.time.kind === 'point') : !q.has('PRICE', 'SHARES', 'HOWMANY') && q.has('WORTH', 'HAVE', 'CASH', 'PORTFOLIO')) && !(q.has('HOLDINGS') && !q.syms.length) },
  { id: 'high-low', need: 'PEAK|TROUGH|BIGGEST|SMALLEST|RANGED', may: 'IT RANGED PORTFOLIO WORTH HOWMUCH TOTAL TIME OFF HAVE CHANGE LOSS GAIN FALL PEAK TROUGH EVER HOLDINGS REACH', uses: 'BIGGEST SMALLEST WHEN UNDER OVER PCT', time: (t) => !t.future && !t.today && t.kind === 'span', rank: 1, read: (q) => `the ${q.has('TROUGH', 'SMALLEST') && !q.has('PEAK') ? 'lowest' : 'highest'} value I’ve saved`, run: highLow,
    if: (q) => !q.has('HOLDINGS') && (!lows(q, 'RANGED').includes('range') || q.has('PORTFOLIO', 'WORTH', 'TIME')) && (q.has('PEAK', 'TROUGH', 'RANGED') || (/\bat (?:its|the) (?:highest|lowest)\b/.test(q.lower) && q.has('PORTFOLIO')) || (/^\W*is (this|it|that)\b.*\b(highest|lowest)\b/i.test(q.text) && onlyTags(q, 'BIGGEST', 'SMALLEST', 'IT', 'TIME', 'EVER', 'PORTFOLIO', 'WORTH')) || (/\b(highest|lowest|most|least|max\w*|min\w*|biggest|largest)\b( (total |account |portfolio )?(value|balance|worth)|.*\b(my|the) (account|portfolio|balance)\b.*\b(been|had|was|hit|reached|worth)\b)/i.test(q.text) && q.has('WORTH', 'PORTFOLIO') && !q.has('GAIN', 'LOSS', 'CHANGE', 'FALL'))) },
  { id: 'best-day', need: 'DAY|TIME|WHEN BIGGEST|SMALLEST', may: 'PORTFOLIO GAIN LOSS CHANGE RISE FALL TIME HOWMUCH EVER HAVE SYM TOTAL HOLDINGS', uses: 'BIGGEST SMALLEST WHEN PCT', syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 2, read: (q) => `the ${endOf(q)} day I’ve saved`, run: bestDay, if: (q) => (q.has('DAY') || oneDay(q) || (lows(q, 'WHEN').some((w) => /day/.test(w)) && (q.has('GAIN', 'LOSS') || /\b(?:best|worst)\b/.test(q.lower)))) && ['best', 'worst', 'both'].includes(endOf(q)) },
  { id: 'count-days', need: 'DAY|BADDAYS|GOODDAYS HOWMANY GAIN|LOSS|RISE|FALL|BADDAYS|GOODDAYS', may: 'BADDAYS GOODDAYS PORTFOLIO HAVE TIME SYM TOTAL', uses: 'HOWMANY DAY', syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 2, read: () => 'how many days were up or down', run: countDays, if: (q) => !/\bsince\b/i.test(q.text) || !!q.time },
  { id: 'streak', need: 'STREAK', may: 'BADDAYS GOODDAYS PORTFOLIO HAVE TIME SYM GAIN LOSS RISE FALL EVER HOWLONG', uses: 'HOWMANY BIGGEST SMALLEST DAY', syms: [0, 1], time: (t) => past(t) && t.kind === 'span', rank: 1, read: () => 'days up or down in a row', run: streak, if: (q) => !q.time || /\b(longest|most|biggest|best|worst)\b/i.test(q.text) },
  { id: 'versus', need: 'TIME BENCH|SYM|GROUP', may: `${T} BENCH SYM GROUP BEAT PRICE COMPARED`, uses: 'THAN DIFF MORE LESS OVER UNDER NOT DEPOSIT PCT WHICH OTHER', syms: [0, 2], groups: [0, 2], time: (t) => !t.future, rank: 3, read: (q) => `${joinAnd((sides(q) ?? []).map((k) => ({ me: 'your account', market: 'the market', rest: 'the rest of your holdings' })[k] ?? (k.startsWith('group:') ? `your ${NAMED[k.slice(6)]}` : k)))} compared ${q.time.today ? 'today' : when(q)}`, run: versus,
    // Deposits are always left out, so "ignoring what I added" is acted on; any other "not" isn't.
    if: (q) => versusIs(q) && (!q.has('OTHER') || lows(q, 'OTHER').some((w) => /^(rest|others?|else)$/.test(w))) && (!q.has('WHICH') || meSide(q) || (two(q) === 2 && q.syms.length + new Set(q.groups).size === 2)) && (q.has('BENCH', 'BEAT') || two(q) === 2 || q.syms.some((s) => BROAD_FUNDS.includes(s.symbol))) && two(q) >= 1 && two(q) <= 2 && !(q.syms.length === 1 && two(q) === 1 && !q.has('BEAT') && !BROAD_FUNDS.includes(q.syms[0].symbol))
      && !(q.time.today && new Set(q.groups).size === 2) && !(two(q) === 2 && meToo(q) && !/\bfor me\b/i.test(q.text) && !q.has('OTHER')) && (q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'BEAT', 'BENCH') || !q.has('WORTH', 'HAVE', 'HOWMUCH', 'PRICE')) && (q.has('NOT') ? q.has('DEPOSIT') && lows(q, 'NOT').every((w) => /ignor|counting|including|leav|exclud|without|minus|except/.test(w)) : !q.has('DEPOSIT')) },
  { id: 'market-change', need: 'BENCH TIME', may: 'GAIN LOSS CHANGE RISE FALL HOWMUCH BENCH', uses: 'PCT', time: (t) => !t.future, read: (q) => `the market ${q.time.today ? 'today' : when(q)}`, run: marketChange, if: (q) => direction(q) === 0 && !/\b(i|me|my)\b/i.test(q.text) },
  { id: 'versus-when', need: 'BENCH|BEAT|SYM', may: `${T} BENCH SYM BEAT`, uses: 'THAN DIFF MORE LESS OVER UNDER WHICH COMPARED', syms: [0, 2], time: () => false, rank: -1, read: () => 'you against the market', run: noPeriod, if: (q) => (versusIs(q) || q.has('COMPARED')) && !q.has('SINCEBUY') && (!q.has('WHICH') || meSide(q)) },
  { id: 'better-than-fund', need: 'WHICH|LIST|HOWMANY|HOLDINGS BENCH|SYM BEAT|THAN|OVER|UNDER', may: `${T} GROUP HOLDINGS BENCH SYM BEAT SINCEBUY COMPANY`, uses: 'WHICH LIST HOWMANY THAN MORE LESS OVER UNDER', syms: [0, 1], groups: [0, 1], time: (t) => !t.future, rank: 4, read: (q) => `holdings against the market fund you hold, ${q.time ? (q.time.today ? 'today' : when(q)) : 'since you bought'}`, run: betterThanFund,
    if: (q) => (q.has('BENCH') || BROAD_FUNDS.includes(q.syms[0]?.symbol)) && q.has('WHICH', 'LIST', 'HOWMANY') && !q.has('WORTH') && !meSide(q) },
];

/** "How much is my biggest holding up": the largest one, not the one that gained most. */
function biggestHolding(q) {
  const at = q.tokens.findIndex((t) => t.tag === 'BIGGEST' || t.tag === 'SMALLEST');
  return at >= 0 && /^(biggest|largest|smallest|top|main|heaviest|tiniest|single biggest|single largest|biggest single|largest single)$/.test(q.tokens[at].low) && ['HOLDINGS', 'GROUP', 'COMPANY'].includes(q.tokens[at + 1]?.tag) && q.tokens.slice(at + 2).some((t) => ['GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL'].includes(t.tag)) && !/\b(which|who)\b/i.test(q.text);
}
