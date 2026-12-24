// Ask's calculations about cost, gains and losses: since you bought, and
// today. What-ifs are in calc-whatif.js. Pure functions; see calculator.js.

import { contributions } from './moves.js';
import { r2, money, signed, pct, spct, qty, joinAnd, plural, upDown, usd, per, num, needHome, needAllReturns, needActivity, costOf, day, notHeld, Decline } from './calc-kit.js';
import { AMOUNTS } from './calc-amounts.js';
import { GROWTH } from './calc-growth.js';
import { incomeThisYear } from './calc-income.js';
import { WHATIFS, KIND, isNow, asRead, groupWord, words, every, exclusion, saysBut, heldOne, priced, account, costMaybe } from './calc-whatif.js';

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

/** "KO paid", "how much does O pay", "who paid the most": money the company paid out, never what you paid for it. */
const companyPays = (q) => q.has('COST') && !q.has('AVGCOST', 'AVG') && every(q, 'SINCEBUY', /^(all[ -]time|lifetime|to date)$/) && every(q, 'COST', /^(pay|paid)$/)
  && !/\b(i|we)( have| had| ever| originally| actually| already| did)* (pay|paid)\b|\b(did|do|have|had|would|will) (i|we)( \S+)? (pay|paid)\b|\b(paid|pay) for\b/.test(q.lower) && q.has('SYM', 'WHICH', 'GROUP', 'HOLDINGS', 'COMPANY');
/** "What stocks did I lose money on", "stocks I made a loss on": which ones, not the total. */
const whichOnes = (q) => q.has('GAIN', 'LOSS') && !q.has('HOWMUCH') && /^(on |in |with )?(what|which)( of)?( my| the)? (individual )?(stocks?|holdings?|positions?|etfs?|funds?|investments?|companies|crypto|ones?)\b.*\b(i|i'm|im|me|have|did|am|are|is)\b|^(my |the )?(stocks|holdings|positions|etfs|funds|investments|companies)( that| which)?( i| i'm| im| i am) .*\b(on|with|from|down|up)$|^(have|did|am) i .*\bon any( of)?( my)? (stocks?|holdings?|positions?|etfs?|funds?|investments?)$/.test(q.lower);
/** "Winning or losing": an "or" between the two sides, not a comparison. */
const orSides = (q) => every(q, 'THAN', /^or$/) && q.has('GAIN') && q.has('LOSS');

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
  if (!rows.length) return { headline: out.label && !(g && !rowsIn(book, g).length) ? `That leaves nothing: ${out.label} is all ${g ? `the ${groupWord(g)} ` : ''}you hold.` : `You don’t hold any ${groupWord(g)}.`, values: [usd('Total return', 0)], steps: [] };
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
  // "Who is to blame", without saying for what: the loss, when there is one.
  const blame = /blame|responsible/.test(low) && !q.has('GAIN', 'RISE') && book.snap.today?.amount < 0;
  const hurt = /\b(hurt|hurting|drag|dragging|dragged)\b/.test(low) || blame || q.has('LOSS', 'FALL', 'COST');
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

const contributed = (q) => words(q).some((t) => t.tag === 'DEPOSIT' && /^(contribution|contributions|contribute|contributed)$/.test(t.low));
/** "What % of today's loss is from NVDA", "contribution of NVDA to today's change". */
const todayShare = (q) => {
  if (!q.time?.today || !(q.syms.length + q.groups.length) || q.has('WORTH', 'NOT')) return false;
  if (contributed(q) || (q.has('HOWMUCH', 'PCT') && /\b(responsible|blame)\b/.test(q.lower))) return true;
  const list = words(q);
  const at = (...tags) => list.findIndex((t) => tags.includes(t.tag));
  return /(?:^|\W|\d)(how much|percent|percentage|pct|%|portion|share|part|fraction|proportion) of (today|the|my|this)\b/.test(q.lower) && at('GAIN', 'LOSS', 'CHANGE', 'FALL', 'RISE') < at('SYM', 'GROUP');
};
function shareToday(q, book) {
  for (const s of q.syms) if (!heldOne(book, s.symbol)) throw new Decline('not-in-data', `You don’t hold ${s.symbol}.`);
  const all = movesToday(book);
  const mine = all.filter((i) => q.syms.some((s) => s.symbol === i.symbol) || q.groups.some((g) => KIND[g] === i.kind));
  if (!mine.length) return { headline: `You don’t hold any ${groupWord(q.groups[0])}.`, values: [], steps: [] };
  const who = joinAnd([...q.syms.map((s) => s.symbol), ...q.groups.map((g) => `your ${groupWord(g, 'individual')}`)]);
  const Who = who[0].toUpperCase() + who.slice(1);
  const is = mine.length > 1 ? 'are' : 'is';
  const total = sumOf(all, 'dollars'); const part = sumOf(mine, 'dollars');
  const steps = [...all.map((i) => `${i.symbol}: ${signed(i.dollars)}`), `Added up: ${signed(total)}`];
  const values = [usd(who, part), usd('Today', total)];
  if (part === 0 || total === 0 || Math.sign(part) !== Math.sign(total)) return { headline: `None of it: ${who} ${part === 0 ? 'didn’t move' : `${is} ${up(part)}`} today, while your holdings are ${up(total)} in all.`, values, steps };
  const share = (part / total) * 100;
  const same = sumOf(all.filter((i) => Math.sign(i.dollars) === Math.sign(total)), 'dollars');
  const way = total < 0 ? 'down' : 'up';
  return { headline: `${Who} ${is} ${pct(share)} of today’s ${total < 0 ? 'loss' : 'gain'}: ${signed(part)} of ${signed(total)} in all.${same !== total ? ` Of everything that went ${way} (${signed(same)}), it’s ${pct((part / same) * 100)}.` : ''}`, values: [per('Share of today', share), ...values, ...(same !== total ? [per(`Share of what went ${way}`, (part / same) * 100), usd(`Went ${way}`, same)] : [])], steps: [...steps, `${money(Math.abs(part))} ÷ ${money(Math.abs(total))} = ${pct(share, 2)}`] };
}

/** "How much do I need to make back what I lost today". */
function makeBack(q, book) {
  needHome(book);
  const s = book.snap.today;
  if (!s) throw new Decline('missing', 'I couldn’t find today’s change on the home page.', { need: { home: true } });
  if (s.amount >= 0) return { headline: `Nothing to make back: you’re ${up(s.amount)} today.`, values: [usd('Today', s.amount)], steps: [] };
  const now = account(book).value;
  const need = (-s.amount / now) * 100;
  return { headline: `You need ${money(-s.amount)}, a rise of ${pct(need, 2)} from today’s ${money(now)}, to be back where you started the day.`, values: [usd('To make back', -s.amount), per('Rise needed', need)], steps: [`Robinhood’s own figure for today: ${signed(s.amount)}`, `${money(-s.amount)} ÷ ${money(now)} = ${pct(need, 2)}`] };
}

// ---- Yes or no ---------------------------------------------------------------------------------

/** "Did I lose more than 1% today", "is NVDA up more than 100%". */
function overCheck(q, book) {
  const n = q.nums[0]; const lose = q.has('LOSS', 'FALL');
  const plain = { ...q, tags: '', lower: '', nums: [], has: (...t) => t.includes('GAIN') };
  const x = q.time?.today ? todayMove(plain, book) : q.syms.length ? holdingReturn(plain, book) : totalReturn({ ...plain, placed: [] }, book);
  const dollars = x.values.find((v) => v.unit === 'usd')?.v; const percent = x.values.find((v) => v.unit === 'pct')?.v;
  if (dollars == null || percent == null) return x;
  const v = n.unit === 'pct' ? percent : dollars;
  const size = lose ? -v : v;
  const yes = q.has('OVER') ? (/\bat least\b/.test(q.lower) ? size >= n.v : size > n.v) : size < n.v && size > 0;
  return { ...x, headline: `${yes ? 'Yes' : 'No'}. ${x.headline}`, steps: [...x.steps, `Against ${n.unit === 'pct' ? pct(n.v) : money(n.v)}: ${yes ? 'yes' : 'no'}`] };
}

/** "Is BTC my best performer": its place among the holdings, by dollars and by percent. */
function isExtreme(q, book) {
  const today = !!q.time?.today;
  const { symbol } = q.syms[0];
  if (!heldOne(book, symbol)) return notHeld(symbol);
  const { worst } = ends(q);
  const all = today ? movesToday(book) : sinceBought(book);
  const by = (k) => [...all].sort((x, y) => (worst ? x[k] - y[k] : y[k] - x[k]));
  const place = (k) => by(k).findIndex((i) => i.symbol === symbol) + 1;
  const [d, p] = [place('dollars'), place('pct')];
  const x = all.find((i) => i.symbol === symbol);
  const when = today ? 'today' : 'since you bought';
  const word = worst ? 'worst' : 'best';
  const nth = (n) => (n === 1 ? `your ${word}` : `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'} ${word} of ${all.length}`);
  const lead = d === 1 && p === 1 ? 'Yes' : d === 1 || p === 1 ? `In ${d === 1 ? 'dollars yes, in percent' : 'percent yes, in dollars'} no` : 'No';
  const tops = [...new Set([by('dollars')[0], by('pct')[0]])].filter((i) => i.symbol !== symbol);
  return { headline: `${lead}: ${symbol} is ${nth(d)} in dollars (${signed(x.dollars)}) and ${nth(p)} in percent (${spct(x.pct)}) ${when}.${tops.length ? ` Your ${word}: ${listed(tops)}.` : ''}`, values: [num('Place in dollars', d), num('Place in percent', p), usd(symbol, x.dollars), per(symbol, x.pct), ...tops.flatMap((i) => [usd(i.symbol, i.dollars), per(i.symbol, i.pct)])], steps: by('dollars').map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct)})`), ...(today ? {} : { source: asRead(book) }) };
}

// ---- Groups against each other, a part of the gain, the last buy ----------------------------------

function groupsAgainst(q, book) {
  const today = !!q.time?.today;
  const all = today ? movesToday(book) : rowsIn(book).map((r) => ({ kind: r.kind, dollars: r.totalReturn, before: r.cost }));
  const rows = [...new Set(q.groups)].map((g) => { const list = all.filter((i) => i.kind === KIND[g]); const d = sumOf(list, 'dollars'); const before = list.reduce((n, i) => n + i.before, 0); return { g: groupWord(g, 'individual'), n: list.length, d, before, p: before ? (d / before) * 100 : 0 }; });
  const none = rows.find((r) => !r.n);
  if (none) return { headline: `You don’t hold any ${none.g}.`, values: [], steps: [] };
  const [x, y] = [...rows].sort((a, b) => b.p - a.p);
  const text = (r) => `${r.g} ${spct(r.p, today ? 2 : 1)} (${signed(r.d)})`;
  return { headline: `Your ${x.g} did better in percent ${today ? 'today' : 'since you bought'}: ${text(x)}, against ${text(y)}.`, values: rows.flatMap((r) => [per(r.g, r.p), usd(r.g, r.d)]), steps: rows.map((r) => `${r.g}: ${signed(r.d)} on ${money(r.before)} = ${spct(r.p, 2)}`), ...(today ? {} : { source: asRead(book) }) };
}

/** "15% of my total gain", "half my nvda gain". */
function partOfGain(q, book) {
  const sym = q.syms[0]?.symbol; const g = q.groups[0];
  if (sym && !heldOne(book, sym)) return notHeld(sym);
  const rows = sym ? [costOf(book, sym)] : rowsIn(book, g);
  if (!rows.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [], steps: [] };
  const n = q.has('HALF') ? 50 : q.nums[0].v;
  const gain = sumOf(rows, 'totalReturn');
  const v = r2((gain * n) / 100);
  return { headline: `${pct(n, Number.isInteger(n) ? 0 : 2)} of your ${sym ? `${sym} ` : g ? `${groupWord(g)} ` : 'total '}${gain < 0 ? 'loss' : 'gain'} since you bought (${signed(gain)}) is ${money(Math.abs(v))}.`, values: [usd('Part', v), usd('Total return', gain)], steps: [...rows.map(retStep), `${money(Math.abs(gain))} × ${pct(n, 2)} = ${money(Math.abs(v))}`], notes: [NOT_COUNTED], source: asRead(book) };
}
const PART_OF_GAIN = /(% of|\bhalf( of)?)( my| the)?( total| overall| unrealized| whole| entire)*( \S+)? (gains?|profits?|returns?|total gains?|total returns?|total profit)( is how much| how much is that)?$/;

/** "Is my last NVDA buy down": its price then against now. */
function lastBuyReturn(q, book) {
  const sym = q.syms[0]?.symbol ?? null;
  const [b] = needActivity(book, null, 'your buys').filter((x) => x.kind === 'buy' && (!sym || x.symbol === sym)).sort((x, y) => y.date - x.date);
  if (!b) throw new Decline('not-in-data', `I don’t see a buy${sym ? ` of ${sym}` : ''} in your History.`);
  const p = heldOne(book, b.symbol);
  if (!p) throw new Decline('not-in-data', `Your last buy was ${b.symbol}, which you no longer hold.`);
  priced(p);
  if (!(b.shares > 0) || !(b.price > 0)) throw new Decline('not-in-data', `Your History doesn’t show the shares and price of that ${b.symbol} buy.`);
  const c = (p.price / b.price - 1) * 100;
  // A split since then would make the old price meaningless.
  if (c < -45 || c > 90) throw new Decline('not-in-data', `${b.symbol} went from ${money(b.price)} to ${money(p.price)} since then. That could be a split, so I can’t say.`);
  const d = r2(b.shares * (p.price - b.price));
  return { headline: `Your last ${b.symbol} buy is ${up(d)} (${spct(c)}): ${qty(b.shares)} at ${money(b.price)} on ${day(b.date)}, now ${money(p.price)}.`, values: [usd('Since that buy', d), per('Since that buy', c), usd('Price then', b.price), usd('Price now', p.price)], steps: [`${qty(b.shares)} × (${money(p.price)} − ${money(b.price)}) = ${signed(d)}`, `${money(p.price)} ÷ ${money(b.price)} − 1 = ${spct(c, 2)}`], about: b.symbol };
}

/** "Gain per share on AAPL": today's price less the average cost. */
function gainAShare(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  priced(p);
  const r = costOf(book, symbol);
  const d = r2(p.price - r.averageCost);
  const c = (p.price / r.averageCost - 1) * 100;
  return { headline: `You’re ${up(d)} ${p.kind === 'crypto' ? 'a coin' : 'a share'} (${spct(c)}) on ${symbol} since you bought: ${money(p.price)} now, ${money(r.averageCost)} paid on average.`, values: [usd('Gain a share', d), per('Gain', c), usd(`${symbol} price`, p.price), usd(`${symbol} average cost`, r.averageCost)], steps: [`${money(p.price)} − ${money(r.averageCost)} = ${signed(d)}`, `${signed(d)} ÷ ${money(r.averageCost)} = ${spct(c, 2)}`], source: asRead(book) };
}

/** "Why am I down", without a period: which holdings did it, today and since you bought. The reason isn't in the numbers. */
function behindIt(q, book) {
  const down = q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE');
  const side = (rows) => rows.filter((r) => (down ? r.dollars < 0 : r.dollars > 0)).sort((x, y) => Math.abs(y.dollars) - Math.abs(x.dollars)).slice(0, 3);
  const today = side(movesToday(book)); const bought = side(sinceBought(book));
  const text = (rows, when) => (rows.length ? `${when} ${listed(rows)}` : `${when} nothing`);
  const s = book.snap.today;
  return { headline: `I can’t see the reason, but I can see which holdings ${down ? 'pulled you down' : 'pushed you up'}. ${text(today, 'Today:')}${s ? ` (${signed(s.amount)} in all)` : ''}. ${text(bought, 'Since you bought:')}.`, values: [...today, ...bought].flatMap((r) => [usd(r.symbol, r.dollars), per(r.symbol, r.pct)]).concat(s ? [usd('Today', s.amount)] : []), steps: [...today, ...bought].map((r) => `${r.symbol}: ${signed(r.dollars)} (${spct(r.pct, 2)})`), source: asRead(book) };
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
  const no = words(q).findIndex((t) => t.tag === 'NOT');
  const out = no >= 0 ? words(q)[no + 1] : null; // "gains excluding losers", "anything not down"
  const losing = out ? /^winners$/.test(out.low) : q.has('LOSS', 'FALL'); const winning = out ? !losing : q.has('GAIN', 'RISE', 'WINNERS');
  const all1 = q.has('LIST') && !eachOnSide(q) && (EACH.test(q.lower) || (winning && losing));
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
  if (all1) {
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
const OF_ONE_SIDE = new RegExp(`\\b(each|every)( single)? (one|stock|holding|position|etf|fund|thing|company|coin|investment)s?( of mine| i own| i have| i hold)?( that| which| where| at| in)*( i'm| i am| im| i| is| are| has| have| was)* (up|down|losing|lost|a loss|loss|red|the red|the green|in the red|in the green|underwater|under water|negative|positive|gained|in profit|profitable|a profit|profit|made|making|a gain)\\b`);
/** "Every loser I own", "every stock I'm down on", "each holding in the red": only that side, not every holding. "How much is each stock up" is all of them. */
const eachOnSide = (q) => !/\b(up or down|gain or loss|gone up or down)\b/.test(q.lower) && (/\b(each|every)( single)?( one)?( of)?( my| the)? (losers?|winners?|gainers?|losing|winning)\b/.test(q.lower)
  || (OF_ONE_SIDE.test(q.lower) && !/\b(how much|what)\b.*\b(each|every)\b/.test(q.lower) && !(q.has('GAIN', 'RISE') && q.has('LOSS', 'FALL')))
  || (/\b(each|every)\b/.test(q.lower) && q.has('LIST') && sideWords(q)));
const SIDES = /^(winner|winners|gainer|gainers|loser|losers)$/;
/** "Total gains excluding losers", "is there anything not down today". */
const notSide = (q) => {
  const list = words(q); const at = list.findIndex((t) => t.tag === 'NOT');
  const next = list[at + 1];
  if (list.filter((t) => t.tag === 'NOT').length > 1 || q.nums.length || !next || list.slice(at + 2).some((t) => t.tag !== 'TIME')) return false;
  return (/^(losers|winners)$/.test(next.low) && /^(excluding|without|ignoring|not counting|not including|except|minus)$/.test(list[at].low)) || (list[at].low === 'not' && next.tag === 'LOSS' && /\banything\b/.test(q.lower) && !q.has('GAIN'));
};
const sideWords = (q) => words(q).some((t) => SIDES.test(t.low));

// ---- Declarations -------------------------------------------------------------------------------

const RET = 'HOWMUCH GAIN LOSS SINCEBUY TOTAL HAVE HOLDINGS PORTFOLIO UNREALIZED ALL TIME WORTH';
const small = (q) => !q.nums[0] || (q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v >= 1 && q.nums[0].v <= 50);
const notRatio = (q) => !ratio(q);
/** PCT may only ask for the return in percent, not for a share of something. */
const pctOfReturn = (q) => notRatio(q) && (!q.has('PCT') || words(q).every((t) => t.tag !== 'PCT' || !/share of|part of|slice|portion|weight$|weighting|allocat|represent|make|made up|take|account|how big/.test(t.low)));
const pickOnly = (q) => !(q.has('MORE', 'LESS', 'THAN', 'DIFF', 'BIGGEST', 'SMALLEST') && q.syms.length < 2);

const OWN = [
  { id: 'holding-return', need: 'SYM GAIN|LOSS|COST|AVGCOST|SINCEBUY|INVESTED|AVG|UNREALIZED', may: `${RET} COST AVGCOST SHARES PRICE INVESTED CHANGE COMPANY`, uses: 'PCT AVG WHICH MORE LESS THAN DIFF BIGGEST SMALLEST LIST', syms: [1, 12], time: () => false,
    read: (q) => `your ${q.has('AVGCOST', 'AVG') ? 'average cost for' : q.has('COST', 'INVESTED') ? 'cost and return on' : 'return on'} ${joinAnd(q.syms.map((s) => s.symbol))} since you bought`, run: holdingReturn,
    if: (q) => !companyPays(q) && pctOfReturn(q) && (pickOnly(q) || (orSides(q) && !q.has('MORE', 'LESS', 'DIFF', 'BIGGEST', 'SMALLEST'))) && !(q.has('PCT') && q.has('PORTFOLIO')) && !(q.has('PCT') && q.has('COST', 'INVESTED', 'AVG', 'AVGCOST') && !q.has('GAIN', 'LOSS'))
      && (!q.has('AVG') || !q.has('GAIN', 'LOSS') || q.has('COST', 'PRICE')) && !(q.syms.length > 1 && q.has('MORE', 'LESS', 'THAN', 'BIGGEST', 'SMALLEST', 'DIFF', 'WHICH') && (q.has('COST', 'AVGCOST', 'AVG', 'WORTH') || !q.has('GAIN', 'LOSS')))
      && (!q.has('LIST') || EACH.test(q.lower)) && !(q.has('PRICE') && !q.has('AVG', 'COST', 'AVGCOST')) && !/\bhow far\b/.test(q.lower) && !/\b(does|do|did|has|have|will) (?!i |we )[^ ]+(?: [^ ]+)? (?:pay|paid)\b/.test(q.lower) && !(q.syms.length === 1 && q.has('WHICH', 'COMPANY')) },
  { id: 'from-cost', need: 'SYM COST|AVGCOST|AVG|LOSS|OVER|UNDER', may: 'COST AVGCOST PRICE HOWMUCH OFF SINCEBUY', uses: 'AVG OVER UNDER PCT', rank: 1, time: () => false, read: (q) => `${q.syms[0].symbol}’s price against your average cost`, run: fromCost,
    if: (q) => q.has('COST', 'AVGCOST') && (/\bhow far\b/.test(q.lower) || q.has('OVER', 'UNDER', 'OFF')) },
  { id: 'gain-a-share', need: 'SYM PERSHARE GAIN|LOSS', may: 'HOWMUCH UNREALIZED SINCEBUY PERSHARE GAIN LOSS', time: () => false, read: (q) => `your gain a share on ${q.syms[0].symbol}`, run: gainAShare },
  { id: 'bought-at', need: 'SYM WORTH|PRICE|HOWMUCH WHEN BUY', may: 'WORTH PRICE HOWMUCH SHARES', uses: 'WHEN BUY', rank: 2, time: () => false, read: (q) => `what you paid for ${q.syms[0].symbol}`, run: (q, book) => holdingReturn({ ...q, has: (...t) => t.some((x) => ['AVGCOST', 'GAIN'].includes(x)) }, book), if: (q) => /\bwhen (i|we) (bought|got|purchased)\b/.test(q.lower) && /\bwas\b/.test(q.lower) },
  { id: 'which-better', need: 'SYM SYM MORE|BEAT|OVER', may: 'GAIN SINCEBUY WHICH COMPANY BEAT', uses: 'MORE THAN WHICH OVER', rank: 1, syms: 2, time: () => false, read: (q) => `which of ${joinAnd(q.syms.map((s) => s.symbol))} did better since you bought`, run: (q, book) => holdingReturns({ ...q, has: (...t) => t.includes('MORE') }, book),
    if: (q) => (q.has('OVER') ? q.has('GAIN') && every(q, 'OVER', /^more than$/) && !q.has('MORE', 'BEAT') : q.has('BEAT') ? /\b(beat|beating|better|outperform\S*)\b/.test(q.lower) && (q.has('SINCEBUY') || /\b(did|done|doing|has|have|beat|outperformed)\b/.test(q.lower)) : every(q, 'MORE', /^better$/) && /\bfor me\b|\b(did|done|doing|does|performed|performing|returned)\b/.test(q.lower)) },
  { id: 'groups-against', need: 'GROUP GAIN|LOSS|BEAT|MORE|CHANGE|RISE|FALL|TIME', may: 'HOWMUCH TIME SINCEBUY UNREALIZED BEAT TOTAL CHANGE GAIN LOSS RISE FALL', uses: 'THAN MORE LESS OVER WHICH DIFF PCT', groups: 2, rank: 2, time: isNow, read: (q) => `your ${joinAnd([...new Set(q.groups)].map((g) => groupWord(g, 'individual')))} against each other ${q.time ? 'today' : 'since you bought'}`, run: groupsAgainst,
    if: (q) => q.has('THAN', 'BEAT', 'DIFF', 'MORE', 'WHICH', 'OVER') && every(q, 'OVER', /^more than$/) && notRatio(q) && (!q.has('MORE') || q.has('GAIN', 'LOSS', 'RISE', 'FALL', 'CHANGE', 'BEAT') || /\b(did|do|done|doing|performed|performing)\b/.test(q.lower)) },
  { id: 'how-is', need: 'SYM', may: 'TIME GAIN LOSS TOTAL HOWMUCH SINCEBUY', time: isNow, rank: 5, read: (q) => `how ${q.syms[0].symbol} is doing`, run: howIs, if: (q) => (q.time && (q.tags === 'SYM TIME' || (bothPeriods(q) && q.has('GAIN', 'LOSS')))) || (q.tags === 'SYM' && /^(how|hows)( is| s| are| has)?( my)? [^ ]+( [^ ]+)?$/.test(q.lower) && !/\b(much|many)\b/.test(q.lower)) },
  { id: 'gain-share', need: 'GAIN|LOSS|WINNERS PCT|HOWMUCH', may: `${RET} SYM GROUP INVESTED WINNERS`, uses: 'PCT', syms: [0, 6], groups: [0, 2], rank: 3, time: isNow, read: () => 'a share of your gains', run: gainShare,
    if: (q) => { const f = ratio(q); return !!f && f !== 'other' && (f.kind === 'count' ? !q.syms.length && new Set(q.groups).size < 2 : !q.time); } },
  { id: 'total-return', need: 'GAIN|LOSS|COST|INVESTED|UNREALIZED', may: `${RET} GROUP INVESTED COST SYM CHANGE EXCEPT`, uses: 'PCT NOT CASH THAN', groups: [0, 2], syms: [0, 6], time: () => false, read: (q) => (q.has('COST', 'INVESTED') && !q.has('GAIN', 'LOSS') ? 'what you paid for what you hold' : 'your total return on what you hold, since you bought'), run: totalReturn,
    if: (q) => {
      const x = exclusion(q);
      // "Put into the account" is a deposit, not the cost of what you hold.
      if (whichOnes(q) || companyPays(q) || (q.has('THAN') && !orSides(q)) || (q.has('COST') && /\bput (in|into|in to)\b.*\b(account|portfolio|robinhood)\b/.test(q.lower))) return false;
      if (!x || !pctOfReturn(q) || (q.has('EXCEPT') || q.has('CASH') || q.syms.length || new Set(q.groups).size > 1 ? !x.s : false) || /^return (my|the)\b/.test(q.lower) || sideWords(q) || bothSides(q)) return false;
      if (x.s && (new Set(x.rest.filter((t) => t.tag === 'GROUP').map((t) => t.group)).size > 1 || x.rest.some((t) => t.tag === 'SYM' || t.tag === 'CASH'))) return false;
      if (q.has('INVESTED') && !q.has('COST', 'GAIN', 'LOSS')) return false; // what it is worth, or what it cost: calc-holdings.js says both
      if (q.has('PCT') && !q.has('GAIN', 'LOSS')) return false;
      // "Losses" alone asks which ones: the list, not the total.
      return !q.has('LOSS') || words(q).some((t) => /^total loss(es)?$/.test(t.low)) || q.has('GAIN', 'PORTFOLIO', 'TOTAL', 'ALL', 'HOWMUCH', 'HAVE', 'HOLDINGS', 'GROUP', 'PCT') || /\b(i|my)\b.*\b(down|losing|lose|lost|underwater|in the red)\b/.test(q.lower);
    } },
  { id: 'average-return', need: 'AVG GAIN|LOSS|WINNERS', may: `${RET} GROUP WINNERS`, uses: 'AVG PCT LIST', groups: [0, 1], time: () => false, rank: 1, read: () => 'the average return of your holdings', run: averageReturn, if: (q) => !RATIO.test(q.lower.replace(/percent of my average/, '')) && (!q.has('LIST') || EACH.test(q.lower)) && !(q.has('GAIN', 'WINNERS') && q.has('LOSS') && sideWords(q)) },
  { id: 'today', need: 'TIME GAIN|LOSS|CHANGE|RISE|FALL|COST', may: `${RET} CHANGE SYM GROUP RISE FALL PRICE SHARES COST`, uses: 'PCT', syms: [0, 12], groups: [0, 1], time: isNow, read: (q) => `today’s move${q.syms.length ? ` in ${joinAnd(q.syms.map((s) => s.symbol))}` : ''}`, run: todayMove,
    if: (q) => pctOfReturn(q) && !todayShare(q) && (!q.has('COST') || /\bcost(ing|s)? (me|us)\b/.test(q.lower)) && !(q.syms.length && q.groups.length) && !q.has('SINCEBUY', 'UNREALIZED') && !(q.has('PRICE') && q.syms.length !== 1) && !asksHoldingToo(q) && !sideWords(q) && !bothPeriods(q) && !bothSides(q) },
  { id: 'today-alone', need: 'TIME', may: 'PORTFOLIO', time: isNow, read: () => 'today’s move', run: todayMove, if: (q) => q.tags === 'TIME' && /^(so |and |ok |what about |how about |how |hows |is |was )*(so far )?today( so far)?$/.test(q.lower) },
  { id: 'share-today', need: 'TIME SYM|GROUP GAIN|LOSS|CHANGE|RISE|FALL', may: `${RET} CHANGE SYM GROUP RISE FALL DEPOSIT`, uses: 'PCT MOVERS', syms: [0, 6], groups: [0, 2], rank: 2, time: isNow, read: (q) => `how much of today’s move is ${joinAnd([...q.syms.map((s) => s.symbol), ...q.groups])}`, run: shareToday, if: todayShare },
  { id: 'each-today', need: 'TIME DEPOSIT LIST', may: `${RET} CHANGE RISE FALL GROUP`, uses: 'LIST', groups: [0, 1], rank: 2, time: isNow, read: () => 'what each holding added or took away today', run: sideList, if: (q) => contributed(q) && EACH.test(q.lower) },
  { id: 'make-back', need: 'TIME BREAKEVEN LOSS', may: 'HOWMUCH NEED PORTFOLIO HAVE GAIN', time: isNow, rank: 2, read: () => 'what makes up for today’s loss', run: makeBack },
  { id: 'over-check', need: 'GAIN|LOSS|RISE|FALL OVER|UNDER NUM', may: `${RET} SYM RISE FALL`, uses: 'OVER UNDER PCT', syms: [0, 1], time: isNow, rank: 1, read: (q) => `whether you’re ${q.has('LOSS', 'FALL') ? 'down' : 'up'} that much ${q.time ? 'today' : 'since you bought'}`, run: overCheck,
    if: (q) => /^(did|am|is|are|have|has|was) /.test(q.lower) && !q.has('HOWMUCH', 'WORTH', 'HOLDINGS') && !/\b(any|anything|one|ones)\b/.test(q.lower) && q.has('GAIN', 'RISE') !== q.has('LOSS', 'FALL') && q.has('OVER') !== q.has('UNDER') && (['usd', 'pct'].includes(q.nums[0].unit) || (q.nums[0].unit === 'plain' && q.nums[0].v >= 100)) },
  { id: 'is-extreme', need: 'SYM BIGGEST|SMALLEST|WINNERS|WORSTS', may: `${RET} WINNERS WORSTS COMPANY`, uses: 'BIGGEST SMALLEST', rank: 2, time: isNow, read: (q) => `whether ${q.syms[0].symbol} is your ${ends(q).worst ? 'worst' : 'best'} ${q.time ? 'today' : 'since you bought'}`, run: isExtreme,
    if: (q) => { if (!/^(is|was|has) /.test(q.lower) || sizesHolding(q) || q.has('WORTH', 'PORTFOLIO', 'HOWMUCH')) return false; const e = ends(q); return !e.least && e.best !== e.worst && (q.has('WINNERS', 'WORSTS', 'GAIN', 'LOSS') || words(q).some((t) => /^(best|worst)$/.test(t.low))); } },
  { id: 'part-of-gain', need: 'NUM|HALF GAIN', may: 'SYM GROUP TOTAL UNREALIZED HOWMUCH', uses: 'HALF PCT', syms: [0, 1], groups: [0, 1], nums: [0, 1], rank: 2, time: () => false, read: () => 'a part of your gain since you bought', run: partOfGain, if: (q) => PART_OF_GAIN.test(q.lower) && !(q.syms.length && q.groups.length) && (q.has('HALF') ? !q.nums.length : q.nums[0]?.unit === 'pct') },
  { id: 'last-buy-return', need: 'LAST BUY GAIN|LOSS', may: 'SYM HOWMUCH UNREALIZED', uses: 'LAST BUY PCT', syms: [0, 1], rank: 1, time: () => false, read: (q) => `how your last ${q.syms[0] ? `${q.syms[0].symbol} ` : ''}buy is doing`, run: lastBuyReturn, if: (q) => every(q, 'BUY', /^(buy|bought|purchase)$/) && every(q, 'LAST', /^(last|latest|most recent)$/) && every(q, 'GAIN', /^(up|gain|return|doing|ahead|profit|in the green)$/) && !/\b(did|do) i\b/.test(q.lower) },
  { id: 'behind-it', need: 'WHY GAIN|LOSS|RISE|FALL|CHANGE', may: 'PORTFOLIO HAVE GAIN LOSS RISE FALL CHANGE WHY', time: () => false, read: () => 'what moved your money today', run: behindIt, if: (q) => /\b(i|my|we)\b/.test(q.lower) },
  { id: 'movers-today', need: 'MOVERS|CHANGE|COST TIME', may: `${RET} CHANGE GROUP NUM COMPANY WHICH FALL RISE COST`, uses: 'MOVERS BIGGEST LIST', groups: [0, 1], nums: [0, 1], rank: 2, time: isNow, read: () => 'what moved your money today', run: moversToday,
    if: (q) => (q.has('COST') ? q.has('BIGGEST') && /\bcost me\b/.test(q.lower) && !q.has('GAIN', 'RISE') : true) && (q.has('MOVERS', 'COST') || (q.has('BIGGEST') && q.has('CHANGE')) || (q.has('WHICH') && q.has('BIGGEST'))) && small(q) && !q.has('HOWMUCH') && !q.has('WORTH') },
  { id: 'extremes', need: 'BIGGEST|SMALLEST|WINNERS|WORSTS', may: `${RET} CHANGE WHICH GROUP NUM FALL RISE COMPANY WINNERS WORSTS SHARES`, uses: 'BIGGEST SMALLEST PCT LIST', groups: [0, 1], nums: [0, 1], time: isNow, rank: 2, run: extremes,
    read: (q) => { const e = ends(q); return `your ${e.least ? `smallest ${e.least === 'loss' ? 'losses' : 'gains'}` : joinAnd([...(e.best ? ['best'] : []), ...(e.worst ? ['worst'] : [])])} ${q.time?.today ? 'today' : 'since you bought'}`; },
    if: (q) => small(q) && !eachOnSide(q) && !sizesHolding(q) && notRatio(q) && !q.has('WORTH', 'PORTFOLIO') && !(q.has('WINNERS') && !q.has('BIGGEST', 'SMALLEST', 'NUM', 'WORSTS') && words(q).some((t) => /^(winners|gainers)$/.test(t.low))) && (() => {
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
  { id: 'cost-rank', need: 'BIGGEST|SMALLEST COST|INVESTED', may: 'WHICH HOLDINGS GROUP COMPANY HAVE HOWMUCH TOTAL NUM', uses: 'BIGGEST SMALLEST', groups: [0, 1], nums: [0, 1], time: () => false, rank: 1, read: () => 'what you paid for each holding, ranked', run: costRank, if: (q) => !companyPays(q) && small(q) && !sizesHolding(q) && !(q.has('BIGGEST') && q.has('SMALLEST')) && !/\b(best|worst)\b/.test(q.lower) },
  { id: 'side-list', need: 'GAIN|LOSS|WINNERS|RISE|FALL', may: `${RET} WHICH GROUP COMPANY WINNERS RISE FALL NUM`, uses: 'HOWMANY LIST OVER UNDER NOT', groups: [0, 1], nums: [0, 1], time: isNow, rank: 1, read: (q) => `holdings that are ${q.has('NOT') ? 'left' : joinAnd([...(q.has('GAIN', 'WINNERS', 'RISE') ? ['up'] : []), ...(q.has('LOSS', 'FALL') ? ['down'] : [])])} ${q.time ? 'today' : 'since you bought'}`, run: sideList,
    if: (q) => {
      if (q.has('NOT')) return notSide(q);
      if (eachOnSide(q)) return notRatio(q) && !q.has('WORTH') && !q.nums.length && !q.has('OVER', 'UNDER');
      if (!notRatio(q) || q.has('WORTH') || (q.has('RISE', 'FALL') && !q.time) || (q.has('SINCEBUY') && q.time)) return false;
      if (q.has('OVER') === q.has('UNDER') ? q.nums.length || q.has('OVER') : q.nums[0]?.unit !== 'pct' || q.has('GAIN') === q.has('LOSS') || !q.has('WHICH', 'HOWMANY')) return false;
      if (bothSides(q) && !q.has('HOWMUCH')) return true;
      if (q.has('GAIN') && q.has('LOSS') && !sideWords(q) && !(q.has('LIST') && EACH.test(q.lower))) return false;
      if (whichOnes(q) && q.has('GAIN') !== q.has('LOSS')) return true;
      if (q.has('HOWMUCH')) return words(q).some((t) => /^(winners|gainers|losers)$/.test(t.low)) || (q.has('LIST') && EACH.test(q.lower));
      return q.has('WHICH', 'HOWMANY', 'LIST') || sideWords(q) || /^(my |what are my )?losses$/.test(q.lower);
    } },
];
/** "How much NVDA do I have and how is it today": two answers, which one calculation can't give. */
function asksHoldingToo(q) { return q.has('WORTH') || (q.has('HAVE') && q.has('GROUP', 'SYM') && asksHolding(q)); }

export const RETURNS = [...OWN.map((c) => ({ ...c, if: (q) => !saysBut(q) && (!c.if || c.if(q)) })), ...WHATIFS, ...AMOUNTS, ...GROWTH];
