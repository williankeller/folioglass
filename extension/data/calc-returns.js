// Ask's calculations about cost, gains and losses (since you bought, and
// today), and what-ifs. Pure functions; see calculator.js.

import { contributions } from './moves.js';
import { money, signed, pct, spct, qty, joinAnd, plural, upDown, usd, per, num, day, needHome, needReturns, needAllReturns, costOf, heldOrSay, notHeld, Decline } from './calc-kit.js';

const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
const isNow = (t) => !!t.today;
const asRead = (book) => `From each holding’s Robinhood page, read ${day(book.details.readAt)}`;
const retStep = (r) => `${r.symbol}: worth ${money(r.value)} − paid ${money(r.cost)} = ${signed(r.totalReturn)}`;

/** Rows of the returns read, narrowed to a group. */
function rowsIn(book, groupName) {
  const rows = needAllReturns(book).rows;
  if (!groupName) return rows;
  const syms = new Set(book.analysis.positions.filter((p) => p.kind === KIND[groupName]).map((p) => p.symbol));
  return rows.filter((r) => syms.has(r.symbol));
}

function holdingReturn(q, book) {
  const { symbol } = q.syms[0];
  if (!heldOrSay(book, symbol)) return notHeld(symbol);
  const r = costOf(book, symbol);
  const wantsAvg = q.has('AVGCOST') || (q.has('AVG') && q.has('COST', 'PRICE'));
  const wantsCost = q.has('COST', 'INVESTED') && !wantsAvg;
  const wantsGain = q.has('GAIN', 'LOSS', 'SINCEBUY', 'WORTH', 'UNREALIZED', 'CHANGE');
  const paid = wantsAvg ? `You paid ${money(r.averageCost)} a share on average for ${symbol}` : `You paid ${money(r.cost)} for your ${symbol}`;
  const ret = `${upDown(r.totalReturn)} ${money(Math.abs(r.totalReturn))} (${spct(r.totalReturnPct)})`;
  const headline = (wantsAvg || wantsCost) && wantsGain ? `${paid}, and you’re ${ret}.` : wantsAvg || wantsCost ? `${paid}.` : `You’re ${ret} on ${symbol} since you bought.`;
  return {
    headline,
    values: [...(wantsAvg ? [usd(`${symbol} average cost`, r.averageCost)] : []), ...(wantsCost ? [usd(`${symbol} cost`, r.cost)] : []),
      ...(wantsGain || !(wantsAvg || wantsCost) ? [usd(`${symbol} total return`, r.totalReturn), per(`${symbol} total return`, r.totalReturnPct)] : [])],
    steps: [`${qty(r.shares)} × ${money(r.averageCost)} average cost = ${money(r.cost)} paid`, retStep(r), `${signed(r.totalReturn)} ÷ ${money(r.cost)} = ${spct(r.totalReturnPct, 2)}`],
    notes: ['Dividends and shares you already sold aren’t included, the same as Robinhood’s total return.'], source: asRead(book),
  };
}

function totalReturn(q, book) {
  needAllReturns(book);
  const g = q.groups[0];
  const rows = rowsIn(book, g);
  if (!rows.length) return { headline: `You don’t hold any ${g}.`, values: [], steps: [] };
  const ret = g ? rows.reduce((n, r) => n + r.totalReturn, 0) : book.returns.totalReturn;
  const cost = g ? rows.reduce((n, r) => n + r.cost, 0) : book.returns.cost;
  const p = (ret / cost) * 100;
  const justCost = q.has('COST', 'INVESTED') && !q.has('GAIN', 'LOSS');
  const s = book.snap.today;
  const vague = !g && /^GAIN( PORTFOLIO| HOLDINGS)?$/.test(q.tags) && /\bdoing\b/i.test(q.text) && s;
  return {
    headline: justCost ? `You paid ${money(cost)} for ${g ? `the ${g} you hold` : 'everything you hold now'}.`
      : `You’re ${upDown(ret)} ${money(Math.abs(ret))} (${spct(p)}) on ${g ? `your ${g}` : 'what you hold now'}, since you bought.${vague ? ` Today: ${signed(s.amount)} (${spct(s.pct, 2)}).` : ''}`,
    values: justCost ? [usd('Paid', cost)] : [usd('Total return', ret), per('Total return', p), ...(vague ? [usd('Today', s.amount)] : [])],
    steps: [...rows.map(retStep), `Added up: ${signed(ret)} on ${money(cost)} paid = ${spct(p, 2)}`],
    notes: ['Dividends and holdings you’ve already sold aren’t included, the same as Robinhood’s total return.'], source: asRead(book),
  };
}

function todayMove(q, book) {
  const a = needHome(book);
  const moves = contributions(book.snap, { mode: 'today' });
  if (q.syms.length) {
    const { symbol } = q.syms[0];
    const p = heldOrSay(book, symbol);
    if (!p) return notHeld(symbol);
    if (p.changePct == null) throw new Decline('missing', `Robinhood didn’t show today’s change for ${symbol}.`, { need: { home: true } });
    const m = moves.items.find((i) => i.symbol === symbol);
    return {
      headline: `${symbol} is ${upDown(p.changePct)} ${pct(Math.abs(p.changePct), 2)} today, ${signed(m.dollars)} on your ${money(p.value)}.`,
      values: [per(`${symbol} today`, p.changePct), usd(`${symbol} today`, m.dollars)],
      steps: [`Yesterday’s value: ${money(p.value)} ÷ (1 ${p.changePct < 0 ? '−' : '+'} ${pct(Math.abs(p.changePct), 2)}) = ${money(m.before)}`, `${money(p.value)} − ${money(m.before)} = ${signed(m.dollars)}`],
    };
  }
  if (q.groups.length) {
    const items = moves.items.filter((i) => i.kind === KIND[q.groups[0]]);
    const t = items.reduce((n, i) => n + i.dollars, 0);
    const g = a.groups.find((x) => x.name === q.groups[0]);
    if (!g) return { headline: `You don’t hold any ${q.groups[0]}.`, values: [usd('Today', 0)], steps: [] };
    return { headline: `Your ${q.groups[0]} are ${upDown(t)} ${money(Math.abs(t))} (${spct(g.changePct, 2)}) today.`.replace('Crypto are', 'crypto is'), values: [usd('Today', t), per('Today', g.changePct)], steps: items.map((i) => `${i.symbol} ${signed(i.dollars)} (${spct(i.pct, 2)})`) };
  }
  const s = book.snap.today;
  if (!s) throw new Decline('missing', 'I couldn’t find today’s change on the home page.', { need: { home: true } });
  const top = moves.items.slice(0, 3);
  return {
    headline: `You’re ${upDown(s.amount)} ${money(Math.abs(s.amount))} (${spct(s.pct, 2)}) today.`,
    values: [usd('Today', s.amount), per('Today', s.pct)],
    steps: [`Robinhood’s own figure on your home page: ${signed(s.amount)} (${spct(s.pct, 2)})`, `Biggest moves: ${top.map((i) => `${i.symbol} ${signed(i.dollars)}`).join(', ')}`],
  };
}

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

const wantsWorst = (q) => q.has('WORSTS') || (q.has('LOSS') && !q.has('GAIN')) || (q.has('SMALLEST') && !q.has('LOSS'));

function extremes(q, book) {
  needHome(book);
  const g = q.groups[0];
  const today = !!q.time?.today;
  const all = today
    ? contributions(book.snap, { mode: 'today' }).items.map((i) => ({ symbol: i.symbol, kind: i.kind, dollars: i.dollars, pct: i.pct }))
    : needAllReturns(book).rows.map((r) => ({ symbol: r.symbol, kind: book.held(r.symbol)?.kind, dollars: r.totalReturn, pct: r.totalReturnPct }));
  const items = g && g !== 'Stocks' ? all.filter((i) => i.kind === KIND[g]) : all;
  if (!items.length) return { headline: `You don’t hold any ${g}.`, values: [], steps: [] };
  const n = Math.min(q.nums[0]?.v ?? 1, items.length);
  const out = bestWorst(items, wantsWorst(q), today ? 'today' : 'since you bought', { n });
  const notes = [];
  if (g === 'Stocks') {
    // "Which stock": the answer covers every holding; say so if individual stocks alone would differ.
    const only = bestWorst(all.filter((i) => i.kind === 'stock'), wantsWorst(q), today ? 'today' : 'since you bought', { n });
    if (only.headline !== out.headline) notes.push(`Individual stocks only: ${only.headline}`);
  }
  return { ...out, notes, steps: [...items].sort((x, y) => y.dollars - x.dollars).map((i) => `${i.symbol}: ${signed(i.dollars)} (${spct(i.pct)})`), ...(today ? {} : { source: asRead(book) }) };
}

function sideList(q, book) {
  const losing = q.has('LOSS') && !q.has('GAIN');
  const today = !!q.time?.today;
  const g = q.groups[0];
  needHome(book);
  const rows = (today ? contributions(book.snap, { mode: 'today' }).items.map((i) => ({ symbol: i.symbol, kind: i.kind, d: i.dollars, p: i.pct }))
    : needAllReturns(book).rows.map((r) => ({ symbol: r.symbol, kind: book.held(r.symbol)?.kind, d: r.totalReturn, p: r.totalReturnPct })))
    .filter((r) => (losing ? r.d < 0 : r.d > 0) && (!g || g === 'Stocks' || r.kind === KIND[g])).sort((x, y) => (losing ? x.d - y.d : y.d - x.d));
  const total = rows.reduce((n, r) => n + r.d, 0);
  const when = today ? 'today' : 'since you bought';
  return {
    headline: rows.length ? `${plural(rows.length, 'holding')} ${rows.length === 1 ? 'is' : 'are'} ${losing ? 'down' : 'up'} ${when}: ${joinAnd(rows.map((r) => `${r.symbol} ${signed(r.d)} (${spct(r.p)})`))}.${rows.length > 1 ? ` Together ${signed(total)}.` : ''}`
      : `None of your holdings are ${losing ? 'down' : 'up'} ${when}.`,
    values: [num('Holdings', rows.length), usd('Together', total), ...rows.map((r) => usd(r.symbol, r.d))],
    steps: rows.map((r) => `${r.symbol}: ${signed(r.d)} (${spct(r.p, 2)})`), ...(today ? {} : { source: asRead(book) }),
  };
}

// ---- What-ifs ---------------------------------------------------------------------------

const MOVE = 'FALL|RISE|HALVE|DOUBLE|TRIPLE|TOZERO';
/** The signed percent move a what-if describes, or null. */
function moveIn(q) {
  if (q.has('HALVE')) return -50;
  if (q.has('DOUBLE')) return 100;
  if (q.has('TRIPLE')) return 200;
  if (q.has('TOZERO')) return -100;
  const n = q.nums.find((x) => x.unit === 'pct');
  if (!n) return null;
  return q.has('FALL') ? -n.v : n.v;
}

function whatIfMove(q, book) {
  const a = needHome(book);
  const move = moveIn(q);
  const at = q.tokens.findIndex((t) => MOVE.split('|').includes(t.tag));
  // "Stocks drop 20% but crypto and cash don't": only what comes before "but ... don't" moves.
  const still = q.has('NOT') ? q.tokens.slice(at + 1).filter((t) => t.tag === 'GROUP' || t.tag === 'SYM' || t.tag === 'CASH') : [];
  const groups = q.tokens.filter((t) => t.tag === 'GROUP' && !still.includes(t)).map((t) => t.group);
  const syms = q.syms.filter((t) => !still.includes(t));
  let moved; let subject; const notes = [];
  if (syms.length) {
    const missing = syms.filter((s) => !book.held(s.symbol)).map((s) => s.symbol);
    if (missing.length) return { headline: `Nothing would change: you don’t hold ${joinAnd(missing)}.`, values: [usd('Change', 0)], steps: [`${joinAnd(missing)} isn’t among your holdings.`] };
    moved = syms.map((s) => heldOrSay(book, s.symbol));
    subject = joinAnd(syms.map((s) => s.symbol));
  } else if (groups.length) {
    moved = a.positions.filter((p) => groups.some((g) => KIND[g] === p.kind));
    subject = `your ${joinAnd(groups)}`;
    if (!moved.length) return { headline: `Nothing would change: you don’t hold any ${joinAnd(groups)}.`, values: [usd('Change', 0)], steps: [] };
    if (groups.join() === 'Stocks' && a.positions.some((p) => p.kind === 'etf')) {
      const all = a.positions.filter((p) => p.kind !== 'crypto').reduce((n, p) => n + p.value, 0);
      notes.push(`If your ETFs moved the same, it would be ${signed((all * move) / 100)}.`);
    }
  } else if (q.has('BENCH')) {
    moved = a.positions.filter((p) => p.kind !== 'crypto');
    subject = 'every stock and ETF you hold';
    notes.push('This assumes each of your stocks and ETFs moves exactly as much as the market. In practice some move more and some less. Crypto and cash stay put.');
  } else {
    moved = a.positions;
    subject = 'everything you hold (not cash)';
  }
  const value = moved.reduce((n, p) => n + p.value, 0);
  const change = (value * move) / 100;
  const after = a.total + change;
  return {
    headline: `With ${subject} ${spct(move, move % 1 ? 1 : 0)}, you’d ${change < 0 ? 'lose' : 'gain'} ${money(Math.abs(change))}. Your account would go from ${money(a.total)} to ${money(after)} (${spct((change / a.total) * 100)}).`,
    values: [usd('Change', change), usd('Account after', after), per('Account change', (change / a.total) * 100), ...(moved.length === 1 ? [usd(`${moved[0].symbol} after`, value + change)] : [])],
    steps: [`${subject[0].toUpperCase()}${subject.slice(1)}: ${money(value)} now`, `${money(value)} × ${spct(move, move % 1 ? 1 : 0)} = ${signed(change)}`, `${money(a.total)} ${change < 0 ? '−' : '+'} ${money(Math.abs(change))} = ${money(after)}`, `${signed(change)} ÷ ${money(a.total)} = ${spct((change / a.total) * 100, 2)}`],
    notes,
  };
}

function whatIfPrice(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  const a = book.analysis;
  const target = q.nums[0].v;
  const value = p.quantity * target;
  const change = value - p.value;
  const r = book.returnOf(symbol);
  return {
    headline: `At ${money(target)}, your ${symbol} would be worth ${money(value)}: ${signed(change)} (${spct((target / p.price - 1) * 100)}) from now.${r ? ` That’s ${signed(value - r.cost)} against what you paid.` : ''}`,
    values: [usd(`${symbol} after`, value), usd('Change', change), per('Price change', (target / p.price - 1) * 100), usd('Account after', a.total + change), ...(r ? [usd('Against cost', value - r.cost)] : [])],
    steps: [`${qty(p.quantity)} × ${money(target)} = ${money(value)}`, `Now: ${qty(p.quantity)} × ${money(p.price)} = ${money(p.value)}`, `Account: ${money(a.total)} ${change < 0 ? '−' : '+'} ${money(Math.abs(change))} = ${money(a.total + change)}`],
  };
}

function whatIfBuy(q, book) {
  const { symbol } = q.syms[0];
  const a = needHome(book);
  const p = heldOrSay(book, symbol);
  const n = q.nums[0];
  if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I don’t have its price.`);
  const dollars = n.unit === 'usd' ? n.v : n.v * p.price;
  const shares = dollars / p.price;
  const short = Math.max(0, dollars - a.cash);
  // Cash pays first (the total stays the same); anything beyond it is new money.
  const total = a.total + short;
  const value = p.value + dollars;
  const r = book.returnOf(symbol);
  const avg = r?.averageCost != null ? (r.cost + dollars) / (r.shares + shares) : null;
  const afford = short > 0 ? `Your cash (${money(a.cash)}) isn’t enough: you’re ${money(short)} short.` : `Your cash covers it, with ${money(a.cash - dollars)} left.`;
  return {
    headline: `${n.unit === 'usd' ? `${money(dollars)} buys ${qty(shares)} ${symbol}` : `${qty(shares)} ${symbol} costs ${money(dollars)}`} at today’s ${money(p.price)}. ${afford} ${symbol} would be ${pct((value / total) * 100)} of your portfolio (now ${pct(p.pct)})${avg != null ? `, at an average cost of ${money(avg)}` : ''}.`,
    values: [usd('Cost', dollars), num('Shares', shares), usd(short > 0 ? 'Short by' : 'Cash left', short > 0 ? short : a.cash - dollars), per('Share after', (value / total) * 100), ...(avg != null ? [usd('New average cost', avg)] : [])],
    steps: [n.unit === 'usd' ? `${money(dollars)} ÷ ${money(p.price)} = ${qty(shares)}` : `${qty(shares)} × ${money(p.price)} = ${money(dollars)}`, `Cash ${money(a.cash)} − ${money(dollars)} = ${money(a.cash - dollars)}`,
      `(${money(p.value)} + ${money(dollars)}) ÷ ${money(total)} = ${pct((value / total) * 100, 2)}`, ...(avg != null ? [`(${money(r.cost)} + ${money(dollars)}) ÷ ${qty(r.shares + shares)} = ${money(avg)} a share`] : [])],
  };
}

function howManyShares(q, book) {
  const { symbol } = q.syms[0];
  const a = needHome(book);
  const p = heldOrSay(book, symbol);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I don’t have its price.`);
  const dollars = q.nums[0]?.v ?? a.cash;
  const n = dollars / p.price;
  return {
    headline: `${money(dollars)}${q.nums[0] ? '' : ' in cash'} buys ${qty(n)} ${symbol} at today’s ${money(p.price)}${p.kind === 'crypto' ? '' : ` (${Math.floor(n)} whole share${Math.floor(n) === 1 ? '' : 's'})`}.`,
    values: [num('Shares', n)], steps: [`${money(dollars)} ÷ ${money(p.price)} = ${qty(n)}`],
  };
}

function whatIfSell(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  const n = q.nums[0];
  const shares = q.has('HALF') ? p.quantity / 2 : !n ? p.quantity : n.unit === 'usd' ? n.v / p.price : n.unit === 'pct' ? (p.quantity * n.v) / 100 : n.v;
  if (shares > p.quantity + 1e-9) return { headline: `You only have ${qty(p.quantity)} ${symbol}.`, values: [num(`${symbol} shares`, p.quantity)], steps: [`Asked: ${qty(shares)}. Held: ${qty(p.quantity)}.`] };
  const got = shares * p.price;
  const r = q.has('TAX') || book.returnOf(symbol) ? costOf(book, symbol) : null;
  const gain = r ? got - shares * r.averageCost : null;
  return {
    headline: `Selling ${shares === p.quantity ? `all ${qty(shares)}` : qty(shares)} ${symbol} at today’s ${money(p.price)} brings in ${money(got)}${gain != null ? `, a ${gain < 0 ? 'loss' : 'gain'} of ${money(Math.abs(gain))} against your average cost` : ''}.`,
    values: [usd('Proceeds', got), ...(gain != null ? [usd('Gain', gain)] : []), num('Shares left', p.quantity - shares)],
    steps: [`${qty(shares)} × ${money(p.price)} = ${money(got)}`, ...(r ? [`Paid for them: ${qty(shares)} × ${money(r.averageCost)} = ${money(shares * r.averageCost)}`, `${money(got)} − ${money(shares * r.averageCost)} = ${signed(gain)}`] : [])],
    notes: gain != null ? ['Your tax form can differ: Robinhood sells specific lots, not the average.'] : [],
  };
}

function breakEven(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, symbol);
  if (!p) return notHeld(symbol);
  const r = costOf(book, symbol);
  const need = (r.averageCost / p.price - 1) * 100;
  return {
    headline: need > 0 ? `${symbol} has to rise ${pct(need)}, from ${money(p.price)} to ${money(r.averageCost)}, for you to break even.` : `You’re already past break-even on ${symbol}: it’s at ${money(p.price)} and you paid ${money(r.averageCost)} on average.`,
    values: [usd('Break-even price', r.averageCost), ...(need > 0 ? [per('Rise needed', need)] : [])], steps: [`Your average cost: ${money(r.averageCost)}`, `${money(r.averageCost)} ÷ ${money(p.price)} − 1 = ${spct(need, 2)}`], source: asRead(book),
  };
}

function reachGoal(q, book) {
  const a = needHome(book);
  const goal = q.nums[0].v;
  const v = book.snap.accountValue ?? a.total;
  const gap = goal - v;
  if (gap <= 0) return { headline: `You’re already there: your account is worth ${money(v)}, ${money(-gap)} over ${money(goal)}.`, values: [usd('Over by', -gap)], steps: [`${money(v)} − ${money(goal)} = ${money(-gap)}`] };
  return { headline: `You’re ${money(gap)} away from ${money(goal)}: a rise of ${pct((gap / v) * 100)} from today’s ${money(v)}.`, values: [usd('To go', gap), per('Rise needed', (gap / v) * 100)], steps: [`${money(goal)} − ${money(v)} = ${money(gap)}`, `${money(gap)} ÷ ${money(v)} = ${pct((gap / v) * 100, 2)}`] };
}

const RET = 'HOWMUCH GAIN LOSS PCT SINCEBUY TOTAL HAVE HOLDINGS PORTFOLIO UNREALIZED ALL TIME WORTH';
const oneNum = (...units) => (q) => units.includes(q.nums[0]?.unit);

export const RETURNS = [
  { id: 'holding-return', need: 'SYM GAIN|LOSS|COST|AVGCOST|SINCEBUY', may: `${RET} COST AVGCOST AVG SHARES PRICE INVESTED CHANGE EACH`, read: (q) => `your return on ${q.syms[0].symbol} since you bought`, run: holdingReturn, time: () => false },
  { id: 'holding-avg', need: 'SYM AVG COST|PRICE', may: `${RET} COST SHARES PRICE`, read: (q) => `your average cost for ${q.syms[0].symbol}`, run: holdingReturn, time: () => false },
  { id: 'holding-invested', need: 'SYM INVESTED', may: 'HOWMUCH HAVE TOTAL COST', read: (q) => `what you paid for ${q.syms[0].symbol}`, run: holdingReturn, rank: 1 },
  { id: 'total-return', need: 'GAIN|LOSS|SINCEBUY', may: `${RET} GROUP INVESTED`, groups: [0, 1], time: () => false, read: () => 'your total return on what you hold, since you bought', run: totalReturn,
    if: (q) => !q.has('LOSS') || q.has('GAIN') || q.has('PORTFOLIO', 'TOTAL', 'ALL', 'HOWMUCH') },
  { id: 'total-cost', need: 'COST|INVESTED', may: 'HOWMUCH TOTAL HAVE HOLDINGS PORTFOLIO GROUP ALL', groups: [0, 1], read: () => 'what you paid for what you hold', run: totalReturn, if: (q) => q.has('COST') },
  { id: 'today', need: 'TIME', may: `${RET} CHANGE SYM GROUP HOWMANY RISE FALL PRICE`, syms: [0, 1], groups: [0, 1], time: isNow, read: (q) => `today’s move${q.syms[0] ? ` in ${q.syms[0].symbol}` : ''}`, run: todayMove,
    if: (q) => q.has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL') },
  { id: 'extremes', need: 'BIGGEST|SMALLEST|WINNERS|WORSTS|MOVERS', may: `${RET} CHANGE WHICH GROUP NUM LIST BIGGEST SMALLEST FALL RISE COST COMPANY`, groups: [0, 1], nums: [0, 1], time: isNow, rank: 1, run: extremes,
    read: (q) => `your ${wantsWorst(q) ? 'worst' : 'best'} holdings ${q.time?.today ? 'today' : 'since you bought'}`,
    if: (q) => (q.has('GAIN', 'LOSS', 'WINNERS', 'WORSTS') || (q.has('CHANGE', 'FALL', 'RISE', 'MOVERS') && q.time?.today)) && (!q.nums[0] || q.nums[0].unit === 'plain') && !(q.has('GAIN') && q.has('LOSS')) && !(q.has('WINNERS') && q.has('WORSTS')) },
  { id: 'side-list', need: 'GAIN|LOSS WHICH|HOWMANY|LIST|HOLDINGS|GROUP', may: `${RET} WHICH HOWMANY LIST GROUP COMPANY UNREALIZED`, groups: [0, 1], time: isNow, read: (q) => `holdings that are ${q.has('LOSS') ? 'down' : 'up'}`, run: sideList,
    if: (q) => q.has('WHICH', 'HOWMANY', 'LIST') && !(q.has('GAIN') && q.has('LOSS')) && !q.has('HOWMUCH') },

  { id: 'what-if-move', need: MOVE, may: `${RET} IF NUM SYM GROUP BENCH NOT CASH CHANGE FALL RISE HOWMUCH COST`, syms: [0, 5], groups: [0, 4], nums: [0, 1], time: (t) => !!t.today || (t.future && t.label === 'tomorrow'), rank: 1,
    read: (q) => `a what-if: ${q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : q.groups.length ? joinAnd(q.groups) : q.has('BENCH') ? 'the market' : 'your portfolio'} ${spct(moveIn(q), moveIn(q) % 1 ? 1 : 0)}`, run: whatIfMove,
    if: (q) => moveIn(q) != null && moveIn(q) >= -100 && q.has('IF', 'SYM', 'GROUP', 'BENCH', 'PORTFOLIO', 'HOLDINGS') && (q.has('IF') || /\b(would|drop|fall)\b/i.test(q.text)) && (!q.has('NOT') || q.has('CHANGE', 'FALL', 'RISE')) && ['FALL', 'RISE', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO'].filter((t) => q.has(t)).length === 1 },
  { id: 'what-if-price', need: 'SYM NUM REACH|IF', may: `${RET} IF REACH SHARES PRICE RISE FALL CHANGE`, nums: 1, read: (q) => `${q.syms[0].symbol} at ${money(q.nums[0].v)}`, run: whatIfPrice, if: (q) => (oneNum('usd')(q) || (oneNum('plain')(q) && q.has('REACH'))) && q.has('REACH', 'RISE', 'FALL', 'PRICE') && (!q.has('RISE', 'FALL') || q.has('REACH') || / to \$/.test(q.text)) },
  { id: 'what-if-buy', need: 'SYM NUM BUY', may: 'IF HOWMUCH MORE PCT PORTFOLIO CASH HAVE AVGCOST AVG COST LESS SHARES TOTAL OTHER WORTH SHORT PRICE NOT HOLDINGS', read: (q) => `buying ${q.nums[0].unit === 'usd' ? money(q.nums[0].v) : `${qty(q.nums[0].v)} shares`} of ${q.syms[0].symbol} at today’s price`, run: whatIfBuy,
    if: (q) => ['usd', 'shares'].includes(q.nums[0].unit) || (q.nums[0].unit === 'plain' && !q.has('PCT')) ? /\b(if|afford|buy|put|putting|add|adding|invest|buying)\b/i.test(q.text) && !/\bbought|did\b/i.test(q.text) : false },
  { id: 'how-many-shares', need: 'SYM HOWMANY BUY', may: 'SHARES NUM CASH HAVE MORE WORTH IF', nums: [0, 1], read: (q) => `how many ${q.syms[0].symbol} that buys today`, run: howManyShares, if: (q) => (q.nums[0] ? q.nums[0].unit === 'usd' : q.has('CASH')) && !/\bbought|did\b/i.test(q.text) },
  { id: 'what-if-sell', need: 'SYM SELL', may: 'IF NUM HALF ALL HOWMUCH GAIN LOSS SHARES HAVE WORTH TIME CASH RECEIVED REALIZED HOLDINGS', nums: [0, 1], time: isNow, read: (q) => `selling ${q.syms[0].symbol} at today’s price`, run: whatIfSell, if: (q) => /\b(if|sell|selling|dump|unload|liquidate|trim)\b/i.test(q.text) && !/\b(sold|did)\b/i.test(q.text.replace(/\bif i sold\b/i, 'if i sell')) },
  { id: 'break-even', need: 'SYM BREAKEVEN', may: `${RET} RISE CHANGE PRICE IF REACH`, rank: 1, read: (q) => `what ${q.syms[0].symbol} needs to break even`, run: breakEven, time: () => false },
  { id: 'reach-goal', need: 'NUM REACH|MORE|PORTFOLIO', may: `${RET} REACH MORE CHANGE RISE OFF TARGET`, read: (q) => `how far your account is from ${money(q.nums[0].v)}`, run: reachGoal, time: () => false, if: (q) => (q.nums[0].unit === 'usd' || q.nums[0].v >= 1000) && q.has('REACH', 'OFF') },
];
