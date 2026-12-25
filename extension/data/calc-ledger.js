// Reads the History page for Ask's calculations: which items belong to a period,
// how far back it goes, and how money in and out is said.
// Pure functions; see calculator.js.

import { KNOWN_ETFS } from './portfolio.js';
import { calendar, shift } from './calc-time.js';
import { money, qty, joinAnd, day, needDetails, needActivity, Decline, periodText, daysApart, r2, DAY_MS as DAY } from './calc-kit.js';

export const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
export const sum = (xs) => r2(xs.reduce((n, x) => n + x.amount, 0));
/** "The start of November" is a moment: nothing comes in at one. */
export const past = (t) => !t.future && !t.edge && !t.event?.before;
export const list = (xs, f, n = 14) => (xs.length > n ? [...xs.slice(0, n).map(f), `…and ${xs.length - n} more`] : xs.map(f));
export const newest = (a, b) => b.date - a.date;
export const nameOf = (i) => i.symbol ?? i.name ?? 'an unnamed company';
export const lows = (q, tag) => q.tokens.filter((t) => t.tag === tag).map((t) => t.low);
export const cap = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
export const historySource = (book) => `Your Robinhood History page, read ${day(book.details.readAt)}`;
/** "How much have I made from dividends" is money received; "dividend growth" or "dividends up" isn't. */
export const earned = (q) => lows(q, 'GAIN').every((w) => /^(made|make|making|earned|earn|returned)$/.test(w));
/** "Since I opened my account" and "lifetime", but not "since I bought". */
export const forever = (q) => q.has('EVER') || lows(q, 'SINCEBUY').some((w) => /^(all[ -]time|lifetime|to date|since i (started|opened|invested))$/.test(w));
export const foreverOnly = (q) => !q.has('SINCEBUY') || (forever(q) && lows(q, 'SINCEBUY').every((w) => !/bought|buying|purchase|paid|got/.test(w)));
/** "KO pays", "pays me" and "was I paid" are money coming in; "I paid" is money going out. */
export const paysMe = (q) => lows(q, 'COST').every((w) => /^(pay|paid)$/.test(w)) && !/\bi (?:last )?(paid|pay)\b|\b(did|do|have) i pay\b|\bpaid for\b/i.test(q.text.replace(/\b(?:was|am|have) i (?:last |ever )?(?:been )?paid\b/gi, 'paid me'));
/** "KO paid", "paid by O": a holding is what pays, so it's a dividend and not what you paid for it. */
export const PAYS = /^(pay|paid|pays|paying|paid out|pay out|payout|payouts|gave|give|gives|gave me|paid me|pay me|pays me)$/;
export const holdingPays = (q) => q.syms.length === 1 && paysMe(q) && (/\bpaid (?:out )?(?:to me )?by\b/i.test(q.text) || q.tokens.some((t, i) => t.tag === 'SYM' && ['COST', 'RECEIVED'].includes(q.tokens[i + 1]?.tag) && PAYS.test(q.tokens[i + 1].low)) || (!/\b(?:i|we|my|to|for)\b/i.test(q.text) && q.tokens.some((t, i) => t.tag === 'COST' && t.low === 'pay' && q.tokens[i + 1]?.tag === 'SYM')));
export const YES_NO = /^\W*(?:(?:and|so|but|ok) )*(?:am|is|are|did|do|does|has|have|was|were|will)\b/i;
/** "NVDA average price this month": the market's price, not what you paid. */
export const marketAverage = (q) => q.syms.length === 1 && lows(q, 'AVGCOST').every((w) => /^(?:average|avg) price$/.test(w)) && lows(q, 'AVGCOST').length > 0 && !/\b(?:i|my|we|our|me|paid|pay|bought|buy|purchase[sd]?|cost)\b/i.test(q.text);
/** "Total return with dividends": a return, not the dividends. */
export const withDividends = (q) => /\b(with|including|plus|counting|include)\b[^?]*\b(dividends?|divs?)\b/i.test(q.text) && q.has('GAIN');

// ---- The History page, for a period ---------------------------------------------------

/**
 * Items from the History page in a period. It is read by hand, so it can be
 * older than the period asked about: what happened after it was read isn't in
 * it, and "you bought nothing" would be a guess.
 */
export function onRecord(book, time, what) {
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
export const readNote = (book, time) => {
  const end = Math.min(time.to, book.now);
  if (end - book.details.readAt <= 3600e3) return [];
  return [`Your History page was read ${new Date(book.details.readAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Anything after that isn’t counted.`];
};

/** Whether the whole History was read, back to the account's first day. */
export const fromStart = (book) => !!book.details?.income?.reachedStart;
export const sinceText = (book) => (fromStart(book) ? 'since you opened your account' : `since ${day(book.activitySince ?? book.now)}`);
/** Everything on the History page: what "ever" and a question about trades without a period mean. */
export const onAll = (book) => ({ from: calendar(book.activitySince ?? book.now, 'day')[0], to: book.now, when: sinceText(book), label: sinceText(book), ever: true, assumed: true });
export const readBack = (book) => (fromStart(book) ? 'which I read back to the start' : `which I read back to ${day(book.activitySince)}`);

/** The period a question about past money is for: { from, to, when, ever?, assumed? }. */
export function periodOf(q, book) {
  if (q.time) return { ...q.time, when: periodText(q.time) };
  const since = book.activitySince;
  if (forever(q) && since != null) return { ...onAll(book), assumed: false };
  const [jan1] = calendar(book.now, 'year');
  if (since != null && since > jan1 && daysApart(jan1, since) > 0) return onAll(book);
  return { from: jan1, to: book.now, when: 'this year', label: 'this year', assumed: true };
}
const reachNote = (book) => (fromStart(book) ? 'Your History page was read back to the day you opened your account.' : `Your History page was read back to ${day(book.activitySince)}. Anything before that isn’t counted.`);
export const periodNotes = (book, time) => [...(time.ever ? [reachNote(book)] : time.assumed ? ['You didn’t say a period, so this is since January 1.'] : []), ...readNote(book, time)];

/**
 * The whole months in a period, to average over: "the last 3 months" is three,
 * and a month that isn't finished is left out. { n, from, to, left? } or null.
 */
export function wholeMonths(time, now) {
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
export const monthName = (t, long = false) => new Date(t).toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: 'numeric' });
/** Amounts by calendar month, oldest first, including months with none. */
export function byMonth(items, time, now) {
  const rows = [];
  const end = Math.min(time.to, now);
  for (let t = calendar(time.from, 'month')[0]; t <= end; t = shift(t, 1, 'month')) {
    const [a, b] = calendar(t, 'month');
    const cut = [time.from > a && daysApart(a, time.from) > 0 ? `from ${day(time.from)}` : null, b > end ? 'so far' : null].filter(Boolean).join(', ');
    rows.push({ month: monthName(t), cut, total: sum(items.filter((i) => i.date >= a && i.date <= b)) });
  }
  return rows;
}

export const kindOf = (book, sym) => book.held(sym)?.kind ?? book.records.flatMap((r) => r.positions).find((p) => p.symbol === sym)?.kind ?? (KNOWN_ETFS.has(sym) ? 'etf' : null);
/** Items of one group. Declines when something can't be placed: the total would be short without a word. */
export function ofGroup(items, group, book) {
  if (!group) return items;
  const lost = items.filter((i) => !i.symbol || !kindOf(book, i.symbol));
  if (lost.length) throw new Decline('not-in-data', `I can’t tell whether ${joinAnd([...new Set(lost.map(nameOf))])} is a stock or a fund, so I can’t split that by type.`);
  return items.filter((i) => kindOf(book, i.symbol) === KIND[group]);
}
export const groupName = (g) => ({ Stocks: 'individual stocks', ETFs: 'ETFs', Crypto: 'crypto' })[g];

/**
 * How each kind of money is said. said(amount): "You received $5.00 in dividends".
 * none: "You received no dividends". one/many: what a single one is called.
 */
export const FLOWS = {
  dividend: { what: 'dividends', label: 'Dividends received', one: 'dividend payment', said: (m, sym) => (sym ? `${sym} paid you ${m} in dividends` : `You received ${m} in dividends`), none: (sym) => (sym ? `${sym} paid you no dividends` : 'You received no dividends') },
  deposit: { what: 'deposits', label: 'Deposits', one: 'deposit', said: (m) => `You deposited ${m}`, none: () => 'You deposited nothing' },
  withdrawal: { what: 'withdrawals', label: 'Withdrawals', one: 'withdrawal', said: (m) => `You withdrew ${m}`, none: () => 'You withdrew nothing' },
  interest: { what: 'interest', label: 'Interest', one: 'interest payment', said: (m) => `You earned ${m} in interest`, none: () => 'You earned no interest' },
  lending: { what: 'stock-lending income', label: 'Lending income', one: 'lending payment', said: (m) => `You earned ${m} from stock lending`, none: () => 'You earned nothing from stock lending' },
};
export const itemLine = (kind) => (i) => `${day(i.date)} ${kind === 'dividend' || kind === 'lending' ? `${nameOf(i)} ` : ''}${money(i.amount)}`;

export const tradeText = (t) => `${t.kind === 'buy' ? 'bought' : 'sold'} ${t.shares != null ? `${qty(t.shares)} ` : ''}${nameOf(t)}${t.price != null ? ` at ${money(t.price)}` : ''} for ${money(t.amount)}`;

export const SAYS = { buy: tradeText, sell: tradeText, deposit: (i) => `deposited ${money(i.amount)}`, withdrawal: (i) => `withdrew ${money(i.amount)}`, dividend: (i) => `dividend from ${nameOf(i)} ${money(i.amount)}`, interest: (i) => `interest ${money(i.amount)}`, lending: (i) => `stock lending ${money(i.amount)}` };
export const saysOf = (i) => `${day(i.date)} ${SAYS[i.kind]?.(i) ?? `${i.kind ?? 'other'} ${money(i.amount)}`}`;

const isIncome = (a) => ['dividend', 'interest', 'lending'].includes(a.kind);
/** "Income" is dividends, interest and lending; "dividends" and "paid me" are only dividends. */
const wide = (q) => q.has('INCOME') && !q.has('DIVIDEND');
export const incomeWord = (q) => (wide(q) ? 'income' : 'dividends');
export const incomeIn = (q, book, time) => onRecord(book, time, `your ${incomeWord(q)} ${time.when}`).filter((a) => (wide(q) ? isIncome(a) : a.kind === 'dividend'));
export const pastBase = (book, time) => ({ notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed });
