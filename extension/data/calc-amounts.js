// Ask's sums about an amount: buying up to a number of shares, money put in or
// taken out, one holding priced in another, an amount a share times the shares
// held, a dividend raised or cut. Pure functions; see calculator.js.
// Ids that start with "what-if" set the scene for the rest of the question.

import { r2, money, signed, pct, spct, qty, usd, per, num, needDetails, costOf, notHeld, Decline } from './calc-kit.js';
import { frequencyOf } from './dividends.js';
import { words, account, needCash, heldOne, heldPriced, costMaybe, raises, ahead, isIf, every, onlyWill, toCount, each1, isNow, asRead } from './calc-whatif.js';

const DAY = 86400e3;
const near = (n, digits = 6) => qty(Number(n.toFixed(digits)));

// ---- Up to a number of shares ----------------------------------------------------------

/** "Buy enough KO to have 50": the shares still missing, not 50 more. */
function buyUpTo(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const goal = toCount(q);
  const more = goal - p.quantity;
  if (q.nums[0].unit === 'plain' && goal >= 100 && more * p.price > 20 * account(book).value) throw new Decline('unclear', `Is that ${money(goal)} or ${qty(goal)} shares of ${symbol}?`);
  if (q.has('SELL')) {
    if (more >= -1e-9) return { headline: `You have ${qty(p.quantity)} ${symbol}, ${more > 1e-9 ? 'fewer than' : 'exactly'} ${qty(goal)}, so there’s nothing to sell.`, values: [num('Shares to sell', 0), num(`${symbol} shares`, p.quantity)], steps: [] };
    const got = r2(-more * p.price); const had = costMaybe(book, symbol);
    const gain = had ? r2(got - r2(-more * had.averageCost)) : null;
    return { headline: `Sell ${near(-more)} ${symbol} to go from ${qty(p.quantity)} to ${qty(goal)}. That brings in ${money(got)} at today’s ${money(p.price)}${gain == null ? '' : `, a ${gain < 0 ? 'loss' : 'gain'} of ${money(Math.abs(gain))} against your average cost`}.`, values: [num('Shares to sell', Number((-more).toFixed(9))), usd('Proceeds', got), ...(gain == null ? [] : [usd('Gain', gain)])], steps: [`${qty(p.quantity)} − ${qty(goal)} = ${near(-more)}`, `${near(-more)} × ${money(p.price)} = ${money(got)}`] };
  }
  if (more <= 1e-9) return { headline: `You already have ${qty(p.quantity)} ${symbol}${more < -1e-9 ? `, ${near(-more)} more than ${qty(goal)}` : ''}.`, values: [num('Shares to buy', 0), num(`${symbol} shares`, p.quantity)], steps: [`${qty(p.quantity)} − ${qty(goal)} = ${near(-more)}`] };
  const cost = r2(more * p.price);
  const { cash } = account(book);
  const left = cash == null ? null : r2(cash - cost);
  const r = costMaybe(book, symbol);
  const avg = r ? (r.cost + cost) / (r.shares + more) : null;
  return {
    headline: `Buy ${near(more)} more ${symbol} to go from ${qty(p.quantity)} to ${qty(goal)}. That costs ${money(cost)} at today’s ${money(p.price)}.${left == null ? '' : left < 0 ? ` Your cash (${money(cash)}) isn’t enough: you’re ${money(-left)} short.` : ` Your cash covers it, with ${money(left)} left.`}`,
    values: [num('Shares to buy', Number(more.toFixed(9))), usd('Cost', cost), num('Shares now', p.quantity), ...(left == null ? [] : [usd(left < 0 ? 'Short by' : 'Cash left', Math.abs(left))]), ...(avg ? [usd('New average cost', avg)] : [])],
    steps: [`${qty(goal)} − ${qty(p.quantity)} = ${near(more)}`, `${near(more)} × ${money(p.price)} = ${money(cost)}`, ...(left == null ? [] : [`Cash ${money(cash)} − ${money(cost)} = ${money(left)}`]), ...(avg ? [`New average cost: (${money(r.cost)} + ${money(cost)}) ÷ ${qty(goal)} = ${money(avg)} ${each1(p)}`] : [])],
  };
}

// ---- Money in and out ---------------------------------------------------------------------

const IN = /^(add|adding|put|putting|deposit|depositing|contribute|new money|adding money|me adding money|add to my account|put into my account|put in my account|put into robinhood|put in robinhood|put in|put into|transfer in)$/;
const OUT = /^(withdraw|take out|withdrawal)$/;
/** "Add 500", "if I take out 1000", "can I withdraw 2000": { v, out }, or null. */
function moneyMove(q) {
  if (q.nums.length !== 1 || !['usd', 'plain'].includes(q.nums[0].unit) || /\b(did|have i|has|had|was)\b/.test(q.lower)) return null;
  const list = words(q);
  const verbs = list.filter((t) => ['BUY', 'DEPOSIT', 'WITHDRAW', 'COST'].includes(t.tag));
  if (verbs.length !== 1) return null;
  const [verb] = verbs;
  const out = OUT.test(verb.low);
  if (!out && !IN.test(verb.low)) return null;
  // "I put in 500", "I put 500 in": it has happened. Only "if", or an order to do it, is ahead.
  if ((verb.tag === 'COST' || /^put/.test(verb.low)) && !isIf(q) && (verb.tag === 'COST' || !/^(put|putting) /.test(q.lower))) return null;
  if (q.syms.length) {
    // The holding is only what is asked about: "if I add $5,000 cash, what's NVDA's weight".
    const sym = list.find((t) => t.tag === 'SYM');
    if (!q.has('PCT') || !(q.has('CASH', 'DEPOSIT') || /\baccount\b/.test(q.lower)) || /\b(into|in|to|on|of)( my)?$/.test(sym.gap)) return null;
  }
  return { v: r2(q.nums[0].v), out };
}
function moveMoney(q, book) {
  const { v, out } = moneyMove(q);
  const { value: total, cash } = account(book);
  const after = r2(total + (out ? -v : v));
  const values = [usd('Account after', after), usd('Account now', total)];
  const steps = [`${money(total)} ${out ? '−' : '+'} ${money(v)} = ${money(after)}`];
  if (after <= 0) return { headline: `That’s ${after < 0 ? 'more than' : 'all of'} your account, ${money(total)}.`, values: [usd('Account now', total)], steps };
  if (q.syms.length) {
    const { symbol } = q.syms[0];
    const p = heldPriced(book, symbol);
    const share = (p.value / after) * 100;
    return { headline: `${symbol} would be ${pct(share)} of your account (now ${pct((p.value / total) * 100)}) with ${money(v)} ${out ? 'less' : 'more'} in cash: ${money(p.value)} of ${money(after)}.`, values: [per('Share after', share), per('Share now', (p.value / total) * 100), ...values], steps: [...steps, `${money(p.value)} ÷ ${money(after)} = ${pct(share, 2)}`] };
  }
  if (!out) return { headline: `Adding ${money(v)} would bring your account from ${money(total)} to ${money(after)}${cash == null ? '' : `, with ${money(r2(cash + v))} in cash`}.`, values: [...values, ...(cash == null ? [] : [usd('Cash after', r2(cash + v))])], steps, notes: ['The value goes up by what you add; it isn’t a gain.'] };
  const mine = needCash(book);
  const short = r2(v - mine);
  const lead = /^(can|could|am|do) /.test(q.lower) ? (short > 0 ? 'Not from cash alone. ' : 'Yes. ') : '';
  return {
    headline: `${lead}Taking out ${money(v)} would leave ${money(after)} in your account. ${short > 0 ? `You have ${money(mine)} in cash, so you’d have to sell ${money(short)} of something first.` : `It would come from your ${money(mine)} in cash, leaving ${money(-short)} of it.`}`,
    values: [...values, usd('Cash now', mine), usd(short > 0 ? 'To sell first' : 'Cash after', Math.abs(short))], steps: [...steps, `Cash ${money(mine)} − ${money(v)} = ${money(-short)}`], notes: ['Money from a recent deposit or sale can take a few days before Robinhood lets you withdraw it.'],
  };
}

// ---- One holding priced in another ------------------------------------------------------------

/** "1 share of NVDA in BTC", "how many nvda is 1 btc", "how much btc would I get for my nvda": { n, from, to }, or null. */
function pricedIn(q) {
  if (q.syms.length !== 2 || q.nums.length > 1) return null;
  const list = words(q).filter((t) => !['SHARES', 'WORTH', 'PRICE'].includes(t.tag));
  const [a, b] = list.filter((t) => t.tag === 'SYM');
  const n = list.find((t) => t.tag === 'NUM');
  if (n) {
    if (!['shares', 'plain'].includes(n.num.unit) || !(n.num.v > 0)) return null;
    const from = list[list.indexOf(n) + 1];
    if (from?.tag !== 'SYM' || !/^(of)?$/.test(from.gap)) return null;
    if (from === a && /^(in|to|into|in terms of)$/.test(b.gap)) return { n: n.num.v, from: a, to: b };
    return from === b && /\b(is|for|are)$/.test(n.gap) && q.has('HOWMUCH', 'HOWMANY') ? { n: n.num.v, from: b, to: a } : null;
  }
  return /\b(for|with)( all)? my$/.test(b.gap) && q.has('HOWMUCH', 'HOWMANY') && q.has('RECEIVED') ? { n: null, from: b, to: a } : null;
}
function priceIn(q, book) {
  const t = pricedIn(q);
  const x = heldPriced(book, t.from.symbol); const y = heldPriced(book, t.to.symbol);
  const n = t.n ?? x.quantity;
  const v = n * x.price;
  return { headline: `${t.n == null ? `Your ${qty(n)}` : qty(n)} ${x.symbol}, worth ${money(v)}, is the same money as ${qty(v / y.price)} ${y.symbol} at today’s prices.`, values: [num(y.symbol, v / y.price), usd('Worth', v)], steps: [`${qty(n)} × ${money(x.price)} = ${money(v)}`, `${money(v)} ÷ ${money(y.price)} a ${y.symbol} = ${qty(v / y.price)}`] };
}

// ---- Getting back what was paid ------------------------------------------------------------------

/** "How much BTC should I sell to get my initial investment back". */
function sellCost(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const r = costOf(book, symbol);
  const n = r.cost / p.price;
  const gap = r2(r.cost - p.value);
  if (n > p.quantity + 1e-9) return { headline: `Selling all of it wouldn’t get it back: your ${symbol} is worth ${money(p.value)} and you paid ${money(r.cost)}.`, values: [usd(`${symbol} value`, p.value), usd(`${symbol} cost`, r.cost), usd('Short by', gap)], steps: [`${money(r.cost)} − ${money(p.value)} = ${money(gap)}`], source: asRead(book) };
  const left = p.quantity - n;
  return { headline: `Selling ${near(n)} of your ${qty(p.quantity)} ${symbol} at today’s ${money(p.price)} brings in the ${money(r.cost)} you paid. You’d keep ${near(left)}, worth ${money(left * p.price)}.`,
    values: [num('Shares to sell', n), usd(`${symbol} cost`, r.cost), num('Shares left', left), usd('Left', left * p.price)], steps: [`You paid ${qty(r.shares)} × ${money(r.averageCost)} = ${money(r.cost)}`, `÷ ${money(p.price)} = ${near(n)}`], notes: ['Before any tax on the sale. Whether to do it is up to you.'], source: asRead(book) };
}
const COST_BACK = /\b(get|take|pull|make|recover|cover|recoup)\b.*\b(investment|cost|costs|principal|basis|paid|put in|invested|spent)\b|\b(recover|make|get) (my )?(money|cash) back\b/;

/** "Sell enough NVDA to get 2000". */
function raiseCash(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const v = raises(q);
  if (v > p.value) return { headline: `All your ${symbol} is worth ${money(p.value)}, ${money(r2(v - p.value))} short of ${money(v)}.`, values: [usd(`${symbol} value`, p.value), usd('Short by', r2(v - p.value))], steps: [`${money(v)} − ${money(p.value)} = ${money(r2(v - p.value))}`] };
  const n = v / p.price;
  const r = costMaybe(book, symbol);
  const gain = r ? r2(v - r2(n * r.averageCost)) : null;
  return { headline: `Sell ${near(n, 4)} ${symbol} at today’s ${money(p.price)} to get ${money(v)}${gain == null ? '' : `, a ${gain < 0 ? 'loss' : 'gain'} of ${money(Math.abs(gain))} against your average cost`}. You’d keep ${near(p.quantity - n, 4)}.`, values: [num('Shares to sell', n), usd('Proceeds', v), ...(gain == null ? [] : [usd('Gain', gain)]), num('Shares left', p.quantity - n)], steps: [`${money(v)} ÷ ${money(p.price)} = ${near(n, 4)}`] };
}

// ---- An amount a share ---------------------------------------------------------------------------

/** How many times a year a holding has paid lately, or null. */
const timesAYear = (h) => {
  const f = frequencyOf((h?.dividends ?? []).filter((x) => x.status === 'done').map((x) => Math.round(x.date / DAY) * DAY));
  return f ? { name: f.name, n: { monthly: 12, quarterly: 4, semiannual: 2, annual: 1 }[f.name] } : null;
};
/** "KO pays 51 cents a share", "if KO raises its dividend 5 cents a share": times the shares held. */
function timesShares(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  const n = q.nums[0].v;
  const v = r2(n * p.quantity);
  const down = q.has('FALL', 'LOSS', 'CUT');
  const sign = down ? -1 : 1;
  const step = `${qty(p.quantity)} × ${money(n)} = ${money(v)}`;
  const word = down ? ' less' : q.has('RISE', 'RAISE', 'GAIN') ? ' more' : '';
  if (!q.has('DIVIDEND', 'RECEIVED', 'COST')) return { headline: `${money(n)} a share on your ${qty(p.quantity)} ${symbol} is ${money(v)}${word}.`, values: [usd('Total', sign * v)], steps: [step] };
  const f = timesAYear(book.details?.holdings?.[symbol]);
  const yearly = /\b(a|per|each|every) year\b|annual|yearly/.test(q.lower);
  return { headline: `${money(n)} a share on your ${qty(p.quantity)} ${symbol} is ${money(v)}${word}${yearly ? ' a year' : ' each time it pays'}${f && !yearly ? `, or ${money(v * f.n)} a year: it has paid ${f.name}` : ''}.`, values: [usd(yearly ? 'Per year' : 'Each payment', sign * v), ...(f && !yearly ? [usd('Per year', sign * v * f.n)] : [])], steps: [step, ...(f && !yearly ? [`× ${f.n} payments a year = ${money(v * f.n)}`] : [])] };
}

/** The percent a dividend changes by: "in half", "by 25%", "doubles", "stops". Null when it isn't said plainly. */
function dividendMove(q) {
  const n = q.nums[0];
  if (q.nums.length > 1 || (n && n.unit !== 'pct')) return null;
  const down = q.has('CUT', 'FALL', 'HALVE', 'TOZERO'); const up = q.has('RAISE', 'RISE', 'DOUBLE', 'TRIPLE');
  if (down === up) return null;
  if (n) return /\bto$/.test(words(q).find((t) => t.tag === 'NUM').gap) || (down && n.v > 100) || q.has('HALF', 'HALVE', 'DOUBLE', 'TRIPLE', 'TOZERO') ? null : down ? -n.v : n.v;
  if (q.has('TOZERO')) return -100;
  if (q.has('HALVE') || (q.has('HALF') && down)) return -50;
  return q.has('DOUBLE') ? 100 : q.has('TRIPLE') ? 200 : null;
}
function dividendChange(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  const h = needDetails(book, 'your dividend yields').holdings[symbol];
  if (!h) throw new Decline('missing', `I haven’t read ${symbol}’s dividend yield yet.`, { need: { details: true } });
  if (!h.dividendYield) return { headline: `${symbol} doesn’t show a dividend, so nothing would change.`, values: [usd('Per year', 0)], steps: [] };
  const v = dividendMove(q);
  const now = r2((p.value * h.dividendYield) / 100);
  const d = r2((now * v) / 100);
  return { headline: `With ${symbol}’s dividend ${spct(v, Number.isInteger(v) ? 0 : 1)}, you’d get about ${money(r2(now + d))} a year from it instead of ${money(now)}: ${money(Math.abs(d))} ${d < 0 ? 'less' : 'more'}.`, values: [usd('Per year after', r2(now + d)), usd('Per year now', now), usd('Change a year', d)], steps: [`Now: ${money(p.value)} × ${pct(h.dividendYield, 2)} yield = ${money(now)} a year`, `× ${spct(v)} = ${signed(d)}`], notes: ['An estimate from today’s yield, with the price staying where it is.'], source: asRead(book) };
}

const ASK = 'HOWMUCH TOTAL HAVE HOLDINGS PORTFOLIO ALL WORTH TIME SHARES PRICE';
export const AMOUNTS = [
  { id: 'what-if-up-to', need: 'SYM NUM', may: `${ASK} COST NEED REACH ENOUGH RECEIVED CHANGE`, uses: 'SELL BUY MORE HOWMANY IF CASH DIFF EXPECTED', rank: 3, time: isNow, read: (q) => `${q.has('SELL') ? 'selling' : 'buying'} ${q.syms[0].symbol} until you have ${qty(q.nums[0].v)}`, run: buyUpTo,
    if: (q) => toCount(q) > 0 && onlyWill(q) },
  { id: 'what-if-money', need: 'NUM BUY|DEPOSIT|WITHDRAW|COST', may: 'HOWMUCH TOTAL HAVE PORTFOLIO WORTH ENOUGH SYM WITHDRAW DEPOSIT COST', uses: 'IF CASH PCT BUY EXPECTED', syms: [0, 1], rank: 1, read: (q) => `${moneyMove(q).out ? 'taking out' : 'adding'} ${money(moneyMove(q).v)}`, run: moveMoney,
    if: (q) => onlyWill(q) && every(q, 'ENOUGH', /^(left|left over|leftover)$/) && !!moneyMove(q) },
  { id: 'priced-in', need: 'SYM SYM', may: 'NUM HOWMUCH SHARES WORTH PRICE RECEIVED TIME', uses: 'HOWMANY EXPECTED', syms: 2, nums: [0, 1], rank: 1, time: isNow, read: (q) => `${pricedIn(q).from.symbol} counted in ${pricedIn(q).to.symbol}`, run: priceIn, if: (q) => !/\bdid\b/.test(q.lower) && !!pricedIn(q) },
  { id: 'sell-cost', need: 'SYM SELL COST|BREAKEVEN|INVESTED|RECEIVED', may: `${ASK} SHOULD NEED RECEIVED WITHDRAW COST BREAKEVEN INVESTED`, uses: 'SELL HOWMANY IF', rank: 3, read: (q) => `selling enough ${q.syms[0].symbol} to get back what you paid`, run: sellCost, if: (q) => ahead({ ...q, lower: q.lower.replace(/\bwhat i (paid|spent|invested)\b/, '') }) && q.has('HOWMUCH', 'HOWMANY') && COST_BACK.test(q.lower) },
  { id: 'what-if-raise', need: 'SYM SELL NUM', may: `${ASK} NEED RECEIVED WITHDRAW ENOUGH RAISE`, uses: 'SELL HOWMANY IF CASH', rank: 1, read: (q) => `selling ${q.syms[0].symbol} to get ${money(raises(q))}`, run: raiseCash, if: (q) => every(q, 'ENOUGH', /^enough/) && raises(q) > 0 },
  { id: 'times-shares', need: 'SYM NUM PERSHARE', may: `${ASK} DIVIDEND RECEIVED COST GAIN LOSS RISE FALL RAISE CUT CHANGE`, uses: 'IF PERYEAR MORE DIFF EXPECTED', read: (q) => `${money(q.nums[0].v)} a share times your ${q.syms[0].symbol}`, run: timesShares,
    if: (q) => ['usd', 'plain'].includes(q.nums[0].unit) && !/\b(did|was|bought|sold|i paid)\b/.test(q.lower) && onlyWill(q) && !/\b(to|at)$/.test(words(q).find((t) => t.tag === 'NUM').gap) },
  { id: 'dividend-change', need: 'SYM DIVIDEND CUT|RAISE|FALL|RISE|HALVE|DOUBLE|TRIPLE|TOZERO', may: `${ASK} NUM RECEIVED GAIN LOSS CHANGE FALL RISE`, uses: 'IF HALF HALVE DOUBLE TRIPLE TOZERO LESS MORE DIFF PERYEAR EXPECTED', nums: [0, 1], rank: 2, read: (q) => `${q.syms[0].symbol}’s dividend changing by ${spct(dividendMove(q))}`, run: dividendChange,
    if: (q) => isIf(q) && onlyWill(q) && dividendMove(q) != null },
];
