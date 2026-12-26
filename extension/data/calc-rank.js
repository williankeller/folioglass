// Second best, third highest: any place in any order. The biggest holdings with
// something left out, three holdings against each other, the day of an event
// ("my peak", "my last deposit"), dividends put back in, and a few sums close to
// these. One plain wording each (see calc-asked.js). Where the saved days or the
// History page don't reach, it says so instead. Pure functions; see calculator.js.

import {
  money, signed, pct, spct, qty, joinAnd, plural, usd, per, num, date, day, needHome, needDetails, costOf, heldOrSay, notHeld, Decline, r2, daysApart, recordOn, recordTotal, periodText,
} from './calc-kit.js';
import { calendar } from './calc-time.js';
import { sum, list, newest, tradeText, historySource, onRecord, onAll, periodOf, periodNotes, fromStart, wholeMonths, groupName } from './calc-ledger.js';
import { account, KIND } from './calc-whatif.js';
import { rowsIn } from './calc-returns.js';
import { remaining, everPaid, pageDates } from './calc-dividends.js';
import { allYields, yieldNow, yieldSource, HOLDS } from './calc-yield.js';
import { movesIn, saved } from './calc-moves.js';
import { tradesOf } from './calc-basis.js';
import { periods, priceIn, named } from './calc-whole.js';

const U = '(?:@u|@n)';
const ORDER = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
const NTH = `(${Object.keys(ORDER).join('|')})`;
const EVENT = '(?:peak|highest value|lowest value|(?:last|first|biggest) (?:deposit|buy|sale|withdrawal))';
const MEASURES = 'dividend yield|yield on cost|value|gain|percent gain|share price|cost|dividends';
export const RANK = [
  ['nth-best', `what (?:is|was) my ${NTH} (best|worst) holding(?: @t)?`, ['nth', 'end']],
  ['nth-by', `which holding has the ${NTH} (highest|lowest) (${MEASURES})(?: @t)?`, ['nth', 'end', 'by']],
  ['top-without', 'what percent of my account are my top @n holdings without (?:@s|my @g)'],
  // Three or more, by one measure
  ['rank-these', 'rank @s(?: and)? @s(?: and)? @s(?: and @s)? by (how much i made on each|value|percent gain|dividends|share price)(?: @t)?', ['by']],
  ['first-of-these', 'which did i buy first @s(?: or)? @s(?: or @s)?'],
  ['most-of-these', 'which did i buy most often @s(?: or)? @s(?: or @s)?'],
  // The day of an event
  ['event-day', `how much (was my account worth|cash did i have|was my @s worth) on the day of my (${EVENT})`, ['what', 'event']],
  ['event-since', `how much did i (deposit|withdraw|get in dividends|spend on buys) (?:since|from) my (${EVENT})`, ['what', 'event']],
  // Dividends put back in
  ['reinvested', 'were my (?:@s )?dividends reinvested'],
  ['reinvest-worth', 'how much would my @s be worth if its dividends had been reinvested'],
  ['pay-together', 'how much do @s and @s pay me a year together'],
  ['payers-in', 'which holdings will pay me a dividend @t'],
  // Trades and holdings
  ['never-sold', 'which holdings have i never sold any of'],
  ['holdings-then', 'which holdings did i have @t'],
  ['bought-gain', 'how much am i up on the @s i bought(?: @t)?'],
  ['if-not-sold', 'how much would my account be worth if i had never sold @s'],
  ['if-not-withdrawn', 'how much would my account be worth if i had never withdrawn anything'],
  ['cheaper-share', 'is a share of @s cheaper than a share of @s'],
  ['losers-rise', 'how much do my losing holdings need to rise to break even'],
  ['best-days', 'what were my @n (best|worst) days(?: @t)?', ['end']],
  ['weeks-in-row', 'how many (weeks|months) in a row have i been (up|down)', ['unit', 'side']],
  ['buys-monthly', 'how much do i spend on buys a month on average'],
  ['deposit-gap', 'how many days are there between my deposits on average'],
  ['usual-deposits-goal', `at my usual deposits when do i reach ${U}`],
];

const says = (n) => Object.keys(ORDER).find((k) => ORDER[k] === n);
const only = (rows, n, what) => { if (rows.length < n) throw new Decline('not-in-data', `You only have ${rows.length} ${what}, so there is no ${says(n)}.`); return rows[n - 1]; };

// ---- A place in an order -------------------------------------------------------------------------------

function nthBest(q, book) {
  const n = ORDER[q.ask.nth]; const best = q.ask.end === 'best'; const dir = best ? -1 : 1;
  const m = q.time ? movesIn(q, book) : null;
  const rows = m ? m.items : rowsIn(book).map((r) => ({ symbol: r.symbol, dollars: r.totalReturn, pct: r.cost > 0 ? (r.totalReturn / r.cost) * 100 : null }));
  const by = [...rows].sort((a, b) => dir * (a.dollars - b.dollars)); const byPct = rows.filter((r) => r.pct != null).sort((a, b) => dir * (a.pct - b.pct));
  const x = only(by, n, 'holdings to compare'); const y = byPct[n - 1]; const when = m ? m.when : 'since you bought';
  const line = (r) => `${r.symbol} ${signed(r.dollars)} (${spct(r.pct)})`;
  return { headline: `Your ${q.ask.nth} ${q.ask.end} ${when} in dollars is ${line(x)}, after ${joinAnd(by.slice(0, n - 1).map(line))}.${y && y.symbol !== x.symbol ? ` In percent it’s ${line(y)}.` : ''}`, values: [usd(x.symbol, x.dollars), per(x.symbol, x.pct), ...(y && y !== x ? [per(y.symbol, y.pct)] : [])], steps: by.map(line), ...(m?.extra ?? {}) };
}
function nthBy(q, book) {
  const n = ORDER[q.ask.nth]; const { by, end } = q.ask; const { positions } = needHome(book); let extra = {}; let rows; let show = money; let unit = usd; let when = '';
  if (by === 'gain' || by === 'percent gain') {
    const m = q.time ? movesIn(q, book) : null; when = m ? ` ${m.when}` : ' since you bought'; if (m) extra = m.extra;
    const all = m ? m.items.map((i) => ({ s: i.symbol, d: i.dollars, p: i.pct })) : rowsIn(book).map((r) => ({ s: r.symbol, d: r.totalReturn, p: r.cost > 0 ? (r.totalReturn / r.cost) * 100 : null }));
    rows = all.map((r) => ({ s: r.s, v: by === 'gain' ? r.d : r.p })).filter((r) => r.v != null); [show, unit] = by === 'gain' ? [signed, usd] : [spct, per];
  } else if (by === 'dividends') {
    const t = periodOf(q, book); when = ` ${t.when}`; const got = new Map();
    for (const i of onRecord(book, t, `your dividends ${t.when}`).filter((a) => a.kind === 'dividend')) { const s = i.symbol ?? i.name; got.set(s, r2((got.get(s) ?? 0) + i.amount)); }
    rows = [...got].map(([s, v]) => ({ s, v })); extra = { notes: periodNotes(book, t), source: historySource(book), assumed: !!t.assumed };
  } else {
    if (q.time) throw new Decline('unclear', `I only have the ${by} of your holdings as it is now.`);
    if (by === 'dividend yield') { rows = allYields(book).map((x) => ({ s: x.s, v: x.y })); [show, unit] = [(v) => pct(v, 2), per]; extra = { source: yieldSource(book) }; }
    else if (by === 'yield on cost') { const y = new Map(allYields(book).map((x) => [x.s, x.v])); rows = rowsIn(book).filter((r) => y.has(r.symbol) && r.cost > 0).map((r) => ({ s: r.symbol, v: (y.get(r.symbol) / r.cost) * 100 })); [show, unit] = [(v) => pct(v, 2), per]; extra = { source: yieldSource(book) }; }
    else if (by === 'cost') rows = rowsIn(book).map((r) => ({ s: r.symbol, v: r.cost }));
    else rows = positions.map((p) => ({ s: p.symbol, v: by === 'value' ? p.value : p.price }));
  }
  rows.sort((a, b) => (end === 'highest' ? b.v - a.v : a.v - b.v));
  const x = only(rows, n, `holdings with ${/^d|^yi/.test(by) ? 'a dividend' : `a ${by}`}`);
  const same = rows.filter((r) => r !== x && r2(r.v) === r2(x.v));
  return { headline: `${x.s} has the ${q.ask.nth} ${end} ${by}${when}: ${show(x.v)}.${same.length ? ` ${joinAnd(same.map((r) => r.s))} ${same.length > 1 ? 'have' : 'has'} the same.` : ''} Before it: ${joinAnd(rows.slice(0, n - 1).map((r) => `${r.s} ${show(r.v)}`))}.`, values: [unit(x.s, x.v)], steps: rows.map((r) => `${r.s}: ${show(r.v)}`), ...extra };
}
function topWithout(q, book) {
  const a = needHome(book); const n = Math.floor(q.nums[0].v); const s = q.syms[0]; const g = q.groups[0];
  if (!(n > 0)) throw new Decline('unclear', 'Give me how many holdings, like the top 3.');
  if (s && !heldOrSay(book, s)) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so there’s nothing to leave out.`);
  const rest = a.positions.filter((p) => (s ? p.symbol !== s.symbol : p.kind !== KIND[g])).sort((x, y) => y.value - x.value);
  const out = s ? s.symbol : `your ${groupName(g)}`;
  if (rest.length < n) throw new Decline('not-in-data', `Without ${out} you only have ${plural(rest.length, 'holding')}.`);
  const top = rest.slice(0, n); const v = r2(top.reduce((x, p) => x + p.value, 0)); const { value } = account(book); const share = (v / value) * 100;
  return { headline: `Leaving out ${out}, your top ${n} are ${pct(share)} of your account (${money(v)}): ${joinAnd(top.map((p) => `${p.symbol} ${money(p.value)}`))}.`, values: [per('Share', share), usd('Together', v)], steps: [`${top.map((p) => money(p.value)).join(' + ')} = ${money(v)}`, `${money(v)} ÷ ${money(value)} = ${pct(share, 2)}`], notes: [`A share of your whole account, ${out} included.`] };
}

// ---- Three or more against each other ---------------------------------------------------------------------

function heldAll(q, book) { return q.syms.map((s) => { const p = heldOrSay(book, s); if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I can’t put it in the list.`); return p; }); }
function rankThese(q, book) {
  const ps = heldAll(q, book); const { by } = q.ask; let extra = {}; let when = ''; let rows; let show = money; let unit = usd;
  if (/made|percent/.test(by)) {
    const m = q.time ? movesIn(q, book) : null; when = m ? ` ${m.when}` : ' since you bought'; if (m) extra = m.extra;
    const of = (s) => { if (m) { const i = m.items.find((x) => x.symbol === s); if (!i) throw new Decline('not-in-data', `You didn’t hold ${s} for all of that time, so I don’t have both prices.`); return { d: i.dollars, p: i.pct }; } const r = costOf(book, s); const p = book.held(s); const c = r.averageCost * p.quantity; return { d: r2(p.value - c), p: c > 0 ? (p.value / c - 1) * 100 : null }; };
    const all = ps.map((p) => ({ s: p.symbol, ...of(p.symbol) }));
    const inPct = /percent/.test(by); rows = all.map((r) => ({ s: r.s, v: inPct ? r.p : r.d, also: inPct ? signed(r.d) : spct(r.p) })); [show, unit] = inPct ? [spct, per] : [signed, usd];
  } else if (q.time && by !== 'dividends') throw new Decline('unclear', `I only have the ${by} of your holdings as it is now.`);
  else if (by === 'dividends') { const t = periodOf(q, book); when = ` ${t.when}`; const items = onRecord(book, t, `your dividends ${t.when}`).filter((a) => a.kind === 'dividend'); rows = ps.map((p) => ({ s: p.symbol, v: sum(items.filter((i) => i.symbol === p.symbol)) })); extra = { notes: periodNotes(book, t), source: historySource(book), assumed: !!t.assumed }; }
  else rows = ps.map((p) => ({ s: p.symbol, v: by === 'value' ? p.value : p.price }));
  rows.sort((a, b) => b.v - a.v);
  return { headline: `${{ value: 'By value', 'share price': 'By share price', dividends: 'By dividends' }[by] ?? 'What each made you'}${when}: ${rows.map((r, i) => `${i + 1}. ${r.s} ${show(r.v)}${r.also ? ` (${r.also})` : ''}`).join(', ')}.`, values: rows.map((r) => unit(r.s, r.v)), steps: rows.map((r) => `${r.s}: ${show(r.v)}`), ...extra };
}
const buysOf = (book, s) => { const all = onRecord(book, onAll(book), 'your buys').filter((a) => ['buy', 'sell'].includes(a.kind)); if (all.some((a) => !a.symbol)) throw new Decline('not-in-data', 'One of your trades names a company I can’t match to a ticker, so I can’t be sure.'); return all.filter((a) => a.symbol === s); };
function firstOfThese(q, book) {
  const syms = q.syms.map((s) => s.symbol); const start = book.activitySince;
  const rows = syms.map((s) => { const mine = buysOf(book, s); const first = mine.filter((a) => a.kind === 'buy').sort((a, b) => a.date - b.date)[0] ?? null; const net = mine.reduce((n, a) => n + (a.kind === 'buy' ? 1 : -1) * (a.shares ?? 0), 0); return { s, first, before: !fromStart(book) && (book.held(s)?.quantity ?? 0) - net > 1e-4 }; });
  const none = rows.filter((r) => !r.first && !r.before); if (none.length) throw new Decline('not-in-data', `I see no buy of ${joinAnd(none.map((r) => r.s))} in your History.`);
  const old = rows.filter((r) => r.before); const known = rows.filter((r) => !r.before).sort((a, b) => a.first.date - b.first.date);
  if (old.length > 1) throw new Decline('not-in-data', `You had ${joinAnd(old.map((r) => r.s))} before ${day(start)}, where the History I read starts, so I can’t tell which you bought first.`);
  const x = old[0] ?? known[0]; const rest = known.filter((r) => r !== x);
  return { headline: `${x.s}${old.length ? `, before ${day(start)}, where the History I read starts` : `, on ${day(x.first.date)}`}.${rest.length ? ` Then ${joinAnd(rest.map((r) => `${r.s} on ${day(r.first.date)}`))}.` : ''}`, values: known.map((r) => date(r.s, r.first.date)), steps: known.map((r) => `${day(r.first.date)} ${tradeText(r.first)}`), source: historySource(book) };
}
function mostOfThese(q, book) {
  const time = onAll(book); const rows = q.syms.map((s) => ({ s: s.symbol, xs: buysOf(book, s.symbol).filter((a) => a.kind === 'buy') })).sort((a, b) => b.xs.length - a.xs.length);
  if (!rows[0].xs.length) return { headline: `You bought none of them ${time.when}.`, values: rows.map((r) => num(r.s, 0)), steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const top = rows.filter((r) => r.xs.length === rows[0].xs.length); const rest = rows.filter((r) => !top.includes(r));
  return { headline: `${joinAnd(top.map((r) => r.s))}: ${plural(top[0].xs.length, 'buy')}${top.length > 1 ? ' each' : ''} ${time.when}.${rest.length ? ` ${joinAnd(rest.map((r) => `${r.s} ${r.xs.length}`))}.` : ''}`, values: rows.map((r) => num(r.s, r.xs.length)), steps: rows.flatMap((r) => r.xs.map((t) => `${day(t.date)} ${tradeText(t)}`)), notes: periodNotes(book, time), source: historySource(book) };
}

// ---- The day of an event -------------------------------------------------------------------------------------

/** "My peak", "my last deposit": the day of it, and what it was. */
function eventOf(q, book) {
  const e = q.ask.event; needHome(book);
  if (/value$|^peak$/.test(e)) {
    if (book.records.length < 2) throw new Decline('not-in-data', 'I don’t have enough saved snapshots for that. I save one each time you open Folioglass.');
    const v = (r) => r.accountValue ?? recordTotal(r); const low = /^lowest/.test(e);
    const r = book.records.reduce((a, b) => ((low ? v(b) < v(a) : v(b) > v(a)) ? b : a));
    return { at: r.readAt, record: r, says: `your ${low ? 'lowest' : 'highest'} saved value (${money(v(r))} on ${day(r.readAt)})`, note: `Your ${low ? 'lowest' : 'highest'} of the days I saved, since ${day(book.records[0].readAt)}.` };
  }
  const [, which, what] = e.match(/^(last|first|biggest) (\w+)$/); const kind = { deposit: 'deposit', buy: 'buy', sale: 'sell', withdrawal: 'withdrawal' }[what];
  const all = onRecord(book, onAll(book), `your ${what}s`).filter((a) => a.kind === kind).sort(newest);
  if (!all.length) throw new Decline('not-in-data', `I don’t see a ${what} in your History.`);
  const x = which === 'last' ? all[0] : which === 'first' ? all.at(-1) : all.reduce((a, b) => (b.amount > a.amount ? b : a));
  return { at: x.date, says: `your ${which} ${what} (${['buy', 'sell'].includes(kind) ? tradeText(x) : money(x.amount)} on ${day(x.date)})`, note: which === 'last' || fromStart(book) ? null : `The ${which} I can see: your History was read back to ${day(book.activitySince)}.` };
}
function eventDay(q, book) {
  const e = eventOf(q, book); const [from, to] = calendar(e.at, 'day'); const r = e.record ?? recordOn(book, { kind: 'point', from, to });
  const s = q.syms[0]?.symbol; const v = r.accountValue ?? recordTotal(r); const p = s && r.positions.find((x) => x.symbol === s);
  const base = { steps: [`Last snapshot of that day: ${new Date(r.readAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`], notes: e.note ? [e.note] : [], source: saved };
  if (s) return { ...base, about: s, headline: p ? `Your ${s} was worth ${money(p.quantity * p.price)} (${qty(p.quantity)} at ${money(p.price)}) on the day of ${e.says}.` : `You held no ${s} on the day of ${e.says}.`, values: [usd(`${s} value`, p ? p.quantity * p.price : 0)] };
  if (/cash/.test(q.ask.what)) { if (r.cash == null || r.cash < 0) throw new Decline('not-in-data', 'I couldn’t read your cash in the snapshot from then.'); return { ...base, headline: `You had ${money(r.cash)} in cash on the day of ${e.says}.`, values: [usd('Cash', r.cash)] }; }
  return { ...base, headline: `Your account was worth ${money(v)} on the day of ${e.says}.`, values: [usd('Account value', v)] };
}
function eventSince(q, book) {
  const e = eventOf(q, book); const [, end] = calendar(e.at, 'day');
  const [kind, verb, none] = { deposit: ['deposit', 'deposited', 'nothing'], withdraw: ['withdrawal', 'withdrew', 'nothing'], 'get in dividends': ['dividend', 'got', 'no dividends'], 'spend on buys': ['buy', 'bought for', 'nothing'] }[q.ask.what];
  const time = { from: end + 1, to: book.now, when: `since ${day(e.at)}` };
  const items = time.from > book.now ? [] : onRecord(book, time, `what came ${time.when}`).filter((a) => a.kind === kind).sort(newest); const v = sum(items);
  return { headline: items.length ? `You ${verb} ${money(v)}${kind === 'dividend' ? ' in dividends' : ''} since ${e.says}, in ${plural(items.length, { buy: 'trade', dividend: 'payment' }[kind] ?? kind)}.` : `You ${kind === 'buy' ? 'bought' : verb} ${none} since ${e.says}.`, values: [usd('Since then', v), num('Times', items.length)], steps: list(items, (a) => `${day(a.date)} ${money(a.amount)}`), notes: ['Counted from the day after it.', ...(e.note ? [e.note] : [])], source: historySource(book) };
}

// ---- Dividends put back in ---------------------------------------------------------------------------------------

const WEEK = 7 * 86400e3;
function reinvested(q, book) {
  const s = q.syms[0]?.symbol ?? null; if (s && !heldOrSay(book, s)) return notHeld(s);
  const time = onAll(book); const all = onRecord(book, time, 'your dividends and buys');
  const divs = all.filter((a) => a.kind === 'dividend' && (!s || a.symbol === s)).sort(newest); const buys = all.filter((a) => a.kind === 'buy');
  if (!divs.length) return { headline: `${s ?? 'Your holdings'} paid you no dividends ${time.when}, so there was nothing to reinvest.`, values: [usd('Reinvested', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const hit = divs.filter((d) => buys.some((b) => b.symbol && b.symbol === d.symbol && b.date >= d.date && b.date <= d.date + WEEK && Math.abs(b.amount - d.amount) <= Math.max(0.02, d.amount * 0.01)));
  const v = sum(hit); const who = s ? `${s} dividends` : 'dividends';
  return { headline: hit.length ? `${hit.length === divs.length ? 'Yes' : 'Partly'}: ${plural(hit.length, 'dividend')} of your ${divs.length} ${who} ${time.when} ${hit.length > 1 ? 'were' : 'was'} followed within a week by a buy of the same amount in the same holding, ${money(v)} in all.` : `It doesn’t look like it: none of your ${divs.length} ${who} ${time.when} (${money(sum(divs))}) was followed within a week by a buy of that amount in the same holding.`, values: [usd('Reinvested', v), num('Dividends', divs.length)], steps: list(divs, (d) => `${day(d.date)} ${d.symbol ?? d.name} ${money(d.amount)}${hit.includes(d) ? ': bought again' : ''}`), notes: ['Told from amounts and days: your History doesn’t mark a buy as a reinvestment.', ...periodNotes(book, time)], source: historySource(book) };
}
function reinvestWorth(q, book) {
  const [s] = q.syms; const { symbol } = s; const p = heldOrSay(book, s); if (!p) return notHeld(symbol);
  const recs = book.records; needDetails(book, 'your dividends');
  if (!recs.length) throw new Decline('not-in-data', 'I don’t have any saved prices yet. I save them each time you open Folioglass.');
  const all = everPaid(book, symbol); if (!all.length) return { headline: `I see no dividends from ${symbol}, so it would be the same: ${money(p.value)}.`, values: [usd('Worth', p.value)], steps: [] };
  const first = calendar(recs[0].readAt, 'day')[0]; const mine = all.filter((d) => d.date >= first).map((d) => { const r = recs.find((x) => x.readAt >= d.date && priceIn(book, x, symbol)); return { ...d, at: r && daysApart(d.date, r.readAt) <= 3 ? priceIn(book, r, symbol) : null }; });
  const before = all.length - mine.length; const lost = mine.filter((d) => !d.at);
  if (!mine.length || lost.length) throw new Decline('not-in-data', `I only have ${symbol}’s price since ${day(recs[0].readAt)}${mine.length ? ', and not for the day of every dividend' : `, and it paid you nothing since`}, so I can’t say what its dividends would have bought.`);
  const more = mine.reduce((n, d) => n + d.amount / d.at, 0); const v = r2((p.quantity + more) * p.price); const got = sum(mine);
  return { about: symbol, headline: `${money(v)} instead of ${money(p.value)}: the ${money(got)} it paid since ${day(recs[0].readAt)} would have bought ${qty(Number(more.toFixed(4)))} more ${symbol}, worth ${money(more * p.price)} now.${before ? ` ${plural(before, 'earlier dividend')} ${before > 1 ? 'aren’t' : 'isn’t'} in it: I have no price from then.` : ''}`, values: [usd('Worth', v), usd('More', more * p.price), num('Extra shares', more)], steps: mine.map((d) => `${day(d.date)}: ${money(d.amount)} ÷ ${money(d.at)} = ${qty(Number((d.amount / d.at).toFixed(4)))}`), notes: ['You’d have that much less in cash. What the extra shares would have paid isn’t in it.'], source: `${saved}. ${historySource(book)}` };
}
function payTogether(q, book) {
  const rows = q.syms.map((s) => { const { p, y } = yieldNow(book, s); return { s: s.symbol, v: r2((p.value * y) / 100) }; }); const v = r2(rows.reduce((n, r) => n + r.v, 0));
  return { headline: `About ${money(v)} a year together at today’s yields: ${joinAnd(rows.map((r) => `${r.s} ${money(r.v)}`))}. That’s ${money(v / 12)} a month.`, values: [usd('A year', v), ...rows.map((r) => usd(r.s, r.v))], steps: [`${rows.map((r) => money(r.v)).join(' + ')} = ${money(v)}`], notes: [HOLDS], source: yieldSource(book) };
}
function payersIn(q, book) {
  const t = q.time.future || (q.time.calendarTo ?? q.time.to) >= book.now ? q.time : q.time.ahead ?? q.time; const to = t.calendarTo ?? t.to;
  if (to < book.now) throw new Decline('unclear', 'That time is over. Ask “which holdings paid me” for it instead.');
  if (to - book.now > 385 * 86400e3) throw new Decline('unclear', 'I can only estimate dividends up to a year ahead.');
  const x = remaining(book, null, to); if (!x) throw new Decline('not-in-data', 'I haven’t seen enough past dividends of your holdings to tell which pay then.');
  const es = x.entries.filter((e) => e.date >= Math.max(t.from, calendar(book.now, 'day')[0])); const by = new Map(); for (const e of es) by.set(e.symbol ?? e.name, r2((by.get(e.symbol ?? e.name) ?? 0) + e.amount));
  const when = periodText(t); const total = sum(es); const page = pageDates(book, Math.max(t.from, calendar(book.now, 'day')[0]), to);
  return { headline: es.length ? `Expected ${when}: ${joinAnd([...by].map(([s, v]) => `${s} ${money(v)}`))}. That’s about ${money(total)} together.${page.text}` : `I expect no dividend ${when}.${page.text}`, values: [num('Holdings', by.size), usd('Together', total), ...[...by].map(([s, v]) => usd(s, v)), ...page.values], steps: es.map((e) => `${day(e.date)} ${e.symbol ?? e.name} ${money(e.amount)} (${e.status})`), notes: [...page.notes, 'Estimated payments repeat each holding’s last dividend on its usual schedule. Companies can change them.'], source: historySource(book) };
}

// ---- Trades and holdings ---------------------------------------------------------------------------------------------

function neverSold(q, book) {
  const { positions } = needHome(book); const time = onAll(book); const sales = onRecord(book, time, 'your sales').filter((a) => a.kind === 'sell');
  if (sales.some((a) => !a.symbol)) throw new Decline('not-in-data', 'One of your sales names a company I can’t match to a ticker, so the list could be wrong.');
  const sold = new Set(sales.map((a) => a.symbol)); const rows = positions.filter((p) => !sold.has(p.symbol));
  return { headline: `You sold none of ${rows.length === positions.length ? `your ${positions.length} holdings` : `these ${rows.length}`} ${time.when}${rows.length === positions.length ? '' : `: ${joinAnd(rows.map((p) => p.symbol))}`}.${sold.size ? ` You sold some ${joinAnd([...sold])}.` : ''}`, values: [num('Holdings', rows.length)], steps: sales.sort(newest).map((t) => `${day(t.date)} ${tradeText(t)}`), notes: periodNotes(book, time), source: historySource(book) };
}
function holdingsThen(q, book) {
  const r = recordOn(book, q.time); const now = new Set(needHome(book).positions.map((p) => p.symbol)); const rows = r.positions.map((p) => ({ s: p.symbol, n: p.quantity, v: r2(p.quantity * p.price) })).sort((a, b) => b.v - a.v); const was = new Set(rows.map((x) => x.s));
  const [gone, fresh] = [rows.filter((x) => !now.has(x.s)).map((x) => x.s), [...now].filter((s) => !was.has(s))];
  return { headline: `On ${day(r.readAt)} you had ${plural(rows.length, 'holding')}: ${joinAnd(rows.map((x) => `${x.s} ${money(x.v)}`))}.${gone.length ? ` You no longer have ${joinAnd(gone)}.` : ''}${fresh.length ? ` New since: ${joinAnd(fresh)}.` : ''}`, values: [num('Holdings', rows.length), ...rows.map((x) => usd(x.s, x.v))], steps: rows.map((x) => `${x.s}: ${qty(x.n)} worth ${money(x.v)}`), source: saved };
}
function boughtGain(q, book) {
  const [s] = q.syms; const { symbol } = s; const p = heldOrSay(book, s); if (!p) return notHeld(symbol);
  const time = q.time ? periodOf(q, book) : onAll(book); onRecord(book, time, `your ${symbol} buys ${time.when}`);
  const all = tradesOf(book, symbol); const rows = all.filter((t) => t.kind === 'buy' && t.date >= time.from && t.date <= time.to); const bad = rows.find((t) => t.why); if (bad) throw bad.why;
  if (!rows.length) return { headline: `You bought no ${symbol} ${time.when}.`, values: [num('Buys', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  const n = rows.reduce((x, t) => x + t.n, 0); const paid = sum(rows); const v = r2(n * p.price); const d = r2(v - paid);
  const later = all.some((t) => t.kind === 'sell' && t.date >= rows.at(-1).date);
  return { about: symbol, headline: `You’re ${d < 0 ? 'down' : 'up'} ${money(Math.abs(d))} (${spct((d / paid) * 100)}) on the ${qty(n)} ${symbol} you bought ${time.when}: ${money(paid)} then, ${money(v)} at today’s ${money(p.price)}.`, values: [usd('Gain', d), per('Gain', (d / paid) * 100), usd('Paid', paid), usd('Worth now', v)], steps: rows.map((t) => `${day(t.date)} ${tradeText(t)}`), notes: [...(later ? [`You sold some ${symbol} since. This is for all you bought, sold or not.`] : []), ...periodNotes(book, time)], source: historySource(book) };
}
function ifNotSold(q, book) {
  const [s] = q.syms; const { symbol } = s; const p = heldOrSay(book, s);
  const rows = tradesOf(book, symbol).filter((t) => t.kind === 'sell'); if (!rows.length) throw new Decline('not-in-data', `I don’t see a sale of ${symbol} in your History.`);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol} any more, so I don’t have its price now.`);
  const bad = rows.find((t) => t.why); if (bad) throw bad.why;
  const { value } = account(book); const n = rows.reduce((x, t) => x + t.n, 0); const got = sum(rows); const now = r2(n * p.price); const d = r2(now - got);
  return { about: symbol, headline: `About ${money(value + d)}, ${d === 0 ? 'the same as now' : `${money(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than now`}: the ${qty(n)} ${symbol} you sold for ${money(got)} would be worth ${money(now)}.`, values: [usd('Account', value + d), usd('Difference', d)], steps: [...rows.map((t) => `${day(t.date)} ${tradeText(t)}`), `${money(value)} + ${money(now)} − ${money(got)} = ${money(value + d)}`], notes: ['As if the money from the sales had never come in, whatever you did with it. Its dividends aren’t in it.', ...periodNotes(book, onAll(book))], source: historySource(book) };
}
function ifNotWithdrawn(q, book) {
  const time = onAll(book); const rows = onRecord(book, time, 'your withdrawals').filter((a) => a.kind === 'withdrawal').sort(newest); const v = sum(rows); const { value } = account(book);
  return { headline: rows.length ? `${money(value + v)}, if the ${money(v)} you withdrew ${time.when} were still there in cash.` : `The same, ${money(value)}: you withdrew nothing ${time.when}.`, values: [usd('Account', value + v), usd('Withdrawn', v)], steps: [...rows.map((a) => `${day(a.date)} ${money(a.amount)}`), `${money(value)} + ${money(v)} = ${money(value + v)}`], notes: [...(rows.length ? ['As cash, not invested.'] : []), ...periodNotes(book, time)], source: historySource(book) };
}
function cheaperShare(q, book) {
  const [a, b] = heldAll(q, book); const d = r2(a.price - b.price);
  return { headline: `${d < 0 ? 'Yes' : 'No'}: one ${a.symbol} is ${money(a.price)} and one ${b.symbol} ${money(b.price)}, ${d === 0 ? 'the same' : `${money(Math.abs(d))} ${d < 0 ? 'less' : 'more'}`}.`, values: [usd(a.symbol, a.price), usd(b.symbol, b.price)], steps: [`${money(a.price)} − ${money(b.price)} = ${signed(d)}`] };
}
function losersRise(q, book) {
  const rows = rowsIn(book).filter((r) => r2(r.totalReturn) < 0).sort((a, b) => a.totalReturn / a.cost - b.totalReturn / b.cost); if (!rows.length) return { headline: 'None of your holdings is below what you paid for it.', values: [num('Holdings', 0)], steps: [] };
  const [v, cost] = ['value', 'cost'].map((k) => r2(rows.reduce((n, r) => n + r[k], 0))); const need = (cost / v - 1) * 100; const own = (r) => (r.cost / r.value - 1) * 100;
  return { headline: `${rows.length > 1 ? `${pct(need)} together, from ${money(v)} to the ${money(cost)} you paid. Each on its own: ${joinAnd(rows.map((r) => `${r.symbol} ${pct(own(r))}`))}` : `${rows[0].symbol} needs to rise ${pct(own(rows[0]))}, from ${money(v)} to the ${money(cost)} you paid`}.`, values: [per('Together', need), ...rows.map((r) => per(r.symbol, own(r)))], steps: [`${money(cost)} ÷ ${money(v)} − 1 = ${pct(need, 2)}`] };
}
function bestDays(q, book) {
  const n = Math.max(1, Math.floor(q.nums[0].v)); const [first] = book.records; needHome(book);
  if (!first) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  const time = q.time ?? { from: first.readAt, to: book.now }; const { rows, early } = periods({ ...q, time }, book, 'day'); const days = rows.filter((r) => r.days === 1); const best = q.ask.end === 'best';
  if (days.length < 2) throw new Decline('not-in-data', 'I need more saved days that follow each other for that.');
  const top = [...days].sort((a, b) => (best ? b.v - a.v : a.v - b.v)).slice(0, n);
  return { headline: `Your ${top.length} ${q.ask.end} days ${q.time ? periodText(q.time) : `since ${day(first.readAt)}`}: ${top.map((r) => `${named(r)} ${signed(r.v)} (${spct(r.pct)})`).join(', ')}.${early ? ` My snapshots start ${day(first.readAt)}.` : ''}`, values: top.map((r) => usd(r.name, r.v)), steps: [`Of ${days.length} days I can compare`], notes: ['From price moves, between the last snapshots of two days that follow each other.'], source: saved };
}
function weeksInRow(q, book) {
  const unit = q.ask.unit.slice(0, -1); const down = q.ask.side === 'down'; const [first] = book.records; needHome(book); if (!first) throw new Decline('not-in-data', 'I don’t have any saved snapshots yet. I save one each time you open Folioglass.');
  const { rows } = periods({ ...q, time: { from: first.readAt, to: book.now } }, book, unit); const back = [...rows].reverse(); const i = back.findIndex((r) => (down ? r.v >= 0 : r.v <= 0)); const n = i < 0 ? back.length : i; const run = back.slice(0, n);
  return { headline: n ? `${plural(n, unit)} in a row, up to now: ${run.map((r) => `${named(r)} ${signed(r.v)}`).join(', ')}.${i < 0 ? ` That’s as far back as my snapshots go, ${day(first.readAt)}.` : ` The ${unit} before, you were ${down ? 'up' : 'down'}: ${named(back[i])} ${signed(back[i].v)}.`}` : `None: ${named(back[0])} you’re ${down ? 'up' : 'down'} ${money(Math.abs(back[0].v))}.`, values: [num(`${unit}s`, n)], steps: rows.map((r) => `${named(r)}: ${signed(r.v)}`), notes: [`From price moves. The ${unit} that isn’t over yet counts as it stands.`], source: saved };
}
/** The mean of one kind of money over the full months of this year. */
function monthly(book, kind, q) {
  const time = periodOf({ ...q, time: null }, book); const items = onRecord(book, time, `your ${kind}s ${time.when}`).filter((a) => a.kind === kind); const m = wholeMonths(time, book.now);
  if (!m) throw new Decline('not-in-data', 'I don’t have a full month to average yet.');
  const mine = items.filter((a) => a.date >= m.from && a.date <= m.to); return { time, m, total: sum(mine), avg: sum(mine) / m.n, items: mine };
}
function buysMonthly(q, book) {
  const x = monthly(book, 'buy', q);
  return { headline: `${money(x.avg)} a month on average ${x.time.when}: ${money(x.total)} of buys over ${plural(x.m.n, 'full month')}.`, values: [usd('A month', x.avg), usd('Buys', x.total), num('Months', x.m.n)], steps: [`${money(x.total)} ÷ ${x.m.n} = ${money(x.avg)}`], notes: periodNotes(book, x.time), source: historySource(book), assumed: !!x.time.assumed };
}
function depositGap(q, book) {
  const time = onAll(book); const rows = onRecord(book, time, 'your deposits').filter((a) => a.kind === 'deposit').sort((a, b) => a.date - b.date); if (rows.length < 3) throw new Decline('not-in-data', `I see ${plural(rows.length, 'deposit')} in your History, too few for an average.`);
  const gaps = rows.slice(1).map((r, i) => daysApart(rows[i].date, r.date)); const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length; const since = daysApart(rows.at(-1).date, book.now);
  return { headline: `${avg.toFixed(1)} days on average, between ${rows.length} deposits from ${day(rows[0].date)} to ${day(rows.at(-1).date)}. The shortest gap was ${plural(Math.min(...gaps), 'day')}, the longest ${Math.max(...gaps)}. Your last one was ${plural(since, 'day')} ago.`, values: [num('Days', avg), num('Shortest', Math.min(...gaps)), num('Longest', Math.max(...gaps))], steps: rows.map((r) => `${day(r.date)} ${money(r.amount)}`), notes: periodNotes(book, time), source: historySource(book) };
}
function usualDepositsGoal(q, book) {
  const goal = q.nums[0].v; const { value } = account(book); if (goal <= value) return { headline: `You’re already there: your account is worth ${money(value)}.`, values: [num('Months', 0), usd('Account', value)], steps: [] };
  const x = monthly(book, 'deposit', q); if (!(x.avg > 0)) throw new Decline('not-in-data', 'I see no deposits in the full months of this year to go by.');
  const n = Math.ceil((goal - value) / x.avg - 1e-9); const d = new Date(book.now); const at = new Date(d.getFullYear(), d.getMonth() + n, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { headline: `In ${plural(n, 'month')}, around ${at}: you’re ${money(goal - value)} short of ${money(goal)}, and deposit ${money(x.avg)} a month on average this year.`, values: [num('Months', n), usd('Short', goal - value), usd('A month', x.avg)], steps: [`${money(x.total)} ÷ ${x.m.n} months = ${money(x.avg)}`, `${money(goal - value)} ÷ ${money(x.avg)} = ${((goal - value) / x.avg).toFixed(1)}`], notes: ['From deposits alone: prices may add to it or take away.', ...periodNotes(book, x.time)], source: historySource(book) };
}

const sy = (q) => q.syms.map((s) => s.symbol);
/** Which of these take more than two holdings. */
export const MANY = new Set(['rank-these', 'first-of-these', 'most-of-these']);
export const RANK_ANSWERS = {
  'nth-best': [(q) => `your ${q.ask.nth} ${q.ask.end} holding`, nthBest], 'nth-by': [(q) => `the ${q.ask.nth} ${q.ask.end} ${q.ask.by}`, nthBy], 'top-without': [(q) => `your top ${qty(q.nums[0].v)} without ${sy(q)[0] ?? `your ${groupName(q.groups[0])}`}`, topWithout],
  'rank-these': [(q) => `${joinAnd(sy(q))} in order`, rankThese], 'first-of-these': [(q) => `which of ${joinAnd(sy(q))} you bought first`, firstOfThese], 'most-of-these': [(q) => `which of ${joinAnd(sy(q))} you bought most often`, mostOfThese],
  'event-day': [(q) => `the day of your ${q.ask.event}`, eventDay], 'event-since': [(q) => `since your ${q.ask.event}`, eventSince],
  reinvested: [() => 'whether dividends were followed by a buy of the same amount', reinvested], 'reinvest-worth': [(q) => `your ${sy(q)[0]} with its dividends put back in`, reinvestWorth], 'pay-together': [(q) => `the yearly dividends of ${joinAnd(sy(q))}`, payTogether], 'payers-in': [(q) => `holdings expected to pay ${q.time.label}`, payersIn],
  'never-sold': [() => 'holdings you sold none of', neverSold], 'holdings-then': [(q) => `what you held ${periodText(q.time)}`, holdingsThen], 'bought-gain': [(q) => `your gain on the ${sy(q)[0]} you bought`, boughtGain], 'if-not-sold': [(q) => `your account with the ${sy(q)[0]} you sold`, ifNotSold], 'if-not-withdrawn': [() => 'your account with what you withdrew', ifNotWithdrawn],
  'cheaper-share': [(q) => `one ${sy(q)[0]} against one ${sy(q)[1]}`, cheaperShare], 'losers-rise': [() => 'the rise your losing holdings need', losersRise], 'best-days': [(q) => `your ${qty(q.nums[0].v)} ${q.ask.end} days`, bestDays], 'weeks-in-row': [(q) => `${q.ask.unit} in a row ${q.ask.side}`, weeksInRow],
  'buys-monthly': [() => 'your buys a month', buysMonthly], 'deposit-gap': [() => 'the days between your deposits', depositGap], 'usual-deposits-goal': [(q) => `reaching ${money(q.nums[0].v)} on your usual deposits`, usualDepositsGoal],
};
