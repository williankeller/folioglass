// "Holdings that ...": one general piece for lists, sums, shares and tables of
// the holdings that fit one or two conditions, in one plain wording each:
// "which holdings are down today but up since i bought", "how much are my
// holdings that pay no dividend worth together". The matcher puts a person's
// own words into these (see calc-asked.js). Pure functions; see calculator.js.

import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, day, needHome, needDetails, Decline, r2, unreadNote, changeText, heldOrSay,
} from './calc-kit.js';
import { KIND, account } from './calc-whatif.js';
import { rowsIn } from './calc-returns.js';
import { movesIn, NAMED } from './calc-moves.js';
import { cap } from './calc-ledger.js';
import { yieldSource, HOLDS } from './calc-yield.js';
import { calendar } from './calc-time.js';

const U = '(?:@u|@n)';
/** One condition, with its values taken out as in calc-asked.js. */
const COND = '(?:'
  + '(?:up|down)(?: more than @p)? (?:since i bought|@t)'
  + '|(?:up|down) more than @p'
  + `|worth (?:less|more) than ${U}`
  + '|(?:under|over|about) @p of my account'
  + '|pay (?:a|no) dividend'
  + '|yield (?:less|more) than @p'
  + '|(?:in|outside) my top @n'
  + '|(?:do not )?report earnings(?: @t)?'
  + ')';
const BOTH = `(?:are |do )?${COND}(?: (?:and|but) (?:are |do )?${COND})?`;
const WHOM = '(?:holdings|@g)';
export const THAT = [
  // Two conditions, or one no other calculation lists.
  ['that-list', `which (?:of my )?${WHOM} (?:are |do )?${COND} (?:and|but) (?:are |do )?${COND}`],
  ['that-list', `which (?:of my )?${WHOM} (?:are )?(?:yield (?:less|more) than @p|about @p of my account|outside my top @n|do not report earnings)`],
  ['that-worth', `how much are my ${WHOM} that ${BOTH} worth(?: together)?`],
  ['that-share', `what percent of my account are my ${WHOM} that ${BOTH}`],
  ['that-gain', `how much have my ${WHOM} that ${BOTH} made(?: together)?(?: @t)?`],
  ['that-biggest', `which of my ${WHOM} that ${BOTH} is the (biggest|smallest)`, ['end']],
  ['that-table', `(?:show )?the shares average cost price and value of (?:each holding|my ${WHOM} that ${BOTH})`],
];

/** Reads the conditions in order, taking the question's values as they come: [{ says, fits(row) }]. */
function conditions(q, book) {
  const nums = [...q.nums]; const times = [...q.times];
  const amount = () => { const n = nums.shift(); if (!(n?.v > 0)) throw new Decline('unclear', 'Give me a number above zero.'); return n.v; };
  const { positions, total } = needHome(book);
  const byValue = [...positions].sort((a, b) => b.value - a.value);
  const s = q.ask.s;
  return [...s.matchAll(new RegExp(COND, 'g'))].map(([c]) => {
    let m;
    if ((m = c.match(/^(up|down)( more than @p)? ?(since i bought|@t)?$/))) {
      const up = m[1] === 'up';
      const over = m[2] ? amount() : 0;
      const by = m[2] ? `${m[1]} more than ${qty(over)}%` : m[1];
      const fits = (p) => p != null && (up ? p > over : p < -over) && r2(p) !== 0;
      if (m[3] !== '@t') { const rows = new Map(rowsIn(book).map((r) => [r.symbol, r])); return { says: `${by} since you bought`, fits: (p) => fits(gainPct(rows.get(p.symbol))), tells: (p) => { const r = rows.get(p.symbol); return `${signed(r.totalReturn)} since you bought`; } }; }
      const t = times.shift();
      const got = movesIn({ ...q, time: t, times: [t] }, book);
      const by2 = new Map(got.items.map((i) => [i.symbol, i]));
      return { says: `${by} ${t.today ? 'today' : got.when}`, fits: (p) => fits(by2.get(p.symbol)?.pct), tells: (p) => { const i = by2.get(p.symbol); return `${spct(i.pct)} ${t.today ? 'today' : got.when}`; }, notes: got.extra.notes, source: got.extra.source, move: by2 };
    }
    if ((m = c.match(/^worth (less|more)/))) { const v = amount(); return { says: `worth ${m[1]} than ${money(v)}`, fits: (p) => (m[1] === 'less' ? p.value < v : p.value > v) }; }
    if ((m = c.match(/^(under|over|about) @p/))) {
      const v = amount();
      const near = Math.max(1, v * 0.2);
      return { says: m[1] === 'about' ? `about ${qty(v)}% of your account (${qty(r2(v - near))}% to ${qty(r2(v + near))}%)` : `${m[1]} ${qty(v)}% of your account`, fits: (p) => { const w = (p.value / total) * 100; return m[1] === 'about' ? Math.abs(w - v) <= near : m[1] === 'under' ? w < v : w > v; }, tells: (p) => pct((p.value / total) * 100) };
    }
    if ((m = c.match(/^pay (a|no) dividend/))) { const y = yieldsOf(book); return { says: `pay${m[1] === 'no' ? ' no dividend' : 'ing a dividend'}`.replace('pay no', 'paying no'), fits: (p) => (m[1] === 'no') === !(y(p) > 0), source: yieldSource(book) }; }
    if ((m = c.match(/^yield (less|more)/))) { const v = amount(); const y = yieldsOf(book); return { says: `yielding ${m[1]} than ${qty(v)}%`, fits: (p) => (m[1] === 'less' ? y(p) > 0 && y(p) < v : y(p) > v), tells: (p) => pct(y(p), 2), source: yieldSource(book) }; }
    if ((m = c.match(/^(in|outside) my top/))) { const n = amount(); const top = new Set(byValue.slice(0, n)); return { says: `${m[1]} your top ${qty(n)}`, fits: (p) => top.has(p) === (m[1] === 'in') }; }
    needDetails(book, 'earnings dates');
    const not = /^do not/.test(c); const said = /@t/.test(c) ? times.shift() : null;
    // "In January" of a report is the January to come.
    const t = said && !said.future && (said.calendarTo ?? said.to) < book.now ? said.ahead ?? said : said;
    const from = calendar(book.now, 'day')[0];
    const at = (p) => { const e = book.holdings[p.symbol]?.earnings?.date; return p.kind === 'stock' && e >= from && (!t || (e >= t.from && e <= (t.calendarTo ?? t.to))) ? e : null; };
    return { says: `${not ? 'without a coming earnings date' : 'reporting earnings'}${t ? ` ${t.label}` : ''}`, fits: (p) => !!at(p) !== not, tells: not ? null : (p) => day(at(p)), notes: not ? ['Funds and coins don’t report earnings.'] : [] };
  });
}
const gainPct = (r) => (r?.cost > 0 ? (r.totalReturn / r.cost) * 100 : null);
function yieldsOf(book) {
  needDetails(book, 'your dividend yields');
  const unread = needHome(book).positions.filter((p) => p.kind !== 'crypto' && !book.holdings[p.symbol]).map((p) => p.symbol);
  if (unread.length) throw new Decline('missing', `I haven’t read the dividend yield of ${joinAnd(unread)} yet, so the list could be wrong.`, { need: { details: true } });
  return (p) => (p.kind === 'crypto' ? 0 : book.holdings[p.symbol]?.dividendYield ?? 0);
}

/** The holdings asked about: { rows, says, conds, all }. */
function those(q, book) {
  const a = needHome(book);
  const g = q.groups[0] ?? null;
  const conds = conditions(q, book);
  const all = a.positions.filter((p) => !g || p.kind === KIND[g]);
  const rows = all.filter((p) => conds.every((c) => c.fits(p))).sort((x, y) => y.value - x.value);
  return { rows, all, conds, who: g ? NAMED[g] : 'holdings', says: conds.map((c) => c.says).join(' and '), base: { notes: [...conds.flatMap((c) => c.notes ?? []), ...unreadNote(a)], ...(conds.find((c) => c.source) ? { source: conds.find((c) => c.source).source } : {}) } };
}
const none = (x) => ({ headline: `None of your ${x.all.length} ${x.who} is ${x.says}.`, values: [num('Holdings', 0)], steps: [], ...x.base });
const worthOf = (rows) => r2(rows.reduce((n, p) => n + p.value, 0));
const isAre = (n) => (n === 1 ? 'is' : 'are');

function thatList(q, book) {
  const x = those(q, book);
  if (!x.rows.length) return none(x);
  const tells = (p) => x.conds.map((c) => c.tells?.(p)).filter(Boolean).join(', ');
  return { headline: `${x.rows.length} of your ${x.all.length} ${x.who} ${isAre(x.rows.length)} ${x.says}: ${joinAnd(x.rows.map((p) => `${p.symbol}${tells(p) ? ` (${tells(p)})` : ''}`))}.${x.rows.length > 1 ? ` The biggest is ${x.rows[0].symbol}, ${money(x.rows[0].value)}.` : ''}`, values: [num('Holdings', x.rows.length), ...x.rows.map((p) => usd(p.symbol, p.value))], steps: x.rows.map((p) => `${p.symbol}: ${money(p.value)}`), ...x.base };
}
function thatWorth(q, book) {
  const x = those(q, book);
  if (!x.rows.length) return none(x);
  const v = worthOf(x.rows); const { total } = needHome(book); const share = (v / total) * 100;
  const names = joinAnd(x.rows.map((p) => `${p.symbol} ${money(p.value)}`));
  const many = x.rows.length > 1;
  const lead = q.ask.id === 'that-share' ? `${pct(share)} of your account (${money(v)}) is in the ${plural(x.rows.length, x.who.replace(/s$/, ''), x.who)} ${x.says}: ${names}.` : `Your ${plural(x.rows.length, x.who.replace(/s$/, ''), x.who)} ${x.says} ${many ? 'are' : 'is'} worth ${money(v)}${many ? ' together' : ''}, ${pct(share)} of your account: ${names}.`;
  return { headline: lead, values: q.ask.id === 'that-share' ? [per('Share', share), usd('Worth', v)] : [usd('Worth', v), per('Share', share), num('Holdings', x.rows.length)], steps: [`${x.rows.map((p) => money(p.value)).join(' + ')} = ${money(v)}`, `${money(v)} ÷ ${money(total)} = ${pct(share, 2)}`], ...x.base };
}
function thatGain(q, book) {
  const x = those(q, book);
  if (!x.rows.length) return none(x);
  // "Made this month": the period at the end, or the one the holdings were picked by.
  const timed = / made(?: together)? @t$/.test(q.ask.s) ? q.times.at(-1) : null;
  const picked = !timed && x.conds.find((c) => c.move);
  if (timed || picked) {
    const got = timed ? movesIn({ ...q, time: timed, times: [timed] }, book) : null;
    const move = got ? new Map(got.items.map((i) => [i.symbol, i])) : picked.move;
    const rows = x.rows.filter((p) => move.has(p.symbol)).map((p) => move.get(p.symbol));
    const v = r2(rows.reduce((n, i) => n + r2(i.dollars), 0));
    const span = got ? got.when : null;
    return { headline: `${signed(v)} together${span ? ` ${span}` : ' in that time'}, from price moves of your ${plural(rows.length, x.who.replace(/s$/, ''), x.who)} ${x.says}: ${joinAnd(rows.map((i) => `${i.symbol} ${signed(i.dollars)}`))}.`, values: [usd('Together', v), ...rows.map((i) => usd(i.symbol, i.dollars))], steps: [`${rows.map((i) => signed(i.dollars)).join(' ')} = ${signed(v)}`], ...x.base, ...(got?.extra.source ? { source: got.extra.source } : {}) };
  }
  const got = new Map(rowsIn(book).map((r) => [r.symbol, r]));
  const rows = x.rows.map((p) => got.get(p.symbol));
  const v = r2(rows.reduce((n, r) => n + r.totalReturn, 0)); const cost = rows.reduce((n, r) => n + r.cost, 0);
  return { headline: `${signed(v)} (${spct((v / cost) * 100)}) together since you bought, on your ${plural(rows.length, x.who.replace(/s$/, ''), x.who)} ${x.says}: ${joinAnd(rows.map((r) => `${r.symbol} ${signed(r.totalReturn)}`))}.`, values: [usd('Together', v), per('Together', (v / cost) * 100), ...rows.map((r) => usd(r.symbol, r.totalReturn))], steps: [`${rows.map((r) => signed(r.totalReturn)).join(' ')} = ${signed(v)}`], ...x.base };
}
function thatBiggest(q, book) {
  const x = those(q, book);
  if (!x.rows.length) return none(x);
  const [p, next] = q.ask.end === 'biggest' ? x.rows : [...x.rows].reverse();
  return { headline: `${p.symbol}, worth ${money(p.value)}, is the ${q.ask.end} of your ${plural(x.rows.length, x.who.replace(/s$/, ''), x.who)} ${x.says}.${next ? ` Then ${next.symbol}, ${money(next.value)}.` : ''}`, values: [usd(p.symbol, p.value)], steps: x.rows.map((r) => `${r.symbol}: ${money(r.value)}`), ...x.base };
}
/** Ticker, shares, average cost, price and value, one line for each. */
function thatTable(q, book) {
  const x = those(q, book);
  if (!x.rows.length) return none(x);
  const got = new Map(rowsIn(book).map((r) => [r.symbol, r]));
  const v = worthOf(x.rows);
  const avg = (p) => { const r = got.get(p.symbol); return r?.averageCost == null ? 'average cost not read' : `average cost ${money(r.averageCost)}`; };
  const every = !x.conds.length;
  return { headline: `${every ? `Your ${plural(x.rows.length, 'holding')}` : `Your ${plural(x.rows.length, x.who.replace(/s$/, ''), x.who)} ${x.says}`}: ${x.rows.map((p) => `${p.symbol} ${qty(p.quantity)} shares, ${avg(p)}, price ${money(p.price)}, worth ${money(p.value)}`).join('; ')}. Together ${money(v)}.`, values: [usd('Together', v), ...x.rows.flatMap((p) => [usd(`${p.symbol} value`, p.value), num(`${p.symbol} shares`, p.quantity), ...(got.get(p.symbol)?.averageCost == null ? [] : [usd(`${p.symbol} average cost`, got.get(p.symbol).averageCost)]), usd(`${p.symbol} price`, p.price)])], steps: x.rows.map((p) => `${p.symbol}: ${qty(p.quantity)} × ${money(p.price)} = ${money(p.value)}`), ...x.base };
}

const reads = (q) => q.ask.s.replace(/@[a-z]/g, '…');
export const THAT_ANSWERS = {
  'that-list': [reads, thatList], 'that-worth': [reads, thatWorth], 'that-share': [reads, thatWorth], 'that-gain': [reads, thatGain], 'that-biggest': [reads, thatBiggest], 'that-table': [() => 'shares, average cost, price and value of each holding', thatTable],
};
