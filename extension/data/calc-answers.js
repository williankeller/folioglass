// What the whole sentences in calc-asked.js work out: bills against dividends
// and cash, a part of the income, the account after a deposit or a move, past
// values by group, and a few single facts. Sales and purchases against what
// they cost are in calc-basis.js. Pure functions; see calculator.js.

import { KNOWN_ETFS } from './portfolio.js';
import { lookThrough, HOLDINGS_AS_OF } from './etfs.js';
import { NAMES } from './calc-words.js';
import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, date, day, needHome, needWhole, needDetails, costOf, heldOrSay, notHeld, Decline, periodText, daysApart, addsUp, r2, unreadNote,
} from './calc-kit.js';
import { sum, list, newest, nameOf, cap, itemLine, historySource, onRecord, onAll, periodOf, periodNotes, readBack } from './calc-ledger.js';
import { KIND, asRead, groupWord, account, heldPriced, needCash } from './calc-whatif.js';
import { rowsIn, movesToday, sumOf, retStep, up } from './calc-returns.js';
import { everPaid, remaining, entryLine } from './calc-dividends.js';
import { allYields, yieldSource, yieldNow, HOLDS } from './calc-yield.js';
import { dayMoves } from './calc-days.js';
import { saved } from './calc-moves.js';
import { BASIS } from './calc-basis.js';
import { WIDER } from './calc-wider.js';

const round1 = (n) => (n > 0 && n < 0.005 ? 'less than 0.01' : qty(Number(n.toFixed(n < 1 ? 2 : 1))));
/** A percent as it was asked: 10%, 2.5%. */
const asSaid = (n) => `${qty(n)}%`;
const need = (n, what) => { if (!(n > 0)) throw new Decline('unclear', `Give me ${what} above zero.`); return n; };
const amountOf = (q) => need(q.nums.find((n) => n.unit !== 'pct')?.v, 'an amount');

// ---- Bills, dividends and income -------------------------------------------------------------------

function billDividends(q, book) {
  const bill = amountOf(q);
  if (q.time) {
    if (q.time.future) throw new Decline('unclear', 'That time hasn’t come yet. Ask it without a period and I’ll use a year at today’s yields.');
    const time = periodOf(q, book);
    const got = sum(onRecord(book, time, `your dividends ${time.when}`).filter((a) => a.kind === 'dividend'));
    return { headline: `The ${money(got)} in dividends you received ${time.when} covers ${round1(got / bill)} months of ${money(bill)}.`, values: [num('Months', got / bill), usd('Dividends', got)], steps: [`${money(got)} ÷ ${money(bill)} = ${round1(got / bill)}`], notes: periodNotes(book, time), source: historySource(book) };
  }
  const year = allYields(book).reduce((n, p) => n + p.v, 0);
  const share = (year / 12 / bill) * 100;
  return {
    headline: `A year of your dividends, about ${money(year)} at today’s yields, covers ${round1(year / bill)} months of ${money(bill)}. Month by month that’s ${money(year / 12)}, ${pct(share)} of it.`,
    values: [num('Months', year / bill), usd('Dividends a year', year), per('Of each month', share), usd('A month', year / 12)],
    steps: [`${money(year)} ÷ ${money(bill)} = ${round1(year / bill)} months`, `${money(year)} ÷ 12 = ${money(year / 12)} a month`], notes: ['An estimate: it assumes today’s yields hold for a year.'], source: yieldSource(book),
  };
}
function billCash(q, book) {
  const bill = amountOf(q);
  const cash = Math.max(0, needCash(book));
  const n = Math.floor(cash / bill + 1e-9);
  const left = r2(cash - n * bill);
  return { headline: n ? `Your ${money(cash)} in cash covers ${plural(n, 'month')} of ${money(bill)}, with ${money(left)} left.` : `Your ${money(cash)} in cash doesn’t cover one month of ${money(bill)}: it’s ${money(bill - cash)} short.`, values: [num('Months', n), usd('Cash', cash), usd(n ? 'Left' : 'Short', n ? left : bill - cash)], steps: [`${money(cash)} ÷ ${money(bill)} = ${round1(cash / bill)}`], notes: ['Cash only, with nothing sold.'] };
}
function sizeForDividends(q, book) {
  const month = q.ask.unit === 'month';
  const v = amountOf(q);
  const rows = allYields(book);
  const { invested } = needHome(book);
  const year = rows.reduce((n, p) => n + p.v, 0);
  if (!(year > 0)) throw new Decline('not-in-data', 'None of your holdings shows a dividend yield, so there is no size at which holdings like yours would pay that.');
  const y = year / invested;
  const size = (v * (month ? 12 : 1)) / y;
  const more = size - invested;
  return {
    headline: `${money(v)} a ${q.ask.unit} takes about ${money(size)} in holdings mixed like yours, at the ${pct(y * 100, 2)} they yield today. Yours are worth ${money(invested)} and pay about ${money(year / (month ? 12 : 1))} a ${q.ask.unit}${more > 0 ? `, so ${money(more)} more` : ', so you’re already there'}.`,
    values: [usd('Size needed', size), usd('More needed', Math.max(0, more)), per('Yield', y * 100), usd('Holdings now', invested)],
    steps: [`${money(year)} a year ÷ ${money(invested)} in holdings = ${pct(y * 100, 2)}`, `${month ? `${money(v)} × 12 = ${money(v * 12)} a year; ` : ''}${money(v * (month ? 12 : 1))} ÷ ${pct(y * 100, 2)} = ${money(size)}`],
    notes: ['An estimate: it assumes today’s yields and the same mix. Cash pays no dividend, so it isn’t counted.'], source: yieldSource(book),
  };
}
function percentOfIncome(q, book) {
  const p = q.nums.find((n) => n.unit === 'pct').v;
  const less = q.nums.find((n) => n.unit !== 'pct')?.v ?? 0;
  if (q.time?.future) throw new Decline('unclear', 'That time hasn’t come yet. Ask about dividends you already received.');
  const time = periodOf(q, book);
  const kinds = q.ask.what === 'income' ? ['dividend', 'interest', 'lending'] : ['dividend'];
  const got = sum(onRecord(book, time, `your ${q.ask.what} ${time.when}`).filter((a) => kinds.includes(a.kind)));
  const v = r2((got * p) / 100);
  const left = r2(v - less);
  return {
    headline: `${asSaid(p)} of the ${money(got)} in ${q.ask.what} you received ${time.when} is ${money(v)}.${less ? (left > 0 ? ` Less ${money(less)}, ${money(left)} is left.` : ` ${money(less)} is ${left < 0 ? `${money(-left)} more than that` : 'exactly that'}, so nothing is left.`) : ''}`,
    values: [...(less ? [usd('Left', Math.max(0, left))] : []), usd(asSaid(p), v), usd(cap(q.ask.what), got)], steps: [`${money(got)} × ${asSaid(p)} = ${money(v)}`, ...(less ? [`${money(v)} − ${money(less)} = ${signed(left)}`] : [])],
    notes: [...(kinds.length > 1 ? ['Income here is dividends, interest and stock lending.'] : []), ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed,
  };
}
function dividendSteps(q, book) {
  const { symbol } = q.syms[0];
  needDetails(book, 'your dividends');
  if (!heldOrSay(book, q.syms[0]) && !everPaid(book, symbol).length) return notHeld(symbol);
  const paid = everPaid(book, symbol);
  if (paid.length < 2) throw new Decline('not-in-data', paid.length ? `I’ve only seen one dividend from ${symbol}: ${money(paid[0].amount)} on ${day(paid[0].date)}.` : `I haven’t seen a dividend from ${symbol}.`);
  const rows = paid.slice(0, -1).map((x, i) => ({ x, was: paid[i + 1], d: r2(x.amount - paid[i + 1].amount) }));
  const say = ({ x, was, d }) => `${money(x.amount)} on ${day(x.date)} (${d === 0 ? 'the same' : `${signed(d)}, ${spct((d / was.amount) * 100)}`})`;
  const [top] = rows;
  const trades = (book.activity ?? []).filter((a) => a.status === 'done' && a.symbol === symbol && (a.kind === 'buy' || a.kind === 'sell') && a.date > paid.at(-1).date - 45 * 86400e3 && a.date < top.x.date).sort(newest);
  return {
    about: symbol,
    headline: `${symbol} last paid you ${money(top.x.amount)} on ${day(top.x.date)}, ${top.d === 0 ? 'the same as' : `${money(Math.abs(top.d))} (${pct(Math.abs(top.d / top.was.amount) * 100)}) ${top.d > 0 ? 'more' : 'less'} than`} the ${money(top.was.amount)} on ${day(top.was.date)}.${rows.length > 1 ? ` Before that: ${rows.slice(1, 6).map(say).join('; ')}.` : ''}`,
    values: [usd('Change', top.d), per('Change', (top.d / top.was.amount) * 100), usd('Last payment', top.x.amount), usd('The one before', top.was.amount)],
    steps: [...rows.slice(0, 14).map(say), `${money(paid.at(-1).amount)} on ${day(paid.at(-1).date)}, the first I have`],
    notes: [trades.length ? `This is what you were paid, not what ${symbol} pays a share: you traded it on ${joinAnd(trades.slice(0, 5).map((t) => day(t.date)))}, and more or fewer shares change it too.` : `This is what you were paid. More or fewer shares would change it too, and I see no trade of ${symbol} in that time.`], source: `Your dividend history, read ${day(book.details.readAt)}`,
  };
}
function dividendOfAmount(q, book) {
  const v = amountOf(q);
  const all = onRecord(book, onAll(book), 'your dividends').filter((a) => a.kind === 'dividend').sort(newest);
  if (!all.length) throw new Decline('not-in-data', `I don’t see any dividend in your History, ${readBack(book)}.`);
  const hits = all.filter((a) => Math.abs(a.amount - v) < 0.005);
  const base = { notes: periodNotes(book, onAll(book)), source: historySource(book) };
  const said = (a) => `${nameOf(a)}, on ${day(a.date)}`;
  if (hits.length) return { ...base, headline: `${money(v)} came from ${joinAnd(hits.slice(0, 6).map(said))}.`, values: [usd('Dividend', v), ...hits.slice(0, 6).map((a) => date(nameOf(a), a.date))], steps: hits.map(itemLine('dividend')) };
  const near = all.reduce((a, b) => (Math.abs(b.amount - v) < Math.abs(a.amount - v) ? b : a));
  return { ...base, headline: `No dividend was exactly ${money(v)}. The closest is ${money(near.amount)} from ${said(near)}.`, values: [usd('Closest', near.amount), date('Date', near.date)], steps: list(all, itemLine('dividend')) };
}
function dividendsWithExpected(q, book) {
  const [a, b] = q.times;
  if (!((a.calendarTo ?? a.to) > book.now) || a.future || b.future || (b.calendarTo ?? b.to) > book.now) throw new Decline('unclear', 'Compare a period that isn’t over with one that is, like “this quarter” and “last quarter”.');
  const got = (t) => sum(onRecord(book, t, `your dividends ${periodText(t)}`).filter((x) => x.kind === 'dividend'));
  const [x, y] = [got(a), got(b)];
  const more = remaining(book, null, a.calendarTo ?? a.to);
  if (!more) throw new Decline('not-in-data', `I can’t work out what is still to come ${periodText(a)}. So far you received ${money(x)}, against ${money(y)} ${periodText(b)}.`);
  const total = r2(x + more.total);
  const d = r2(total - y);
  return {
    headline: `Your dividends ${periodText(a)} should come to about ${money(total)}: ${money(x)} received and about ${money(more.total)} still expected. That’s ${d === 0 ? 'the same as' : `${money(Math.abs(d))}${y ? ` (${pct(Math.abs(d / y) * 100)})` : ''} ${d > 0 ? 'more' : 'less'} than`} the ${money(y)} ${periodText(b)}.`,
    values: [usd('Difference', d), usd('With what is expected', total), usd('Received', x), usd('Still expected', more.total), usd('The other period', y)], steps: [`Received ${periodText(a)}: ${money(x)}`, ...more.entries.map(entryLine), `${money(x)} + ${money(more.total)} = ${money(total)}`, `${money(total)} − ${money(y)} = ${signed(d)}`],
    notes: ['Estimated payments repeat each holding’s last dividend on its usual schedule. Companies can change them.'], source: historySource(book),
  };
}
function dividendsSplitCash(q, book) {
  const cash = needCash(book);
  if (!(cash > 0)) throw new Decline('not-in-data', `You have ${money(cash)} in cash, so there’s nothing to split.`);
  if (q.syms.length < 2) throw new Decline('unclear', 'Name two different holdings to split it between.');
  const rows = q.syms.map((s) => ({ s: s.symbol, y: yieldNow(book, s).y })).map((r) => ({ ...r, v: ((cash / 2) * r.y) / 100 }));
  const total = rows.reduce((n, r) => n + r.v, 0);
  return { headline: `Half your ${money(cash)} in cash in each would add about ${money(total)} a year in dividends: ${joinAnd(rows.map((r) => `${money(r.v)} from ${r.s}`))}.`, values: [usd('More a year', total), ...rows.map((r) => usd(r.s, r.v))], steps: rows.map((r) => `${money(cash / 2)} × ${pct(r.y, 2)} = ${money(r.v)} from ${r.s}`), notes: [HOLDS], source: yieldSource(book) };
}
function interestList(q, book) {
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your interest ${time.when}`).filter((a) => a.kind === 'interest').sort(newest);
  const base = { notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed };
  if (!items.length) return { headline: `You earned no interest ${time.when}.`, values: [usd('Interest', 0)], steps: [], ...base };
  return { headline: `${plural(items.length, 'interest payment')} ${time.when}, ${money(sum(items))} in all: ${list(items, itemLine('interest'), 12).join('; ')}.`, values: [usd('Interest', sum(items)), num('Payments', items.length), ...items.slice(0, 12).map((i) => usd(day(i.date), i.amount))], steps: items.map(itemLine('interest')), ...base };
}

// ---- Gains -------------------------------------------------------------------------------------------

function gainWithDividends(q, book) {
  const s = q.syms[0];
  if (s && !heldOrSay(book, s)) return notHeld(s.symbol);
  const rows = s ? [{ ...costOf(book, s.symbol), symbol: s.symbol }] : rowsIn(book);
  needDetails(book, 'your dividends');
  const paid = rows.map((r) => ({ s: r.symbol, items: everPaid(book, r.symbol) }));
  const divs = sum(paid.flatMap((p) => p.items));
  const gain = sumOf(rows, 'totalReturn');
  const cost = rows.reduce((n, r) => n + r.cost, 0);
  const first = Math.min(...paid.flatMap((p) => p.items.map((i) => i.date)));
  const all = r2(gain + divs);
  const whole = book.details.income?.reachedStart;
  const seen = divs ? `${money(divs)} in dividends${whole ? '' : ` I can see, since ${day(first)}`}` : 'no dividends that I can see';
  const others = s ? 0 : sum((book.activity ?? []).filter((a) => a.status === 'done' && a.kind === 'dividend' && !book.held(a.symbol)));
  return {
    ...(s ? { about: s.symbol } : {}),
    headline: `With dividends you’re ${up(all)} (${spct((all / cost) * 100)}) on ${s ? s.symbol : 'what you hold now'}: ${signed(gain)} from the price since you bought, and ${seen}.`,
    values: [usd('With dividends', all), per('With dividends', (all / cost) * 100), usd('Without dividends', gain), usd('Dividends', divs)],
    steps: [...(s ? [retStep(rows[0])] : [`Total return: ${signed(gain)}`]), ...(s ? list(paid[0].items, itemLine('dividend')) : paid.filter((p) => p.items.length).map((p) => `${p.s}: ${money(sum(p.items))} in dividends`)), `${signed(gain)} + ${money(divs)} = ${signed(all)}`],
    notes: [...(whole ? [] : ['Dividends paid before the first one I can see aren’t in it, so the real figure may be higher.']), ...(others ? [`Another ${money(others)} came from holdings you’ve since sold. It isn’t counted, and neither is what you made on those sales.`] : s ? [`What you made on ${s.symbol} you already sold isn’t in it.`] : ['What you made on shares you already sold isn’t in it.'])], source: asRead(book),
  };
}

const sideRows = (q, book) => rowsIn(book).filter((r) => (q.ask.side === 'losing' ? r2(r.totalReturn) < 0 : r2(r.totalReturn) > 0)).sort((a, b) => b.value - a.value);
function sideMoney(q, book) {
  const rows = sideRows(q, book);
  const cost = q.ask.id === 'side-cost';
  if (!rows.length) return { headline: `None of your holdings is ${q.ask.side === 'losing' ? 'below' : 'above'} what you paid for it.`, values: [num('Holdings', 0)], steps: [], source: asRead(book) };
  const [value, paid, gain] = [sumOf(rows, 'value'), sumOf(rows, 'cost'), sumOf(rows, 'totalReturn')];
  const [k, main, other] = cost ? ['cost', paid, value] : ['value', value, paid];
  const whole = needHome(book);
  const share = !cost && !['margin', 'no-cash', 'uncovered'].includes(whole.state) && whole.total > 0 ? (value / whole.total) * 100 : null;
  return {
    headline: `${cost ? `You paid ${money(main)} for your` : 'Your'} ${plural(rows.length, `${q.ask.side} holding`)}${cost ? `, now worth ${money(other)}` : ` ${rows.length > 1 ? 'are' : 'is'} worth ${money(main)}, and cost you ${money(other)}`}: ${joinAnd(rows.map((r) => `${r.symbol} ${money(r[k])}`))}. Together ${up(gain)} (${spct((gain / paid) * 100)}) since you bought.${share == null ? '' : ` That’s ${pct(share)} of your account.`}`,
    values: [usd(cost ? 'Paid' : 'Worth', main), ...(share == null ? [] : [per('Of your account', share)]), usd(cost ? 'Worth' : 'Paid', other), usd('Gain', gain), num('Holdings', rows.length), ...rows.map((r) => usd(r.symbol, r[k]))], steps: rows.map(retStep), source: asRead(book),
  };
}
const GROUPS = ['ETFs', 'Stocks', 'Crypto'];
const groupOf = (kind) => GROUPS.find((g) => KIND[g] === kind);
const groupSays = (g) => (g === 'Stocks' ? 'individual stocks' : groupWord(g));
function gainByGroup(q, book) {
  const rows = rowsIn(book);
  const each = GROUPS.map((g) => ({ g, rows: rows.filter((r) => r.kind === KIND[g]) })).filter((x) => x.rows.length).map((x) => ({ ...x, gain: sumOf(x.rows, 'totalReturn'), cost: sumOf(x.rows, 'cost') })).sort((a, b) => b.gain - a.gain);
  if (!each.length) throw new Decline('not-in-data', 'You don’t hold anything now.');
  const total = sumOf(rows, 'totalReturn');
  return { headline: `${cap(joinAnd(each.map((x) => `${groupSays(x.g)} ${signed(x.gain)} (${spct((x.gain / x.cost) * 100)})`)))} since you bought: ${signed(total)} in all.`, values: [...each.flatMap((x) => [usd(x.g, x.gain), per(x.g, (x.gain / x.cost) * 100)]), usd('In all', total)], steps: each.map((x) => `${x.g}: ${joinAnd(x.rows.map((r) => `${r.symbol} ${signed(r.totalReturn)}`))} = ${signed(x.gain)}`), notes: ['Dividends and shares you already sold aren’t included.'], source: asRead(book) };
}

// ---- The account after money moves ---------------------------------------------------------------------

const valueOfGroup = (a, g) => a.positions.filter((p) => p.kind === KIND[g]).reduce((n, p) => n + p.value, 0);
/** What the sentence names on each side of "to": a group or cash. */
const partsOf = (q) => { let i = -1; return [...q.ask.s.matchAll(/@g|\bcash\b/g)].map((m) => { if (m[0] === 'cash') return 'Cash'; i += 1; return q.groups[i]; }); };
const partWord = (g) => (g === 'Cash' ? 'cash' : `your ${groupSays(g)}`);

function shareAfterDeposit(q, book) {
  const a = needWhole(book);
  const v = amountOf(q);
  const [g] = partsOf(q);
  const now = g === 'Cash' ? a.cash : valueOfGroup(a, g);
  const then = g === 'Cash' ? now + v : now;
  const [p, was] = [(then / (a.total + v)) * 100, (now / a.total) * 100];
  return { headline: `With ${money(v)} more, left as cash, ${partWord(g)} would be ${pct(p)} of your account (now ${pct(was)}): ${money(then)} of ${money(a.total + v)}.`, values: [per('Then', p), per('Now', was), usd(g, then), usd('Account', a.total + v)], steps: [`${g === 'Cash' ? `(${money(now)} + ${money(v)})` : money(now)} ÷ (${money(a.total)} + ${money(v)}) = ${pct(p, 2)}`] };
}
function shareAfterMove(q, book) {
  const a = needWhole(book);
  const v = amountOf(q);
  const [from, to] = partsOf(q);
  if (from === to) throw new Decline('unclear', 'That moves money from a group to itself. Name two different ones.');
  const of = (g) => (g === 'Cash' ? a.cash : valueOfGroup(a, g));
  if (v > of(from) + 0.005) throw new Decline('not-in-data', `You only have ${money(of(from))} in ${groupSays(from) ?? 'cash'}, less than ${money(v)}.`);
  const rows = [from, to].map((g, i) => ({ g, v: of(g) + (i ? v : -v), was: (of(g) / a.total) * 100 })).map((r) => ({ ...r, p: (r.v / a.total) * 100 }));
  const name = (g) => (g === 'Cash' ? 'cash' : groupSays(g));
  return { headline: `${cap(joinAnd(rows.map((r) => `${name(r.g)} would be ${pct(r.p)} of your account (now ${pct(r.was)})`)))}.`, values: rows.flatMap((r) => [per(`${r.g} after`, r.p), usd(`${r.g} after`, r.v)]), steps: rows.map((r, i) => `${r.g}: (${money(of(r.g))} ${i ? '+' : '−'} ${money(v)}) ÷ ${money(a.total)} = ${pct(r.p, 2)}`), notes: ['The account stays the same size. Taxes on a sale aren’t counted.'] };
}
function cashShareAfterTrade(q, book) {
  const a = needWhole(book);
  const { symbol } = q.syms[0];
  const v = amountOf(q);
  const buy = q.ask.trade === 'buy';
  if (!buy) { const p = heldPriced(book, symbol); if (v > p.value + 0.005) throw new Decline('not-in-data', `Your ${symbol} is worth ${money(p.value)}, less than ${money(v)}.`); }
  if (buy && v > a.cash + 0.005) throw new Decline('not-in-data', `You have ${money(a.cash)} in cash, ${money(v - a.cash)} less than that buy takes.`);
  const then = r2(a.cash + (buy ? -v : v));
  return { headline: `Cash would be ${pct((then / a.total) * 100)} of your account (now ${pct((a.cash / a.total) * 100)}): ${money(then)} of ${money(a.total)}.`, values: [per('Cash then', (then / a.total) * 100), usd('Cash then', then)], steps: [`(${money(a.cash)} ${buy ? '−' : '+'} ${money(v)}) ÷ ${money(a.total)} = ${pct((then / a.total) * 100, 2)}`] };
}
function splitGroups(q, book) {
  const a = needHome(book);
  const [mine, theirs] = q.groups;
  if (!theirs || mine === theirs) throw new Decline('unclear', 'Name two different groups, like ETFs and stocks.');
  const [x, y] = [mine, theirs].map((g) => valueOfGroup(a, g));
  const d = r2((x - y) / 2);
  const rest = a.total - x - y;
  return { headline: `${d === 0 ? 'It’s even already' : `${money(Math.abs(d))} from ${d > 0 ? 'you to them' : 'them to you'} evens it out`}: your ${groupSays(mine)} ${mine === 'Crypto' ? 'is' : 'are'} worth ${money(x)} and the ${groupSays(theirs)} ${money(y)}, so ${money((x + y) / 2)} each.`, values: [usd('Payment', Math.abs(d)), usd(mine, x), usd(theirs, y), usd('Each', (x + y) / 2)], steps: [`(${money(x)} − ${money(y)}) ÷ 2 = ${signed(d)}`], notes: [...(rest > 0.005 ? [`The other ${money(rest)} of the account, cash included, isn’t in this.`] : []), 'By value today. What each would owe in tax isn’t counted.', ...unreadNote(a)] };
}
function splitHalf(q, book) {
  const { value } = account(book);
  const [g] = q.groups;
  const v = valueOfGroup(needHome(book), g);
  const d = r2(value / 2 - v);
  return { headline: d >= 0 ? `They’d need ${money(d)} more: half your account is ${money(value / 2)}, and the ${groupSays(g)} ${g === 'Crypto' ? 'is' : 'are'} worth ${money(v)}.` : `Nothing more: the ${groupSays(g)} ${g === 'Crypto' ? 'is' : 'are'} worth ${money(v)}, ${money(-d)} over half your account (${money(value / 2)}).`, values: [usd(d >= 0 ? 'More needed' : 'Over half by', Math.abs(d)), usd('Half the account', value / 2), usd(g, v)], steps: [`${money(value)} ÷ 2 − ${money(v)} = ${signed(d)}`], notes: ['By value today. What each would owe in tax isn’t counted.'] };
}
function divided(q, book) {
  const n = q.nums.at(-1).v;
  if (!(n > 0)) throw new Decline('unclear', 'I can only divide by a number above zero.');
  const of = q.nums.length > 1 ? q.nums[0].v : account(book).value;
  return { headline: `${q.nums.length > 1 ? money(of) : `Your account, ${money(of)},`} divided by ${qty(n)} is ${money(of / n)}.`, values: [usd('Each', of / n), usd('In all', of)], steps: [`${money(of)} ÷ ${qty(n)} = ${money(of / n)}`] };
}
function medianHolding(q, book) {
  const a = needHome(book);
  const rows = [...a.positions].sort((x, y) => x.value - y.value);
  if (!rows.length) throw new Decline('not-in-data', 'You don’t hold anything now.');
  const mid = rows.length % 2 ? [rows[(rows.length - 1) / 2]] : rows.slice(rows.length / 2 - 1, rows.length / 2 + 1);
  const v = mid.reduce((n, p) => n + p.value, 0) / mid.length;
  return { headline: `Your median holding is worth ${money(v)}: ${mid.length > 1 ? `halfway between ${joinAnd(mid.map((p) => `${p.symbol} (${money(p.value)})`))}, the two in the middle of ${rows.length}` : `${mid[0].symbol}, in the middle of ${rows.length}`}.`, values: [usd('Median', v), ...mid.map((p) => usd(p.symbol, p.value))], steps: rows.map((p) => `${p.symbol}: ${money(p.value)}`), notes: unreadNote(a) };
}
function priceForWeight(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const { value } = account(book);
  const w = q.nums[0].v;
  if (!(w > 0 && w < 100)) throw new Decline('unclear', 'Give me a share between 0% and 100%.');
  const rest = value - p.value;
  if (!(rest > 0)) throw new Decline('not-in-data', `${symbol} is all of your account, whatever its price.`);
  const price = ((w / 100) * rest) / ((1 - w / 100) * p.quantity);
  const c = (price / p.price - 1) * 100;
  return { headline: `${symbol} would be ${asSaid(w)} of your account at ${money(price)}${p.kind === 'crypto' ? '' : ' a share'}, ${c < 0 ? 'a fall' : 'a rise'} of ${pct(Math.abs(c))} from ${money(p.price)}, with everything else staying the same. It’s ${pct((p.value / value) * 100)} now.`, values: [usd('Price', price), per('Move needed', c), per('Share now', (p.value / value) * 100)], steps: [`Everything else: ${money(value)} − ${money(p.value)} = ${money(rest)}`, `${money(rest)} × ${pct(w, 2)} ÷ ${pct(100 - w, 2)} = ${money(price * p.quantity)} of ${symbol}`, `${money(price * p.quantity)} ÷ ${qty(p.quantity)} = ${money(price)}`] };
}
function directAndFunds(q, book) {
  if (q.groups[0] !== 'ETFs') throw new Decline('unclear', 'I can look inside your funds. Ask “which companies do I hold directly and in my funds”.');
  const lt = lookThrough(needHome(book));
  const rows = lt.rows.filter((r) => r.direct > 0 && r.viaFunds > 0).sort((a, b) => b.total - a.total);
  const notes = [`Fund weights are approximate (as of ${HOLDINGS_AS_OF}), and only each fund’s largest holdings are listed, so a company can be in a fund without showing here.`, ...(lt.unknownFunds.length ? [`I don’t know what ${joinAnd(lt.unknownFunds)} hold${lt.unknownFunds.length > 1 ? '' : 's'}.`] : [])];
  if (!lt.funds.length) throw new Decline('not-in-data', lt.unknownFunds.length ? `I don’t know what ${joinAnd(lt.unknownFunds)} hold${lt.unknownFunds.length > 1 ? '' : 's'}.` : 'You don’t hold any funds.');
  if (!rows.length) return { headline: `None of the companies you hold is among the largest holdings of ${joinAnd(lt.funds)}.`, values: [num('Companies', 0)], steps: [], notes };
  return { headline: `${plural(rows.length, 'company', 'companies')}: ${joinAnd(rows.map((r) => `${r.symbol} (${money(r.direct)} directly, about ${money(r.viaFunds)} through ${joinAnd(r.via.map((v) => v.fund))})`))}.`, values: [num('Companies', rows.length), ...rows.map((r) => usd(`${r.symbol} through funds`, r.viaFunds))], steps: rows.flatMap((r) => r.via.map((v) => `${r.symbol} in ${v.fund}: ${money(book.held(v.fund).value)} × ${qty(v.weight)}% = ${money(v.value)}`)), notes };
}

// ---- A past day, from the snapshots ---------------------------------------------------------------------

/** The last snapshot saved on one day. */
function recordOn(book, t) {
  needHome(book);
  if (t.kind !== 'point') throw new Decline('unclear', 'Name one day, like “on Dec 1” or “a month ago”, and I’ll look at the snapshot from then.');
  if (t.future) throw new Decline('unclear', 'That day hasn’t come yet.');
  if (!book.records.length) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  const r = book.records.filter((x) => x.readAt >= t.from && x.readAt <= t.to).at(-1);
  if (r) return r;
  const before = book.records.filter((x) => x.readAt < t.from).at(-1);
  const after = book.records.find((x) => x.readAt > t.to);
  throw new Decline('not-in-data', before ? `I didn’t save a snapshot on ${day(t.from)}. The closest are from ${joinAnd([before, after].filter(Boolean).map((x) => day(x.readAt)))}.` : `My saved snapshots only start ${day(book.records[0].readAt)}.`);
}
const inRecord = (r, g) => r.positions.filter((p) => !g || p.kind === KIND[g]);
const worth = (ps) => r2(ps.reduce((n, p) => n + p.quantity * p.price, 0));
const TRADED = 'This is what they were worth, so buys and sales since count too, not only prices.';
/** A saved day whose rows are all of it, or a decline: a missing row would look like a fall. */
function wholeRecord(r) {
  if (!addsUp(r)) throw new Decline('not-in-data', `In the snapshot from ${day(r.readAt)}, the holdings and cash I read don’t add up to the account value, so parts of it would be wrong.`);
  return r;
}
function groupsThen(q, book) {
  const a = needHome(book);
  const r = wholeRecord(recordOn(book, q.time));
  const now = (g) => a.positions.filter((p) => p.kind === KIND[g]).reduce((n, p) => n + p.value, 0);
  const rows = GROUPS.map((g) => ({ g, then: worth(inRecord(r, g)), now: r2(now(g)) }));
  const cash = a.state === 'ok' ? [{ g: 'Cash', then: r2(r.cash), now: r2(a.cash) }] : [];
  const shown = [...rows, ...cash].filter((x) => x.then || x.now);
  return { headline: `On ${day(r.readAt)} and now: ${shown.map((x) => `${x.g === 'Cash' ? 'cash' : groupSays(x.g)} ${money(x.then)} and ${money(x.now)} (${signed(x.now - x.then)})`).join('; ')}.`, values: shown.flatMap((x) => [usd(`${x.g} then`, x.then), usd(`${x.g} now`, x.now), usd(`${x.g} change`, x.now - x.then)]), steps: shown.map((x) => `${x.g}: ${money(x.now)} − ${money(x.then)} = ${signed(x.now - x.then)}`), notes: [TRADED], source: saved };
}
function partThen(q, book) {
  const a = needHome(book);
  const g = q.groups[0] ?? null;
  const r = wholeRecord(recordOn(book, q.time));
  const list1 = inRecord(r, g);
  const v = worth(list1);
  const now = r2(a.positions.filter((p) => !g || p.kind === KIND[g]).reduce((n, p) => n + p.value, 0));
  return { headline: `Your ${g ? groupSays(g) : 'investments'} ${g === 'Crypto' ? 'was' : 'were'} worth ${money(v)}${g ? '' : ' without cash'} on ${day(r.readAt)}. Now ${g === 'Crypto' ? 'it’s' : 'they’re'} worth ${money(now)}, ${now === v ? 'the same' : `${money(Math.abs(now - v))} ${now > v ? 'more' : 'less'}`}.`, values: [usd('Then', v), usd('Now', now), usd('Change', now - v)], steps: [...list1.map((p) => `${p.symbol}: ${qty(p.quantity)} × ${money(p.price)} = ${money(p.quantity * p.price)}`), `Added up: ${money(v)}`], notes: [TRADED], source: saved };
}

// ---- A purchase that wasn't made ---------------------------------------------------------------------------

const NOT_MADE = 'A purchase you didn’t make, worked out from prices alone. Dividends aren’t in it.';
function ifBoughtThen(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const r = recordOn(book, q.time);
  const last = book.records.at(-1);
  const was = r.positions.find((x) => x.symbol === symbol && x.kind === p.kind);
  if (!was || !(was.price > 0)) throw new Decline('not-in-data', `You didn’t hold ${symbol} on ${day(r.readAt)}, so I didn’t save its price that day.`);
  if (r !== last && splitIn(book, r, symbol)) throw new Decline('not-in-data', `${symbol} looks to have split its shares since then, so the two prices don’t compare one to one.`);
  const [n] = q.nums;
  const v = need(n.v, 'an amount');
  const shares = n.unit === 'shares' || / shares? of @s/.test(q.ask.s) ? v : v / was.price;
  const [paid, now] = [shares * was.price, shares * p.price];
  const d = r2(now - paid);
  return { about: symbol, headline: `${qty(r2(shares * 1e4) / 1e4)} ${symbol} at the ${money(was.price)} I saved on ${day(r.readAt)} would have cost ${money(paid)} and be worth ${money(now)} now: ${up(d)} (${spct((d / paid) * 100)}).`, values: [usd('Worth now', now), usd('Gain', d), per('Gain', (d / paid) * 100), usd('Cost', paid)], steps: [`${qty(shares)} × ${money(was.price)} = ${money(paid)}`, `${qty(shares)} × ${money(p.price)} = ${money(now)}`], notes: [NOT_MADE, 'The price is the last one I saved that day, not every price of the day.'], source: saved };
}
const splitIn = (book, r, symbol) => { const [a, b] = [r.positions, book.records.at(-1).positions].map((ps) => ps.find((x) => x.symbol === symbol)); return a && b && (b.price / a.price < 0.6 || b.price / a.price > 1.7) && Math.abs((b.quantity / a.quantity) * (b.price / a.price) - 1) < 0.4; };
function ifBoughtAverage(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const { averageCost } = costOf(book, symbol);
  const n = need(q.nums[0].v, 'a number of shares');
  const d = r2(n * (p.price - averageCost));
  return { about: symbol, headline: `${qty(n)} more ${symbol} at your average cost of ${money(averageCost)} would have cost ${money(n * averageCost)} and be worth ${money(n * p.price)} now: ${up(d)} (${spct((p.price / averageCost - 1) * 100)}).`, values: [usd('Gain', d), usd('Worth now', n * p.price), usd('Cost', n * averageCost)], steps: [`${qty(n)} × (${money(p.price)} − ${money(averageCost)}) = ${signed(d)}`], notes: [NOT_MADE], source: asRead(book) };
}

// ---- Days ------------------------------------------------------------------------------------------------------

function streakLoss(q, book) {
  const { rows, note } = dayMoves(q, book);
  const run = [];
  for (const r of [...rows].reverse()) { if (r2(r.dollars) >= 0 || (run.length && daysApart(r.at, run.at(-1).at) !== 1)) break; run.push(r); }
  const [last] = [rows.at(-1)];
  const base = { notes: [note], source: saved };
  if (!run.length) return { ...base, headline: `You’re not on a losing streak: the last day I can compare, ${day(last.at)}, was ${signed(last.dollars)}.`, values: [num('Days', 0)], steps: [`${day(last.at)}: ${signed(last.dollars)}`] };
  const v = sum(run.map((r) => ({ amount: r.dollars })));
  return { ...base, headline: `You’ve lost ${money(-v)} over ${plural(run.length, 'losing day')}${run.length > 1 ? ' in a row' : ''}, since ${day(run.at(-1).at)}.`, values: [usd('Lost', v), num('Days', run.length)], steps: [...[...run].reverse().map((r) => `${day(r.at)}: ${signed(r.dollars)}`), `Added up: ${signed(v)}`] };
}
function todayWithout(q, book) {
  const { symbol } = q.syms[0];
  const down = q.ask.side === 'down';
  const out = heldOrSay(book, q.syms[0]);
  const all = movesToday(book).filter((m) => m.symbol !== symbol);
  const rows = all.filter((m) => (down ? m.pct < 0 : m.pct > 0)).sort((a, b) => (down ? a.dollars - b.dollars : b.dollars - a.dollars));
  const total = sum(rows.map((m) => ({ amount: m.dollars })));
  if (!rows.length) return { headline: `None of your other holdings is ${q.ask.side} today.`, values: [num('Holdings', 0)], steps: [] };
  return { headline: `Without ${symbol}, ${rows.length} of your ${all.length} other holdings ${rows.length > 1 ? 'are' : 'is'} ${q.ask.side} today: ${joinAnd(rows.map((m) => `${m.symbol} ${signed(m.dollars)} (${spct(m.pct, 2)})`))}. Together ${signed(total)}.`, values: [num('Holdings', rows.length), usd('Together', total), ...rows.map((m) => usd(m.symbol, m.dollars))], steps: rows.map((m) => `${m.symbol}: ${signed(m.dollars)}`), notes: out ? [] : [`You don’t hold ${symbol}, so leaving it out changes nothing.`] };
}
function todayUnder(q, book) {
  const n = q.nums[0].v;
  const rows = movesToday(book).filter((m) => Math.abs(m.pct) < n).sort((a, b) => Math.abs(a.pct) - Math.abs(b.pct));
  const total = needHome(book).positions.length;
  const said = asSaid(n);
  return { headline: rows.length ? `${rows.length} of your ${total} holdings moved less than ${said} today, up or down: ${joinAnd(rows.map((m) => `${m.symbol} (${spct(m.pct, 2)})`))}.` : `All your holdings moved ${said} or more today.`, values: [num('Holdings', rows.length), ...rows.map((m) => per(m.symbol, m.pct))], steps: rows.map((m) => `${m.symbol}: ${spct(m.pct, 2)}, ${signed(m.dollars)}`) };
}

// ---- Names -------------------------------------------------------------------------------------------------------

/** The first name in NAMES, written as the company writes it where capitals alone don't do it. */
const WRITTEN = { jpmorgan: 'JPMorgan', unitedhealth: 'UnitedHealth', mastercard: 'Mastercard', 'procter & gamble': 'Procter & Gamble', mcdonalds: 'McDonald’s', ibm: 'IBM', paypal: 'PayPal', sofi: 'SoFi', fedex: 'FedEx', lowes: 'Lowe’s', 'at&t': 'AT&T', 't-mobile': 'T-Mobile', abbvie: 'AbbVie', cvs: 'CVS', nextera: 'NextEra', gamestop: 'GameStop', amc: 'AMC', blackberry: 'BlackBerry', draftkings: 'DraftKings', tsmc: 'TSMC', asml: 'ASML', 'hp inc': 'HP Inc', nio: 'NIO', 'jd.com': 'JD.com', microstrategy: 'MicroStrategy', ionq: 'IonQ', 'ast spacemobile': 'AST SpaceMobile', 'bank of america': 'Bank of America', coke: 'Coca-Cola', 'robinhood stock': 'Robinhood', 'united parcel': 'United Parcel Service (UPS)', 'target corp': 'Target', citi: 'Citigroup', facebook: 'Meta', snapchat: 'Snap (Snapchat)' };
/** Only these keys name one company; the others are kinds of fund. */
const SHARED = { GOOGL: 'Alphabet (Google)', GOOG: 'Alphabet (Google)', META: 'Meta (Facebook)', FB: 'Meta (Facebook)', 'BRK.B': 'Berkshire Hathaway', 'BRK.A': 'Berkshire Hathaway', XYZ: 'Block (Square)', SQ: 'Block (Square)', JEPI: null, BND: null, VXUS: null, SCHD: null };
const known = (sym) => { if (sym in SHARED) return SHARED[sym]; const first = NAMES[sym]?.split('|')[0]; return first ? WRITTEN[first] ?? first.replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase()) : null; };
function companyName(q, book) {
  const { symbol } = q.syms[0];
  const p = book.held(symbol) ? heldOrSay(book, q.syms[0]) : null;
  const own = book.names[symbol]?.raw ?? null;
  const name = own ?? known(symbol);
  if (!name) throw new Decline('not-in-data', `I don’t know what ${symbol} is called: ${p ? 'Robinhood’s pages didn’t give me its name' : 'you don’t hold it, and it isn’t among the names I know'}.`);
  const kind = p?.kind ?? (KNOWN_ETFS.has(symbol) ? 'etf' : null);
  return { about: symbol, headline: `${symbol} is ${name}${kind === 'etf' ? ', a fund, not one company' : kind === 'crypto' ? ', a coin, not a company' : ''}.${p ? ` You hold ${qty(p.quantity)}, worth ${money(p.value)}.` : ' You don’t hold it.'}`, values: p ? [usd(`${symbol} value`, p.value)] : [], steps: [own ? 'The name on its Robinhood page' : 'A name I know this ticker by'] };
}

/** id -> [how it read the question, the calculation]. */
const ANSWERS = {
  ...BASIS,
  ...WIDER,
  'bill-dividends': [() => 'how many months of a bill your dividends cover', billDividends],
  'bill-cash': [() => 'how many months of a bill your cash covers', billCash],
  'size-for-dividends': [(q) => `the size it takes for ${money(q.nums[0].v)} a ${q.ask.unit} in dividends`, sizeForDividends],
  'percent-of-income': [(q) => `a percent of your ${q.ask.what}`, percentOfIncome],
  'dividend-steps': [(q) => `each ${q.syms[0].symbol} dividend against the one before`, dividendSteps],
  'dividend-of-amount': [(q) => `who paid a dividend of ${money(q.nums[0].v)}`, dividendOfAmount],
  'dividends-with-expected': [() => 'dividends received and expected, against another period', dividendsWithExpected],
  'dividends-split-cash': [() => 'the yearly dividends of half your cash in each', dividendsSplitCash],
  'interest-list': [() => 'your interest payments', interestList],
  'gain-with-dividends': [(q) => `your gain on ${q.syms[0]?.symbol ?? 'everything you hold'} with its dividends`, gainWithDividends],
  'side-worth': [(q) => `what your ${q.ask.side} holdings are worth`, sideMoney],
  'side-cost': [(q) => `what you paid for your ${q.ask.side} holdings`, sideMoney],
  'gain-by-group': [() => 'your gain on each group since you bought', gainByGroup],
  'share-after-deposit': [() => 'shares of your account after a deposit', shareAfterDeposit],
  'share-after-move': [() => 'shares of your account after moving money', shareAfterMove],
  'cash-share-after-trade': [(q) => `cash as a share of your account after you ${q.ask.trade}`, cashShareAfterTrade],
  'split-groups': [() => 'the payment that evens out two groups', splitGroups],
  'split-half': [() => 'one group against half your account', splitHalf],
  divided: [() => 'an amount divided evenly', divided],
  'median-holding': [() => 'the holding in the middle by value', medianHolding],
  'groups-then': [(q) => `each group ${periodText(q.time)} and now`, groupsThen],
  'group-then': [(q) => `what your ${groupSays(q.groups[0])} were worth ${periodText(q.time)}`, partThen],
  'invested-then': [(q) => `what your holdings were worth ${periodText(q.time)}`, partThen],
  'price-for-weight': [(q) => `the price at which ${q.syms[0].symbol} is that share of your account`, priceForWeight],
  'direct-and-funds': [() => 'companies you hold directly and through funds', directAndFunds],
  'company-name': [(q) => `the name of ${q.syms[0].symbol}`, companyName],
  'streak-loss': [() => 'your losing days in a row up to now', streakLoss],
  'today-without': [(q) => `what is ${q.ask.side} today, leaving out ${q.syms[0].symbol}`, todayWithout],
  'today-under': [(q) => `holdings that moved less than ${asSaid(q.nums[0].v)} today`, todayUnder],
  'if-bought-then': [(q) => `a purchase of ${q.syms[0].symbol} you didn’t make`, ifBoughtThen],
  'if-bought-average': [(q) => `more ${q.syms[0].symbol} at your average cost`, ifBoughtAverage],
};

/** The sentences of calc-asked.js, each a calculation. They are read whole, so nothing else in the question is left to answer. */
export const ASKED = Object.entries(ANSWERS).map(([id, [read, run]]) => ({
  id, need: 'ASKED', may: 'SYM GROUP NUM TIME', syms: [0, 2], groups: [0, 2], nums: [0, 2], maxTimes: 2, time: () => true,
  if: (q) => q.ask.id === id, read, run: (q, book) => ({ ...run(q, book), whole: true }),
}));
