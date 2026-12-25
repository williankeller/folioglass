// Ask's calculations about change: the account, its cash, a holding or a group
// over a period, and which holdings moved most. Deposits and trades are never
// counted as gains. Pure functions; see calculator.js.

import { splitsBetween } from './history.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, upDown, usd, per, num, day, needHome, needActivity, heldOrSay, notHeld, Decline, changeOver,
  chartPeriod, daysApart, addsUp, r2, DAY_MS as DAY,
} from './calc-kit.js';
import {
  KIND, NAMED, source, lows, spanOf, when, is, needWhole, needSure, yesNo, priceMove, todayMoves, oneOf, movesIn, said, itemValues, down, up, endOf, cap,
  moveOver, whoseOf,
} from './calc-moves.js';

// ---- The whole account ------------------------------------------------------------------

export function accountChange(q, book) {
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
export function cashChange(q, book) {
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

export function symbolChange(q, book) {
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
  const { item } = q.time.event ?? {};
  if (item?.symbol === symbol && item.price > 0) return sinceTrade(q, book, item);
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

/** "NVDA since my last buy": from the price of that trade to the price now. */
function sinceTrade(q, book, item) {
  const { symbol, price: paid } = item;
  const { price, quantity } = heldOrSay(book, symbol);
  const around = book.records.filter((r) => r.readAt <= item.date + DAY).at(-1) ?? book.records[0];
  const split = around && splitsBetween(around, book.records.at(-1), book.records)[`${heldOrSay(book, symbol).kind}:${symbol}`];
  if (split) throw new Decline('not-in-data', `${symbol} split its shares after that trade, so its price then and now can’t be compared directly.`);
  const p = (price / paid - 1) * 100;
  const n = item.kind === 'buy' ? Math.min(item.shares ?? 0, quantity) : 0;
  return {
    headline: `${yesNo(q, p)}${symbol} is ${upDown(p)} ${pct(Math.abs(p))} ${q.time.label}: from the ${money(paid)} you ${item.kind === 'buy' ? 'paid' : 'sold at'} to ${money(price)} now.${n ? ` That’s ${signed(n * (price - paid))} on ${n === 1 ? 'that one' : `those ${qty(n)}`}, and ${signed(quantity * (price - paid))} across all ${qty(quantity)} you hold.` : ''}`,
    values: [per(`${symbol} price`, p), usd('Per share', price - paid), ...(n ? [usd('On those shares', n * (price - paid)), usd('On all you hold', quantity * (price - paid))] : []), usd('Price then', paid), usd('Price now', price)],
    steps: [`${money(price)} ÷ ${money(paid)} − 1 = ${spct(p, 2)}`], source: 'The trade on your History page, and the price now',
  };
}

export function groupChange(q, book) {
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

export function movers(q, book) {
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
export function whatMoved(q, book) {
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
export function sideOver(q, book) {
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

/** "This month", "yesterday": the period alone asks how the account did in it. */
export function justPeriod(q, book) {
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

export function groupPeriod(q, book) {
  if (!q.time.today) return groupChange(q, book);
  const m = moveOver(q, book, q.time);
  const g = NAMED[q.groups[0]];
  if (!m.items.length) return { headline: `You don’t hold any ${g}.`, values: [], steps: [] };
  return { headline: `Your ${g} ${q.groups[0] === 'Crypto' ? 'is' : 'are'} ${upDown(m.dollars)} ${money(Math.abs(m.dollars))} (${spct(m.pct, 2)}) today${m.items.length > 1 ? `: ${joinAnd(m.items.slice(0, 6).map(said))}` : ''}.`, values: [usd('Today', m.dollars), per('Today', m.pct), ...itemValues(m.items)], steps: m.items.map((i) => `${i.symbol}: ${signed(i.dollars)}`) };
}

/** "Did I lose more than 500 today": a yes or no, with the figure. */
export function overAmount(q, book) {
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
export function shareOfMove(q, book) {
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
export function byHolding(q, book) {
  const m = moveOver({ ...q, syms: [] }, book, spanOf(q, book));
  const items = [...m.items].sort((a, b) => b.dollars - a.dollars);
  const total = items.reduce((n, i) => n + i.dollars, 0);
  return { headline: `${cap(q.time.today ? 'today' : when(q))}, by holding: ${joinAnd(items.map(said))}. Together ${signed(total)} from price moves.`, values: [usd('Together', total), ...itemValues(items)], steps: items.map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct, 2)})`), notes: m.notes, ...(m.source ? { source: m.source } : {}) };
}

/** "How much has NVDA cost me today": what its price took, unless you bought some in that time. */
export function costMe(q, book) {
  const time = spanOf(q, book);
  const w = q.time.today ? 'today' : when(q);
  const m = moveOver(q, book, time);
  const sym = q.syms[0]?.symbol;
  const bought = (book.activity ?? []).filter((a) => a.kind === 'buy' && a.status === 'done' && a.date >= q.time.from && a.date <= q.time.to && (!sym || a.symbol === sym));
  if (sym && bought.length) throw new Decline('unclear', `Do you mean what you paid for the ${sym} you bought ${w}, or what its price did? You bought ${money(bought.reduce((n, a) => n + a.amount, 0))}, and its price moved ${signed(m.dollars)} on your shares.`);
  const who = whoseOf(q);
  return { headline: m.dollars < 0 ? `${cap(who)} cost you ${money(-m.dollars)} ${w}: ${q.groups.length && q.groups[0] !== 'Crypto' ? 'they’re' : 'it’s'} down ${pct(Math.abs(m.pct), 2)}.` : `${cap(who)} didn’t cost you anything ${w}: ${q.groups.length && q.groups[0] !== 'Crypto' ? 'they’re' : 'it’s'} up ${money(m.dollars)} (${spct(m.pct, 2)}).`, values: [usd('Change', m.dollars), per('Change', m.pct)], steps: m.items.map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct, 2)})`), notes: m.notes, ...(m.source ? { source: m.source } : {}) };
}
