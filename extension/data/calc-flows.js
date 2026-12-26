// Ask's calculations about money received or moved: dividends, interest, lending,
// deposits and withdrawals over a period. Pure functions; see calculator.js.

import { calendar, forChange, shift } from './calc-time.js';
import {
  money, signed, spct, joinAnd, plural, usd, num, date, day, needHome, needDetails, needActivity, heldOrSay, notHeld, Decline, changeOver, changeText,
  daysApart, addsUp, r2, DAY_MS as DAY,
} from './calc-kit.js';
import {
  sum, list, newest, nameOf, lows, cap, historySource, forever, YES_NO, onRecord, readNote, fromStart, sinceText, onAll, readBack, periodOf, periodNotes,
  wholeMonths, monthName, byMonth, ofGroup, groupName, FLOWS, itemLine, SAYS, saysOf,
} from './calc-ledger.js';
import { entryLine, pageDates, remaining } from './calc-dividends.js';
import { allYields } from './calc-yield.js';

// ---- Money received or moved: dividends, interest, lending, deposits, withdrawals -------

/** Paid dividends of one holding: from the History page, or its own page when that reaches further back. */
export function dividendsOf(sym, book, time) {
  const what = `${sym}’s dividends ${time.when}`;
  const own = (book.holdings[sym]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => ({ ...x, symbol: sym }));
  const reaches = book.activity && book.activitySince != null && calendar(book.activitySince, 'day')[0] <= time.from;
  if (!reaches && own.length && Math.min(...own.map((x) => x.date)) <= time.from && book.details.readAt >= Math.min(time.to, book.now) - DAY) return own.filter((a) => a.date >= time.from && a.date <= time.to);
  const items = onRecord(book, time, what);
  // History names companies: without this one's name, its payments can't be told apart.
  if (!book.names[sym] && !book.activity.some((a) => a.symbol === sym) && items.some((a) => a.kind === 'dividend' && !a.symbol)) throw new Decline('missing', `I don’t know the name Robinhood uses for ${sym}, so I can’t pick out its dividends.`, { need: { details: true } });
  return items.filter((a) => a.kind === 'dividend' && a.symbol === sym);
}

/** One kind of money over a period: the total, its count, average, months, largest or latest, as asked. */
export const flow = (kind) => (q, book) => {
  const f = FLOWS[kind];
  const sym = q.syms[0]?.symbol ?? null;
  const group = q.groups[0] ?? null;
  needDetails(book, `your ${f.what}`);
  if (sym && !heldOrSay(book, sym) && !book.activity?.some((a) => a.symbol === sym)) return notHeld(sym);
  const latest = q.has('LAST');
  const time = latest && !q.time ? { from: calendar(book.activitySince ?? book.now, 'day')[0], to: book.now, when: 'on record', ever: true } : periodOf(q, book);
  const all = (sym ? dividendsOf(sym, book, time) : onRecord(book, time, `your ${f.what} ${time.when}`).filter((a) => a.kind === kind)).sort(newest);
  const items = ofGroup(all, group, book);
  const from = group ? ` from your ${groupName(group)}` : '';
  const source = historySource(book);
  const line = itemLine(kind);
  const notes = periodNotes(book, time);
  const about = { source, assumed: !!time.assumed };

  if (latest) {
    if (!items.length) throw new Decline('not-in-data', `I don’t see a ${f.one}${sym ? ` from ${sym}` : ''} in your History, ${readBack(book)}.`);
    const n = Math.min(q.nums[0]?.v ?? 1, items.length);
    if (n > 1) return { headline: `Your last ${n} ${f.one}s: ${items.slice(0, n).map(line).join('; ')}.`, values: items.slice(0, n).map((i) => usd(day(i.date), i.amount)), steps: items.slice(0, n).map(line), notes: readNote(book, time), source };
    const [i] = items;
    const ago = daysApart(i.date, book.now);
    return { headline: `Your last ${f.one}${sym ? ` from ${sym}` : ''} was ${money(i.amount)}${kind === 'dividend' && !sym ? ` from ${nameOf(i)}` : ''} on ${day(i.date)}, ${ago === 0 ? 'today' : `${plural(ago, 'day')} ago`}.`, values: [usd(cap(f.one), i.amount), date('Date', i.date), num('Days ago', ago)], steps: items.slice(0, 5).map(line), notes: readNote(book, time), source };
  }

  const total = sum(items);
  const steps = [`${plural(items.length, 'payment')} from ${day(time.from)} to ${day(Math.min(time.to, book.now))}`.replace('payment', f.one.split(' ').at(-1)), ...list(items, line), `Added up: ${money(total)}`];
  const said = `${items.length ? f.said(money(total), sym) : f.none(sym)}${from} ${time.when}`;
  const values = [usd(f.label, total)];

  if (q.has('BIGGEST', 'SMALLEST')) {
    if (!items.length) return { headline: `${said}.`, values, steps: [], notes, ...about };
    const small = q.has('SMALLEST');
    const best = items.reduce((a, b) => ((small ? b.amount < a.amount : b.amount > a.amount) ? b : a));
    const ties = items.filter((i) => i.amount === best.amount);
    return {
      headline: `Your ${small ? 'smallest' : 'biggest'} single ${f.one}${sym ? ` from ${sym}` : from} ${time.when} was ${money(best.amount)}${kind === 'dividend' && !sym ? ` from ${nameOf(best)}` : ''}, on ${joinAnd([...new Set(ties.map((i) => day(i.date)))])}.`,
      values: [usd(cap(f.one), best.amount), date('Date', best.date)], steps: [...items].sort((a, b) => (small ? a.amount - b.amount : b.amount - a.amount)).slice(0, 10).map(line), notes, ...about,
    };
  }
  if (q.has('BYMONTH', 'PERMONTH')) {
    const rows = byMonth(items, time, book.now);
    const m = wholeMonths(time, book.now);
    const inside = m && (m.rolling ? total : sum(items.filter((i) => i.date >= m.from && i.date <= m.to)));
    const table = rows.map((r) => `${r.month}${r.cut ? ` (${r.cut})` : ''}: ${money(r.total)}`);
    if (q.has('BYMONTH') && rows.length > 1) {
      return { headline: `${cap(f.what)}${sym ? ` from ${sym}` : from} by month ${time.when}: ${rows.map((r) => `${r.month}${r.cut ? ` (${r.cut})` : ''} ${money(r.total)}`).join(', ')}. That’s ${money(total)} in all${m ? `, ${money(inside / m.n)} a month on average` : ''}.`, values: [...rows.map((r) => usd(r.month, r.total)), usd('In all', total), ...(m ? [usd('Per month', inside / m.n)] : [])], steps, notes, ...about };
    }
    if (!m) throw new Decline('not-in-data', `There isn’t a full month ${time.when} to average over. In all it’s ${money(total)}.`);
    return {
      headline: `${sym ? `${sym} paid you` : 'You averaged'} ${money(inside / m.n)} a month in ${f.what}${from} ${time.when}: ${money(inside)} over ${m.rolling ? plural(m.n, 'month') : `${plural(m.n, 'full month')}, ${monthName(m.from, true)}${m.n > 1 ? ` to ${monthName(m.to, true)}` : ''}`}.`,
      values: [usd('Per month', inside / m.n), usd('In all', inside), num('Months', m.n)], steps: [...table, `${money(inside)} ÷ ${m.n} = ${money(inside / m.n)}`],
      notes: [...notes, ...(m.rolling || m.to >= Math.min(time.to, book.now) - DAY ? [] : ['The month that isn’t over yet is left out of the average.'])], ...about,
    };
  }
  if (q.has('AVG')) {
    if (!items.length) return { headline: `${said}.`, values, steps: [], notes, ...about };
    return { headline: `Your average ${f.one}${sym ? ` from ${sym}` : from} ${time.when} was ${money(total / items.length)}: ${money(total)} over ${plural(items.length, f.one)}.`, values: [usd('Average', total / items.length), usd('In all', total), num('Count', items.length)], steps: [...steps, `${money(total)} ÷ ${items.length} = ${money(total / items.length)}`], notes, ...about };
  }

  // What the History holds beyond the period assumed, so "how much have I deposited" isn't only this year's.
  let more = '';
  if (time.assumed && !time.ever) {
    const back = book.activity.filter((a) => a.status === 'done' && a.kind === kind && (!sym || a.symbol === sym) && a.date < time.from);
    if (back.length && !group) { more = `. ${cap(sinceText(book))}${fromStart(book) ? '' : ', as far back as I read'}, it’s ${money(total + sum(back))}`; values.push(usd(cap(sinceText(book)), total + sum(back))); }
  }
  if (q.has('HOWMANY', 'WHEN')) {
    if (q.has('WHEN') && items.length) return { headline: `${cap(f.one)}s${sym ? ` from ${sym}` : from} ${time.when}: ${list(items, line, 8).join('; ')}.`, values: items.map((i) => date(cap(f.one), i.date)), steps, notes, ...about };
    return { headline: `${items.length ? `${plural(items.length, f.one)}${sym ? ` from ${sym}` : from} ${time.when}, ${money(total)} in all` : said}.`, values: [num('Count', items.length), usd(f.label, total)], steps, notes, ...about };
  }

  // This year's dividends are what came so far, plus what is still expected before it ends.
  let coming = '';
  if (kind === 'dividend' && !group && time.calendarTo > book.now) {
    const left = remaining(book, sym, time.calendarTo);
    if (left && left.total > 0) {
      coming = `, and about ${money(left.total)}${items.length ? ' more' : ''} is expected by ${day(time.calendarTo)}`;
      values.push(usd('Still expected', left.total), usd('With what’s expected', total + left.total));
      steps.push(...left.entries.map((e) => `Still expected: ${entryLine(e)}`));
      const page = pageDates(book, book.now, time.calendarTo, sym);
      if (page.text) notes.push(`${page.text.trim()} ${page.notes[0]}`);
    }
  }
  if (kind === 'deposit') {
    const out = sum(book.activity.filter((a) => a.status === 'done' && a.kind === 'withdrawal' && a.date >= time.from && a.date <= time.to));
    if (out) { more = `. You also withdrew ${money(out)}, so ${money(total - out)} net${more.replace(', it’s', ', you deposited')}`; values.push(usd('Net', total - out)); }
  }
  return { headline: `${said}${items.length > 1 && kind !== 'dividend' ? `, in ${plural(items.length, f.one)}` : ''}${coming}${more}.`, values, steps, notes, ...about };
};

/** "How much do I bring in": what usually comes in. */
export const comesIn = (q) => !q.has('INCOME', 'DIVIDEND') && lows(q, 'RECEIVED').some((w) => /^(bring in|brought in)$/.test(w) || (q.has('PERMONTH', 'PERYEAR', 'BYMONTH') && /^(get|getting|receive)$/.test(w)));
/** "What do I make a month": what comes in, as nobody's price gains are monthly. */
export const makesRegularly = (q) => q.has('PERMONTH', 'PERYEAR', 'BYMONTH') && q.has('GAIN') && lows(q, 'GAIN').every((w) => /^(make|making|earn|earned)$/.test(w));

export const lastDividend = flow('dividend');

/** All income: dividends, interest and stock lending together. */
export function income(q, book) {
  needDetails(book, 'your income');
  const yearBack = shift(calendar(book.now, 'day')[0], -1, 'year');
  const usual = (q.has('PERMONTH', 'PERYEAR', 'BYMONTH') || comesIn(q)) && !q.time;
  // "My monthly income" is what usually comes in: the last 12 months, when they were read.
  const time = usual ? { from: yearBack, to: book.now, when: 'in the last 12 months', label: 'the last 12 months', rolling: true, unit: 'month', n: 12 } : periodOf(q, book);
  const all = onRecord(book, time, `your income ${time.when}`);
  const items = all.filter((a) => ['dividend', 'interest', 'lending'].includes(a.kind)).sort(newest);
  const of = (k) => sum(items.filter((a) => a.kind === k));
  const total = sum(items);
  const m = q.has('PERMONTH', 'BYMONTH', 'AVG') ? wholeMonths(time, book.now) : null;
  const inside = m && (m.rolling ? total : sum(items.filter((i) => i.date >= m.from && i.date <= m.to)));
  if (q.has('PERMONTH', 'BYMONTH', 'AVG') && !m) throw new Decline('not-in-data', `There isn’t a full month ${time.when} to average over. In all it’s ${money(total)}.`);
  const split = [['dividend', 'dividends'], ['interest', 'interest'], ['lending', 'stock lending']].filter(([k]) => of(k)).map(([k, n]) => `${money(of(k))} in ${n}`);
  const table = q.has('BYMONTH') ? byMonth(items, time, book.now) : [];
  let gains = '';
  const values = [usd('Income', total), ...(m ? [usd('Per month', inside / m.n)] : []), usd('Dividends', of('dividend')), usd('Interest', of('interest')), usd('Lending', of('lending'))];
  const notes = periodNotes(book, time);
  // "How much did I earn" can mean the price gains too, so say those as well.
  if (q.has('GAIN') && q.time) {
    try {
      const c = changeOver(book, forChange(q.time));
      if (c.unsure.length || !addsUp(c.base)) throw new Decline('not-in-data', 'I can’t separate price gains for that time.');
      gains = ` Apart from that, price moves ${c.priceEffect < 0 ? 'cost you' : 'made you'} ${money(Math.abs(c.priceEffect))} (${spct(c.pricePct)}) ${changeText(q.time)}.`;
      values.push(usd('From price moves', c.priceEffect));
      notes.push(...c.notes);
    } catch (e) { if (!(e instanceof Decline)) throw e; notes.push(`Price gains aren’t in this. ${e.message}`); }
  }
  // What is usual can also mean what today's holdings pay from here on.
  if (usual) {
    try {
      const year = allYields(book).reduce((n, p) => n + p.v, 0);
      const month = q.has('PERMONTH', 'BYMONTH');
      gains = ` At today’s yields your dividends alone come to about ${money(month ? year / 12 : year)} a ${month ? 'month' : 'year'}.`;
      values.push(usd('Dividends a year at today’s yields', year), ...(month ? [usd('A month', year / 12)] : []));
    } catch (e) { if (!(e instanceof Decline)) throw e; }
  }
  return {
    headline: `You earned ${money(total)} in income ${time.when}${split.length > 1 ? `: ${joinAnd(split)}` : split.length ? `, all in ${split[0].split(' in ')[1]}` : ''}.${m ? ` That’s ${money(inside / m.n)} a month on average${m.rolling ? '' : `, over ${plural(m.n, 'full month')}`}.` : ''}${table.length > 1 ? ` By month: ${table.map((r) => `${r.month}${r.cut ? ` (${r.cut})` : ''} ${money(r.total)}`).join(', ')}.` : ''}${gains}`,
    values, steps: [...list(items, (i) => `${day(i.date)} ${SAYS[i.kind](i)}`), `Added up: ${money(total)}`, ...(m ? [`${money(inside)} ÷ ${m.n} months = ${money(inside / m.n)}`] : [])], notes, source: historySource(book), assumed: !!time.assumed,
  };
}

/** Dividends, interest and lending received this year, or null when the History read doesn't cover it. */
export function incomeThisYear(book) {
  const time = { from: calendar(book.now, 'year')[0], to: book.now };
  try { return sum(onRecord(book, time, 'your income').filter((a) => ['dividend', 'interest', 'lending'].includes(a.kind))); } catch (e) { if (e instanceof Decline) return null; throw e; }
}

/** "What money came in": deposits and income, each on its own. */
export function moneyIn(q, book) {
  const time = periodOf(q, book);
  const items = onRecord(book, time, `what came in ${time.when}`);
  const [put, got] = [sum(items.filter((a) => a.kind === 'deposit')), sum(items.filter((a) => ['dividend', 'interest', 'lending'].includes(a.kind)))];
  const left = time.calendarTo > book.now ? remaining(book, null, time.calendarTo) : null;
  const more = left?.total ? ` About ${money(left.total)} more in dividends is expected by ${day(time.calendarTo)}.` : '';
  return { headline: `${put + got ? `${money(put + got)} came in ${time.when}: ${money(put)} you deposited and ${money(got)} in dividends, interest and stock lending` : `Nothing came in ${time.when}: no deposit, dividend, interest or stock lending`}.${more}`, values: [usd('In all', put + got), usd('Deposits', put), usd('Income', got), ...(more ? [usd('Still expected', left.total)] : [])], steps: list(items.filter((a) => ['deposit', 'dividend', 'interest', 'lending'].includes(a.kind)).sort(newest), saysOf), notes: ['What you sold isn’t counted: that money was already in the account.', ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed };
}

/** "Money in and out this year", "cash flow": what came in, what went out, and the difference. */
export function inAndOut(q, book) {
  const time = periodOf(q, book);
  const items = onRecord(book, time, `money in and out ${time.when}`);
  const of = (...kinds) => sum(items.filter((a) => kinds.includes(a.kind)));
  const [put, got, out] = [of('deposit'), of('dividend', 'interest', 'lending'), of('withdrawal')];
  const net = r2(put + got - out);
  return { headline: `${cap(time.when)}, ${money(put + got)} came in (${money(put)} you deposited and ${money(got)} in dividends, interest and stock lending) and ${out ? `${money(out)} went out` : 'nothing went out'}. That’s ${signed(net)} net.`, values: [usd('In', put + got), usd('Out', out), usd('Net', net), usd('Deposits', put), usd('Income', got), usd('Net deposits', put - out)], steps: list(items.filter((a) => ['deposit', 'withdrawal', 'dividend', 'interest', 'lending'].includes(a.kind)).sort(newest), saysOf), notes: ['Buys and sales aren’t counted: that money stays in the account.', ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed };
}

/** "Which months did I miss a deposit", "did I deposit every month", "how many months did I add money". */
export function depositMonths(q, book) {
  const kind = q.has('WITHDRAW') ? 'withdrawal' : 'deposit';
  const time = periodOf(q, book);
  const items = onRecord(book, time, `your ${FLOWS[kind].what} ${time.when}`).filter((a) => a.kind === kind);
  const rows = byMonth(items, time, book.now);
  const [some, none] = [rows.filter((r) => r.total > 0), rows.filter((r) => !r.total)];
  const name = (xs) => joinAnd(xs.map((r) => `${r.month}${r.cut ? ` (${r.cut})` : ''}`));
  const base = { steps: rows.map((r) => `${r.month}${r.cut ? ` (${r.cut})` : ''}: ${money(r.total)}`), notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed };
  if (q.has('STREAK')) {
    const runs = [];
    for (const r of rows) { if (!r.total) { runs.push([]); continue; } if (!runs.length) runs.push([]); runs.at(-1).push(r); }
    const best = runs.reduce((a, b) => (b.length > a.length ? b : a), []);
    const now = runs.at(-1) ?? [];
    return { ...base, headline: `${now.length ? `You’ve made a ${FLOWS[kind].one} ${plural(now.length, 'month')} in a row, since ${now[0].month}` : `There’s no ${FLOWS[kind].one} this month yet`}.${best.length > now.length ? ` The longest run ${time.when} was ${plural(best.length, 'month')}: ${best[0].month} to ${best.at(-1).month}.` : ''}`, values: [num('Months in a row', now.length), num('Longest run', best.length)] };
  }
  if (q.has('BIGGEST')) {
    const top = [...some].sort((a, b) => b.total - a.total).slice(0, 3);
    return { ...base, headline: top.length ? `${top[0].month} had the most in ${FLOWS[kind].what} ${time.when}: ${money(top[0].total)}.${top.length > 1 ? ` Then ${joinAnd(top.slice(1).map((r) => `${r.month} (${money(r.total)})`))}.` : ''}` : `${FLOWS[kind].none()} ${time.when}.`, values: top.map((r) => usd(r.month, r.total)) };
  }
  if (q.has('HOWOFTEN')) {
    const n = items.length;
    const days = daysApart(time.from, Math.min(time.to, book.now)) + 1;
    return { ...base, headline: n ? `You made ${plural(n, FLOWS[kind].one)} ${time.when}, one every ${plural(Math.round(days / n), 'day')} on average, in ${some.length} of the ${rows.length} months.` : `${FLOWS[kind].none()} ${time.when}.`, values: [num('Count', n), num('Days between', n ? days / n : 0), num('Months with', some.length)] };
  }
  const missed = q.has('MISS', 'NOT');
  const every = !missed && YES_NO.test(q.text);
  const yes = !YES_NO.test(q.text) ? '' : (missed ? none.length > 0 : none.length === 0) ? 'Yes. ' : 'No. ';
  const one = FLOWS[kind].one;
  const lead = missed || every ? (none.length ? `${none.length} of the ${rows.length} months ${time.when} had no ${one}: ${name(none)}.` : `Every month ${time.when} had a ${one}.`) : `${some.length} of the ${rows.length} months ${time.when} had a ${one}: ${name(some)}.`;
  return { headline: `${yes}${lead}${missed || every ? (some.length && none.length ? ` The other ${some.length} did.` : '') : none.length ? ` ${none.length} had none.` : ''}`, values: [num('Months without', none.length), num('Months with', some.length), num('Months', rows.length)], ...base };
}

/** "When did I take out the 300", "did I deposit 1,000 in September": the item of that amount. */
export function ofAmount(q, book) {
  const kind = q.has('WITHDRAW') ? 'withdrawal' : q.has('DEPOSIT', 'COST') ? 'deposit' : q.has('INTEREST') ? 'interest' : 'dividend';
  const { one } = FLOWS[kind];
  const n = q.nums[0].v;
  const time = q.time ? periodOf(q, book) : { ...onAll(book), assumed: false };
  const all = onRecord(book, time, `your ${FLOWS[kind].what} ${time.when}`).filter((a) => a.kind === kind).sort(newest);
  const hits = all.filter((a) => Math.abs(a.amount - n) < 0.005 || (Number.isInteger(n) && Math.trunc(a.amount) === n));
  const about = { notes: periodNotes(book, time), source: historySource(book) };
  const total = sum(all);
  // "Have I deposited 10k this year": the total, when no single one was that.
  if (!hits.length && YES_NO.test(q.text) && q.time) return { headline: `${total >= n ? 'Yes' : 'No'}: ${all.length ? `${FLOWS[kind].said(money(total))[0].toLowerCase()}${FLOWS[kind].said(money(total)).slice(1)} ${time.when}${all.length > 1 ? `, in ${plural(all.length, one)}` : ''}, ${total > n ? 'more' : total < n ? 'less' : 'exactly'} than ${money(n)}`.replace('exactly than', 'exactly') : `${FLOWS[kind].none()} ${time.when}`.replace(/^Y/, 'y')}.`, values: [usd(FLOWS[kind].label, total)], steps: all.map(itemLine(kind)), ...about };
  const others = all.length ? ` What I do see: ${list(all, itemLine(kind), 5).join('; ')}.` : '';
  if (hits.length > 1 && q.has('LAST')) hits.length = 1;
  if (!hits.length) return { headline: `${YES_NO.test(q.text) ? 'No: ' : ''}I don’t see a ${one} of ${money(n)} ${time.when}.${others}`, values: [num('Found', 0)], steps: all.map(itemLine(kind)), ...about };
  return { headline: `${YES_NO.test(q.text) ? 'Yes: ' : ''}${hits.length === 1 ? `${YES_NO.test(q.text) ? 'your' : 'Your'} ${money(hits[0].amount)} ${one}${kind === 'dividend' ? ` from ${nameOf(hits[0])}` : ''} was on ${day(hits[0].date)}, ${daysApart(hits[0].date, book.now) ? `${plural(daysApart(hits[0].date, book.now), 'day')} ago` : 'today'}.` : `${plural(hits.length, one)} of ${money(n)} ${time.when}: ${joinAnd(hits.map((h) => day(h.date)))}.`}`, values: hits.flatMap((h) => [date(cap(one), h.date), usd(cap(one), h.amount)]), steps: hits.map(itemLine(kind)), ...about };
}

export function netDeposits(q, book) {
  const time = q.time || forever(q) ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your deposits ${time.when}`);
  const [ins, outs] = ['deposit', 'withdrawal'].map((k) => items.filter((a) => a.kind === k).sort(newest));
  const [a, b] = [sum(ins), sum(outs)];
  const net = r2(a - b);
  // "Did I withdraw more than I deposited".
  const dir = YES_NO.test(q.text) && q.has('MORE', 'LESS', 'OVER', 'UNDER') ? (q.has('MORE', 'OVER') ? 1 : -1) * (q.tokens.findIndex((t) => t.tag === 'WITHDRAW') < q.tokens.findIndex((t) => t.tag === 'DEPOSIT') ? -1 : 1) : 0;
  return {
    headline: `${dir ? (Math.sign(net) === dir ? 'Yes. ' : 'No. ') : ''}${net < 0 ? `You took out ${money(-net)} more than you put in` : `You put in ${money(net)} net`} ${time.when}: ${money(a)} deposited and ${money(b)} withdrawn.`,
    values: [usd('Net', net), usd('Deposits', a), usd('Withdrawals', b)],
    steps: [...list(ins, (i) => `${day(i.date)} deposited ${money(i.amount)}`), ...list(outs, (i) => `${day(i.date)} withdrew ${money(i.amount)}`), `${money(a)} − ${money(b)} = ${money(net)}`], notes: periodNotes(book, time), source: historySource(book),
  };
}

/**
 * Whether the History that was read goes back to the first day: only then do
 * its trades add up to every share held, and all of its money to today's cash.
 */
export function reachesStart(book) {
  if (fromStart(book)) return true;
  const a = needHome(book);
  const items = needActivity(book, null);
  const shares = new Map();
  let cash = 0;
  for (const i of items) {
    if (i.kind === 'buy' || i.kind === 'sell') {
      if (!i.symbol || i.shares == null) return false;
      shares.set(i.symbol, (shares.get(i.symbol) ?? 0) + (i.kind === 'buy' ? i.shares : -i.shares));
    }
    cash += ['deposit', 'sell', 'dividend', 'interest', 'lending'].includes(i.kind) ? i.amount : ['withdrawal', 'buy'].includes(i.kind) ? -i.amount : NaN;
  }
  for (const p of a.positions) { if (Math.abs((shares.get(p.symbol) ?? 0) - p.quantity) > 1e-4) return false; shares.delete(p.symbol); }
  if ([...shares.values()].some((n) => Math.abs(n) > 1e-4)) return false;
  return book.snap.buyingPower != null && Math.abs(cash - book.snap.buyingPower) <= Math.max(5, book.snap.accountValue * 0.002);
}

/** Money in minus money out, against what the account is worth: only honest when every deposit is on record. */
export function lifetimeGain(q, book) {
  const a = needHome(book);
  const time = { from: calendar(book.activitySince ?? book.now, 'day')[0], to: book.now, when: 'on record' };
  const items = onRecord(book, time, 'your deposits');
  const put = sum(items.filter((i) => i.kind === 'deposit'));
  const out = sum(items.filter((i) => i.kind === 'withdrawal'));
  if (!reachesStart(book)) throw new Decline('not-in-data', `I only read your History back to ${day(book.activitySince)}, and what’s in it doesn’t account for everything you hold. Earlier deposits are missing, so what you made on them would be wrong.`);
  const value = book.snap.accountValue ?? a.total;
  const gain = value - (put - out);
  return {
    headline: `You’re ${gain < 0 ? 'down' : 'up'} ${money(Math.abs(gain))} on the money you put in: you deposited ${money(put)}${out ? `, withdrew ${money(out)},` : ''} and your account is worth ${money(value)}.`,
    values: [usd('Gain', gain), usd('Deposits', put), usd('Withdrawals', out), usd('Account value', value)], steps: [`Put in: ${money(put)} − ${money(out)} = ${money(put - out)}`, `${money(value)} − ${money(put - out)} = ${signed(gain)}`],
    notes: ['Dividends, interest and everything you sold along the way are in this.'], source: historySource(book),
  };
}

/** The first deposit, dividend and so on: of a period, or of all time when the History goes back to the start. */
export function firstFlow(q, book) {
  const kind = q.has('DEPOSIT') ? 'deposit' : q.has('WITHDRAW') ? 'withdrawal' : q.has('INTEREST') ? 'interest' : 'dividend';
  const { one } = FLOWS[kind];
  const sym = q.syms[0]?.symbol;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const t = onRecord(book, time, `your ${FLOWS[kind].what}`).filter((a) => a.kind === kind && (!sym || a.symbol === sym)).sort((a, b) => a.date - b.date)[0];
  const of = sym ? ` from ${sym}` : '';
  if (!t) throw new Decline('not-in-data', `I don’t see a ${one}${of} ${time.when}.`);
  if (!q.time && !fromStart(book)) throw new Decline('not-in-data', `I only read your History back to ${day(book.activitySince)}, so your first ${one}${of} may be older. The earliest I have is ${itemLine(kind)(t)}.`);
  return { headline: `Your first ${one}${of}${q.time ? ` ${time.when}` : ''} was ${money(t.amount)}${kind === 'dividend' && !sym ? ` from ${nameOf(t)}` : ''} on ${day(t.date)}.`, values: [usd(cap(one), t.amount), date('Date', t.date)], steps: [itemLine(kind)(t)], notes: readNote(book, time), source: historySource(book) };
}
