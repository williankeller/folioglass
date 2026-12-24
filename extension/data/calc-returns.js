// Ask's calculations about cost, gains and losses: since you bought, and
// today. What-ifs are in calc-whatif.js. Pure functions; see calculator.js.

import { contributions } from './moves.js';
import { r2, money, signed, pct, spct, qty, joinAnd, plural, upDown, usd, per, num, needHome, needAllReturns, costOf, notHeld, Decline } from './calc-kit.js';
import { incomeThisYear } from './calc-income.js';
import { WHATIFS, KIND, isNow, asRead, groupWord, words, exclusion, saysBut, heldOne, priced, account, costMaybe } from './calc-whatif.js';

export const retStep = (r) => `${r.symbol}: worth ${money(r.value)} − paid ${money(r.cost)} = ${signed(r.totalReturn)}`;
const NOT_COUNTED = 'Dividends and shares you already sold aren’t included, the same as Robinhood’s total return.';
export const strictStocks = (q) => /individual|single|regular/i.test(q.text);
export const sumOf = (rows, k) => r2(rows.reduce((n, r) => n + r2(r[k]), 0));
export const up = (n) => `${upDown(n)} ${money(Math.abs(n))}`;

/** What was paid and gained on every holding still held (all of them, or it declines), narrowed to a kind. */
export function rowsIn(book, groupName) {
  const rows = needAllReturns(book).rows.filter((r) => book.held(r.symbol)).map((r) => ({ ...r, kind: heldOne(book, r.symbol).kind }));
  return groupName ? rows.filter((r) => r.kind === KIND[groupName]) : rows;
}
/** Today's move of every holding, or a decline when one is missing: a total would look complete. */
export function movesToday(book) {
  const a = needHome(book);
  const none = a.positions.filter((p) => p.changePct == null).map((p) => p.symbol);
  if (none.length) throw new Decline('missing', `Robinhood didn’t show today’s change for ${joinAnd(none)}.`, { need: { home: true } });
  const gone = a.positions.filter((p) => p.changePct <= -100).map((p) => p.symbol);
  if (gone.length) throw new Decline('not-in-data', `Robinhood shows ${joinAnd(gone)} down 100% today, so I can’t tell what it was worth yesterday.`);
  return contributions(book.snap, { mode: 'today' }).items.map((i) => ({ symbol: i.symbol, kind: i.kind, dollars: i.dollars, pct: i.pct, before: i.before }));
}
const sinceBought = (book) => rowsIn(book).map((r) => ({ symbol: r.symbol, kind: r.kind, dollars: r.totalReturn, pct: r.totalReturnPct }));
const listed = (rows) => joinAnd(rows.map((r) => `${r.symbol} ${signed(r.dollars)} (${spct(r.pct)})`));

// ---- One or more holdings --------------------------------------------------------------

/** "How much NVDA do I have", but not "how much have I made". */
const asksHolding = (q) => q.has('WORTH') || (q.has('HAVE') && words(q).some((t) => t.tag === 'HAVE' && (!/^have$/.test(t.low) || !new RegExp('\\bhave (i|we|you|my|it|they|to|been|made|gained|lost)\\b').test(q.lower) || /\b(do|did) (i|we)( currently| now)?$/.test(t.gap))));

function holdingReturn(q, book) {
  if (q.syms.length > 1) return holdingReturns(q, book);
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  const r = costOf(book, symbol);
  const wantsAvg = q.has('AVGCOST', 'AVG');
  const wantsCost = q.has('COST', 'INVESTED') && !wantsAvg;
  const wantsGain = q.has('GAIN', 'LOSS', 'UNREALIZED', 'CHANGE') || (q.has('SINCEBUY') && !(wantsAvg || wantsCost)) || !(wantsAvg || wantsCost);
  const paid = wantsAvg ? `You paid ${money(r.averageCost)} ${p.kind === 'crypto' ? 'a coin' : 'a share'} on average for ${symbol}` : `You paid ${money(r.cost)} for your ${symbol}`;
  const wrongWay = q.has('LOSS') && !q.has('GAIN') ? r.totalReturn > 0 : q.has('GAIN') && !q.has('LOSS') && words(q).some((t) => /^(made|make|making|earned|gained|profit|profits|gain|gains|ahead)$/.test(t.low)) && r.totalReturn < 0;
  const ret = `${up(r.totalReturn)} (${spct(r.totalReturnPct)})`;
  const own = asksHolding(q) ? `You have ${qty(p.quantity)} ${symbol}, worth ${money(p.value)}. ` : '';
  const gain = wrongWay ? `You haven’t ${q.has('LOSS') ? 'lost' : 'made'} money on ${symbol}: you’re ${ret} since you bought.` : `You’re ${ret} on ${symbol} since you bought.`;
  return {
    headline: own + ((wantsAvg || wantsCost) ? wantsGain ? `${paid}, and you’re ${ret}.` : `${paid}.` : gain),
    values: [...(own ? [usd(`${symbol} value`, p.value), num(`${symbol} shares`, p.quantity)] : []), ...(wantsAvg ? [usd(`${symbol} average cost`, r.averageCost)] : []), ...(wantsCost ? [usd(`${symbol} cost`, r.cost)] : []),
      ...(wantsGain ? [usd(`${symbol} total return`, r.totalReturn), per(`${symbol} total return`, r.totalReturnPct)] : [])],
    steps: [`${qty(r.shares)} × ${money(r.averageCost)} average cost = ${money(r.cost)} paid`, retStep(r), `${signed(r.totalReturn)} ÷ ${money(r.cost)} = ${spct(r.totalReturnPct, 2)}`],
    notes: [NOT_COUNTED], source: asRead(book),
  };
}

/** Several holdings: compared when the question compares them, otherwise each and together. */
function holdingReturns(q, book) {
  const missing = q.syms.filter((s) => !heldOne(book, s.symbol)).map((s) => s.symbol);
  if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}.`);
  const rows = q.syms.map((s) => { const r = costOf(book, s.symbol); return { ...r, dollars: r.totalReturn, pct: r.totalReturnPct }; });
  const steps = [...rows.map(retStep)];
  if (q.has('AVGCOST', 'AVG')) return { headline: `Your average cost: ${joinAnd(rows.map((r) => `${r.symbol} ${money(r.averageCost)}`))}.`, values: rows.map((r) => usd(`${r.symbol} average cost`, r.averageCost)), steps: rows.map((r) => `${money(r.cost)} ÷ ${qty(r.shares)} ${r.symbol} = ${money(r.averageCost)}`), source: asRead(book) };
  if (q.has('MORE', 'LESS', 'THAN', 'WHICH', 'BIGGEST', 'SMALLEST', 'DIFF')) {
    const [x] = [...rows].sort((a, b) => b.dollars - a.dollars);
    const [y] = [...rows].sort((a, b) => b.pct - a.pct);
    const values = rows.flatMap((r) => [usd(r.symbol, r.dollars), per(r.symbol, r.pct)]);
    const diff = rows.length === 2 ? r2(Math.abs(rows[0].dollars - rows[1].dollars)) : null;
    return { headline: `${x.symbol} has done better since you bought${x === y ? '' : ' in dollars'}${diff != null ? `, by ${money(diff)}` : ''}${x === y ? '' : `, but ${y.symbol} in percent`}: ${listed([...rows].sort((a, b) => b.dollars - a.dollars))}.`, values: [...values, ...(diff != null ? [usd('Difference', diff)] : [])], steps, notes: ['Each figure is since you bought that holding, so the periods differ.'], source: asRead(book) };
  }
  const cost = sumOf(rows, 'cost');
  const ret = sumOf(rows, 'dollars');
  const justCost = q.has('COST', 'INVESTED') && !q.has('GAIN', 'LOSS');
  return {
    headline: justCost ? `You paid ${money(cost)} for ${joinAnd(rows.map((r) => `${r.symbol} (${money(r.cost)})`))}.` : `You’re ${up(ret)} (${spct((ret / cost) * 100)}) on ${joinAnd(rows.map((r) => r.symbol))} together since you bought: ${listed(rows)}.`,
    values: justCost ? [usd('Paid', cost), ...rows.map((r) => usd(`${r.symbol} cost`, r.cost))] : [usd('Together', ret), per('Together', (ret / cost) * 100), ...rows.flatMap((r) => [usd(r.symbol, r.dollars), per(r.symbol, r.pct)])],
    steps: [...steps, `Added up: ${signed(ret)} on ${money(cost)} paid = ${spct((ret / cost) * 100, 2)}`], notes: [NOT_COUNTED], source: asRead(book),
  };
}

/** "How far is Disney from my cost": its price against the average cost. */
function fromCost(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  const r = costOf(book, symbol);
  const d = r2(p.price - r.averageCost);
  const c = (p.price / r.averageCost - 1) * 100;
  return { headline: `${symbol} is at ${money(p.price)}, ${money(Math.abs(d))} (${pct(Math.abs(c))}) ${d < 0 ? 'below' : 'above'} your average cost of ${money(r.averageCost)}.`, values: [usd('Difference a share', d), per('Difference', c), usd(`${symbol} price`, p.price), usd(`${symbol} average cost`, r.averageCost)], steps: [`${money(p.price)} − ${money(r.averageCost)} = ${signed(d)}`, `${signed(d)} ÷ ${money(r.averageCost)} = ${spct(c, 2)}`], source: asRead(book) };
}

/** "Up today and overall": two periods, so an answer needs both. */
const bothPeriods = (q) => /\btoday and (overall|in total|total|all time|since)\b|\b(overall|in total|total|all time) and today\b/.test(q.lower);
/** "Gains and losses": both sides, not the net. */
const bothSides = (q) => /\bgains? and (my |total |all |unrealized )*loss(es)?\b|\bloss(es)? and (my |total |all |unrealized )*gains?\b/.test(q.lower);
/** "How is Apple": today and since you bought. */
function howIs(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  const today = todayMove({ ...q, syms: q.syms, groups: [], has: () => false }, book);
  const r = costMaybe(book, symbol);
  if (!r || (q.time && !bothPeriods(q))) return today;
  return { headline: `${today.headline} You’re ${up(r.totalReturn)} (${spct(r.totalReturnPct)}) on it since you bought.`, values: [...today.values, usd(`${symbol} total return`, r.totalReturn), per(`${symbol} total return`, r.totalReturnPct)], steps: [...today.steps, retStep(r)], source: asRead(book) };
}

// ---- Everything, or a group -------------------------------------------------------------

function totalReturn(q, book) {
  const g = q.groups.length && !exclusion(q)?.s ? q.groups[0] : exclusion(q)?.rest?.find((t) => t.tag === 'GROUP')?.group ?? null;
  const out = exclusion(q);
  const rows = rowsIn(book, g).filter((r) => !out.skip(r));
  const what = `${g ? `your ${groupWord(g, 'individual')}` : 'what you hold now'}${out.label ? `, leaving out ${out.label}` : ''}`;
  if (!rows.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [], steps: [] };
  const ret = sumOf(rows, 'totalReturn');
  const cost = sumOf(rows, 'cost');
  const p = (ret / cost) * 100;
  const wantsCost = q.has('COST', 'INVESTED');
  const wantsGain = q.has('GAIN', 'LOSS') || !wantsCost;
  const s = book.snap.today;
  const vague = !g && !out.label && s && /^(HOWMUCH )?(HAVE )?((PORTFOLIO|HOLDINGS|TOTAL) )?(GAIN|LOSS)( PORTFOLIO| HOLDINGS)?( (GAIN|LOSS))?$/.test(q.tags) && words(q).every((t) => !['GAIN', 'LOSS'].includes(t.tag) || /^(doing.*|up|down|up or down|perform|performing.*)$/.test(t.low));
  const down = rows.filter((r) => r.totalReturn < 0).sort((x, y) => x.totalReturn - y.totalReturn).map((r) => ({ symbol: r.symbol, dollars: r.totalReturn, pct: r.totalReturnPct }));
  const lost = sumOf(down, 'dollars');
  const main = `${up(ret)} (${spct(p)}) on ${what}, since you bought`;
  let headline = `You’re ${main}.`;
  const values = [usd('Total return', ret), per('Total return', p)];
  if (q.has('LOSS') && !q.has('GAIN')) {
    const none = !down.length ? ' None of them are down.' : ` ${down.length === 1 ? 'Only' : 'These are'} down${down.length === 1 ? '' : `, ${money(-lost)} together`}: ${listed(down)}.`;
    const asked = /^(did|have|has|am|are|is) /.test(q.lower);
    // "Am I down on anything" is not a plain no while something is down.
    const lead = asked && (!down.length || /\beverything\b|all my money/.test(q.lower)) ? 'No, you haven’t lost money overall' : 'Overall you haven’t lost money';
    headline = (ret >= 0 ? `${lead}: you’re ${main}.` : `${asked && !/\ball\b|everything/.test(q.lower) ? 'Yes: y' : 'Y'}ou’re ${main}.`) + none;
    if (down.length) values.push(usd('Down together', lost), ...down.map((r) => usd(r.symbol, r.dollars)));
  }
  if (wantsCost) { headline = `You paid ${money(cost)} for ${g || out.label ? what.replace(/^what you hold now/, 'what you hold') : 'everything you hold now'}.${wantsGain ? ` ${headline}` : ''}`; values.unshift(usd('Paid', cost)); }
  if (wantsCost && !wantsGain) values.length = 1;
  if (asksHolding(q)) {
    const value = g || out.label ? sumOf(rows.map((r) => ({ v: heldOne(book, r.symbol).value })), 'v') : account(book).value;
    headline = `${g ? `Your ${groupWord(g, 'individual')} (${joinAnd(rows.map((r) => r.symbol))}) ${g === 'Crypto' ? 'is' : 'are'}` : out.label ? 'They’re' : 'Your account is'} worth ${money(value)}. ${headline}`;
    values.unshift(usd('Value', value));
  }
  const etfs = g === 'Stocks' && !out.label && !strictStocks(q) ? rowsIn(book).filter((r) => r.kind !== 'crypto') : [];
  const notes = [NOT_COUNTED];
  if (etfs.length > rows.length) notes.push(`Counting your ETFs too, it’s ${wantsCost && !wantsGain ? money(sumOf(etfs, 'cost')) : `${signed(sumOf(etfs, 'totalReturn'))} (${spct((sumOf(etfs, 'totalReturn') / sumOf(etfs, 'cost')) * 100)})`}.`);
  // "What have I earned" can mean the income too: say it on its own.
  if (!g && !out.label && !wantsCost && !q.has('LOSS') && words(q).some((t) => /^(earn|earned|make|made|making)$/.test(t.low))) {
    const got = incomeThisYear(book);
    if (got > 0) { headline += ` Apart from that, you received ${money(got)} this year in dividends, interest and stock lending.`; values.push(usd('Income this year', got)); }
  }
  if (vague) { headline += ` Today: ${signed(s.amount)} (${spct(s.pct, 2)}).`; values.push(usd('Today', s.amount)); }
  return { headline, values, steps: [...rows.map(retStep), `Added up: ${signed(ret)} on ${money(cost)} paid = ${spct(p, 2)}`], notes, source: asRead(book) };
}

/** Average return of the holdings: each counting the same, and weighted by what was paid. */
function averageReturn(q, book) {
  const g = q.groups[0];
  const side = q.has('WINNERS') || (q.has('GAIN') && words(q).some((t) => /^(winning|profitable|in the green)$/.test(t.low))) ? 1 : words(q).some((t) => /^(losers|loser|loss|losses|losing|lost)$/.test(t.low)) ? -1 : 0;
  const rows = rowsIn(book, g).filter((r) => !side || Math.sign(r.totalReturn) === side);
  const what = `${side ? (side > 0 ? 'holdings that are up' : 'holdings that are down') : g ? groupWord(g, 'individual') : 'holdings'}`;
  if (!rows.length) return { headline: `You have no ${what}.`, values: [], steps: [] };
  const ret = sumOf(rows, 'totalReturn'); const cost = sumOf(rows, 'cost');
  const each = rows.reduce((n, r) => n + r.totalReturnPct, 0) / rows.length;
  const w = (ret / cost) * 100;
  return {
    headline: `Your ${rows.length} ${what}${g && side ? ` in ${groupWord(g, 'individual')}` : ''} average ${signed(ret / rows.length)} and ${spct(each)} each since you bought. Weighted by what you paid, it’s ${spct(w)}.`,
    values: [usd('Average', ret / rows.length), per('Average, each the same', each), per('Weighted by cost', w)],
    steps: [...rows.map((r) => `${r.symbol}: ${signed(r.totalReturn)} (${spct(r.totalReturnPct, 2)})`), `${signed(ret)} ÷ ${rows.length} = ${signed(ret / rows.length)}`, `Percents added up ÷ ${rows.length} = ${spct(each, 2)}`, `${signed(ret)} ÷ ${money(cost)} paid = ${spct(w, 2)}`], notes: [NOT_COUNTED], source: asRead(book),
  };
}

// ---- Shares of the gains ------------------------------------------------------------------

const RATIO = /\b(how much|percent|percentage|percents|pct|%|portion|share|part|fraction|proportion|slice|weight) of\b/;
/** "What part of X is Y": X and Y, and which of them is the gain. Null when the question isn't one. */
function ratio(q) {
  if (!RATIO.test(q.lower) || q.has('AVG')) return null;
  const list = words(q).filter((t) => !['PCT', 'HOWMUCH', 'TOTAL', 'ALL', 'HAVE', 'UNREALIZED'].includes(t.tag));
  const [x, ...rest] = list;
  const money2 = (t) => (t.tag === 'GAIN' || t.tag === 'LOSS') && /^(gain|gains|profit|profits|returns|return|total gain|total gains|total profit|loss|losses|total loss|total losses)$/.test(t.low);
  if (!x || !rest.length) return 'other';
  if (money2(x) && rest.every((t) => ['SYM', 'GROUP'].includes(t.tag))) return { kind: 'from', loss: x.tag === 'LOSS' };
  if (['PORTFOLIO', 'SYM', 'GROUP', 'HOLDINGS', 'INVESTED'].includes(x.tag) && rest.length === 1 && money2(rest[0]) && rest[0].tag === 'GAIN') return { kind: 'in', x };
  const noun = list.findLast((t) => ['HOLDINGS', 'GROUP'].includes(t.tag));
  if (noun && list.every((t) => ['HOLDINGS', 'GROUP', 'GAIN', 'LOSS', 'TIME', 'WINNERS'].includes(t.tag)) && !/how much/.test(q.lower) && list.some((t) => /^(up|down|in the green|in profit|profitable|losing|making|winning|winner|winners|loser|losers|in the red|red|underwater|under water|negative|ahead|behind)$/.test(t.low)) && !(q.has('GAIN') && q.has('LOSS'))) return { kind: 'count' };
  return 'other';
}

function gainShare(q, book) {
  const f = ratio(q);
  if (f.kind === 'count') return sideList(q, book);
  if (f.kind === 'in') {
    const rows = f.x.tag === 'SYM' ? [costOf(book, f.x.symbol)].filter(() => { if (!heldOne(book, f.x.symbol)) throw new Decline('not-in-data', `You don’t hold ${f.x.symbol}.`); return true; }) : rowsIn(book, f.x.group);
    if (!rows.length) return { headline: `You don’t hold any ${groupWord(f.x.group)}.`, values: [], steps: [] };
    const gain = sumOf(rows, 'totalReturn');
    const whole = f.x.tag === 'PORTFOLIO' ? account(book).value : sumOf(rows.map((r) => ({ v: heldOne(book, r.symbol).value })), 'v');
    const name = f.x.tag === 'SYM' ? f.x.symbol : f.x.tag === 'GROUP' ? groupWord(f.x.group, 'individual') : f.x.tag === 'PORTFOLIO' ? 'account' : 'holdings';
    if (gain <= 0) return { headline: `None of it: you’re ${up(gain)} on your ${name} since you bought.`, values: [usd('Total return', gain)], steps: rows.map(retStep), source: asRead(book) };
    const share = (gain / whole) * 100;
    return { headline: `${pct(share)} of your ${name} is profit: ${money(gain)} of ${money(whole)}.`, values: [per('Profit share', share), usd('Total return', gain), usd('Value', whole)], steps: [...rows.map(retStep), `${money(gain)} ÷ ${money(whole)} = ${pct(share, 2)}`], notes: ['Profit here is what your holdings are worth now over what you paid for them. Dividends and past sales aren’t counted.'], source: asRead(book) };
  }
  const all = rowsIn(book).filter((r) => !f.loss || r.totalReturn < 0);
  for (const s of q.syms) if (!heldOne(book, s.symbol)) throw new Decline('not-in-data', `You don’t hold ${s.symbol}.`);
  const mine = all.filter((r) => q.syms.some((s) => s.symbol === r.symbol) || q.groups.some((g) => KIND[g] === r.kind));
  const total = sumOf(all, 'totalReturn');
  const part = sumOf(mine, 'totalReturn');
  const who = joinAnd([...q.syms.map((s) => s.symbol), ...[...new Set(q.groups)].map((g) => groupWord(g, 'individual'))]);
  if (f.loss ? part >= 0 : total <= 0 || part <= 0) return { headline: f.loss ? `None: ${who} isn’t down since you bought.` : total <= 0 ? `There’s no gain to share out: you’re ${up(total)} overall since you bought.` : `None: you’re ${up(part)} on ${who} since you bought.`, values: [usd(who, part), usd('Total return', total)], steps: all.map(retStep), source: asRead(book) };
  const share = (part / total) * 100;
  return { headline: `${who} ${q.syms.length + new Set(q.groups).size > 1 || q.groups.some((g) => g !== 'Crypto') ? 'are' : 'is'} ${pct(share)} of your ${f.loss ? 'losses' : 'total gain'}: ${money(Math.abs(part))} of ${money(Math.abs(total))} since you bought.`, values: [per('Share', share), usd(who, part), usd('Total return', total)], steps: [...all.map(retStep), `${money(Math.abs(part))} ÷ ${money(Math.abs(total))} = ${pct(share, 2)}`], notes: f.loss ? ['Counting only the holdings that are down.'] : all.some((r) => r.totalReturn < 0) ? ['The total is after the holdings that are down.'] : [], source: asRead(book) };
}

// ---- Today --------------------------------------------------------------------------------

export function todayMove(q, book) {
  const a = needHome(book);
  if (q.syms.length) {
    const ps = q.syms.map((s) => ({ s, p: heldOne(book, s.symbol) }));
    const missing = ps.filter((x) => !x.p).map((x) => x.s.symbol);
    if (missing.length === 1 && ps.length === 1) return notHeld(missing[0]);
    if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}.`);
    const rows = ps.map(({ p }) => {
      priced(p);
      if (p.changePct == null || p.changePct <= -100) throw new Decline('missing', `Robinhood didn’t show today’s change for ${p.symbol}.`, { need: { home: true } });
      const m = contributions(book.snap, { mode: 'today' }).items.find((i) => i.symbol === p.symbol && i.kind === p.kind);
      return { symbol: p.symbol, dollars: m.dollars, pct: p.changePct, before: m.before, p };
    });
    const steps = rows.flatMap(({ p, dollars, before }) => [`Yesterday’s value: ${money(p.value)} ÷ (1 ${p.changePct < 0 ? '−' : '+'} ${pct(Math.abs(p.changePct), 2)}) = ${money(before)}`, `${money(p.value)} − ${money(before)} = ${signed(dollars)}`]);
    if (rows.length === 1) {
      const [{ p, symbol, dollars }] = rows;
      const was = p.price / (1 + p.changePct / 100);
      return { headline: `${symbol} is ${upDown(p.changePct)} ${pct(Math.abs(p.changePct), 2)} today${q.has('PRICE') ? `, at ${money(p.price)}, from ${money(was)}` : ''}: ${signed(dollars)} on your ${money(p.value)}.`, values: [per(`${symbol} today`, p.changePct), usd(`${symbol} today`, dollars), ...(q.has('PRICE') ? [usd(`${symbol} price`, p.price), { label: 'Change in the price', v: p.price - was, unit: 'usd' }, usd('Price before', was)] : [])], steps };
    }
    const t = sumOf(rows, 'dollars');
    return { headline: `Today: ${joinAnd(rows.map((r) => `${r.symbol} ${signed(r.dollars)} (${spct(r.pct, 2)})`))}. Together ${signed(t)}.`, values: [usd('Together', t), ...rows.flatMap((r) => [usd(`${r.symbol} today`, r.dollars), per(`${r.symbol} today`, r.pct)])], steps };
  }
  if (q.groups.length) {
    const [name] = q.groups;
    const g = a.groups.find((x) => x.name === name);
    if (!g) return { headline: `You don’t hold any ${groupWord(name)}.`, values: [usd('Today', 0)], steps: [] };
    const all = movesToday(book);
    const items = all.filter((i) => i.kind === KIND[name]);
    const t = sumOf(items, 'dollars');
    const notes = [];
    const wide = all.filter((i) => i.kind !== 'crypto');
    if (name === 'Stocks' && !strictStocks(q) && wide.length > items.length) notes.push(`Counting your ETFs too, it’s ${signed(sumOf(wide, 'dollars'))}.`);
    // "My stocks" is often everything you hold, so say that as well.
    const all1 = name === 'Stocks' && !strictStocks(q) && all.length > items.length ? book.snap.today : null;
    return { headline: `Your ${groupWord(name, 'individual')} ${name === 'Crypto' ? 'is' : 'are'} ${up(t)} (${spct(g.changePct, 2)}) today.${all1 ? ` Your whole account is ${up(all1.amount)} (${spct(all1.pct, 2)}).` : ''}`, values: [usd('Today', t), per('Today', g.changePct), ...(all1 ? [usd('Whole account today', all1.amount), per('Whole account today', all1.pct)] : [])], steps: items.map((i) => `${i.symbol} ${signed(i.dollars)} (${spct(i.pct, 2)})`), notes };
  }
  const s = book.snap.today;
  if (!s) throw new Decline('missing', 'I couldn’t find today’s change on the home page.', { need: { home: true } });
  const top = contributions(book.snap, { mode: 'today' }).items.filter((i) => Number.isFinite(i.dollars)).slice(0, 3);
  const lead = q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') && s.amount > 0 ? 'You haven’t lost money today: you’re' : 'You’re';
  return {
    headline: `${lead} ${up(s.amount)} (${spct(s.pct, 2)}) today.`,
    values: [usd('Today', s.amount), per('Today', s.pct)],
    steps: [`Robinhood’s own figure on your home page: ${signed(s.amount)} (${spct(s.pct, 2)})`, `Biggest moves: ${top.map((i) => `${i.symbol} ${signed(i.dollars)}`).join(', ')}`],
  };
}

/** What moved the account today: the biggest moves either way, or only the ones that hurt or helped. */
function moversToday(q, book) {
  const all = movesToday(book);
  const g = q.groups[0];
  const pool = !g ? all : g === 'Stocks' && !strictStocks(q) ? all : all.filter((i) => i.kind === KIND[g]);
  const low = words(q).filter((t) => t.tag === 'MOVERS').map((t) => t.low).join(' ');
  const hurt = /\b(hurt|hurting|drag|dragging|dragged)\b/.test(low) || q.has('LOSS', 'FALL');
  const helped = /\b(helped|helping|contributed)\b/.test(low) || q.has('GAIN', 'RISE');
  if (hurt && helped) throw new Decline('unclear', 'Do you mean what helped, or what hurt?');
  const items = pool.filter((i) => (hurt ? i.dollars < 0 : helped ? i.dollars > 0 : i.dollars !== 0));
  if (!items.length) return { headline: `Nothing you hold ${hurt ? 'lost you money' : helped ? 'made you money' : 'moved'} today.`, values: [usd('Today', 0)], steps: [] };
  const n = Math.min(q.nums[0]?.v ?? 3, items.length);
  const top = items.slice(0, n);
  return {
    headline: `${hurt ? 'What hurt you most today' : helped ? 'What helped you most today' : 'The biggest moves today'}: ${listed(top)}.${book.snap.today && !g ? ` In all, you’re ${up(book.snap.today.amount)}.` : ''}`,
    values: [...top.flatMap((x) => [usd(x.symbol, x.dollars), per(x.symbol, x.pct)]), ...(book.snap.today && !g ? [usd('Today', book.snap.today.amount)] : [])], steps: pool.map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct, 2)})`), about: top.length === 1 ? top[0].symbol : null,
  };
}

// ---- Best and worst ---------------------------------------------------------------------------

/** Best or worst: by dollars and by percent, naming both when they differ. */
export function bestWorst(items, worst, period, { n = 1 } = {}) {
  const sort = (k) => [...items].sort((x, y) => (worst ? x[k] - y[k] : y[k] - x[k]));
  const byD = sort('dollars').slice(0, n);
  const byP = sort('pct').slice(0, n);
  const word = worst ? 'worst' : 'best';
  const it = (x) => `${x.symbol} ${signed(x.dollars)} (${spct(x.pct)})`;
  if (n > 1) {
    const same = byD.map((x) => x.symbol).join() === byP.map((x) => x.symbol).join();
    return { headline: `Your ${n} ${word} ${period}${same ? '' : ', in dollars'}: ${joinAnd(byD.map(it))}.${same ? '' : ` In percent: ${joinAnd(byP.map(it))}.`}`, values: byD.flatMap((x) => [usd(x.symbol, x.dollars), per(x.symbol, x.pct)]) };
  }
  const [d] = byD; const [p] = byP;
  const none = worst ? d.dollars >= 0 : d.dollars <= 0;
  const lead = none ? `None of them ${worst ? 'lost' : 'made'} money ${period}. The ${worst ? 'weakest' : 'strongest'} is ${it(d)}.`
    : `${d.symbol} ${worst ? 'lost' : 'made'} you the most ${period}: ${signed(d.dollars)} (${spct(d.pct)}).`;
  return {
    headline: d.symbol === p.symbol ? lead : `${lead} In percent it’s ${p.symbol}: ${spct(p.pct)} (${signed(p.dollars)}).`,
    values: [usd(d.symbol, d.dollars), per(d.symbol, d.pct), ...(d.symbol === p.symbol ? [] : [per(p.symbol, p.pct), usd(p.symbol, p.dollars)])],
  };
}

/** The smallest gain, or the smallest loss. */
function least(items, losing, period, n) {
  const pool = items.filter((i) => (losing ? i.dollars < 0 : i.dollars > 0)).sort((x, y) => Math.abs(x.dollars) - Math.abs(y.dollars));
  const word = losing ? 'loss' : 'gain';
  if (!pool.length) return { headline: `None of them ${losing ? 'lost' : 'made'} money ${period}.`, values: [num('Holdings', 0)] };
  const list = pool.slice(0, n);
  const byP = [...pool].sort((x, y) => Math.abs(x.pct) - Math.abs(y.pct)).slice(0, n);
  const under = losing ? [] : items.filter((i) => i.dollars < 0).sort((x, y) => x.dollars - y.dollars);
  return {
    headline: `${n > 1 ? `Your ${list.length} smallest ${losing ? 'losses' : 'gains'}` : `The smallest ${word}`} ${period} ${n > 1 ? 'are' : 'is'} ${listed(list)}.${byP.map((x) => x.symbol).sort().join() === list.map((x) => x.symbol).sort().join() ? '' : ` In percent: ${listed(byP)}.`}${under.length ? ` ${plural(under.length, 'holding')} ${under.length === 1 ? 'is' : 'are'} down, ${under[0].symbol} the most: ${signed(under[0].dollars)}.` : ''}`,
    values: [...list.flatMap((x) => [usd(x.symbol, x.dollars), per(x.symbol, x.pct)]), ...byP.filter((x) => !list.includes(x)).flatMap((x) => [per(x.symbol, x.pct), usd(x.symbol, x.dollars)]), ...under.slice(0, 1).map((x) => usd(x.symbol, x.dollars))],
  };
}

/** Which end of the ranking a question asks for: { best, worst, least: 'gain' | 'loss' | null }. */
function ends(q) {
  const list = words(q);
  const low = (tag, re) => list.some((t) => t.tag === tag && re.test(t.low));
  const loser = low('LOSS', /^(loser|losers)$/);
  const small = q.has('SMALLEST');
  if (small && !low('SMALLEST', /^(worst|lowest|bottom)$/)) {
    // "Least profitable" is the worst one; "gained the least" is the smallest gain.
    if (low('GAIN', /^(profitable|performing|performance|return|returns)$/)) return { best: false, worst: true, least: null };
    return { best: false, worst: false, least: q.has('LOSS', 'FALL', 'WORSTS') ? 'loss' : 'gain' };
  }
  const worst = q.has('WORSTS') || (small && !(low('SMALLEST', /^lowest$/) && q.has('LOSS'))) || loser || (q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE'));
  const best = q.has('WINNERS') || low('BIGGEST', /^best$/) || (q.has('GAIN', 'RISE') && !q.has('LOSS', 'FALL') && !worst);
  return { best, worst, least: small && low('SMALLEST', /^lowest$/) && q.has('LOSS') ? 'loss' : null };
}

function extremes(q, book) {
  const g = q.groups[0];
  const today = !!q.time?.today;
  const when = today ? 'today' : 'since you bought';
  const all = today ? movesToday(book) : sinceBought(book);
  const strict = g === 'Stocks' && strictStocks(q);
  const items = g && (g !== 'Stocks' || strict) ? all.filter((i) => i.kind === KIND[g]) : all;
  if (!items.length) return { headline: `You don’t hold any ${groupWord(g, q.text)}.`, values: [num('Holdings', 0)], steps: [] };
  const many = words(q).some((t) => /^(winners|gainers|losers|biggest losers|best performers|top performers|worst performers)$/.test(t.low));
  const want = q.nums[0]?.v ?? (many ? 3 : 1);
  const { best, worst, least: small } = ends(q);
  // "My biggest losers", without a number: only the ones that are down.
  const cap = (pool, lose) => (q.nums[0] || want === 1 ? Math.min(want, pool.length) : Math.max(1, Math.min(want, pool.filter((i) => (lose ? i.dollars < 0 : i.dollars > 0)).length)));
  const pick = (pool) => {
    const n = Math.min(want, pool.length);
    if (small) return least(pool, small === 'loss', when, n);
    const outs = [...(best ? [bestWorst(pool, false, when, { n: cap(pool, false) })] : []), ...(worst ? [bestWorst(pool, true, when, { n: cap(pool, true) })] : [])];
    return { headline: outs.map((o) => o.headline).join(' '), values: outs.flatMap((o) => o.values) };
  };
  const out = pick(items);
  const notes = [];
  if (g === 'Stocks' && !strict) {
    // "Which stock": the answer covers every holding; say so if individual stocks alone would differ.
    const stocks = all.filter((i) => i.kind === 'stock');
    const only = stocks.length ? pick(stocks) : null;
    if (only && only.headline !== out.headline) notes.push(`Individual stocks only: ${only.headline}`);
  }
  return { ...out, notes, steps: [...items].sort((x, y) => y.dollars - x.dollars).map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct)})`), ...(today ? {} : { source: asRead(book) }) };
}

/** "How much is my biggest position up": the holding picked by size, then its return. */
function bySize(q, book) {
  const a = needHome(book);
  const g = q.groups[0];
  const small = q.has('SMALLEST');
  const pool = a.positions.filter((p) => !g || p.kind === KIND[g] || (g === 'Stocks' && !strictStocks(q) && p.kind === 'etf'));
  if (!pool.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [], steps: [] };
  const p = small ? pool.at(-1) : pool[0];
  const x = { ...q, syms: [{ tag: 'SYM', symbol: p.symbol }], groups: [], has: (...t) => q.has(...t.filter((k) => !['HAVE', 'WORTH'].includes(k))) };
  const out = q.time?.today ? todayMove(x, book) : holdingReturn(x, book);
  const name = g ? groupWord(g).replace(/s$/, '') : 'holding';
  return { ...out, headline: `Your ${small ? 'smallest' : 'biggest'} ${name} is ${p.symbol}, worth ${money(p.value)}. ${out.headline}`, values: [...out.values, usd(`${p.symbol} value`, p.value)], about: p.symbol };
}
/** BIGGEST describes the holding ("my biggest position is up"), not the gain ("my biggest stock gain"). */
const sizesHolding = (q) => {
  const list = words(q);
  const at = list.findIndex((t) => t.tag === 'BIGGEST' || t.tag === 'SMALLEST');
  if (at < 0 || list.filter((t) => ['BIGGEST', 'SMALLEST'].includes(t.tag)).length > 1 || !/^(biggest|largest|top|main|heaviest|number one|#1|smallest|tiniest)$/.test(list[at].low)) return false;
  const noun = list[at + 1];
  const next = list[at + 2];
  return ['HOLDINGS', 'GROUP', 'COMPANY'].includes(noun?.tag) && !/s$/.test(noun.low.replace(/^crypto$/, 's')) && !(next && next.gap === '' && ['GAIN', 'LOSS', 'WINNERS', 'RISE', 'FALL'].includes(next.tag) && /^(gain|gains|gainer|loss|losses|loser|losers|winner|winners|return|returns|profit|profits|increase|decrease|drop|jump|decline|dip|rally|performance|performer)$/.test(next.low));
};

/** Which holding was paid the most, or least, for. */
function costRank(q, book) {
  const g = q.groups[0];
  const rows = (g === 'Stocks' && !strictStocks(q) ? rowsIn(book) : rowsIn(book, g)).sort((x, y) => (q.has('SMALLEST') ? x.cost - y.cost : y.cost - x.cost));
  if (!rows.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [], steps: [] };
  const list = rows.slice(0, Math.min(q.nums[0]?.v ?? 1, rows.length));
  return { headline: `You paid the ${q.has('SMALLEST') ? 'least' : 'most'} for ${joinAnd(list.map((r) => `${r.symbol} (${money(r.cost)})`))}.`, values: list.map((r) => usd(`${r.symbol} cost`, r.cost)), steps: rows.map((r) => `${r.symbol}: ${qty(r.shares)} × ${money(r.averageCost)} = ${money(r.cost)}`), notes: ['For the shares you hold now, all of them together.'], source: asRead(book), about: list.length === 1 ? list[0].symbol : null };
}

// ---- Lists ------------------------------------------------------------------------------------

/** What is up, what is down, or every holding's return. */
function sideList(q, book) {
  const today = !!q.time?.today;
  const g = q.groups[0];
  const when = today ? 'today' : 'since you bought';
  const all = today ? movesToday(book) : sinceBought(book);
  const strict = g && (g !== 'Stocks' || strictStocks(q));
  const pool = strict ? all.filter((i) => i.kind === KIND[g]) : all;
  if (!pool.length) return { headline: `You don’t hold any ${groupWord(g, q.text)}.`, values: [num('Holdings', 0)], steps: [] };
  const losing = q.has('LOSS', 'FALL'); const winning = q.has('GAIN', 'RISE', 'WINNERS');
  const every = q.has('LIST') && (EACH.test(q.lower) || (winning && losing));
  // "Up more than 50%".
  const limit = q.nums[0]?.v ?? null;
  const within = (r) => limit == null || (q.has('OVER') ? Math.abs(r.pct) > limit : Math.abs(r.pct) < limit);
  const than = limit == null ? '' : ` ${q.has('OVER') ? 'more' : 'less'} than ${limit}%`;
  const noun = (n) => (strict ? (g === 'Crypto' ? 'crypto holding' : g === 'ETFs' ? 'ETF' : 'individual stock') : 'holding') + (n === 1 ? '' : 's');
  const side = (rows, lose) => {
    const list = rows.filter((r) => (lose ? r.dollars < 0 : r.dollars > 0) && within(r)).sort((x, y) => Math.abs(y.dollars) - Math.abs(x.dollars));
    const total = sumOf(list, 'dollars');
    const share = q.has('PCT') ? `${pct((list.length / rows.length) * 100)} of them: ` : '';
    return { list, total, text: list.length ? `${share}${list.length}${q.has('PCT') ? ` of ${rows.length}` : ''} ${noun(q.has('PCT') ? rows.length : list.length)} ${list.length === 1 ? 'is' : 'are'} ${lose ? 'down' : 'up'}${than} ${when}: ${listed(list)}.${list.length > 1 ? ` Together ${signed(total)}.` : ''}` : `None of your ${noun(2)} are ${lose ? 'down' : 'up'}${than} ${when}.` };
  };
  const notes = [];
  const source = today ? {} : { source: asRead(book) };
  if (every) {
    const rows = [...pool].sort((x, y) => y.dollars - x.dollars);
    const total = sumOf(rows, 'dollars');
    return { headline: `${today ? 'Today' : 'Since you bought'}: ${listed(rows)}. Together ${signed(total)}.`, values: [usd('Together', total), ...rows.flatMap((r) => [usd(r.symbol, r.dollars), per(r.symbol, r.pct)])], steps: rows.map((r) => `${r.symbol}: ${signed(r.dollars)} (${spct(r.pct, 2)})`), ...source };
  }
  const sides = [...(winning ? [false] : []), ...(losing ? [true] : [])];
  const outs = sides.map((lose) => side(pool, lose));
  if (g === 'Stocks' && !strict) for (const lose of sides) { const x = side(pool.filter((i) => i.kind === 'stock'), lose); const y = outs[sides.indexOf(lose)]; if (x.list.length !== y.list.length) notes.push(`Individual stocks only: ${x.list.length ? `${x.list.length}, ${joinAnd(x.list.map((r) => r.symbol))}, together ${signed(x.total)}` : 'none'}.`); }
  return {
    headline: outs.map((o) => o.text).join(' '),
    values: outs.flatMap((o) => [num('Holdings', o.list.length), usd('Together', o.total), ...(q.has('PCT') ? [per('Share of holdings', (o.list.length / pool.length) * 100)] : []), ...o.list.flatMap((r) => [usd(r.symbol, r.dollars), per(r.symbol, r.pct)])]),
    steps: [...outs.flatMap((o) => o.list.map((r) => `${r.symbol}: ${signed(r.dollars)} (${spct(r.pct, 2)})`)), ...(q.has('PCT') ? outs.map((o) => `${o.list.length} ÷ ${pool.length} = ${pct((o.list.length / pool.length) * 100, 2)}`) : [])], notes, ...source,
  };
}
const EACH = /\b(each|every|breakdown|break down|individually|per holding|by holding|per position|by position|by stock|one by one)\b/;
const SIDES = /^(winner|winners|gainer|gainers|loser|losers)$/;
const sideWords = (q) => words(q).some((t) => SIDES.test(t.low));

// ---- Declarations -------------------------------------------------------------------------------

const RET = 'HOWMUCH GAIN LOSS SINCEBUY TOTAL HAVE HOLDINGS PORTFOLIO UNREALIZED ALL TIME WORTH';
const small = (q) => !q.nums[0] || (q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v >= 1 && q.nums[0].v <= 50);
const notRatio = (q) => !ratio(q);
/** PCT may only ask for the return in percent, not for a share of something. */
const pctOfReturn = (q) => notRatio(q) && (!q.has('PCT') || words(q).every((t) => t.tag !== 'PCT' || !/share of|part of|slice|portion|weight$|weighting|allocat|represent|make|made up|take|account|how big/.test(t.low)));
const pickOnly = (q) => !(q.has('MORE', 'LESS', 'THAN', 'DIFF', 'BIGGEST', 'SMALLEST') && q.syms.length < 2);

const OWN = [
  { id: 'holding-return', need: 'SYM GAIN|LOSS|COST|AVGCOST|SINCEBUY|INVESTED|AVG', may: `${RET} COST AVGCOST SHARES PRICE INVESTED CHANGE COMPANY`, uses: 'PCT AVG WHICH MORE LESS THAN DIFF BIGGEST SMALLEST LIST', syms: [1, 12], time: () => false,
    read: (q) => `your ${q.has('AVGCOST', 'AVG') ? 'average cost for' : q.has('COST', 'INVESTED') ? 'cost and return on' : 'return on'} ${joinAnd(q.syms.map((s) => s.symbol))} since you bought`, run: holdingReturn,
    if: (q) => pctOfReturn(q) && pickOnly(q) && !(q.has('PCT') && q.has('PORTFOLIO')) && !(q.has('PCT') && q.has('COST', 'INVESTED', 'AVG', 'AVGCOST') && !q.has('GAIN', 'LOSS'))
      && (!q.has('AVG') || !q.has('GAIN', 'LOSS') || q.has('COST', 'PRICE')) && !(q.syms.length > 1 && q.has('MORE', 'LESS', 'THAN', 'BIGGEST', 'SMALLEST', 'DIFF', 'WHICH') && (q.has('COST', 'AVGCOST', 'AVG', 'WORTH') || !q.has('GAIN', 'LOSS')))
      && (!q.has('LIST') || EACH.test(q.lower)) && !(q.has('PRICE') && !q.has('AVG', 'COST', 'AVGCOST')) && !/\bhow far\b/.test(q.lower) && !/\b(does|do|did|has|have|will) (?!i |we )[^ ]+(?: [^ ]+)? (?:pay|paid)\b/.test(q.lower) && !(q.syms.length === 1 && q.has('WHICH', 'COMPANY')) },
  { id: 'from-cost', need: 'SYM COST|AVGCOST|AVG|LOSS|OVER|UNDER', may: 'COST AVGCOST PRICE HOWMUCH OFF SINCEBUY', uses: 'AVG OVER UNDER PCT', rank: 1, time: () => false, read: (q) => `${q.syms[0].symbol}’s price against your average cost`, run: fromCost,
    if: (q) => q.has('COST', 'AVGCOST') && (/\bhow far\b/.test(q.lower) || q.has('OVER', 'UNDER', 'OFF')) },
  { id: 'how-is', need: 'SYM', may: 'TIME GAIN LOSS TOTAL HOWMUCH SINCEBUY', time: isNow, rank: 5, read: (q) => `how ${q.syms[0].symbol} is doing`, run: howIs, if: (q) => (q.time && (q.tags === 'SYM TIME' || (bothPeriods(q) && q.has('GAIN', 'LOSS')))) || (q.tags === 'SYM' && /^(how|hows)( is| s| are| has)?( my)? [^ ]+( [^ ]+)?$/.test(q.lower) && !/\b(much|many)\b/.test(q.lower)) },
  { id: 'gain-share', need: 'GAIN|LOSS|WINNERS PCT|HOWMUCH', may: `${RET} SYM GROUP INVESTED WINNERS`, uses: 'PCT', syms: [0, 6], groups: [0, 2], rank: 3, time: isNow, read: () => 'a share of your gains', run: gainShare,
    if: (q) => { const f = ratio(q); return !!f && f !== 'other' && (f.kind === 'count' ? !q.syms.length && new Set(q.groups).size < 2 : !q.time); } },
  { id: 'total-return', need: 'GAIN|LOSS|COST|INVESTED', may: `${RET} GROUP INVESTED COST SYM CHANGE EXCEPT`, uses: 'PCT NOT CASH', groups: [0, 2], syms: [0, 6], time: () => false, read: (q) => (q.has('COST', 'INVESTED') && !q.has('GAIN', 'LOSS') ? 'what you paid for what you hold' : 'your total return on what you hold, since you bought'), run: totalReturn,
    if: (q) => {
      const x = exclusion(q);
      if (!x || !pctOfReturn(q) || (q.has('EXCEPT') || q.has('CASH') || q.syms.length || new Set(q.groups).size > 1 ? !x.s : false) || /^return (my|the)\b/.test(q.lower) || sideWords(q) || bothSides(q)) return false;
      if (x.s && (new Set(x.rest.filter((t) => t.tag === 'GROUP').map((t) => t.group)).size > 1 || x.rest.some((t) => t.tag === 'SYM' || t.tag === 'CASH'))) return false;
      if (q.has('INVESTED') && !q.has('COST', 'GAIN', 'LOSS')) return false; // what it is worth, or what it cost: calc-holdings.js says both
      if (q.has('PCT') && !q.has('GAIN', 'LOSS')) return false;
      // "Losses" alone asks which ones: the list, not the total.
      return !q.has('LOSS') || words(q).some((t) => /^total loss(es)?$/.test(t.low)) || q.has('GAIN', 'PORTFOLIO', 'TOTAL', 'ALL', 'HOWMUCH', 'HAVE', 'HOLDINGS', 'GROUP', 'PCT') || /\b(i|my)\b.*\b(down|losing|lose|lost|underwater|in the red)\b/.test(q.lower);
    } },
  { id: 'average-return', need: 'AVG GAIN|LOSS|WINNERS', may: `${RET} GROUP WINNERS`, uses: 'AVG PCT LIST', groups: [0, 1], time: () => false, rank: 1, read: () => 'the average return of your holdings', run: averageReturn, if: (q) => !RATIO.test(q.lower.replace(/percent of my average/, '')) && (!q.has('LIST') || EACH.test(q.lower)) && !(q.has('GAIN', 'WINNERS') && q.has('LOSS') && sideWords(q)) },
  { id: 'today', need: 'TIME GAIN|LOSS|CHANGE|RISE|FALL', may: `${RET} CHANGE SYM GROUP RISE FALL PRICE SHARES`, uses: 'PCT', syms: [0, 12], groups: [0, 1], time: isNow, read: (q) => `today’s move${q.syms.length ? ` in ${joinAnd(q.syms.map((s) => s.symbol))}` : ''}`, run: todayMove,
    if: (q) => pctOfReturn(q) && !(q.syms.length && q.groups.length) && !q.has('SINCEBUY', 'UNREALIZED') && !(q.has('PRICE') && q.syms.length !== 1) && !asksHoldingToo(q) && !sideWords(q) && !bothPeriods(q) && !bothSides(q) },
  { id: 'movers-today', need: 'MOVERS|CHANGE TIME', may: `${RET} CHANGE GROUP NUM COMPANY WHICH FALL RISE`, uses: 'MOVERS BIGGEST LIST', groups: [0, 1], nums: [0, 1], rank: 2, time: isNow, read: () => 'what moved your money today', run: moversToday,
    if: (q) => (q.has('MOVERS') || (q.has('BIGGEST') && q.has('CHANGE')) || (q.has('WHICH') && q.has('BIGGEST'))) && small(q) && !q.has('HOWMUCH') && !q.has('WORTH') },
  { id: 'extremes', need: 'BIGGEST|SMALLEST|WINNERS|WORSTS', may: `${RET} CHANGE WHICH GROUP NUM FALL RISE COMPANY WINNERS WORSTS SHARES`, uses: 'BIGGEST SMALLEST PCT LIST', groups: [0, 1], nums: [0, 1], time: isNow, rank: 2, run: extremes,
    read: (q) => { const e = ends(q); return `your ${e.least ? `smallest ${e.least === 'loss' ? 'losses' : 'gains'}` : joinAnd([...(e.best ? ['best'] : []), ...(e.worst ? ['worst'] : [])])} ${q.time?.today ? 'today' : 'since you bought'}`; },
    if: (q) => small(q) && !sizesHolding(q) && notRatio(q) && !q.has('WORTH', 'PORTFOLIO') && !(q.has('WINNERS') && !q.has('BIGGEST', 'SMALLEST', 'NUM', 'WORSTS') && words(q).some((t) => /^(winners|gainers)$/.test(t.low))) && (() => {
      const list = words(q);
      const lows = list.filter((t) => t.tag === 'BIGGEST' || t.tag === 'SMALLEST').map((t) => t.low);
      if (q.has('BIGGEST') && q.has('SMALLEST') && !(lows.includes('best') && lows.includes('worst'))) return false;
      if (q.has('CHANGE') && !q.has('GAIN', 'LOSS', 'RISE', 'FALL', 'WINNERS', 'WORSTS')) return false;
      if (!q.has('GAIN', 'LOSS', 'WINNERS', 'WORSTS', 'RISE', 'FALL') && !lows.some((l) => l === 'best' || l === 'worst')) return false;
      if (q.has('RISE', 'FALL') && !q.time) return false;
      if (q.has('HOWMUCH') && list.some((t) => t.low === 'winners' || t.low === 'losers')) return false;
      const e = ends(q);
      return e.best || e.worst || !!e.least;
    })() },
  { id: 'biggest-return', need: 'BIGGEST|SMALLEST HOLDINGS|GROUP|COMPANY GAIN|LOSS|COST|RISE|FALL|CHANGE', may: `${RET} GROUP COMPANY COST CHANGE RISE FALL WHICH INVESTED`, uses: 'BIGGEST SMALLEST PCT', groups: [0, 1], time: isNow, rank: 1, read: (q) => `your ${q.has('SMALLEST') ? 'smallest' : 'biggest'} holding, and its return`, run: bySize,
    if: (q) => sizesHolding(q) && notRatio(q) && !(q.has('CHANGE', 'RISE', 'FALL') && !q.time) && !(q.has('COST') && q.time) },
  { id: 'cost-rank', need: 'BIGGEST|SMALLEST COST|INVESTED', may: 'WHICH HOLDINGS GROUP COMPANY HAVE HOWMUCH TOTAL NUM', uses: 'BIGGEST SMALLEST', groups: [0, 1], nums: [0, 1], time: () => false, rank: 1, read: () => 'what you paid for each holding, ranked', run: costRank, if: (q) => small(q) && !sizesHolding(q) && !(q.has('BIGGEST') && q.has('SMALLEST')) && !/\b(best|worst)\b/.test(q.lower) },
  { id: 'side-list', need: 'GAIN|LOSS|WINNERS|RISE|FALL', may: `${RET} WHICH GROUP COMPANY WINNERS RISE FALL NUM`, uses: 'HOWMANY LIST OVER UNDER', groups: [0, 1], nums: [0, 1], time: isNow, rank: 1, read: (q) => `holdings that are ${joinAnd([...(q.has('GAIN', 'WINNERS', 'RISE') ? ['up'] : []), ...(q.has('LOSS', 'FALL') ? ['down'] : [])])} ${q.time ? 'today' : 'since you bought'}`, run: sideList,
    if: (q) => {
      if (!notRatio(q) || q.has('WORTH') || (q.has('RISE', 'FALL') && !q.time) || (q.has('SINCEBUY') && q.time)) return false;
      if (q.has('OVER') === q.has('UNDER') ? q.nums.length || q.has('OVER') : q.nums[0]?.unit !== 'pct' || q.has('GAIN') === q.has('LOSS') || !q.has('WHICH', 'HOWMANY')) return false;
      if (bothSides(q) && !q.has('HOWMUCH')) return true;
      if (q.has('GAIN') && q.has('LOSS') && !sideWords(q) && !(q.has('LIST') && EACH.test(q.lower))) return false;
      if (q.has('HOWMUCH')) return words(q).some((t) => /^(winners|gainers|losers)$/.test(t.low)) || (q.has('LIST') && EACH.test(q.lower));
      return q.has('WHICH', 'HOWMANY', 'LIST') || sideWords(q) || /^(my |what are my |unrealized |my unrealized |what are my unrealized )?losses$/.test(q.lower);
    } },
];
/** "How much NVDA do I have and how is it today": two answers, which one calculation can't give. */
function asksHoldingToo(q) { return q.has('WORTH') || (q.has('HAVE') && q.has('GROUP', 'SYM') && asksHolding(q)); }

export const RETURNS = [...OWN.map((c) => ({ ...c, if: (q) => !saysBut(q) && (!c.if || c.if(q)) })), ...WHATIFS];
