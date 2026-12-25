// Ask's calculations for short, everyday questions about one holding or the
// account: several figures at once ("avg cost and qty"), the price against what
// you paid, how many times your money it is, what you have in an index, and how
// far along you are to an amount. Pure functions; see calculator.js.

import { money, pct, spct, signed, qty, joinAnd, usd, per, num, day, needHome, needAllReturns, costOf, heldOrSay, notHeld, unreadNote, Decline } from './calc-kit.js';
import { KIND, asRead, groupWord, account } from './calc-whatif.js';
import { up, todayMove } from './calc-returns.js';
import { priceOf } from './calc-holdings.js';

const lows = (q, ...tags) => q.tokens.filter((t) => tags.includes(t.tag)).map((t) => t.low);
const every = (q, tag, re) => lows(q, tag).every((w) => re.test(w));
const lower1 = (s) => s[0].toLowerCase() + s.slice(1);

/** What was paid for a holding. A coin and a fund can share a ticker: then it isn't known whose cost was read. */
const paidFor = (book, symbol) => {
  if (book.heldAll(symbol).length > 1) throw new Decline('unclear', `You hold two things called ${symbol}, and I can’t tell whose cost I read.`);
  return costOf(book, symbol);
};

// ---- Several figures of one holding -----------------------------------------------------------

const MEASURE = { AVGCOST: 'avg', AVG: 'avg', COST: 'cost', SINCEBUY: 'avg', SHARES: 'shares', HOWMANY: 'shares', WORTH: 'worth', GAIN: 'gain', LOSS: 'gain', PCT: 'pct', PRICE: 'price' };
const CUTS = new Set(['and', 'plus', 'also']);

/** The figures a question lists, one set for each part between "and", "vs" or a comma. Null when a part names none. */
export function figures(q) {
  const parts = [[]];
  for (const t of q.all) {
    if (t.tag === 'THAN' || (t.tag === 'FILL' && t.low.split(' ').some((w) => CUTS.has(w)))) { parts.push([]); continue; }
    if (t.tag === 'SINCEBUY' && /^(?:vs|versus|compared to|against|over|from) /.test(t.low)) parts.push([]); // "vs what I paid"
    parts.at(-1).push(t);
    if (t.stop === ',') parts.push([]);
  }
  const named = parts.map((ts) => {
    const out = new Set(ts.map((t) => MEASURE[t.tag]).filter(Boolean));
    // "Gain in percent" is one figure, and so is "% of portfolio".
    if (out.has('gain') && !ts.some((t) => t.tag === 'PORTFOLIO')) out.delete('pct');
    return { out, words: ts.filter((t) => t.tag !== 'FILL' && !['SYM', 'IT', 'HAVE', 'HOWMUCH', 'PORTFOLIO'].includes(t.tag)) };
  });
  // "NVDA, avg cost and qty": a part with only the name in it asks for nothing.
  if (named.some((p) => !p.out.size && p.words.length)) return null;
  const asked = named.filter((p) => p.out.size);
  const list = new Set(asked.flatMap((p) => [...p.out]));
  return asked.length > 1 && list.size > 1 ? list : null;
}

function facts(q, book) {
  const all = q.syms.map((s) => factsOf(q, s, book));
  return all.length === 1 ? all[0] : { headline: all.map((x) => x.headline).join(' '), values: all.flatMap((x) => x.values), steps: all.flatMap((x) => x.steps), source: all.find((x) => x.source)?.source };
}
function factsOf(q, s, book) {
  const { symbol } = s;
  const p = heldOrSay(book, s);
  if (!p) return notHeld(symbol);
  const want = figures(q);
  const paid = want.has('avg') || want.has('cost') || want.has('gain') ? paidFor(book, symbol) : null;
  const unit = p.kind === 'crypto' ? '' : ' a share';
  const out = []; const values = []; const steps = [];
  const totals = (want.has('worth') || !want.has('price')) && want.has('cost') && !want.has('avg');
  if (want.has('shares') || want.has('worth')) out.push(`You have ${qty(p.quantity)} ${symbol}, worth ${money(p.value)}`);
  if (want.has('pct')) out.push(`${out.length ? 'it’s' : `${symbol} is`} ${pct(p.pct)} of your portfolio`);
  if (want.has('price')) out.push(`${symbol} is at ${priceOf(p)}${unit}`);
  if (want.has('avg') || want.has('cost')) out.push(totals ? `you paid ${money(paid.cost)} for it, ${money(paid.averageCost)}${unit} on average` : `you paid ${money(paid.averageCost)}${unit} on average, ${money(paid.cost)} in all`);
  values.push(num(`${symbol} shares`, p.quantity), usd(`${symbol} value`, p.value), usd(`${symbol} price`, p.price), per(`${symbol} share of portfolio`, p.pct));
  steps.push(`${qty(p.quantity)} × ${priceOf(p)} = ${money(p.value)}`);
  let end = '';
  if (paid) {
    values.push(usd('Average cost', paid.averageCost), usd('Paid', paid.cost), usd('Gain', paid.totalReturn), per('Gain', paid.totalReturnPct));
    steps.push(`${money(p.value)} now − ${money(paid.cost)} paid = ${signed(paid.totalReturn)}`);
    // The price against what one share cost, when both were asked for.
    if (want.has('price') && !totals) {
      const gap = p.price - paid.averageCost;
      end = `The price is ${money(Math.abs(gap))} (${pct(Math.abs(gap / paid.averageCost) * 100)}) ${gap < 0 ? 'below' : 'above'} that.${want.has('gain') ? ` You’re ${up(paid.totalReturn)} in all.` : ''}`;
      values.unshift(usd('Difference a share', gap));
    } else if (want.has('gain') || want.has('worth')) end = `You’re ${up(paid.totalReturn)} (${spct(paid.totalReturnPct)}).`;
  }
  const said = out.length > 1 ? `${out.slice(0, -1).join(', ')}, and ${out.at(-1)}` : out[0];
  return { headline: `${said[0].toUpperCase()}${said.slice(1)}.${end ? ` ${end}` : ''}`, values, steps, ...(paid ? { source: asRead(book) } : {}) };
}

/** "How many shares of each do I have". */
function sharesEach(q, book) {
  const a = needHome(book);
  const g = q.groups[0];
  const list = a.positions.filter((p) => !g || p.kind === KIND[g]);
  if (!list.length) return { headline: `You don’t hold any ${groupWord(g, 'individual')}.`, values: [num('Holdings', 0)], steps: [] };
  return { headline: `${joinAnd(list.map((p) => `${qty(p.quantity)} ${p.symbol}`))}.`, values: list.map((p) => num(`${p.symbol} shares`, p.quantity)), steps: list.map((p) => `${p.symbol}: ${qty(p.quantity)}, worth ${money(p.value)}`), notes: unreadNote(a) };
}

// ---- How many times your money -----------------------------------------------------------------

const TIMES = { DOUBLE: 2, TRIPLE: 3 };
const timesIn = (q) => q.nums[0]?.v ?? TIMES[q.tokens.find((t) => TIMES[t.tag])?.tag] ?? null;

function multiple(q, book) {
  const goal = timesIn(q);
  if (!q.syms.length) {
    const g = q.groups[0];
    const rows = needAllReturns(book).rows.filter((r) => { const { kind } = book.held(r.symbol); return r.cost > 0 && (!g || (g === 'Stocks' ? kind !== 'crypto' : kind === KIND[g])); }).map((r) => ({ s: r.symbol, x: r.value / r.cost, r })).sort((x, y) => y.x - x.x);
    const hits = rows.filter((r) => r.x >= goal);
    return { headline: hits.length ? `${joinAnd(hits.map((h) => `${h.s} (${h.x.toFixed(2)} times)`))} ${hits.length > 1 ? 'are' : 'is'} worth at least ${qty(goal)} times what you paid.` : `None yet. The closest is ${rows[0].s}, at ${rows[0].x.toFixed(2)} times what you paid.`,
      values: [num('Holdings', hits.length), ...(hits.length ? hits : rows.slice(0, 1)).map((h) => num(h.s, h.x))], steps: rows.map((h) => `${h.s}: ${money(h.r.value)} ÷ ${money(h.r.cost)} = ${h.x.toFixed(2)}`), source: asRead(book) };
  }
  const { symbol } = q.syms[0];
  if (!heldOrSay(book, q.syms[0])) return notHeld(symbol);
  const r = paidFor(book, symbol);
  if (!(r.cost > 0)) throw new Decline('not-in-data', `Robinhood shows no cost for ${symbol}, so there’s nothing to compare its value with.`);
  const x = r.value / r.cost;
  // "Up 2x" can mean worth twice as much, or a gain of twice what went in: a yes or no only when both agree.
  const loose = /\bup (?:by )?\d/.test(q.lower);
  const yes = goal && (!loose || (x >= goal) === (x - 1 >= goal)) ? (x >= goal ? 'Yes: ' : 'No: ') : '';
  return { headline: `${yes}${yes ? 'your' : 'Your'} ${symbol} is worth ${x.toFixed(2)} times what you paid: ${money(r.value)} against ${money(r.cost)}, ${up(r.totalReturn)} (${spct(r.totalReturnPct)}).`, values: [num('Times', x), usd('Gain', r.totalReturn), per('Gain', r.totalReturnPct)], steps: [`${money(r.value)} ÷ ${money(r.cost)} = ${x.toFixed(3)}`], source: asRead(book) };
}

// ---- What you have in an index ------------------------------------------------------------------

const TRACKS = { 'S&P 500': ['VOO', 'SPY', 'IVV', 'SPLG', 'SPYM'], 'Nasdaq 100': ['QQQM', 'QQQ'] };
function inIndex(q, book) {
  const a = needHome(book);
  const name = q.has('NASDAQ') ? 'Nasdaq 100' : 'S&P 500';
  const list = a.positions.filter((p) => TRACKS[name].includes(p.symbol));
  const note = [`Funds that follow the ${name} only. Companies you hold on their own can be in it too, and so can other funds.`, ...unreadNote(a)];
  const yesNo = /^(do|am|is|have)\b/.test(q.lower);
  if (!list.length) return { headline: `You don’t hold a fund I know that follows the ${name}.`, values: [usd(`${name} funds`, 0)], steps: [], notes: note };
  const sum = list.reduce((n, p) => n + p.value, 0);
  return { headline: `${yesNo ? 'Yes: you' : 'You'} have ${money(sum)} in ${joinAnd(list.map((p) => p.symbol))}, which follow${list.length > 1 ? '' : 's'} the ${name}: ${pct((sum / a.total) * 100)} of your portfolio.`, values: [usd(`${name} funds`, sum), per('Share of portfolio', (sum / a.total) * 100)], steps: [...list.map((p) => `${p.symbol}: ${qty(p.quantity)} × ${priceOf(p)} = ${money(p.value)}`), `${money(sum)} ÷ ${money(a.total)} = ${pct((sum / a.total) * 100, 2)}`], notes: note };
}

// ---- How far along to an amount -------------------------------------------------------------------

function towardGoal(q, book) {
  const v = account(book).value;
  const goal = q.nums[0].v;
  const share = (v / goal) * 100;
  const left = goal - v;
  const half = /\bhalf ?way\b/.test(q.lower);
  const at = q.has('REACH', 'CROSS') || /^am i at\b/.test(q.lower);
  const values = [per('Of the way', share), usd('To go', Math.max(0, left)), usd('Account value', v)];
  const steps = [`${money(v)} ÷ ${money(goal)} = ${pct(share, 2)}`, ...(left > 0 ? [`${money(goal)} − ${money(v)} = ${money(left)}`] : [])];
  if (left <= 0) return { headline: `You’re past it: your account is worth ${money(v)}, ${money(-left)} over ${money(goal)}.`, values, steps };
  // Not there now, though it may have been on a day that was saved.
  const top = at ? book.records.reduce((m, r) => ((r.accountValue ?? 0) > (m?.accountValue ?? 0) ? r : m), null) : null;
  const was = top && top.accountValue >= goal ? ` It was there on ${day(top.readAt)}, at ${money(top.accountValue)}.` : '';
  const lead = half ? (share >= 50 ? 'Yes, more than halfway: ' : 'Not yet: ') : at ? 'Not now: ' : '';
  const said = `You’re ${pct(share)} of the way to ${money(goal)}: your account is worth ${money(v)}, with ${money(left)} to go.`;
  return { headline: `${lead}${lead ? lower1(said) : said}${was}`, values, steps, notes: ['On this account only, as it is now.'] };
}

const amount = (n) => ['usd', 'plain'].includes(n.unit) && n.v >= 100;

export const FACTS = [
  { id: 'facts', need: 'SYM AVGCOST|AVG|COST|SHARES|HOWMANY|WORTH|PRICE|PCT|SINCEBUY', may: 'HOWMUCH HAVE COST AVGCOST SINCEBUY SHARES WORTH GAIN LOSS PRICE PORTFOLIO TOTAL HOLDINGS', uses: 'AVG HOWMANY PCT THAN DIFF', syms: [1, 4], rank: 8, read: (q) => `those figures for ${joinAnd(q.syms.map((s) => s.symbol))}`, run: facts,
    if: (q) => !!figures(q) && every(q, 'AVG', /^(average|avg)$/) && !/\b(?:lots?|dividends?|today|per year|if|or)\b/.test(q.lower) && !(q.has('PORTFOLIO') && !q.has('PCT')) },
  // "NVDA MSFT AAPL today": how each moved.
  { id: 'today', need: 'SYM TIME', syms: [2, 12], rank: 1, time: (t) => !!t.today, read: (q) => `today’s move in ${joinAnd(q.syms.map((s) => s.symbol))}`, run: todayMove, if: (q) => q.tokens.every((t) => ['SYM', 'TIME'].includes(t.tag)) },
  { id: 'shares-each', need: 'LIST SHARES', may: 'HAVE HOLDINGS GROUP ALL PORTFOLIO', uses: 'HOWMANY LIST', groups: [0, 1], rank: 2, read: () => 'how many shares of each you have', run: sharesEach, if: (q) => q.has('HAVE') || q.tokens.length <= 3 },
  { id: 'multiple', need: 'MULT|DOUBLE|TRIPLE|NUM SYM|GROUP|HOLDINGS', may: 'WHICH HAVE GAIN COST SINCEBUY WORTH INVESTED GROUP HOLDINGS HOWMUCH ALL MULT', uses: 'DOUBLE TRIPLE HOWMANY', syms: [0, 1], groups: [0, 1], nums: [0, 1], rank: 6, read: () => 'value now against what you paid', run: multiple,
    if: (q) => { const s = q.lower; const asks = q.has('MULT') || (/^(?:have|has|did|am|is|are|which|what)\b/.test(s) && !/\bif\b/.test(s) && (q.has('DOUBLE', 'TRIPLE') ? /\b(?:doubled|tripled)\b/.test(s) || /\bup (?:2x|3x)\b/.test(s) || /\b(?:a|did \S+) [23]x\b/.test(s) : q.nums[0].unit === 'x'));
      return asks && q.nums.every((n) => n.unit === 'x' && n.v > 1) && !(q.has('DOUBLE') && q.has('TRIPLE')) && (q.syms.length ? !q.groups.length : timesIn(q) != null); } },
  { id: 'in-index', need: 'BENCH|NASDAQ THROUGH|HAVE|PCT|INVESTED|HOLDINGS|GROUP|HOWMUCH', may: 'HOWMUCH HAVE THROUGH INVESTED PORTFOLIO HOLDINGS GROUP TOTAL ALL WORTH WHICH', uses: 'PCT', groups: [0, 1], rank: 3, read: (q) => `what you have in funds that follow the ${q.has('NASDAQ') ? 'Nasdaq 100' : 'S&P 500'}`, run: inIndex,
    if: (q) => every(q, 'BENCH', /^(?:s&p.*|s and p.*|sp ?500|snp ?(?:500)?|spx)$/) && !(q.has('BENCH') && q.has('NASDAQ')) && (!q.groups.length || q.groups[0] === 'ETFs') && (q.has('THROUGH') || /\b(?:i|my|me)\b|^how much is in\b/.test(q.lower)) },
  { id: 'toward-goal', need: 'WAY NUM', may: 'PORTFOLIO WORTH HOWMUCH TOTAL HAVE', uses: 'PCT', rank: 3, read: (q) => `your account against ${money(q.nums[0].v)}`, run: towardGoal, if: (q) => amount(q.nums[0]) },
  { id: 'toward-goal', need: 'REACH|CROSS NUM', may: 'PORTFOLIO WORTH TOTAL HAVE', rank: 3, read: (q) => `your account against ${money(q.nums[0].v)}`, run: towardGoal, if: (q) => amount(q.nums[0]) && /^(?:have i|did i|has my (?:account|portfolio|balance)) (?:hit|reached|passed|crossed|surpassed|gotten to|got to|go over|gone over)\b/.test(q.lower) },
];
