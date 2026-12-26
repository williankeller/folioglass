// Ask's calculations about dividends: who pays, what is pending or expected, how
// often, and how they change. Pure functions; see calculator.js.

import { dividendCalendar, frequencyOf } from './dividends.js';
import { calendar, shift } from './calc-time.js';
import {
  money, pct, spct, joinAnd, plural, usd, per, num, date, day, needHome, needDetails, heldOrSay, notHeld, Decline, periodText, daysApart, r2,
  DAY_MS as DAY,
} from './calc-kit.js';
import {
  sum, list, newest, nameOf, lows, cap, historySource, forever, YES_NO, onRecord, readNote, onAll, periodOf, periodNotes, monthName, ofGroup, groupName,
  itemLine, incomeWord, incomeIn, pastBase,
} from './calc-ledger.js';
import { dividendsOf } from './calc-flows.js';

// ---- Who pays --------------------------------------------------------------------------

/** "Biggest dividend" alone could be one payment or the holding that paid most: the answer says both. */
export const bareBiggest = (q) => !q.has('WHICH', 'HOLDINGS', 'GROUP', 'COMPANY', 'RECEIVED', 'COST');

/** Dividends added up per holding: the most, the least, or the whole list. */
export function payers(q, book) {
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
export const onePayment = (q) => /\b(payment|payout|check|deposit)s?\b/i.test(q.text) || /\bsingle\b(?! (?:stock|holding|company|payer))/i.test(q.text);

// ---- Dividends to come -------------------------------------------------------------------

export const entryLine = (e) => `${day(e.date)} ${nameOf(e)} ${money(e.amount)} (${e.status})`;
const ESTIMATE = 'Estimated payments repeat each holding’s last dividend on its usual schedule. Companies can change them.';

/** What is expected from now to `to`. Only for holdings you still have. */
function calendarFor(book, to) {
  const d = needDetails(book, 'your dividends');
  needHome(book);
  const mine = Object.fromEntries(Object.entries(d.holdings).filter(([s]) => book.held(s)));
  const start = calendar(book.now, 'day')[0];
  const days = Math.max(1, Math.ceil((to - book.now) / DAY));
  const entries = dividendCalendar(mine, d.income?.pending ?? [], book.now, days).entries.map((e) => ({ ...e, symbol: e.symbol ?? book.symbols.find((s) => book.names[s] && [book.names[s].raw, book.names[s].clean].some((n) => n.toLowerCase() === String(e.name).toLowerCase())) ?? null }));
  const all = entries.filter((e) => e.date >= start && e.date <= to);
  // A year holds four payments of a quarterly payer, also when a confirmed one is off its usual schedule.
  const drop = new Set();
  if (days >= 300) for (const s of new Set(all.map((e) => e.symbol))) {
    const mineOf = all.filter((e) => e.symbol === s);
    const freq = frequencyOf((d.holdings[s]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => x.date));
    const over = freq ? mineOf.length - Math.max(1, Math.round(days / freq.days)) : 0;
    if (over > 0) mineOf.filter((e) => e.status !== 'confirmed').slice(-over).forEach((e) => drop.add(e));
  }
  return all.filter((e) => !drop.has(e));
}
/**
 * Pay dates that Robinhood's holding pages give and the dividend calendar
 * doesn't use: it repeats past payments (dividends.js), and Ask goes by it. Where
 * the two differ by more than a few days, for a time that is asked about, the
 * page's date is said too. Returns { text, notes, values }, empty when they agree.
 */
export function pageDates(book, from, to, sym = null) {
  const none = { text: '', notes: [], values: [] };
  if (!book.details) return none;
  const start = calendar(book.now, 'day')[0];
  const all = calendarFor(book, shift(book.now, 366, 'day'));
  const rows = [];
  for (const s of sym ? [sym] : book.symbols) {
    const pay = book.holdings[s]?.payDate; if (!pay || pay < start || !book.held(s)) continue;
    const mine = all.filter((e) => e.symbol === s);
    if (mine.some((e) => daysApart(Math.min(e.date, pay), Math.max(e.date, pay)) <= 10)) continue;
    // Asked about: the page's date is in that time, or an estimate is that the page puts later.
    const early = mine.find((e) => e.status !== 'confirmed' && e.date >= from && e.date <= to && e.date < pay);
    if (pay >= from && pay <= to || early) rows.push({ s, pay, early });
  }
  if (!rows.length) return none;
  const [one] = rows; const many = rows.length > 1;
  return {
    text: ` ${many ? 'Robinhood’s pages of some holdings give other pay dates' : `Robinhood’s page of ${one.s} gives another pay date`}: ${joinAnd(rows.sort((a, b) => a.pay - b.pay).map((r) => `${many ? `${r.s} ` : ''}${day(r.pay)}${r.early ? ` (not ${day(r.early.date)})` : ''}`))}.`,
    notes: ['The dates on the pages show when, not how much, so the amounts here don’t count them. The dividend calendar in Folioglass goes by past payments and shows an estimate.'],
    values: rows.map((r) => date(`${r.s} pay date`, r.pay)),
  };
}
/** Holdings whose next dividends can't be worked out: { unread, short }. short: they pay, but too few payments were read to know when. */
function blind(book, sym = null) {
  const syms = sym ? [sym] : book.symbols;
  const unread = syms.filter((s) => !book.holdings[s] && book.held(s).kind !== 'crypto');
  const short = syms.filter((s) => { const h = book.holdings[s]; return h?.dividendYield > 0 && !frequencyOf((h.dividends ?? []).filter((x) => x.status === 'done').map((x) => x.date)); });
  return { unread, short };
}
export const yearly = (book, s) => ((book.held(s)?.value ?? 0) * (book.holdings[s]?.dividendYield ?? 0)) / 100;
function needSchedule(book, sym = null) {
  const { unread, short } = blind(book, sym);
  if (unread.length) throw new Decline('missing', `I haven’t read the dividends of ${joinAnd(unread)} yet, so a forecast would leave ${unread.length > 1 ? 'them' : 'it'} out.`, { need: { details: true } });
  const total = book.symbols.reduce((n, s) => n + yearly(book, s), 0);
  if (short.length && (sym || short.reduce((n, s) => n + yearly(book, s), 0) > total * 0.05)) throw new Decline('not-in-data', `I haven’t seen enough past dividends from ${joinAnd(short)} to tell when ${short.length > 1 ? 'they pay' : 'it pays'} next.`);
  if (book.now - book.details.readAt > 14 * DAY) throw new Decline('missing', `I last read your dividends on ${day(book.details.readAt)}, too long ago to say what’s coming.`, { need: { details: true } });
  return short.length ? [`${joinAnd(short)} isn’t in this: I haven’t seen enough of ${short.length > 1 ? 'their' : 'its'} past dividends.`] : [];
}
/** What's still expected in a period that has begun, or null when it can't be worked out. */
export function remaining(book, sym, to) {
  try { needSchedule(book, sym); } catch (e) { if (e instanceof Decline) return null; throw e; }
  const entries = calendarFor(book, to).filter((e) => !sym || e.symbol === sym);
  return { entries, total: sum(entries) };
}

export function expected(q, book) {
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
  const count = q.has('HOWMANY') && entries.length ? `${plural(entries.length, 'payment')}: ` : '';
  const split = !total ? '' : !conf ? ', an estimate' : r2(conf) === total ? ', confirmed by Robinhood' : `: ${money(conf)} confirmed and ${money(total - conf)} estimated`;
  const values = [...(count ? [num('Payments', entries.length)] : []), usd('Expected', total), usd('Confirmed', conf), usd('Estimated', total - conf)];
  const steps = [...list(entries, entryLine), `Added up: ${money(total)}`];
  const page = pageDates(book, Math.max(from, calendar(book.now, 'day')[0]), to, sym);
  values.push(...page.values);
  const base = { notes: [...page.notes, ...(total > conf ? [ESTIMATE] : []), ...gaps, ...(t ? [] : ['You didn’t say a period, so this is the next 90 days, as on Snapshot.'])], source: `Each holding’s dividend history, read ${day(book.details.readAt)}` };
  // "This year" holds both what came and what is to come.
  if (t && !t.future && !t.today) {
    const when = periodText(t);
    let got;
    try { got = sum(sym ? dividendsOf(sym, book, { ...t, when }) : onRecord(book, t, `your dividends ${when}`).filter((a) => a.kind === 'dividend')); } catch (e) { if (!(e instanceof Decline)) throw e; }
    const left = lows(q, 'EXPECTED').some((w) => /to come|upcoming|coming|on the way|pending/.test(w)) || /\b(left|more|rest|remaining)\b/i.test(q.text);
    if (got == null) return { headline: `About ${money(total)} more in dividends${sym ? ` from ${sym}` : ''} is expected ${when}, by ${day(to)}${split}. I can’t say what you already received ${when}.`, values, steps, ...base };
    values.push(usd('Already received', got), ...(conf && r2(conf) !== total ? [usd('Received and confirmed', got + conf)] : []), usd(`In all ${when}`, got + total));
    steps.push(`Already received: ${money(got)}`, `${money(got)} + ${money(total)} = ${money(got + total)}`);
    return { headline: !total ? `I don’t see any more dividends${sym ? ` from ${sym}` : ''} coming ${when}. You ${got ? `already received ${money(got)}` : 'haven’t received any yet'}.${page.text}` : left ? `${count}${count ? 'about' : 'About'} ${money(total)} in dividends${sym ? ` from ${sym}` : ''} is still to come ${when}${split}.${page.text} You’ve already received ${money(got)}.`
      : `${sym ? `${sym} should pay you` : 'You should get'} about ${money(got + total)} in dividends ${when}: ${money(got)} already received${conf && r2(conf) !== total ? `, ${money(conf)} confirmed (${money(got + conf)} so far) and about ${money(total - conf)} estimated` : ` and about ${money(total)} still to come`} by ${day(to)}.${page.text}`, values, steps, ...base };
  }
  const when = t ? periodText(t) : 'in the next 90 days';
  if (!entries.length) return { headline: `I don’t see any dividends${sym ? ` from ${sym}` : ''} coming ${when}.${page.text}`, values, steps: [], ...base };
  return { headline: `${count}${sym ? `${sym} should pay you` : count ? 'you can expect' : 'You can expect'} about ${money(total)} in dividends ${when}${split}.${page.text}`, values, steps, ...base };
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
  if (n > 1) { const page = pageDates(book, calendar(book.now, 'day')[0], all[n - 1].date, sym); return { headline: `Your next ${n} dividends${sym ? ` from ${sym}` : ''}: ${all.slice(0, n).map((e) => `${nameOf(e)} ${money(e.amount)} on ${e.status === 'confirmed' ? '' : 'about '}${day(e.date)}`).join('; ')}.${page.text}`, values: [...all.slice(0, n).map((e) => usd(nameOf(e), e.amount)), ...page.values], steps: all.slice(0, n).map(entryLine), notes: [ESTIMATE, ...page.notes, ...gaps] }; }
  const [e] = all;
  // Of one holding, its own page's date; of all, those that come before or instead of this one.
  const page = pageDates(book, calendar(book.now, 'day')[0], sym ? Infinity : Math.max(e.date, book.now + 14 * DAY), sym);
  const sure = !sym && e.status !== 'confirmed' ? all.find((x) => x.status === 'confirmed' && x.date - e.date < 14 * 86400e3) : null;
  return {
    headline: `${sym ? `${sym}’s next dividend` : 'Your next dividend'} is ${sym ? '' : `from ${nameOf(e)}: `}${money(e.amount)}, ${e.status === 'confirmed' ? `due ${day(e.date)} (confirmed by Robinhood)` : `expected around ${day(e.date)} (an estimate)`}.${sure ? ` The next one Robinhood has confirmed is ${nameOf(sure)}’s ${money(sure.amount)}, due ${day(sure.date)}.` : ''}${page.text}`,
    values: [usd('Next dividend', e.amount), date('Next dividend', e.date), ...page.values], steps: [entryLine(e)], notes: [...page.notes, ...(e.status === 'confirmed' ? [] : [ESTIMATE]), ...gaps],
  };
}

// ---- Whether a dividend came, and which are on the way -------------------------------------

/** What Robinhood lists as pending, soonest first. Only for holdings you still have or can't name. */
const pendingOf = (book, sym) => calendarFor(book, shift(book.now, 366, 'day')).filter((e) => e.status === 'confirmed' && (!sym || e.symbol === sym));
/** Every dividend a holding has paid you, newest first: its own page often reaches further back than the History page. */
export const everPaid = (book, sym) => {
  const own = (book.holdings[sym]?.dividends ?? []).filter((x) => x.status === 'done').map((x) => ({ ...x, symbol: sym, kind: 'dividend' }));
  const listed = (book.activity ?? []).filter((a) => a.status === 'done' && a.kind === 'dividend' && a.symbol === sym);
  return (own.length >= listed.length ? own : listed).sort(newest);
};

/** "Have I received the KO dividend yet", "is it still pending", "has Disney paid": what came last, and what is on the way. */
export function dividendStatus(q, book) {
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
  try { const e = calendarFor(book, shift(book.now, 366, 'day')).find((x) => !sym || x.symbol === sym); if (e) next = ` The next is expected around ${day(e.date)}, an estimate.${sym ? pageDates(book, calendar(book.now, 'day')[0], Infinity, sym).text : ''}`; } catch (e) { if (!(e instanceof Decline)) throw e; }
  return { ...base, headline: `${q.has('PENDING') ? `Nothing${sym ? ` from ${sym}` : ''} is pending. ` : ''}${came}${next}${total}` };
}

/** The dividends Robinhood lists as pending, not the ones only expected. */
export function pendingList(q, book) {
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
export function howOften(q, book) {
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

/** Kinds of money on the History page a question can name: [tag, kind, name, how it's said, 1 in or -1 out or 0 for what only changes hands]. */
export const KINDS = [['DEPOSIT', 'deposit', 'deposits', 1], ['WITHDRAW', 'withdrawal', 'withdrawals', -1], ['DIVIDEND', 'dividend', 'dividends', 1], ['INTEREST', 'interest', 'interest', 1], ['LENDING', 'lending', 'stock lending', 1], ['BUY', 'buy', 'buys', 0], ['SELL', 'sell', 'sales', 0]];
/** "Dividends and deposits this month", "interest and dividends together": the kinds named, each and added up. */
export function incomeKinds(q, book) {
  needDetails(book, 'your income');
  const time = periodOf(q, book);
  const items = onRecord(book, time, `your income ${time.when}`);
  const rows = KINDS.filter(([t]) => q.has(t)).map(([tag, k, name, sign]) => ({ tag, name, sign, items: items.filter((a) => a.kind === k) }));
  if (q.has('MORE', 'LESS', 'OVER', 'UNDER', 'THAN', 'DIFF') || rows.some((r) => ['deposits', 'withdrawals', 'buys', 'sales'].includes(r.name))) return moneyKinds(q, book, time, rows);
  const total = sum(rows.flatMap((r) => r.items));
  return { headline: `You received ${joinAnd(rows.map((r) => `${money(sum(r.items))} in ${r.name}`))} ${time.when}: ${money(total)} together.`, values: [usd('Together', total), ...rows.map((r) => usd(cap(r.name), sum(r.items)))], steps: [...rows.map((r) => `${cap(r.name)}: ${plural(r.items.length, 'payment')}, ${money(sum(r.items))}`), `Added up: ${money(total)}`], ...pastBase(book, time) };
}

/** The same with deposits, withdrawals or trades among them: added up only when they all came in. */
function moneyKinds(q, book, time, rows) {
  const each = rows.map((r) => ({ ...r, v: sum(r.items) })).sort((a, b) => q.tokens.findIndex((t) => t.tag === a.tag) - q.tokens.findIndex((t) => t.tag === b.tag));
  const said = joinAnd(each.map((r) => `${money(r.v)} ${r.sign > 0 && r.name !== 'deposits' ? `in ${r.name}` : `of ${r.name}`}`));
  const total = sum(each.map((r) => ({ amount: r.v })));
  const allIn = each.every((r) => r.sign > 0);
  const [a, b] = each;
  const more = each.length === 2 && q.has('MORE', 'LESS', 'OVER', 'UNDER', 'THAN', 'DIFF');
  const yes = more && YES_NO.test(q.text) && q.has('MORE', 'LESS', 'OVER', 'UNDER') ? ((a.v - b.v) * (q.has('MORE', 'OVER') ? 1 : -1) > 0 ? 'Yes. ' : 'No. ') : '';
  const or = /\bor\b/i.test(q.text) ? '' : yes;
  return { headline: `${or}${cap(time.when)}: ${said}.${more ? ` ${cap(a.v >= b.v ? a.name : b.name)} ${/s$/.test(a.v >= b.v ? a.name : b.name) ? 'were' : 'was'} ${money(Math.abs(a.v - b.v))} more.` : allIn ? ` That’s ${money(total)} together.` : ''}`, values: [...(allIn ? [usd('Together', total)] : []), ...each.map((r) => usd(cap(r.name), r.v)), ...(more ? [usd('Difference', a.v - b.v)] : [])], steps: each.map((r) => `${cap(r.name)}: ${r.items.length}, ${money(r.v)}`), ...pastBase(book, time) };
}

/** The items of one ticker or one group. */
function itemsOf(x, items, book) {
  if (typeof x === 'string') return ofGroup(items.filter((i) => i.symbol), x, book);
  if (!heldOrSay(book, x) && !book.activity?.some((a) => a.symbol === x.symbol)) throw new Decline('not-in-data', `You don’t hold any ${x.symbol}, and it isn’t in your History.`);
  return items.filter((i) => i.symbol === x.symbol);
}
export const named = (q) => [...q.syms, ...new Set(q.groups)];
export const nameFor = (x) => (typeof x === 'string' ? `your ${groupName(x)}` : x.symbol);

/** "What percent of my dividends comes from O", "my income without O", "dividends from ETFs vs stocks". */
export function incomeParts(q, book) {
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

export const unitOf = (q) => lows(q, 'PERIODS')[0].replace(/s$/, '').replace('yr', 'year');
/** The calendar month (or week, quarter, year) that paid the most or least. */
export function bestIncomeMonth(q, book) {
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
export function dividendTrend(q, book) {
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

/** "What will I have received by the end of December": what came this year, and what is expected by then. */
export function receivedBy(q, book) {
  const to = q.time.calendarTo ?? q.time.to;
  const time = { from: calendar(book.now, 'year')[0], to: book.now, when: 'this year' };
  const got = sum(onRecord(book, time, 'your dividends this year').filter((a) => a.kind === 'dividend'));
  const gaps = needSchedule(book);
  if (to - book.now > 385 * DAY) throw new Decline('unclear', 'I can only estimate dividends up to a year ahead.');
  const more = calendarFor(book, to);
  const v = sum(more);
  return { headline: `By ${day(to)} you should have received about ${money(got + v)} in dividends since January 1${new Date(to).getFullYear() > new Date(book.now).getFullYear() ? ` ${new Date(book.now).getFullYear()}` : ''}: ${money(got)} so far and about ${money(v)} still to come.`, values: [usd('By then', got + v), usd('So far', got), usd('Still to come', v)], steps: [...more.map(entryLine), `${money(got)} + ${money(v)} = ${money(got + v)}`], notes: [ESTIMATE, ...gaps], source: historySource(book) };
}
