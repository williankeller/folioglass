// Ask's calculations over time, from saved snapshots (and Robinhood's own chart
// periods when they were read): change, highs and lows, movers, and how you did
// against a broad fund. Deposits and trades are never counted as gains.
// Pure functions; see calculator.js.

import { contributions, BROAD_FUNDS } from './moves.js';
import { money, signed, pct, spct, joinAnd, upDown, usd, per, num, date, day, needHome, needAllReturns, heldOrSay, notHeld, Decline, changeOver, spanText, recordTotal, chartPeriod, bracket, r2 } from './calc-kit.js';
import { bestWorst } from './calc-returns.js';

const past = (t) => !t.future && !t.today;
const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
/** "Yesterday" or a single day in the past: the change during that day. "Three days ago": since then. */
const asSpan = (t, book) => (t.kind === 'point' && t.ago ? { ...t, to: book.now, label: `since ${t.label}` } : t);
const saved = 'Snapshots Folioglass saved each time it read your home page';

/** Robinhood's own figure for a chart period, asked for once if the panel can read it. */
function chartFor(book, symbol, time) {
  const period = chartPeriod(time);
  if (!period) return null;
  const c = book.charts[`${symbol}:${period}`];
  if (c) return { ...c, period };
  if (book.charts.canRead && !(`${symbol}:${period}` in book.charts)) throw new Decline('missing', `I need ${symbol}’s ${period} change from its Robinhood chart.`, { need: { chart: { symbol, period } } });
  return null;
}

function accountChange(q, book) {
  const c = changeOver(book, asSpan(q.time, book));
  const gain = q.has('GAIN', 'LOSS') && !q.has('CHANGE');
  const parts = `${signed(c.priceEffect)} from price moves, ${signed(c.shareEffect)} from buys and sells, ${signed(c.cashChange)} in cash`;
  const quiet = Math.abs(c.shareEffect) < 0.01 && Math.abs(c.cashChange) < 0.01;
  return {
    headline: gain && !quiet ? `Price moves ${c.priceEffect < 0 ? 'cost you' : 'made you'} ${money(Math.abs(c.priceEffect))} (${spct(c.pricePct)}) ${spanWords(q.time)}. In total your account is ${upDown(c.change)} ${money(Math.abs(c.change))} (${spct(c.changePct)}), including money and shares moved in or out.`
      : `Your account is ${upDown(c.change)} ${money(Math.abs(c.change))} (${spct(c.changePct)}) ${spanWords(q.time)}${quiet ? '' : `: ${parts}`}.`,
    values: [usd('Change', c.change), per('Change', c.changePct), usd('From price moves', c.priceEffect), per('From price moves', c.pricePct), usd('Buys and sells', c.shareEffect), usd('Cash', c.cashChange)],
    steps: [`${day(c.from)}: ${money(c.totalBefore)}`, `${c.now ? 'Now' : day(c.to)}: ${money(c.totalAfter)}`, `Difference: ${signed(c.change)}`, `Split: ${parts}`],
    notes: quiet ? [] : ['A deposit isn’t a gain, so price moves are shown on their own.'], source: `${saved} (${spanText(c)})`,
  };
}
const spanWords = (t) => (t.ago ? `since ${t.label}` : /^(the|[A-Z])/.test(t.label) ? `in ${t.label}` : t.label);

function symbolChange(q, book) {
  const { symbol } = q.syms[0];
  const time = asSpan(q.time, book);
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  const chart = chartFor(book, symbol, time);
  if (chart) {
    return { headline: `${symbol}’s price is ${upDown(chart.pct)} ${pct(Math.abs(chart.pct), 2)} (${signed(chart.amount)} a share) in ${time.label}.`, values: [per(`${symbol} price`, chart.pct), usd('Per share', chart.amount)], steps: [`Robinhood’s ${chart.period} chart for ${symbol}: ${signed(chart.amount)} (${spct(chart.pct, 2)})`], notes: ['That’s the share price, not your own return since you bought.'] };
  }
  const c = changeOver(book, time);
  const h = c.holdings.find((x) => x.symbol === symbol);
  if (!h || h.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${symbol} for all of that time, so I don’t have both prices.`);
  return {
    headline: `${symbol} is ${upDown(h.priceChangePct)} ${pct(Math.abs(h.priceChangePct))} ${spanWords(q.time)}, from ${money(h.priceBefore)} to ${money(h.priceAfter)}: ${signed(h.priceEffect)} on the shares you held.`,
    values: [per(`${symbol} price`, h.priceChangePct), usd(`${symbol} on your shares`, h.priceEffect), usd('Per share', h.priceAfter - h.priceBefore)],
    steps: [`${money(h.priceAfter)} ÷ ${money(h.priceBefore)} − 1 = ${spct(h.priceChangePct, 2)}`, `${h.sharesBefore} shares × (${money(h.priceAfter)} − ${money(h.priceBefore)}) = ${signed(h.priceEffect)}`], source: `${saved} (${spanText(c)})`,
  };
}

function moversOver(q, book) {
  const c = changeOver(book, asSpan(q.time, book));
  const g = q.groups[0];
  const all = c.holdings.filter((h) => h.priceChangePct != null).map((h) => ({ symbol: h.symbol, kind: h.kind, dollars: h.priceEffect, pct: h.priceChangePct }));
  const items = g && g !== 'Stocks' ? all.filter((i) => i.kind === KIND[g]) : all;
  if (!items.length) return { headline: `You don’t hold any ${g}.`, values: [], steps: [] };
  const worst = q.has('LOSS', 'WORSTS', 'SMALLEST', 'FALL') && !q.has('GAIN');
  return { ...bestWorst(items, worst, spanWords(q.time), { n: Math.min(q.nums[0]?.v ?? 1, items.length) }), steps: [...items].sort((a, b) => b.dollars - a.dollars).map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct)})`), notes: ['Counted from price moves on the shares you held at the start, not from buys.'], source: `${saved} (${spanText(c)})` };
}

function whatMoved(q, book) {
  needHome(book);
  const c = q.time && !q.time.today ? changeOver(book, asSpan(q.time, book)) : null;
  const items = c ? c.holdings.map((h) => ({ symbol: h.symbol, dollars: h.priceEffect, pct: h.priceChangePct })) : contributions(book.snap, { mode: 'today' }).items;
  const total = items.reduce((n, i) => n + i.dollars, 0);
  const top = [...items].sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars)).slice(0, 3);
  return {
    headline: `Price moves ${total < 0 ? 'cost you' : 'made you'} ${money(Math.abs(total))} ${c ? spanWords(q.time) : 'today'}. The biggest were ${joinAnd(top.map((i) => `${i.symbol} ${signed(i.dollars)}${i.pct != null ? ` (${spct(i.pct)})` : ''}`))}.`,
    values: [usd('Price moves', total), ...top.map((i) => usd(i.symbol, i.dollars))], steps: items.map((i) => `${i.symbol}: ${signed(i.dollars)}`), ...(c ? { source: `${saved} (${spanText(c)})` } : {}),
  };
}

function valueOn(q, book) {
  const t = q.time;
  const { base } = bracket(book, { ...t, from: t.to, to: book.now, rolling: false });
  const v = base.accountValue ?? recordTotal(base);
  if (new Date(base.readAt).toDateString() !== new Date(t.from).toDateString()) throw new Decline('not-in-data', `I didn’t save a snapshot on ${day(t.from)}. The closest before it, on ${day(base.readAt)}, was ${money(v)}.`);
  return { headline: `Your account was worth ${money(v)} on ${day(base.readAt)}.`, values: [usd('Account value', v)], steps: [`Last snapshot saved that day: ${money(v)}`], source: saved };
}

function highLow(q, book) {
  const a = needHome(book);
  const low = q.has('TROUGH') || (q.has('SMALLEST') && !q.has('PEAK'));
  const from = q.time ? q.time.from : -Infinity;
  const to = q.time ? q.time.to : Infinity;
  if (q.time) bracket(book, q.time);
  const rows = book.records.filter((r) => r.readAt >= from && r.readAt <= to).map((r) => ({ at: r.readAt, v: r.accountValue ?? recordTotal(r) }));
  const now = book.snap.accountValue ?? a.total;
  if (rows.length < 2) throw new Decline('not-in-data', 'I don’t have enough saved snapshots for that yet.');
  const best = rows.reduce((x, r) => ((low ? r.v < x.v : r.v > x.v) ? r : x));
  const diff = now - best.v;
  return {
    headline: `The ${low ? 'lowest' : 'highest'} value I’ve saved is ${money(best.v)}, on ${day(best.at)}. You’re ${Math.abs(diff) < 0.005 ? 'there now' : `${money(Math.abs(diff))} (${pct(Math.abs((diff / best.v) * 100))}) ${diff < 0 ? 'below' : 'above'} it now`}.`,
    values: [usd(low ? 'Low' : 'High', best.v), date('Date', best.at), usd(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff)), per(diff < 0 ? 'Below it by' : 'Above it by', Math.abs(diff / best.v) * 100)],
    steps: [`Now: ${money(now)}`, `${money(now)} − ${money(best.v)} = ${signed(diff)}`], notes: [`Snapshots start ${day(book.records[0].readAt)}, so this can’t see an earlier ${low ? 'low' : 'high'}. Deposits count too.`], source: saved,
  };
}

// ---- Against the market -----------------------------------------------------------------

const benchOf = (q, book) => q.syms.find((s) => BROAD_FUNDS.includes(s.symbol))?.symbol ?? BROAD_FUNDS.find((s) => book.held(s)) ?? null;
const benchNote = (f) => `I use ${f}, a fund you hold that follows the market, as the yardstick. Its price change leaves out its dividends.`;

function versus(q, book) {
  const a = needHome(book);
  const f = benchOf(q, book);
  if (!f || !book.held(f)) throw new Decline('not-in-data', 'I don’t have a market yardstick: you don’t hold a broad fund like VOO or VTI, and I don’t look up index prices.');
  const others = q.syms.filter((s) => s.symbol !== f);
  const sym = others[0]?.symbol;
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const today = q.time.today;
  let mine; let bench; const steps = []; let source;
  if (today) {
    bench = book.held(f).changePct;
    mine = sym ? book.held(sym).changePct : book.snap.today?.pct;
    if (mine == null || bench == null) throw new Decline('missing', 'Robinhood didn’t show today’s change.', { need: { home: true } });
    steps.push(`${sym ?? 'Your account'} today: ${spct(mine, 2)}`, `${f} today: ${spct(bench, 2)}`);
  } else {
    const c = changeOver(book, asSpan(q.time, book));
    const h = c.holdings.find((x) => x.symbol === f);
    if (h?.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${f} for all of that time, so I can’t compare.`);
    bench = h.priceChangePct;
    const s = sym && c.holdings.find((x) => x.symbol === sym);
    if (sym && s?.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${sym} for all of that time.`);
    mine = sym ? s.priceChangePct : c.pricePct;
    steps.push(sym ? `${sym}: ${money(s.priceBefore)} to ${money(s.priceAfter)} = ${spct(mine, 2)}` : `Your price moves: ${signed(c.priceEffect)} ÷ ${money(c.totalBefore)} at the start = ${spct(mine, 2)} (deposits left out)`, `${f}: ${money(h.priceBefore)} to ${money(h.priceAfter)} = ${spct(bench, 2)}`);
    source = `${saved} (${spanText(c)})`;
  }
  const gap = mine - bench;
  const digits = Math.abs(gap) < 0.1 ? 2 : 1;
  const verdict = Math.abs(gap) < 0.005 ? 'You matched it' : gap > 0 ? 'Yes' : 'No';
  steps.push(`${spct(mine, 2)} − ${spct(bench, 2)} = ${gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(2)} points`);
  return {
    headline: `${verdict}: ${sym ?? 'your account'} is ${spct(mine, digits)} ${today ? 'today' : spanWords(q.time)} and ${f} is ${spct(bench, digits)}, so you’re ${Math.abs(gap).toFixed(digits)} points ${gap < 0 ? 'behind' : 'ahead'}.`,
    values: [per(sym ?? 'Your account', mine), per(f, bench), num('Points', r2(gap))], steps,
    notes: [benchNote(f), ...(!today && !sym ? ['Your cash counts in your total, which holds you back when prices rise.'] : [])], ...(source ? { source } : {}),
  };
}

function betterThanFund(q, book) {
  const f = benchOf(q, book);
  if (!f || !book.held(f)) throw new Decline('not-in-data', 'You don’t hold a broad fund to compare with, and I don’t look up index prices.');
  const rows = needAllReturns(book).rows;
  const b = rows.find((r) => r.symbol === f).totalReturnPct;
  const worse = /\b(worse|under|lag|trail|behind)/i.test(q.text);
  const list = rows.filter((r) => r.symbol !== f && (worse ? r.totalReturnPct < b : r.totalReturnPct > b)).sort((x, y) => (worse ? x.totalReturnPct - y.totalReturnPct : y.totalReturnPct - x.totalReturnPct));
  return {
    headline: `${list.length ? joinAnd(list.map((r) => `${r.symbol} (${spct(r.totalReturnPct)})`)) : 'None of your holdings'} ${list.length === 1 || !list.length ? 'has' : 'have'} done ${worse ? 'worse' : 'better'} than ${f} (${spct(b)}) since you bought.`,
    values: [per(f, b), num('Holdings', list.length), ...list.map((r) => per(r.symbol, r.totalReturnPct))], steps: rows.map((r) => `${r.symbol}: ${spct(r.totalReturnPct, 2)}`),
    notes: ['Each figure is since you bought that holding, so the periods differ.'],
  };
}

const T = 'HOWMUCH PCT PORTFOLIO HOLDINGS TOTAL HAVE WORTH GAIN LOSS CHANGE RISE FALL TIME ALL';

export const HISTORY = [
  { id: 'account-change', need: 'TIME GAIN|LOSS|CHANGE|RISE|FALL', may: `${T} NOT DEPOSIT CASH THAN`, time: past, read: (q) => `how your account changed ${q.time.label}`, run: accountChange, if: (q) => !q.has('CASH') || q.has('NOT') },
  { id: 'symbol-change', need: 'SYM TIME GAIN|LOSS|CHANGE|RISE|FALL|PRICE', may: `${T} PRICE SHARES`, time: past, read: (q) => `how ${q.syms[0].symbol} moved ${q.time.label}`, run: symbolChange },
  { id: 'movers', need: 'TIME BIGGEST|SMALLEST|WINNERS|WORSTS', may: `${T} WHICH GROUP NUM BIGGEST SMALLEST LIST COMPANY MOVERS`, groups: [0, 1], nums: [0, 1], time: past, rank: 1, read: (q) => `which holdings did ${q.has('LOSS', 'WORSTS', 'SMALLEST', 'FALL') ? 'worst' : 'best'} ${q.time.label}`, run: moversOver,
    if: (q) => q.has('GAIN', 'LOSS', 'WINNERS', 'WORSTS', 'CHANGE', 'RISE', 'FALL') && !q.has('DAY') },
  { id: 'what-moved', need: 'MOVERS|CHANGE', may: 'MOVERS CHANGE PORTFOLIO HOLDINGS TIME WHICH BIGGEST HOWMUCH LIST GROUP', groups: [0, 1], time: (t) => !t.future, read: (q) => `what moved your money ${q.time?.label ?? 'today'}`, run: whatMoved, if: (q) => q.has('MOVERS') || (/^\W*what('?s)?\b/i.test(q.text) && q.has('CHANGE') && !q.has('HOWMUCH') && !q.groups.length) },
  { id: 'value-on', need: 'TIME WORTH|HOWMUCH|HAVE', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL', time: (t) => t.kind === 'point' && !t.today && !t.future, read: (q) => `your account value on ${day(q.time.from)}`, run: valueOn },
  { id: 'high-low', need: 'PEAK|TROUGH|BIGGEST|SMALLEST', may: 'PORTFOLIO WORTH WHEN HOWMUCH TOTAL TIME OFF UNDER OVER PCT HAVE CHANGE DAY LOSS GAIN FALL', time: (t) => !t.future && !t.today && t.kind === 'span', rank: 1, read: (q) => `the ${q.has('TROUGH', 'SMALLEST') && !q.has('PEAK') ? 'lowest' : 'highest'} value I’ve saved`, run: highLow, if: (q) => q.has('PEAK', 'TROUGH') || (q.has('WORTH') && q.has('PORTFOLIO') && !q.has('GAIN', 'LOSS')) },
  { id: 'versus-market', need: 'TIME BENCH|SYM BEAT|THAN|GAIN|LOSS|CHANGE', may: `${T} BENCH SYM BEAT THAN MORE LESS DEPOSIT NOT CASH BETTER DIFF`, syms: [0, 2], time: (t) => !t.future, rank: 2, read: (q) => `you against the market ${q.time.label}`, run: versus,
    if: (q) => q.has('BEAT', 'THAN', 'DIFF') && (q.has('BENCH') || q.syms.some((s) => BROAD_FUNDS.includes(s.symbol))) },
  { id: 'better-than-fund', need: 'WHICH|LIST|HOWMANY|HOLDINGS BENCH|SYM BEAT|THAN', may: `${T} WHICH GROUP HOLDINGS LIST HOWMANY BENCH SYM BEAT THAN MORE LESS SINCEBUY`, syms: [0, 1], groups: [0, 1], time: () => false, rank: 2, read: () => 'holdings that beat the market fund you hold, since you bought', run: betterThanFund, if: (q) => q.has('BENCH') || BROAD_FUNDS.includes(q.syms[0]?.symbol) },
];
