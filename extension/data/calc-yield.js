// Ask's calculations from dividend yields: what holdings pay a year, and what a
// purchase, a sale or a swap would change. Pure functions; see calculator.js.

import { frequencyOf, yieldOnCost } from './dividends.js';
import {
  money, pct, qty, joinAnd, plural, usd, per, num, day, needHome, needDetails, needAllReturns, heldOrSay, notHeld, Decline, daysApart, r2,
} from './calc-kit.js';
import { KIND, sum, lows, cap, historySource, onRecord, periodOf, periodNotes, groupName, incomeWord, incomeIn, pastBase } from './calc-ledger.js';
import { dividendsOf } from './calc-flows.js';
import { yearly, everPaid } from './calc-dividends.js';

// ---- Yield -------------------------------------------------------------------------------

/** Every holding's yield, only when every holding was read: a partial total would look complete. */
export function allYields(book) {
  const a = needHome(book);
  needDetails(book, 'your dividend yields');
  const unread = a.positions.filter((p) => p.kind !== 'crypto' && !book.holdings[p.symbol]).map((p) => p.symbol);
  if (unread.length) throw new Decline('missing', `I haven’t read the dividend yield of ${joinAnd(unread)} yet, so a total would be wrong.`, { need: { details: true } });
  return a.positions.filter((p) => book.holdings[p.symbol]?.dividendYield).map((p) => ({ s: p.symbol, y: book.holdings[p.symbol].dividendYield, value: p.value, v: yearly(book, p.symbol) }));
}
export const yieldSource = (book) => `Yields from each holding’s Robinhood page, read ${day(book.details.readAt)}`;

export function yieldCard(q, book) {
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
    // "What does O pay me each month": when it does pay monthly, the last payment says it best.
    const paid = q.has('PERMONTH') ? everPaid(book, sym) : [];
    const monthly = paid.length > 2 && frequencyOf(paid.map((x) => x.date))?.name === 'monthly';
    return {
      headline: `${sym} yields ${pct(y, 2)} at today’s price${r?.onCost != null ? `, ${pct(r.onCost, 2)} on what you paid` : ''}. That’s about ${money(made)} a year for you${every(made)}.${monthly ? ` It pays every month: the last one was ${money(paid[0].amount)} on ${day(paid[0].date)}.` : ''}`,
      values: [per('Yield', y), ...(r?.onCost != null ? [per('Yield on cost', r.onCost)] : []), usd('Per year', made), ...(each ? [usd(cap(each[1]), made / each[0])] : []), ...(monthly ? [num('Payments a year', 12), usd('Last payment', paid[0].amount)] : [])],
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

export function topYield(q, book) {
  const low = q.has('SMALLEST');
  const group = q.groups[0];
  const rows = allYields(book).filter((p) => !group || (group === 'Stocks' && !/individual|single/.test(q.text)) || book.held(p.s).kind === KIND[group]).sort((x, y) => (low ? x.y - y.y : y.y - x.y));
  if (!rows.length) return { headline: 'Robinhood doesn’t show a dividend yield for any of those.', values: [], steps: [] };
  const n = q.has('BIGGEST', 'SMALLEST') ? Math.min(q.nums[0]?.v ?? 1, rows.length) : rows.length;
  const said = rows.slice(0, n).map((r) => `${r.s} (${pct(r.y, 2)})`);
  return { headline: `${n === 1 ? `${said[0]} has your ${low ? 'lowest' : 'highest'} dividend yield` : `Your dividend yields, ${low ? 'lowest' : 'highest'} first: ${joinAnd(said)}`}.`, values: rows.slice(0, n).map((r) => per(r.s, r.y)), steps: rows.map((r) => `${r.s}: ${pct(r.y, 2)}`), notes: low ? ['Holdings that pay no dividend aren’t counted.'] : [], source: yieldSource(book) };
}

/** Yields as money over a shorter time: tag -> [how many in a year, how it's said]. */
const PER = { PERMONTH: [12, 'a month'], BYMONTH: [12, 'a month'], PERQUARTER: [4, 'a quarter'], PERWEEK: [52, 'a week'], PERDAY: [365, 'a day'] };
export const PER_YEAR = (q) => q.has('PERYEAR', ...Object.keys(PER));
export const perOf = (q) => PER[Object.keys(PER).find((t) => q.has(t))] ?? null;

/** "Is my dividend income over $400", "do I make more than 100 a quarter in dividends". */
export function incomeOver(q, book) {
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
export function incomeIfSold(q, book) {
  const syms = q.syms.map((s) => s.symbol);
  for (const s of syms) if (!heldOrSay(book, s)) return notHeld(s);
  const rows = allYields(book);
  const all = rows.reduce((n, p) => n + p.v, 0);
  const gone = rows.filter((p) => syms.includes(p.s)).reduce((n, p) => n + p.v, 0);
  return { headline: `Selling all your ${joinAnd(syms)} would take away about ${money(gone)} a year in dividends. You’d be left with about ${money(all - gone)} of ${money(all)}.`, values: [usd('Less per year', gone), usd('Now per year', all), usd('Left per year', all - gone)], steps: [...rows.map((p) => `${p.s}: ${money(p.v)}`), `${money(all)} − ${money(gone)} = ${money(all - gone)}`], notes: ['An estimate: it assumes today’s yields hold for a year, and that the money isn’t put into something else.'], source: yieldSource(book) };
}

/** A held fund or stock's yield today, and its price: { p, y }. */
export function yieldNow(book, s) {
  const p = heldOrSay(book, s);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its dividend yield.`);
  if (!needDetails(book, 'your dividend yields').holdings[s.symbol]) throw new Decline('missing', `I haven’t read ${s.symbol}’s dividend yield yet.`, { need: { details: true } });
  return { p, y: book.holdings[s.symbol].dividendYield ?? 0 };
}
export const HOLDS = 'An estimate: it assumes today’s price and yield hold for a year.';

/** "How many shares of SCHD for $100 a month": what it takes, and how much of it you have. */
export function incomeGoal(q, book) {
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
export function incomeFrom(q, book) {
  const [s] = q.syms;
  const { p, y } = yieldNow(book, s);
  const [n] = q.nums;
  const amount = n ? (n.unit === 'shares' ? n.v * p.price : n.v) : needHome(book).cash;
  const per1 = perOf(q);
  const year = (amount * y) / 100;
  return { headline: `${n?.unit === 'shares' ? `${qty(n.v)} ${s.symbol}` : `${money(amount)}${n ? '' : ', all your cash,'} in ${s.symbol}`} would pay about ${money(year)} a year in dividends${per1 ? `, ${money(year / per1[0])} ${per1[1]}` : ''}, at today’s yield of ${pct(y, 2)}.`, values: [usd('Per year', year), ...(per1 ? [usd(cap(per1[1]), year / per1[0])] : []), usd('Invested', amount)], steps: [`${money(amount)} × ${pct(y, 2)} = ${money(year)}`], notes: [HOLDS], source: yieldSource(book) };
}

/** "If I sell NVDA and buy SCHD how much more in dividends". */
export function incomeSwap(q, book) {
  const at = q.tokens.findIndex((t) => t.tag === 'BUY');
  const bought = at >= 0 ? q.tokens.slice(at).find((t) => t.tag === 'SYM') : q.syms[1];
  const sold = q.syms.find((s) => s !== bought);
  const [a, b] = [yieldNow(book, sold), yieldNow(book, bought)];
  const [out, into] = [(a.p.value * a.y) / 100, (a.p.value * b.y) / 100];
  return { headline: `Moving all your ${sold.symbol} (${money(a.p.value)}) into ${bought.symbol} would pay about ${money(into)} a year instead of ${money(out)}: ${money(Math.abs(into - out))} ${into >= out ? 'more' : 'less'}.`, values: [usd('Difference per year', into - out), usd(bought.symbol, into), usd(sold.symbol, out)], steps: [`${sold.symbol}: ${money(a.p.value)} × ${pct(a.y, 2)} = ${money(out)}`, `${bought.symbol}: ${money(a.p.value)} × ${pct(b.y, 2)} = ${money(into)}`], notes: [HOLDS, 'Taxes on the sale aren’t counted.'], source: yieldSource(book) };
}

/** "How many KO shares can I buy with this year's dividends". */
export function dividendsBuy(q, book) {
  const [s] = q.syms;
  const p = heldOrSay(book, s);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its price.`);
  const time = periodOf(q, book);
  const got = sum(onRecord(book, time, `your dividends ${time.when}`).filter((a) => a.kind === 'dividend'));
  return { headline: `The ${money(got)} in dividends you received ${time.when} buys ${qty(Math.floor((got / p.price) * 1e4) / 1e4)} ${s.symbol} at today’s ${money(p.price)}.`, values: [num('Shares', got / p.price), usd('Dividends', got), usd('Price', p.price)], steps: [`${money(got)} ÷ ${money(p.price)} = ${qty(got / p.price)}`], notes: periodNotes(book, time), source: historySource(book) };
}

/** Holdings that pay a dividend, or don't, and how much of the account they are. */
export function whoPays(q, book) {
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

/** "Dividends over 12 years if nothing changes": the yearly dividends, that many times. */
export function dividendYears(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  if (sym && !heldOrSay(book, sym)) return notHeld(sym);
  const months = q.time?.unit === 'month' || lows(q, 'PERIODS').some((w) => /^month/.test(w));
  const n = q.time?.n ?? q.nums[0].v;
  const rows = allYields(book).filter((p) => !sym || p.s === sym);
  const year = rows.reduce((x, p) => x + p.v, 0);
  const total = (year * n) / (months ? 12 : 1);
  return { headline: `At today’s yields, ${sym ? `${sym} pays` : 'your holdings pay'} about ${money(year)} a year in dividends. Over ${plural(n, months ? 'month' : 'year')} that comes to ${money(total)}, if nothing changes.`, values: [usd('In all', total), usd('Per year', year)], steps: [...rows.map((p) => `${p.s}: ${pct(p.y, 2)} × ${money(p.value)} = ${money(p.v)}`), `${money(year)} × ${n}${months ? ' ÷ 12' : ''} = ${money(total)}`], notes: ['It assumes today’s yields, prices and share counts, and that nothing is put back in.'], source: yieldSource(book) };
}
