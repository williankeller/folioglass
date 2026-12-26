// More whole sentences (calc-asked.js) that people ask in their own words and
// the matcher can put plainly: what moved least, two goals, a gift to several
// people, how far the dividends are from a goal, the biggest holding against the
// rest. Same rules as calc-answers.js. Pure functions; see calculator.js.

import { lookThrough, HOLDINGS_AS_OF } from './etfs.js';
import { frequencyOf } from './dividends.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, day, needHome, needWhole, needDetails, costOf, heldOrSay, notHeld, Decline, r2, unreadNote, periodText,
} from './calc-kit.js';
import { sum, newest, cap, tradeText, historySource, onRecord, onAll, periodOf, periodNotes } from './calc-ledger.js';
import { KIND, account, heldPriced, needCash } from './calc-whatif.js';
import { rowsIn, movesToday, sumOf, up } from './calc-returns.js';
import { everPaid } from './calc-dividends.js';
import { allYields, yieldSource, yieldNow, dividendsBuy, HOLDS } from './calc-yield.js';
import { movesIn, NAMED, saved } from './calc-moves.js';

const need = (n, what) => { if (!(n > 0)) throw new Decline('unclear', `Give me ${what} above zero.`); return n; };
const amounts = (q) => q.nums.filter((n) => n.unit !== 'pct').map((n) => need(n.v, 'an amount'));
const asSaid = (n) => `${qty(n)}%`;
const times = (n) => (n < 10 ? n.toFixed(1) : String(Math.round(n)));
const byValue = (book) => { const { positions } = needHome(book); if (!positions.length) throw new Decline('not-in-data', 'You don’t hold anything I can compare.'); return [...positions].sort((a, b) => b.value - a.value); };

// ---- Moves ------------------------------------------------------------------------------------------

function moves(q, book) {
  if (q.time?.future) throw new Decline('unclear', 'That time hasn’t come yet.');
  const m = movesIn(q, book);
  if (!m.items.length) throw new Decline('not-in-data', `I can’t compare any holding ${m.when}.`);
  return m;
}
const flat = (i) => `${i.symbol} ${spct(i.pct, 2)} (${signed(i.dollars)})`;
function leastMoved(q, book) {
  const { items, when, extra } = moves(q, book);
  const rows = [...items].sort((a, b) => Math.abs(a.pct) - Math.abs(b.pct));
  const [x] = rows;
  return { headline: `${x.symbol} moved the least ${when}: ${spct(x.pct, 2)} (${signed(x.dollars)}).${rows[1] ? ` Then ${flat(rows[1])}.` : ''}`, values: [per(x.symbol, x.pct), usd(x.symbol, x.dollars)], steps: rows.map(flat), ...extra };
}
function movedUnder(q, book) {
  const { items, when, extra } = moves(q, book);
  const n = need(q.nums[0].v, 'a percent');
  const rows = items.filter((i) => Math.abs(i.pct) < n).sort((a, b) => Math.abs(a.pct) - Math.abs(b.pct));
  return { headline: rows.length ? `${rows.length} of the ${items.length} holdings I can compare moved less than ${asSaid(n)} ${when}, up or down: ${joinAnd(rows.map((i) => `${i.symbol} (${spct(i.pct, 2)})`))}.` : `Every holding I can compare moved ${asSaid(n)} or more ${when}.`, values: [num('Holdings', rows.length), ...rows.map((i) => per(i.symbol, i.pct))], steps: [...items].sort((a, b) => Math.abs(a.pct) - Math.abs(b.pct)).map(flat), ...extra };
}
function sideCounts(q, book) {
  const { items, when, now, extra } = moves(q, book);
  const [a, b] = [items.filter((i) => i.pct > 0), items.filter((i) => i.pct < 0)];
  const names = (xs) => (xs.length ? ` (${joinAnd(xs.map((i) => i.symbol))})` : '');
  const rest = items.length - a.length - b.length;
  return { headline: `${a.length} up${names(a)} and ${b.length} down${names(b)} ${when}${rest ? `, and ${rest} ${rest > 1 ? 'haven’t' : 'hasn’t'} moved` : ''}, of the ${items.length} holdings ${now ? 'you have' : 'I can compare'}.`, values: [num('Up', a.length), num('Down', b.length)], steps: [...items].sort((x, y) => y.pct - x.pct).map(flat), ...extra };
}
function biggestChange(q, book) {
  const [top] = byValue(book);
  const { items, when, extra } = moves(q, book);
  const i = items.find((x) => x.symbol === top.symbol && x.kind === top.kind);
  if (!i) throw new Decline('not-in-data', `Your biggest holding is ${top.symbol}, and I can’t compare its price ${when}.`);
  return { about: top.symbol, headline: `Your biggest holding, ${top.symbol}, ${i.pct < 0 ? 'lost' : 'made'} you ${money(Math.abs(i.dollars))} (${spct(i.pct, 2)}) ${when}. It’s worth ${money(top.value)}.`, values: [usd('Change', i.dollars), per('Change', i.pct), usd(`${top.symbol} value`, top.value)], steps: [`Biggest by value now: ${top.symbol} ${money(top.value)}`, flat(i)], ...extra };
}

// ---- The account and its parts ---------------------------------------------------------------------------

function lessDeposits(q, book) {
  const { value } = account(book);
  const time = periodOf(q, book);
  const put = sum(onRecord(book, time, `your deposits ${time.when}`).filter((a) => a.kind === 'deposit'));
  const left = r2(value - put);
  return { headline: `Your account is worth ${money(value)}. Less the ${money(put)} you deposited ${time.when}, that’s ${money(left)}.`, values: [usd('Left', left), usd('Account', value), usd('Deposits', put)], steps: [`${money(value)} − ${money(put)} = ${money(left)}`], notes: ['This isn’t your gain: what was there before, and anything you withdrew, is in it too.', ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed };
}
function giveEach(q, book) {
  const [v] = amounts(q);
  const n = need(q.nums.at(-1).v, 'a number of people');
  const cash = needCash(book);
  const all = r2(v * n);
  const left = r2(cash - all);
  return { headline: `${left >= 0 ? 'Yes' : 'No'}: ${qty(n)} times ${money(v)} is ${money(all)}, and you have ${money(cash)} in cash. ${left >= 0 ? `${money(left)} would be left.` : `You’re ${money(-left)} short.`}`, values: [usd('In all', all), usd('Cash', cash), usd(left >= 0 ? 'Left' : 'Short', Math.abs(left))], steps: [`${qty(n)} × ${money(v)} = ${money(all)}`, `${money(cash)} − ${money(all)} = ${signed(left)}`] };
}
function closerGoal(q, book) {
  const { value } = account(book);
  const [a, b] = amounts(q);
  const [x, y] = [a, b].map((goal) => ({ goal, d: r2(goal - value) }));
  const side = ({ goal, d }) => (d === 0 ? `exactly at ${money(goal)}` : `${money(Math.abs(d))} ${d > 0 ? 'below' : 'above'} ${money(goal)}`);
  const near = Math.abs(x.d) <= Math.abs(y.d) ? x : y;
  const far = near === x ? y : x;
  return { headline: Math.abs(x.d) === Math.abs(y.d) ? `Your account is worth ${money(value)}, just as far from both: ${side(x)} and ${side(y)}.` : `Closer to ${money(near.goal)}: your account is worth ${money(value)}, ${side(near)} and ${side(far)}.`, values: [usd('To the closer one', Math.abs(near.d)), usd('To the other', Math.abs(far.d)), usd('Account', value)], steps: [x, y].map(({ goal, d }) => `${money(goal)} − ${money(value)} = ${signed(d)}`) };
}
function sideShare(q, book) {
  const a = needWhole(book);
  const down = q.ask.side === 'down';
  const rows = rowsIn(book).filter((r) => (down ? r.totalReturn < 0 : r.totalReturn > 0)).sort((x, y) => y.value - x.value);
  const v = sumOf(rows, 'value');
  if (!rows.length) return { headline: `None of your holdings is ${q.ask.side} since you bought.`, values: [per('Share', 0)], steps: [] };
  return { headline: `${pct((v / a.total) * 100)} of your account (${money(v)}) is in the ${rows.length > 1 ? `${rows.length} holdings` : 'one holding'} ${q.ask.side} since you bought: ${joinAnd(rows.map((r) => r.symbol))}.`, values: [per('Share', (v / a.total) * 100), usd('Worth', v), num('Holdings', rows.length)], steps: [...rows.map((r) => `${r.symbol}: worth ${money(r.value)}, ${signed(r.totalReturn)}`), `${money(v)} ÷ ${money(a.total)} = ${pct((v / a.total) * 100, 2)}`], notes: unreadNote(a) };
}
function biggestToSmallest(q, book) {
  const rows = byValue(book);
  if (rows.length < 2) throw new Decline('not-in-data', 'You only have one holding, so there’s nothing to compare it with.');
  const [a, b] = [rows[0], rows.at(-1)];
  return { headline: `${a.symbol}, your biggest holding, is ${times(a.value / b.value)} times the size of ${b.symbol}, your smallest: ${money(a.value)} against ${money(b.value)}.`, values: [num('Times', a.value / b.value), usd(a.symbol, a.value), usd(b.symbol, b.value)], steps: [`${money(a.value)} ÷ ${money(b.value)} = ${times(a.value / b.value)}`] };
}
function withoutBiggest(q, book) {
  const a = needWhole(book);
  const [top] = byValue(book);
  const left = r2(a.total - top.value);
  return { about: top.symbol, headline: `Without ${top.symbol}, your biggest holding, your account is worth ${money(left)}. ${top.symbol} is ${money(top.value)}, ${pct((top.value / a.total) * 100)} of it.`, values: [usd('Without it', left), usd(top.symbol, top.value)], steps: [`${money(a.total)} − ${money(top.value)} = ${money(left)}`], notes: ['That includes cash.', ...unreadNote(a)] };
}
const SEVEN = [['AAPL'], ['MSFT'], ['NVDA'], ['AMZN'], ['GOOGL', 'GOOG'], ['META'], ['TSLA']];
function seven(q, book) {
  if (q.nums[0].v !== 7) throw new Decline('unclear', 'I only know that name for seven companies: Apple, Microsoft, Nvidia, Amazon, Alphabet, Meta and Tesla.');
  const a = needWhole(book);
  const lt = lookThrough(a);
  const rows = SEVEN.map((xs) => { const mine = lt.rows.filter((r) => xs.includes(r.symbol)); return { s: xs[0], direct: mine.reduce((n, r) => n + r.direct, 0), via: mine.reduce((n, r) => n + r.viaFunds, 0) }; });
  const direct = r2(rows.reduce((n, r) => n + r.direct, 0));
  const via = r2(rows.reduce((n, r) => n + r.via, 0));
  const all = r2(direct + via);
  return { headline: `You have about ${money(all)} in the Magnificent 7, ${pct((all / a.total) * 100)} of your account: ${money(direct)} in shares you hold directly and about ${money(via)} through ${lt.funds.length ? joinAnd(lt.funds) : 'funds'}.`, values: [usd('In all', all), per('Share', (all / a.total) * 100), usd('Directly', direct), usd('Through funds', via)], steps: rows.map((r) => `${r.s}: ${money(r.direct)} directly, about ${money(r.via)} through funds`), notes: ['The seven are Apple, Microsoft, Nvidia, Amazon, Alphabet, Meta and Tesla.', `The funds’ parts are from ${HOLDINGS_AS_OF}, and only their largest holdings are known.${lt.unknownFunds.length ? ` I don’t know what is in ${joinAnd(lt.unknownFunds)}.` : ''}`, ...unreadNote(a)] };
}
function sharesAtLeast(q, book) {
  const n = need(q.nums[0].v, 'a number of shares');
  const { positions } = needHome(book);
  const own = positions.filter((p) => p.kind !== 'crypto').sort((a, b) => b.quantity - a.quantity);
  if (!own.length) throw new Decline('not-in-data', 'You don’t hold any stock or ETF.');
  const rows = own.filter((p) => p.quantity >= n);
  return { headline: rows.length ? `You have ${qty(n)} shares or more of ${joinAnd(rows.map((p) => `${p.symbol} (${qty(p.quantity)})`))}.` : `None: the most you have is ${qty(own[0].quantity)} shares, of ${own[0].symbol}.`, values: [num('Holdings', rows.length), ...(rows.length ? rows : own.slice(0, 1)).map((p) => num(`${p.symbol} shares`, p.quantity))], steps: own.map((p) => `${p.symbol}: ${qty(p.quantity)}`) };
}
function groupToGroup(q, book) {
  const [from, to] = q.groups;
  if (from === to) throw new Decline('unclear', 'Name two different groups, like ETFs and stocks.');
  const a = needWhole(book);
  const worth = (g) => r2(a.positions.filter((p) => p.kind === KIND[g]).reduce((n, p) => n + p.value, 0));
  const [x, y] = [worth(from), worth(to)];
  const all = r2(x + y);
  return { headline: `You’d have ${money(all)} in ${NAMED[to]}, ${pct((all / a.total) * 100)} of your account: the ${money(y)} there now and the ${money(x)} from your ${NAMED[from]}.`, values: [usd(cap(NAMED[to]), all), per('Share', (all / a.total) * 100), usd('Moved', x)], steps: [`${money(y)} + ${money(x)} = ${money(all)}`], notes: ['At today’s prices, before any tax on the sales.', ...unreadNote(a)] };
}

/** The cash, and nothing on how much of it can leave today: calculator.js adds that part. */
function cashOut(q, book) {
  const cash = needCash(book);
  if (cash < 0) return { headline: `You have no cash to take out: your balance is ${money(cash)}.`, values: [usd('Cash', cash)], steps: [] };
  return { headline: `You have ${money(cash)} in cash.`, values: [usd('Cash', cash)], steps: [`Buying power on your Robinhood home page: ${money(cash)}`], notes: ['This is the buying power Robinhood shows. It can include money you can already trade with but not yet withdraw.'] };
}

// ---- Dividends ----------------------------------------------------------------------------------------

const yearly = (book) => r2(allYields(book).reduce((n, p) => n + p.v, 0));
function dividendsGap(q, book) {
  const month = q.ask.unit === 'month';
  const [v] = amounts(q);
  const year = yearly(book);
  const now = year / (month ? 12 : 1);
  const d = r2(v - now);
  return { headline: `${d > 0 ? `You’re ${money(d)} a ${q.ask.unit} short of ${money(v)}` : `You’re past ${money(v)} a ${q.ask.unit}`}: at today’s yields your holdings pay about ${money(now)} a ${q.ask.unit}, ${pct((now / v) * 100)} of it.`, values: [usd(d > 0 ? 'Short' : 'Over', Math.abs(d)), usd(`Dividends a ${q.ask.unit}`, now), per('Of the goal', (now / v) * 100)], steps: [...(month ? [`${money(year)} a year ÷ 12 = ${money(now)}`] : []), `${money(v)} − ${money(now)} = ${signed(d)}`], notes: [HOLDS], source: yieldSource(book) };
}
function dividendsRise(q, book) {
  const { v } = q.nums[0];
  const year = yearly(book);
  const more = (year * v) / 100;
  return { headline: `${asSaid(v)} more would be about ${money(more)} a year: ${money(year + more)} instead of the ${money(year)} your holdings pay at today’s yields.`, values: [usd('More a year', more), usd('Then', year + more), usd('Now', year)], steps: [`${money(year)} × ${asSaid(v)} = ${money(more)}`], notes: [HOLDS], source: yieldSource(book) };
}
function dividendDays(q, book) {
  const [v] = amounts(q);
  const year = yearly(book);
  if (!(year > 0)) throw new Decline('not-in-data', 'None of your holdings shows a dividend yield.');
  const n = v / (year / 365);
  return { headline: `About ${qty(Math.ceil(n))} days: your holdings pay about ${money(year)} a year at today’s yields, ${money(year / 365)} a day.`, values: [num('Days', n), usd('A day', year / 365), usd('A year', year)], steps: [`${money(year)} ÷ 365 = ${money(year / 365)}`, `${money(v)} ÷ ${money(year / 365)} = ${qty(Math.ceil(n))} days`], notes: [HOLDS], source: yieldSource(book) };
}
const OFTEN = { month: ['monthly', 'every month'], quarter: ['quarterly', 'every three months'] };
function regularPayers(q, book) {
  const a = needWhole(book);
  needDetails(book, 'your dividends');
  const [name, said] = OFTEN[q.ask.unit];
  const rows = a.positions.filter((p) => frequencyOf((book.holdings[p.symbol]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => x.date))?.name === name).sort((x, y) => y.value - x.value);
  const base = { notes: ['Worked out from the dates of past payments.', ...unreadNote(a)], source: `Each holding’s dividend history, read ${day(book.details.readAt)}` };
  if (!rows.length) return { ...base, headline: `None of your holdings pays a dividend ${said}, as far as I can see.`, values: [num('Holdings', 0)], steps: [] };
  const v = r2(rows.reduce((n, p) => n + p.value, 0));
  const last = (p) => everPaid(book, p.symbol)[0];
  return { ...base, headline: `${joinAnd(rows.map((p) => p.symbol))} ${rows.length > 1 ? 'pay' : 'pays'} you ${said}. ${rows.length > 1 ? 'They’re' : 'It’s'} worth ${money(v)}, ${pct((v / a.total) * 100)} of your account.`, values: [num('Holdings', rows.length), usd('Worth', v), per('Share', (v / a.total) * 100)], steps: rows.map((p) => `${p.symbol}: ${money(p.value)}, last paid ${money(last(p).amount)} on ${day(last(p).date)}`) };
}
function yieldTwo(q, book) {
  const [a, b] = q.syms.map((s) => ({ s: s.symbol, ...yieldNow(book, s) }));
  const [x, y] = a.y >= b.y ? [a, b] : [b, a];
  const line = (r) => `${r.s} ${pct(r.y, 2)}`;
  return { headline: a.y === b.y ? `The same: both yield ${pct(a.y, 2)}.` : `${x.s}: it yields ${pct(x.y, 2)} against ${pct(y.y, 2)} for ${y.s}. That’s ${money(x.y)} against ${money(y.y)} a year for each $100.`, values: [per(x.s, x.y), per(y.s, y.y)], steps: [line(a), line(b)], notes: [HOLDS], source: yieldSource(book) };
}
function groupWithDividends(q, book) {
  const [g] = q.groups;
  const rows = rowsIn(book, g);
  if (!rows.length) return { headline: `You don’t hold any ${NAMED[g]}.`, values: [usd('With dividends', 0)], steps: [] };
  needDetails(book, 'your dividends');
  const paid = rows.map((r) => ({ s: r.symbol, items: everPaid(book, r.symbol) }));
  const divs = sum(paid.flatMap((p) => p.items));
  const gain = sumOf(rows, 'totalReturn');
  const cost = rows.reduce((n, r) => n + r.cost, 0);
  const all = r2(gain + divs);
  const dates = paid.flatMap((p) => p.items.map((i) => i.date));
  return { headline: `With dividends you’re ${up(all)} (${spct((all / cost) * 100)}) on your ${NAMED[g]}: ${signed(gain)} from the price since you bought, and ${divs ? `${money(divs)} in dividends I can see, since ${day(Math.min(...dates))}` : 'no dividends that I can see'}.`, values: [usd('With dividends', all), per('With dividends', (all / cost) * 100), usd('Without dividends', gain), usd('Dividends', divs)], steps: [...rows.map((r) => `${r.symbol}: ${signed(r.totalReturn)}`), ...paid.filter((p) => p.items.length).map((p) => `${p.s}: ${money(sum(p.items))} in dividends`), `${signed(gain)} + ${money(divs)} = ${signed(all)}`], notes: book.details.income?.reachedStart ? [] : ['Dividends paid before the first one I can see aren’t in it, so the real figure may be higher.'] };
}
function incomeYear(q, book) {
  const year = yearly(book);
  const time = { from: book.now - 365 * 86400e3, to: book.now, when: 'in the last 12 months' };
  const got = sum(onRecord(book, time, 'your interest in the last 12 months').filter((a) => ['interest', 'lending'].includes(a.kind)));
  return { headline: `About ${money(year + got)} a year: ${money(year)} in dividends at today’s yields, and ${money(got)} in interest and stock lending, as in the last 12 months.`, values: [usd('A year', year + got), usd('Dividends', year), usd('Interest and lending', got)], steps: [`${money(year)} + ${money(got)} = ${money(year + got)}`], notes: [HOLDS, 'Interest follows your cash and the rate, so next year’s can differ.'], source: `${yieldSource(book)}. ${historySource(book)}` };
}

// ---- Gains, purchases and sales ----------------------------------------------------------------------------

function closestEven(q, book) {
  const rows = rowsIn(book).filter((r) => r.cost > 0).map((r) => ({ ...r, p: (r.totalReturn / r.cost) * 100 })).sort((a, b) => Math.abs(a.p) - Math.abs(b.p));
  if (!rows.length) throw new Decline('missing', 'I haven’t read what you paid for your holdings yet.', { need: { details: true } });
  const [x] = rows;
  const under = rows.find((r) => r.totalReturn < 0);
  return { headline: `${x.symbol} is closest to what you paid: ${signed(x.totalReturn)} (${spct(x.p)}).${under && under !== x ? ` Of those you’re down on, it’s ${under.symbol}: ${signed(under.totalReturn)} (${spct(under.p)}).` : ''}`, values: [per(x.symbol, x.p), usd(x.symbol, x.totalReturn), ...(under && under !== x ? [per(under.symbol, under.p), usd(under.symbol, under.totalReturn)] : [])], steps: rows.map((r) => `${r.symbol}: ${signed(r.totalReturn)} (${spct(r.p)})`) };
}
function groupGainShare(q, book) {
  const [g] = q.groups;
  const all = sumOf(rowsIn(book), 'totalReturn');
  const part = sumOf(rowsIn(book, g), 'totalReturn');
  if (!(all > 0) || part < 0) throw new Decline('not-in-data', `A share only makes sense of a gain: your ${NAMED[g]} are at ${signed(part)}, and everything you hold is at ${signed(all)}.`);
  return { headline: `Your ${NAMED[g]} ${g === 'Crypto' ? 'is' : 'are'} ${pct((part / all) * 100)} of your total gain: ${money(part)} of ${money(all)} since you bought.`, values: [per('Share', (part / all) * 100), usd(cap(NAMED[g]), part), usd('Total', all)], steps: [`${money(part)} ÷ ${money(all)} = ${pct((part / all) * 100, 2)}`] };
}
function neverBought(q, book) {
  const s = q.syms[0];
  const p = heldOrSay(book, s);
  if (!p) return notHeld(s.symbol);
  const { symbol } = s;
  const { value } = account(book);
  const r = costOf(book, symbol);
  const gain = r2(p.value - r.averageCost * p.quantity);
  const then = r2(value - gain);
  return { about: symbol, headline: `About ${money(then)}, ${gain === 0 ? 'the same as now' : `${money(Math.abs(gain))} ${gain > 0 ? 'less' : 'more'} than now`}, if the ${money(p.value - gain)} you paid for your ${symbol} had stayed in cash.`, values: [usd('Account', then), usd('Difference', -gain), usd('Account now', value)], steps: [`${symbol}: worth ${money(p.value)} − paid ${money(p.value - gain)} = ${signed(gain)}`, `${money(value)} − ${signed(gain)} = ${money(then)}`], notes: [`Only the ${symbol} you still hold: not shares you sold, or dividends it paid.`] };
}
function splitUsd(q, book) {
  const [v] = amounts(q);
  const ps = q.syms.map((s) => heldPriced(book, s.symbol));
  const half = r2(v / 2);
  const { cash } = account(book);
  const ns = ps.map((p) => half / p.price);
  return { headline: `${money(half)} each buys ${joinAnd(ps.map((p, i) => `${qty(Number(ns[i].toFixed(4)))} ${p.symbol} at ${money(p.price)}`))}.${cash == null ? '' : cash >= v ? ` Your cash covers it, with ${money(cash - v)} left.` : ` Your cash (${money(cash)}) is ${money(v - cash)} short.`}`, values: ps.map((p, i) => num(`${p.symbol} shares`, ns[i])), steps: ps.map((p, i) => `${money(half)} ÷ ${money(p.price)} = ${qty(Number(ns[i].toFixed(6)))} ${p.symbol}`) };
}
function notBought(q, book) {
  const { positions } = needHome(book);
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your buys ${time.when}`).filter((a) => a.kind === 'buy');
  if (items.some((i) => !i.symbol)) throw new Decline('not-in-data', 'One of your buys names a company I can’t match to a ticker, so the list could be wrong.');
  const got = new Set(items.map((i) => i.symbol));
  const rows = positions.filter((p) => !got.has(p.symbol));
  return { headline: rows.length ? `You bought no ${joinAnd(rows.map((p) => p.symbol))} ${time.when}: ${rows.length} of your ${positions.length} holdings.` : `You bought some of every holding ${time.when}.`, values: [num('Holdings', rows.length)], steps: [`Bought ${time.when}: ${got.size ? joinAnd([...got]) : 'nothing'}`], notes: periodNotes(book, time), source: historySource(book) };
}
function soldAndNow(q, book) {
  const { symbol } = q.syms[0];
  const items = onRecord(book, onAll(book), `your ${symbol} sales`).filter((a) => a.kind === 'sell' && a.symbol === symbol).sort(newest);
  if (!items.length) throw new Decline('not-in-data', `I don’t see a sale of ${symbol} in your History.`);
  const [t] = items;
  const p = heldOrSay(book, q.syms[0]);
  if (!(t.price > 0)) throw new Decline('not-in-data', `Your History doesn’t show the price of your last ${symbol} sale.`);
  if (!p) throw new Decline('not-in-data', `You sold ${symbol} at ${money(t.price)} on ${day(t.date)}. You don’t hold it anymore, so I don’t have its price now.`);
  if (t.price / p.price > 1.7) throw new Decline('not-in-data', `You sold ${symbol} at ${money(t.price)} and it’s at ${money(p.price)} now. Its shares may have split since, so I can’t compare the two.`);
  const c = (p.price / t.price - 1) * 100;
  return { about: symbol, headline: `You last sold ${symbol} at ${money(t.price)}, on ${day(t.date)}, and it’s at ${money(p.price)} now: ${pct(Math.abs(c))} ${c < 0 ? 'lower' : 'higher'}.`, values: [usd('Sold at', t.price), usd('Now', p.price), per('Since', c)], steps: items.slice(0, 5).map((i) => `${day(i.date)} ${tradeText(i)}`), notes: items.length > 1 ? [`That’s the last of ${plural(items.length, 'sale')} I can see.`] : [], source: historySource(book) };
}
function sharesOnDays(q, book) {
  const { symbol } = q.syms[0];
  const now = heldOrSay(book, q.syms[0]);
  if (q.times.some((t) => t.kind !== 'point' || t.from > book.now)) throw new Decline('unclear', 'Name two days that have been, like “on Dec 1 and on Dec 10”.');
  const on = (t) => {
    const r = book.records.filter((x) => x.readAt >= t.from && x.readAt <= t.to).at(-1);
    if (!r) throw new Decline('not-in-data', `I didn’t save a snapshot on ${day(t.from)}.`);
    return { t, n: r.positions.find((p) => p.symbol === symbol)?.quantity ?? 0, at: r.readAt };
  };
  const [a, b] = q.times.map(on);
  if (!now && !a.n && !b.n) return notHeld(symbol);
  const d = b.n - a.n;
  return { about: symbol, headline: `You had ${qty(a.n)} ${symbol} on ${day(a.at)} and ${qty(b.n)} on ${day(b.at)}${d ? `, ${qty(Math.abs(d))} ${d > 0 ? 'more' : 'fewer'}` : ', the same'}.`, values: [num(`On ${day(a.at)}`, a.n), num(`On ${day(b.at)}`, b.n), num('Difference', d)], steps: [a, b].map((x) => `${day(x.at)}: ${qty(x.n)}`), source: saved };
}

const said = (q) => (q.time ? periodText(q.time) : 'since January 1');
/** id -> [how it read the question, the calculation]. */
export const WIDER = {
  'cash-out': [() => 'your cash, before what Robinhood lets you withdraw', cashOut],
  'least-moved': [(q) => `the holding that moved least ${said(q)}`, leastMoved],
  'moved-under': [(q) => `holdings that moved less than ${asSaid(q.nums[0].v)} ${said(q)}`, movedUnder],
  'side-counts': [(q) => `how many holdings are up and down ${said(q)}`, sideCounts],
  'biggest-change': [(q) => `the change of your biggest holding ${said(q)}`, biggestChange],
  'less-deposits': [(q) => `your account less what you deposited ${said(q)}`, lessDeposits],
  'give-each': [(q) => `cash for ${qty(q.nums.at(-1).v)} times ${money(q.nums[0].v)}`, giveEach],
  'closer-goal': [() => 'which of two amounts your account is closer to', closerGoal],
  'side-share': [(q) => `the part of your account in holdings that are ${q.ask.side}`, sideShare],
  'biggest-to-smallest': [() => 'your biggest holding against your smallest', biggestToSmallest],
  'without-biggest': [() => 'your account without its biggest holding', withoutBiggest],
  'magnificent-seven': [() => 'the Magnificent 7, directly and through funds', seven],
  'shares-at-least': [(q) => `holdings with ${qty(q.nums[0].v)} shares or more`, sharesAtLeast],
  'group-to-group': [(q) => `your ${NAMED[q.groups[0]]} moved into ${NAMED[q.groups[1]]}`, groupToGroup],
  'dividends-gap': [(q) => `your dividends against ${money(q.nums[0].v)} a ${q.ask.unit}`, dividendsGap],
  'dividends-rise': [(q) => `your dividends ${asSaid(q.nums[0].v)} higher`, dividendsRise],
  'dividend-days': [(q) => `the days of dividends in ${money(q.nums[0].v)}`, dividendDays],
  'regular-payers': [(q) => `holdings that pay every ${q.ask.unit}`, regularPayers],
  'yield-two': [(q) => `the yields of ${q.syms[0].symbol} and ${q.syms[1].symbol}`, yieldTwo],
  'dividends-buy': [(q) => `the ${q.syms[0].symbol} your dividends buy`, dividendsBuy],
  'group-with-dividends': [(q) => `your gain on your ${NAMED[q.groups[0]]} with dividends`, groupWithDividends],
  'income-year': [() => 'your income a year, dividends and interest', incomeYear],
  'closest-even': [() => 'the holding closest to what you paid', closestEven],
  'group-gain-share': [(q) => `the part of your gain from your ${NAMED[q.groups[0]]}`, groupGainShare],
  'never-bought': [(q) => `your account if you had kept the money you put into ${q.syms[0].symbol}`, neverBought],
  'split-usd': [(q) => `${money(q.nums[0].v)} split between ${q.syms[0].symbol} and ${q.syms[1].symbol}`, splitUsd],
  'not-bought': [(q) => `holdings you didn’t buy more of ${q.time ? periodText(q.time) : 'on record'}`, notBought],
  'sold-and-now': [(q) => `what you sold ${q.syms[0].symbol} at and its price now`, soldAndNow],
  'shares-on-days': [(q) => `your ${q.syms[0].symbol} shares on two days`, sharesOnDays],
};
