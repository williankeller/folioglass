// Shared pieces for Ask's calculations: how a calculation is declared, how it
// declines, formatting, and the period arithmetic over saved snapshots.
// Pure functions, no browser APIs.

import { fmtMoney, fmtPct } from './portfolio.js';
import { compare, pickBaseline, toRecord } from './history.js';
import { dateLabel, shift, DAY_MS } from './calc-time.js';

/** To the cent, half a cent away from zero, so a gain and a loss of the same size read the same. */
export const r2 = (x) => (Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-7)) / 100 + 0;
export const money = (n) => fmtMoney(r2(n));
export const signed = (n) => `${r2(n) > 0 ? '+' : ''}${fmtMoney(r2(n))}`;
export const pct = (n, digits = 1) => fmtPct(n, false, digits);
export const spct = (n, digits = 1) => fmtPct(n, true, digits);
export const upDown = (n) => (r2(n) < 0 ? 'down' : 'up');
export const qty = (n) => Number(n.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 });
export const joinAnd = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
export const plural = (n, one, many = `${one}s`) => `${qty(n)} ${n === 1 ? one : many}`;
export const day = dateLabel;
export { fmtMoney, fmtPct, DAY_MS };

/**
 * Why there is no answer. code: 'missing' (the data hasn't been read: `need`
 * says what to read), 'not-in-data', 'unclear', 'advice', 'unknown-words'.
 */
export class Decline extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

export const needHome = (book) => {
  if (!book.analysis) throw new Decline('missing', 'I haven’t read your Robinhood home page yet, so there are no numbers to work from.', { need: { home: true } });
  return book.analysis;
};
export const needReturns = (book, sym = null) => {
  needHome(book);
  if (sym && book.staleReturn(sym)) throw new Decline('missing', book.staleReturn(sym), { need: { details: true } });
  if (!book.returns?.rows.length && !book.symbols.some((s) => book.staleReturn(s))) throw new Decline('missing', 'This needs what you paid for each holding, which I haven’t read yet.', { need: { details: true } });
  if (sym && !book.returnOf(sym)) throw new Decline('missing', `I haven’t read what you paid for ${sym} yet.`, { need: { details: true } });
  return book.returns;
};
/** The returns of every holding, only when every holding was read as it is now (a partial total would look complete). */
export const needAllReturns = (book) => {
  const r = needReturns(book);
  const missing = book.symbols.filter((s) => !book.returnOf(s));
  const stale = missing.find((s) => book.staleReturn(s));
  if (stale) throw new Decline('missing', book.staleReturn(stale), { need: { details: true } });
  if (missing.length) throw new Decline('missing', `I’m missing what you paid for ${joinAnd(missing)}, so a total would be wrong.`, { need: { details: true } });
  return r;
};
export const needDetails = (book, what) => {
  needHome(book);
  if (!book.details) throw new Decline('missing', `This needs ${what}, which I haven’t read yet.`, { need: { details: true } });
  return book.details;
};
/**
 * History items from the account's History page, complete from `from` (null: no
 * need) to `to`. The page is only complete up to the day it was read, so a
 * period that runs past that day needs a new read.
 */
export const needActivity = (book, from, what, to = book.now) => {
  needDetails(book, 'your History page');
  if (!book.activity) throw new Decline('missing', 'This needs your History page, which I haven’t read in full yet.', { need: { details: true } });
  if (startOf(Math.min(to, book.now)) > startOf(book.details.readAt)) {
    throw new Decline('missing', `I last read your History page on ${day(book.details.readAt)}, so anything since then would be missing.`, { need: { details: true } });
  }
  if (from != null && (book.activitySince == null || startOf(book.activitySince) > from)) {
    throw new Decline('not-in-data', `Your History page was only read back to ${book.activitySince ? day(book.activitySince) : 'an unknown date'}, so ${what} would be incomplete.`);
  }
  return book.activity.filter((a) => a.status === 'done');
};
const startOf = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

/**
 * The holding, or null if it isn't held. sym: a ticker, or the question's token.
 * With the token, "bitcoin" is the coin even when a stock or fund is also BTC.
 */
export const heldOrSay = (book, sym) => {
  needHome(book);
  const symbol = sym?.symbol ?? sym;
  const all = book.heldAll(symbol);
  if (all.length < 2) return all[0] ?? null;
  const coin = sym?.symbol && sym.low && sym.low !== symbol.toLowerCase() && sym.low !== `$${symbol.toLowerCase()}` ? all.find((p) => p.kind === 'crypto') : null;
  if (coin) return coin;
  throw new Decline('unclear', `You hold a coin and a ${all.some((p) => p.kind === 'etf') ? 'fund' : 'stock'} that are both ${symbol}. For the coin, write its name.`);
};
/** For answers about the whole account: only when holdings plus cash are all of it. */
export const needWhole = (book) => {
  const a = needHome(book);
  if (a.state === 'margin' || a.state === 'no-cash') return a.cash; // declines, saying why
  if (a.state === 'uncovered') throw new Decline('not-in-data', `Your holdings and cash come to ${money(a.total - a.unread)}, but Robinhood shows ${money(a.total)}. ${money(a.unread)} is in something I couldn’t read (options, for example), so this would be wrong.`);
  return a;
};
/** What to add to an answer about "your holdings" when some of the account wasn't read. */
export const unreadNote = (a) => (a.unread > 0 ? [`${money(a.unread)} of your account is in something I couldn’t read on the home page (options, for example), so it isn’t counted here.`] : []);
export const notHeld = (sym) => ({ headline: `You don’t hold any ${sym}.`, values: [{ label: `${sym} value`, v: 0, unit: 'usd' }], steps: [`${sym} isn’t among the holdings on your Robinhood home page.`] });

/** Average cost of a holding, in dollars per share. */
export const costOf = (book, sym) => {
  needReturns(book, sym);
  const r = book.returnOf(sym);
  if (r.averageCost == null || r.shares == null) throw new Decline('missing', `Robinhood’s page didn’t show your average cost for ${sym}.`, { need: { details: true } });
  return r;
};

export const usd = (label, v) => ({ label, v: r2(v), unit: 'usd' });
export const per = (label, v) => ({ label, v, unit: 'pct' });
export const num = (label, v) => ({ label, v, unit: 'count' });
export const date = (label, v) => ({ label, v, unit: 'date' });

/** Two answers to one question, for two periods: both, and the difference of what they measure. Null when they don't measure the same. */
export function compareTwo([a, b], q, text) {
  const main = (r) => (q.has('TRADE') && r.values.find((v) => /^(Trades|Transactions)$/.test(v.label))) || (q.has('GAIN', 'LOSS') && r.values.find((v) => v.label === 'From price moves' && v.unit === 'usd')) || r.values[0];
  const [x, y] = [main(a), main(b)];
  if (!x || !y || x.unit !== y.unit || (x.label !== y.label && a.id === b.id) || !['usd', 'pct', 'count'].includes(x.unit)) return null;
  const down = q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE');
  const gap = r2(x.v) - r2(y.v);
  const show = (v) => (x.unit === 'usd' ? money(v) : x.unit === 'pct' ? pct(v) : qty(v));
  const dir = q.has('MORE') === q.has('LESS') ? 0 : (q.has('MORE') ? 1 : -1) * (down ? -1 : 1);
  const lead = dir && /^\W*(?:am|is|are|was|were|do|does|did|have|has|had)\b/i.test(text) ? (Math.sign(r2(gap)) === dir ? 'Yes. ' : 'No. ') : '';
  const end = r2(gap) === 0 ? 'The two are the same.' : x.unit === 'count' ? `That’s ${qty(Math.abs(gap))} ${gap > 0 ? 'more' : 'fewer'} the first time.` : `The first is ${show(Math.abs(gap))} ${gap > 0 ? 'higher' : 'lower'}.`;
  return { headline: `${lead}${a.headline.replace(/^(Yes|No)\. /, '')} ${b.headline.replace(/^(Yes|No)\. /, '')} ${end}`, values: [{ label: 'Difference', v: gap, unit: x.unit }, ...a.values, ...b.values] };
}

// ---- Periods in a sentence ----------------------------------------------------------

/** A period as it reads after a verb: "you received $5 last week / in the last 3 months / from Oct 1, 2026 to Nov 15, 2026". */
export function periodText(time) {
  const { label } = time;
  if (/^(today|yesterday|tomorrow|this |last |next |since |before |after |by )| ago$/.test(label)) return label;
  if (/ to /.test(label)) return `from ${label}`;
  if (/^the /.test(label)) return `in ${label}`;
  return `${time.kind === 'point' ? 'on' : 'in'} ${label}`;
}
/**
 * The same for a change: "a week ago" is where it starts, not when it happened.
 * The day beside it is that of the snapshot it really starts from (see datedBack).
 */
export const changeText = (time) => {
  const text = time.ago ? `since ${time.label}` : periodText(time);
  return time.startsOn ? `${text} (${/^since/.test(text) ? '' : 'since '}${time.startsOn})` : text;
};

// ---- Periods over saved snapshots ---------------------------------------------------

const latestRecord = (book) => (book.snap ? toRecord(book.snap) : book.records.at(-1) ?? null);
const midnight = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const daysApart = (a, b) => Math.round((midnight(b) - midnight(a)) / DAY_MS);

/**
 * Where a period counted back from now starts ("the last 7 days", "30 days ago"):
 * the snapshot Snapshot, the digest and the bridge compare with, picked by the
 * same pickBaseline(), so the figures can't differ. A month or longer goes back
 * by the calendar to the same time of day. Null for any other period.
 * { target, record?, gapMs? }: no record when the history doesn't reach that far.
 */
export function countedBack(book, time) {
  const { n, unit } = time.back ?? (time.rolling ? time : {});
  const cur = book.snap?.readAt ?? book.records.at(-1)?.readAt;
  if (!n || !unit || cur == null) return null;
  const days = { day: 1, week: 7 }[unit];
  const ms = days ? n * days * DAY_MS : cur - shift(cur, -n, unit);
  return { target: cur - ms, ...(pickBaseline(book.records, cur, ms) ?? {}) };
}
/** The same period, with the day it really starts on. */
export function datedBack(book, time) {
  const base = countedBack(book, time)?.record;
  if (!base) return time;
  const s = day(base.readAt);
  return { ...time, startsOn: new Date(base.readAt).getFullYear() === new Date(book.now).getFullYear() ? s.replace(/, \d{4}$/, '') : s };
}

/**
 * The two snapshots that bracket a period: the last one saved at or before its
 * start, and the last one at or before its end (or now). Declines if the saved
 * history doesn't reach that far, or the nearest snapshot is too far away.
 * `off`: whole days between the period's start and the snapshot used for it.
 */
export function bracket(book, time) {
  needHome(book);
  const cur = latestRecord(book);
  const all = book.records.filter((r) => r.readAt < cur.readAt).concat(cur);
  // "Last 7 days" and "a week ago" are exactly 7 x 24 hours back, as on Snapshot. Calendar periods start at midnight.
  const back = countedBack(book, time);
  // "Since Nov 30" starts from the value saved on Nov 30, the same as "Nov 30 vs now".
  const from = !back && sinceADay(time) ? midnight(time.from) + DAY_MS + 3 * 3600e3 : null;
  const target = back ? back.target : from != null ? new Date(midnight(from)).getTime() - 1 : time.from;
  const at = (t) => { let best = null; for (const r of all) if (r.readAt <= t) best = r; return best; };
  const base = back ? back.record ?? null : at(target);
  const end = time.to >= cur.readAt ? cur : at(time.to);
  if (!base || !end) {
    const first = all[0];
    throw new Decline('not-in-data', `My saved snapshots only start ${day(first.readAt)}, so I can’t compare with ${day(from != null ? time.from : target)}. I can answer for any time from then on, and I save one each time you open Folioglass.`, { historyStart: first.readAt });
  }
  const until = Math.min(time.to, cur.readAt);
  // A calendar period starts from the evening before, so that day is the one wanted.
  const off = back ? Math.floor(back.gapMs / DAY_MS) : daysApart(base.readAt, target) - (from != null ? 0 : 1);
  const offEnd = daysApart(end.readAt, until);
  const length = (until - target) / DAY_MS;
  const slack = length < 3 ? 0 : Math.min(5, Math.max(1, Math.floor(length * 0.1))); // said in a note when it's used
  const tooFar = (r, t) => { throw new Decline('not-in-data', `The closest snapshot I saved to ${day(t)} is from ${day(r.readAt)}, too far off to give you a reliable number.`); };
  if (off > slack) tooFar(base, target);
  if (offEnd > slack) tooFar(end, until);
  if (base === end) throw new Decline('not-in-data', `I only have one snapshot for ${time.label}, so there’s nothing to compare it with.`);
  return { base, end, now: end === cur, off, offEnd };
}

/**
 * Whether a period is "since <a day>", and not since the start of a month, some
 * days ago or something on record. "From one day to another" is one as well: from
 * the value of the first day, as someone would find who looks both up.
 */
export const sinceADay = (time) => !!time.days || !!time.since && !time.rolling && !time.unit && !time.whole && !time.event && !time.close && /^since [A-Z]/.test(time.label);
/** Which day's saved value a "since <day>" starts from. */
export const startsFrom = (base, time) => (daysApart(base.readAt, time.from) > 0 ? `I saved nothing on ${day(time.from)}, so this starts from the last value before it, saved on ${day(base.readAt)}.` : `This starts from the last value I saved on ${day(base.readAt)}.`);

/** Whether a snapshot's holdings and cash add up to the account value Robinhood showed (they don't with margin or unread rows). */
export function addsUp(record) {
  if (record.cash == null) return false;
  if (record.accountValue == null) return true;
  const sum = record.positions.reduce((n, p) => n + p.quantity * p.price, 0) + record.cash;
  return record.cash >= 0 && Math.abs(sum - record.accountValue) <= Math.max(1, record.accountValue * 0.01);
}

/** The snapshot saved on one day, the last of it, or a decline that names the closest days. */
export function recordOn(book, t) {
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
/** For an answer that sets then against now: the snapshot a change since then starts from, so the two can't differ. Any other day is the day itself. */
export function recordSince(book, t) {
  const back = t.kind === 'point' && !t.future ? countedBack(book, t) : null;
  return back?.record && back.gapMs < DAY_MS ? back.record : recordOn(book, t);
}
/** A saved day whose rows are all of it, or a decline: a missing row would look like a fall. */
export function wholeRecord(r) {
  if (!addsUp(r)) throw new Decline('not-in-data', `In the snapshot from ${day(r.readAt)}, the holdings and cash I read don’t add up to the account value, so parts of it would be wrong.`);
  return r;
}

/** compare() over a period, plus the return from prices alone (deposits and trades taken out). */
export function changeOver(book, time) {
  const { base, end, now, off, offEnd } = bracket(book, time);
  const c = compare(base, end, book.records);
  const notes = [];
  if (sinceADay(time)) notes.push(startsFrom(base, time));
  else if (off > 0) notes.push(`The closest snapshot I saved is from ${day(base.readAt)}, so this counts from then.`);
  // Not the calendar day someone would count to: say which value it is, and why.
  else if (countedBack(book, time) && daysApart(base.readAt, time.from) !== 0) notes.push(`This starts from the value saved on ${day(base.readAt)} at ${new Date(base.readAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}: the last one that is at least that long ago to the hour, as on Snapshot.`);
  // "Since yesterday" is from yesterday's last value here, and a full 24 hours on Snapshot.
  if (time.close && now) {
    const full = pickBaseline(book.records, end.readAt, DAY_MS)?.record;
    if (full && full.readAt !== base.readAt) notes.push(`This is from the last value saved yesterday. “Since yesterday” on Snapshot goes back a full 24 hours, to the value saved on ${day(full.readAt)} at ${new Date(full.readAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, so its figure is another one.`);
  }
  if (offEnd > 0) notes.push(`The last snapshot I saved in that time is from ${day(end.readAt)}, so this counts to then.`);
  if (now && daysApart(end.readAt, book.now) > 0) notes.push(`Your account was last read on ${day(end.readAt)}, so this is up to then.`);
  const splits = c.holdings.filter((h) => h.split);
  if (splits.length) notes.push(`${joinAnd(splits.map((h) => h.symbol))} split its shares in that time. That isn’t a gain or a loss, so I counted in today’s shares.`);
  return { ...c, base, end, now, notes, unsure: c.holdings.filter((h) => h.status === 'possible split').map((h) => h.symbol), pricePct: c.totalBefore > 0 ? (c.priceEffect / c.totalBefore) * 100 : null };
}
export const spanText = (c) => `${day(c.from)} to ${c.now ? 'now' : day(c.to)}`;
export const recordTotal = (r) => r.positions.reduce((n, p) => n + p.quantity * p.price, 0) + Math.max(0, r.cash ?? 0);

/** The chart period on Robinhood's page that matches a period in words, or null. */
export function chartPeriod(time) {
  if (!time) return null;
  if (time.rolling) return { 'day:1': '1D', 'week:1': '1W', 'day:7': '1W', 'month:1': '1M', 'day:30': '1M', 'month:3': '3M', 'day:90': '3M', 'quarter:1': '3M', 'year:1': '1Y', 'month:12': '1Y', 'year:5': '5Y' }[`${time.unit}:${time.n}`] ?? null;
  if (time.unit === 'year' && time.label.startsWith('this')) return 'YTD';
  return null;
}
