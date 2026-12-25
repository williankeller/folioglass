// Ask's calculations about what you hold now: balance, cash, holdings, groups,
// shares of the portfolio, sums, comparisons and sizes. See calculator.js for
// how a calculation is declared. Pure functions.

import { KNOWN_ETFS } from './portfolio.js';
import { lookThrough } from './etfs.js';
import { conclusions } from './conclusions.js';
import { fmtMoney, money, pct, qty, joinAnd, plural, usd, per, num, needHome, needWhole, needAllReturns, costOf, heldOrSay, notHeld, unreadNote, Decline } from './calc-kit.js';

const isNow = (t) => !!t.today;
/** "NVDA today" asks how it moved, so "today" only means now next to a word about an amount. */
const nowOk = (q, ...tags) => !q.time || q.has('WORTH', 'HAVE', 'HOWMUCH', ...tags);
const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
const line = (p) => `${p.symbol}: ${qty(p.quantity)} × ${priceOf(p)} = ${money(p.value)}`;
/** A share price; coins worth less than a cent keep their digits. */
export const priceOf = (p) => (p.price > 0 && p.price < 0.01 ? `$${Number(p.price.toPrecision(4))}` : money(p.price));
const shareStep = (label, value, a) => `${money(value)} ÷ ${money(a.total)} (${a.state === 'ok' ? 'holdings plus cash' : 'your account value'}) = ${pct((value / a.total) * 100, 2)}${label ? ` for ${label}` : ''}`;
const group = (a, name) => a.groups.find((g) => g.name === name) ?? { name, value: 0, pct: 0, count: 0, changePct: null };
const groupWord = (g) => ({ ETFs: 'ETFs', Stocks: 'individual stocks', Crypto: 'crypto', Cash: 'cash' })[g];
const one = (g) => g === 'Crypto' || g === 'Cash';
const onlyIndividual = (q) => /\b(individual|single|regular)\b|\bstocks? only\b|\bonly (my |in |the )*stocks?\b/.test(q.lower);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (q, ...tags) => q.tokens.filter((t) => tags.includes(t.tag)).map((t) => t.low);
/** "What percent of <this>" asks about a part of it, not about its part of the portfolio. */
const PART = '(?:%|percent|pct|percentage|share|portion|fraction|proportion|slice|part)';
const partOf = (q, low) => new RegExp(`${PART} of (?:my |the |all my )?${esc(low)}(?= |$)(?! (?:is )?in my (?:portfolio|account))`).test(q.lower);

/** "Which stock is bigger, NVDA or AAPL": the group word only says what they are. */
const naming = (q, i) => q.syms.length > 1 && /^(stock|etf|fund|crypto|coin|holding)s?$/.test(q.tokens[i].low) && (q.tokens[i - 1]?.tag === 'WHICH' || new RegExp(`\\b(which|what)( of (these|those|my))? ${esc(q.tokens[i].low)}\\b`).test(q.lower));
const groupsOf = (q) => [...new Set(q.tokens.filter((t, i) => t.tag === 'GROUP' && !naming(q, i)).map((t) => t.group))];

/** One company's two share classes: its name means both. */
const TWIN = { GOOGL: 'GOOG', GOOG: 'GOOGL' };
export const classesOf = (t) => (TWIN[t.symbol] && /google|alphabet/.test(t.low ?? '') ? [t.symbol, TWIN[t.symbol]] : [t.symbol]);

/** What the question compares or adds: holdings, groups and cash, in the order they were said. */
function itemsOf(q, book) {
  const a = needHome(book);
  const out = [];
  q.tokens.forEach((t, at) => {
    if (t.tag === 'SYM') {
      const p = heldOrSay(book, t);
      out.push({ at, label: t.symbol, kind: p?.kind, value: p?.value ?? 0, p, missing: !p, one: true });
    } else if (t.tag === 'GROUP' && !naming(q, at) && !out.some((x) => x.group === t.group)) out.push({ at, group: t.group, label: t.group, kind: KIND[t.group], value: group(a, t.group).value, one: one(t.group) });
    else if (t.tag === 'CASH' && !out.some((x) => x.group === 'Cash')) out.push({ at, group: 'Cash', label: 'Cash', value: a.cash, one: true });
  });
  return out;
}
/** "Cash left", "money left to spend": what isn't used yet, not what would be left after a trade. */
const leftOver = (q) => words(q, 'ENOUGH').every((w) => /^(left|left over|leftover)$/.test(w)) && (!q.has('ENOUGH') || q.has('CASH', 'FREE') || /\bmoney\b|\bleft to\b/.test(q.lower));
/** "How much can I spend", "how much do I have to invest", "what's free to buy with". */
const toSpend = (q) => /\b(?:can|could) (?:i|we) (?:spend|invest|buy|put in|afford)\b|\bhave (?:left )?to (?:spend|invest|buy|use|trade)\b|\b(?:free|available|left|idle) (?:for|to) (?:buy|buying|invest|investing|spend|spending|trade|trading|purchase|purchases|use)\b/.test(q.lower);
const itemCount = (q) => q.syms.length + groupsOf(q).length + (q.has('CASH') ? 1 : 0);
const itemLine = (x, a) => (x.p ? line(x.p) : `${x.label}: ${money(x.value)}${x.group === 'Cash' ? '' : ` in ${plural(group(a, x.group).count, 'holding')}`}`);

// ---- One holding ----------------------------------------------------------------------------

function holdingCard(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, q.syms[0]);
  const wantsPrice = q.has('PRICE');
  // "How much is Amazon stock" is about its price, which only the page of a holding shows.
  const justOne = q.has('HOWMUCH') && !q.has('HAVE', 'WORTH', 'PCT', 'PORTFOLIO', 'SHARES', 'HOLDINGS', 'TOTAL') && !/\b(i|my|me|we|in)\b/.test(q.lower);
  if (!p && (wantsPrice || justOne)) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I don’t have its price.`);
  if (!p) {
    const via = lookThrough(book.analysis).rows.filter((r) => classesOf(q.syms[0]).includes(r.symbol)).flatMap((r) => r.via.map((v) => ({ ...v, symbol: r.symbol })));
    if (!via.length) return notHeld(symbol);
    const sum = via.reduce((n, v) => n + v.value, 0);
    return { headline: `You don’t hold any ${classesOf(q.syms[0]).join(' or ')} directly. Your funds hold some: about ${money(sum)} of yours, through ${joinAnd([...new Set(via.map((v) => v.fund))])}.`, values: [usd(`${symbol} value`, 0), usd('Through funds', sum)], steps: via.map((v) => `${v.symbol} in ${v.fund}: about ${v.weight}% = ${money(v.value)}`), notes: ['Fund weights are approximate, so treat that part as an estimate.'] };
  }
  const a = book.analysis;
  const each = p.kind === 'crypto' ? '' : ' a share';
  const unit = p.kind === 'crypto' ? '' : p.quantity === 1 ? ' share' : ' shares';
  // "How much is a bitcoin": one of them.
  const oneOf = new RegExp(`how much (?:is|does|for|are) an? ${esc(q.syms[0].low)}(?= |$)`).test(q.lower);
  if ((wantsPrice || oneOf) && !q.has(...(oneOf ? [] : ['WORTH']), 'HAVE', 'PCT', 'SHARES', 'HOWMANY', 'PORTFOLIO')) return { headline: `${symbol} is at ${priceOf(p)}${each}.`, values: [{ label: `${symbol} price`, v: p.price, unit: 'usd' }], steps: [`Price on your Robinhood home page: ${priceOf(p)}`] };
  const wantsPct = q.has('PCT', 'PORTFOLIO');
  // "How much is NVDA" can mean one share or all of yours: say both.
  const both = wantsPrice || q.tokens.filter((t) => t.tag !== 'TIME').length === 1 || (q.has('HOWMUCH') && !q.has('HAVE', 'PCT', 'PORTFOLIO', 'SHARES') && !/\bmy\b/.test(q.lower) && !q.resolved)
    // "How much are Nvidia shares", "Nvidia stock value".
    || (!q.has('HAVE', 'PCT', 'PORTFOLIO', 'HOWMANY') && !/\b(i|my|we|our)\b/.test(q.lower) && !q.resolved && (/\bhow much (is|are)\b.*\bshares?$/.test(q.lower) || /\b(stock|shares?) (value|worth)\b/.test(q.lower)));
  const have = `You have ${qty(p.quantity)}${unit}${unit ? ' of' : ''} ${symbol}, worth ${money(p.value)}`;
  return {
    headline: `${both ? `${symbol} is at ${priceOf(p)}${each}. ` : ''}${q.has('PCT') && !q.has('SHARES', 'HOWMANY') && !both ? `${symbol} is ${pct(p.pct)} of your portfolio (${money(p.value)}).` : `${have}${wantsPct ? `, ${pct(p.pct)} of your portfolio` : ''}.`}`,
    values: [usd(`${symbol} value`, p.value), num(`${symbol} shares`, p.quantity), per(`${symbol} share of portfolio`, p.pct), ...(both ? [usd(`${symbol} price`, p.price)] : [])],
    steps: [line(p), shareStep('', p.value, a)],
  };
}

// ---- Several things: added up or compared ------------------------------------------------------

const ASKS = /^(?:so |and |but )*(?:is|are|do|does|am)\b/;
/** Which way the question leans: 1 for "more", -1 for "less", 0 for neither. */
function leaning(q) {
  const up = q.has('MORE', 'OVER', 'BIGGEST') || /how much (more|bigger)/.test(q.lower);
  const down = q.has('LESS', 'UNDER', 'SMALLEST') || /how much less/.test(q.lower);
  if (up && down) throw new Decline('unclear', 'I’m not sure which way round you mean. Try “is NVDA worth more than AAPL?”');
  return up ? 1 : down ? -1 : 0;
}

function sizes(q, book) {
  const a = needHome(book);
  const items = itemsOf(q, book);
  const missing = items.filter((x) => x.missing).map((x) => x.label);
  const compares = q.has(...COMPARES);
  // "How much are Apple and Microsoft shares": what they cost, not how many you have.
  const byPrice = q.has('PRICE') || (q.has('SHARES') && q.has('HOWMUCH') && !q.has('HOWMANY', 'HAVE', 'WORTH') && !/\b(i|my|we|our)\b/.test(q.lower));
  const byShares = !byPrice && q.has('SHARES', 'HOWMANY') && !q.has('WORTH');
  if ((byPrice || byShares) && items.some((x) => !x.p)) {
    if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}${byPrice ? ', so I don’t have its price' : ''}.`);
    throw new Decline('unclear', 'A group has no single price or share count. Ask what it’s worth, or how many holdings are in it.');
  }
  const of = (x) => (byPrice ? x.p.price : byShares ? x.p.quantity : x.value);
  const show = (x, v = of(x)) => (byPrice && x.p ? priceOf(x.p) : byShares ? qty(v) : money(v));
  const steps = items.filter((x) => !x.missing).map((x) => itemLine(x, a));
  if (missing.length === items.length) return { headline: `You don’t hold ${joinAnd(missing)}.`, values: [usd('Value', 0)], steps: ['None of these are among your holdings.'] };
  const isAre = (xs) => (xs.length > 1 || !xs[0].one ? 'are' : 'is');
  const more = byPrice ? 'priced higher' : byShares ? 'the one you have more of' : 'worth more';
  const values = items.flatMap((x) => [byShares ? num(`${x.label} shares`, of(x)) : { label: `${x.label} ${byPrice ? 'price' : 'value'}`, v: of(x), unit: 'usd' }, ...(byPrice || byShares ? [] : [per(`${x.label} share of portfolio`, (x.value / a.total) * 100)])]);
  const pctOf = (v) => (q.has('PCT') ? ` (${pct((v / a.total) * 100)})` : '');

  if (compares) {
    if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}, so there’s nothing to compare.`);
    const lean = leaning(q);
    const cuts = q.tokens.map((t, at) => ({ t, at })).filter(({ t }) => ['THAN', 'OVER', 'UNDER'].includes(t.tag));
    const or = cuts.some(({ t }) => t.low === 'or');
    const sides = cuts.length === 1 && !(or && items.length > 2) ? [items.filter((x) => x.at < cuts[0].at), items.filter((x) => x.at > cuts[0].at)] : items.length === 2 ? [[items[0]], [items[1]]] : [];
    if (sides.length && sides.every((s) => s.length)) {
      const [l, r] = sides.map((xs) => ({ xs, name: joinAnd(xs.map((x) => x.label)), v: xs.reduce((n, x) => n + of(x), 0) }));
      if ((byPrice || byShares) && items.length > 2) throw new Decline('unclear', 'Compare two holdings at a time for prices or share counts.');
      for (const s of [l, r]) for (const x of s.xs) if (x.group && s.xs.some((y) => y.p && y.kind === x.kind)) throw new Decline('unclear', `${s.xs.find((y) => y.p && y.kind === x.kind).label} is already part of your ${groupWord(x.group)}, so adding them would count it twice.`);
      const [x, y] = l.v >= r.v ? [l, r] : [r, l];
      const diff = x.v - y.v;
      const lead = lean && !or && ASKS.test(q.lower) ? `${(l.v - r.v) * lean > 0 ? 'Yes' : 'No'}, ` : '';
      const same = diff < (byShares ? 1e-9 : 0.005);
      const inside = [...l.xs, ...r.xs].filter((g) => g.group && [...l.xs, ...r.xs].some((z) => z.p && z.kind === g.kind)).map((g) => `Your ${groupWord(g.group)} include ${[...l.xs, ...r.xs].find((z) => z.p && z.kind === g.kind).label}.`);
      return {
        headline: same ? `${lead}${l.name} and ${r.name} ${byShares ? 'are the same number of shares' : 'are worth the same'}: ${show(l.xs[0], l.v)}.`
          : `${lead}${x.name} ${isAre(x.xs)} ${more}${x.xs.length > 1 ? ' together' : ''}: ${show(x.xs[0], x.v)}${byPrice || byShares ? '' : pctOf(x.v)} against ${show(y.xs[0], y.v)}${byPrice || byShares ? '' : pctOf(y.v)} for ${y.name}${y.xs.length > 1 ? ' together' : ''}, a difference of ${byShares ? qty(diff) : fmtMoney(diff)}.`,
        values: [byShares ? num('Difference', diff) : usd('Difference', diff), ...(l.xs.length > 1 ? [usd(l.name, l.v)] : []), ...(r.xs.length > 1 ? [usd(r.name, r.v)] : []), ...values],
        steps: [...steps, `${show(x.xs[0], x.v)} − ${show(y.xs[0], y.v)} = ${byShares ? qty(diff) : money(diff)}`], notes: inside,
      };
    }
    if (q.has('TOTAL', 'DIFF')) throw new Decline('unclear', 'I’m not sure which ones to put on each side. Try “is VOO worth more than NVDA and AAPL together?”');
    const down = q.has('LESS', 'SMALLEST');
    const sorted = [...items].sort((x, y) => (down ? of(x) - of(y) : of(y) - of(x)));
    const [top] = sorted;
    return {
      headline: `${top.label} ${isAre([top])} ${byPrice ? (down ? 'the cheapest' : 'priced the highest') : byShares ? (down ? 'the one you have fewest of' : 'the one you have most of') : down ? 'worth the least' : 'worth the most'}: ${sorted.map((x) => `${x.label} ${show(x)}${byPrice || byShares ? '' : pctOf(x.value)}`).join(', ')}.`,
      values, steps,
    };
  }

  if (byPrice || byShares) return { headline: `${joinAnd(items.map((x) => `${byShares ? `${qty(x.p.quantity)} ` : ''}${x.label}${byShares ? '' : ` ${priceOf(x.p)}`}`))}.`, values, steps };
  const held = items.filter((x) => !x.missing);
  for (const x of held) if (x.group && held.some((y) => y.p && y.kind === x.kind)) throw new Decline('unclear', `${held.find((y) => y.p && y.kind === x.kind).label} is already part of your ${groupWord(x.group)}, so adding them would count it twice.`);
  const total = held.reduce((n, x) => n + x.value, 0);
  const counts = q.has('SHARES', 'HOWMANY');
  return {
    headline: `${joinAnd(held.map((x) => `${counts && x.p ? `${qty(x.p.quantity)} ` : ''}${x.label} ${counts && x.p ? 'worth ' : ''}${money(x.value)}${pctOf(x.value)}`))}${held.length > 1 ? `: together ${money(total)}` : ''}, ${pct((total / a.total) * 100)} of your portfolio.${missing.length ? ` You don’t hold ${joinAnd(missing)}.` : ''}`,
    values: [usd('Together', total), per('Share of portfolio', (total / a.total) * 100), ...values],
    steps: [...steps, `Added up: ${money(total)}`, shareStep('', total, a)],
  };
}

/**
 * Whether two things are simply named side by side ("NVDA and AAPL"), so adding
 * them up is what was asked: not "NVDA in cash" or "how many VOO is NVDA worth".
 */
function sideBySide(q) {
  const lows = q.tokens.filter((t, i) => t.tag === 'SYM' || t.tag === 'CASH' || (t.tag === 'GROUP' && !naming(q, i))).map((t) => t.low).filter((low, i, all) => low !== all[i - 1]); // one name can be two holdings
  let at = q.lower.indexOf(lows[0]) + lows[0].length;
  return lows.slice(1).every((low) => {
    const next = q.lower.indexOf(low, at);
    const between = q.lower.slice(at, next).trim();
    at = next + low.length;
    return next >= 0 && (/^(my|the|stock|shares|my own)?$/.test(between) || (/\b(and|plus|what about|how much|how many)\b/.test(between) && !/\b(is|are|by|per|into|through|worth(?! what))\b/.test(between)));
  });
}
const COMPARES = ['MORE', 'LESS', 'THAN', 'DIFF', 'BIGGEST', 'SMALLEST', 'OVER', 'UNDER', 'WHICH'];

/** "Better" and "higher" say nothing about size unless the question names what is measured. */
const measured = (q) => {
  const lows = words(q, 'MORE', 'LESS', 'BIGGEST', 'SMALLEST', 'OVER', 'UNDER').join(' ');
  if (/\b(better|worse|best|worst|top|number one|#1)\b/.test(lows)) return false;
  return !/\b(high|low|above|below|great)/.test(lows) || q.has('WORTH', 'PRICE', 'PCT', 'HAVE', 'PORTFOLIO', 'SHARES');
};

// ---- Groups and lists ----------------------------------------------------------------------------

function groupCard(q, book) {
  const a = needHome(book);
  const g = group(a, q.groups[0]);
  const etfs = group(a, 'ETFs');
  const invested = q.has('INVESTED') && !q.has('PCT', 'PORTFOLIO');
  let cost = null;
  if (invested) {
    const rows = a.positions.filter((p) => p.kind === KIND[g.name]).map((p) => book.returnOf(p.symbol));
    if (rows.length && rows.every(Boolean)) cost = rows.reduce((n, r) => n + r.cost, 0);
  }
  // "My stocks" can mean everything that isn't crypto: say both, so neither reading misleads.
  const loose = g.name === 'Stocks' && etfs.value > 0 && !onlyIndividual(q);
  const n = q.has('HOWMANY') ? `, in ${plural(g.count, 'holding')}` : '';
  return {
    headline: `Your ${groupWord(g.name)} ${one(g.name) ? 'is' : 'are'} worth ${money(g.value)}, ${pct(g.pct)} of your portfolio${n}.${cost != null ? ` You paid ${money(cost)} for ${one(g.name) ? 'it' : 'them'}.` : ''}`,
    values: [usd(`${g.name} value`, g.value), per(`${g.name} share of portfolio`, g.pct), ...(cost != null ? [usd('Paid', cost)] : [])],
    steps: [`${g.name} (${plural(g.count, 'holding')}): ${shareStep('', g.value, a)}`, ...a.positions.filter((p) => p.kind === KIND[g.name]).map(line)],
    notes: [...(loose ? [`Counting your ETFs too, it’s ${money(g.value + etfs.value)} (${pct(g.pct + etfs.pct)}).`] : []), ...(invested && cost == null ? ['That’s what it’s worth now. I haven’t read what you paid.'] : []), ...unreadNote(a)],
  };
}

/** "Biggest", "my smallest", "where is most of my money": size is what's asked when nothing else is said. */
const sizeAlone = (q) => /^(?:the |my |single )*(?:what |which )?(?:is |are |s )?(?:the |my |single )*(?:biggest|largest|smallest|tiniest|littlest)(?: one)?$/.test(q.lower.replace(/^whats /, 'what ')) || /\bheaviest in$/.test(q.lower) || (/^wheres? (?:is |are )?most of (?:my |the )?(?:money|cash|portfolio|account)(?: right now| now| sitting| invested)*$/.test(q.lower));

/** The holdings a question is about, and what individual stocks alone would be when "stocks" could include funds. */
function poolFor(q, a) {
  const g = q.groups[0] ?? (q.has('COMPANY') ? 'Stocks' : null);
  if (!g) return { pool: a.positions, label: 'holding', strict: null };
  if (g !== 'Stocks') return { pool: a.positions.filter((p) => p.kind === KIND[g]), label: g === 'ETFs' ? 'ETF' : 'crypto', strict: null };
  const stocks = a.positions.filter((p) => p.kind === 'stock');
  if (onlyIndividual(q) || q.has('COMPANY')) return { pool: stocks, label: 'individual stock', strict: null };
  return { pool: a.positions.filter((p) => p.kind !== 'crypto'), label: 'stock or ETF', strict: stocks };
}

export function rankedIn(q, book) {
  const a = needHome(book);
  const { pool, label, strict } = poolFor(q, a);
  if (!pool.length) return { headline: `You don’t hold any ${groupWord(q.groups[0] ?? 'Stocks')}.`, values: [num('Holdings', 0)], steps: [] };
  const byShares = q.has('SHARES') && !/\bshares? (?:do i have )?worth\b/.test(q.lower);
  // "Highest price" ranks by price; "the price of my biggest holding" doesn't.
  const byPrice = !byShares && q.has('PRICE') && words(q, 'BIGGEST', 'SMALLEST').every((w) => /^(highest|lowest)$/.test(w));
  const metric = byShares ? 'quantity' : byPrice ? 'price' : 'value';
  const sort = (ps, small) => [...ps].sort((x, y) => (small ? -1 : 1) * (y[metric] - x[metric]));
  const word = (small) => (byShares ? (small ? 'fewest shares' : 'most shares') : byPrice ? (small ? 'lowest price' : 'highest price') : small ? 'smallest' : 'largest');
  const cell = (p) => (byShares ? `${p.symbol} ${qty(p.quantity)}` : byPrice ? `${p.symbol} ${priceOf(p)}` : `${p.symbol} ${money(p.value)} (${pct(p.pct)})`);

  // "Is NVDA my biggest holding?"
  if (q.syms.length) {
    const p = heldOrSay(book, q.syms[0]);
    const { symbol } = q.syms[0];
    if (!p) return notHeld(symbol);
    const small = q.has('SMALLEST');
    const list = sort(pool, small);
    const at = list.indexOf(p) + 1;
    if (!at) throw new Decline('unclear', `${symbol} isn’t one of your ${groupWord(q.groups[0] ?? 'Stocks')}.`);
    const n = q.nums[0]?.v ?? 1;
    const lead = /\bone of\b/.test(q.lower) ? '' : at <= n ? 'Yes, ' : 'No, ';
    return {
      headline: `${lead}${symbol} is ${at === 1 ? `your ${small ? 'smallest' : 'largest'}` : `number ${at} of ${list.length}, ${small ? 'smallest' : 'largest'} first`}, at ${money(p.value)} (${pct(p.pct)} of your portfolio).${at > n && n === 1 ? ` Your ${small ? 'smallest' : 'largest'} is ${cell(list[0])}.` : ''}`,
      values: [num('Rank', at), usd(`${symbol} value`, p.value), usd(`${list[0].symbol} value`, list[0].value)], steps: list.map(line), notes: unreadNote(a),
    };
  }

  const plain = /s\b/.test(q.tokens.find((t) => ['HOLDINGS', 'GROUP', 'COMPANY'].includes(t.tag))?.text ?? '') && !q.has('WHICH');
  const n = Math.min(q.nums[0]?.v ?? (plain && !(q.has('BIGGEST') && q.has('SMALLEST')) ? 3 : 1), pool.length);
  const ends = [...(q.has('BIGGEST', 'MORE') ? [false] : []), ...(q.has('SMALLEST') ? [true] : [])];
  const lists = ends.map((small) => ({ small, list: sort(pool, small).slice(0, n) }));
  const say = ({ small, list }) => {
    if (list.length === 1 && byPrice) return `${list[0].symbol} has the ${word(small)} of your ${q.groups[0] === 'ETFs' ? 'ETFs' : 'holdings'}: ${priceOf(list[0])}.`;
    if (list.length === 1) return byShares ? `You have the ${word(small)} of ${list[0].symbol}: ${qty(list[0].quantity)}.` : `Your ${word(small)} ${label} is ${list[0].symbol}: ${money(list[0].value)}, ${pct(list[0].pct)} of your portfolio${q.has('PRICE') ? `, at ${priceOf(list[0])} each` : ''}.`;
    const sum = list.reduce((s, p) => s + p.pct, 0);
    return `Your ${byShares || byPrice ? `${list.length} with the ${word(small)}` : `${small ? 'smallest' : 'top'} ${list.length}`}: ${joinAnd(list.map(cell))}.${byShares || byPrice ? '' : ` Together that’s ${pct(sum)} (${money(list.reduce((s, p) => s + p.value, 0))}).`}`;
  };
  const picked = [...new Set(lists.flatMap((l) => l.list))];
  const only = strict?.length ? lists.map((l) => ({ small: l.small, list: sort(strict, l.small).slice(0, n) })) : [];
  const differs = only.some((l, i) => l.list.map((p) => p.symbol).join() !== lists[i].list.map((p) => p.symbol).join());
  const total = picked.reduce((s, p) => s + p.value, 0);
  return {
    headline: lists.map(say).join(' '),
    values: [...picked.flatMap((p) => [usd(`${p.symbol} value`, p.value), per(`${p.symbol} share of portfolio`, p.pct), ...(byShares ? [num(`${p.symbol} shares`, p.quantity)] : q.has('PRICE') ? [usd(`${p.symbol} price`, p.price)] : [])]), ...(lists.length === 1 && picked.length > 1 ? [per('Together', (total / a.total) * 100), usd('Together', total)] : [])],
    about: picked.length === 1 ? picked[0].symbol : null,
    steps: [...picked.map(line), `Shares are of ${money(a.total)}, ${a.state === 'ok' ? 'holdings plus cash' : 'your account value'}`],
    notes: [...(differs ? [`Individual stocks only: ${only.map((l) => joinAnd(l.list.map(cell))).join('; ')}.`] : []), ...unreadNote(a)],
  };
}

function listed(q, book) {
  const a = needHome(book);
  const g = q.groups[0] ?? (q.has('COMPANY') ? 'Stocks' : null);
  const list = g ? a.positions.filter((p) => p.kind === KIND[g]) : [...a.positions];
  if (!list.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [num('Holdings', 0)], steps: [], notes: unreadNote(a) };
  if (/\bsmallest (first|to)\b/.test(q.lower)) list.reverse();
  const etfs = a.positions.filter((p) => p.kind === 'etf');
  // Everything you own includes cash, when it's known.
  const cash = !g && !['margin', 'no-cash'].includes(a.state) && a.cash !== 0 ? (a.cash > 0 ? `, plus ${money(a.cash)} in cash` : `, less ${money(-a.cash)} you’ve borrowed`) : '';
  return {
    headline: `${g ? plural(list.length, { ETFs: 'ETF', Stocks: 'individual stock', Crypto: 'coin' }[g]) : plural(list.length, 'holding')} worth ${money(list.reduce((n, p) => n + p.value, 0))}: ${joinAnd(list.map((p) => `${p.symbol} ${money(p.value)} (${pct(p.pct)})`))}${cash}.${a.unread > 0 ? ' Some of your account wasn’t read, so this may not be all of it.' : ''}`,
    values: [num('Holdings', list.length), ...list.flatMap((p) => [usd(`${p.symbol} value`, p.value), per(`${p.symbol} share of portfolio`, p.pct)])], steps: list.map(line),
    notes: [...(g === 'Stocks' && etfs.length && !onlyIndividual(q) ? [`You also hold ${plural(etfs.length, 'ETF')}: ${joinAnd(etfs.map((p) => p.symbol))}.`] : []), ...unreadNote(a)],
  };
}

// ---- Over, under, and a share of something ------------------------------------------------------------

/** "Over 10%", "at least $500": the test, and how to say it. */
/** "Under 1000" is dollars, unless it counts shares: "more than 50 nvda". */
const countsShares = (q) => { const i = q.tokens.findIndex((t) => t.tag === 'NUM'); return q.nums[0]?.unit === 'shares' || (q.nums[0]?.unit === 'plain' && q.syms.length === 1 && ['SHARES', 'SYM'].includes(q.tokens[i + 1]?.tag)); };
const inDollars = (q) => q.nums[0].unit === 'usd' || (q.nums[0].unit === 'plain' && !countsShares(q) && !q.has('SHARES'));
const threshold = (q) => {
  const t = q.tokens.find((x) => ['OVER', 'UNDER'].includes(x.tag));
  const over = t.tag === 'OVER';
  const inclusive = /^at (least|most)$/.test(t.low);
  const { v } = q.nums[0];
  return { over, v, passes: (x) => (over ? (inclusive ? x >= v : x > v) : inclusive ? x <= v : x < v), word: inclusive ? t.low : over ? 'over' : 'under' };
};

function overShare(q, book) {
  const a = needHome(book);
  const t = threshold(q);
  const isPct = q.nums[0].unit === 'pct';
  const { pool, strict } = poolFor(q, a);
  const limit = isPct ? `${qty(t.v)}% of your portfolio` : money(t.v);
  const many = q.has('HOWMANY');
  const say = (list, cell, what) => `${many ? `${plural(list.length, 'holding')}${list.length ? ` (${joinAnd(list.map(cell))})` : ''}` : list.length ? joinAnd(list.map(cell)) : 'None of them'} ${list.length === 1 || (!list.length && !many) ? 'is' : 'are'} ${what} ${t.word} ${limit}.`.replace(/ {2}/g, ' ');
  const byValue = pool.filter((p) => t.passes(isPct ? p.pct : p.value));
  const cellValue = (p) => `${p.symbol} (${isPct ? pct(p.pct) : money(p.value)})`;
  // "Stocks under $100" is about the share price, "positions under $100" about what you have in them: with neither said, give both.
  const wantsPrice = !isPct && !q.has('WORTH', 'HOLDINGS') && !q.has('PORTFOLIO');
  const byPrice = wantsPrice ? pool.filter((p) => t.passes(p.price)) : [];
  const cellPrice = (p) => `${p.symbol} (${priceOf(p)})`;
  const list = wantsPrice ? byPrice : byValue;
  const stocksOnly = strict ? list.filter((p) => p.kind === 'stock') : null;
  return {
    headline: wantsPrice ? `By share price, ${say(byPrice, cellPrice, '')}${q.has('PRICE', 'TRADE') ? '' : ` By what you have in each, ${say(byValue, cellValue, '')}`}`.replace('By share price, None', 'By share price, none').replace('each, None', 'each, none') : say(byValue, cellValue, isPct ? '' : 'worth'),
    values: [num('Holdings', list.length), ...list.map((p) => (isPct ? per(p.symbol, p.pct) : usd(p.symbol, wantsPrice ? p.price : p.value)))],
    steps: list.map((p) => (isPct ? shareStep(p.symbol, p.value, a) : line(p))),
    notes: [...(stocksOnly && stocksOnly.length < list.length ? [`Individual stocks only: ${stocksOnly.length ? joinAnd(stocksOnly.map((p) => p.symbol)) : 'none'}.`] : []), ...unreadNote(a)],
  };
}

/** The one thing a question is about: a holding, a group, cash, your holdings or the whole account. */
function theOne(q, book) {
  const a = needHome(book);
  if (itemCount(q) === 1) return itemsOf(q, book)[0];
  if (q.has('HOLDINGS', 'INVESTED')) return { label: 'Your holdings', value: a.invested, one: false, whole: true };
  return { label: 'Your account', value: book.snap.accountValue ?? a.total, one: true, whole: true };
}
const single = (q) => itemCount(q) === 1 || (itemCount(q) === 0 && q.has('PORTFOLIO', 'HOLDINGS', 'INVESTED'));

/** "Is NVDA over 10% of my portfolio", "do I have more than $1,000 in cash". */
function sizeCheck(q, book) {
  const a = needHome(book);
  const x = theOne(q, book);
  if (x.missing) return notHeld(x.label);
  const t = threshold(q);
  const unit = countsShares(q) ? 'shares' : q.nums[0].unit;
  const yes = (v) => (t.passes(v) ? 'Yes' : 'No');
  const label = x.group ? `Your ${groupWord(x.group)}` : x.label;
  const isAre = x.one ? 'is' : 'are';
  if (unit === 'shares') return { headline: `${yes(x.p.quantity)}: you have ${qty(x.p.quantity)} ${x.label}.`, values: [num(`${x.label} shares`, x.p.quantity)], steps: [line(x.p)] };
  if (unit === 'pct') {
    const v = (x.value / a.total) * 100;
    return { headline: `${yes(v)}: ${label.replace(/^Your/, 'your')} ${isAre} ${pct(v)} of your portfolio.`, values: [per(`${x.label} share of portfolio`, v), usd(`${x.label} value`, x.value)], steps: [itemLine(x, a), shareStep('', x.value, a)] };
  }
  const have = `${label.replace(/^Your/, 'your')} ${isAre} worth ${money(x.value)}`;
  // "Is NVDA over $200" can mean one share or all of yours.
  if (x.p && !q.has('HAVE', 'PORTFOLIO')) {
    const [one1, all] = [yes(x.p.price), yes(x.value)];
    return { headline: one1 === all ? `${one1}: ${x.label} is at ${priceOf(x.p)}, and all of yours is worth ${money(x.value)}.` : `By price, ${one1.toLowerCase()}: ${x.label} is at ${priceOf(x.p)}. All of yours together, ${all.toLowerCase()}: ${money(x.value)}.`, values: [usd(`${x.label} price`, x.p.price), usd(`${x.label} value`, x.value)], steps: [line(x.p)] };
  }
  return { headline: `${yes(x.value)}: ${have}.`, values: [usd(`${x.label} value`, x.value)], steps: [x.whole ? `${label}: ${money(x.value)}` : itemLine(x, a)] };
}

/** "How much is 10% of my portfolio", "half my NVDA". */
function percentOf(q, book) {
  const x = theOne(q, book);
  if (x.missing) return notHeld(x.label);
  const share = q.has('HALF') ? 50 : q.nums[0].v;
  const v = (x.value * share) / 100;
  const name = x.group ? `your ${groupWord(x.group)}` : x.whole ? x.label.replace('Your', 'your') : `your ${x.label}`;
  const n = x.p ? (x.p.quantity * share) / 100 : null;
  return {
    headline: `${share === 50 && q.has('HALF') ? 'Half' : `${qty(share)}%`} of ${name} is ${money(v)}${n != null ? ` (${qty(n)}${x.p.kind === 'crypto' ? ` ${x.label}` : n === 1 ? ' share' : ' shares'})` : ''}.`,
    values: [usd('Amount', v), ...(n != null ? [num('Shares', n)] : [])], steps: [`${money(x.value)} × ${qty(share)}% = ${money(v)}`],
  };
}

/** "How much do I have without NVDA": the account, or your holdings, less what is named. */
function without(q, book) {
  const a = needHome(book);
  const not = q.tokens.findIndex((t) => t.tag === 'NOT' || t.tag === 'EXCEPT');
  const all = itemsOf(q, book);
  const items = all.filter((x) => x.at > not);
  const missing = items.filter((x) => x.missing).map((x) => x.label);
  if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}, so there’s nothing to leave out.`);
  // "My ETFs, not counting VOO".
  const from = all.find((x) => x.at < not);
  if (from) {
    const odd = items.find((x) => !x.p || x.kind !== from.kind);
    if (odd && !items.every((x) => x.group)) throw new Decline('unclear', `${odd.label} isn’t part of your ${groupWord(from.group)}, so leaving it out changes nothing.`);
    // "Stocks, not ETFs": the ETFs were never in it.
    if (odd) return { headline: `Your ${groupWord(from.group)} ${from.one ? 'is' : 'are'} worth ${money(from.value)}, ${pct((from.value / a.total) * 100)} of your portfolio. ${joinAnd(items.map((x) => (x.group ? groupWord(x.group) : x.label))).replace(/^./, (c) => c.toUpperCase())} ${items.length > 1 || items[0].group === 'ETFs' ? 'aren’t' : 'isn’t'} in that.${from.group === 'Stocks' && !items.some((x) => x.group === 'ETFs') && a.groups.some((g) => g.name === 'ETFs') ? ` With your ETFs, it’s ${money(from.value + a.groups.find((g) => g.name === 'ETFs').value)}.` : ''}`, values: [usd('Worth', from.value), per('Share of portfolio', (from.value / a.total) * 100)], steps: [itemLine(from, a)] };
    const v = from.value - items.reduce((n, x) => n + x.value, 0);
    return { headline: `Without ${joinAnd(items.map((x) => x.label))}, your ${groupWord(from.group)} ${from.one ? 'is' : 'are'} worth ${money(v)}, ${pct((v / a.total) * 100)} of your portfolio.`, values: [usd('Left', v), per('Share of portfolio', (v / a.total) * 100)], steps: [itemLine(from, a), ...items.map((x) => `Less ${itemLine(x, a)}`), `Left: ${money(v)}`] };
  }
  for (const x of items) if (x.group && items.some((y) => y.p && y.kind === x.kind)) throw new Decline('unclear', `${items.find((y) => y.p && y.kind === x.kind).label} is already part of your ${groupWord(x.group)}.`);
  const holdings = q.has('HOLDINGS', 'INVESTED');
  const whole = holdings ? a.invested : book.snap.accountValue ?? a.total;
  const out = items.filter((x) => !(holdings && x.group === 'Cash'));
  const left = whole - out.reduce((n, x) => n + x.value, 0);
  const cash = !holdings && !items.some((x) => x.group === 'Cash') ? ' That includes cash.' : '';
  return {
    headline: `Without ${joinAnd(items.map((x) => (x.group ? groupWord(x.group) : x.label)))}, your ${holdings ? 'holdings are' : 'account is'} worth ${money(left)}${q.has('PCT') || /\bof my (portfolio|account)\b/.test(q.lower) ? `, ${pct((left / a.total) * 100)} of your portfolio` : ''}.${cash}`,
    values: [usd('Left', left), per('Share of portfolio', (left / a.total) * 100)],
    steps: [`${holdings ? 'Holdings' : 'Account'}: ${money(whole)}`, ...out.map((x) => `Less ${itemLine(x, a)}`), `Left: ${money(left)}`], notes: items.some((x) => x.group === 'Stocks') && !onlyIndividual(q) ? ['“Stocks” here means individual stocks, not ETFs.'] : [],
  };
}

/** "How much are 10 shares of NVDA". */
function nShares(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, q.syms[0]);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I don’t have its price.`);
  const { v } = q.nums[0];
  return { headline: `${qty(v)}${p.kind === 'crypto' ? '' : v === 1 ? ' share of' : ' shares of'} ${symbol} at ${priceOf(p)} is ${money(v * p.price)}.`, values: [usd('Worth', v * p.price)], steps: [`${qty(v)} × ${priceOf(p)} = ${money(v * p.price)}`] };
}

function averageSize(q, book) {
  const a = needHome(book);
  const { pool, label } = q.groups[0] === 'Stocks' ? { pool: a.positions.filter((p) => p.kind === 'stock'), label: 'individual stock' } : poolFor(q, a);
  if (!pool.length) return { headline: `You don’t hold any ${groupWord(q.groups[0])}.`, values: [num('Holdings', 0)], steps: [] };
  const sum = pool.reduce((n, p) => n + p.value, 0);
  return { headline: `Your average ${label} is worth ${money(sum / pool.length)}.`, values: [usd('Average', sum / pool.length)], steps: [`${money(sum)} ÷ ${plural(pool.length, 'holding')} = ${money(sum / pool.length)}`], notes: unreadNote(a) };
}

/** "What percent of my stocks is NVDA". */
function insideGroup(q, book) {
  const a = needHome(book);
  const [s] = q.syms;
  const p = heldOrSay(book, s);
  if (!p) return notHeld(s.symbol);
  const g = group(a, q.groups[0]);
  const loose = g.name === 'Stocks' && !onlyIndividual(q);
  if (p.kind !== KIND[g.name]) throw new Decline('unclear', `${s.symbol} isn’t one of your ${g.name === 'Crypto' ? 'coins' : groupWord(g.name)}.`);
  const v = (p.value / g.value) * 100;
  const wide = g.value + group(a, 'ETFs').value;
  return {
    headline: `${s.symbol} is ${pct(v)} of your ${groupWord(g.name)}: ${money(p.value)} of ${money(g.value)}.`, values: [per(`Share of ${g.name}`, v), usd(`${s.symbol} value`, p.value)],
    steps: [`${money(p.value)} ÷ ${money(g.value)} = ${pct(v, 2)}`], notes: loose && wide > g.value ? [`Counting your ETFs as stocks too, it’s ${pct((p.value / wide) * 100)}.`] : [],
  };
}

// ---- One thing in terms of another ------------------------------------------------------------

/** What a part of a question's form names: "PORTFOLIO", "SYM", "NUM SYM", "GROUP", "CASH". */
const THING = '(?:NUM of (?:PORTFOLIO|CASH)|NUM (?:SHARES )?(?:of )?SYM|PRICE (?:of )?SYM|SYM PRICE|PORTFOLIO|ALL HOLDINGS|SYM|GROUP|CASH)';
const IN_SYM = [
  // "How many btc is my whole account", "how much bitcoin is my portfolio worth".
  new RegExp(`^(?:HOWMANY|HOWMUCH) (?:SHARES )?(?:of )?SYM (?:SHARES )?(?:is |are |do |does |i |BUY |RECEIVED |with |for |from |MEASURE )*(?:ALL )?(${THING})(?: (?:WORTH|MEASURE|BUY|be|TIME|to))*$`),
  // "My whole portfolio in btc", "what is my account worth in shares of voo", "convert my cash to btc".
  new RegExp(`^(?:what |HOWMUCH |how |is |are |MEASURE |WORTH (?:of )?|ALL (?:of )?)*(${THING})(?: (?:WORTH|TOTAL|MEASURE|TIME))* (?:in|to|into|as|MEASURE)(?: (?:SHARES|of|MEASURE))* SYM(?: (?:SHARES|HOWMUCH|HOWMANY|MEASURE|TIME|is|IT))*$`),
];
const inSymForm = (q) => { for (const [i, re] of IN_SYM.entries()) { const m = q.form.match(re); if (m) return { what: m[1], first: i === 0 }; } return null; };
/** A price and the thing to measure with it, from "how many X is Y" or "Y in X". */
function inSym(q, book) {
  const { what, first } = inSymForm(q);
  const a = needHome(book);
  const unit = first ? q.syms[0] : q.syms.at(-1);
  const p = heldOrSay(book, unit);
  if (!p || !(p.price > 0)) throw new Decline('not-in-data', `You don’t hold ${unit.symbol}, so I don’t have its price.`);
  let label; let v; const steps = [];
  if (/SYM/.test(what)) {
    const s = first ? q.syms.at(-1) : q.syms[0];
    const x = heldOrSay(book, s);
    if (!x) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its price.`);
    const n = /NUM/.test(what) ? q.nums[0].v : /PRICE/.test(what) ? 1 : null;
    v = n == null ? x.value : n * x.price;
    label = n == null ? `All your ${x.symbol}` : `${qty(n)} ${x.symbol}`;
    steps.push(`${qty(n ?? x.quantity)} ${x.symbol} × ${priceOf(x)} = ${money(v)}`);
  } else if (/NUM/.test(what)) {
    const base = /CASH/.test(what) ? a.cash : book.snap.accountValue ?? a.total;
    v = (base * q.nums[0].v) / 100; label = `${qty(q.nums[0].v)}% of your ${/CASH/.test(what) ? 'cash' : 'account'}`; steps.push(`${money(base)} × ${qty(q.nums[0].v)}% = ${money(v)}`);
  } else if (what === 'GROUP') { const g = group(a, q.groups[0]); v = g.value; label = `Your ${groupWord(g.name)}`; steps.push(`${label}: ${money(v)}`);
  } else if (what === 'CASH') { v = a.cash; label = 'Your cash'; steps.push(`Cash: ${money(v)}`);
  } else if (/HOLDINGS/.test(what)) { v = a.invested; label = 'All your holdings together'; steps.push(`${label}: ${money(v)}`);
  } else { v = book.snap.accountValue ?? a.total; label = 'Your whole account'; steps.push(`Account value: ${money(v)}`); }
  const n = v / p.price;
  const show = p.kind === 'crypto' ? qty(n) : qty(Number(n.toFixed(4)));
  return { headline: `${label} (${money(v)}) ${what === 'GROUP' && !one(q.groups[0]) ? 'are' : 'is'} worth ${show} ${p.symbol} at today’s ${priceOf(p)}.`, values: [num(`Worth in ${p.symbol}`, n), usd('Value', v)], steps: [...steps, `÷ ${priceOf(p)} = ${show} ${p.symbol}`] };
}

/** "200 in NVDA", "how many shares is $500 of VOO": dollars as shares. */
function dollarsOf(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, q.syms[0]);
  if (!p || !(p.price > 0)) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I don’t have its price.`);
  const { v } = q.nums[0];
  const n = v / p.price;
  return { headline: `${money(v)} of ${symbol} is ${qty(Number(n.toFixed(6)))}${p.kind === 'crypto' ? ` ${symbol}` : n === 1 ? ' share' : ' shares'} at today’s ${priceOf(p)}.`, values: [num('Shares', n), usd('Worth', v)], steps: [`${money(v)} ÷ ${priceOf(p)} = ${qty(Number(n.toFixed(6)))}`] };
}

/** "How much bigger is VOO than NVDA in percent". */
const pctBigger = (q) => itemCount(q) === 2 && q.has('THAN') && q.has('MORE', 'LESS', 'DIFF') && /\b(?:bigger|larger|more|smaller|less)\b/.test(q.lower) && (/\b(?:in|as a) (?:percent|%|percentage)$/.test(q.lower) || /^(?:what |how much |by what )?(?:percent|percentage|%) (?:bigger|larger|more|smaller|less)\b/.test(q.lower)) && !/\b(?:today|up|down|gain|return)\b/.test(q.lower);

/** The two things around a word, or a share of the whole when the other one is the total. */
function ratio(q, book) {
  const a = needHome(book);
  const items = itemsOf(q, book);
  const missing = items.filter((x) => x.missing).map((x) => x.label);
  if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}, so there’s nothing to compare.`);
  if (items.length === 1) items.push({ label: 'your account', value: book.snap.accountValue ?? a.total, whole: true });
  const [x, y] = items;
  const byPrice = q.has('PRICE');
  const byShares = !byPrice && q.has('SHARES') && !q.has('WORTH');
  if ((byPrice || byShares) && !(x.p && y.p)) throw new Decline('unclear', 'A group has no single price or share count. Ask how their values compare.');
  const of = (i) => (byPrice ? i.p.price : byShares ? i.p.quantity : i.value);
  const show = (i) => (byPrice ? priceOf(i.p) : byShares ? `${qty(i.p.quantity)} shares` : money(i.value));
  for (const i of [x, y]) if (!(of(i) > 0)) throw new Decline('not-in-data', i.group ? `You don’t have any ${groupWord(i.group)}, so there’s nothing to compare.` : `${i.label} is worth nothing now, so there’s no ratio.`);
  const r = of(x) / of(y);
  const share = y.whole ? `, ${pct(r * 100)} of it` : '';
  const twice = /\btwice\b/.test(q.lower) && ASKS.test(q.lower) ? `${r >= 2 ? 'Yes' : 'No'}: ` : '';
  const isAre = x.group && !one(x.group) ? 'are' : 'is';
  const name = (i) => (i.whole ? i.label : i.group ? `your ${groupWord(i.group)}` : i.label);
  const both = of(x) + of(y);
  return {
    headline: y.whole ? `${name(x).replace(/^y/, 'Y')} ${isAre} ${pct(r * 100, 2)} of your account: ${show(x)} of ${show(y)}.` : `${twice}${twice ? name(x) : name(x).replace(/^y/, 'Y')} ${isAre} ${r.toFixed(2)} times ${name(y)}${byPrice ? ' in price' : byShares ? ' in share count' : ''}: ${show(x)} against ${show(y)}${share}.${q.has('PCT') ? ` That’s ${pct(Math.abs(r - 1) * 100)} ${r >= 1 ? 'more' : 'less'}.` : ''}${q.has('RATIO') && !byPrice && !byShares ? ` Between them that’s ${pct((of(x) / both) * 100, 0)} to ${pct((of(y) / both) * 100, 0)}.` : ''}`,
    values: [num('Times', r), ...(q.has('PCT') ? [per('Difference', (r - 1) * 100)] : []), ...(y.whole ? [per('Share', r * 100)] : []), ...items.map((i) => ({ label: i.label, v: of(i), unit: byShares ? 'count' : 'usd' }))],
    steps: [`${show(x)} ÷ ${show(y)} = ${r.toFixed(3)}`],
  };
}

/** "NVDA value minus AAPL value". */
function minus(q, book) {
  needHome(book);
  const [x, y] = itemsOf(q, book);
  const missing = [x, y].filter((i) => i.missing).map((i) => i.label);
  if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}, so there’s nothing to subtract.`);
  if (q.has('PRICE') && !(x.p && y.p)) throw new Decline('unclear', 'A group has no single price. Ask how their values compare.');
  const of = (i) => (q.has('PRICE') ? i.p.price : i.value);
  const d = of(x) - of(y);
  return { headline: `${x.label} minus ${y.label} is ${money(d)}: ${money(of(x))} − ${money(of(y))}${q.has('PRICE') ? ' a share' : ''}.`, values: [usd('Difference', d), usd(x.label, of(x)), usd(y.label, of(y))], steps: [`${money(of(x))} − ${money(of(y))} = ${money(d)}`] };
}

/** "NVDA's weight excluding cash", "my allocation without crypto": shares of what is left. */
function shareWithout(q, book) {
  const a = needHome(book);
  const not = q.tokens.findIndex((t) => t.tag === 'NOT');
  // What is left without cash is known even when the cash itself isn't.
  const noCash = q.has('CASH');
  const all = itemsOf({ ...q, tokens: q.tokens.map((t) => (t.tag === 'CASH' ? { ...t, tag: 'FILL' } : t)) }, book);
  const wanted = all.filter((x) => x.at < not);
  const out = [...all.filter((x) => x.at > not), ...(noCash ? [{ group: 'Cash', label: 'Cash', one: true }] : [])];
  const missing = all.filter((x) => x.missing).map((x) => x.label);
  if (missing.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd(missing)}.`);
  for (const x of wanted) for (const y of out) if (x.label === y.label || (x.p && y.kind === x.kind && y.group) || (y.p && x.kind === y.kind && x.group)) throw new Decline('unclear', `${x.p ? x.label : y.label} is part of your ${groupWord(x.group ?? y.group)}, so I can’t tell what to leave out. Ask for their values instead.`);
  const less = joinAnd(out.map((x) => (x.group ? groupWord(x.group) : x.label)));
  const base = out.some((x) => x.group === 'Cash') ? a.invested - out.filter((x) => x.group !== 'Cash').reduce((n, x) => n + x.value, 0) : a.total - out.reduce((n, x) => n + x.value, 0);
  if (!(base > 0)) throw new Decline('not-in-data', 'That leaves nothing to take a share of.');
  const rows = wanted.length ? wanted : a.groups.filter((g) => g.value > 0).map((g) => ({ label: g.name, group: g.name, kind: KIND[g.name], value: g.value - out.filter((x) => x.p && x.kind === KIND[g.name]).reduce((n, x) => n + x.value, 0) })).filter((g) => !out.some((x) => x.group === g.group));
  const share = (x) => (x.value / base) * 100;
  return {
    headline: wanted.length ? `Without ${less}, ${joinAnd(rows.map((x) => `${x.group && x.group !== 'Cash' ? `your ${groupWord(x.group)} ${one(x.group) ? 'is' : 'are'}` : `${x.label} is`} ${pct(share(x))}`))} of ${out.some((x) => x.group === 'Cash') && out.length === 1 ? 'your holdings' : 'the rest'}${rows.length > 1 ? `, ${pct(rows.reduce((n, x) => n + share(x), 0))} together` : ''}. Counting ${out.length > 1 ? 'them' : one(out[0].group) || out[0].p ? 'it' : 'them'}, ${rows.length > 1 ? 'they’re' : 'it’s'} ${joinAnd(rows.map((x) => pct((x.value / a.total) * 100)))}.`
      : `Without ${less}: ${joinAnd(rows.map((x) => `${x.label} ${pct(share(x))}`))}.`,
    values: rows.flatMap((x) => [per(`${x.label} without ${less}`, share(x)), usd(`${x.label} value`, x.value)]), steps: [`What’s left: ${money(base)}`, ...rows.map((x) => `${x.label}: ${money(x.value)} ÷ ${money(base)} = ${pct(share(x), 2)}`)], notes: unreadNote(a),
  };
}

/** "Is NVDA too big a part of my account", "do I have a lot of crypto": the share, and lines to hold it against. */
function sizeAgainst(q, book) {
  const a = needHome(book);
  const x = itemsOf(q, book)[0];
  if (x.missing) return notHeld(x.label);
  const share = (x.value / a.total) * 100;
  const label = x.group ? `Your ${groupWord(x.group)} ${one(x.group) ? 'is' : 'are'}` : `${x.label} is`;
  const place = x.p ? a.positions.indexOf(x.p) + 1 : 0;
  const target = x.group && book.targets && Number.isFinite(Number(book.targets[x.group])) ? Number(book.targets[x.group]) : null;
  const line2 = x.p ? ` It’s ${place === 1 ? 'your largest holding' : `number ${place} of your ${a.positions.length} holdings by size`}.${x.p.kind === 'etf' ? ' A fund is spread over many companies.' : ` Folioglass calls a portfolio concentrated when one holding is 25% or more, and this is ${share >= 25 ? 'over' : 'under'} that.`}`
    : target != null ? ` Your own target for it is ${pct(target, 0)}, so that’s ${pct(Math.abs(share - target))} ${share >= target ? 'over' : 'under'}.`.replace(/%( over| under)/, ' points$1') : '';
  return { headline: `${label} ${pct(share)} of your portfolio (${money(x.value)}).${line2} Whether that’s too much is your call.`, values: [per(`${x.label} share of portfolio`, share), usd(`${x.label} value`, x.value), ...(place ? [num('Rank', place)] : [])], steps: [itemLine(x, a), shareStep('', x.value, a)] };
}

/** "Are my top 5 over 70%". */
function topCheck(q, book) {
  const a = needHome(book);
  const n = Math.min(q.nums.find((x) => x.unit === 'plain').v, a.positions.length);
  const limit = q.nums.find((x) => x.unit === 'pct').v;
  const list = a.positions.slice(0, n);
  const sum = list.reduce((s, p) => s + p.pct, 0);
  const yes = q.has('OVER') ? sum > limit : sum < limit;
  return { headline: `${yes ? 'Yes' : 'No'}: your top ${n} (${joinAnd(list.map((p) => p.symbol))}) are ${pct(sum)} of your portfolio.`, values: [per(`Top ${n}`, sum)], steps: list.map((p) => shareStep(p.symbol, p.value, a)), notes: unreadNote(a) };
}

/** "Where does BTC rank in my portfolio". */
function rankOf(q, book) {
  const a = needHome(book);
  const { symbol } = q.syms[0];
  const p = heldOrSay(book, q.syms[0]);
  if (!p) return notHeld(symbol);
  const at = a.positions.indexOf(p) + 1;
  return { headline: `${symbol} is number ${at} of your ${plural(a.positions.length, 'holding')} by size: ${money(p.value)}, ${pct(p.pct)} of your portfolio.`, values: [num('Rank', at), usd(`${symbol} value`, p.value), per(`${symbol} share of portfolio`, p.pct)], steps: a.positions.map(line), notes: unreadNote(a) };
}

/** What you have in holdings that pay dividends. */
function dividendPayers(q, book) {
  const a = needHome(book);
  const unread = a.positions.filter((p) => p.kind !== 'crypto' && !book.holdings[p.symbol]).map((p) => p.symbol);
  if (unread.length) throw new Decline('missing', `I haven’t read ${joinAnd(unread)}’s page yet, so I don’t know whether ${unread.length > 1 ? 'they pay' : 'it pays'} a dividend.`, { need: { details: true } });
  const year = book.now - 366 * 86400e3;
  const pays = (p) => (book.holdings[p.symbol]?.dividends ?? []).some((d) => d.date >= year) || book.holdings[p.symbol]?.dividendYield > 0;
  const g = q.groups[0];
  const list = a.positions.filter((p) => p.kind !== 'crypto' && pays(p) && (g !== 'Stocks' || !onlyIndividual(q) || p.kind === 'stock') && (g !== 'ETFs' || p.kind === 'etf'));
  if (!list.length) return { headline: 'None of your holdings paid a dividend in the last year.', values: [usd('Value', 0)], steps: [] };
  const sum = list.reduce((n, p) => n + p.value, 0);
  const stocks = list.filter((p) => p.kind === 'stock');
  const only = g === 'Stocks' && stocks.length < list.length ? stocks.reduce((n, p) => n + p.value, 0) : null;
  return { headline: `${pct((sum / a.total) * 100)} of your portfolio (${money(sum)}) is in the ${plural(list.length, 'holding')} that ${list.length === 1 ? 'pays' : 'pay'} a dividend: ${joinAnd(list.map((p) => p.symbol))}.${only != null ? ` Without the ETFs, it’s ${pct((only / a.total) * 100)} (${money(only)}).` : ''}`,
    values: [per('Share of portfolio', (sum / a.total) * 100), usd('Value', sum), num('Holdings', list.length), ...(only != null ? [per('Individual stocks', (only / a.total) * 100), usd('Individual stocks value', only)] : [])], steps: [...list.map(line), shareStep('', sum, a)], notes: ['Counted when it paid in the last year or shows a yield, however small.', ...unreadNote(a)] };
}

/** "4% of my account a month", "the 4% rule", "what would my cash earn at 4%": a yearly percent, by year and by month. */
function yearly(q, book) {
  const a = needHome(book);
  const cash = q.has('CASH');
  const share = q.nums[0].v;
  const base = cash ? a.cash : book.snap.accountValue ?? a.total;
  if (!(base > 0)) throw new Decline('not-in-data', cash ? 'You have no cash to earn anything.' : 'Your account isn’t worth anything to take a percent of.');
  const y = (base * share) / 100;
  return { headline: cash ? `At ${qty(share)}% a year, your ${money(base)} in cash would earn about ${money(y)} a year, or ${money(y / 12)} a month.` : `${qty(share)}% of your account is ${money(y)}. Taken over a year, that’s ${money(y / 12)} a month.`, values: [usd('A year', y), usd('A month', y / 12)], steps: [`${money(base)} × ${qty(share)}% = ${money(y)}`, `÷ 12 = ${money(y / 12)}`], notes: cash ? ['Before compounding, and only if the rate stays the same.'] : ['On what your account is worth today.'] };
}

/** "What is 15% of my total gain". */
function percentOfGain(q, book) {
  const s = q.syms[0];
  if (s && !heldOrSay(book, s)) return notHeld(s.symbol);
  const gain = s ? costOf(book, s.symbol).totalReturn : needAllReturns(book).rows.reduce((n, r) => n + r.totalReturn, 0);
  const share = q.has('HALF') ? 50 : q.nums[0].v;
  const v = (gain * share) / 100;
  return { headline: `${qty(share)}% of your ${s ? `${s.symbol} ` : 'total '}${gain < 0 ? 'loss' : 'gain'} (${money(Math.abs(gain))}) is ${money(Math.abs(v))}.`, values: [usd('Amount', v), usd('Gain', gain)], steps: [`${money(Math.abs(gain))} × ${qty(share)}% = ${money(Math.abs(v))}`], notes: ['The gain is on what you hold now, against what you paid. It isn’t a tax figure.'] };
}

/** "11 shares at 484.20". */
function sharesAt(q) {
  const [n, at] = q.nums;
  const v = n.v * at.v;
  const s = q.syms[0]?.symbol;
  return { headline: `${qty(n.v)}${s ? ` ${s}` : n.v === 1 ? ' share' : ' shares'} at ${money(at.v)} is ${money(v)}.`, values: [usd('Total', v)], steps: [`${qty(n.v)} × ${money(at.v)} = ${money(v)}`] };
}

/** "How many shares do I own in total". */
function countShares(q, book) {
  const a = needHome(book);
  const list = a.positions.filter((p) => p.kind !== 'crypto' && (!q.groups.length || p.kind === KIND[q.groups[0]]));
  const coins = q.groups.length ? [] : a.positions.filter((p) => p.kind === 'crypto');
  const n = list.reduce((s, p) => s + p.quantity, 0);
  return { headline: `You own ${plural(n, 'share')} across ${plural(list.length, q.groups[0] === 'ETFs' ? 'ETF' : q.groups[0] === 'Stocks' ? 'individual stock' : 'stock and ETF', q.groups[0] === 'ETFs' ? 'ETFs' : q.groups[0] === 'Stocks' ? 'individual stocks' : 'stocks and ETFs')}${coins.length ? `, plus ${joinAnd(coins.map((p) => `${qty(p.quantity)} ${p.symbol}`))}` : ''}.`, values: [num('Shares', n), num('Holdings', list.length)], steps: list.map((p) => `${p.symbol}: ${qty(p.quantity)}`), notes: ['Shares of different companies aren’t worth the same, so this only counts them.', ...unreadNote(a)] };
}

/** "My cheapest stock", "which is more expensive, NVDA or AAPL": the price of one share. */
function priceRank(q, book) {
  const a = needHome(book);
  const small = q.has('CHEAP');
  const list = (q.syms.length ? q.syms.map((s) => { const p = heldOrSay(book, s); if (!p) throw new Decline('not-in-data', `You don’t hold ${s.symbol}, so I don’t have its price.`); return p; }) : poolFor(q, a).pool).slice().sort((x, y) => (small ? x.price - y.price : y.price - x.price));
  if (!list.length) return { headline: `You don’t hold any ${groupWord(q.groups[0] ?? 'Stocks')}.`, values: [num('Holdings', 0)], steps: [] };
  const rest = list.slice(1, 4);
  return { headline: `By the price of one share, ${list[0].symbol} is ${q.syms.length === 2 ? (small ? 'cheaper' : 'more expensive') : small ? 'the cheapest' : 'the most expensive'}, at ${priceOf(list[0])}.${rest.length ? ` Then ${joinAnd(rest.map((p) => `${p.symbol} ${priceOf(p)}`))}.` : ''}`, values: list.slice(0, 4).map((p) => usd(`${p.symbol} price`, p.price)), about: list[0].symbol, steps: list.map((p) => `${p.symbol}: ${priceOf(p)}`), notes: ['A low price per share doesn’t make a company good value.'] };
}

function sats(q, book) {
  const p = needHome(book) && book.heldAll('BTC').find((x) => x.kind === 'crypto');
  if (!p) return { ...notHeld('BTC'), headline: 'You don’t hold any bitcoin, so no sats.' };
  return { headline: `You have ${Math.round(p.quantity * 1e8).toLocaleString('en-US')} sats (${qty(p.quantity)} BTC), worth ${money(p.value)}.`, values: [num('Sats', p.quantity * 1e8), usd('BTC value', p.value)], steps: [`${qty(p.quantity)} BTC × 100,000,000 = ${Math.round(p.quantity * 1e8).toLocaleString('en-US')} sats`] };
}

// ---- Which reading ---------------------------------------------------------------------------------

/** The word a "not" is about: "not counting cash", "cash not invested". */
const notWhat = (q) => { const i = q.tokens.findIndex((t) => t.tag === 'NOT'); return i < 0 ? null : q.tokens.slice(i + 1).find((t) => !['ALL', 'THROUGH', 'HOLDINGS'].includes(t.tag))?.tag ?? null; };
/** Whether "in my ETFs" or "through funds" is what the question is about (calc-plan.js answers those). */
export const viaFunds = (q) => q.syms.length > 0 && (q.has('THROUGH', 'DIRECT') || (q.groups.includes('ETFs') && /(?<!\band )\b(?:in|inside|within|from|by|across|through) (?:any of |all |all of )?(?:my |the |these )?(?:etfs?|funds?|index funds?|index etfs?)\b/.test(q.lower) && !/\bor (?:in )?(?:my )?(?:etfs?|funds?)\b/.test(q.lower)) || (q.groups.includes('ETFs') && q.has('WHICH', 'HAVE') && /\b(?:which|what|do|does) (?:of )?(?:my |the )?(?:etfs?|funds?)\b.*\b(?:have|has|hold|holds|own|owns)\b/.test(q.lower) && !/\bi (?:have|hold|own)\b/.test(q.lower)));
/** Whether two holdings are asked about as a company inside a fund: "how much NVDA is in VOO", "what percent of VOO is NVDA". */
export function insideFund(q) {
  if (q.syms.length !== 2) return null;
  const [x, y] = q.syms;
  const fund = [x, y].filter((s) => KNOWN_ETFS.has(s.symbol));
  if (fund.length !== 1) return null;
  const [f] = fund;
  const c = f === x ? y : x;
  const [F, C] = [esc(f.low), esc(c.low)];
  const s = q.lower;
  if (new RegExp(`${C} (?:(?!\\b(?:and|or|vs|versus|than|plus|\\+)\\b)[^ ]+ )*?(?:in|inside|within) (?:my |the )?${F}(?= |$)`).test(s)) return { f, c };
  if (new RegExp(`(?:${PART}|much|any) of (?:my |the )?${F} (?:.* )?${C}(?= |$)`).test(s)) return { f, c };
  if (new RegExp(`(?:does|do|is|how much|any) (?:my |the )?(?:${C} )?(?:does |is |in )*(?:my |the )?${F} `).test(s) && q.has('THROUGH')) return { f, c };
  return null;
}
const relates = (q) => /\bas an? (%|percent|percentage|share|fraction)\b/.test(q.lower) || q.syms.some((s) => partOf(q, s.low)) || !!insideFund(q);
const sizeWords = 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL HOLDINGS TIME ALL';

export const HOLDINGS = [
  {
    id: 'account-value', need: 'PORTFOLIO|WORTH|TOTAL|HOWMUCH', may: 'WORTH HAVE PORTFOLIO TOTAL TIME ALL WITHCASH', time: isNow, rank: -1,
    // "How is my account" asks how it did, "what's in my account" for a list, "how much of my own money" for deposits.
    if: (q) => nowOk(q) && (q.has('PORTFOLIO', 'WORTH', 'TOTAL') || (q.has('HOWMUCH') && (q.has('HAVE') || /\bin (my |the )?(robinhood|here)$/.test(q.lower)))) && !/\bown money\b/.test(q.lower) && !(/^(so |and |hey )*how\b/.test(q.lower) && !q.has('HOWMUCH')) && !(/^(what|whats)\b.*\bin my\b/.test(q.lower) && !q.has('WORTH', 'TOTAL', 'HOWMUCH')) && !/\bhow (much|big) (of )?a\b/.test(q.lower),
    read: () => 'your whole account’s value now',
    run(q, book) {
      const a = needHome(book);
      const v = book.snap.accountValue ?? a.total;
      return {
        headline: `Your account is worth ${money(v)}.`,
        values: [usd('Account value', v)],
        steps: [book.snap.accountValue != null ? `Robinhood shows ${money(v)} on your home page` : 'Holdings plus cash', ...(a.state === 'ok' ? [`Holdings ${money(a.invested)} + cash ${money(a.cash)} = ${money(a.total)}`] : [`Holdings: ${money(a.invested)}`])],
      };
    },
  },
  {
    id: 'invested-value', need: 'HOLDINGS|INVESTED|CASH WORTH|HOWMUCH|HAVE|PCT|TOTAL|PORTFOLIO', may: 'HOWMUCH WORTH HAVE PORTFOLIO TOTAL HOLDINGS INVESTED TIME ALL', uses: 'NOT CASH IF PCT', time: isNow,
    if: (q) => (q.has('NOT') ? notWhat(q) === 'CASH' : !q.has('CASH', 'IF')) && q.has('HOLDINGS', 'INVESTED', 'NOT') && (!q.has('PCT') || q.has('INVESTED')) && !(q.has('HOLDINGS') && !q.has('HOWMUCH', 'WORTH', 'PCT', 'INVESTED', 'NOT')) && !(q.has('PCT') && q.has('HOLDINGS')) && !/\bhow (much|big) (of )?a\b/.test(q.lower) && !(/^(so |and )*how\b/.test(q.lower) && !q.has('HOWMUCH')),
    read: () => 'what your holdings are worth now, without cash',
    run(q, book) {
      const a = needHome(book);
      const r = book.returns;
      const share = q.has('PCT') || (q.has('PORTFOLIO') && q.has('INVESTED'));
      const wantsCost = q.has('INVESTED') && !share;
      const cost = wantsCost && r?.rows.length === a.positions.length ? r.cost : null;
      const p = (a.invested / a.total) * 100;
      return {
        headline: `Your holdings are worth ${money(a.invested)}${share ? `, ${pct(p)} of your portfolio` : ''}${cost != null ? `. You paid ${money(cost)} for them` : wantsCost ? '. I haven’t read what you paid for all of them' : ''}.`,
        values: [usd('Holdings value', a.invested), ...(cost != null ? [usd('Paid', cost)] : []), ...(share ? [per('Share of portfolio', p)] : [])],
        steps: [`${plural(a.positions.length, 'holding')} added up: ${money(a.invested)}`, ...(a.state === 'ok' ? [`Not counted: ${money(a.cash)} in cash`] : [])], notes: unreadNote(a),
      };
    },
  },
  {
    id: 'cash', need: 'CASH|INVESTED|FREE|ENOUGH|BUY|COST|TRADE', may: 'HOWMUCH HAVE PORTFOLIO TOTAL WORTH TIME ALL INVESTED HOLDINGS FREE ENOUGH COST TRADE', uses: 'CASH PCT NOT BUY', time: isNow, rank: 2,
    // "Cash value of my account" is the account's value, not your cash.
    if: (q) => (!q.has('HOLDINGS') || /\bcash (position|holdings?)\b/.test(q.lower)) && leftOver(q) && (!q.has('BUY', 'COST', 'TRADE') || toSpend(q)) && !/\bcash value\b|\bin cash\b/.test(q.lower.replace(/\b(have|is|left|sitting|much|percent|percentage|%|portfolio|account|money|holding|got|do i have) in cash\b/g, '')) && !(q.has('WORTH') && q.has('PORTFOLIO')) && (q.has('NOT') ? notWhat(q) === 'INVESTED' : (q.has('CASH', 'FREE', 'ENOUGH') || toSpend(q)) && !q.has('INVESTED')) && !/\band (my )?(cash|portfolio|account|total)\b|\bcash and (my )?(portfolio|account|total)\b/.test(q.lower),
    read: () => 'your cash (Robinhood’s buying power)',
    run(q, book) {
      const a = needHome(book);
      const cash = book.snap.buyingPower;
      if (a.state === 'margin' && /\bbuying power\b/.test(q.lower) && !/\bcash\b/.test(q.lower) && !q.has('PCT')) {
        return { headline: `Robinhood shows ${money(cash)} of buying power. That’s more than your account can hold in cash, so part of it is probably margin: money you’d borrow.`, values: [usd('Buying power', cash)], steps: ['Buying power on your Robinhood home page'] };
      }
      const known = a.cash; // declines when it isn't known
      const from = `Buying power on your Robinhood home page: ${money(cash)}`;
      if (known < 0) return { headline: `You have no cash: your balance is ${money(known)}, which means you’ve borrowed ${money(-known)}.`, values: [usd('Cash', known)], steps: [from] };
      const share = (known / a.total) * 100;
      // "How much money do I have left" can mean all of it.
      const all = !q.has('CASH', 'FREE', 'INVESTED') && !toSpend(q) ? ` Everything in your account together is ${money(book.snap.accountValue ?? a.total)}.` : '';
      return { headline: `You have ${money(known)} in cash, ${pct(share)} of your portfolio.${all}`, values: [usd('Cash', known), per('Cash share of portfolio', share), ...(all ? [usd('Account value', book.snap.accountValue ?? a.total)] : [])], steps: [from, shareStep('', known, a)] };
    },
  },
  // One thing measured in another: before the plain holding, which would say what you have of it.
  { id: 'in-terms-of', need: 'SYM PORTFOLIO|SYM|GROUP|CASH|HOLDINGS', may: 'PORTFOLIO GROUP HOLDINGS HOWMUCH WORTH SHARES ALL TOTAL MEASURE PRICE NUM TIME IT RECEIVED', uses: 'HOWMANY CASH BUY', syms: [1, 2], groups: [0, 1], nums: [0, 1], time: isNow, rank: 2, read: (q) => `the value of that in ${(inSymForm(q).first ? q.syms[0] : q.syms.at(-1)).symbol}`, run: inSym,
    if: (q) => { const f = inSymForm(q); return !!f && !insideFund(q) && !q.has('PCT') && (q.syms.length === 2) === /SYM/.test(f.what) && (!q.nums.length || (/NUM/.test(f.what) && (/SYM/.test(f.what) ? ['plain', 'shares'] : ['pct']).includes(q.nums[0].unit))) && !/\bmuch of\b/.test(q.lower) && !(q.has('BUY') && q.has('CASH')) && (f.first || q.has('MEASURE') || !/ (?:to|into) SYM/.test(q.form)) && words(q, 'RECEIVED').every((w) => w === 'get') && !/\bdid\b/.test(q.lower) && (f.first || !ASKS.test(q.lower)); } },
  { id: 'dollars-of', need: 'SYM NUM', may: 'HOWMUCH WORTH SHARES IT MEASURE TIME', uses: 'HOWMANY', time: isNow, rank: 1, read: (q) => `${money(q.nums[0].v)} of ${q.syms[0].symbol} in shares`, run: dollarsOf,
    // "How many shares of VOO is 5000": only dollars can be turned into shares.
    if: (q) => (q.nums[0].unit === 'usd' || (q.nums[0].unit === 'plain' && /^how many shares of \S+(?: \S+)? (?:is|are|for|in) (?:about )?[\d,.]+k?$/.test(q.lower))) && /^(?:what |HOWMUCH |HOWMANY |SHARES |of |is |are |do |i |for )*(?:SYM (?:SHARES )?(?:is |for |in ))?NUM(?: WORTH)?(?: of| in| into| WORTH| to)*(?: (?:SHARES of )?SYM)?(?: (?:is|in|are|HOWMUCH|HOWMANY|SHARES|IT|MEASURE|TIME|how|to))*$/.test(q.form) && !/\bi (?:have|paid|put)\b/.test(q.lower) },
  { id: 'ratio', need: 'RATIO|TIMES|HOWMANY|PCT SYM|GROUP|CASH', may: 'RATIO TIMES SYM GROUP HOLDINGS PORTFOLIO TOTAL WORTH HOWMUCH PRICE SHARES HAVE TIME ALL', uses: 'CASH THAN HOWMANY MORE LESS DIFF PCT', syms: [0, 2], groups: [0, 2], time: isNow, rank: 2, read: () => 'how many times one is the other', run: ratio,
    if: (q) => (q.has('PCT') ? pctBigger(q) : q.has('RATIO', 'TIMES') || /\bhow many times\b/.test(q.lower)) && !(q.has('DIFF') && !q.has('PCT')) && (itemCount(q) === 2 || (itemCount(q) === 1 && q.has('RATIO') && q.has('PORTFOLIO', 'TOTAL', 'HOLDINGS'))) && !(q.has('SHARES', 'PRICE') && /p\/e|earnings/.test(q.lower)) && !(q.has('HOWMANY') && !/\bhow many times\b/.test(q.lower)) },
  { id: 'minus', need: 'NOT SYM|GROUP', may: 'SYM GROUP WORTH PRICE HOWMUCH', uses: 'NOT CASH', syms: [0, 2], groups: [0, 2], rank: 1, read: () => 'one less the other', run: minus,
    if: (q) => itemCount(q) === 2 && /^(?:what |HOWMUCH |is )*(?:SYM|GROUP)(?: WORTH| PRICE)? NOT (?:SYM|GROUP|CASH)(?: WORTH| PRICE)?$/.test(q.form) && q.tokens.find((t) => t.tag === 'NOT').low === 'minus' && !(q.syms.length === 1 && q.groups.length === 1 && KIND[q.groups[0]] === (KNOWN_ETFS.has(q.syms[0].symbol) ? 'etf' : 'stock')) },
  { id: 'share-without', need: 'NOT PCT|MIX SYM|GROUP|CASH', may: 'SYM GROUP PCT MIX HOLDINGS HAVE HOWMUCH PORTFOLIO TOTAL INVESTED ALL WITHCASH TIME THROUGH', uses: 'NOT CASH PCT THAN', syms: [0, 6], groups: [0, 3], time: isNow, rank: 2, read: () => 'shares of your portfolio without what you leave out', run: shareWithout,
    if: (q) => { const at = q.tokens.findIndex((t) => t.tag === 'NOT'); const thing = (t) => ['SYM', 'GROUP', 'CASH'].includes(t.tag); const [b, c] = [q.tokens.slice(0, at), q.tokens.slice(at + 1)];
      return c.some(thing) && c.every((t) => thing(t) || ['WITHCASH', 'THAN', 'PORTFOLIO', 'ALL'].includes(t.tag) || (t.tag === 'THROUGH' && t.low === 'counting')) && (b.some(thing) ? !b.some((t) => t.tag === 'CASH') : b.some((t) => t.tag === 'MIX' || /^(allocation|allocations|weights|percentages|weightings)$/.test(t.low))) && (!q.has('THAN') || q.has('WITHCASH')) && q.tokens.filter((t) => t.tag === 'NOT').length === 1 && !b.some((t) => t.tag === 'GROUP' && t.group === 'Cash') && !ASKS.test(q.lower) && !q.groups.some((g) => c.some((t) => t.tag === 'SYM' && b.some((x) => x.group === g) && (KNOWN_ETFS.has(t.symbol) ? g === 'ETFs' : g === 'Stocks'))); } },
  { id: 'size-against', need: 'TOOMUCH|OFF SYM|GROUP|CASH', may: 'TOOMUCH OFF PORTFOLIO HAVE HOLDINGS INVESTED ALL TIME HOWMUCH', uses: 'CASH PCT', syms: [0, 1], groups: [0, 1], time: isNow, rank: 1, read: (q) => `how big a part of your portfolio ${q.syms[0]?.symbol ?? (q.groups[0] ?? 'cash')} is`, run: sizeAgainst,
    if: (q) => itemCount(q) === 1 && !(q.groups[0] === 'Stocks' && /\b(any|one|single|a) (single |one )?(stock|company)\b/.test(q.lower)) && (ASKS.test(q.lower) || /\btoo (much|big|heavy|large|high)\b/.test(q.lower)) && (q.has('TOOMUCH') || (q.syms.length === 1 && /\b(overweight|underweight)\b/.test(q.lower))) && !/\b(lose|lost|paid|pay|spend|spent|cost)\b/.test(q.lower) },
  { id: 'top-check', need: 'BIGGEST NUM OVER|UNDER', may: 'HOLDINGS PORTFOLIO TOTAL', uses: 'BIGGEST OVER UNDER PCT', nums: 2, rank: 2, read: () => 'how much your largest holdings are together', run: topCheck, if: (q) => ASKS.test(q.lower) && /\b(?:top|biggest|largest)\b/.test(q.lower) && !(q.has('OVER') && q.has('UNDER')) && q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v >= 1 && q.nums[0].v <= 50 && q.nums[1].unit === 'pct' && !/\bat (?:least|most)\b/.test(q.lower) },
  { id: 'rank-of', need: 'RANK SYM', may: 'WHERE PORTFOLIO HOLDINGS WORTH TIME ALL HOWMUCH', time: isNow, rank: 1, read: (q) => `where ${q.syms[0].symbol} comes among your holdings by size`, run: rankOf },
  { id: 'rank-of', need: 'SYM', may: 'WHERE PORTFOLIO HOLDINGS TIME', time: isNow, rank: 2, read: (q) => `where ${q.syms[0].symbol} comes among your holdings by size`, run: rankOf, if: (q) => /^(?:what|which) (?:number|place|position|spot) is\b|^wheres? (?:is |does )?\S+ (?:(?:rank|stand)\b|(?:in|among) my (?:portfolio|account|holdings|positions)$)/.test(q.lower) },
  { id: 'weights', need: 'PCT', may: 'PORTFOLIO HOLDINGS HAVE GROUP ALL TOTAL TIME', uses: 'PCT LIST', groups: [0, 1], time: isNow, rank: 1, read: () => 'each holding’s share of your portfolio', run: listed,
    if: (q) => (/\b(weights|percentages|weightings|percents)\b/.test(q.lower) && !q.has('MIX') && (q.has('LIST', 'HOLDINGS', 'GROUP', 'ALL') || /\b(weights|weightings)\b/.test(q.lower))) || (q.has('LIST') && words(q, 'LIST').some((w) => /^(by|per) (holding|position|stock|company|ticker)$|^(each|every)$/.test(w)) && !/\b(asset|group|class)\b/.test(q.lower) && (q.has('HOLDINGS', 'GROUP') || /\b(by|per) (holding|position|stock|company|ticker)\b/.test(q.lower))) },
  { id: 'dividend-payers', need: 'DIVIDEND GROUP|HOLDINGS|RECEIVED', may: 'GROUP HOLDINGS HOWMUCH PORTFOLIO HAVE INVESTED WORTH TIME ALL RECEIVED TOTAL YIELD', uses: 'PCT', groups: [0, 1], time: isNow, rank: 3, read: () => 'what you have in holdings that pay dividends', run: dividendPayers,
    if: (q) => /\b(?:in|are|is) (?:my |the )?(?:dividend|dividends|div) (?:paying |payer |yielding )?(?:stocks?|etfs?|funds?|holdings?|payers?|companies|positions?|investments?)$|\b(?:in|are|is) (?:my |the )?(?:stocks|etfs|funds|holdings|companies|positions|things) (?:that |which )?(?:pay|paying) (?:a |me )?(?:dividends?|divs?)$/.test(q.lower) && q.has('PCT', 'HOWMUCH', 'WORTH') && !q.has('GAIN', 'LOSS') },
  { id: 'yearly', need: 'NUM', may: 'PORTFOLIO WITHDRAW PERMONTH PERYEAR HOWMUCH RULE INTEREST GAIN TOTAL ALL WORTH HAVE RECEIVED IT', uses: 'IF CASH PERMONTH PERYEAR PCT EXPECTED', rank: 2, read: (q) => `${qty(q.nums[0].v)}% a year of your ${q.has('CASH') ? 'cash' : 'account'}`, run: yearly,
    if: (q) => q.nums[0].unit === 'pct' && q.nums[0].v > 0 && q.nums[0].v <= 100 && !/\b(up|down|profit|return|returns)\b/.test(q.lower) && (q.has('CASH') ? q.has('INTEREST', 'GAIN', 'RECEIVED', 'YIELD') && /\b(at|earn|earns|earned|with|make|makes) (?:about |around )?\d/.test(q.lower) && !q.has('WITHDRAW', 'RULE')
      : (q.has('WITHDRAW') && (q.has('PERYEAR', 'PERMONTH', 'RULE', 'HOWMUCH') || q.has('PORTFOLIO'))) || q.has('RULE') || (q.has('PORTFOLIO') && q.has('PERYEAR', 'PERMONTH') && !q.has('GAIN', 'INTEREST', 'RECEIVED', 'IF')))
      // "Withdraw 4% a month" isn't "a month, at 4% (a year)".
      && (!(q.has('WITHDRAW') && q.has('PERMONTH')) || /\bat \d[\d.]* ?%$/.test(q.lower)) },
  { id: 'percent-of-gain', need: 'NUM|HALF GAIN', may: 'HOWMUCH TOTAL SYM UNREALIZED ALL SINCEBUY', uses: 'HALF', syms: [0, 1], nums: [0, 1], rank: 1, read: () => 'a part of your gain so far', run: percentOfGain,
    if: (q) => (q.nums.length ? q.nums[0].unit === 'pct' && !q.has('HALF') : q.has('HALF')) && /^(?:what |HOWMUCH |is )*(?:NUM|HALF) of (?:SYM )?(?:TOTAL |ALL |UNREALIZED )*(?:SYM )?GAIN(?: (?:on|from|in|SINCEBUY) ?(?:SYM)?)?$/.test(q.form) && words(q, 'GAIN').every((w) => /^(gains?|total gains?|profits?|total profit|returns?|total returns?)$/.test(w)) },
  { id: 'shares-at', need: 'NUM', may: 'SYM SHARES TOTAL HOWMUCH WORTH COST', syms: [0, 1], nums: 2, rank: 1, read: (q) => `${qty(q.nums[0].v)} × ${money(q.nums[1].v)}`, run: sharesAt,
    if: (q) => /^(?:what |HOWMUCH |is |are |TOTAL )*(?:SYM )?NUM (?:of )?(?:SHARES )?(?:SYM )?(?:SHARES )?at NUM(?: (?:is|TOTAL|HOWMUCH|WORTH|COST|SHARES))*$/.test(q.form) && ['shares', 'plain'].includes(q.nums[0].unit) && ['usd', 'plain'].includes(q.nums[1].unit) && (q.nums[0].unit === 'shares' || q.syms.length) && q.has('TOTAL', 'HOWMUCH', 'WORTH', 'COST') },
  { id: 'count-shares', need: 'HOWMANY|TOTAL SHARES', may: 'HAVE TOTAL ALL GROUP HOLDINGS PORTFOLIO TIME', uses: 'HOWMANY', groups: [0, 1], time: isNow, read: () => 'every share you own, counted', run: countShares, if: (q) => (/\bhow many (?:total |stock )?(?:shares|units)\b/.test(q.lower) || /\btotal (?:number of )?shares\b/.test(q.lower)) && q.has('HAVE', 'TOTAL', 'PORTFOLIO', 'GROUP') },
  { id: 'price-rank', need: 'CHEAP|EXPENSIVE', may: 'GROUP HOLDINGS COMPANY WHICH HAVE PRICE SHARES ALL PORTFOLIO TIME', uses: 'THAN', syms: [0, 4], groups: [0, 1], time: isNow, read: () => 'the price of one share', run: priceRank, if: (q) => !(q.has('CHEAP') && q.has('EXPENSIVE')) && q.syms.length !== 1 && !(q.groups[0] === 'ETFs' && !q.syms.length) && !(q.syms.length && q.syms.every((s) => KNOWN_ETFS.has(s.symbol)) && !q.has('PRICE')) && (!ASKS.test(q.lower) || (q.syms.length === 2 && q.has('THAN') && /^(?:is|are) /.test(q.lower))) && (q.syms.length > 1 || q.has('GROUP', 'HOLDINGS', 'COMPANY', 'HAVE')) },
  { id: 'sats', need: 'SATS', may: 'HAVE TOTAL WORTH SYM HOWMUCH TIME', uses: 'HOWMANY', syms: [0, 1], time: isNow, read: () => 'your bitcoin in sats', run: sats, if: (q) => q.syms.every((s) => s.symbol === 'BTC') },
  // "What does a share of NVDA cost": the price, not what you paid.
  { id: 'share-price', need: 'SYM PRICE', may: 'COST HOWMUCH TIME WORTH', time: isNow, rank: 1, read: (q) => `the price of ${q.syms[0].symbol} now`, run: (q, book) => holdingCard({ ...q, has: (...t) => q.has(...t.filter((x) => x !== 'WORTH')) }, book),
    // "What is one share of NVDA worth" is its price; "NVDA price and value" asks for more.
    if: (q) => (!q.has('WORTH') || words(q, 'PRICE').some((w) => /^(a|one|each|per|single) share/.test(w))) && !/\b(i|me|my|we|our)\b/.test(q.lower) && words(q, 'COST').every((w) => /^costs?$/.test(w)) },
  { id: 'holding', need: 'SYM', may: `${sizeWords} SHARES PRICE`, uses: 'PCT HOWMANY', time: isNow, read: (q) => `your ${q.syms[0].symbol} holding now`, run: holdingCard,
    if: (q) => nowOk(q, 'PRICE', 'HOWMANY', 'SHARES', 'PORTFOLIO') && q.has('HOWMUCH', 'HOWMANY', 'SHARES', 'WORTH', 'PRICE', 'HAVE', 'PCT', 'HOLDINGS', 'PORTFOLIO') && !partOf(q, q.syms[0].low) && (!q.has('PORTFOLIO') || !/\b(and|or) (my )?(whole |entire |total )?(portfolio|account|everything)\b|\b(portfolio|account|everything|total) and\b/.test(q.lower)) && !/\btotal and\b/.test(q.lower) && !new RegExp(`\\bfrom (?:my )?${esc(q.syms[0].low)}(?= |$)`).test(q.lower) && !(/^(so |and )*how\b/.test(q.lower) && !q.has('HOWMUCH', 'HOWMANY', 'PCT')) },
  // Just "NVDA", or "what's Apple at".
  { id: 'just-the-name', need: 'SYM', may: 'TIME WHERE', time: isNow, read: (q) => `your ${q.syms[0].symbol} holding now`, run: holdingCard, if: (q) => new RegExp(`^(?:my )?${esc(q.syms[0].low)}(?: stock| etf| money)?(?: in (?:dollars|usd|cash))?(?! today)$|^(?:what|whats|what is|where is|where|wheres) (?:the )?${esc(q.syms[0].low)}(?: stock| etf| shares)?(?: is)? at(?: now| right now| currently| at the moment| rn| atm| today| these days)?$`).test(q.lower) },
  { id: 'sizes', need: 'SYM|GROUP|CASH', may: `${sizeWords} SHARES PRICE WHICH INVESTED MIX`, uses: 'CASH MORE LESS THAN DIFF BIGGEST SMALLEST OVER UNDER LIST PCT HOWMANY', syms: [0, 12], groups: [0, 3], time: isNow,
    read: (q) => `${joinAnd([...q.syms.map((s) => s.symbol), ...new Set(q.groups), ...(q.has('CASH') ? ['cash'] : [])])}, sizes now`, run: sizes,
    if: (q) => itemCount(q) > 1 && !(q.has('HOWMANY') && !q.syms.length && !q.has(...COMPARES, 'HOWMUCH', 'WORTH', 'SHARES')) && (q.has(...COMPARES) || sideBySide(q)) && nowOk(q, 'PRICE', 'HOWMANY', 'SHARES') && !/\bcash value\b|\b(percent|percentage|%) (more|less|bigger|smaller|higher|lower)\b/.test(q.lower) && !q.nums.length && !viaFunds(q) && !relates(q) && measured(q)
      && !/\bhow many times\b/.test(q.lower) && !(q.has('PCT') && q.has('DIFF')) && !(q.has('PCT') && q.has('MORE', 'LESS') && !q.has('THAN', 'WHICH')) && !(q.has('MORE', 'LESS', 'BIGGEST', 'SMALLEST') && !q.has('THAN', 'WHICH', 'OVER', 'UNDER', 'DIFF'))
      && !(q.has('WHICH') && !q.has('MORE', 'LESS', 'BIGGEST', 'SMALLEST', 'OVER', 'UNDER'))
      && q.groups.concat(q.has('CASH') ? 'cash' : []).every((g) => !partOf(q, String(g).toLowerCase())) && !words(q, 'GROUP').some((g) => partOf(q, g)) && !(q.has('INVESTED') && !/\bdo i have\b/.test(q.lower))
      && !(q.has('HOLDINGS', 'PORTFOLIO') && q.has('MORE', 'LESS', 'THAN', 'DIFF', 'OVER', 'UNDER') && !/\b(of|in) my\b/.test(q.lower)) && !(/^(so |and )*how\b/.test(q.lower) && !q.has('HOWMUCH', 'HOWMANY', 'DIFF', 'PCT', 'MIX')) && !/\bstock split\b/.test(q.lower) },
  { id: 'inside-group', need: 'SYM GROUP PCT|HOWMUCH', may: 'HOWMUCH HAVE HOLDINGS TOTAL', uses: 'PCT', rank: 1, read: (q) => `${q.syms[0].symbol}’s share of your ${groupWord(q.groups[0])}`, run: insideGroup,
    if: (q) => words(q, 'GROUP').some((g) => partOf(q, g) || new RegExp(`much of my ${esc(g)}(?= |$)`).test(q.lower)) },
  { id: 'group', need: 'GROUP', may: `${sizeWords} INVESTED`, uses: 'PCT HOWMANY', groups: 1, time: isNow, read: (q) => `${q.groups[0]} in your portfolio now`, run: groupCard,
    if: (q) => q.has('HOWMUCH', 'WORTH', 'PCT', 'TOTAL') && !words(q, 'GROUP').some((g) => partOf(q, g)) && !(q.has('HOWMANY') && !q.has('HOWMUCH', 'WORTH')) && !(q.has('HOLDINGS') && /\bholdings? (and|or)\b|\b(and|or) (my )?holdings?\b/.test(q.lower)) && !(q.has('INVESTED') && !/\b(do i have|is|are) .*(invested|in the market)\b|\bmy portfolio\b/.test(q.lower) && !q.has('PCT')) },
  { id: 'ranked', need: 'BIGGEST|SMALLEST|MORE', may: 'HOLDINGS GROUP NUM WHICH HAVE PORTFOLIO WORTH HOWMUCH COMPANY TOTAL TIME SHARES SYM ALL PRICE WHERE', uses: 'BIGGEST SMALLEST PCT LIST MORE', syms: [0, 1], groups: [0, 1], nums: [0, 1], time: isNow, read: (q) => `${q.has('SMALLEST') ? 'smallest' : 'largest'} holdings by ${q.has('SHARES') ? 'share count' : q.has('PRICE') ? 'price' : 'value'} now`, run: rankedIn,
    if: (q) => (!q.has('MORE') || (q.has('WHICH') && q.has('HAVE') && !q.syms.length && q.has('COMPANY', 'GROUP', 'HOLDINGS', 'SHARES'))) && !(q.time && /\b(top|bottom)\b/.test(q.lower)) && !/\b(best|worst)\b/.test(words(q, 'BIGGEST', 'SMALLEST').join(' ')) && (!/\b(highest|lowest)\b/.test(words(q, 'BIGGEST', 'SMALLEST').join(' ')) || q.has('WORTH', 'PCT', 'PRICE')) && !(q.has('PRICE') && (q.syms.length || q.nums.length || q.has('PCT', 'WORTH'))) && (q.has('HOLDINGS', 'GROUP', 'HAVE', 'WHICH', 'COMPANY', 'NUM', 'PORTFOLIO') || sizeAlone(q)) && (!q.nums[0] || (q.nums[0].unit === 'plain' && Number.isInteger(q.nums[0].v) && q.nums[0].v >= 1 && q.nums[0].v <= 50))
      && !(q.has('SHARES') && q.syms.length) && (!q.syms.length || ASKS.test(q.lower)) && !(q.has('PORTFOLIO') && !q.has('HOLDINGS', 'GROUP', 'HAVE', 'WHICH', 'COMPANY', 'NUM', 'PCT') && !/\bwheres?\b/.test(q.lower)) && !/^(when|why)\b/.test(q.lower) && !(/^how\b/.test(q.lower) && !q.has('HOWMUCH', 'PCT')) },
  {
    id: 'count', need: 'HOWMANY HOLDINGS|GROUP|COMPANY|HAVE', if: (q) => q.has('HOLDINGS', 'GROUP', 'COMPANY') || /\bhow many (?:different |separate )?(?:things?|kinds of things) (?:do|did|have) (?:i|we)\b/.test(q.lower), may: 'HAVE PORTFOLIO TOTAL TIME ALL HOLDINGS', uses: 'HOWMANY', groups: [0, 3], time: isNow, read: () => 'how many holdings you have',
    run(q, book) {
      const a = needHome(book);
      const n = Object.fromEntries(a.groups.map((g) => [g.name, g.count]));
      const name = (g, k) => (k === 1 ? { Stocks: 'individual stock', ETFs: 'ETF', Crypto: 'coin' }[g] : { Stocks: 'individual stocks', ETFs: 'ETFs', Crypto: 'coins' }[g]);
      const parts = ['Stocks', 'ETFs', 'Crypto'].filter((g) => n[g]).map((g) => `${n[g]} ${name(g, n[g])}`);
      const named = [...new Set(q.groups)];
      if (named.length > 1) return { headline: `You hold ${joinAnd(named.map((g) => `${n[g] ?? 0} ${name(g, n[g] ?? 0)}`))}: ${named.reduce((k, g) => k + (n[g] ?? 0), 0)} in all.`, values: [num('Together', named.reduce((k, g) => k + (n[g] ?? 0), 0)), ...named.map((g) => num(g, n[g] ?? 0))], steps: named.map((g) => `${g}: ${a.positions.filter((p) => p.kind === KIND[g]).map((p) => p.symbol).join(', ') || 'none'}`), notes: unreadNote(a) };
      const g = q.groups[0] ?? (q.has('COMPANY') ? 'Stocks' : null);
      const list = g ? a.positions.filter((p) => p.kind === KIND[g]) : a.positions;
      return { headline: g ? `You hold ${list.length} ${name(g, list.length)}${g === 'Stocks' && n.ETFs ? `, plus ${n.ETFs} ${name('ETFs', n.ETFs)}` : ''}.` : `You hold ${plural(a.positions.length, 'position')}: ${joinAnd(parts)}.`, values: [num('Holdings', list.length)], steps: [list.map((p) => p.symbol).join(', ')], notes: unreadNote(a) };
    },
  },
  {
    id: 'list', need: 'HOLDINGS|HAVE|GROUP|PORTFOLIO|COMPANY|INVESTED', may: 'RANK INVESTED ALL PORTFOLIO WORTH WHICH TOTAL TIME HAVE HOLDINGS COMPANY', uses: 'LIST PCT', groups: [0, 1], time: isNow, read: () => 'a list of your holdings',
    if: (q) => (!q.time || q.has('HAVE', 'HOLDINGS', 'LIST')) && (q.has('INVESTED') ? /^(what|whats)\b.*\binvested in$/.test(q.lower) : q.has('GROUP', 'COMPANY') ? q.has('LIST', 'WHICH', 'HAVE', 'HOLDINGS', 'RANK') || q.tokens.length === 1 : q.has('RANK') ? !q.has('LESS') : q.has('HOLDINGS') ? !q.has('WORTH') || q.has('LIST') : q.has('LIST') ? q.has('HAVE') : (q.has('HAVE') && !q.has('WORTH', 'TOTAL', 'PCT')) || /^(what|whats)\b.*\bin my\b/.test(q.lower))
      && !/^(so |and )*(how|am|is|are)\b/.test(q.lower) && !(q.has('PCT') && !q.has('HOLDINGS', 'LIST')) && !(q.has('PORTFOLIO') && q.has('WORTH', 'TOTAL')) && !words(q, 'GROUP').some((g) => partOf(q, g)) && !/\bhow (much|big) (of )?a\b/.test(q.lower),
    run: listed,
  },
  {
    id: 'mix', need: 'MIX|PCT|LIST', may: 'PORTFOLIO HOLDINGS HAVE INVESTED MIX TIME TOTAL', uses: 'PCT LIST', time: isNow, rank: 1, read: () => 'your portfolio split into ETFs, stocks, crypto and cash',
    // "What percent of my portfolio" is a question cut short; "allocation" and "percentages" ask for the split.
    if: (q) => (q.has('MIX') || (q.has('PORTFOLIO') && (/\b(breakdown|break down)\b/.test(q.lower) || (words(q, 'PCT').some((w) => /^(allocation|weighting|percents|percentages)$/.test(w)) && !q.has('HAVE')))) || /^(what |what is |whats |show )?my (current )?allocation$/.test(q.lower)) && !(q.has('PCT') && !q.has('MIX') && words(q, 'PCT').some((w) => /^(%|percent|percent of|share of)$/.test(w))) && !(q.has('MIX') && !q.has('PORTFOLIO', 'HOLDINGS', 'HAVE', 'INVESTED', 'PCT') && !/\bmy\b|asset/.test(q.lower)),
    run(q, book) {
      const a = needWhole(book);
      return { headline: `${joinAnd(a.groups.map((g) => `${g.name} ${pct(g.pct)}`))}.`, values: a.groups.flatMap((g) => [per(`${g.name} share of portfolio`, g.pct), usd(`${g.name} value`, g.value)]), steps: a.groups.map((g) => `${g.name}: ${shareStep('', g.value, a)}`) };
    },
  },
  {
    id: 'concentration', need: 'SPREAD|HHI|TOOMUCH', may: 'PORTFOLIO HOLDINGS NUM HAVE TIME WHICH ALL TOOMUCH SPREAD HHI GROUP IT COMPANY', uses: 'PCT BIGGEST', groups: [0, 1], nums: [0, 1], time: isNow, rank: 1, read: () => 'how concentrated your portfolio is',
    if: (q) => !/\brisk/i.test(q.text) && (!q.has('GROUP') || (q.groups[0] === 'Stocks' && /\b(any|one|single|a) (single |one )?(stock|company)\b/.test(q.lower))) && !(q.has('IT') && !/\bany one\b|\bone (stock|company)\b/.test(q.lower)) && (q.has('SPREAD', 'HHI') || q.has('HOLDINGS', 'GROUP', 'COMPANY')) && (!q.nums[0] || (q.nums[0].unit === 'plain' && q.has('BIGGEST') && q.nums[0].v >= 1 && q.nums[0].v <= 50)),
    run(q, book) {
      const a = needHome(book);
      const c = conclusions({ snap: book.snap, analysis: Object.create(a, { cash: { value: 0 } }) });
      const n = Math.min(q.nums[0]?.v ?? 2, a.positions.length);
      const top = a.positions.slice(0, n);
      const sum = top.reduce((s, p) => s + p.pct, 0);
      const word = { concentrated: 'It’s concentrated', moderate: 'It’s moderately concentrated', spread: 'It’s fairly spread out' }[c.concentration.verdict];
      if (q.has('HHI')) {
        const index = a.positions.reduce((s, p) => s + ((p.value / a.invested) * 100) ** 2, 0);
        return { headline: `Your concentration index (HHI) is ${Math.round(index).toLocaleString('en-US')}, out of 10,000 for a single holding. That’s like ${qty(Number((10000 / index).toFixed(1)))} holdings of the same size.`, values: [num('HHI', index), num('Same-size holdings', 10000 / index)], steps: a.positions.map((p) => `${p.symbol}: ${pct((p.value / a.invested) * 100, 2)} squared = ${qty(Number((((p.value / a.invested) * 100) ** 2).toFixed(1)))}`), notes: ['Shares are of your holdings, leaving out cash. A fund counts as one holding.', ...unreadNote(a)] };
      }
      return {
        headline: `${word}: ${a.largest.symbol} is ${pct(a.largest.pct)} of your portfolio${n > 1 ? `, and your top ${n} (${joinAnd(top.map((p) => p.symbol))}) are ${pct(sum)}` : ''}.`,
        values: [per(`Top ${n}`, sum), per('Largest', a.largest.pct)],
        steps: [...top.map((p) => shareStep(p.symbol, p.value, a)), 'Folioglass calls it concentrated when one holding is 25% or more, or the top two are 50% or more; the same rule as on Snapshot'], notes: unreadNote(a),
      };
    },
  },
  {
    id: 'over-share', need: 'OVER|UNDER NUM', may: 'WHICH HOLDINGS HAVE PORTFOLIO WORTH TIME ALL COMPANY PRICE GROUP TRADE', uses: 'OVER UNDER PCT LIST HOWMANY', groups: [0, 1], time: isNow, rank: 1, read: (q) => `holdings ${q.has('OVER') ? 'over' : 'under'} that size`, run: overShare,
    if: (q) => (q.nums[0].unit === 'pct' || inDollars(q)) && !(q.has('OVER') && q.has('UNDER')) && !(q.has('TRADE') && (!q.has('WHICH') || !/\btrades? (at )?(over|under|above|below|for)\b/.test(q.lower))) && !ASKS.test(q.lower) && (q.has('WHICH', 'HOLDINGS', 'HOWMANY', 'COMPANY') || (q.has('GROUP') && !q.has('HAVE'))),
  },
  // "Is my balance above 60000": an amount that size is dollars.
  { id: 'size-check', need: 'OVER|UNDER NUM', may: 'HAVE PORTFOLIO WORTH SYM GROUP HOLDINGS INVESTED PRICE TOTAL SHARES', uses: 'OVER UNDER PCT CASH', syms: [0, 1], groups: [0, 1], read: (q) => `whether that is ${q.has('OVER') ? 'over' : 'under'} the amount`, run: sizeCheck,
    if: (q) => (single(q) || (itemCount(q) === 0 && /\bmy (total |account )?(balance|value|net worth)\b/.test(q.lower))) && ASKS.test(q.lower) && !(q.has('OVER') && q.has('UNDER')) && !(q.has('HOLDINGS') && itemCount(q) === 0 && /\b(any|a|have)\b/.test(q.lower)) && (countsShares(q) ? q.syms.length === 1 : q.nums[0].unit === 'pct' ? itemCount(q) === 1 : inDollars(q)) && !(q.has('SHARES') && !countsShares(q)) },
  { id: 'without', need: 'NOT|EXCEPT SYM|GROUP HOWMUCH|WORTH|PCT|TOTAL|PORTFOLIO|EXCEPT|HOLDINGS', may: 'EXCEPT HOWMUCH WORTH HAVE PORTFOLIO HOLDINGS TOTAL ALL INVESTED THROUGH SYM GROUP TIME', uses: 'NOT CASH PCT', syms: [0, 5], groups: [0, 3], time: isNow, read: () => 'what you have without those', run: without,
    // Everything named must come after the "not": "how much NVDA do I have, not counting VOO" is something else.
    if: (q) => { const at = q.tokens.findIndex((t) => t.tag === 'NOT' || t.tag === 'EXCEPT'); const before = q.tokens.filter((t, i) => i < at && ['SYM', 'GROUP', 'CASH'].includes(t.tag)); return (!before.length || (before.length === 1 && before[0].tag === 'GROUP' && !q.has('PCT', 'HOLDINGS'))) && q.tokens.slice(at + 1).some((t) => ['SYM', 'GROUP'].includes(t.tag)) && q.tokens.slice(at + 1).every((t) => ['SYM', 'GROUP', 'CASH', 'ALL', ...(at === 0 ? ['HOWMUCH', 'WORTH'] : []), ...(/\bnon (?:etf|stock|crypto|fund)/.test(q.lower) ? ['HOLDINGS', 'PORTFOLIO', 'WORTH'] : [])].includes(t.tag) || (t.tag === 'THROUGH' && t.low === 'counting')) && q.tokens.filter((t) => t.tag === 'NOT' || t.tag === 'EXCEPT').length === 1 && !(q.has('PCT') && q.has('HOLDINGS')) && !/^(is|are|do|does|am)\b/.test(q.lower); } },
  { id: 'n-shares', need: 'SYM NUM', may: 'HOWMUCH WORTH PRICE COST', read: (q) => `${qty(q.nums[0].v)} ${q.syms[0].symbol} at today’s price`, run: nShares, if: (q) => ['shares', 'plain'].includes(q.nums[0].unit) && (q.has('HOWMUCH', 'WORTH', 'PRICE') || /\b(?:in|to|into) (?:us )?(?:dollars?|usd|bucks|money)$/.test(q.lower)) && q.tokens.findIndex((t) => t.tag === 'NUM') < q.tokens.findIndex((t) => t.tag === 'SYM') && !/\b(i|me)\b/.test(q.lower) },
  { id: 'average-size', need: 'AVG HOLDINGS|GROUP', may: 'HOWMUCH WORTH GROUP', uses: 'AVG', groups: [0, 1], read: () => 'the average size of your holdings', run: averageSize },
  { id: 'percent-of', need: 'NUM|HALF PORTFOLIO|SYM|GROUP|CASH|HOLDINGS', may: 'HOWMUCH WORTH SYM GROUP HOLDINGS PORTFOLIO SHARES', uses: 'HALF CASH PCT', syms: [0, 1], groups: [0, 1], nums: [0, 1], rank: 1, read: () => 'a part of what you have now', run: percentOf,
    if: (q) => single(q) && !(q.has('PORTFOLIO') && itemCount(q)) && (q.has('HALF') ? !q.nums.length : q.nums[0].unit === 'pct') && !q.has('PCT') && !ASKS.test(q.lower)
      && /(?:%|percent|pct|half)(?: of)? (?!in )(?:my |the |all my |all of my )?/.test(q.lower) && q.tokens.findIndex((t) => t.tag === 'NUM' || t.tag === 'HALF') < q.tokens.findIndex((t) => ['PORTFOLIO', 'SYM', 'GROUP', 'CASH', 'HOLDINGS'].includes(t.tag)) },
];
