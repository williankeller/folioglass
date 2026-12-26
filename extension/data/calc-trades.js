// Ask's calculations about buys and sells, and the list of everything on the
// History page. Pure functions; see calculator.js.

import { calendar, shift } from './calc-time.js';
import { money, signed, qty, joinAnd, plural, usd, num, date, day, needActivity, needAllReturns, heldOrSay, Decline, daysApart } from './calc-kit.js';
import {
  KIND, sum, list, newest, nameOf, lows, cap, historySource, YES_NO, onRecord, readNote, sinceText, onAll, readBack, periodOf, periodNotes, wholeMonths, byMonth, monthName, kindOf,
  ofGroup, groupName, tradeText, saysOf,
} from './calc-ledger.js';
import { reachesStart } from './calc-flows.js';
import { madeOnSym, buysRanked } from './calc-basis.js';

// ---- Trades --------------------------------------------------------------------------------

const tradeLine = (t) => `${day(t.date)} ${tradeText(t)}`;

export const SPENT = /^(spent|spend|spending|paid|pay|put into|put in)$/;
export const proceeds = (q) => lows(q, 'RECEIVED').includes('proceeds');
/** What was asked about: buys, sales, or both (null). "How much did I spend on NVDA" is buys. */
export const sideOf = (q) => (q.has('BUY') && q.has('SELL') ? null : q.has('BUY') ? 'buy' : q.has('SELL') || proceeds(q) ? 'sell' : q.has('TRADE') ? null : q.has('COST', 'INVESTED', 'AVGCOST') ? 'buy' : null);
const isTrade = (side) => (a) => (side ? a.kind === side : a.kind === 'buy' || a.kind === 'sell');
/** Words for trades that already happened. */
export const LISTED = /\b(?:buys|sells|sales|purchases|orders|trades|(?:sale|sold|purchase|bought) price|(?:purchase|buy|sale|trade|order) history|(?:each|every|all|list)\b.*\b(?:buy|sell|sale|purchase|order|trade|bought|sold))\b/i;
/** "What did I buy" happened; "what to buy" and "NVDA buy or sell" ask for advice. */
export const happened = (q) => /\b(proceeds|(?:sale|sold|purchase|bought) prices?|buys|sells|sales|purchases|orders|(?:purchase|buy|sale|trade|order) history|(?:biggest|largest|smallest|highest|lowest|tiniest)\b.* (?:buy|purchase|sale|sell|trade|order|transaction)s?|(?:my|the) first \S+ (?:buy|purchase|sale|trade|order)|operations?|purchase date|date of (?:purchase|sale)|sale date|the \S+ (?:sale|purchase|buy)|did|have|has|every|each|bought|sold|traded|purchased|added|invested|spent|paid|trades|transactions|orders|purchases|sales|buys|sells|activity|history|(my|last|latest|recent|first|biggest|largest) (trade|buy|sale|sell|purchase|order|transaction))\b/i.test(q.text) && !/\b(should|to|can|could|would) (i )?(buy|sell|trade)\b|\b(?:gets?|are|be|being) (?:actually )?(?:sold|bought)\b/i.test(q.text);
export const wordFor = (side) => ({ sell: 'sale', buy: 'buy' })[side] ?? 'trade';
const onlyKind = (q, book) => (t) => !q.groups[0] || kindOf(book, t.symbol) === KIND[q.groups[0]];

/** The latest trade, or the last few. */
export function lastTrade(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const word = wordFor(side);
  const time = { from: calendar(book.activitySince ?? 0, 'day')[0], to: book.now, when: 'lately' };
  const all = onRecord(book, time, 'your latest trades').filter(isTrade(side)).sort(newest);
  const items = all.filter((a) => (!sym || a.symbol === sym) && onlyKind(q, book)(a));
  const g = q.groups[0] ? ` of ${groupName(q.groups[0])}` : '';
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${word}${sym ? ` of ${sym}` : g} in your History, ${readBack(book)}.`);
  const several = !q.nums.length && ((lows(q, 'LAST').some((w) => /^(recent|recently|lately)$/.test(w)) && !/\bmost\b/i.test(q.text)) || /\b(purchases|trades|buys|sales|orders)\b/i.test(q.text));
  const n = Math.min(q.nums[0]?.v ?? (several ? 5 : 1), items.length);
  const notes = readNote(book, time);
  const source = historySource(book);
  if (n > 1) return { headline: `Your last ${n} ${word}s${sym ? ` of ${sym}` : g}: ${items.slice(0, n).map(tradeLine).join('; ')}.`, values: items.slice(0, n).map((x) => usd(nameOf(x), x.amount)), steps: items.slice(0, n).map(tradeLine), notes, source };
  const t = items[0];
  const ago = daysApart(t.date, book.now);
  if (g && all[0] !== t) notes.push(`Your last ${word} of anything was on ${day(all[0].date)}: ${tradeText(all[0])}.`);
  return {
    about: t.symbol,
    headline: `Your last ${word}${sym ? ` of ${sym}` : g} was on ${day(t.date)}, ${ago ? `${plural(ago, 'day')} ago` : 'today'}: ${tradeText(t)}.`,
    values: [usd('Amount', t.amount), date('Date', t.date), num('Days ago', ago), ...(t.shares != null ? [num('Shares', t.shares), usd('Price', t.price)] : [])],
    steps: [tradeLine(t)], notes, source,
  };
}

/** The first buy: only when every share you hold is explained by trades on record. */
export function firstTrade(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const word = wordFor(side);
  const items = needActivity(book, null).filter((a) => (a.kind === 'buy' || a.kind === 'sell') && (!sym || a.symbol === sym));
  const mine = items.filter(isTrade(side)).sort((a, b) => a.date - b.date);
  if (q.time) {
    const time = periodOf(q, book);
    const t = onRecord(book, time, `your trades ${time.when}`).filter((a) => mine.includes(a)).sort((a, b) => a.date - b.date)[0];
    if (!t) return { headline: `You made no ${word}${sym ? ` of ${sym}` : ''} ${time.when}.`, values: [num('Trades', 0)], steps: [] };
    return { headline: `Your first ${word}${sym ? ` of ${sym}` : ''} ${time.when} was on ${day(t.date)}: ${tradeText(t)}.`, values: [date('Date', t.date), usd('Amount', t.amount)], steps: [tradeLine(t)], notes: readNote(book, time), source: historySource(book) };
  }
  const bought = items.reduce((n, a) => n + (a.kind === 'buy' ? 1 : -1) * (a.shares ?? NaN), 0);
  const whole = sym ? Math.abs(bought - (book.held(sym)?.quantity ?? 0)) < 1e-4 : reachesStart(book);
  if (!mine.length || !whole) throw new Decline('not-in-data', `Your History was read back to ${day(book.activitySince)}, and the trades in it don’t add up to ${sym ? `the ${sym}` : 'what'} you hold, so your first ${word} is older than I can see.${mine.length ? ` The earliest I have is ${day(mine[0].date)}.` : ''}`);
  const t = mine[0];
  return { headline: `Your first ${word}${sym ? ` of ${sym}` : ''} was on ${day(t.date)}: ${tradeText(t)}.`, values: [date('Date', t.date), usd('Amount', t.amount)], steps: mine.slice(0, 5).map(tradeLine), notes: [`The trades on record add up to ${sym ? `the ${qty(book.held(sym)?.quantity ?? 0)} ${sym}` : 'everything'} you hold, so nothing earlier is missing.`], source: historySource(book) };
}

/**
 * "Spent on Apple since 2019", when the History doesn't go back that far: what
 * is on record since, and what the shares held now cost, each called what it is.
 */
function beforeRecord(q, book, side, sym, time) {
  if (side !== 'buy' || !sym || !time.since || !lows(q, 'COST').some((w) => SPENT.test(w)) || book.activitySince == null || calendar(book.activitySince, 'day')[0] <= time.from || !heldOrSay(book, sym)) return null;
  const r = needAllReturns(book).rows.find((x) => x.symbol === sym);
  const items = onRecord(book, onAll(book), `your ${sym} buys`).filter((a) => a.kind === 'buy' && a.symbol === sym);
  return {
    headline: `I can’t see trades before ${day(book.activitySince)}, so I don’t have a full total ${time.when}. The ${sym} you hold now cost you ${money(r.cost)} in all, and ${items.length ? `${money(sum(items))} of ${sym} was bought` : `no ${sym} was bought`} ${sinceText(book)}.`,
    values: [usd(`${sym} cost`, r.cost), usd('Bought on record', sum(items))], steps: [`${qty(r.shares)} × ${money(r.averageCost)} average cost = ${money(r.cost)}`, ...list(items.sort(newest), tradeLine)], notes: ['Shares you bought and have sold since aren’t in the cost.'], source: historySource(book),
  };
}

/** "Best purchase" and "worst trade" are about how it turned out, never its size. Null when the size was asked for. */
function byResult(q, book, time) {
  const end = [...lows(q, 'BIGGEST'), ...lows(q, 'SMALLEST')].map((w) => w.match(/\b(best|worst)\b/)?.[1]).find(Boolean);
  if (!end) return null;
  if (sideOf(q) === 'buy') return buysRanked({ worst: end === 'worst', sym: q.syms[0]?.symbol, time }, book);
  throw new Decline('unclear', `Do you mean the ${end === 'best' ? 'biggest' : 'smallest'}, or how it turned out? Ask “which of my purchases did ${end}”, or “how much did I make on everything I sold”.`);
}

/** Everything bought or sold in a period: amounts, shares, average price, count, or the largest. */
export function tradesIn(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const time = q.time ? periodOf(q, book) : q.has('LAST') ? { from: shift(calendar(book.now, 'day')[0], -30, 'day'), to: book.now, when: 'in the last 30 days', label: 'the last 30 days' } : onAll(book);
  const group = q.groups[0];
  const old = beforeRecord(q, book, side, sym, time);
  if (old) return old;
  const all = onRecord(book, time, `your trades ${time.when}`).filter(isTrade(side)).sort(newest);
  if (sym && !book.names[sym] && all.some((a) => !a.symbol)) throw new Decline('not-in-data', `Some trades ${time.when} name a company I can’t match to a ticker, so I can’t be sure about ${sym}.`);
  const items = ofGroup(all.filter((a) => !sym || a.symbol === sym), group, book);
  const part = (k) => { const xs = items.filter((a) => a.kind === k); return { xs, n: xs.length, total: sum(xs), shares: xs.every((x) => x.shares != null) ? xs.reduce((n, x) => n + x.shares, 0) : null }; };
  const what = group ? groupName(group) : '';
  const names = (xs) => joinAnd([...new Set(xs.map(nameOf))]);
  const words = (k) => {
    const p = part(k);
    const did = k === 'buy' ? 'bought' : 'sold';
    if (!p.n) return `${did} ${sym ? `no ${sym}` : group ? `no ${what}` : 'nothing'}`;
    return `${did} ${sym ? `${p.shares != null ? `${qty(p.shares)} ` : ''}${sym}` : `${money(p.total)} of ${group ? `${what} (${names(p.xs)})` : names(p.xs)}`}${sym ? ` for ${money(p.total)}` : ''}, in ${plural(p.n, 'trade')}`;
  };
  const said = side ? words(side) : `${words('buy')}${part('buy').n ? ',' : ''} and ${words('sell')}`;
  const base = { steps: [...list(items, tradeLine), `Period: ${day(time.from)} to ${day(Math.min(time.to, book.now))}`], notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed };
  const word = wordFor(side);

  if (q.has('AVG', 'AVGCOST', 'PRICE') || (sym && /\bat\W*$/i.test(q.text)) || (sym && /\b(?:purchase|bought) price\b/i.test(q.text))) {
    const p = part(side ?? 'buy');
    if (!p.n) return { headline: `You ${words(side ?? 'buy')} ${time.when}.`, values: [num('Trades', 0)], ...base };
    if (!p.shares) throw new Decline('not-in-data', 'Your History doesn’t show how many shares those trades were for.');
    return { headline: `You ${side === 'sell' ? 'sold' : 'bought'} ${qty(p.shares)} ${sym} ${time.when} at an average of ${money(p.total / p.shares)} a share.`, values: [usd('Average price', p.total / p.shares), num('Shares', p.shares), usd('In all', p.total)], ...base, steps: [...base.steps, `${money(p.total)} ÷ ${qty(p.shares)} shares = ${money(p.total / p.shares)}`] };
  }
  if (q.has('BIGGEST', 'SMALLEST')) {
    const how = byResult(q, book, time);
    if (how) return how;
    if (!items.length) return { headline: `You ${said} ${time.when}.`, values: [num('Trades', 0)], ...base };
    const small = q.has('SMALLEST');
    const t = items.reduce((a, b) => ((small ? b.amount < a.amount : b.amount > a.amount) ? b : a));
    return { about: t.symbol, headline: `Your ${small ? 'smallest' : 'biggest'} ${word}${sym ? ` of ${sym}` : ''} ${time.when} was on ${day(t.date)}: ${tradeText(t)}.`, values: [usd('Amount', t.amount), date('Date', t.date)], ...base };
  }
  // "Stocks" may mean the funds too: name what else there was.
  const others = group === 'Stocks' && !/individual|single/.test(q.text) ? all.filter((a) => kindOf(book, a.symbol) === 'etf') : [];
  const more = others.length ? ` You also ${side === 'sell' ? 'sold' : side === 'buy' ? 'bought' : 'traded'} ${money(sum(others))} of ETFs (${names(others)}).` : '';
  if (q.has('HOWMANY') && /\b(?:different|separate|unique|distinct)\b/i.test(q.text) && items.length) {
    const by = [...new Set(items.map(nameOf))];
    return { headline: `You ${side === 'sell' ? 'sold' : side ? 'bought' : 'traded'} ${by.length} different ${group ? groupName(group) : 'holdings'} ${time.when}: ${joinAnd(by)}.${more}`, values: [num('Different holdings', by.length)], ...base };
  }
  const count = q.has('HOWMANY') && !q.has('SHARES') && items.length;
  // "List my NVDA buys", "NVDA trades": each of them.
  const each = items.length > 0 && !q.has('HOWMUCH', 'HOWMANY', 'TOTAL') && (q.has('LIST') || (LISTED.test(q.text) && (sym || items.length <= 6))) ? `: ${list(items, tradeLine, 10).join('; ')}` : '';
  if (q.has('HOWMANY') && q.has('SHARES') && !sym && items.length) {
    const by = new Map();
    for (const t of items) { if (t.shares == null) throw new Decline('not-in-data', 'Your History doesn’t show how many shares those trades were for.'); by.set(nameOf(t), (by.get(nameOf(t)) ?? 0) + t.shares * (side || t.kind === 'buy' ? 1 : -1)); }
    return { headline: `You ${side === 'sell' ? 'sold' : side ? 'bought' : 'added, less what you sold,'} ${joinAnd([...by].map(([n, v]) => `${qty(v)} ${n}`))} ${time.when}.`, values: [...by].map(([n, v]) => num(n, v)), ...base };
  }
  return {
    headline: `${count ? `${plural(items.length, word)} ${time.when}: you ${said}` : `You ${said} ${time.when}${each}`}.${more}`,
    values: [...(side !== 'sell' ? [usd('Bought', part('buy').total)] : []), ...(side !== 'buy' ? [usd('Sold', part('sell').total)] : []), num('Trades', items.length), ...(sym && side && part(side).shares != null ? [num('Shares', part(side).shares)] : []), ...(others.length ? [usd('ETFs', sum(others))] : [])],
    ...base,
  };
}

/** "Purchases over $1,000": each of them. */
export function tradesOver(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const n = q.nums[0].v;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const all = onRecord(book, time, `your trades ${time.when}`).filter((a) => isTrade(side)(a) && (!sym || a.symbol === sym)).sort(newest);
  const hits = all.filter((a) => (q.has('OVER') ? a.amount > n : a.amount < n));
  return { headline: `${hits.length} of your ${plural(all.length, wordFor(side))}${sym ? ` of ${sym}` : ''} ${time.when} ${hits.length === 1 ? 'was' : 'were'} ${q.has('OVER') ? 'over' : 'under'} ${money(n)}${hits.length ? `: ${list(hits, tradeLine, 10).join('; ')}` : ''}.`, values: [num('Trades', hits.length), usd('Added up', sum(hits)), ...hits.slice(0, 10).map((a) => usd(nameOf(a), a.amount))], steps: hits.map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}

/** "Did I spend more than 1,000 in November". */
export function spentOver(q, book) {
  const n = q.nums[0].v;
  const side = sideOf(q) ?? 'buy';
  const r = tradesIn({ ...q, nums: [] }, book);
  const v = r.values.find((x) => x.label === (side === 'sell' ? 'Sold' : 'Bought'))?.v ?? 0;
  const ok = q.has('OVER') ? v > n : v < n;
  return { ...r, headline: `${ok ? 'Yes' : 'No'}: ${r.headline[0].toLowerCase()}${r.headline.slice(1, -1)}, ${v > n ? 'more' : 'less'} than ${money(n)}.` };
}

/** "Average purchase", "how much do I usually buy at a time". */
export function averageTrade(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your trades ${time.when}`).filter((a) => isTrade(side)(a) && (!sym || a.symbol === sym)).sort(newest);
  const word = wordFor(side);
  if (!items.length) return { headline: `You made no ${word}${sym ? ` of ${sym}` : ''} ${time.when}.`, values: [num('Trades', 0)], steps: [] };
  return { headline: `Your average ${word}${sym ? ` of ${sym}` : ''} ${time.when} was ${money(sum(items) / items.length)}: ${money(sum(items))} over ${plural(items.length, word)}.`, values: [usd('Average', sum(items) / items.length), usd('In all', sum(items)), num('Count', items.length)], steps: [...list(items, tradeLine), `${money(sum(items))} ÷ ${items.length} = ${money(sum(items) / items.length)}`], notes: periodNotes(book, time), source: historySource(book) };
}

/** "My three biggest buys this year". */
export function topTrades(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const small = q.has('SMALLEST');
  if (/\b(?:best|worst)\b/.test([...lows(q, 'BIGGEST'), ...lows(q, 'SMALLEST')].join(' '))) throw new Decline('unclear', `Do you mean by size, or by how they turned out? Ask for the ${small ? 'smallest' : 'biggest'}, or “which of my purchases did ${small ? 'worst' : 'best'}”.`);
  const items = onRecord(book, time, `your trades ${time.when}`).filter((a) => isTrade(side)(a) && (!sym || a.symbol === sym)).sort((a, b) => (small ? a.amount - b.amount : b.amount - a.amount));
  if (!items.length) return { headline: `You made no ${wordFor(side)}${sym ? ` of ${sym}` : ''} ${time.when}.`, values: [num('Trades', 0)], steps: [] };
  const top = items.slice(0, q.nums[0].v);
  return { headline: `Your ${top.length} ${small ? 'smallest' : 'biggest'} ${wordFor(side)}${top.length > 1 ? 's' : ''}${sym ? ` of ${sym}` : ''} ${time.when}: ${top.map(tradeLine).join('; ')}.`, values: top.map((a) => usd(nameOf(a), a.amount)), steps: items.slice(0, 20).map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}

/** "Trades by month", "how many trades do I make a month". */
export function tradesByMonth(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0]?.symbol;
  const time = periodOf(q, book);
  const items = onRecord(book, time, `your trades ${time.when}`).filter((a) => isTrade(side)(a) && (!sym || a.symbol === sym));
  const rows = byMonth(items, time, book.now).map((r) => ({ ...r, n: 0 }));
  for (const a of items) { const r = rows.find((x) => x.month === monthName(a.date)); if (r) r.n += 1; }
  const what = `${wordFor(side)}s`;
  const avg = [items.length / rows.length, sum(items) / rows.length];
  const line = (r) => `${r.month}${r.cut ? ` (${r.cut})` : ''} ${r.n ? `${r.n} for ${money(r.total)}` : 'none'}`;
  return { headline: `${cap(what)}${sym ? ` of ${sym}` : ''} by month ${time.when}: ${rows.map(line).join(', ')}. That’s ${plural(items.length, wordFor(side))} for ${money(sum(items))} in all: ${qty(Math.round(avg[0] * 10) / 10)} a month on average, for ${money(avg[1])}.`, values: [usd('In all', sum(items)), num('Trades', items.length), num('A month', avg[0]), usd('A month', avg[1]), ...rows.map((r) => usd(r.month, r.total))], steps: rows.map(line), notes: periodNotes(book, time), source: historySource(book), assumed: !!time.assumed };
}

/** "How much have I spent on VOO and NVDA this year": each, and together. */
export function tradesOfSeveral(q, book) {
  const each = q.syms.map((s) => tradesIn({ ...q, syms: [s] }, book));
  const side = sideOf(q);
  const total = (label) => each.reduce((n, r) => n + (r.values.find((v) => v.label === label)?.v ?? 0), 0);
  const labels = [...(side !== 'sell' ? ['Bought'] : []), ...(side !== 'buy' ? ['Sold'] : [])];
  if (each.length === 2 && labels.length === 1 && (q.has('MORE', 'LESS', 'THAN', 'WHICH') || /\bmore\b|\bless\b/i.test(q.text))) {
    const of = (r, label) => r.values.find((v) => v.label === label)?.v ?? 0;
    const [x, y] = each.map((r) => of(r, labels[0]));
    const [m, n] = each.map((r) => of(r, 'Shares'));
    // More dollars but fewer shares: which one is meant isn't clear, so only the figures.
    const agree = lows(q, 'COST').some((w) => /^sp/.test(w)) || Math.sign(m - n) === Math.sign(x - y);
    const dir = /\bless\b/i.test(q.text) ? -1 : 1;
    const yes = agree && YES_NO.test(q.text) && !/\bor\b/i.test(q.text) ? ((x - y) * dir > 0 ? 'Yes. ' : 'No. ') : '';
    const [a, b] = q.syms.map((s) => s.symbol);
    return { ...each[0], headline: `${yes}${each.map((r) => r.headline).join(' ')} ${x === y ? 'The same in dollars' : `${x > y ? a : b} is ${money(Math.abs(x - y))} more in dollars`}${agree ? '' : `, but ${m > n ? a : b} is more in shares`}.`, values: [usd('Difference', x - y), ...each.flatMap((r) => r.values)], steps: each.flatMap((r) => r.steps) };
  }
  return { ...each[0], headline: `${each.map((r) => r.headline).join(' ')} Together ${joinAnd(labels.map((l) => `${money(total(l))} ${l.toLowerCase()}`))}.`, values: [...labels.map((l) => usd(`${l} together`, total(l))), ...each.flatMap((r) => r.values)], steps: each.flatMap((r) => r.steps) };
}

/** "Did I buy more than I sold this year". */
export function boughtSold(q, book) {
  const sym = q.syms[0]?.symbol;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your trades ${time.when}`).filter((a) => !sym || a.symbol === sym);
  const [b, s] = [sum(items.filter((a) => a.kind === 'buy')), sum(items.filter((a) => a.kind === 'sell'))];
  if (q.has('HOWMANY') && !/\bmore\b|\bless\b/i.test(q.text)) {
    const n = (k) => items.filter((a) => a.kind === k).length;
    return { headline: `${plural(n('buy'), 'buy')} for ${money(b)} and ${plural(n('sell'), 'sale')} for ${money(s)}${sym ? ` of ${sym}` : ''} ${time.when}.`, values: [num('Buys', n('buy')), num('Sales', n('sell')), usd('Bought', b), usd('Sold', s)], steps: list(items.filter((a) => a.kind === 'buy' || a.kind === 'sell').sort(newest), tradeLine), notes: periodNotes(book, time), source: historySource(book) };
  }
  const order = q.tokens.findIndex((t) => t.tag === 'BUY') < q.tokens.findIndex((t) => t.tag === 'SELL') ? 1 : -1;
  const yes = YES_NO.test(q.text) && /\b(?:more|less|fewer)\b/i.test(q.text) ? ((b - s) * order * (/\bmore\b/i.test(q.text) ? 1 : -1) > 0 ? 'Yes. ' : 'No. ') : '';
  return { headline: `${yes}You bought ${money(b)} and sold ${money(s)}${sym ? ` of ${sym}` : ''} ${time.when}: ${b === s ? 'the same' : `${money(Math.abs(b - s))} more ${b > s ? 'bought than sold' : 'sold than bought'}`}.`, values: [usd('Difference', b - s), usd('Bought', b), usd('Sold', s)], steps: [`${money(b)} − ${money(s)} = ${signed(b - s)}`], notes: periodNotes(book, time), source: historySource(book) };
}

/** "Which stock have I bought the most times". */
export function mostTraded(q, book) {
  const said = lows(q, 'OFTEN').join(' ');
  const side = sideOf(q) ?? (/bought/.test(said) ? 'buy' : /sold/.test(said) ? 'sell' : null);
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your trades ${time.when}`).filter((a) => isTrade(side)(a) && (q.groups[0] === 'Stocks' && !/individual|single/i.test(q.text) ? true : onlyKind(q, book)(a)));
  if (!items.length) return { headline: `You made no ${wordFor(side)} ${time.when}.`, values: [num('Trades', 0)], steps: [] };
  const by = new Map();
  for (const a of items) by.set(nameOf(a), [...(by.get(nameOf(a)) ?? []), a]);
  const rows = [...by].map(([name, xs]) => ({ name, n: xs.length, total: sum(xs) })).sort((a, b) => b.n - a.n || b.total - a.total);
  const top = rows.filter((r) => r.n === rows[0].n);
  const did = side === 'sell' ? 'sold' : side ? 'bought' : 'traded';
  return { headline: `You ${did} ${joinAnd(top.slice(0, 5).map((r) => `${r.name} (${money(r.total)})`))} the most often ${time.when}: ${plural(top[0].n, 'time')}${top.length > 1 ? ' each' : ''}.`, values: [num('Times', top[0].n), ...top.slice(0, 5).map((r) => usd(r.name, r.total))], steps: rows.map((r) => `${r.name}: ${plural(r.n, 'time')}, ${money(r.total)}`), notes: periodNotes(book, time), source: historySource(book) };
}

/** "Did I sell Tesla above 400": the price of each of those trades against it. */
export function tradePriceLimit(q, book) {
  const side = sideOf(q);
  const { symbol } = q.syms[0];
  const n = q.nums[0].v;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your ${symbol} trades`).filter((a) => isTrade(side)(a) && a.symbol === symbol && a.price != null).sort(newest);
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${wordFor(side)} of ${symbol} ${time.when}.`);
  const over = q.has('OVER');
  const hits = items.filter((a) => (over ? a.price > n : a.price < n));
  const did = side === 'sell' ? 'sold' : 'bought';
  return { headline: `${hits.length ? 'Yes' : 'No'}: you ${did} ${symbol} at ${joinAnd(items.slice(0, 6).map((a) => `${money(a.price)} on ${day(a.date)}`))}${hits.length && hits.length < items.length ? `. ${hits.length} of those ${hits.length === 1 ? 'was' : 'were'} ${over ? 'over' : 'under'} ${money(n)}` : ''}.`, values: items.slice(0, 6).map((a) => usd('Price', a.price)), steps: items.map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}

/** "Transactions" and "activity" are everything on the History page; "trades" are only buys and sells. */
export const allActivity = (q) => lows(q, 'TRADE').length > 0 && lows(q, 'TRADE').every((w) => /^((past )?transactions?|transaction history|activity|history|everything i did|everything i've done|everything i have done)$/.test(w)) && !q.has('BUY', 'SELL');

/** "Transactions over $500": the amount of each, not how many. */
export const byAmount = (q) => q.nums.length === 1 && ['usd', 'plain'].includes(q.nums[0].unit) && q.has('OVER') !== q.has('UNDER') && !q.has('LAST', 'EXPECTED');

/** Everything that happened, newest first: buys, sells, deposits, withdrawals, dividends, interest. */
export function activityList(q, book) {
  const sym = q.syms[0]?.symbol;
  const latest = q.has('LAST') || !q.time;
  const time = q.time ? periodOf(q, book) : onAll(book);
  const limit = byAmount(q) ? { v: q.nums[0].v, low: [...lows(q, 'OVER'), ...lows(q, 'UNDER')][0] } : null;
  const passes = (a) => !limit || (q.has('OVER') ? a.amount > limit.v || (limit.low === 'at least' && a.amount === limit.v) : a.amount < limit.v || (limit.low === 'at most' && a.amount === limit.v));
  const items = onRecord(book, time, `your activity ${q.time ? time.when : ''}`.trim()).filter((a) => (!sym || a.symbol === sym) && passes(a)).sort(newest);
  const of = `${sym ? ` for ${sym}` : ''}${limit ? ` ${limit.low} ${money(limit.v)}` : ''}`;
  if (q.has('EXPECTED', 'PENDING')) {
    const trades = !allActivity(q);
    const due = book.activity.filter((a) => /pending/i.test(a.status ?? '') && (!sym || a.symbol === sym) && (!trades || a.kind === 'buy' || a.kind === 'sell')).sort(newest);
    if (trades && !due.length) return { headline: `No ${lows(q, 'TRADE')[0].replace(/s?$/, '')}${of} is pending on your History page.`, values: [num('Pending', 0)], steps: [], notes: readNote(book, time), source: historySource(book) };
    return { headline: due.length ? `${plural(due.length, 'transaction')}${of} ${due.length === 1 ? 'is' : 'are'} pending: ${due.map(saysOf).join('; ')}.` : `Nothing${of} is pending on your History page.`, values: [num('Pending', due.length), ...due.map((i) => usd(nameOf(i), i.amount))], steps: due.map(saysOf), notes: readNote(book, time), source: historySource(book) };
  }
  const waiting = book.activity.filter((a) => a.status !== 'done' && (!sym || a.symbol === sym)).length;
  const base = { notes: [...readNote(book, time), ...(waiting ? [`${plural(waiting, 'pending or cancelled item')} ${waiting === 1 ? 'isn’t' : 'aren’t'} listed.`] : [])], source: historySource(book) };
  if (!items.length) return { headline: `Nothing is on your History page${of} ${time.when}.`, values: [num('Transactions', 0)], steps: [], ...base };
  if (q.has('BIGGEST', 'SMALLEST')) {
    const small = q.has('SMALLEST');
    const top = [...items].sort((a, b) => (small ? a.amount - b.amount : b.amount - a.amount));
    const list1 = top.slice(0, q.nums[0]?.v ?? (lows(q, 'TRADE').some((w) => /s$/.test(w)) ? 3 : 1));
    return { headline: `Your ${small ? 'smallest' : 'biggest'} ${list1.length > 1 ? `${list1.length} transactions` : 'transaction'}${of} ${time.when}: ${list1.map(saysOf).join('; ')}.`, values: [...list1.map((i) => usd(saysOf(i).split(` ${money(i.amount)}`)[0], i.amount)), ...(list1.length === 1 ? [date('Date', list1[0].date)] : [])], steps: top.slice(0, 10).map(saysOf), ...base };
  }
  const one = lows(q, 'TRADE').includes('transaction') && lows(q, 'LAST').some((w) => /^(last|latest|most recent|previous)$/.test(w));
  const n = Math.min((limit ? null : q.nums[0]?.v) ?? (one && latest ? 1 : 10), items.length);
  const shown = items.slice(0, n);
  const lead = latest && !q.has('HOWMANY') ? (n === 1 ? `Your latest transaction${of}` : `Your latest ${n} transactions${of}, newest first`) : `${plural(items.length, 'transaction')}${of} ${time.when}${n < items.length ? `, the newest ${n}` : ', newest first'}`;
  return { headline: `${lead}: ${shown.map(saysOf).join('; ')}.`, values: [...(latest && !q.has('HOWMANY') ? [] : [num('Transactions', items.length)]), ...shown.map((i) => usd(saysOf(i).split(` ${money(i.amount)}`)[0], i.amount)), ...(n === 1 && shown[0].shares != null ? [num('Shares', shown[0].shares), usd('Price', shown[0].price)] : []), ...(n === 1 ? [date('Date', shown[0].date), num('Days ago', daysApart(shown[0].date, book.now))] : [])], steps: items.slice(0, 40).map(saysOf), ...base };
}

/** When you bought (or sold) a holding: every date on record. */
export function tradeDates(q, book) {
  const side = sideOf(q);
  const sym = q.syms[0].symbol;
  const time = q.time ? periodOf(q, book) : { from: calendar(book.activitySince ?? 0, 'day')[0], to: book.now, when: 'on record', ever: true };
  const items = onRecord(book, time, `your ${sym} trades`).filter((a) => isTrade(side)(a) && a.symbol === sym).sort(newest);
  if (!items.length && q.time) return { headline: `You ${side === 'sell' ? 'sold' : 'bought'} no ${sym} ${time.when}.`, values: [num('Trades', 0)], steps: [], notes: periodNotes(book, time), source: historySource(book) };
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${wordFor(side)} of ${sym} in your History, ${readBack(book)}.`);
  return { headline: `${sym} ${wordFor(side)}s ${q.time ? time.when : sinceText(book)}: ${list(items, tradeLine, 6).join('; ')}.`, values: [...items.map((t) => date(cap(wordFor(side)), t.date)), usd(side === 'sell' ? 'Received' : 'Paid', sum(items))], steps: items.map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}

/** "How much do I spend a month": buys, averaged over whole months. */
export function monthlyBuys(q, book) {
  const time = q.time ? periodOf(q, book) : { from: shift(calendar(book.now, 'day')[0], -1, 'year'), to: book.now, when: 'in the last 12 months', rolling: true, unit: 'month', n: 12 };
  const items = onRecord(book, time, `your buys ${time.when}`).filter((a) => a.kind === 'buy').sort(newest);
  const m = wholeMonths(time, book.now);
  if (!m) throw new Decline('not-in-data', `There isn’t a full month ${time.when} to average over. In all you bought ${money(sum(items))}.`);
  const inside = m.rolling ? sum(items) : sum(items.filter((i) => i.date >= m.from && i.date <= m.to));
  return { headline: `You put ${money(inside / m.n)} a month into buys on average ${time.when}: ${money(inside)} over ${plural(m.n, 'month')}.`, values: [usd('Per month', inside / m.n), usd('In all', inside)], steps: [...list(items, tradeLine), `${money(inside)} ÷ ${m.n} = ${money(inside / m.n)}`], notes: ['I can only see what you spend on investments here.', ...readNote(book, time)], source: historySource(book) };
}

/** What you made on something you sold: exactly when all of it was bought and sold on record, against the average cost at the time otherwise. */
export function realized(q, book) {
  const sym = q.syms[0].symbol;
  try { return exactly(q, book); } catch (e) { if (!(e instanceof Decline) || e.need) throw e; return madeOnSym(sym, book); }
}
/** The same only when the lots can't be anything else. */
function exactly(q, book) {
  const sym = q.syms[0].symbol;
  const time = { from: calendar(book.activitySince ?? 0, 'day')[0], to: book.now, when: 'on record' };
  const items = onRecord(book, time, `your ${sym} trades`).filter((a) => isTrade(null)(a) && a.symbol === sym).sort(newest);
  const part = (k) => items.filter((a) => a.kind === k);
  const shares = (k) => part(k).reduce((n, a) => n + (a.shares ?? NaN), 0);
  if (!part('sell').length) throw new Decline('not-in-data', `I don’t see a sale of ${sym} in your History, ${readBack(book)}.`);
  if (heldOrSay(book, sym) || !(Math.abs(shares('buy') - shares('sell')) < 1e-4)) throw new Decline('not-in-data', `You sold ${qty(shares('sell'))} ${sym} for ${money(sum(part('sell')))}, but I can’t tell what those exact shares cost you${heldOrSay(book, sym) ? `: that depends on which lots were sold${book.returnOf(sym)?.averageCost && part('sell')[0].price ? `. Your average cost for ${sym} is ${money(book.returnOf(sym).averageCost)}, and you sold at ${money(part('sell')[0].price)}` : ''}` : ', because not every buy is in the History I read'}.`);
  const gain = sum(part('sell')) - sum(part('buy'));
  return { headline: `You ${gain < 0 ? 'lost' : 'made'} ${money(Math.abs(gain))} on ${sym}: bought for ${money(sum(part('buy')))} and sold for ${money(sum(part('sell')))}.`, values: [usd('Gain', gain), usd('Bought', sum(part('buy'))), usd('Sold', sum(part('sell')))], steps: [...items.map(tradeLine), `${money(sum(part('sell')))} − ${money(sum(part('buy')))} = ${signed(gain)}`], notes: ['Its dividends aren’t in this.'], source: historySource(book) };
}

// ---- Trades, asked other ways ----------------------------------------------------------------

export const AT_TOP = /\bat (?:the|its|an?|their) (?:very |all[- ]time )?(?:top|bottom|peak|high|low|highest|lowest|worst|best)\b/;
/** "Did I buy NVDA at the top": that needs every price it ever had. Says what you did pay. */
export function atTheTop(q, book) {
  const sym = q.syms[0]?.symbol;
  const side = sideOf(q) ?? 'buy';
  if (!sym) throw new Decline('not-in-data', 'I only have prices for the days I saved a snapshot, so I can’t say whether that was the top or the bottom. Ask what price you bought or sold a holding at.');
  const items = (book.activity ?? []).filter((a) => a.status === 'done' && a.kind === side && a.symbol === sym && a.price != null).sort(newest);
  const p = book.held(sym);
  const mine = items.length ? ` You ${side === 'buy' ? 'bought' : 'sold'} at ${joinAnd(items.slice(0, 4).map((i) => `${money(i.price)} on ${day(i.date)}`))}${p ? `, and it’s at ${money(p.price)} now` : ''}.` : '';
  throw new Decline('not-in-data', `I don’t have ${sym}’s price for every day, so I can’t say whether that was the top or the bottom.${mine}`);
}

/** "What did I pay for the Tesla I sold": only when every buy is on record and nothing is left. */
export function costOfSold(q, book) {
  const r = exactly(q, book); // declines when the lots can't be told apart
  const paid = r.values.find((v) => v.label === 'Bought').v;
  return { ...r, headline: `You paid ${money(paid)} for the ${q.syms[0].symbol} you sold.`, values: [usd('Paid', paid), ...r.values.filter((v) => v.label !== 'Bought')] };
}

/** Which trade had the highest or lowest price. */
export function priceExtreme(q, book) {
  const side = sideOf(q) ?? 'buy';
  const { symbol } = q.syms[0];
  const time = q.time ? periodOf(q, book) : onAll(book);
  const items = onRecord(book, time, `your ${symbol} trades`).filter(isTrade(side)).filter((a) => a.symbol === symbol && a.price != null);
  if (!items.length) throw new Decline('not-in-data', `I don’t see a ${wordFor(side)} of ${symbol} ${time.when}.`);
  const low = q.has('SMALLEST');
  const t = items.reduce((a, b) => ((low ? b.price < a.price : b.price > a.price) ? b : a));
  return { headline: `The ${low ? 'lowest' : 'highest'} price you ${side === 'sell' ? 'sold' : 'bought'} ${symbol} at ${time.when} was ${money(t.price)}, on ${day(t.date)}${t.shares != null ? ` (${qty(t.shares)} ${symbol})` : ''}.`, values: [usd('Price', t.price), date('Date', t.date)], steps: items.sort(newest).map(tradeLine), notes: periodNotes(book, time), source: historySource(book) };
}
