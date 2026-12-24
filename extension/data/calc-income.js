// Ask's calculations about money in and out: dividends received and expected,
// yield, interest, trades, deposits. Pure functions; see calculator.js.

import { dividendCalendar, yieldOnCost } from './dividends.js';
import { calendar } from './calc-time.js';
import { r2, money, pct, qty, joinAnd, plural, usd, per, num, date, day, needDetails, needActivity, heldOrSay, notHeld, Decline, DAY_MS as DAY } from './calc-kit.js';

const inside = (time) => (a) => a.date >= time.from && a.date <= time.to;
const thisYear = (book) => { const [from] = calendar(book.now, 'year'); return { from, to: book.now, label: 'this year' }; };
const sum = (xs) => r2(xs.reduce((n, x) => n + x.amount, 0));
const past = (t) => !t.future;
const list = (xs, f, n = 8) => (xs.length > n ? [...xs.slice(0, n).map(f), `…and ${xs.length - n} more`] : xs.map(f));
const historySource = (book) => `Your Robinhood History page, read ${day(book.details.readAt)}`;

/** Paid dividends in a period: from the History page when it reaches back that far, else from the holding's own page. */
function dividendsIn(book, time, sym = null) {
  const d = needDetails(book, 'your dividends');
  if (sym) {
    const own = (d.holdings[sym]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => ({ ...x, symbol: sym }));
    if (!book.activity || (book.activitySince ?? Infinity) > time.from) {
      if (own.length && Math.min(...own.map((x) => x.date)) <= time.from) return own.filter(inside(time));
    } else return needActivity(book, null).filter((a) => a.kind === 'dividend' && a.symbol === sym).filter(inside(time));
  }
  return needActivity(book, time.from, `your dividends for ${time.label}`).filter((a) => a.kind === 'dividend').filter(inside(time));
}

function received(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  const time = q.time ?? thisYear(book);
  if (sym && !heldOrSay(book, sym) && !book.activity?.some((a) => a.symbol === sym)) return notHeld(sym);
  const items = dividendsIn(book, time, sym);
  const total = sum(items);
  const months = q.has('PERMONTH', 'AVG') ? Math.max(1, new Date(time.to).getMonth() - new Date(time.from).getMonth() + 1 + 12 * (new Date(time.to).getFullYear() - new Date(time.from).getFullYear())) : null;
  return {
    headline: `${sym ? `${sym} paid you` : 'You received'} ${money(total)} in dividends ${/^(this|last|today|yesterday|since|the)/.test(time.label) ? '' : 'in '}${time.label}${months ? `, about ${money(total / months)} a month over ${plural(months, 'month')}` : ''}.`.replace('in the last', 'in the last').replace(' dividends the ', ' dividends in the '),
    values: [usd('Dividends received', total), ...(months ? [usd('Per month', total / months)] : [])],
    steps: [`${plural(items.length, 'payment')} from ${day(time.from)} to ${day(Math.min(time.to, book.now))}`, ...list(items, (i) => `${day(i.date)} ${i.symbol ?? i.name} ${money(i.amount)}`, 12), `Added up: ${money(total)}`],
    notes: q.time ? [] : ['You didn’t say a period, so this is since January 1.'], source: historySource(book),
  };
}

function topPayer(q, book) {
  const time = q.time ?? thisYear(book);
  const items = dividendsIn(book, time);
  const by = new Map();
  for (const i of items) by.set(i.symbol ?? i.name, r2((by.get(i.symbol ?? i.name) ?? 0) + i.amount));
  const rows = [...by].sort((a, b) => (q.has('SMALLEST') ? a[1] - b[1] : b[1] - a[1]));
  if (!rows.length) return { headline: `You received no dividends ${time.label}.`, values: [usd('Dividends', 0)], steps: [] };
  const n = q.nums[0]?.v ?? 1;
  return {
    headline: n > 1 ? `Your top ${Math.min(n, rows.length)} dividend payers ${time.label}: ${joinAnd(rows.slice(0, n).map(([s, v]) => `${s} ${money(v)}`))}.` : `${rows[0][0]} paid you the ${q.has('SMALLEST') ? 'least' : 'most'} in dividends ${time.label}: ${money(rows[0][1])}.`,
    values: rows.slice(0, n).map(([s, v]) => usd(s, v)), steps: list(rows, ([s, v]) => `${s}: ${money(v)}`, 12), notes: q.time ? [] : ['Counted since January 1.'], source: historySource(book),
  };
}

function calendarFor(book, days) {
  const d = needDetails(book, 'your dividends');
  return dividendCalendar(d.holdings, d.income?.pending ?? [], book.now, days);
}
const entryLine = (e) => `${day(e.date)} ${e.symbol ?? e.name} ${money(e.amount)} (${e.status})`;
const ESTIMATE = 'Estimated payments repeat each holding’s last dividend on its usual schedule. Companies can change them.';

function expected(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const t = q.time?.ahead ?? q.time;
  const to = t ? (t.future ? t.to : t.calendarTo ?? t.to) : null;
  const from = t?.future ? t.from : book.now;
  const days = to ? Math.max(1, Math.ceil((to - book.now) / DAY)) : 90;
  if (days > 370) throw new Decline('unclear', 'I can only estimate dividends up to a year ahead.');
  const cal = calendarFor(book, days);
  const entries = cal.entries.filter((e) => (!sym || e.symbol === sym) && e.date >= from - DAY && (!to || e.date <= to));
  const total = sum(entries);
  const conf = sum(entries.filter((e) => e.status === 'confirmed'));
  const label = t ? t.label : 'the next 90 days';
  return {
    headline: `${sym ? `${sym} should pay you` : 'You can expect'} about ${money(total)} in dividends ${/^next|^this/.test(label) ? '' : 'in '}${label}: ${money(conf)} confirmed and ${money(total - conf)} estimated.`,
    values: [usd('Expected', total), usd('Confirmed', conf), usd('Estimated', total - conf)],
    steps: [...list(entries, entryLine, 14), `Added up: ${money(total)}`], notes: [ESTIMATE, ...(t ? [] : ['You didn’t say a period, so this is the next 90 days, as on Snapshot.'])], source: `Each holding’s dividend history, read ${day(book.details.readAt)}`,
  };
}

function nextDividend(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const e = calendarFor(book, 366).entries.find((x) => !sym || x.symbol === sym);
  if (!e) return { headline: sym ? `I don’t see any dividend coming from ${sym}: it hasn’t paid you a regular one.` : 'I don’t see any dividends coming.', values: [usd('Expected', 0)], steps: ['Based on each holding’s past payments and Robinhood’s pending list.'] };
  return {
    headline: `${sym ? `${sym}’s next dividend` : 'Your next dividend'} is ${sym ? '' : `from ${e.symbol ?? e.name}: `}${money(e.amount)}, ${e.status === 'confirmed' ? `due ${day(e.date)} (confirmed by Robinhood)` : `expected around ${day(e.date)} (an estimate)`}.`,
    values: [usd('Next dividend', e.amount), date('Next dividend', e.date)], steps: [entryLine(e)], notes: e.status === 'confirmed' ? [] : [ESTIMATE],
  };
}

function yieldCard(q, book) {
  const d = needDetails(book, 'your dividend yields');
  const a = book.analysis;
  const prices = Object.fromEntries(a.positions.map((p) => [p.symbol, p.price]));
  const rows = yieldOnCost(d.holdings, prices, book.now);
  const sym = q.syms[0]?.symbol;
  if (sym) {
    if (!heldOrSay(book, sym)) return notHeld(sym);
    const y = d.holdings[sym]?.dividendYield;
    const r = rows.find((x) => x.symbol === sym);
    if (y == null) return { headline: `Robinhood doesn’t show a dividend yield for ${sym}.`, values: [], steps: [] };
    const v = a.positions.find((p) => p.symbol === sym).value;
    return {
      headline: `${sym} yields ${pct(y, 2)} at today’s price${r?.onCost != null ? `, ${pct(r.onCost, 2)} on what you paid` : ''}. That’s about ${money((v * y) / 100)} a year for you.`,
      values: [per('Yield', y), ...(r?.onCost != null ? [per('Yield on cost', r.onCost)] : []), usd('Per year', (v * y) / 100)],
      steps: [`Dividend yield on its Robinhood page: ${pct(y, 2)}`, `${money(v)} × ${pct(y, 2)} = ${money((v * y) / 100)} a year`, ...(r?.onCost != null ? [`${pct(y, 2)} × ${money(prices[sym])} ÷ ${money(d.holdings[sym].averageCost)} average cost = ${pct(r.onCost, 2)}`] : [])],
    };
  }
  const payers = a.positions.filter((p) => d.holdings[p.symbol]?.dividendYield).map((p) => ({ s: p.symbol, y: d.holdings[p.symbol].dividendYield, v: (p.value * d.holdings[p.symbol].dividendYield) / 100 }));
  const total = payers.reduce((n, p) => n + p.v, 0);
  const share = q.has('PERMONTH') ? 12 : 1;
  return {
    headline: `At today’s yields, your holdings pay about ${money(total)} a year${share === 12 ? `, ${money(total / 12)} a month` : ''}. That’s ${pct((total / a.invested) * 100, 2)} of what they’re worth.`,
    values: [usd('Per year', total), usd('Per month', total / 12), per('Portfolio yield', (total / a.invested) * 100)],
    steps: [...payers.map((p) => `${p.s}: ${pct(p.y, 2)} × ${money(a.positions.find((x) => x.symbol === p.s).value)} = ${money(p.v)}`), `Added up: ${money(total)}`, `${money(total)} ÷ ${money(a.invested)} in holdings = ${pct((total / a.invested) * 100, 2)}`],
    notes: ['An estimate: it assumes today’s yields hold for a year.'], source: `Yields from each holding’s Robinhood page, read ${day(book.details.readAt)}`,
  };
}

/** Deposits, withdrawals, interest and lending share one shape. */
const flow = (kind, noun, verb) => (q, book) => {
  const time = q.time ?? thisYear(book);
  const items = needActivity(book, time.from, `${noun} for ${time.label}`).filter((a) => a.kind === kind).filter(inside(time));
  const total = sum(items);
  const net = kind === 'deposit' ? sum(needActivity(book, time.from, 'withdrawals').filter((a) => a.kind === 'withdrawal').filter(inside(time))) : 0;
  return {
    headline: `You ${verb} ${money(total)} ${time.label.startsWith('the') ? 'in ' : ''}${time.label}${items.length ? `, in ${plural(items.length, kind === 'interest' || kind === 'lending' ? 'payment' : kind)}` : ''}${net ? `. You also withdrew ${money(net)}, so ${money(total - net)} net` : ''}.`,
    values: [usd(noun, total), num('Count', items.length), ...(net ? [usd('Net', total - net)] : [])],
    steps: [...list(items, (i) => `${day(i.date)} ${money(i.amount)}`, 14), `Added up: ${money(total)}`], notes: q.time ? [] : ['You didn’t say a period, so this is since January 1.'], source: historySource(book),
  };
};

const tradeLine = (t) => `${day(t.date)} ${t.kind === 'buy' ? 'bought' : 'sold'} ${t.shares != null ? `${qty(t.shares)} ` : ''}${t.symbol ?? t.name}${t.price != null ? ` at ${money(t.price)}` : ''} for ${money(t.amount)}`;
const sideOf = (q) => (q.has('BUY') && !q.has('SELL') ? 'buy' : q.has('SELL') && !q.has('BUY') ? 'sell' : null);

function lastTrade(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const items = needActivity(book, null).filter((a) => (side ? a.kind === side : a.kind === 'buy' || a.kind === 'sell') && (!sym || a.symbol === sym)).sort((a, b) => b.date - a.date);
  const verb = side === 'sell' ? 'sale' : side === 'buy' ? 'buy' : 'trade';
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${verb}${sym ? ` of ${sym}` : ''} in your History, which I read back to ${day(book.activitySince)}.`);
  const n = Math.min(q.nums[0]?.v ?? 1, items.length);
  const t = items[0];
  return n > 1 ? { headline: `Your last ${n} ${verb}s: ${items.slice(0, n).map(tradeLine).join('; ')}.`, values: items.slice(0, n).map((x) => usd(x.symbol ?? x.name, x.amount)), steps: items.slice(0, n).map(tradeLine), source: historySource(book) } : {
    headline: `Your last ${verb}${sym ? ` of ${sym}` : ''} was on ${day(t.date)}: ${tradeLine(t).replace(`${day(t.date)} `, '')}.`,
    values: [usd('Amount', t.amount), date('Date', t.date), ...(t.shares != null ? [num('Shares', t.shares), usd('Price', t.price)] : [])],
    steps: [tradeLine(t)], source: historySource(book),
  };
}

function tradesIn(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const time = q.time;
  const items = needActivity(book, time.from, `your trades for ${time.label}`).filter((a) => (side ? a.kind === side : a.kind === 'buy' || a.kind === 'sell') && (!sym || a.symbol === sym)).filter(inside(time)).sort((a, b) => b.date - a.date);
  const part = (k) => { const xs = items.filter((a) => a.kind === k); return { n: xs.length, total: sum(xs), shares: xs.reduce((n, x) => n + (x.shares ?? 0), 0) }; };
  const words = (k) => { const p = part(k); return `${k === 'buy' ? 'bought' : 'sold'} ${p.n ? `${joinAnd([...new Set(items.filter((a) => a.kind === k).map((a) => a.symbol ?? a.name))])} for ${money(p.total)}${sym && p.shares ? ` (${plural(p.shares, 'share')})` : ''} in ${plural(p.n, 'trade')}` : 'nothing'}`; };
  const when = time.label.startsWith('the') ? `in ${time.label}` : time.label;
  return {
    headline: `${side ? `You ${words(side)}` : `You ${words('buy')} and ${words('sell')}`} ${when}.`,
    values: [...(side !== 'sell' ? [usd('Bought', part('buy').total)] : []), ...(side !== 'buy' ? [usd('Sold', part('sell').total)] : []), num('Trades', items.length), ...(sym && side ? [num('Shares', part(side).shares)] : [])],
    steps: [...list(items, tradeLine, 14), `Period: ${day(time.from)} to ${day(Math.min(time.to, book.now))}`], source: historySource(book),
  };
}

const D = 'HOWMUCH TOTAL HAVE PORTFOLIO HOLDINGS ALL';

export const INCOME = [
  { id: 'dividends-received', need: 'DIVIDEND|INCOME|RECEIVED', may: `${D} DIVIDEND INCOME RECEIVED GAIN TIME SYM PERMONTH AVG GROUP`, syms: [0, 1], time: past, read: (q, b) => `dividends received ${(q.time ?? thisYear(b)).label}`, run: received,
    if: (q) => q.has('DIVIDEND') || (q.has('INCOME') && !q.has('PERMONTH') && q.has('RECEIVED', 'GAIN')) || (q.has('RECEIVED') && q.syms.length === 1 && !!q.time && /\bpa(y|id)\b/i.test(q.text)) },
  { id: 'top-payer', need: 'BIGGEST|SMALLEST DIVIDEND', may: `${D} RECEIVED GAIN TIME WHICH NUM COMPANY GROUP LIST`, nums: [0, 1], groups: [0, 1], time: past, rank: 1, read: (q, b) => `who paid you the most dividends ${(q.time ?? thisYear(b)).label}`, run: topPayer, if: (q) => !q.groups[0] || q.groups[0] === 'Stocks' },
  { id: 'dividends-expected', need: 'DIVIDEND|INCOME', may: `${D} DIVIDEND INCOME EXPECTED RECEIVED TIME SYM GAIN LIST SHOULD`, syms: [0, 1], time: (t) => t.future || t.ahead || t.calendarTo > t.to, rank: 1, read: () => 'dividends expected', run: expected,
    if: (q) => (q.has('EXPECTED') && !/\bnext\b(?! \w* ?(week|month|quarter|year|day))/i.test(q.text)) || !!q.time?.future },
  { id: 'dividend-next', need: 'DIVIDEND|RECEIVED', may: `${D} DIVIDEND EXPECTED RECEIVED WHEN SYM WHICH COMPANY`, syms: [0, 1], rank: 2, read: (q) => `the next dividend${q.syms[0] ? ` from ${q.syms[0].symbol}` : ''}`, run: nextDividend,
    if: (q) => (/\bnext\b/i.test(q.text) || (q.has('WHEN') && !/\b(did|last)\b/i.test(q.text))) && (q.has('DIVIDEND') || q.syms.length === 1) },
  { id: 'yield', need: 'YIELD|ONCOST|PERYEAR|PERMONTH', may: `${D} DIVIDEND INCOME YIELD ONCOST PERYEAR PERMONTH RECEIVED EXPECTED SYM AVG GAIN PCT TIME`, syms: [0, 1], time: () => false, rank: 1, read: (q) => `yearly dividends at today’s yields${q.syms[0] ? ` for ${q.syms[0].symbol}` : ''}`, run: yieldCard,
    if: (q) => q.has('YIELD', 'ONCOST') || q.has('DIVIDEND', 'INCOME') },
  { id: 'deposits', need: 'DEPOSIT', may: `${D} TIME CASH HOWMANY SINCEBUY`, time: past, read: (q, b) => `deposits ${(q.time ?? thisYear(b)).label}`, run: flow('deposit', 'Deposits', 'deposited'), if: (q) => !q.has('SINCEBUY') },
  { id: 'withdrawals', need: 'WITHDRAW', may: `${D} TIME CASH HOWMANY`, time: past, read: (q, b) => `withdrawals ${(q.time ?? thisYear(b)).label}`, run: flow('withdrawal', 'Withdrawals', 'withdrew') },
  { id: 'interest', need: 'INTEREST', may: `${D} TIME CASH GAIN RECEIVED`, time: past, read: (q, b) => `interest ${(q.time ?? thisYear(b)).label}`, run: flow('interest', 'Interest', 'earned interest of') },
  { id: 'lending', need: 'LENDING', may: `${D} TIME GAIN RECEIVED INCOME`, time: past, read: (q, b) => `stock lending income ${(q.time ?? thisYear(b)).label}`, run: flow('lending', 'Lending income', 'earned stock-lending income of') },
  { id: 'last-trade', need: 'BUY|SELL|TRADE LAST|WHEN', may: 'BUY SELL TRADE LAST WHEN SYM HOWMANY SHARES PRICE HOWMUCH HOLDINGS GROUP NUM WHICH COST', syms: [0, 1], groups: [0, 1], nums: [0, 1], read: (q) => `your last ${sideOf(q) ?? 'trade'}${q.syms[0] ? ` of ${q.syms[0].symbol}` : ''}`, run: lastTrade,
    if: (q) => (q.has('LAST') || (q.has('WHEN') && q.syms.length === 1 && /\bdid\b/i.test(q.text) && q.has('LAST'))) && (!q.nums[0] || q.nums[0].unit === 'plain') && (!q.groups[0] || q.groups[0] === 'Stocks') },
  { id: 'trades-in', need: 'BUY|SELL|TRADE TIME', may: 'BUY SELL TRADE SYM HOWMANY SHARES HOWMUCH HOLDINGS GROUP LIST TOTAL RECEIVED WHICH ALL COST HAVE WORTH', syms: [0, 1], groups: [0, 1], time: past, read: (q) => `${{ buy: 'buys', sell: 'sales' }[sideOf(q)] ?? 'trades'}${q.syms[0] ? ` of ${q.syms[0].symbol}` : ''} ${q.time.label}`, run: tradesIn,
    if: (q) => !q.groups[0] || q.groups[0] === 'Stocks' },
];
