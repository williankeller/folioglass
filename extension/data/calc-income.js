// Ask's calculations about money in and out: dividends received and expected,
// yield, interest, deposits, trades. Pure functions; see calculator.js.

import { KNOWN_ETFS } from './portfolio.js';
import { dividendCalendar, frequencyOf, yieldOnCost } from './dividends.js';
import { calendar, forChange, shift } from './calc-time.js';
import {
  r2, money, signed, pct, qty, joinAnd, plural, usd, per, num, date, day, needHome, needDetails, needActivity, needAllReturns,
  heldOrSay, notHeld, periodText, changeText, changeOver, addsUp, spct, daysApart, Decline, DAY_MS as DAY,
} from './calc-kit.js';

const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
const sum = (xs) => r2(xs.reduce((n, x) => n + x.amount, 0));
const past = (t) => !t.future;
const list = (xs, f, n = 14) => (xs.length > n ? [...xs.slice(0, n).map(f), `…and ${xs.length - n} more`] : xs.map(f));
const newest = (a, b) => b.date - a.date;
const nameOf = (i) => i.symbol ?? i.name ?? 'an unnamed company';
const lows = (q, tag) => q.tokens.filter((t) => t.tag === tag).map((t) => t.low);
const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
const historySource = (book) => `Your Robinhood History page, read ${day(book.details.readAt)}`;
/** "How much have I made from dividends" is money received; "dividend growth" or "dividends up" isn't. */
const earned = (q) => lows(q, 'GAIN').every((w) => /^(made|make|making|earned|earn|returned)$/.test(w));
/** "Since I opened my account" and "lifetime", but not "since I bought". */
const forever = (q) => q.has('EVER') || lows(q, 'SINCEBUY').some((w) => /^(all[ -]time|lifetime|to date|since i (started|opened|invested))$/.test(w));
const foreverOnly = (q) => !q.has('SINCEBUY') || (forever(q) && lows(q, 'SINCEBUY').every((w) => !/bought|buying|purchase|paid|got/.test(w)));
/** "KO pays", "pays me" and "was I paid" are money coming in; "I paid" is money going out. */
const paysMe = (q) => lows(q, 'COST').every((w) => /^(pay|paid)$/.test(w)) && !/\bi (?:last )?(paid|pay)\b|\b(did|do|have) i pay\b|\bpaid for\b/i.test(q.text.replace(/\b(?:was|am|have) i (?:last |ever )?(?:been )?paid\b/gi, 'paid me'));
/** "KO paid", "paid by O": a holding is what pays, so it's a dividend and not what you paid for it. */
const PAYS = /^(pay|paid|pays|paying|paid out|pay out|payout|payouts|gave|give|gives|gave me|paid me|pay me|pays me)$/;
const holdingPays = (q) => q.syms.length === 1 && paysMe(q) && (/\bpaid (?:out )?(?:to me )?by\b/i.test(q.text) || q.tokens.some((t, i) => t.tag === 'SYM' && ['COST', 'RECEIVED'].includes(q.tokens[i + 1]?.tag) && PAYS.test(q.tokens[i + 1].low)) || (!/\b(?:i|we|my|to|for)\b/i.test(q.text) && q.tokens.some((t, i) => t.tag === 'COST' && t.low === 'pay' && q.tokens[i + 1]?.tag === 'SYM')));
const YES_NO = /^\W*(?:(?:and|so|but|ok) )*(?:am|is|are|did|do|does|has|have|was|were|will)\b/i;
/** "Total return with dividends": a return, not the dividends. */
const withDividends = (q) => /\b(with|including|plus|counting|include)\b[^?]*\b(dividends?|divs?)\b/i.test(q.text) && q.has('GAIN');

// ---- The History page, for a period ---------------------------------------------------

/**
 * Items from the History page in a period. It is read by hand, so it can be
 * older than the period asked about: what happened after it was read isn't in
 * it, and "you bought nothing" would be a guess.
 */
function onRecord(book, time, what) {
  const d = needDetails(book, 'your History page');
  const end = Math.min(time.to, book.now);
  const items = needActivity(book, time.from, what, time.to);
  const oneDay = time.to - time.from <= DAY;
  if (d.readAt < end && (oneDay ? daysApart(d.readAt, end) > 0 : end - d.readAt > DAY)) {
    throw new Decline('missing', `I last read your History page on ${day(d.readAt)}, so ${what} could be missing something newer.`, { need: { details: true } });
  }
  return items.filter((a) => a.date >= time.from && a.date <= time.to);
}
/** Said when items after the read may be missing (up to a day old is close enough to answer). */
const readNote = (book, time) => {
  const end = Math.min(time.to, book.now);
  if (end - book.details.readAt <= 3600e3) return [];
  return [`Your History page was read ${new Date(book.details.readAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Anything after that isn’t counted.`];
};

/** Whether the whole History was read, back to the account's first day. */
const fromStart = (book) => !!book.details?.income?.reachedStart;
const sinceText = (book) => (fromStart(book) ? 'since you opened your account' : `since ${day(book.activitySince ?? book.now)}`);
/** Everything on the History page: what "ever" and a question about trades without a period mean. */
const onAll = (book) => ({ from: calendar(book.activitySince ?? book.now, 'day')[0], to: book.now, when: sinceText(book), label: sinceText(book), ever: true, assumed: true });
const readBack = (book) => (fromStart(book) ? 'which I read back to the start' : `which I read back to ${day(book.activitySince)}`);

/** The period a question about past money is for: { from, to, when, ever?, assumed? }. */
function periodOf(q, book) {
  if (q.time) return { ...q.time, when: periodText(q.time) };
  const since = book.activitySince;
  if (forever(q) && since != null) return { ...onAll(book), assumed: false };
  const [jan1] = calendar(book.now, 'year');
  if (since != null && since > jan1 && daysApart(jan1, since) > 0) return onAll(book);
  return { from: jan1, to: book.now, when: 'this year', label: 'this year', assumed: true };
}
const reachNote = (book) => (fromStart(book) ? 'Your History page was read back to the day you opened your account.' : `Your History page was read back to ${day(book.activitySince)}. Anything before that isn’t counted.`);
const periodNotes = (book, time) => [...(time.ever ? [reachNote(book)] : time.assumed ? ['You didn’t say a period, so this is since January 1.'] : []), ...readNote(book, time)];

/**
 * The whole months in a period, to average over: "the last 3 months" is three,
 * and a month that isn't finished is left out. { n, from, to, left? } or null.
 */
function wholeMonths(time, now) {
  const months = { month: 1, quarter: 3, year: 12 }[time.unit];
  if (time.rolling && months) return { n: time.n * months, from: time.from, to: time.to, rolling: true };
  const end = Math.min(time.to, now);
  let from = calendar(time.from, 'month')[0];
  if (daysApart(from, time.from) > 0) from = shift(from, 1, 'month');
  let n = 0;
  let to = from - 1;
  for (let t = from; calendar(t, 'month')[1] <= end; t = shift(t, 1, 'month')) { n += 1; [, to] = calendar(t, 'month'); }
  return n ? { n, from, to } : null;
}
const monthName = (t, long = false) => new Date(t).toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: 'numeric' });
/** Amounts by calendar month, oldest first, including months with none. */
function byMonth(items, time, now) {
  const rows = [];
  const end = Math.min(time.to, now);
  for (let t = calendar(time.from, 'month')[0]; t <= end; t = shift(t, 1, 'month')) {
    const [a, b] = calendar(t, 'month');
    const cut = [time.from > a && daysApart(a, time.from) > 0 ? `from ${day(time.from)}` : null, b > end ? 'so far' : null].filter(Boolean).join(', ');
    rows.push({ month: monthName(t), cut, total: sum(items.filter((i) => i.date >= a && i.date <= b)) });
  }
  return rows;
}

const kindOf = (book, sym) => book.held(sym)?.kind ?? book.records.flatMap((r) => r.positions).find((p) => p.symbol === sym)?.kind ?? (KNOWN_ETFS.has(sym) ? 'etf' : null);
/** Items of one group. Declines when something can't be placed: the total would be short without a word. */
function ofGroup(items, group, book) {
  if (!group) return items;
  const lost = items.filter((i) => !i.symbol || !kindOf(book, i.symbol));
  if (lost.length) throw new Decline('not-in-data', `I can’t tell whether ${joinAnd([...new Set(lost.map(nameOf))])} is a stock or a fund, so I can’t split that by type.`);
  return items.filter((i) => kindOf(book, i.symbol) === KIND[group]);
}
const groupName = (g) => ({ Stocks: 'individual stocks', ETFs: 'ETFs', Crypto: 'crypto' })[g];

// ---- Money received or moved: dividends, interest, lending, deposits, withdrawals -------

/** Paid dividends of one holding: from the History page, or its own page when that reaches further back. */
function dividendsOf(sym, book, time) {
  const what = `${sym}’s dividends ${time.when}`;
  const own = (book.holdings[sym]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => ({ ...x, symbol: sym }));
  const reaches = book.activity && book.activitySince != null && calendar(book.activitySince, 'day')[0] <= time.from;
  if (!reaches && own.length && Math.min(...own.map((x) => x.date)) <= time.from && book.details.readAt >= Math.min(time.to, book.now) - DAY) return own.filter((a) => a.date >= time.from && a.date <= time.to);
  const items = onRecord(book, time, what);
  // History names companies: without this one's name, its payments can't be told apart.
  if (!book.names[sym] && !book.activity.some((a) => a.symbol === sym) && items.some((a) => a.kind === 'dividend' && !a.symbol)) throw new Decline('missing', `I don’t know the name Robinhood uses for ${sym}, so I can’t pick out its dividends.`, { need: { details: true } });
  return items.filter((a) => a.kind === 'dividend' && a.symbol === sym);
}

/**
 * How each kind of money is said. said(amount): "You received $5.00 in dividends".
 * none: "You received no dividends". one/many: what a single one is called.
 */
const FLOWS = {
  dividend: { what: 'dividends', label: 'Dividends received', one: 'dividend payment', said: (m, sym) => (sym ? `${sym} paid you ${m} in dividends` : `You received ${m} in dividends`), none: (sym) => (sym ? `${sym} paid you no dividends` : 'You received no dividends') },
  deposit: { what: 'deposits', label: 'Deposits', one: 'deposit', said: (m) => `You deposited ${m}`, none: () => 'You deposited nothing' },
  withdrawal: { what: 'withdrawals', label: 'Withdrawals', one: 'withdrawal', said: (m) => `You withdrew ${m}`, none: () => 'You withdrew nothing' },
  interest: { what: 'interest', label: 'Interest', one: 'interest payment', said: (m) => `You earned ${m} in interest`, none: () => 'You earned no interest' },
  lending: { what: 'stock-lending income', label: 'Lending income', one: 'lending payment', said: (m) => `You earned ${m} from stock lending`, none: () => 'You earned nothing from stock lending' },
};
const itemLine = (kind) => (i) => `${day(i.date)} ${kind === 'dividend' || kind === 'lending' ? `${nameOf(i)} ` : ''}${money(i.amount)}`;

/** One kind of money over a period: the total, its count, average, months, largest or latest, as asked. */
const flow = (kind) => (q, book) => {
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
    }
  }
  if (kind === 'deposit') {
    const out = sum(book.activity.filter((a) => a.status === 'done' && a.kind === 'withdrawal' && a.date >= time.from && a.date <= time.to));
    if (out) { more = `. You also withdrew ${money(out)}, so ${money(total - out)} net${more.replace(', it’s', ', you deposited')}`; values.push(usd('Net', total - out)); }
  }
  return { headline: `${said}${items.length > 1 && kind !== 'dividend' ? `, in ${plural(items.length, f.one)}` : ''}${coming}${more}.`, values, steps, notes, ...about };
};

/** "How much do I bring in": what usually comes in. */
const comesIn = (q) => !q.has('INCOME', 'DIVIDEND') && lows(q, 'RECEIVED').some((w) => /^(bring in|brought in)$/.test(w) || (q.has('PERMONTH', 'PERYEAR', 'BYMONTH') && /^(get|getting|receive)$/.test(w)));
/** "What do I make a month": what comes in, as nobody's price gains are monthly. */
const makesRegularly = (q) => q.has('PERMONTH', 'PERYEAR', 'BYMONTH') && q.has('GAIN') && lows(q, 'GAIN').every((w) => /^(make|making|earn|earned)$/.test(w));

export const lastDividend = flow('dividend');

/** All income: dividends, interest and stock lending together. */
function income(q, book) {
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
function moneyIn(q, book) {
  const time = periodOf(q, book);
  const items = onRecord(book, time, `what came in ${time.when}`);
  const [put, got] = [sum(items.filter((a) => a.kind === 'deposit')), sum(items.filter((a) => ['dividend', 'interest', 'lending'].includes(a.kind)))];
  const left = time.calendarTo > book.now ? remaining(book, null, time.calendarTo) : null;
  const more = left?.total ? ` About ${money(left.total)} more in dividends is expected by ${day(time.calendarTo)}.` : '';
  return { headline: `${money(put + got)} came in ${time.when}: ${money(put)} you deposited and ${money(got)} in dividends, interest and stock lending.${more}`, values: [usd('In all', put + got), usd('Deposits', put), usd('Income', got), ...(more ? [usd('Still expected', left.total)] : [])], steps: list(items.filter((a) => ['deposit', 'dividend', 'interest', 'lending'].includes(a.kind)).sort(newest), saysOf), notes: ['What you sold isn’t counted: that money was already in the account.', ...periodNotes(book, time)], source: historySource(book), assumed: !!time.assumed };
}

function netDeposits(q, book) {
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
function reachesStart(book) {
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
function lifetimeGain(q, book) {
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

// ---- Who pays --------------------------------------------------------------------------

/** "Biggest dividend" alone could be one payment or the holding that paid most: the answer says both. */
const bareBiggest = (q) => !q.has('WHICH', 'HOLDINGS', 'GROUP', 'COMPANY', 'RECEIVED', 'COST');

/** Dividends added up per holding: the most, the least, or the whole list. */
function payers(q, book) {
  const yearBack = { from: shift(calendar(book.now, 'day')[0], -1, 'year'), to: book.now, label: 'the last year', when: 'in the last year' };
  const who = q.has('LIST', 'WHICH') && !q.has('BIGGEST', 'SMALLEST') && !q.time && !forever(q) && (book.activitySince ?? Infinity) <= yearBack.from;
  const time = who ? yearBack : periodOf(q, book);
  const items = ofGroup(onRecord(book, time, `your dividends ${time.when}`).filter((a) => a.kind === 'dividend'), q.groups[0] === 'Stocks' && !/individual|single/.test(q.text) ? null : q.groups[0], book);
  const by = new Map();
  for (const i of items) by.set(nameOf(i), r2((by.get(nameOf(i)) ?? 0) + i.amount));
  const small = q.has('SMALLEST');
  const rows = [...by].sort((a, b) => (small ? a[1] - b[1] : b[1] - a[1]));
  const about = { notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed };
  if (!rows.length) return { headline: `You received no dividends ${time.when}.`, values: [usd('Dividends', 0)], steps: [], ...about };
  const said = ([s, v]) => `${s} ${money(v)}`;
  const steps = [...rows.map(([s, v]) => `${s}: ${money(v)}`), `Added up: ${money(sum(items))}`];
  if (!q.has('BIGGEST', 'SMALLEST')) return { headline: `${plural(rows.length, 'holding')} paid you ${money(sum(items))} in dividends ${time.when}: ${joinAnd(rows.map(said))}.`, values: [...rows.map(([s, v]) => usd(s, v)), usd('In all', sum(items)), num('Holdings', rows.length)], steps, ...about };
  const n = Math.min(q.nums[0]?.v ?? 1, rows.length);
  const single = items.reduce((a, b) => ((small ? b.amount < a.amount : b.amount > a.amount) ? b : a));
  const either = bareBiggest(q) && n === 1;
  return {
    headline: n > 1 ? `Your ${small ? 'smallest' : 'top'} ${n} dividend payers ${time.when}: ${joinAnd(rows.slice(0, n).map(said))}.`
      : `${rows[0][0]} paid you the ${small ? 'least' : 'most'} in dividends ${time.when}: ${money(rows[0][1])}.${either ? ` The ${small ? 'smallest' : 'biggest'} single payment was ${money(single.amount)} from ${nameOf(single)} on ${day(single.date)}.` : ''}`,
    values: [...rows.slice(0, n).map(([s, v]) => usd(s, v)), ...(either ? [usd('Single payment', single.amount)] : [])], steps, ...about,
  };
}
/** "Biggest dividend payment" is one payment; "who pays me the most" is a holding. */
const onePayment = (q) => /\b(payment|payout|check|deposit)s?\b/i.test(q.text) || /\bsingle\b(?! (?:stock|holding|company|payer))/i.test(q.text);

// ---- Dividends to come -------------------------------------------------------------------

const entryLine = (e) => `${day(e.date)} ${nameOf(e)} ${money(e.amount)} (${e.status})`;
const ESTIMATE = 'Estimated payments repeat each holding’s last dividend on its usual schedule. Companies can change them.';

/** What is expected from now to `to`. Only for holdings you still have. */
function calendarFor(book, to) {
  const d = needDetails(book, 'your dividends');
  needHome(book);
  const mine = Object.fromEntries(Object.entries(d.holdings).filter(([s]) => book.held(s)));
  const start = calendar(book.now, 'day')[0];
  const days = Math.max(1, Math.ceil((to - book.now) / DAY));
  const entries = dividendCalendar(mine, d.income?.pending ?? [], book.now, days).entries.map((e) => ({ ...e, symbol: e.symbol ?? book.symbols.find((s) => book.names[s] && [book.names[s].raw, book.names[s].clean].some((n) => n.toLowerCase() === String(e.name).toLowerCase())) ?? null }));
  return entries.filter((e) => e.date >= start && e.date <= to);
}
/** Holdings whose next dividends can't be worked out: { unread, short }. short: they pay, but too few payments were read to know when. */
function blind(book, sym = null) {
  const syms = sym ? [sym] : book.symbols;
  const unread = syms.filter((s) => !book.holdings[s] && book.held(s).kind !== 'crypto');
  const short = syms.filter((s) => { const h = book.holdings[s]; return h?.dividendYield > 0 && !frequencyOf((h.dividends ?? []).filter((x) => x.status === 'done').map((x) => x.date)); });
  return { unread, short };
}
const yearly = (book, s) => ((book.held(s)?.value ?? 0) * (book.holdings[s]?.dividendYield ?? 0)) / 100;
function needSchedule(book, sym = null) {
  const { unread, short } = blind(book, sym);
  if (unread.length) throw new Decline('missing', `I haven’t read the dividends of ${joinAnd(unread)} yet, so a forecast would leave ${unread.length > 1 ? 'them' : 'it'} out.`, { need: { details: true } });
  const total = book.symbols.reduce((n, s) => n + yearly(book, s), 0);
  if (short.length && (sym || short.reduce((n, s) => n + yearly(book, s), 0) > total * 0.05)) throw new Decline('not-in-data', `I haven’t seen enough past dividends from ${joinAnd(short)} to tell when ${short.length > 1 ? 'they pay' : 'it pays'} next.`);
  if (book.now - book.details.readAt > 14 * DAY) throw new Decline('missing', `I last read your dividends on ${day(book.details.readAt)}, too long ago to say what’s coming.`, { need: { details: true } });
  return short.length ? [`${joinAnd(short)} isn’t in this: I haven’t seen enough of ${short.length > 1 ? 'their' : 'its'} past dividends.`] : [];
}
/** What's still expected in a period that has begun, or null when it can't be worked out. */
function remaining(book, sym, to) {
  try { needSchedule(book, sym); } catch (e) { if (e instanceof Decline) return null; throw e; }
  const entries = calendarFor(book, to).filter((e) => !sym || e.symbol === sym);
  return { entries, total: sum(entries) };
}

function expected(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  needDetails(book, 'your dividends');
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const gaps = needSchedule(book, sym);
  // "Dividends in January" with "expect": the January to come.
  const t = q.time ? (q.time.future || q.time.calendarTo > book.now || q.time.today ? q.time : q.time.ahead) : null;
  const to = t ? t.calendarTo ?? t.to : calendar(shift(book.now, 90, 'day'), 'day')[1];
  if (to - book.now > 385 * DAY) throw new Decline('unclear', 'I can only estimate dividends up to a year ahead.');
  const from = t?.future ? t.from : book.now;
  const entries = calendarFor(book, to).filter((e) => (!sym || e.symbol === sym) && (from <= book.now || e.date >= from));
  const total = sum(entries);
  const conf = sum(entries.filter((e) => e.status === 'confirmed'));
  const split = !total ? '' : !conf ? ', an estimate' : r2(conf) === total ? ', confirmed by Robinhood' : `: ${money(conf)} confirmed and ${money(total - conf)} estimated`;
  const values = [usd('Expected', total), usd('Confirmed', conf), usd('Estimated', total - conf)];
  const steps = [...list(entries, entryLine), `Added up: ${money(total)}`];
  const base = { notes: [...(total > conf ? [ESTIMATE] : []), ...gaps, ...(t ? [] : ['You didn’t say a period, so this is the next 90 days, as on Snapshot.'])], source: `Each holding’s dividend history, read ${day(book.details.readAt)}` };
  // "This year" holds both what came and what is to come.
  if (t && !t.future && !t.today) {
    const when = periodText(t);
    let got;
    try { got = sum(sym ? dividendsOf(sym, book, { ...t, when }) : onRecord(book, t, `your dividends ${when}`).filter((a) => a.kind === 'dividend')); } catch (e) { if (!(e instanceof Decline)) throw e; }
    const left = lows(q, 'EXPECTED').some((w) => /to come|upcoming|coming|on the way|pending/.test(w)) || /\b(left|more|rest|remaining)\b/i.test(q.text);
    if (got == null) return { headline: `About ${money(total)} more in dividends${sym ? ` from ${sym}` : ''} is expected ${when}, by ${day(to)}${split}. I can’t say what you already received ${when}.`, values, steps, ...base };
    values.push(usd('Already received', got), ...(conf && r2(conf) !== total ? [usd('Received and confirmed', got + conf)] : []), usd(`In all ${when}`, got + total));
    steps.push(`Already received: ${money(got)}`, `${money(got)} + ${money(total)} = ${money(got + total)}`);
    return { headline: !total ? `I don’t see any more dividends${sym ? ` from ${sym}` : ''} coming ${when}. You ${got ? `already received ${money(got)}` : 'haven’t received any yet'}.` : left ? `About ${money(total)} in dividends${sym ? ` from ${sym}` : ''} is still to come ${when}${split}. You’ve already received ${money(got)}.`
      : `${sym ? `${sym} should pay you` : 'You should get'} about ${money(got + total)} in dividends ${when}: ${money(got)} already received${conf && r2(conf) !== total ? `, ${money(conf)} confirmed (${money(got + conf)} so far) and about ${money(total - conf)} estimated` : ` and about ${money(total)} still to come`} by ${day(to)}.`, values, steps, ...base };
  }
  const when = t ? periodText(t) : 'in the next 90 days';
  if (!entries.length) return { headline: `I don’t see any dividends${sym ? ` from ${sym}` : ''} coming ${when}.`, values, steps: [], ...base };
  return { headline: `${sym ? `${sym} should pay you` : 'You can expect'} about ${money(total)} in dividends ${when}${split}.`, values, steps, ...base };
}

export function nextDividend(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  needDetails(book, 'your dividends');
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const all = calendarFor(book, shift(book.now, 366, 'day')).filter((x) => !sym || x.symbol === sym);
  // A payment Robinhood confirmed is known even where the usual schedule isn't.
  const gaps = sym && all[0]?.status === 'confirmed' ? [] : needSchedule(book, sym);
  if (!all.length) return { headline: sym ? `I don’t see any dividend coming from ${sym}: it hasn’t paid you one regularly.` : 'I don’t see any dividends coming.', values: [usd('Expected', 0)], steps: ['Based on each holding’s past payments and Robinhood’s pending list.'] };
  const n = Math.min(q.nums[0]?.v ?? 1, all.length);
  if (n > 1) return { headline: `Your next ${n} dividends${sym ? ` from ${sym}` : ''}: ${all.slice(0, n).map((e) => `${nameOf(e)} ${money(e.amount)} on ${e.status === 'confirmed' ? '' : 'about '}${day(e.date)}`).join('; ')}.`, values: all.slice(0, n).map((e) => usd(nameOf(e), e.amount)), steps: all.slice(0, n).map(entryLine), notes: [ESTIMATE, ...gaps] };
  const [e] = all;
  return {
    headline: `${sym ? `${sym}’s next dividend` : 'Your next dividend'} is ${sym ? '' : `from ${nameOf(e)}: `}${money(e.amount)}, ${e.status === 'confirmed' ? `due ${day(e.date)} (confirmed by Robinhood)` : `expected around ${day(e.date)} (an estimate)`}.`,
    values: [usd('Next dividend', e.amount), date('Next dividend', e.date)], steps: [entryLine(e)], notes: [...(e.status === 'confirmed' ? [] : [ESTIMATE]), ...gaps],
  };
}

// ---- Yield -------------------------------------------------------------------------------

/** Every holding's yield, only when every holding was read: a partial total would look complete. */
function allYields(book) {
  const a = needHome(book);
  needDetails(book, 'your dividend yields');
  const unread = a.positions.filter((p) => p.kind !== 'crypto' && !book.holdings[p.symbol]).map((p) => p.symbol);
  if (unread.length) throw new Decline('missing', `I haven’t read the dividend yield of ${joinAnd(unread)} yet, so a total would be wrong.`, { need: { details: true } });
  return a.positions.filter((p) => book.holdings[p.symbol]?.dividendYield).map((p) => ({ s: p.symbol, y: book.holdings[p.symbol].dividendYield, value: p.value, v: yearly(book, p.symbol) }));
}
const yieldSource = (book) => `Yields from each holding’s Robinhood page, read ${day(book.details.readAt)}`;

function yieldCard(q, book) {
  const d = needDetails(book, 'your dividend yields');
  const a = needHome(book);
  const sym = q.syms[0]?.symbol;
  const each = perOf(q);
  const every = (v) => (each ? `, ${money(v / each[0])} ${each[1]}` : '');
  if (sym) {
    if (!heldOrSay(book, sym)) return notHeld(sym);
    if (!d.holdings[sym]) throw new Decline('missing', `I haven’t read ${sym}’s dividend yield yet.`, { need: { details: true } });
    const y = d.holdings[sym].dividendYield;
    if (y == null) return { headline: `Robinhood doesn’t show a dividend yield for ${sym}.`, values: [], steps: [] };
    const price = a.positions.find((p) => p.symbol === sym).price;
    // What you paid has changed since it was read: the yield on it would be wrong.
    const stale = book.staleReturn(sym);
    if (stale && q.has('ONCOST')) throw new Decline('missing', stale, { need: { details: true } });
    const r = stale ? null : yieldOnCost(d.holdings, { [sym]: price }, book.now).find((x) => x.symbol === sym);
    if (q.has('PERSHARE') || q.nums.length) {
      const n = q.nums[0]?.v ?? 1;
      const one = (price * y) / 100;
      return { headline: `${sym} pays about ${money(one * n)} a year ${n === 1 ? 'a share' : `on ${qty(n)} shares`}${every(one * n)} at today’s yield of ${pct(y, 2)}.`, values: [usd('Per year', one * n), per('Yield', y), ...(each ? [usd(cap(each[1]), (one * n) / each[0])] : [])], steps: [`${qty(n)} × ${money(price)} × ${pct(y, 2)} = ${money(one * n)}`], notes: ['An estimate: it assumes today’s yield holds for a year.'], source: yieldSource(book) };
    }
    if (q.has('ONCOST') && r?.onCost == null) throw new Decline('missing', `I don’t have your average cost for ${sym}.`, { need: { details: true } });
    const v = a.positions.find((p) => p.symbol === sym).value;
    const made = (v * y) / 100;
    return {
      headline: `${sym} yields ${pct(y, 2)} at today’s price${r?.onCost != null ? `, ${pct(r.onCost, 2)} on what you paid` : ''}. That’s about ${money(made)} a year for you${every(made)}.`,
      values: [per('Yield', y), ...(r?.onCost != null ? [per('Yield on cost', r.onCost)] : []), usd('Per year', made), ...(each ? [usd(cap(each[1]), made / each[0])] : [])],
      steps: [`Dividend yield on its Robinhood page: ${pct(y, 2)}`, `${money(v)} × ${pct(y, 2)} = ${money(made)} a year`, ...(r?.onCost != null ? [`${pct(y, 2)} × ${money(price)} ÷ ${money(d.holdings[sym].averageCost)} average cost = ${pct(r.onCost, 2)}`] : [])], source: yieldSource(book),
    };
  }
  const group = q.groups[0] ?? null;
  const inGroup = (s) => !group || book.held(s)?.kind === KIND[group];
  const rows = allYields(book).filter((p) => inGroup(p.s));
  const total = rows.reduce((n, p) => n + p.v, 0);
  const steps = [...rows.map((p) => `${p.s}: ${pct(p.y, 2)} × ${money(p.value)} = ${money(p.v)}`), `Added up: ${money(total)}`];
  const notes = ['An estimate: it assumes today’s yields hold for a year.'];
  const mine = group ? `your ${groupName(group)}` : 'your holdings';
  if (q.has('ONCOST') || (q.has('PCT') && q.has('COST', 'INVESTED'))) {
    const cost = needAllReturns(book).rows.filter((r) => inGroup(r.symbol) && book.held(r.symbol)).reduce((n, r) => n + r.cost, 0);
    return { headline: `${cap(mine)} yield${group === 'Crypto' ? 's' : ''} ${pct((total / cost) * 100, 2)} on what you paid: about ${money(total)} a year on ${money(cost)}.`, values: [per('Yield on cost', (total / cost) * 100), usd('Per year', total), usd('Paid', cost)], steps: [...steps, `${money(total)} ÷ ${money(cost)} paid = ${pct((total / cost) * 100, 2)}`], notes, source: yieldSource(book) };
  }
  const value = a.positions.filter((p) => inGroup(p.symbol)).reduce((n, p) => n + p.value, 0);
  if (!value) return { headline: `You don’t hold any ${groupName(group)}.`, values: [], steps: [] };
  return {
    headline: `At today’s yields, ${mine} pay${group === 'Crypto' ? 's' : ''} about ${money(total)} a year${every(total)}. That’s ${pct((total / value) * 100, 2)} of what they’re worth.`,
    values: [usd('Per year', total), usd('Per month', total / 12), ...(each ? [usd(cap(each[1]), total / each[0])] : []), per('Portfolio yield', (total / value) * 100)],
    steps: [...steps, `${money(total)} ÷ ${money(value)} in holdings = ${pct((total / value) * 100, 2)}`], notes, source: yieldSource(book),
  };
}

function topYield(q, book) {
  const low = q.has('SMALLEST');
  const group = q.groups[0];
  const rows = allYields(book).filter((p) => !group || (group === 'Stocks' && !/individual|single/.test(q.text)) || book.held(p.s).kind === KIND[group]).sort((x, y) => (low ? x.y - y.y : y.y - x.y));
  if (!rows.length) return { headline: 'Robinhood doesn’t show a dividend yield for any of those.', values: [], steps: [] };
  const n = q.has('BIGGEST', 'SMALLEST') ? Math.min(q.nums[0]?.v ?? 1, rows.length) : rows.length;
  const said = rows.slice(0, n).map((r) => `${r.s} (${pct(r.y, 2)})`);
  return { headline: `${n === 1 ? `${said[0]} has your ${low ? 'lowest' : 'highest'} dividend yield` : `Your dividend yields, ${low ? 'lowest' : 'highest'} first: ${joinAnd(said)}`}.`, values: rows.slice(0, n).map((r) => per(r.s, r.y)), steps: rows.map((r) => `${r.s}: ${pct(r.y, 2)}`), notes: low ? ['Holdings that pay no dividend aren’t counted.'] : [], source: yieldSource(book) };
}

// ---- Trades --------------------------------------------------------------------------------

const tradeLine = (t) => `${day(t.date)} ${tradeText(t)}`;
const tradeText = (t) => `${t.kind === 'buy' ? 'bought' : 'sold'} ${t.shares != null ? `${qty(t.shares)} ` : ''}${nameOf(t)}${t.price != null ? ` at ${money(t.price)}` : ''} for ${money(t.amount)}`;
const SPENT = /^(spent|spend|spending|paid|pay|put into|put in)$/;
const proceeds = (q) => lows(q, 'RECEIVED').includes('proceeds');
/** What was asked about: buys, sales, or both (null). "How much did I spend on NVDA" is buys. */
const sideOf = (q) => (q.has('BUY') && q.has('SELL') ? null : q.has('BUY') ? 'buy' : q.has('SELL') || proceeds(q) ? 'sell' : q.has('TRADE') ? null : q.has('COST', 'INVESTED', 'AVGCOST') ? 'buy' : null);
const isTrade = (side) => (a) => (side ? a.kind === side : a.kind === 'buy' || a.kind === 'sell');
/** "What did I buy" happened; "what to buy" and "NVDA buy or sell" ask for advice. */
const happened = (q) => /\b(proceeds|buys|sells|sales|purchases|orders|(?:purchase|buy|sale|trade|order) history|(?:biggest|largest|smallest|highest|lowest|tiniest)\b.* (?:buy|purchase|sale|sell|trade|order|transaction)s?|operations?|purchase date|date of (?:purchase|sale)|sale date|the \S+ (?:sale|purchase|buy)|did|have|has|every|each|bought|sold|traded|purchased|added|invested|spent|paid|trades|transactions|orders|purchases|sales|buys|sells|activity|history|(my|last|latest|recent|first|biggest|largest) (trade|buy|sale|sell|purchase|order|transaction))\b/i.test(q.text) && !/\b(should|to|can|could|would) (i )?(buy|sell|trade)\b/i.test(q.text);
const wordFor = (side) => ({ sell: 'sale', buy: 'buy' })[side] ?? 'trade';
const onlyKind = (q, book) => (t) => !q.groups[0] || kindOf(book, t.symbol) === KIND[q.groups[0]];

/** The latest trade, or the last few. */
function lastTrade(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const word = wordFor(side);
  const time = { from: calendar(book.activitySince ?? 0, 'day')[0], to: book.now, when: 'lately' };
  const all = onRecord(book, time, 'your latest trades').filter(isTrade(side)).sort(newest);
  const items = all.filter((a) => (!sym || a.symbol === sym) && onlyKind(q, book)(a));
  const g = q.groups[0] ? ` of ${groupName(q.groups[0])}` : '';
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${word}${sym ? ` of ${sym}` : g} in your History, ${readBack(book)}.`);
  const several = !q.nums.length && ((lows(q, 'LAST').some((w) => /^(recent|recently|lately)$/.test(w)) && !/\bmost\b/i.test(q.text)) || /\b(purchases|trades|buys|sales|orders)\b/i.test(q.text));
  const n = Math.min(q.nums[0]?.v ?? (several ? 5 : 1), items.length);
  const notes = readNote(book, time);
  const source = historySource(book);
  if (n > 1) return { headline: `Your last ${n} ${word}s${sym ? ` of ${sym}` : g}: ${items.slice(0, n).map(tradeLine).join('; ')}.`, values: items.slice(0, n).map((x) => usd(nameOf(x), x.amount)), steps: items.slice(0, n).map(tradeLine), notes, source };
  const t = items[0];
  const ago = daysApart(t.date, book.now);
  if (g && all[0] !== t) notes.push(`Your last ${word} of anything was on ${day(all[0].date)}: ${tradeText(all[0])}.`);
  return {
    headline: `Your last ${word}${sym ? ` of ${sym}` : g} was on ${day(t.date)}, ${ago ? `${plural(ago, 'day')} ago` : 'today'}: ${tradeText(t)}.`,
    values: [usd('Amount', t.amount), date('Date', t.date), num('Days ago', ago), ...(t.shares != null ? [num('Shares', t.shares), usd('Price', t.price)] : [])],
    steps: [tradeLine(t)], notes, source,
  };
}

/** The first deposit, dividend and so on: of a period, or of all time when the History goes back to the start. */
function firstFlow(q, book) {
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

/** The first buy: only when every share you hold is explained by trades on record. */
function firstTrade(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const word = wordFor(side);
  const items = needActivity(book, null).filter((a) => (a.kind === 'buy' || a.kind === 'sell') && (!sym || a.symbol === sym));
  const mine = items.filter(isTrade(side)).sort((a, b) => a.date - b.date);
  if (q.time) {
    const time = periodOf(q, book);
    const t = onRecord(book, time, `your trades ${time.when}`).filter((a) => mine.includes(a)).sort((a, b) => a.date - b.date)[0];
    if (!t) return { headline: `You made no ${word}${sym ? ` of ${sym}` : ''} ${time.when}.`, values: [num('Trades', 0)], steps: [] };
    return { headline: `Your first ${word}${sym ? ` of ${sym}` : ''} ${time.when} was on ${day(t.date)}: ${tradeText(t)}.`, values: [date('Date', t.date), usd('Amount', t.amount)], steps: [tradeLine(t)], notes: readNote(book, time), source: historySource(book) };
  }
  const bought = items.reduce((n, a) => n + (a.kind === 'buy' ? 1 : -1) * (a.shares ?? NaN), 0);
  const whole = sym ? Math.abs(bought - (book.held(sym)?.quantity ?? 0)) < 1e-4 : reachesStart(book);
  if (!mine.length || !whole) throw new Decline('not-in-data', `Your History was read back to ${day(book.activitySince)}, and the trades in it don’t add up to ${sym ? `the ${sym}` : 'what'} you hold, so your first ${word} is older than I can see.${mine.length ? ` The earliest I have is ${day(mine[0].date)}.` : ''}`);
  const t = mine[0];
  return { headline: `Your first ${word}${sym ? ` of ${sym}` : ''} was on ${day(t.date)}: ${tradeText(t)}.`, values: [date('Date', t.date), usd('Amount', t.amount)], steps: mine.slice(0, 5).map(tradeLine), notes: [`The trades on record add up to ${sym ? `the ${qty(book.held(sym)?.quantity ?? 0)} ${sym}` : 'everything'} you hold, so nothing earlier is missing.`], source: historySource(book) };
}

/**
 * "Spent on Apple since 2019", when the History doesn't go back that far: what
 * is on record since, and what the shares held now cost, each called what it is.
 */
function beforeRecord(q, book, side, sym, time) {
  if (side !== 'buy' || !sym || !time.since || !lows(q, 'COST').some((w) => SPENT.test(w)) || book.activitySince == null || calendar(book.activitySince, 'day')[0] <= time.from || !heldOrSay(book, sym)) return null;
  const r = needAllReturns(book).rows.find((x) => x.symbol === sym);
  const items = onRecord(book, onAll(book), `your ${sym} buys`).filter((a) => a.kind === 'buy' && a.symbol === sym);
  return {
    headline: `I can’t see trades before ${day(book.activitySince)}, so I don’t have a full total ${time.when}. The ${sym} you hold now cost you ${money(r.cost)} in all, and ${items.length ? `${money(sum(items))} of ${sym} was bought` : `no ${sym} was bought`} ${sinceText(book)}.`,
    values: [usd(`${sym} cost`, r.cost), usd('Bought on record', sum(items))], steps: [`${qty(r.shares)} × ${money(r.averageCost)} average cost = ${money(r.cost)}`, ...list(items.sort(newest), tradeLine)], notes: ['Shares you bought and have sold since aren’t in the cost.'], source: historySource(book),
  };
}

/** Everything bought or sold in a period: amounts, shares, average price, count, or the largest. */
function tradesIn(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const time = q.time ? periodOf(q, book) : q.has('LAST') ? { from: shift(calendar(book.now, 'day')[0], -30, 'day'), to: book.now, when: 'in the last 30 days', label: 'the last 30 days' } : onAll(book);
  const group = q.groups[0];
  const old = beforeRecord(q, book, side, sym, time);
  if (old) return old;
  const all = onRecord(book, time, `your trades ${time.when}`).filter(isTrade(side)).sort(newest);
  if (sym && !book.names[sym] && all.some((a) => !a.symbol)) throw new Decline('not-in-data', `Some trades ${time.when} name a company I can’t match to a ticker, so I can’t be sure about ${sym}.`);
  const items = ofGroup(all.filter((a) => !sym || a.symbol === sym), group, book);
  const part = (k) => { const xs = items.filter((a) => a.kind === k); return { xs, n: xs.length, total: sum(xs), shares: xs.every((x) => x.shares != null) ? xs.reduce((n, x) => n + x.shares, 0) : null }; };
  const what = group ? groupName(group) : '';
  const names = (xs) => joinAnd([...new Set(xs.map(nameOf))]);
  const words = (k) => {
    const p = part(k);
    const did = k === 'buy' ? 'bought' : 'sold';
    if (!p.n) return `${did} ${sym ? `no ${sym}` : group ? `no ${what}` : 'nothing'}`;
    return `${did} ${sym ? `${p.shares != null ? `${qty(p.shares)} ` : ''}${sym}` : `${money(p.total)} of ${group ? `${what} (${names(p.xs)})` : names(p.xs)}`}${sym ? ` for ${money(p.total)}` : ''}, in ${plural(p.n, 'trade')}`;
  };
  const said = side ? words(side) : `${words('buy')}${part('buy').n ? ',' : ''} and ${words('sell')}`;
  const base = { steps: [...list(items, tradeLine), `Period: ${day(time.from)} to ${day(Math.min(time.to, book.now))}`], notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed };
  const word = wordFor(side);

  if (q.has('AVG', 'AVGCOST', 'PRICE')) {
    const p = part(side ?? 'buy');
    if (!p.n) return { headline: `You ${words(side ?? 'buy')} ${time.when}.`, values: [num('Trades', 0)], ...base };
    if (!p.shares) throw new Decline('not-in-data', 'Your History doesn’t show how many shares those trades were for.');
    return { headline: `You ${side === 'sell' ? 'sold' : 'bought'} ${qty(p.shares)} ${sym} ${time.when} at an average of ${money(p.total / p.shares)} a share.`, values: [usd('Average price', p.total / p.shares), num('Shares', p.shares), usd('In all', p.total)], ...base, steps: [...base.steps, `${money(p.total)} ÷ ${qty(p.shares)} shares = ${money(p.total / p.shares)}`] };
  }
  if (q.has('BIGGEST', 'SMALLEST')) {
    if (!items.length) return { headline: `You ${said} ${time.when}.`, values: [num('Trades', 0)], ...base };
    const small = q.has('SMALLEST');
    const t = items.reduce((a, b) => ((small ? b.amount < a.amount : b.amount > a.amount) ? b : a));
    return { headline: `Your ${small ? 'smallest' : 'biggest'} ${word}${sym ? ` of ${sym}` : ''} ${time.when} was on ${day(t.date)}: ${tradeText(t)}.`, values: [usd('Amount', t.amount), date('Date', t.date)], ...base };
  }
  // "Stocks" may mean the funds too: name what else there was.
  const others = group === 'Stocks' && !/individual|single/.test(q.text) ? all.filter((a) => kindOf(book, a.symbol) === 'etf') : [];
  const more = others.length ? ` You also ${side === 'sell' ? 'sold' : side === 'buy' ? 'bought' : 'traded'} ${money(sum(others))} of ETFs (${names(others)}).` : '';
  const count = q.has('HOWMANY') && !q.has('SHARES') && items.length;
  // "List my NVDA buys", "NVDA trades": each of them.
  const each = items.length > 0 && !q.has('HOWMUCH', 'HOWMANY', 'TOTAL') && (q.has('LIST') || (LISTED.test(q.text) && (sym || items.length <= 6))) ? `: ${list(items, tradeLine, 10).join('; ')}` : '';
  if (q.has('HOWMANY') && q.has('SHARES') && !sym && items.length) {
    const by = new Map();
    for (const t of items) { if (t.shares == null) throw new Decline('not-in-data', 'Your History doesn’t show how many shares those trades were for.'); by.set(nameOf(t), (by.get(nameOf(t)) ?? 0) + t.shares * (side || t.kind === 'buy' ? 1 : -1)); }
    return { headline: `You ${side === 'sell' ? 'sold' : side ? 'bought' : 'added, less what you sold,'} ${joinAnd([...by].map(([n, v]) => `${qty(v)} ${n}`))} ${time.when}.`, values: [...by].map(([n, v]) => num(n, v)), ...base };
  }
  return {
    headline: `${count ? `${plural(items.length, word)} ${time.when}: you ${said}` : `You ${said} ${time.when}${each}`}.${more}`,
    values: [...(side !== 'sell' ? [usd('Bought', part('buy').total)] : []), ...(side !== 'buy' ? [usd('Sold', part('sell').total)] : []), num('Trades', items.length), ...(sym && side && part(side).shares != null ? [num('Shares', part(side).shares)] : []), ...(others.length ? [usd('ETFs', sum(others))] : [])],
    ...base,
  };
}

/** "Transactions" and "activity" are everything on the History page; "trades" are only buys and sells. */
const allActivity = (q) => lows(q, 'TRADE').length > 0 && lows(q, 'TRADE').every((w) => /^((past )?transactions?|transaction history|activity|history|everything i did|everything i've done|everything i have done)$/.test(w)) && !q.has('BUY', 'SELL');
const SAYS = { buy: tradeText, sell: tradeText, deposit: (i) => `deposited ${money(i.amount)}`, withdrawal: (i) => `withdrew ${money(i.amount)}`, dividend: (i) => `dividend from ${nameOf(i)} ${money(i.amount)}`, interest: (i) => `interest ${money(i.amount)}`, lending: (i) => `stock lending ${money(i.amount)}` };
const saysOf = (i) => `${day(i.date)} ${SAYS[i.kind]?.(i) ?? `${i.kind ?? 'other'} ${money(i.amount)}`}`;

/** "Transactions over $500": the amount of each, not how many. */
const byAmount = (q) => q.nums.length === 1 && ['usd', 'plain'].includes(q.nums[0].unit) && q.has('OVER') !== q.has('UNDER') && !q.has('LAST', 'EXPECTED');

/** Everything that happened, newest first: buys, sells, deposits, withdrawals, dividends, interest. */
function activityList(q, book) {
  const sym = q.syms[0]?.symbol;
  const latest = q.has('LAST') || !q.time;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const limit = byAmount(q) ? { v: q.nums[0].v, low: [...lows(q, 'OVER'), ...lows(q, 'UNDER')][0] } : null;
  const passes = (a) => !limit || (q.has('OVER') ? a.amount > limit.v || (limit.low === 'at least' && a.amount === limit.v) : a.amount < limit.v || (limit.low === 'at most' && a.amount === limit.v));
  const items = onRecord(book, time, `your activity ${q.time ? time.when : ''}`.trim()).filter((a) => (!sym || a.symbol === sym) && passes(a)).sort(newest);
  const of = `${sym ? ` for ${sym}` : ''}${limit ? ` ${limit.low} ${money(limit.v)}` : ''}`;
  if (q.has('EXPECTED', 'PENDING')) {
    const trades = !allActivity(q);
    const due = book.activity.filter((a) => /pending/i.test(a.status ?? '') && (!sym || a.symbol === sym) && (!trades || a.kind === 'buy' || a.kind === 'sell')).sort(newest);
    if (trades && !due.length) return { headline: `No ${lows(q, 'TRADE')[0].replace(/s?$/, '')}${of} is pending on your History page.`, values: [num('Pending', 0)], steps: [], notes: readNote(book, time), source: historySource(book) };
    return { headline: due.length ? `${plural(due.length, 'transaction')}${of} ${due.length === 1 ? 'is' : 'are'} pending: ${due.map(saysOf).join('; ')}.` : `Nothing${of} is pending on your History page.`, values: [num('Pending', due.length), ...due.map((i) => usd(nameOf(i), i.amount))], steps: due.map(saysOf), notes: readNote(book, time), source: historySource(book) };
  }
  const waiting = book.activity.filter((a) => a.status !== 'done' && (!sym || a.symbol === sym)).length;
  const base = { notes: [...readNote(book, time), ...(waiting ? [`${plural(waiting, 'pending or cancelled item')} ${waiting === 1 ? 'isn’t' : 'aren’t'} listed.`] : [])], source: historySource(book) };
  if (!items.length) return { headline: `Nothing is on your History page${of} ${time.when}.`, values: [num('Transactions', 0)], steps: [], ...base };
  if (q.has('BIGGEST', 'SMALLEST')) {
    const small = q.has('SMALLEST');
    const top = [...items].sort((a, b) => (small ? a.amount - b.amount : b.amount - a.amount));
    const list1 = top.slice(0, q.nums[0]?.v ?? (lows(q, 'TRADE').some((w) => /s$/.test(w)) ? 3 : 1));
    return { headline: `Your ${small ? 'smallest' : 'biggest'} ${list1.length > 1 ? `${list1.length} transactions` : 'transaction'}${of} ${time.when}: ${list1.map(saysOf).join('; ')}.`, values: [...list1.map((i) => usd(saysOf(i).split(` ${money(i.amount)}`)[0], i.amount)), ...(list1.length === 1 ? [date('Date', list1[0].date)] : [])], steps: top.slice(0, 10).map(saysOf), ...base };
  }
  const one = lows(q, 'TRADE').includes('transaction') && lows(q, 'LAST').some((w) => /^(last|latest|most recent|previous)$/.test(w));
  const n = Math.min((limit ? null : q.nums[0]?.v) ?? (one && latest ? 1 : 10), items.length);
  const shown = items.slice(0, n);
  const lead = latest && !q.has('HOWMANY') ? (n === 1 ? `Your latest transaction${of}` : `Your latest ${n} transactions${of}, newest first`) : `${plural(items.length, 'transaction')}${of} ${time.when}${n < items.length ? `, the newest ${n}` : ', newest first'}`;
  return { headline: `${lead}: ${shown.map(saysOf).join('; ')}.`, values: [...(latest && !q.has('HOWMANY') ? [] : [num('Transactions', items.length)]), ...shown.map((i) => usd(saysOf(i).split(` ${money(i.amount)}`)[0], i.amount)), ...(n === 1 && shown[0].shares != null ? [num('Shares', shown[0].shares), usd('Price', shown[0].price)] : []), ...(n === 1 ? [date('Date', shown[0].date), num('Days ago', daysApart(shown[0].date, book.now))] : [])], steps: items.slice(0, 40).map(saysOf), ...base };
}

/** When you bought (or sold) a holding: every date on record. */
function tradeDates(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0].symbol;
  const time = { from: calendar(book.activitySince ?? 0, 'day')[0], to: book.now, when: 'on record', ever: true };
  const items = onRecord(book, time, `your ${sym} trades`).filter((a) => isTrade(side)(a) && a.symbol === sym).sort(newest);
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${wordFor(side)} of ${sym} in your History, ${readBack(book)}.`);
  return { headline: `${sym} ${wordFor(side)}s ${sinceText(book)}: ${list(items, tradeLine, 6).join('; ')}.`, values: items.map((t) => date(cap(wordFor(side)), t.date)), steps: items.map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}

/** "How much do I spend a month": buys, averaged over whole months. */
function monthlyBuys(q, book) {
  const time = q.time ? periodOf(q, book) : { from: shift(calendar(book.now, 'day')[0], -1, 'year'), to: book.now, when: 'in the last 12 months', rolling: true, unit: 'month', n: 12 };
  const items = onRecord(book, time, `your buys ${time.when}`).filter((a) => a.kind === 'buy').sort(newest);
  const m = wholeMonths(time, book.now);
  if (!m) throw new Decline('not-in-data', `There isn’t a full month ${time.when} to average over. In all you bought ${money(sum(items))}.`);
  const inside = m.rolling ? sum(items) : sum(items.filter((i) => i.date >= m.from && i.date <= m.to));
  return { headline: `You put ${money(inside / m.n)} a month into buys on average ${time.when}: ${money(inside)} over ${plural(m.n, 'month')}.`, values: [usd('Per month', inside / m.n), usd('In all', inside)], steps: [...list(items, tradeLine), `${money(inside)} ÷ ${m.n} = ${money(inside / m.n)}`], notes: ['I can only see what you spend on investments here.', ...readNote(book, time)], source: historySource(book) };
}

/** What you made on something you sold: only when all of it was bought and sold on record. */
function realized(q, book) {
  const sym = q.syms[0].symbol;
  const time = { from: calendar(book.activitySince ?? 0, 'day')[0], to: book.now, when: 'on record' };
  const items = onRecord(book, time, `your ${sym} trades`).filter((a) => isTrade(null)(a) && a.symbol === sym).sort(newest);
  const part = (k) => items.filter((a) => a.kind === k);
  const shares = (k) => part(k).reduce((n, a) => n + (a.shares ?? NaN), 0);
  if (!part('sell').length) throw new Decline('not-in-data', `I don’t see a sale of ${sym} in your History, ${readBack(book)}.`);
  if (heldOrSay(book, sym) || !(Math.abs(shares('buy') - shares('sell')) < 1e-4)) throw new Decline('not-in-data', `You sold ${qty(shares('sell'))} ${sym} for ${money(sum(part('sell')))}, but I can’t tell what those exact shares cost you${heldOrSay(book, sym) ? ': that depends on which lots were sold' : ', because not every buy is in the History I read'}.`);
  const gain = sum(part('sell')) - sum(part('buy'));
  return { headline: `You ${gain < 0 ? 'lost' : 'made'} ${money(Math.abs(gain))} on ${sym}: bought for ${money(sum(part('buy')))} and sold for ${money(sum(part('sell')))}.`, values: [usd('Gain', gain), usd('Bought', sum(part('buy'))), usd('Sold', sum(part('sell')))], steps: [...items.map(tradeLine), `${money(sum(part('sell')))} − ${money(sum(part('buy')))} = ${signed(gain)}`], notes: ['Its dividends aren’t in this.'], source: historySource(book) };
}

// ---- Whether a dividend came, and which are on the way -------------------------------------

/** What Robinhood lists as pending, soonest first. Only for holdings you still have or can't name. */
const pendingOf = (book, sym) => calendarFor(book, shift(book.now, 366, 'day')).filter((e) => e.status === 'confirmed' && (!sym || e.symbol === sym));
/** Every dividend a holding has paid you, newest first: its own page often reaches further back than the History page. */
const everPaid = (book, sym) => {
  const own = (book.holdings[sym]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => ({ ...x, symbol: sym, kind: 'dividend' }));
  const listed = (book.activity ?? []).filter((a) => a.status === 'done' && a.kind === 'dividend' && a.symbol === sym);
  return (own.length >= listed.length ? own : listed).sort(newest);
};

/** "Have I received the KO dividend yet", "is it still pending", "has Disney paid": what came last, and what is on the way. */
function dividendStatus(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  needDetails(book, 'your dividends');
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const waiting = pendingOf(book, sym);
  const paid = sym ? everPaid(book, sym) : onRecord(book, onAll(book), 'your dividends').filter((a) => a.kind === 'dividend').sort(newest);
  const [last] = paid;
  const year = sum(paid.filter((i) => i.date >= calendar(book.now, 'year')[0]));
  const due = joinAnd(waiting.slice(0, 5).map((e) => `${sym ? 'its' : `${nameOf(e)}’s`} ${money(e.amount)} is due ${day(e.date)}`));
  const base = {
    values: [...waiting.slice(0, 5).map((e) => usd(`${nameOf(e)} pending`, e.amount)), ...(waiting.length ? [date('Due', waiting[0].date)] : []), ...(last ? [usd('Last one', last.amount), date('Last one', last.date)] : []), usd('This year', year)],
    steps: [...waiting.map((e) => `Pending: ${entryLine(e)}`), ...paid.slice(0, 5).map((i) => `Received: ${itemLine('dividend')(i)}`)], notes: readNote(book, { to: book.now }), source: historySource(book),
  };
  if (!waiting.length && !last) return { ...base, headline: `${sym ? `${sym} hasn’t paid you a dividend` : 'You haven’t received a dividend'}, as far back as I read, and none is pending.`, values: [usd('Dividends', 0)] };
  const total = year ? ` ${sym ? `${sym} has paid you` : 'You’ve received'} ${money(year)} in dividends this year.` : '';
  const came = last ? `${sym ? `${sym}’s` : 'Your'} last dividend came ${day(last.date)}: ${money(last.amount)}${sym ? '' : ` from ${nameOf(last)}`}.` : '';
  if (!sym && last && !q.has('PENDING')) return { ...base, headline: `Yes: your last one came ${day(last.date)}: ${money(last.amount)} from ${nameOf(last)}.${waiting.length ? ` Still to come: ${due}.` : ''}${total}` };
  if (q.has('WHEN') && last) return { ...base, headline: `${came}${waiting.length ? ` Its next one, ${money(waiting[0].amount)}, is due ${day(waiting[0].date)}.` : ''}${total}` };
  // "Is it still pending" is a yes; "have I received it" is about the same payment, so not yet.
  if (waiting.length) return { ...base, headline: `${q.has('PENDING') ? 'Yes, pending' : 'Not yet for the next one'}: ${due}. ${came}${total}` };
  let next = '';
  try { const e = calendarFor(book, shift(book.now, 366, 'day')).find((x) => !sym || x.symbol === sym); if (e) next = ` The next is expected around ${day(e.date)}, an estimate.`; } catch (e) { if (!(e instanceof Decline)) throw e; }
  return { ...base, headline: `${q.has('PENDING') ? `Nothing${sym ? ` from ${sym}` : ''} is pending. ` : ''}${came}${next}${total}` };
}

/** The dividends Robinhood lists as pending, not the ones only expected. */
function pendingList(q, book) {
  if (q.syms.length) return dividendStatus(q, book);
  needDetails(book, 'your dividends');
  const to = q.time ? q.time.calendarTo ?? q.time.to : Infinity;
  const rows = pendingOf(book, null).filter((e) => e.date <= to);
  const base = { steps: rows.map(entryLine), notes: [`Pending means Robinhood lists it on your History page, read ${day(book.details.readAt)}. For the ones only expected, ask “what dividends are coming”.`], source: historySource(book) };
  if (!rows.length) return { ...base, headline: 'No dividend is pending now.', values: [usd('Pending', 0)] };
  return { ...base, headline: `${money(sum(rows))} in dividends is pending: ${joinAnd(rows.map((e) => `${nameOf(e)} ${money(e.amount)}, due ${day(e.date)}`))}.`, values: [usd('Pending', sum(rows)), ...rows.map((e) => usd(nameOf(e), e.amount)), date('Date', rows[0].date)] };
}

const EVERY = { monthly: ['every month', 12], quarterly: ['every three months', 4], semiannual: ['twice a year', 2], annual: ['once a year', 1] };
/** How often a holding pays, from the dates of its past payments. */
function howOften(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  needDetails(book, 'your dividends');
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const of = (s) => frequencyOf((book.holdings[s]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => x.date))?.name ?? null;
  const notes = ['Worked out from the dates of past payments.'];
  const source = `Each holding’s dividend history, read ${day(book.details.readAt)}`;
  if (!sym) {
    const rows = book.symbols.map((s) => [s, of(s)]).filter(([, f]) => f);
    if (!rows.length) throw new Decline('not-in-data', 'I haven’t seen enough past dividends to tell how often any of your holdings pays.');
    const by = Object.keys(EVERY).map((f) => [f, rows.filter(([, x]) => x === f).map(([s]) => s)]).filter(([, xs]) => xs.length);
    return { headline: `${by.map(([f, xs]) => `${joinAnd(xs)} ${xs.length > 1 ? 'pay' : 'pays'} ${EVERY[f][0]}`).join('; ')}.`, values: rows.map(([s, f]) => num(`${s} payments a year`, EVERY[f][1])), steps: rows.map(([s, f]) => `${s}: ${f}`), notes, source };
  }
  const paid = everPaid(book, sym);
  const f = of(sym);
  if (!f && !paid.length && !book.holdings[sym]?.dividendYield) return { headline: `${sym} hasn’t paid you a dividend.`, values: [num('Payments a year', 0)], steps: [] };
  if (!f) throw new Decline('not-in-data', `I haven’t seen enough past dividends from ${sym} to tell how often it pays.`);
  const asked = q.has('HOWOFTEN') || q.has('PERMONTH') === q.has('PERQUARTER') ? null : q.has('PERMONTH') ? 'monthly' : 'quarterly';
  return { headline: `${asked ? (asked === f ? 'Yes: ' : 'No: ') : ''}${sym} pays ${EVERY[f][0]}. The last one came ${day(paid[0].date)}: ${money(paid[0].amount)}.`, values: [num('Payments a year', EVERY[f][1]), usd('Last one', paid[0].amount), date('Last one', paid[0].date)], steps: paid.slice(0, 6).map(itemLine('dividend')), notes, source };
}

// ---- Dividends and income, cut other ways --------------------------------------------------

const isIncome = (a) => ['dividend', 'interest', 'lending'].includes(a.kind);
/** "Income" is dividends, interest and lending; "dividends" and "paid me" are only dividends. */
const wide = (q) => q.has('INCOME') && !q.has('DIVIDEND');
const incomeWord = (q) => (wide(q) ? 'income' : 'dividends');
const incomeIn = (q, book, time) => onRecord(book, time, `your ${incomeWord(q)} ${time.when}`).filter((a) => (wide(q) ? isIncome(a) : a.kind === 'dividend'));
const pastBase = (book, time) => ({ notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed });

/** "Interest and dividends together": the kinds named, each and added up. */
function incomeKinds(q, book) {
  needDetails(book, 'your income');
  const time = periodOf(q, book);
  const items = onRecord(book, time, `your income ${time.when}`);
  const rows = [['DIVIDEND', 'dividend', 'dividends'], ['INTEREST', 'interest', 'interest'], ['LENDING', 'lending', 'stock lending']].filter(([t]) => q.has(t)).map(([, k, name]) => ({ name, items: items.filter((a) => a.kind === k) }));
  const total = sum(rows.flatMap((r) => r.items));
  return { headline: `You received ${joinAnd(rows.map((r) => `${money(sum(r.items))} in ${r.name}`))} ${time.when}: ${money(total)} together.`, values: [usd('Together', total), ...rows.map((r) => usd(cap(r.name), sum(r.items)))], steps: [...rows.map((r) => `${cap(r.name)}: ${plural(r.items.length, 'payment')}, ${money(sum(r.items))}`), `Added up: ${money(total)}`], ...pastBase(book, time) };
}

/** The items of one ticker or one group. */
function itemsOf(x, items, book) {
  if (typeof x === 'string') return ofGroup(items.filter((i) => i.symbol), x, book);
  if (!heldOrSay(book, x) && !book.activity?.some((a) => a.symbol === x.symbol)) throw new Decline('not-in-data', `You don’t hold any ${x.symbol}, and it isn’t in your History.`);
  return items.filter((i) => i.symbol === x.symbol);
}
const named = (q) => [...q.syms, ...new Set(q.groups)];
const nameFor = (x) => (typeof x === 'string' ? `your ${groupName(x)}` : x.symbol);

/** "What percent of my dividends comes from O", "my income without O", "dividends from ETFs vs stocks". */
function incomeParts(q, book) {
  needDetails(book, 'your dividends');
  const time = periodOf(q, book);
  const items = incomeIn(q, book, time);
  const total = sum(items);
  const word = incomeWord(q);
  const base = pastBase(book, time);
  if (!total) return { headline: `You received no ${word} ${time.when}.`, values: [usd('In all', 0)], steps: [], ...base };
  const rows = named(q).map((x) => ({ name: nameFor(x), items: itemsOf(x, items, book) })).map((r) => ({ ...r, v: sum(r.items) }));
  const part = sum([...new Set(rows.flatMap((r) => r.items))]);
  const names = joinAnd(rows.map((r) => r.name));
  if (q.has('NOT')) return { headline: `Without ${names}, you received ${money(total - part)} in ${word} ${time.when}: ${money(total)} in all, less ${money(part)}.`, values: [usd('Without it', total - part), usd('In all', total), usd('Left out', part)], steps: [`${money(total)} − ${money(part)} = ${money(total - part)}`], ...base };
  if (rows.length === 1 || q.has('PCT')) return { headline: `${pct((part / total) * 100)} of your ${word} ${time.when} came from ${names}: ${money(part)} of ${money(total)}.`, values: [per('Share', (part / total) * 100), usd('From it', part), usd('In all', total)], steps: [`${money(part)} ÷ ${money(total)} = ${pct((part / total) * 100, 2)}`], ...base };
  const [a, b] = [...rows].sort((x, y) => y.v - x.v);
  const yes = rows.length === 2 && YES_NO.test(q.text) && q.has('MORE', 'LESS', 'OVER', 'UNDER') ? ((rows[0].v - rows[1].v) * (q.has('MORE', 'OVER') ? 1 : -1) > 0 ? 'Yes. ' : 'No. ') : '';
  const end = rows.length === 2 && q.has('THAN', 'DIFF', 'MORE', 'LESS', 'WHICH', 'OVER', 'UNDER') ? (a.v === b.v ? 'They’re the same.' : `${cap(a.name)} paid ${money(a.v - b.v)} more.`) : `Together ${money(part)}.`;
  return { headline: `${yes}${cap(word)} ${time.when}: ${joinAnd(rows.map((r) => `${money(r.v)} from ${r.name}`))}. ${end}`, values: [...rows.map((r) => usd(cap(r.name), r.v)), usd('Difference', a.v - b.v), usd('Together', part)], steps: rows.map((r) => `${cap(r.name)}: ${plural(r.items.length, 'payment')}, ${money(r.v)}`), ...base };
}

const unitOf = (q) => lows(q, 'PERIODS')[0].replace(/s$/, '').replace('yr', 'year');
/** The calendar month (or week, quarter, year) that paid the most or least. */
function bestIncomeMonth(q, book) {
  needDetails(book, 'your dividends');
  const unit = unitOf(q);
  const time = q.time ? periodOf(q, book) : { ...onAll(book), assumed: false };
  const sym = q.syms[0]?.symbol ?? null;
  const items = sym ? dividendsOf(sym, book, time) : incomeIn(q, book, time);
  const base = pastBase(book, time);
  if (!items.length) return { headline: `You received no ${incomeWord(q)}${sym ? ` from ${sym}` : ''} ${time.when}.`, values: [usd('In all', 0)], steps: [], ...base };
  const small = q.has('SMALLEST', 'LESS');
  const by = new Map();
  // Months with nothing count as the smallest.
  for (let t = calendar(items.reduce((m, i) => Math.min(m, i.date), Infinity), unit)[0]; t <= book.now; t = calendar(t, unit)[1] + 1) by.set(t, 0);
  for (const i of items) { const [a] = calendar(i.date, unit); by.set(a, r2(by.get(a) + i.amount)); }
  // A month that isn't over, or was only partly read, can't be the smallest.
  const whole = ([t]) => !small || (calendar(t, unit)[1] <= book.now && t >= time.from);
  const rows = [...by].filter(whole).sort((x, y) => (small ? x[1] - y[1] : y[1] - x[1]));
  if (!rows.length) throw new Decline('not-in-data', `There isn’t a full ${unit} ${time.when} to compare.`);
  const name = (t) => (unit === 'month' ? monthName(t, true) : unit === 'year' ? String(new Date(t).getFullYear()) : unit === 'quarter' ? `Q${Math.floor(new Date(t).getMonth() / 3) + 1} ${new Date(t).getFullYear()}` : `the week of ${day(t)}`);
  const top = rows.slice(0, 3);
  return { headline: `${cap(name(top[0][0]))} paid you the ${small ? 'least' : 'most'} in ${incomeWord(q)}${sym ? ` from ${sym}` : ''} ${time.when}: ${money(top[0][1])}.${top.length > 1 ? ` Then ${joinAnd(top.slice(1).map(([t, v]) => `${name(t)} (${money(v)})`))}.` : ''}`, values: top.map(([t, v]) => usd(cap(name(t)), v)), steps: [...items.filter((i) => calendar(i.date, unit)[0] === top[0][0]).map(itemLine('dividend')), ...rows.map(([t, v]) => `${cap(name(t))}: ${money(v)}`)], ...base };
}

/** "Are my dividends growing": each holding's latest payment against its payment a year earlier. */
function dividendTrend(q, book) {
  needDetails(book, 'your dividends');
  const sym = q.syms[0]?.symbol ?? null;
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const rows = (sym ? [sym] : book.symbols).map((s) => {
    const [last, ...older] = everPaid(book, s);
    const then = last && daysApart(last.date, book.now) <= 200 && older.find((i) => Math.abs(daysApart(i.date, last.date) - 365) <= 20);
    return then ? { s, now: last, then } : null;
  }).filter(Boolean);
  if (!rows.length) throw new Decline('not-in-data', `To say whether dividends are growing I need ${sym ? `${sym}’s` : 'a holding’s'} latest payment and the one a year before, and I haven’t seen both. You can compare periods instead, like “dividends this quarter vs last quarter”.`);
  const [now, then] = [sum(rows.map((r) => r.now)), sum(rows.map((r) => r.then))];
  const p = ((now - then) / then) * 100;
  const yes = /^\W*(?:are|is|do|does|have|has)\b/i.test(q.text) ? ((q.has('FALL', 'LOSS') ? now < then : now > then) ? 'Yes: ' : 'No: ') : '';
  const who = sym ? `${sym}’s latest payment is` : `the latest payments of ${joinAnd(rows.map((r) => r.s))} add up to`;
  return { headline: `${yes}${yes && !sym ? who : cap(who)} ${money(now)}, against ${money(then)} a year earlier (${spct(p)}).`, values: [per('Change', p), usd('Latest', now), usd('A year earlier', then)], steps: rows.map((r) => `${r.s}: ${money(r.then.amount)} on ${day(r.then.date)}, ${money(r.now.amount)} on ${day(r.now.date)}`), notes: ['This is what you were paid, so shares you added count too, not only what the company raised.'], source: `Each holding’s dividend history, read ${day(book.details.readAt)}` };
}

/** Yields as money over a shorter time: tag -> [how many in a year, how it's said]. */
const PER = { PERMONTH: [12, 'a month'], BYMONTH: [12, 'a month'], PERQUARTER: [4, 'a quarter'], PERWEEK: [52, 'a week'], PERDAY: [365, 'a day'] };
const PER_YEAR = (q) => q.has('PERYEAR', ...Object.keys(PER));
const perOf = (q) => PER[Object.keys(PER).find((t) => q.has(t))] ?? null;

/** "Is my dividend income over $400", "do I make more than 100 a quarter in dividends". */
function incomeOver(q, book) {
  const n = q.nums[0].v;
  const over = q.has('OVER', 'MORE');
  const sym = q.syms[0]?.symbol ?? null;
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const verdict = (v) => ((over ? v > n : v < n) ? 'Yes' : 'No');
  const p = perOf(q) ?? (q.has('PERYEAR') ? [1, 'a year'] : null);
  const yearlyNow = () => allYields(book).filter((x) => !sym || x.s === sym).reduce((x, y) => x + y.v, 0);
  if (p) {
    const v = yearlyNow() / p[0];
    return { headline: `${verdict(v)}: at today’s yields, ${sym ? `${sym} pays` : 'your holdings pay'} about ${money(v)} ${p[1]} in dividends, ${v > n ? 'over' : 'under'} ${money(n)}.`, values: [usd(cap(p[1]), v), usd('Per year', v * p[0])], steps: [`${money(v * p[0])} a year ÷ ${p[0]} = ${money(v)}`], notes: ['An estimate: it assumes today’s yields hold for a year.'], source: yieldSource(book) };
  }
  const time = periodOf(q, book);
  const items = sym ? dividendsOf(sym, book, time) : incomeIn(q, book, time);
  const v = sum(items);
  let more = '';
  if (time.assumed) { try { more = ` At today’s yields, dividends come to about ${money(yearlyNow())} a year.`; } catch (e) { if (!(e instanceof Decline)) throw e; } }
  return { headline: `${verdict(v)}: you received ${money(v)} in ${incomeWord(q)}${sym ? ` from ${sym}` : ''} ${time.when}, ${v > n ? 'over' : 'under'} ${money(n)}.${more}`, values: [usd('Received', v)], steps: [`${money(v)} against ${money(n)}`], ...pastBase(book, time) };
}

/** "If I sold O how much income would I lose": its part of the yearly dividends. */
function incomeIfSold(q, book) {
  const syms = q.syms.map((s) => s.symbol);
  for (const s of syms) if (!heldOrSay(book, s)) return notHeld(s);
  const rows = allYields(book);
  const all = rows.reduce((n, p) => n + p.v, 0);
  const gone = rows.filter((p) => syms.includes(p.s)).reduce((n, p) => n + p.v, 0);
  return { headline: `Selling all your ${joinAnd(syms)} would take away about ${money(gone)} a year in dividends. You’d be left with about ${money(all - gone)} of ${money(all)}.`, values: [usd('Less per year', gone), usd('Now per year', all), usd('Left per year', all - gone)], steps: [...rows.map((p) => `${p.s}: ${money(p.v)}`), `${money(all)} − ${money(gone)} = ${money(all - gone)}`], notes: ['An estimate: it assumes today’s yields hold for a year, and that the money isn’t put into something else.'], source: yieldSource(book) };
}

/** A held fund or stock's yield today, and its price: { p, y }. */
function yieldNow(book, s) {
  const p = heldOrSay(book, s);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its dividend yield.`);
  if (!needDetails(book, 'your dividend yields').holdings[s.symbol]) throw new Decline('missing', `I haven’t read ${s.symbol}’s dividend yield yet.`, { need: { details: true } });
  return { p, y: book.holdings[s.symbol].dividendYield ?? 0 };
}
const HOLDS = 'An estimate: it assumes today’s price and yield hold for a year.';

/** "How many shares of SCHD for $100 a month": what it takes, and how much of it you have. */
function incomeGoal(q, book) {
  const [s] = q.syms;
  const { p, y } = yieldNow(book, s);
  if (!y) return { headline: `${s.symbol} pays no dividend, so no number of shares would give you that.`, values: [], steps: [] };
  const [times, unit] = perOf(q) ?? [1, 'a year'];
  const year = q.nums[0].v * times;
  const each = (p.price * y) / 100;
  const shares = year / each;
  const more = shares - p.quantity;
  return {
    headline: `${money(q.nums[0].v)} ${unit} takes about ${qty(r2(shares))} ${s.symbol}, worth ${money(shares * p.price)}, at today’s yield of ${pct(y, 2)}. You have ${qty(p.quantity)}, ${more > 0 ? `so ${qty(r2(more))} more, for ${money(more * p.price)}` : 'so you’re already there'}.`,
    values: [num('Shares needed', r2(shares)), usd('Worth', shares * p.price), num('More shares', r2(Math.max(0, more))), usd('More to invest', Math.max(0, more) * p.price)],
    steps: [`${money(p.price)} × ${pct(y, 2)} = ${money(each)} a share a year`, `${money(year)} a year ÷ ${money(p.price)} ÷ ${pct(y, 2)} = ${qty(r2(shares))} shares`], notes: [HOLDS], source: yieldSource(book),
  };
}

/** "Put 5000 into SCHD, how much dividend is that a year". */
function incomeFrom(q, book) {
  const [s] = q.syms;
  const { p, y } = yieldNow(book, s);
  const [n] = q.nums;
  const amount = n ? (n.unit === 'shares' ? n.v * p.price : n.v) : needHome(book).cash;
  const per1 = perOf(q);
  const year = (amount * y) / 100;
  return { headline: `${n?.unit === 'shares' ? `${qty(n.v)} ${s.symbol}` : `${money(amount)}${n ? '' : ', all your cash,'} in ${s.symbol}`} would pay about ${money(year)} a year in dividends${per1 ? `, ${money(year / per1[0])} ${per1[1]}` : ''}, at today’s yield of ${pct(y, 2)}.`, values: [usd('Per year', year), ...(per1 ? [usd(cap(per1[1]), year / per1[0])] : []), usd('Invested', amount)], steps: [`${money(amount)} × ${pct(y, 2)} = ${money(year)}`], notes: [HOLDS], source: yieldSource(book) };
}

/** "If I sell NVDA and buy SCHD how much more in dividends". */
function incomeSwap(q, book) {
  const at = q.tokens.findIndex((t) => t.tag === 'BUY');
  const bought = at >= 0 ? q.tokens.slice(at).find((t) => t.tag === 'SYM') : q.syms[1];
  const sold = q.syms.find((s) => s !== bought);
  const [a, b] = [yieldNow(book, sold), yieldNow(book, bought)];
  const [out, into] = [(a.p.value * a.y) / 100, (a.p.value * b.y) / 100];
  return { headline: `Moving all your ${sold.symbol} (${money(a.p.value)}) into ${bought.symbol} would pay about ${money(into)} a year instead of ${money(out)}: ${money(Math.abs(into - out))} ${into >= out ? 'more' : 'less'}.`, values: [usd('Difference per year', into - out), usd(bought.symbol, into), usd(sold.symbol, out)], steps: [`${sold.symbol}: ${money(a.p.value)} × ${pct(a.y, 2)} = ${money(out)}`, `${bought.symbol}: ${money(a.p.value)} × ${pct(b.y, 2)} = ${money(into)}`], notes: [HOLDS, 'Taxes on the sale aren’t counted.'], source: yieldSource(book) };
}

/** "How many KO shares can I buy with this year's dividends". */
function dividendsBuy(q, book) {
  const [s] = q.syms;
  const p = heldOrSay(book, s);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its price.`);
  const time = periodOf(q, book);
  const got = sum(onRecord(book, time, `your dividends ${time.when}`).filter((a) => a.kind === 'dividend'));
  return { headline: `The ${money(got)} in dividends you received ${time.when} buys ${qty(Math.floor((got / p.price) * 1e4) / 1e4)} ${s.symbol} at today’s ${money(p.price)}.`, values: [num('Shares', got / p.price), usd('Dividends', got), usd('Price', p.price)], steps: [`${money(got)} ÷ ${money(p.price)} = ${qty(got / p.price)}`], notes: periodNotes(book, time), source: historySource(book) };
}

/** Holdings that pay a dividend, or don't, and how much of the account they are. */
function whoPays(q, book) {
  const a = needHome(book);
  needDetails(book, 'your dividend yields');
  const g = q.groups[0];
  const pool = a.positions.filter((p) => !g || (g === 'Stocks' && !/individual|single/i.test(q.text)) || p.kind === KIND[g]);
  const unread = pool.filter((p) => p.kind !== 'crypto' && !book.holdings[p.symbol]).map((p) => p.symbol);
  if (unread.length) throw new Decline('missing', `I haven’t read the dividends of ${joinAnd(unread)} yet, so the list would be wrong.`, { need: { details: true } });
  const pays = (p) => (book.holdings[p.symbol]?.dividendYield ?? 0) > 0 || everPaid(book, p.symbol).some((i) => daysApart(i.date, book.now) < 400);
  const not = q.has('NOT');
  const list1 = pool.filter((p) => pays(p) !== not);
  const value = list1.reduce((n, p) => n + p.value, 0);
  const names = joinAnd(list1.map((p) => p.symbol));
  const values = [num('Holdings', list1.length), usd('Worth', value), per('Share of account', (value / a.total) * 100)];
  const base = { values, steps: list1.map((p) => `${p.symbol}: ${money(p.value)}`), notes: ['Going by the dividend yield on each holding’s Robinhood page and what it has paid you.'], source: yieldSource(book) };
  if (!list1.length) return { ...base, headline: not ? 'All of them pay a dividend.' : 'None of them pays a dividend.' };
  return { ...base, headline: `${list1.length} of your ${pool.length} holdings ${not ? (list1.length === 1 ? 'pays' : 'pay') + ' no' : list1.length === 1 ? 'pays a' : 'pay a'} dividend: ${names}.` };
}

/** "What will I have received by the end of December": what came this year, and what is expected by then. */
function receivedBy(q, book) {
  const to = q.time.calendarTo ?? q.time.to;
  const time = { from: calendar(book.now, 'year')[0], to: book.now, when: 'this year' };
  const got = sum(onRecord(book, time, 'your dividends this year').filter((a) => a.kind === 'dividend'));
  const gaps = needSchedule(book);
  if (to - book.now > 385 * DAY) throw new Decline('unclear', 'I can only estimate dividends up to a year ahead.');
  const more = calendarFor(book, to);
  const v = sum(more);
  return { headline: `By ${day(to)} you should have received about ${money(got + v)} in dividends since January 1${new Date(to).getFullYear() > new Date(book.now).getFullYear() ? ` ${new Date(book.now).getFullYear()}` : ''}: ${money(got)} so far and about ${money(v)} still to come.`, values: [usd('By then', got + v), usd('So far', got), usd('Still to come', v)], steps: [...more.map(entryLine), `${money(got)} + ${money(v)} = ${money(got + v)}`], notes: [ESTIMATE, ...gaps], source: historySource(book) };
}

// ---- Trades, asked other ways ----------------------------------------------------------------

const AT_TOP = /\bat (?:the|its|an?|their) (?:very |all[- ]time )?(?:top|bottom|peak|high|low|highest|lowest|worst|best)\b/;
/** "Did I buy NVDA at the top": that needs every price it ever had. Says what you did pay. */
function atTheTop(q, book) {
  const sym = q.syms[0]?.symbol;
  const side = sideOf(q) ?? 'buy';
  if (!sym) throw new Decline('not-in-data', 'I only have prices for the days I saved a snapshot, so I can’t say whether that was the top or the bottom. Ask what price you bought or sold a holding at.');
  const items = (book.activity ?? []).filter((a) => a.status === 'done' && a.kind === side && a.symbol === sym && a.price != null).sort(newest);
  const p = book.held(sym);
  const mine = items.length ? ` You ${side === 'buy' ? 'bought' : 'sold'} at ${joinAnd(items.slice(0, 4).map((i) => `${money(i.price)} on ${day(i.date)}`))}${p ? `, and it’s at ${money(p.price)} now` : ''}.` : '';
  throw new Decline('not-in-data', `I don’t have ${sym}’s price for every day, so I can’t say whether that was the top or the bottom.${mine}`);
}

/** "What did I pay for the Tesla I sold": only when every buy is on record and nothing is left. */
function costOfSold(q, book) {
  const r = realized(q, book); // declines when the lots can't be told apart
  const paid = r.values.find((v) => v.label === 'Bought').v;
  return { ...r, headline: `You paid ${money(paid)} for the ${q.syms[0].symbol} you sold.`, values: [usd('Paid', paid), ...r.values.filter((v) => v.label !== 'Bought')] };
}

/** Which trade had the highest or lowest price. */
function priceExtreme(q, book) {
  const side = sideOf(q) ?? 'buy';
  const { symbol } = q.syms[0];
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your ${symbol} trades`).filter(isTrade(side)).filter((a) => a.symbol === symbol && a.price != null);
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${wordFor(side)} of ${symbol} ${time.when}.`);
  const low = q.has('SMALLEST');
  const t = items.reduce((a, b) => ((low ? b.price < a.price : b.price > a.price) ? b : a));
  return { headline: `The ${low ? 'lowest' : 'highest'} price you ${side === 'sell' ? 'sold' : 'bought'} ${symbol} at ${time.when} was ${money(t.price)}, on ${day(t.date)}${t.shares != null ? ` (${qty(t.shares)} ${symbol})` : ''}.`, values: [usd('Price', t.price), date('Date', t.date)], steps: items.sort(newest).map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}

// ---- The calculations ------------------------------------------------------------------------

const D = 'HOWMUCH TOTAL HAVE PORTFOLIO HOLDINGS ALL EVER SINCEBUY';
const FLOW = 'HOWMANY HOWLONG WHEN LAST BIGGEST SMALLEST AVG PERMONTH BYMONTH';
const plainNum = (q) => !q.nums[0] || (q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v > 0 && q.nums[0].v <= 50);
/** Which one, or how many: not both ways at once. */
const oneWay = (q) => !(q.has('BIGGEST') && q.has('SMALLEST')) && !(q.has('LAST') && q.has('BIGGEST', 'SMALLEST', 'PERMONTH', 'BYMONTH', 'AVG')) && !(q.has('LAST') && q.time) && (!q.nums[0] || q.has('LAST'));
const flowReads = (kind) => (q, b) => `${q.has('LAST') ? 'your last ' : ''}${FLOWS[kind].what}${q.syms[0] ? ` from ${q.syms[0].symbol}` : ''}${q.has('LAST') ? '' : ` ${periodOf(q, b).when}`}`;
/** Words for trades that already happened. */
const LISTED = /\b(?:buys|sells|sales|purchases|orders|trades|(?:sale|sold) price|(?:purchase|buy|sale|trade|order) history|(?:each|every|all|list)\b.*\b(?:buy|sell|sale|purchase|order|trade|bought|sold))\b/i;
/** A question about trades that needs no "I": "number of BTC buys", "sold TSLA at what price". */
const NOUNS = /\b(?:operations|buys|sales|purchases|trades|orders|proceeds|sold|bought|(?:the|my) \S+ (?:sale|purchase|buy))\b/i;
/** "What did I spend my cash on": the cash is only what paid. */
const withCash = (q) => /\b(?:spend|spent|use|used|put) (?:all )?my (?:cash|money) (?:on|into|in)\b|\bwith (?:my|the) cash\b/i.test(q.text) && q.has('COST', 'BUY') && /\b(?:did|have) i\b/i.test(q.text);
const SHARE_OF = /(?:\b(?:how much|percent|percentage|pct|share|part|portion|fraction|slice|proportion)|%) of (?:my |the |all |total |annual |yearly |this year )*(?:dividends?|divs?|income|passive income|payouts?)\b/;
/** What is left out comes after the "without", and nothing else does. */
const leavesOut = (q) => {
  const at = q.tokens.findIndex((t) => t.tag === 'NOT');
  const is = (t) => t.tag === 'SYM' || t.tag === 'GROUP';
  return /^(ignoring|ignore|not counting|not including|leave out|leaving out|without|excluding|exclude|except|besides|other than|apart from|minus|aside from|outside of|ex)$/.test(q.tokens[at]?.low ?? '') && !q.tokens.slice(0, at).some(is) && q.tokens.slice(at + 1).some(is) && q.tokens.slice(at + 1).every((t) => is(t) || ['TIME', 'DIVIDEND', 'INCOME'].includes(t.tag)) && q.tokens.filter((t) => t.tag === 'NOT').length === 1;
};
const flowRow = (id, tag, kind, extra = {}) => ({
  id, need: tag, may: `${D} TIME GAIN RECEIVED INCOME`, uses: `${FLOW} NUM CASH`, nums: [0, 1], time: past, read: flowReads(kind), run: flow(kind), ...extra,
  if: (q) => earned(q) && foreverOnly(q) && plainNum(q) && oneWay(q) && (!q.has('HOWLONG') || q.has('LAST')) && (!q.has('CASH') || !/\bcash (do|did|have|is|in my)\b/i.test(q.text)) && (extra.if?.(q) ?? true),
});

/** "How much did I spend last week": on buys. With "recently", over the last 30 days. */
const spent = (q) => q.has('COST') && lows(q, 'COST').every((w) => /^(spent|spend|spending)$/.test(w)) && /\b(i|i've|ive|my|we)\b/i.test(q.text) && lows(q, 'LAST').every((w) => /^(recently|lately)$/.test(w)) && !(q.has('LAST') && q.time);
/** "Money added this month" could be a deposit or a buy. */
const justAdded = (q) => !q.has('SELL', 'TRADE') && !q.syms.length && !q.groups.length && lows(q, 'BUY').every((w) => /^(add|added|adding|put|putting|goes into|go into|goes in)$/.test(w));
const putIn = (q) => lows(q, 'COST').every((w) => w === 'put in') && !q.syms.length && !q.groups.length && !q.has('HOLDINGS', 'INVESTED');

const TRADES = { id: 'trades-in', need: 'BUY|SELL|TRADE|COST|INVESTED|AVGCOST', may: 'TIME GAIN SYM SHARES HOWMUCH HOLDINGS GROUP TOTAL RECEIVED WHICH ALL COST HAVE WORTH INVESTED EVER SINCEBUY PRICE', uses: 'BUY SELL HOWMANY LIST BIGGEST SMALLEST AVG AVGCOST LAST LOTS CASH', syms: [0, 1], groups: [0, 1], time: past, read: (q, b) => `${{ buy: 'buys', sell: 'sales' }[sideOf(q)] ?? 'trades'}${q.syms[0] ? ` of ${q.syms[0].symbol}` : ''} ${q.time ? periodText(q.time) : onAll(b).when}`, run: tradesIn,
    if: (q) => !allActivity(q) && (happened(q) || (q.has('AVG', 'AVGCOST') && !!q.time)) && (!!q.time || (q.has('LAST') && spent(q)) || withCash(q) || (q.has('BUY', 'SELL', 'TRADE') && (/\b(i|my|we|our)\b/i.test(q.text) || q.tokens.length <= 2 || NOUNS.test(q.text) || LISTED.test(q.text) || q.has('BIGGEST', 'SMALLEST')))) && (!q.has('CASH') || withCash(q)) && !(proceeds(q) && /\bselling\b/i.test(q.text)) && (!q.has('LOTS') || /\blots\b/i.test(q.text)) && !(q.has('SELL') && q.has('COST') && !/\b(?:spent|spend)\b/i.test(q.text)) && !AT_TOP.test(q.lower) && (!q.has('LAST') || spent(q)) && (!q.has('GAIN') || (earned(q) && q.has('HOWMANY'))) && foreverOnly(q) && !(q.has('BIGGEST') && q.has('SMALLEST')) && (!q.has('AVG', 'AVGCOST') || q.syms.length === 1) && (!q.has('PRICE') || q.syms.length === 1)
      && ((q.has('BUY', 'SELL', 'TRADE') && !justAdded(q)) || withCash(q) || q.has('AVGCOST') || (lows(q, 'COST').some((w) => SPENT.test(w)) && q.has('SYM', 'GROUP', 'HOLDINGS') && /\b(i|we)\b/i.test(q.text)) || spent(q) || (q.has('INVESTED') && !q.has('COST') && q.has('HOWMUCH'))) };
export const INCOME = [
  { id: 'dividend-status', need: 'DIVIDEND|RECEIVED|COST', may: 'SYM DIVIDEND RECEIVED COST HAVE ALL HOLDINGS', syms: [0, 1], rank: 8, read: (q) => `whether ${q.syms[0] ? `${q.syms[0].symbol}’s` : 'your'} dividend has come`, run: dividendStatus,
    if: (q) => /^\W*(?:(?:and|so|but) )*(?:did|has|have|is|was|were|are)\b/i.test(q.text) && paysMe(q) && (q.syms.length ? q.has('DIVIDEND') || holdingPays(q) || /\bpaid me\b|\bpay me\b|\bpaid by\b/i.test(q.text) : q.has('DIVIDEND') && /\b(?:yet|already|come in|came in|arrived)\b/i.test(q.text)) && !/\b(?:how|what|when|which)\b/i.test(q.text) },
  { id: 'dividends-pending', need: 'PENDING DIVIDEND|INCOME|RECEIVED|COST', may: 'DIVIDEND INCOME RECEIVED SYM HOWMUCH TOTAL HAVE ALL COST TIME PORTFOLIO HOLDINGS', uses: 'PENDING WHEN LIST HOWMANY WHICH', syms: [0, 1], time: (t) => t.calendarTo > t.to || !!t.future, rank: 4, read: (q) => `dividends Robinhood lists as pending${q.syms[0] ? ` from ${q.syms[0].symbol}` : ''}`, run: pendingList, if: paysMe },
  // "How much did KO pay", "total paid by O".
  { id: 'payout', need: 'SYM COST|RECEIVED', may: `${D} RECEIVED COST`, rank: 5, read: (q, b) => `dividends from ${q.syms[0].symbol} ${periodOf(q, b).when}`, run: flow('dividend'), if: (q) => holdingPays(q) && foreverOnly(q) && !/^\W*(?:does|do|will)\b/i.test(q.text) },
  // "How much did my ETFs pay this year".
  { id: 'group-payout', need: 'GROUP COST|RECEIVED', may: `${D} RECEIVED COST TIME`, time: past, rank: 3, read: (q, b) => `dividends from your ${groupName(q.groups[0])} ${periodOf(q, b).when}`, run: flow('dividend'), if: (q) => paysMe(q) && foreverOnly(q) && !/\b(?:i|we|to|for)\b/i.test(q.text) && q.tokens.some((t, i) => t.tag === 'GROUP' && ['COST', 'RECEIVED'].includes(q.tokens[i + 1]?.tag) && PAYS.test(q.tokens[i + 1].low)) },
  { id: 'payout-expected', need: 'SYM EXPECTED COST|RECEIVED', may: 'HOWMUCH TOTAL HAVE RECEIVED COST TIME', uses: 'EXPECTED', time: (t) => !!(t.future || t.ahead || t.calendarTo > t.to || t.today), rank: 3, read: (q) => `dividends expected from ${q.syms[0].symbol}`, run: expected, if: (q) => paysMe(q) && /\bpa(?:y|ying|id)\b/i.test(q.text) && !/\bnext\b(?! \w* ?(week|month|quarter|year|day))/i.test(q.text) },
  { id: 'last-payout', need: 'LAST RECEIVED|COST', may: 'HOLDINGS SYM WHICH HOWMUCH COMPANY RECEIVED COST DIVIDEND', uses: 'LAST WHEN HOWLONG WHICH', syms: [0, 1], rank: 3, read: () => 'the last dividend you received', run: flow('dividend'), if: (q) => paysMe(q) && /\bpaid\b|\bpay\b/i.test(q.text) && lows(q, 'RECEIVED').every((w) => PAYS.test(w) || /paid/.test(w)) && (q.syms.length === 1 || /\b(?:who|which|when|what)\b/i.test(q.text)) },
  // "When did VOO pay".
  { id: 'when-paid', need: 'WHEN SYM COST|RECEIVED|DIVIDEND', may: 'COST RECEIVED DIVIDEND HAVE', uses: 'WHEN', rank: 3, read: (q) => `when ${q.syms[0].symbol} last paid`, run: dividendStatus, if: (q) => paysMe(q) && /\b(?:did|has|have|was|were)\b/i.test(q.text) && (q.has('DIVIDEND') || holdingPays(q)) },
  { id: 'first-flow', need: 'FIRST DEPOSIT|WITHDRAW|DIVIDEND|INTEREST', may: 'HAVE RECEIVED HOWMUCH TIME PORTFOLIO SYM', uses: 'FIRST WHEN', syms: [0, 1], time: past, rank: 3, read: () => 'the first one on record', run: firstFlow, if: (q) => paysMe(q) && ['DEPOSIT', 'WITHDRAW', 'DIVIDEND', 'INTEREST'].filter((t) => q.has(t)).length === 1 },
  { id: 'who-pays-most', need: 'COST|RECEIVED BIGGEST|SMALLEST', may: `HOWMUCH TOTAL HAVE HOLDINGS PORTFOLIO RECEIVED COST TIME COMPANY GROUP DIVIDEND EVER SINCEBUY`, uses: 'BIGGEST SMALLEST WHICH', groups: [0, 1], time: past, rank: 4, read: (q, b) => `dividends by holding ${periodOf(q, b).when}`, run: payers, if: (q) => paysMe(q) && foreverOnly(q) && !(q.has('BIGGEST') && q.has('SMALLEST')) && (/\b(?:who|which|what)\b.*\b(?:pays?|paid)\b/i.test(q.text) || /\bpayers?\b/i.test(q.text)) && !onePayment(q) },
  { id: 'how-often', need: 'HOWOFTEN|PERMONTH|PERQUARTER', may: 'DIVIDEND RECEIVED COST SYM HOLDINGS HAVE GROUP COMPANY ALL', uses: 'HOWOFTEN PERMONTH PERQUARTER THAN WHICH', groups: [0, 1], syms: [0, 1], rank: 6, read: (q) => `how often ${q.syms[0]?.symbol ?? 'each holding'} pays`, run: howOften,
    if: (q) => paysMe(q) && q.has('DIVIDEND', 'RECEIVED', 'COST') && (q.has('HOWOFTEN') || (!q.syms.length && /\b(?:which|what|do any|any)\b.*\bpays? (?:me )?(?:dividends? )?(?:monthly|quarterly)\b/i.test(q.text)) || (q.syms.length === 1 && /^\W*(?:does|is|do)\b.*\b(?:monthly|quarterly|(?:every|each) (?:month|quarter))\b/i.test(q.text) && !q.has('HOWMUCH'))) },
  { id: 'income-kinds', need: 'DIVIDEND|INTEREST INTEREST|LENDING', may: `${D} TIME GAIN RECEIVED INCOME DIVIDEND INTEREST LENDING`, time: past, rank: 4, read: (q, b) => `dividends, interest and lending added up ${periodOf(q, b).when}`, run: incomeKinds, if: (q) => ['DIVIDEND', 'INTEREST', 'LENDING'].filter((t) => q.has(t)).length > 1 && earned(q) && foreverOnly(q) },
  { id: 'income-parts', need: 'DIVIDEND|INCOME|RECEIVED|COST SYM|GROUP', may: `${D} DIVIDEND INCOME RECEIVED COST TIME GAIN SYM GROUP`, uses: 'PCT NOT THAN DIFF MORE LESS OVER UNDER WHICH', syms: [0, 5], groups: [0, 3], time: past, rank: 4, read: (q, b) => `${incomeWord(q)} ${q.has('NOT') ? 'without' : 'from'} ${joinAnd(named(q).map(nameFor))} ${periodOf(q, b).when}`, run: incomeParts,
    if: (q) => earned(q) && paysMe(q) && foreverOnly(q) && !withDividends(q) && (q.has('DIVIDEND', 'INCOME') || (/\bpa(?:y|ys|id|ying)\b/i.test(q.text) && !q.has('NOT', 'PCT') && !/\b(?:i|we) (?:pay|paid|get|got)\b/i.test(q.text))) && (q.has('NOT') ? leavesOut(q) && !q.has('PCT', 'THAN', 'DIFF', 'MORE', 'LESS', 'WHICH') : SHARE_OF.test(q.lower) ? !q.has('THAN', 'DIFF', 'MORE', 'LESS') : named(q).length > 1 && !q.has('PCT') && !(q.syms.length && q.groups.length && !q.has('THAN'))) },
  { id: 'best-income-month', need: 'PERIODS BIGGEST|SMALLEST|MORE|LESS DIVIDEND|INCOME|RECEIVED|COST', may: `${D} DIVIDEND INCOME RECEIVED COST TIME SYM GAIN`, uses: 'BIGGEST SMALLEST MORE LESS WHICH WHEN', syms: [0, 1], time: past, rank: 5, read: (q) => `which ${unitOf(q)} paid you the ${q.has('SMALLEST', 'LESS') ? 'least' : 'most'}`, run: bestIncomeMonth, if: (q) => earned(q) && paysMe(q) && foreverOnly(q) && !q.has('THAN') && !(q.has('BIGGEST', 'MORE') && q.has('SMALLEST', 'LESS')) && lows(q, 'PERIODS').length === 1 },
  { id: 'dividend-trend', need: 'DIVIDEND|INCOME RISE|FALL|CHANGE|GAIN|LOSS', may: 'SYM HAVE PORTFOLIO INCOME', uses: 'PCT', syms: [0, 1], rank: 3, read: (q) => `${q.syms[0] ? `${q.syms[0].symbol}’s` : 'your'} latest dividends against a year earlier`, run: dividendTrend, if: (q) => YES_NO.test(q.text) && !/^\W*will\b/i.test(q.text) && !(q.syms.length && /\b(?:its|their|the|it)\b/i.test(q.text)) && lows(q, 'GAIN').every((w) => /^(grown|grew|growth|up|gone up)$/.test(w)) && lows(q, 'LOSS').every((w) => /^(down|gone down)$/.test(w)) },
  { id: 'income-over', need: 'DIVIDEND|INCOME NUM OVER|UNDER|MORE|LESS', may: `HOWMUCH TOTAL HAVE PORTFOLIO HOLDINGS INCOME RECEIVED GAIN TIME SYM`, uses: 'OVER UNDER MORE LESS THAN PERMONTH PERQUARTER PERWEEK PERDAY PERYEAR', syms: [0, 1], time: past, rank: 5, read: (q, b) => `whether your ${incomeWord(q)} ${q.has('OVER', 'MORE') ? 'are over' : 'are under'} that`, run: incomeOver, if: (q) => YES_NO.test(q.text) && earned(q) && ['usd', 'plain'].includes(q.nums[0].unit) && q.has('OVER', 'MORE') !== q.has('UNDER', 'LESS') && (!q.time || !q.has('PERMONTH', 'PERQUARTER', 'PERWEEK', 'PERDAY', 'PERYEAR')) },
  { id: 'income-if-sold', need: 'IF SELL SYM DIVIDEND|INCOME', may: 'HOWMUCH HAVE ALL TOTAL LOSS RECEIVED CHANGE', uses: 'IF SELL LESS PERYEAR EXPECTED', syms: [1, 5], rank: 5, read: (q) => `the yearly dividends you’d lose without ${joinAnd(q.syms.map((s) => s.symbol))}`, run: incomeIfSold },
  { id: 'income-goal', need: 'NUM SYM PERMONTH|PERYEAR|PERQUARTER|PERWEEK|PERDAY DIVIDEND|INCOME|RECEIVED|GAIN', may: 'HOWMUCH SHARES NEED INVESTED DIVIDEND INCOME RECEIVED GAIN HAVE TOTAL WORTH', uses: 'HOWMANY DIFF MORE IF PERMONTH PERYEAR PERQUARTER PERWEEK PERDAY OTHER EXPECTED', rank: 6, read: (q) => `${q.syms[0].symbol} shares for ${money(q.nums[0].v)} ${(perOf(q) ?? [1, 'a year'])[1]} in dividends`, run: incomeGoal,
    // The amount is what it should pay: "$100 a month", not "$500 into SCHD".
    if: (q) => earned(q) && ['usd', 'plain'].includes(q.nums[0].unit) && /^PER/.test(q.tokens[q.tokens.findIndex((t) => t.tag === 'NUM') + 1]?.tag ?? '') && q.has('HOWMANY', 'HOWMUCH', 'NEED', 'DIFF') && !YES_NO.test(q.text) && (q.has('NEED', 'HOWMANY', 'DIFF') || /\bto (?:make|get|earn|have)\b/i.test(q.text)) },
  { id: 'income-from', need: 'NUM|CASH SYM DIVIDEND|INCOME|RECEIVED|COST', may: 'HOWMUCH DIVIDEND INCOME RECEIVED COST ALL HAVE INVESTED GAIN SHARES', uses: 'IF BUY CASH CHANGE PERMONTH PERYEAR PERQUARTER PERWEEK PERDAY EXPECTED', nums: [0, 1], rank: 4, read: (q) => `what ${q.nums[0] ? (q.nums[0].unit === 'shares' ? qty(q.nums[0].v) : money(q.nums[0].v)) : 'your cash'} in ${q.syms[0].symbol} would pay in dividends`, run: incomeFrom,
    if: (q) => paysMe(q) && earned(q) && (q.has('DIVIDEND', 'INCOME') || (PER_YEAR(q) && /\bpays?\b/i.test(q.text))) && !/\b(?:did|have|has|was)\b/i.test(q.text) && lows(q, 'CHANGE').every((w) => /^(?:move|moved)$/.test(w)) && !/^PER/.test(q.tokens[q.tokens.findIndex((t) => t.tag === 'NUM') + 1]?.tag ?? '')
      && (q.nums[0] ? !q.has('CASH') && (q.nums[0].unit === 'shares' ? q.has('BUY') : q.nums[0].unit === 'usd' || (q.nums[0].unit === 'plain' && /\d k?(?:in|into|of) |\d\w* (?:in|into) /i.test(q.lower))) : q.has('CASH') && q.has('BUY', 'CHANGE', 'INVESTED')) },
  { id: 'income-swap', need: 'SELL|SWAP DIVIDEND|INCOME', may: 'HOWMUCH SYM RECEIVED ALL HAVE', uses: 'IF SELL BUY SWAP DIFF MORE LESS PERYEAR EXPECTED', syms: 2, rank: 6, read: (q) => `yearly dividends after moving ${q.syms[0].symbol} into ${q.syms[1].symbol}`, run: incomeSwap, if: (q) => q.has('BUY') !== q.has('SWAP') && !/\b(?:did|sold|bought)\b/i.test(q.text) },
  { id: 'dividends-buy', need: 'HOWMANY|HOWMUCH SYM BUY DIVIDEND', may: 'SHARES TIME RECEIVED', uses: 'HOWMANY BUY', time: past, rank: 6, read: (q, b) => `${q.syms[0].symbol} shares your dividends ${periodOf(q, b).when} would buy`, run: dividendsBuy, if: (q) => /\bwith (?:my |the |all |this |last |these )/i.test(q.text) && !q.nums.length },
  { id: 'who-pays', need: 'DIVIDEND', may: 'HOLDINGS GROUP COMPANY RECEIVED COST HAVE PORTFOLIO WORTH ALL HOWMUCH INVESTED', uses: 'NOT PCT HOWMANY LIST WHICH', groups: [0, 1], rank: 6, read: (q) => `holdings that ${q.has('NOT') ? 'don’t pay' : 'pay'} a dividend`, run: whoPays,
    if: (q) => paysMe(q) && (q.has('NOT') ? q.has('WHICH', 'HOWMANY', 'LIST', 'HOLDINGS', 'GROUP') && !q.has('PCT') && lows(q, 'NOT').every((w) => /^(not|don't|dont|no|never|without|aren't)$/.test(w)) && !/\bpaid\b/i.test(q.text) : /\bdividend[- ](?:paying )?(?:stocks?|holdings?|payers?|etfs?|companies|funds?)\b|\b(?:that|which) pays?\b|^\W*how many .*\bpays?\b/i.test(q.text) && q.has('HOWMANY') && !/\bpaid\b/i.test(q.text)) },
  { id: 'received-by', need: 'DIVIDEND|INCOME|RECEIVED TIME', may: 'HOWMUCH TOTAL HAVE RECEIVED INCOME', uses: 'EXPECTED', time: (t) => !!t.future, rank: 4, read: (q) => `dividends since January 1, up to ${day(q.time.calendarTo ?? q.time.to)}`, run: receivedBy, if: (q) => /\bwill (?:i |we )?have (?:received|gotten|got|collected|earned|been paid|made)\b|\bwill i've\b/i.test(q.text) },
  { id: 'yield-of-cost', need: 'DIVIDEND PCT|RATIO COST|INVESTED|WORTH|PORTFOLIO', may: 'TOTAL PORTFOLIO HOLDINGS WORTH INCOME', uses: 'PCT PERYEAR RATIO', rank: 3, read: () => 'yearly dividends at today’s yields, against what you paid or what it’s worth', run: yieldCard, if: (q) => q.has('RATIO') || /\bas (?:a )?(?:%|percent\b|percentage\b)/.test(q.lower) },
  { id: 'at-the-top', need: 'BUY|SELL|COST BIGGEST|SMALLEST|PEAK|TROUGH', may: 'SYM SHARES PRICE HAVE PEAK TROUGH HOLDINGS', uses: 'BUY SELL BIGGEST SMALLEST LAST', syms: [0, 1], rank: 6, read: () => 'whether you traded at the top or the bottom', run: atTheTop, if: (q) => AT_TOP.test(q.lower) && YES_NO.test(q.text) },
  { id: 'cost-of-sold', need: 'SYM SELL COST|AVGCOST', may: 'HOWMUCH SHARES TOTAL HAVE', uses: 'SELL AVGCOST', rank: 3, read: (q) => `what you paid for the ${q.syms[0].symbol} you sold`, run: costOfSold, if: (q) => /\bsold\b/i.test(q.text) && /\b(?:paid|pay|cost)\b/i.test(q.text) },
  { id: 'price-extreme', need: 'SYM BIGGEST|SMALLEST PRICE|AVGCOST', may: 'COST SHARES HAVE TIME EVER HOWMUCH', uses: 'BIGGEST SMALLEST BUY SELL AVGCOST', time: past, rank: 5, read: (q) => `the ${q.has('SMALLEST') ? 'lowest' : 'highest'} price you ${sideOf(q) === 'sell' ? 'sold' : 'bought'} ${q.syms[0].symbol} at`, run: priceExtreme, if: (q) => /\b(?:highest|lowest) (?:price|cost)\b/i.test(q.text) && /\b(?:i|my|we)\b/i.test(q.text) && /\b(?:paid|pay|bought|buy|sold|sell|purchase|sale)\b/i.test(q.text) && !/\bat\b.*\bhighest\b/i.test(q.text) },
  // "How much did I get for the Tesla": what selling it brought in.
  { id: 'got-for', need: 'RECEIVED SYM', may: 'HOWMUCH TOTAL SHARES TIME', time: past, rank: 4, read: (q, b) => `sales of ${q.syms[0].symbol} ${q.time ? periodText(q.time) : onAll(b).when}`, run: (q, b) => tradesIn({ ...q, has: (...t) => t.includes('SELL') || (!t.includes('BUY') && q.has(...t)) }, b), if: (q) => /\b(?:get|got|receive|received) for\b/i.test(q.text) && /\b(?:did|have) i\b/i.test(q.text) },
  { id: 'last-paid', need: 'COST LAST SYM', may: 'HOWMUCH SHARES', uses: 'LAST', rank: 2, read: (q) => `your last buy of ${q.syms[0].symbol}`, run: lastTrade, if: (q) => /\bi (?:last )?(?:paid|pay|spent|spend)\b/i.test(q.text) && lows(q, 'LAST').every((w) => /^(last|last time|most recently|most recent|latest)$/.test(w)) },
  { id: 'activity', need: 'TRADE', may: 'TIME SYM PORTFOLIO ALL HOLDINGS HAVE GAIN WHICH HOWMUCH', uses: 'LAST NUM HOWMANY LIST WHEN OVER UNDER PENDING BIGGEST SMALLEST', syms: [0, 1], nums: [0, 1], time: past, rank: 5, read: (q) => `everything on your History page${q.time ? ` ${periodText(q.time)}` : ', newest first'}`, run: activityList, if: (q) => (allActivity(q) || (q.has('PENDING') && !q.has('BUY', 'SELL'))) && lows(q, 'PENDING').every((w) => w === 'pending') && (!q.has('BIGGEST', 'SMALLEST') || (q.has('BIGGEST') !== q.has('SMALLEST') && !q.has('LAST', 'PENDING', 'OVER', 'UNDER', 'HOWMANY') && [...lows(q, 'BIGGEST'), ...lows(q, 'SMALLEST')].every((w) => /^(biggest|largest|highest|smallest|lowest|tiniest|max|maximum)$/.test(w)))) && (q.has('OVER', 'UNDER') ? byAmount(q) : plainNum(q)) && (!q.has('PENDING') || (!q.has('LAST', 'OVER', 'UNDER') && !q.time)) && (!q.has('HOWMUCH') || (q.has('LAST') && !q.time)) && lows(q, 'GAIN').every((w) => w === 'made' || w === 'make') },
  { id: 'dividends-received', need: 'DIVIDEND|INCOME|RECEIVED|COST', may: `${D} INCOME RECEIVED GAIN TIME SYM GROUP COST`, uses: `${FLOW} NUM`, syms: [0, 1], groups: [0, 1], nums: [0, 1], time: past, read: flowReads('dividend'), run: flow('dividend'),
    if: (q) => earned(q) && paysMe(q) && !withDividends(q) && foreverOnly(q) && plainNum(q) && oneWay(q) && !lows(q, 'RECEIVED').some((w) => /payer/.test(w)) && (!q.has('PERMONTH', 'BYMONTH') || !!q.time || forever(q) || q.has('BYMONTH'))
      && !(q.has('HOWMANY') && q.has('HOLDINGS', 'GROUP', 'COMPANY')) && (!q.has('BIGGEST', 'SMALLEST') || (onePayment(q) && !q.has('GROUP', 'HOLDINGS')))
      && (!q.has('HOWLONG') || q.has('LAST')) && (!q.has('WHEN') || q.has('LAST') || (!!q.time && /\b(did|was|were|have|has)\b/i.test(q.text)))
      && (q.has('DIVIDEND') || (q.has('INCOME') && q.syms.length === 1) || (q.syms.length === 1 && !!q.time && /\b(?:receive|received|collect|collected)\b/i.test(q.text) && !q.has('GAIN')) || (q.has('RECEIVED', 'COST') && q.syms.length === 1 && (!!q.time || /\bpa(ys?|id) me\b/i.test(q.text)) && /\bpa(ys?|id)\b/i.test(q.text)) || (!!q.time && /\b(?:get|got|been|was i) paid\b/i.test(q.text))) },
  { id: 'income', need: 'INCOME|GAIN|RECEIVED', may: `${D} TIME GAIN RECEIVED INCOME`, uses: 'PERMONTH PERYEAR BYMONTH AVG', time: past, rank: 3, read: (q, b) => `dividends, interest and stock lending ${q.time || !(q.has('PERMONTH', 'PERYEAR', 'BYMONTH') || comesIn(q)) ? periodOf(q, b).when : 'in the last 12 months'}`, run: income,
    // "What did I earn last month", with no holding named.
    if: (q) => earned(q) && foreverOnly(q) && (q.has('INCOME') || comesIn(q) || (!q.time && makesRegularly(q)) || (!!q.time && q.has('GAIN') && lows(q, 'GAIN').every((w) => /^earn/.test(w)))) && (!q.has('PERYEAR') || !q.time) },
  { id: 'payers', need: 'DIVIDEND|RECEIVED|COST BIGGEST|SMALLEST|LIST|WHICH|HOWMANY', may: `${D} RECEIVED GAIN TIME COMPANY GROUP COST`, uses: 'BIGGEST SMALLEST LIST WHICH NUM WHEN HOWMANY', nums: [0, 1], groups: [0, 1], time: past, rank: 1, read: (q, b) => `dividends by holding ${periodOf(q, b).when}`, run: payers,
    if: (q) => (!q.has('HOWMANY') || q.has('HOLDINGS', 'GROUP', 'COMPANY')) && (!q.has('WHEN') || bareBiggest(q)) && earned(q) && paysMe(q) && (q.has('DIVIDEND') || /\bpa(ys?|id) me\b/i.test(q.text)) && !withDividends(q) && foreverOnly(q) && plainNum(q) && !(q.has('BIGGEST') && q.has('SMALLEST')) && (!q.has('BIGGEST', 'SMALLEST') || !onePayment(q) || q.has('GROUP', 'HOLDINGS', 'WHICH')) && !/\b(date|day)\b/i.test(q.text) },
  { id: 'dividends-expected', need: 'DIVIDEND|INCOME', may: `${D} INCOME RECEIVED TIME SYM GAIN MORE OTHER`, uses: 'EXPECTED MORE OTHER DIFF', syms: [0, 1], time: (t) => !!(t.future || t.ahead || t.calendarTo > t.to || t.today), rank: 1, read: (q) => `dividends expected ${q.time ? periodText(q.time.ahead ?? q.time) : 'in the next 90 days'}`, run: expected,
    if: (q) => earned(q) && !withDividends(q) && !forever(q) && !q.has('SINCEBUY') && ((q.has('EXPECTED') && !/\bnext\b(?! \w* ?(week|month|quarter|year|day))/i.test(q.text)) || !!q.time?.future) && (!q.has('MORE', 'OTHER', 'DIFF') || (q.has('EXPECTED') && !!q.time && lows(q, 'DIFF').every((w) => w === 'how much more'))) && (q.has('EXPECTED') || !q.time?.ahead || !!q.time.future) },
  { id: 'dividend-next', need: 'DIVIDEND|RECEIVED|COST', may: `${D} RECEIVED WHICH COMPANY SYM COST`, uses: 'EXPECTED WHEN NUM HOWLONG', syms: [0, 1], nums: [0, 1], rank: 2, read: (q) => `the next dividend${q.syms[0] ? ` from ${q.syms[0].symbol}` : ''}`, run: nextDividend,
    if: (q) => (/\bnext\b/i.test(q.text) || (q.has('WHEN') && !/\b(did|last|was|were|have|has)\b/i.test(q.text))) && plainNum(q) && paysMe(q) && (q.has('DIVIDEND') || (q.syms.length === 1 && /\bpa(y|ys|id|ying|yment|yout)\b/i.test(q.text)) || /\b(?:get paid|pays? me|paid me|(?:payout|payment|pay date)s?)\b/i.test(q.text)) && !q.has('EVER', 'SINCEBUY') },
  { id: 'yield', need: 'YIELD|ONCOST|PERYEAR|PERMONTH|BYMONTH|PERQUARTER|PERWEEK|PERDAY|PERSHARE|NUM', may: 'HOWMUCH TOTAL HAVE PORTFOLIO HOLDINGS ALL DIVIDEND INCOME RECEIVED SYM GAIN GROUP COST', uses: 'YIELD ONCOST PERYEAR PERMONTH BYMONTH PERQUARTER PERWEEK PERDAY PERSHARE AVG PCT EXPECTED', syms: [0, 1], groups: [0, 1], nums: [0, 1], time: () => false, rank: 1, read: (q) => `yearly dividends at today’s yields${q.syms[0] ? ` for ${q.syms[0].symbol}` : ''}`, run: yieldCard,
    // "Average" is what a portfolio's yield is, and "average a month" is this divided by 12.
    if: (q) => earned(q) && !withDividends(q) && paysMe(q) && (!q.nums.length || (q.nums[0].unit === 'shares' && q.syms.length === 1)) && (!q.has('PERSHARE') || q.syms.length === 1) && (q.has('YIELD', 'ONCOST') || q.has('DIVIDEND') || (q.syms.length === 1 && q.tokens.length === 2) || (q.syms.length === 1 && (q.has('INCOME') || holdingPays(q) || /\bpa(?:y|ys|id) me\b/i.test(q.text)))) && (!q.has('ONCOST') || q.has('YIELD', 'DIVIDEND') || lows(q, 'ONCOST').includes('yield on cost')) && (!q.has('AVG') || q.has('YIELD', 'PERMONTH', 'PERYEAR', 'PERQUARTER', 'PERWEEK', 'PERDAY')) && !lows(q, 'BYMONTH').some((w) => /by month|breakdown/.test(w)) && !/\b(did|was|were|have i|has)\b/i.test(q.text) },
  { id: 'top-yield', need: 'YIELD BIGGEST|SMALLEST|LIST|WHICH', may: 'HAVE HOLDINGS PORTFOLIO DIVIDEND COMPANY GROUP ALL RECEIVED', uses: 'BIGGEST SMALLEST LIST WHICH NUM', groups: [0, 1], nums: [0, 1], rank: 1, read: () => 'your holdings by dividend yield', run: topYield, if: (q) => plainNum(q) && !(q.has('BIGGEST') && q.has('SMALLEST')) },

  // "How much did I put in this year", with no holding named, is a deposit.
  flowRow('deposits', 'DEPOSIT|COST|BUY', 'deposit', { may: `${D} TIME COST`, uses: `${FLOW} NUM CASH BUY`, if: (q) => !q.has('WITHDRAW') && (!q.has('BUY') || (justAdded(q) && !q.has('HOLDINGS', 'DEPOSIT', 'COST') && lows(q, 'BUY').every((w) => w === 'added' || w === 'add') && /\b(?:money|cash)\b/i.test(q.text) && !/\b(?:can|should|could|if|to add)\b/i.test(q.text))) && (!q.has('COST') || (!q.has('DEPOSIT') && !!q.time && putIn(q))) }),
  flowRow('withdrawals', 'WITHDRAW', 'withdrawal', { if: (q) => !q.has('GAIN', 'RECEIVED', 'INCOME', 'DEPOSIT') }),
  flowRow('interest', 'INTEREST', 'interest'),
  flowRow('lending', 'LENDING', 'lending'),
  { id: 'money-in', need: 'MONEYIN', may: 'HOWMUCH TOTAL TIME PORTFOLIO', time: past, read: (q, b) => `deposits and income ${periodOf(q, b).when}`, run: moneyIn },
  { id: 'net-deposits', need: 'DEPOSIT|WITHDRAW', may: `${D} TIME`, uses: 'WITHDRAW DEPOSIT NET NOT THAN DIFF MORE LESS OVER UNDER', time: past, rank: 1, read: () => 'deposits less withdrawals', run: netDeposits,
    if: (q) => foreverOnly(q) && (q.has('NET') || (q.has('DEPOSIT') && q.has('WITHDRAW'))) && (!q.has('THAN', 'DIFF', 'MORE', 'LESS', 'OVER', 'UNDER') || (q.has('DEPOSIT') && q.has('WITHDRAW'))) && (!q.has('NOT') || (q.has('WITHDRAW') && lows(q, 'NOT').every((w) => w === 'minus'))) },
  { id: 'lifetime-gain', need: 'DEPOSIT|COST GAIN|LOSS|WORTH|THAN|DIFF', may: `${D} GAIN LOSS WORTH COST`, uses: 'THAN DIFF MORE LESS', read: () => 'what your account is worth against the money you put in', run: lifetimeGain, if: (q) => (!q.has('COST') || (putIn(q) && q.has('THAN', 'DIFF'))) && foreverOnly(q) && q.has('GAIN', 'LOSS', 'WORTH', 'DIFF') },

  // "How much have I made since I opened my account": everything since then, not what you hold now.
  { id: 'since-start', need: 'SINCEBUY GAIN|LOSS|CHANGE', may: `${D} CHANGE LOSS GAIN`, rank: 4, read: () => 'what you made since you opened your account', run: lifetimeGain, if: (q) => !q.has('EVER') && lows(q, 'SINCEBUY').every((w) => /^since i (started|opened)$/.test(w)) },
  { id: 'last-trade', need: 'BUY|SELL|TRADE LAST|HOWLONG', may: 'GAIN SYM SHARES PRICE HOWMUCH HOLDINGS GROUP WHICH COST HAVE COMPANY', uses: 'BUY SELL LAST WHEN HOWMANY NUM HOWLONG DAY', syms: [0, 1], groups: [0, 1], nums: [0, 1], read: (q) => `your last ${wordFor(sideOf(q))}${q.syms[0] ? ` of ${q.syms[0].symbol}` : ''}`, run: lastTrade, if: (q) => !allActivity(q) && (!q.has('GAIN') || /\b(?:trade|buy|purchase|sale|order) (?:that )?(?:i|i've|i have) made\b/i.test(q.text)) && plainNum(q) && (!q.has('HOWMANY') || q.has('SHARES')) && (!q.has('DAY') || q.has('HOWLONG')) },
  { id: 'first-trade', need: 'BUY|SELL|TRADE FIRST', time: past, may: 'TIME SYM SHARES PRICE HOWMUCH HOLDINGS WHICH EVER', uses: 'BUY SELL FIRST WHEN', syms: [0, 1], read: (q) => `your first ${wordFor(sideOf(q))}${q.syms[0] ? ` of ${q.syms[0].symbol}` : ''}`, run: firstTrade, if: happened },
  { id: 'trade-dates', need: 'BUY|SELL WHEN SYM', rank: 1, may: 'SHARES HAVE PRICE WORTH HOWMUCH', uses: 'BUY SELL WHEN', read: (q) => `when you ${q.has('SELL') ? 'sold' : 'bought'} ${q.syms[0].symbol}`, run: tradeDates, if: happened },
  { id: 'monthly-buys', need: 'COST PERMONTH', may: 'HOWMUCH TOTAL TIME', uses: 'PERMONTH AVG', time: past, read: () => 'what you put into buys a month, on average', run: monthlyBuys, if: (q) => lows(q, 'COST').every((w) => /^(spent|spend|spending)$/.test(w)) && /\b(i|my|we)\b/i.test(q.text) },
  TRADES,
  // "Disney sales", "list every NVDA buy": a list of what happened, not a sale to work out.
  { ...TRADES, id: 'trade-list', rank: 4, if: (q) => LISTED.test(q.text) && !q.has('NUM', 'IF', 'EXPECTED') && TRADES.if(q) },
  { id: 'realized', need: 'SYM SELL GAIN|LOSS', may: 'HOWMUCH TOTAL SHARES HAVE ALL EVER', uses: 'SELL REALIZED', rank: 1, read: (q) => `what you made on the ${q.syms[0].symbol} you sold`, run: realized, if: (q) => /\bsold|selling|sale\b/i.test(q.text) && !q.has('IF') && /\b(did|have|made|lost)\b/i.test(q.text) },
];
