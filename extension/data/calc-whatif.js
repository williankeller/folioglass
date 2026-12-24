// Ask's what-ifs: prices moving, buying, selling, swapping, trimming, breaking
// even and reaching a goal. What moves, by how much, and what stays put is read
// from the order of the words; a word whose place isn't understood means no
// answer. Pure functions; see calculator.js.

import { r2, money, signed, pct, spct, qty, joinAnd, usd, per, num, day, needHome, needReturns, needAllReturns, costOf, notHeld, Decline } from './calc-kit.js';

export const KIND = { ETFs: 'etf', Stocks: 'stock', Crypto: 'crypto' };
export const isNow = (t) => !!t.today;
const nowOrTomorrow = (t) => !!t.today || (!!t.future && t.label === 'tomorrow');
export const asRead = (book) => `From each holding’s Robinhood page, read ${day(book.details.readAt)}`;
export const groupWord = (g, text = '') => ({ ETFs: 'ETFs', Stocks: /individual|single|regular/i.test(text) ? 'individual stocks' : 'stocks', Crypto: 'crypto' })[g];

// ---- What the calculations share ----------------------------------------------------

/** The question's words with the small words before each one, whose meaning depends on place: "to 10%", "at $200". */
export function words(q) {
  if (q.placed) return q.placed;
  let at = 0;
  const lower = ` ${q.lower} `;
  q.placed = q.tokens.map((t) => {
    const from = t.low ? lower.indexOf(` ${t.low} `, at) : -1;
    if (from < 0) return { ...t, gap: '' };
    const gap = lower.slice(at, from).trim();
    at = from + t.low.length + 1;
    return { ...t, gap };
  });
  q.tail = lower.slice(at).trim();
  return q.placed;
}

/** The one holding with this ticker. A stock and a coin can share one: then it's unclear which is meant. */
export function heldOne(book, symbol) {
  const found = needHome(book).positions.filter((p) => p.symbol === symbol);
  if (found.length > 1) throw new Decline('unclear', `You hold two things called ${symbol}, and I can’t tell them apart here.`);
  return found[0] ?? null;
}
/** A holding with a usable price. */
export function priced(p) {
  if (!(p.price > 0)) throw new Decline('not-in-data', `Robinhood shows ${p.symbol} at ${money(p.price)}, so there’s no price to work with.`);
  return p;
}
export const heldPriced = (book, symbol) => {
  const p = heldOne(book, symbol);
  if (!p) throw new Decline('not-in-data', `You don’t hold ${symbol}, so I don’t have its price.`);
  return priced(p);
};

/** The account's value, and how much of it is really cash: buying power can include margin. */
export function account(book) {
  const a = needHome(book);
  const { accountValue, buyingPower } = book.snap;
  const value = r2(accountValue ?? a.total);
  const gap = value - a.invested - (buyingPower ?? 0);
  return { value, cash: buyingPower != null && Math.abs(gap) <= Math.max(1, value * 0.005) ? buyingPower : null, unseen: buyingPower != null && gap > Math.max(1, value * 0.005) ? r2(gap) : 0 };
}
export function needCash(book) {
  const { cash } = account(book);
  if (cash != null) return cash;
  if (book.snap.buyingPower == null) throw new Decline('missing', 'I couldn’t find your buying power on the home page.', { need: { home: true } });
  throw new Decline('not-in-data', 'Your holdings and buying power don’t add up to your account value, so I can’t tell how much of the buying power is your own cash.');
}

/** The cost read for a holding, or null when there isn't a reliable one. */
export function costMaybe(book, symbol) {
  if (book.analysis.positions.filter((p) => p.symbol === symbol).length > 1) return null; // whose cost?
  try { return costOf(book, symbol); } catch (e) { if (e instanceof Decline) return null; throw e; }
}

const SUBJECT = new Set(['SYM', 'GROUP', 'PORTFOLIO', 'HOLDINGS', 'BENCH', 'CASH', 'ALL', 'OTHER', 'BIGGEST', 'SMALLEST', 'INVESTED', 'LIST', 'COMPANY']);
/** Words that name a holding's own number: "the price of NVDA", "my NVDA shares". */
const OWN = new Set(['PRICE', 'SHARES', 'WORTH', 'HAVE', 'IF', 'TIME', 'EXPECTED', 'TOTAL']);

/** Turns the words naming what is moved or sold into { syms, groups, all, cash, rest, size, n, bench }, or null. */
export function subject(list) {
  const s = { syms: [], groups: [], all: false, cash: false, rest: false, bench: false, size: null, n: null };
  let holdings = null;
  for (const t of list) {
    if (t.tag === 'SYM') s.syms.push(t.symbol);
    else if (t.tag === 'GROUP') s.groups.push(t.group);
    else if (t.tag === 'CASH') s.cash = true;
    else if (t.tag === 'BENCH' || t.low === 'in the market') s.bench = true;
    else if (t.tag === 'PORTFOLIO') { if (!((s.syms.length || s.groups.length || s.size) && !/\band\b/.test(t.gap))) { s.all = true; s.whole = /account|net worth|nest egg|all my money/.test(t.low) ? 'account' : /portfolio/.test(t.low) ? 'portfolio' : s.whole; } }
    else if (t.tag === 'HOLDINGS' || t.tag === 'COMPANY' || t.tag === 'INVESTED') holdings = t;
    else if (t.tag === 'OTHER') { if (t.low !== 'another') s.rest = true; }
    else if (t.tag === 'BIGGEST' || t.tag === 'SMALLEST') { if (s.size || !/^(biggest|largest|top|main|smallest)$/.test(t.low)) return null; s.size = t.tag; }
    else if (t.tag === 'NUM') { if (!s.size || t.num.unit !== 'plain' || !Number.isInteger(t.num.v) || t.num.v < 1 || t.num.v > 50) return null; s.n = t.num.v; }
    else if (t.tag === 'LIST') { if (!/^(each|each of|every|individually)$/.test(t.low)) return null; }
    else if (t.tag === 'ALL') { if (t.low === 'any') return null; s.every = true; }
    else return null;
  }
  if (s.size) {
    const noun = holdings ?? list.find((t) => t.tag === 'GROUP');
    if (!noun || s.syms.length || s.cash || s.bench || s.rest || s.all || s.groups.length > 1) return null;
    if (s.n == null) { if (/s$/.test(noun.low)) return null; s.n = 1; }
    return s;
  }
  if (s.bench && s.groups.length) { if (s.groups.join() !== 'Crypto' && s.groups.join() !== 'Stocks') return null; s.bench = s.groups.join() === 'Stocks'; if (s.bench) s.groups = []; }
  if (s.rest) { if (s.all || holdings || !list.some((t) => ['SYM', 'GROUP'].includes(t.tag))) s.all = true; }
  else if (!s.syms.length && !s.groups.length && !s.cash && !s.bench && (holdings || s.every)) s.all = true;
  return s.syms.length || s.groups.length || s.all || s.cash || s.bench ? s : null;
}

/** The holdings a subject names, and how to say it. Throws when one isn't held. */
export function resolve(book, s, text = '') {
  const a = needHome(book);
  const held = a.positions;
  if (s.size) {
    const g = s.groups[0];
    const pool = held.filter((p) => !g || p.kind === KIND[g] || (g === 'Stocks' && !/individual|single|regular/i.test(text) && p.kind === 'etf'));
    const list = (s.size === 'SMALLEST' ? [...pool].reverse() : pool).slice(0, s.n);
    if (!list.length) throw new Decline('not-in-data', `You don’t hold any ${groupWord(g)}.`);
    return { list, label: joinAnd(list.map((p) => p.symbol)) };
  }
  const list = [];
  const missing = [];
  for (const x of s.syms) { const p = heldOne(book, x); if (p) list.push(p); else missing.push(x); }
  if (missing.length) return { list: [], missing, label: joinAnd(missing) };
  const labels = [...s.syms];
  for (const g of s.groups) { list.push(...held.filter((p) => p.kind === KIND[g])); labels.push(`your ${groupWord(g, text)}`); }
  if (s.bench) { list.push(...held.filter((p) => p.kind !== 'crypto')); labels.push('every stock and ETF you hold'); }
  if (s.all) { list.push(...held); labels.push(s.rest ? 'everything else' : 'everything you hold (not cash)'); }
  return { list: [...new Set(list)], cash: s.cash, label: joinAnd([...labels, ...(s.cash ? ['your cash'] : [])]) };
}

const EXCEPT = /^(ignoring|ignore|not counting|not including|leave out|leaving out|without|excluding|exclude|except|besides|other than|apart from|minus|aside from|outside of|ex)$/;
const isExcept = (t) => t.tag === 'EXCEPT' || (t.tag === 'NOT' && (EXCEPT.test(t.low) || (t.low === 'not' && /\bbut$/.test(t.gap))));

/** What "excluding NVDA and crypto" names, when the exclusion is the last thing said. Null when it isn't that simple. */
export function exclusion(q) {
  const list = words(q);
  const at = list.findIndex((t) => t.tag === 'NOT' || t.tag === 'EXCEPT');
  if (at < 0) return { skip: () => false, label: '' };
  if (!isExcept(list[at]) || list.filter((t) => t.tag === 'NOT' || t.tag === 'EXCEPT').length > 1) return null;
  let end = at + 1;
  while (['SYM', 'GROUP', 'CASH'].includes(list[end]?.tag) && (end === at + 1 || /^(and|or|my|the| )*$/.test(list[end].gap))) end++;
  const s = end > at + 1 ? subject(list.slice(at + 1, end)) : null;
  return s ? { s, rest: [...list.slice(0, at), ...list.slice(end)], skip: (p) => s.syms.includes(p.symbol) || s.groups.some((g) => KIND[g] === p.kind), label: joinAnd([...s.syms, ...s.groups.map((g) => groupWord(g)), ...(s.cash ? ['cash'] : [])]) } : null;
}

// ---- Reading a scenario ---------------------------------------------------------------

const PRESENT = /^(fall|falls|drop|drops|crash|crashes|tank|tanks|decline|declines|decrease|decreases|goes down|go down|loses|dip|dips|sinks|plunges|slides|slips|tumbles|craters|dumps|sheds|rise|rises|goes up|go up|increase|increases|climbs|jump|jumps|rally|rallies|surges|soars|grows|pops|doubles|triples|halves|goes to zero|go to zero|goes to 0|go to 0|hits|reaches|gets to|goes to|climbs to|falls to|drops to|rises to)$/;
const OPENER = /^(if|what if|suppose|supposing|say|assuming|assume|imagine|let's say|lets say|in case|scenario|hypothetically)$/;
const ASKS = /\b(what|whats|how|hows|is|does|do|would|will|did)\b/;
const FIXED = { HALVE: -50, DOUBLE: 100, TRIPLE: 200, TOZERO: -100 };
const UPDOWN = { gains: 1, gain: 1, gained: 1, up: 1, 'gone up': 1, down: -1, lose: -1, lost: -1, 'gone down': -1 };

/** A move word at list[i]: { sign } or a fixed percent, or null. */
function moveAt(list, i) {
  const t = list[i];
  if (t.tag in FIXED) return { fixed: FIXED[t.tag] };
  if (t.tag === 'FALL') return { sign: -1 };
  if (t.tag === 'RISE') return { sign: 1 };
  if (t.tag === 'REACH') return { sign: 0 };
  if ((t.tag === 'GAIN' || t.tag === 'LOSS') && t.low in UPDOWN && list[i + 1]?.tag === 'NUM' && !/\bi\b/.test(t.gap)) return { sign: UPDOWN[t.low] };
  return null;
}

/**
 * Reads "NVDA drops 20% and AAPL rises 10% but crypto doesn't": { clauses: [{ s, kind, v }],
 * except: [subject], asks: [tokens] }, or null when any word has no clear place.
 * kind: 'pct' (a percent move), 'to' (a share price), 'by' (dollars a share).
 */
export function scenario(q) {
  if (q.scene !== undefined) return q.scene;
  return (q.scene = readScenario(q));
}
const BUT = /\bbut( my| the| for)?$/;
/** "But" that leaves something out, where only a scenario works out what. */
export const saysBut = (q) => words(q).some((t) => ['SYM', 'GROUP', 'CASH', 'NUM', 'HOLDINGS', 'BIGGEST', 'SMALLEST'].includes(t.tag) && BUT.test(t.gap));
/** Whether a move or a "don't" still follows list[i]. */
const more1 = (list, i) => list.slice(i).some((x, j) => moveAt(list, i + j) || ['NOT', 'EXCEPT', 'STAY', 'NUM'].includes(x.tag));

const TAIL = new Set(['GAIN', 'LOSS', 'WORTH', 'HOWMUCH', 'TOTAL', 'PORTFOLIO', 'HAVE', 'PRICE', 'ENOUGH']);
/**
 * "btc at 200k?", "aapl to 300 profit", "if voo 700", "market down 10", "btc 10x":
 * a what-if without its small words. Gives the words back with those put in,
 * or as they were when it isn't one.
 */
function shorthand(q) {
  const list = words(q);
  const at = list.findIndex((t) => t.tag === 'NUM');
  if (q.time || /^(is|are|am|has|have|do|does|can|will)\b|\b(did|was|were|had|have i|has|bought|sold|paid)\b/.test(q.lower)) return list;
  // "Btc 2x how much do I have".
  if (!q.nums.length && list[0]?.tag === 'SYM' && /^[23]x$/.test(list[1]?.low ?? '') && list.slice(2).every((t) => TAIL.has(t.tag))) return [{ tag: 'IF', low: 'if', gap: '' }, ...list];
  if (at < 1 || q.nums.length !== 1) return list;
  const n = list[at];
  const opened = list[0].tag === 'IF' && OPENER.test(list[0].low);
  const rest = list.slice(opened ? 1 : 0, at);
  const tail = list.slice(at + 1);
  if (!rest.length || tail.some((t) => !TAIL.has(t.tag))) return list;
  const open = opened ? [list[0]] : [{ tag: 'IF', low: 'if', gap: '' }];
  const what = rest.filter((t) => t.tag !== 'PRICE');
  const named = what.every((t) => ['SYM', 'GROUP', 'BENCH', 'PORTFOLIO', 'ALL'].includes(t.tag));
  const usd1 = ['usd', 'plain'].includes(n.num.unit);
  // "Btc 10x", "nvda does a 5x".
  if (named && n.num.unit === 'x' && n.num.v > 1 && /^(goes|does|does a|did|a|makes a|makes|)$/.test(n.gap)) return [...open, ...what, { tag: 'RISE', low: 'rises', gap: '' }, { ...n, gap: '', num: { v: (n.num.v - 1) * 100, unit: 'pct' } }, ...tail];
  if (named && what.length === 1 && what[0].tag === 'SYM' && usd1 && (/^(at|to|is at|goes to|gets to|hits)$/.test(n.gap) || (n.gap === '' && opened))) { q.short = n.num.unit === 'plain'; return [...open, ...what, { tag: 'REACH', low: 'goes to', gap: '' }, { ...n, gap: '' }, ...tail]; }
  // "Nvda down 10%", "market down 10".
  const move = what.at(-1);
  if (['GAIN', 'LOSS'].includes(move.tag) && /^(up|down)$/.test(move.low) && n.gap === '' && what.length > 1 && what.slice(0, -1).every((t) => ['SYM', 'GROUP', 'BENCH', 'PORTFOLIO', 'ALL'].includes(t.tag))) return [...open, ...what, n, ...tail];
  return list;
}
/** "Drops 10" without a unit: percent for the market or a group, dollars when it's too big for a percent, otherwise it could be either. */
function bareMove(who, n) {
  if (!who.length) return null;
  if (who.every((t) => ['BENCH', 'GROUP', 'ALL'].includes(t.tag))) return n.v <= 100 ? 'pct' : null;
  if (who.length !== 1 || who[0].tag !== 'SYM') return null;
  return n.v > 100 ? 'by' : 'ask';
}

function readScenario(q) {
  const all = shorthand(q).map((t) => (t.tag === 'ENOUGH' && /^(left|left over|leftover)$/.test(t.low) ? { ...t, tag: 'WORTH', left: true } : t)).filter((t) => !(t.tag === 'IF' && /^(were to|what happens|what would happen)$/.test(t.low)) && !(t.tag === 'EXPECTED' && /^(will|gonna|going to)$/.test(t.low)));
  if (q.has('EXPECTED') && all.some((t) => t.tag === 'EXPECTED')) return null;
  const happens = /what (happens|would happen)/.test(q.lower);
  const open = all.findIndex((t) => (t.tag === 'IF' && OPENER.test(t.low)) || (happens && t.tag === 'WHEN' && t.low === 'when'));
  if (all.some((t) => t.tag === 'WHEN' && !(happens && t.low === 'when'))) return null;
  const list = all.slice(open + 1);
  if (open < 0 && (/\b(did|have to|has to)\b/.test(q.lower) || q.has('NEED') || q.time?.today)) return null;
  if (open < 0 && !happens && !list.some((t, i) => (moveAt(list, i) && PRESENT.test(t.low)) || (i && ['FALL', 'RISE'].includes(t.tag) && (list[i - 1].tag === 'NUM' || (list[i - 2]?.tag === 'NUM' && ['SYM', 'GROUP', 'BENCH'].includes(list[i - 1].tag)))))) return null;
  const before = open < 0 ? [] : all.slice(0, open);

  const clauses = []; const except = []; const asks = [...before];
  let subj = []; let last = null; let pend = null; // a percent before its move: "a 10% drop in NVDA"
  const done = (kind, v) => {
    let who = subj; subj = [];
    // "What would a 10% drop in NVDA do": what moves comes after the move.
    let k = i + 1;
    const later = [];
    if (/^(in|of|for|to|on|across|in all|in my|in the|to my|of my|on my|for my|across my|across all|in all of)$/.test(list[k]?.low === 'in the market' ? 'in' : list[k]?.gap ?? '') && SUBJECT.has(list[k].tag) && pend) { while (list[k] && SUBJECT.has(list[k].tag) && (list[k].gap === '' || !ASKS.test(list[k].gap))) later.push(list[k++]); }
    pend = null;
    if (later.length) { asks.push(...who); who = later; i = k - 1; }
    // "How would my NVDA do if it dropped 10%": the holding named before.
    if (!who.length) { if (clauses.length || !/\b(it|that|they|them)\b/.test(q.lower)) return false; who = before.filter((t) => SUBJECT.has(t.tag));
      // "What percent of my portfolio would NVDA be if it doubled": NVDA doubles.
      if (who.some((t) => t.tag === 'SYM' || t.tag === 'GROUP')) who = who.filter((t) => t.tag === 'SYM' || t.tag === 'GROUP');
      if (!who.length) return false;
    }
    const s = subject(who);
    if (!s) return false;
    if (kind !== 'pct' && (s.syms.length !== 1 || s.groups.length || s.all || s.cash || s.bench)) return false;
    clauses.push({ s, kind, v });
    return true;
  };
  let i = 0;
  for (; i < list.length; i++) {
    const t = list[i];
    const next = list[i + 1];
    const more = more1(list, i);
    const leaves = clauses.length && !more && ['SYM', 'GROUP', 'CASH'].includes(t.tag) && BUT.test(t.gap);
    if (!leaves && clauses.length && (t.tag === 'HOWMUCH' || (!more && !subj.length) || (ASKS.test(t.gap) && !subj.length && t.tag !== 'NOT' && !/\b(is|does|do)$/.test(t.gap)))) { asks.push(...list.slice(i)); break; }
    // "Everything else but NVDA drops 10%", "everything drops 10% but NVDA": left out, unless NVDA gets its own move.
    const but = ['SYM', 'GROUP', 'CASH'].includes(t.tag) && BUT.test(t.gap) && (subj.length > 0 || (clauses.length > 0 && !more1(list, i)));
    if (but || t.tag === 'EXCEPT' || (t.tag === 'NOT' && isExcept(t))) {
      const x = but ? [t] : [];
      while (['SYM', 'GROUP', 'CASH'].includes(list[i + 1]?.tag) && !ASKS.test(list[i + 1].gap)) x.push(list[++i]);
      const s = x.length ? subject(x) : null;
      if (!s) return null;
      if (t.tag === 'EXCEPT') { if (subj.length) return null; subj.push({ ...t, tag: 'PORTFOLIO' }); }
      else if (!subj.length && (!clauses.length || (list[i + 1] && moveAt(list, i + 1)))) return null;
      except.push(s);
      continue;
    }
    if (t.tag === 'NOT' || t.tag === 'STAY') {
      // "but crypto and cash don't (move)".
      if (!subj.length || !clauses.length || (t.tag === 'NOT' && !/^(not|don't|dont|isn't|aren't)$/.test(t.low))) return null;
      const s = subject(subj);
      if (!s || s.all) return null;
      except.push(s); subj = [];
      if (t.tag === 'NOT' && next && (next.tag === 'CHANGE' || (moveAt(list, i + 1) && list[i + 2]?.tag !== 'NUM'))) i++;
      continue;
    }
    const m = moveAt(list, i);
    if (m) {
      if (m.fixed != null) { if (t.tag === 'DOUBLE' || t.tag === 'TRIPLE' || t.tag === 'HALVE') { if (/\b(i|we)$/.test(t.gap)) return null; } if (!done('pct', m.fixed)) return null; last = null; continue; }
      let k = i + 1;
      if (list[k]?.tag === 'OTHER' && list[k].low === 'another') k++;
      const n = list[k];
      if (n?.tag === 'HALF' && m.sign < 0 && !pend) { i = k; if (!done('pct', -50)) return null; continue; }
      if (n?.tag === 'NUM') {
        // "Has to fall to be 10% of my portfolio" isn't a 10% fall.
        if (!/^(by|to|about|around|roughly|approximately|another|an?|back|down|up|just|exactly| )*$/.test(n.gap)) return null;
        i = k;
        const to = m.sign === 0 || /\bto$/.test(n.gap);
        if (n.num.unit === 'pct') { if (to || !done('pct', m.sign * n.num.v)) return null; last = m.sign; }
        else if (to && ['usd', 'plain'].includes(n.num.unit)) { if (!done('to', n.num.v)) return null; last = null; }
        else if (!to && n.num.unit === 'usd') { if (!done('by', m.sign * n.num.v)) return null; last = null; }
        else if (!to && n.num.unit === 'plain') {
          const as = bareMove(subj, n.num);
          if (!as) return null;
          if (as === 'ask') return { clauses: [], except: [], asks: [], unclear: `Is that ${qty(n.num.v)}% or ${money(n.num.v)} a share?` };
          if (!done(as, m.sign * n.num.v)) return null;
          last = as === 'pct' ? m.sign : null;
        }
        else return null;
      } else if (pend != null && m.sign) { const v = pend; if (!done('pct', m.sign * v)) return null; last = m.sign; }
      else if (n?.tag === 'NUM' || !clauses.length) { if (open < 0 && !clauses.length) { asks.push(...subj, t); subj = []; continue; } return null; }
      else return null; // "and then it drops": by how much?
      continue;
    }
    if (t.tag === 'NUM') {
      const sized = subj.length && ['BIGGEST', 'SMALLEST'].includes(subj.at(-1).tag) && t.num.unit === 'plain';
      if (sized) { subj.push(t); continue; }
      if (t.num.unit === 'pct') {
        if (next && (['FALL', 'RISE'].includes(next.tag) || (/^(a|an)?$/.test(t.gap) || !subj.length) && ['SYM', 'GROUP', 'BENCH'].includes(next.tag) && ['FALL', 'RISE'].includes(list[i + 2]?.tag) && list[i + 3]?.tag !== 'NUM')) { pend = t.num.v; continue; }
        // "NVDA drops 20% and AAPL 10%".
        if (subj.length && last && !/\bto$/.test(t.gap)) { if (!done('pct', last * t.num.v)) return null; continue; }
        return null;
      }
      if (subj.length && ['usd', 'plain'].includes(t.num.unit) && /\b(at|is|was|were|to)$/.test(t.gap)) { if (!done('to', t.num.v)) return null; continue; }
      return null;
    }
    if (SUBJECT.has(t.tag)) { subj.push(t); continue; }
    if (OWN.has(t.tag) && (subj.length || !clauses.length)) continue;
    if (OWN.has(t.tag)) { asks.push(t); continue; }
    if (t.tag === 'IF' && clauses.length) continue;
    if (open < 0 && !clauses.length) { asks.push(...subj, t); subj = []; continue; }
    if (clauses.length && !more) { asks.push(...subj, ...list.slice(i)); subj = []; break; }
    return null;
  }
  asks.push(...subj);
  if (!clauses.length || pend != null || asks.some((t) => ['NUM', 'CASH', 'NOT', 'EXCEPT', 'STAY', 'OTHER', 'BENCH'].includes(t.tag))) return null;
  if (clauses.some((c) => c.kind === 'pct' && c.v < -100) || clauses.some((c) => c.v === 0 && c.kind !== 'to')) return null;
  // "Everything else" needs something it is other than.
  if (clauses.some((c) => c.s.rest) && clauses.length + except.length < 2 && !clauses[0].s.syms.length && !clauses[0].s.groups.length) return null;
  return { clauses, except, asks };
}

// ---- Prices moving ----------------------------------------------------------------------

const move = (v) => spct(v, v % 1 ? (v * 10) % 1 ? 2 : 1 : 0);
const clauseText = (c, label) => (c.kind === 'pct' ? `${label} ${move(c.v)}` : c.kind === 'to' ? `${label} at ${money(c.v)}` : `${label} ${money(Math.abs(c.v))} a share ${c.v < 0 ? 'lower' : 'higher'}`);
/** Whether any of what is left out would have moved. */
const covers = (clauses, s, a) => a.positions.some((p) => (s.syms.includes(p.symbol) || s.groups.some((g) => KIND[g] === p.kind)) && clauses.some((c) => c.s.all || (c.s.bench && p.kind !== 'crypto') || c.s.groups.some((g) => KIND[g] === p.kind)));
/** How closely a subject names a holding: "everything drops 10% and NVDA drops 20%" gives NVDA the 20%. */
const closeness = (s) => (s.size || s.syms.length ? 3 : s.groups.length ? 2 : 1);

/** "If my account drops 10%": the whole account, cash included. */
function wholeAccount(c, total) {
  const change = r2((total * c.v) / 100);
  const after = r2(total + change);
  return { headline: `With your whole account ${move(c.v)}, you’d ${change < 0 ? 'lose' : 'gain'} ${money(Math.abs(change))}: from ${money(total)} to ${money(after)}.`, values: [usd('Change', change), usd('Account after', after), per('Account change', c.v)], steps: [`${money(total)} × ${move(c.v)} = ${signed(change)}`, `${money(total)} ${change < 0 ? '−' : '+'} ${money(Math.abs(change))} = ${money(after)}`] };
}

function whatIfMove(q, book) {
  const a = needHome(book);
  const { value: total, cash, unseen } = account(book);
  const { clauses, except, asks, unclear } = scenario(q);
  if (unclear) throw new Decline('unclear', unclear);
  const has = (...tags) => asks.some((t) => tags.includes(t.tag));
  const out = (p) => except.some((s) => s.syms.includes(p.symbol) || s.groups.some((g) => KIND[g] === p.kind));
  const notes = [];
  const moved = new Map(); // position -> { after, change, close, i }
  const texts = []; const sums = [];
  let cashMove = 0;
  const whole = clauses.length === 1 && !except.length && clauses[0].s.all && !clauses[0].s.syms.length && !clauses[0].s.groups.length ? clauses[0].s.whole : null;
  if (whole === 'account') return wholeAccount(clauses[0], total);
  clauses.forEach((c, i) => {
    const r = resolve(book, c.s, q.text);
    if (r.missing) throw new Decline('not-in-data', `You don’t hold ${joinAnd(r.missing)}, so nothing there would change your account.`);
    if (c.s.cash) { if (c.kind !== 'pct') throw new Decline('unclear', 'I’m not sure what you want to do with your cash.'); if (!(needCash(book) > 0)) throw new Decline('not-in-data', 'You have no cash to change.'); cashMove += r2((needCash(book) * c.v) / 100); }
    const list = r.list.filter((p) => !out(p));
    if (!list.length && !c.s.cash) throw new Decline('not-in-data', r.list.length ? 'That leaves nothing to move.' : `Nothing would change: you don’t hold any ${c.s.bench ? 'stocks or ETFs' : joinAnd(c.s.groups.map((g) => groupWord(g)))}.`);
    texts.push(clauseText(c, r.label));
    for (const p of list) {
      const was = moved.get(p);
      const close = closeness(c.s);
      if (was && was.close === close) throw new Decline('unclear', `You gave ${p.symbol} two different moves.`);
      if (was && was.close > close) continue;
      if (c.kind !== 'pct') priced(p);
      // "Schd to 200" is closer to a number of shares than to a price.
      if (q.short && Math.abs(Math.log(c.v / p.price)) > Math.max(1, Math.abs(Math.log(c.v / p.quantity)))) throw new Decline('unclear', `Do you mean ${p.symbol} at ${money(c.v)} a share, or having ${qty(c.v)} ${p.kind === 'crypto' ? 'coins' : 'shares'}? It’s at ${money(p.price)} now and you have ${qty(p.quantity)}.`);
      const after = c.kind === 'pct' ? r2(p.value * (1 + c.v / 100)) : c.kind === 'to' ? r2(p.quantity * c.v) : r2(p.quantity * (p.price + c.v));
      if (after < 0) throw new Decline('unclear', `${p.symbol} can’t fall by more than its price, ${money(p.price)}.`);
      moved.set(p, { after, close, i, price: c.kind === 'pct' ? p.price * (1 + c.v / 100) : c.kind === 'to' ? c.v : p.price + c.v });
    }
  });
  const items = [...moved].map(([p, m]) => ({ p, ...m, change: r2(m.after - r2(p.value)) }));
  // One percent for a whole set is worked out on its sum, so the steps read as one line.
  clauses.forEach((c, i) => {
    const mine = items.filter((x) => x.i === i);
    if (!mine.length) return;
    const now = r2(mine.reduce((n, x) => n + x.p.value, 0));
    if (c.kind === 'pct') sums.push({ now, change: r2((now * c.v) / 100), step: (ch) => `${mine.length === 1 ? mine[0].p.symbol : joinAnd(mine.map((x) => x.p.symbol))}: ${money(now)} × ${move(c.v)} = ${signed(ch)}` });
    else sums.push({ now, change: mine[0].change, step: () => `${mine[0].p.symbol}: ${qty(mine[0].p.quantity)} × ${money(mine[0].price)} = ${money(mine[0].after)}, now ${money(now)}: ${signed(mine[0].change)}` });
  });
  const change = r2(sums.reduce((n, s) => n + s.change, 0) + cashMove);
  const after = r2(total + change);
  const accountPct = (change / total) * 100;
  const steps = [...sums.map((s) => s.step(s.change)), ...(cashMove ? [`Cash: ${money(cash)} ${cashMove < 0 ? '−' : '+'} ${money(Math.abs(cashMove))}`] : []), ...(sums.length + (cashMove ? 1 : 0) > 1 ? [`Added up: ${signed(change)}`] : []),
    `${money(total)} ${change < 0 ? '−' : '+'} ${money(Math.abs(change))} = ${money(after)}`, `${signed(change)} ÷ ${money(total)} = ${spct(accountPct, 2)}`];

  if (clauses.some((c) => c.s.groups.includes('Stocks')) && !clauses.some((c) => c.s.groups.includes('ETFs') || c.s.all) && !except.some((s) => s.groups.includes('ETFs')) && !/individual|single|regular/i.test(q.text)) {
    const c = clauses.find((x) => x.s.groups.includes('Stocks'));
    const etfs = r2(a.positions.filter((p) => p.kind === 'etf' && !moved.has(p) && !out(p)).reduce((n, p) => n + p.value, 0));
    if (etfs) notes.push(`This moves your individual stocks only. If your ETFs moved the same, it would be ${signed(r2(change + r2((etfs * c.v) / 100)))}.`);
  }
  if (clauses.some((c) => c.s.bench)) notes.push('This assumes each of your stocks and ETFs moves exactly as much as the market. In practice some move more and some less. Crypto and cash stay put.');
  if (unseen && clauses.some((c) => c.s.all || c.s.bench || c.s.groups.length)) notes.push(`${money(unseen)} of your account isn’t in the holdings I read, so it stays put here.`);

  if (whole === 'portfolio' && cash) notes.push(`This moves your holdings and leaves your cash alone. Counting cash too, ${move(clauses[0].v)} of the whole account is ${signed(r2((total * clauses[0].v) / 100))}.`);
  // Only what would have moved otherwise is worth saying.
  const skipped = except.filter((s) => covers(clauses, s, a)).flatMap((s) => [...s.syms, ...s.groups.map((g) => groupWord(g)), ...(s.cash ? ['cash'] : [])]);
  const withText = `${joinAnd(texts)}${skipped.length ? `, leaving out ${joinAnd(skipped)}` : ''}`;
  const by = change === 0 ? 'nothing would change' : `you’d ${change < 0 ? 'lose' : 'gain'} ${money(Math.abs(change))}`;
  const goes = `Your account would go from ${money(total)} to ${money(after)} (${spct(accountPct)}).`;
  const values = [usd('Change', change), usd('Account after', after), per('Account change', accountPct)];

  // What the question is about: a holding, a group, or the account.
  const only = items.length === 1 ? items[0] : null;
  const askedSyms = asks.filter((t) => t.tag === 'SYM').map((t) => t.symbol);
  const askedGroups = asks.filter((t) => t.tag === 'GROUP').map((t) => t.group);
  const wantsMove = has('GAIN', 'LOSS', 'CHANGE', 'RISE', 'FALL', 'COST');
  const afterOf = (p) => items.find((x) => x.p === p)?.after ?? r2(p.value);
  let focus = null;
  if (askedSyms.length || askedGroups.length) {
    const list = a.positions.filter((p) => askedSyms.includes(p.symbol) || askedGroups.some((g) => KIND[g] === p.kind));
    if (!list.length) throw new Decline('not-in-data', `You don’t hold ${joinAnd([...askedSyms, ...askedGroups])}.`);
    for (const s of askedSyms) if (!heldOne(book, s)) throw new Decline('not-in-data', `You don’t hold ${s}.`);
    const now = r2(list.reduce((n, p) => n + p.value, 0));
    const mine = items.filter((x) => list.includes(x.p));
    // The same set as the one move: use its sum, so the two never differ by a cent.
    const then = mine.length === items.length && !cashMove ? r2(now + change) : r2(list.reduce((n, p) => n + afterOf(p), 0));
    focus = { name: `Your ${joinAnd([...askedSyms, ...askedGroups.map((g) => groupWord(g, q.text))])}`, now, then };
  } else if (only && ((has('PCT') && !wantsMove) || asks.some((t) => t.tag === 'HOLDINGS' && !/s$/.test(t.low)))) focus = { name: `Your ${only.p.symbol}`, now: r2(only.p.value), then: only.after };
  else if (only && (has('PRICE') || (asks.some((t) => t.left) && !has('PORTFOLIO')))) focus = { name: `Your ${only.p.symbol}`, now: r2(only.p.value), then: only.after };

  const sinceBought = has('SINCEBUY', 'UNREALIZED') || asks.some((t) => t.tag === 'GAIN' && /^total (return|returns|gain|gains|profit)$/.test(t.low));
  // Against what was paid: said for one holding, and needed when the question asks for it.
  let cost = null;
  if (only) { const r = costMaybe(book, only.p.symbol); if (r) { cost = r2(only.after - r.cost); values.push(usd('Against cost', cost)); steps.push(`Against what you paid: ${money(only.after)} − ${money(r.cost)} = ${signed(cost)}`); } }
  if (sinceBought) {
    if (askedSyms.length || askedGroups.length) { if (!only) throw new Decline('unclear', 'Ask that about one holding, or about everything you hold.'); } else if (!only) {
      const rows = needAllReturns(book);
      cost = r2(rows.totalReturn + change);
      values.push(usd('Total return after', cost)); steps.push(`Total return: ${signed(rows.totalReturn)} ${change < 0 ? '−' : '+'} ${money(Math.abs(change))} = ${signed(cost)}`);
    }
    if (cost == null) needReturns(book, only?.p.symbol);
  }
  // "How much am I up overall": everything, not only the holding that moved.
  let overall = '';
  if (only && has('GAIN') && (has('TOTAL') || sinceBought) && !askedSyms.length && !askedGroups.length && !/\bon (it|that|them)\b/.test(q.lower) && !has('HOLDINGS')) {
    const now = needAllReturns(book).totalReturn;
    overall = ` On everything you hold, you’d be ${signed(r2(now + change))} against what you paid.`;
    values.push(usd('Total return after', r2(now + change)));
    steps.push(`Total return: ${signed(now)} ${change < 0 ? '−' : '+'} ${money(Math.abs(change))} = ${signed(r2(now + change))}`);
  }
  const costText = cost == null ? '' : `${only ? ' That’s' : ' Your total return would be'} ${signed(cost)} against what you paid.`;
  if (only) {
    values.push(usd(`${only.p.symbol} after`, only.after));
    if (clauses[0].kind !== 'pct') values.push(per('Price change', (only.price / only.p.price - 1) * 100));
    if (has('PRICE') || clauses[0].kind === 'by') values.push(usd(`${only.p.symbol} price`, only.price));
  }
  if (focus) values.push(usd('Value now', focus.now));
  if (focus && has('PCT') && !wantsMove) {
    const share = (focus.then / after) * 100;
    values.push(per('Share after', share), usd('Value after', focus.then));
    steps.push(`${money(focus.then)} ÷ ${money(after)} = ${pct(share, 2)}`);
    return { headline: `${focus.name} would be ${pct(share)} of your portfolio with ${withText} (now ${pct((focus.now / total) * 100)}). ${goes}`, values, steps, notes };
  }
  if (focus && (has('PRICE') || !wantsMove)) {
    values.push(usd('Value after', focus.then));
    const price = has('PRICE') && only ? `${only.p.symbol} would be at ${money(only.price)}. ` : '';
    return { headline: `${price}${focus.name} would be worth ${money(focus.then)} with ${withText} (now ${money(focus.now)}). ${goes}${costText}`, values, steps, notes };
  }
  if (focus && r2(focus.then - focus.now) !== change) {
    const d = r2(focus.then - focus.now);
    values.push(usd('Change there', d));
    return { headline: `With ${withText}, ${focus.name.replace('Your', 'your')} would ${d === 0 ? 'stay the same' : `${d < 0 ? 'lose' : 'gain'} ${money(Math.abs(d))}`}. ${goes}`, values, steps, notes };
  }
  if (has('PORTFOLIO', 'TOTAL', 'WORTH', 'HAVE') && !wantsMove && !has('PCT') && !has('IF') && /\b(worth|value|valued|balance|total|have|how much is|how much would)\b/.test(q.lower)) {
    return { headline: `Your account would be worth ${money(after)} with ${withText}: ${signed(change)} (${spct(accountPct)}) from today’s ${money(total)}.${only ? ` Your ${only.p.symbol} would be worth ${money(only.after)}.` : ''}`, values, steps, notes };
  }
  if (only && clauses[0].kind !== 'pct') {
    const c = (only.price / only.p.price - 1) * 100;
    return { headline: `At ${money(only.price)}, your ${only.p.symbol} would be worth ${money(only.after)}: ${signed(only.change)} (${spct(c)}) from now.${costText} ${goes}${overall}`, values, steps, notes };
  }
  const profit = has('GAIN') || sinceBought ? costText : '';
  return { headline: `With ${withText}, ${by}. ${goes}${profit}${overall}`, values, steps, notes };
}

// ---- Buying ---------------------------------------------------------------------------

/** What each number in a buy or sell is: 'price' ("at $150"), 'target' ("to 10%") or 'amount'. */
export function roles(list) {
  return list.map((t, i) => {
    if (t.tag !== 'NUM') return t;
    const { unit } = t.num;
    const before = list[i - 1];
    if (['usd', 'plain'].includes(unit) && (/\bat$/.test(t.gap) || before?.tag === 'REACH' || (['FALL', 'RISE'].includes(before?.tag) && /\bto$/.test(t.gap)) || (before?.tag === 'PRICE' && /\b(is|of|at|was|)$/.test(t.gap)))) return { ...t, role: 'price' };
    if (unit === 'pct' && (/\b(to|at|be|is)$/.test(t.gap) || before?.low === 'make' || ['UNDER', 'REACH'].includes(before?.tag))) return { ...t, role: 'target' };
    if (['usd', 'plain'].includes(unit) && /\bto$/.test(t.gap)) return { ...t, role: 'target' };
    return { ...t, role: 'amount' };
  });
}
export const each1 = (p) => (p.kind === 'crypto' ? 'a coin' : 'a share');
const PAST = /\b(did|bought|sold|paid|spent|purchased)\b/;
export const isIf = (q) => /\b(if|suppose|supposing|say|assuming|assume|imagine)\b/.test(q.lower);
/** Asked about a trade not made yet: "bought" only counts after "if". */
export const ahead = (q) => (isIf(q) || !PAST.test(q.lower)) && !/\bdid (i|we)\b/.test(q.lower) && (isIf(q) || !/(^|\b(so|and|that|when|after) )(i|we) put\b/.test(q.lower));

/**
 * An amount as { shares, dollars } at a price. "Buy 1000 of NVDA" could be
 * either, so a bare number that is more than the whole account can pay for,
 * or more than is held, is asked back.
 */
export function amount(n, price, symbol, { max = Infinity, maxShares = Infinity } = {}) {
  if (n.unit === 'usd') return { dollars: r2(n.v), shares: n.v / price };
  if (!(n.unit === 'shares' || n.unit === 'plain')) return null;
  // 500 whole bitcoins are far beyond the account: that can only be dollars.
  if (n.unit === 'plain' && n.v >= 100 && max > 0 && n.v * price > 20 * max && n.v <= max) return { dollars: r2(n.v), shares: n.v / price, money: true };
  if (n.unit === 'plain' && n.v >= 100 && (n.v * price > max || n.v > maxShares)) throw new Decline('unclear', `Is that ${money(n.v)} or ${qty(n.v)} shares of ${symbol}?`);
  return { dollars: r2(n.v * price), shares: n.v };
}

/** Pairs of amount and holding: "5 NVDA and $300 of AAPL", "NVDA with $500". Null when they don't pair up. */
function orders(list) {
  const syms = list.filter((t) => t.tag === 'SYM');
  const nums = list.filter((t) => t.role === 'amount');
  if (syms.length === 1 && nums.length === 1) return [{ symbol: syms[0].symbol, n: nums[0].num }];
  if (!syms.length || syms.length !== nums.length) return null;
  const order = list.filter((t) => t.tag === 'SYM' || t.role === 'amount');
  const lead = order[0].tag === 'NUM' ? 0 : 1;
  const pairs = [];
  for (let i = 0; i < order.length; i += 2) {
    const [n, s] = lead ? [order[i + 1], order[i]] : [order[i], order[i + 1]];
    if (n?.tag !== 'NUM' || s?.tag !== 'SYM') return null;
    pairs.push({ symbol: s.symbol, n: n.num });
  }
  return pairs;
}

/** "Another nvda", "can I afford bitcoin": one of them. */
const oneMore = (q) => {
  const list = words(q);
  if (q.nums.length || q.syms.length !== 1) return list;
  const at = list.findIndex((t) => t.tag === 'OTHER' && t.low === 'another');
  if (at >= 0 && list[at + 1]?.tag === 'SYM') return list.map((t, i) => (i === at ? { ...t, tag: 'NUM', num: { v: 1, unit: 'shares' } } : t));
  return /^(can|could|do|am) (i|we)\b.*\bafford\b/.test(q.lower) && !q.has('HOWMANY', 'HOWMUCH') ? [...list, { tag: 'NUM', num: { v: 1, unit: 'shares' }, gap: '', low: '' }] : list;
};
const cash1 = (book) => Math.max(0, account(book).cash ?? 0);
const buyParts = (q) => { const list = roles(oneMore(q)); return { list, pairs: orders(list), price: list.filter((t) => t.role === 'price'), target: list.filter((t) => t.role === 'target') }; };

export function whatIfBuy(q, book) {
  const { pairs, price } = buyParts(q);
  if (pairs.length > 1) return buySeveral(pairs, book);
  const { value: total } = account(book);
  const symbol = pairs[0].symbol;
  const p = heldPriced(book, symbol);
  const at = price[0]?.num.v ?? p.price;
  if (!(at > 0)) throw new Decline('unclear', 'A share price has to be more than zero.');
  const wantsCost = q.has('NEED') || (q.has('COST', 'PRICE') && q.has('HOWMUCH'));
  const { dollars, shares, money: read } = amount(pairs[0].n, at, symbol, wantsCost ? {} : { max: total });
  // "1000 of SCHD", for more than the cash there is: dollars or shares?
  if (!read && !price.length && pairs[0].n.unit === 'plain' && pairs[0].n.v >= 100 && /\dk? of\b/.test(q.lower) && cash1(book) < dollars) throw new Decline('unclear', `Is that ${money(pairs[0].n.v)} or ${qty(pairs[0].n.v)} shares of ${symbol}?`);
  const inDollars = read || pairs[0].n.unit === 'usd';
  const { cash } = account(book);
  const wantsAvg = q.has('AVGCOST', 'AVG') || (q.has('COST') && /\bbasis\b/.test(q.lower));
  const wantsCash = q.has('CASH', 'ENOUGH', 'DIFF') || /\bafford\b/.test(q.lower) || (/^(can|could) (i|we) (buy|get|add)\b/.test(q.lower) && cash != null);
  const r = wantsAvg ? costOf(book, symbol) : costMaybe(book, symbol);
  if (wantsCash) needCash(book);
  const short = cash == null ? 0 : r2(Math.max(0, dollars - Math.max(0, cash)));
  const left = cash == null ? null : r2(cash - dollars);
  // Cash pays first (the total stays the same); anything beyond it is new money.
  const then = r2(total + short);
  const value = r2(p.value + dollars);
  const share = (value / then) * 100;
  const avg = r ? (r.cost + dollars) / (r.shares + shares) : null;
  const when = price.length ? `at ${money(at)}` : `at today’s ${money(at)}`;
  const buys = inDollars ? `${money(dollars)} buys ${qty(shares)} ${symbol} ${when}` : `${qty(shares)} ${symbol} costs ${money(dollars)} ${when}`;
  const afford = cash == null ? '' : short > 0 ? ` Your cash (${money(cash)}) isn’t enough: you’re ${money(short)} short.` : ` Your cash covers it, with ${money(left)} left.`;
  const values = [usd('Cost', dollars), num('Shares', shares), ...(cash == null ? [] : [usd(short > 0 ? 'Short by' : 'Cash left', short > 0 ? short : left)])];
  const steps = [inDollars ? `${money(dollars)} ÷ ${money(at)} = ${qty(shares)}` : `${qty(shares)} × ${money(at)} = ${money(dollars)}`, ...(cash == null ? [] : [`Cash ${money(cash)} − ${money(dollars)} = ${money(left)}`])];
  let weight = '';
  // At another price the rest of the holding would be worth something else too, so no share is given.
  if (!price.length) {
    weight = ` ${symbol} would be ${pct(share)} of your portfolio (now ${pct((p.value / total) * 100)})${short > 0 ? ', with the rest added as new money' : ''}.`;
    values.push(per('Share after', share), usd(`${symbol} after`, value));
    steps.push(`(${money(p.value)} + ${money(dollars)}) ÷ ${money(then)} = ${pct(share, 2)}`);
  } else if (q.has('PCT')) throw new Decline('unclear', 'At another price everything else would change too. Ask it at today’s price.');
  let average = '';
  if (avg != null) {
    average = ` Your average cost would be ${money(avg)} ${each1(p)} (now ${money(r.averageCost)}).`;
    values.push(usd('New average cost', avg), usd('Average cost now', r.averageCost));
    steps.push(`(${money(r.cost)} + ${money(dollars)}) ÷ ${qty(r.shares + shares)} = ${money(avg)} ${each1(p)}`);
  }
  // "Cost basis after buying 5": what all of it cost, besides the average.
  if (wantsAvg && /\bbasis\b/.test(q.lower)) { average += ` In all you’d have paid ${money(r.cost + dollars)} for ${qty(r.shares + shares)}.`; values.push(usd('Cost of all of it', r.cost + dollars)); }
  const headline = wantsAvg ? `${average.trim()} ${buys}.${afford}`
    : q.has('PCT') ? `${weight.trim()} ${buys}.${afford}${average}`
      : wantsCash && cash != null && /^(can|could|do|will|would|am) /.test(q.lower) ? `${short > 0 ? 'No' : 'Yes'}: ${buys}.${afford}${weight}${average}`
        : `${buys}.${afford}${weight}${average}`;
  return { headline, values, steps, notes: read ? [`I read ${qty(dollars)} as dollars: that many ${symbol} would cost ${money(pairs[0].n.v * at)}.`] : cash == null && !price.length ? ['I can’t tell how much cash you have, so the share of your portfolio assumes the money is already in your account.'] : [] };
}

function buySeveral(pairs, book) {
  const { value: total, cash } = account(book);
  const rows = pairs.map(({ symbol, n }) => { const p = heldPriced(book, symbol); return { p, n, ...amount(n, p.price, symbol, { max: total }) }; });
  const sum = r2(rows.reduce((n, r) => n + r.dollars, 0));
  const left = cash == null ? null : r2(cash - sum);
  return {
    headline: `${joinAnd(rows.map((r) => `${qty(r.shares)} ${r.p.symbol} (${money(r.dollars)})`))} at today’s prices come to ${money(sum)}.${left == null ? '' : left < 0 ? ` Your cash (${money(cash)}) isn’t enough: you’re ${money(-left)} short.` : ` Your cash covers it, with ${money(left)} left.`}`,
    values: [usd('Cost', sum), ...rows.flatMap((r) => [usd(`${r.p.symbol} cost`, r.dollars), num(`${r.p.symbol} shares`, r.shares)]), ...(left == null ? [] : [usd(left < 0 ? 'Short by' : 'Cash left', Math.abs(left))])],
    steps: [...rows.map((r) => (r.n.unit === 'usd' ? `${r.p.symbol}: ${money(r.dollars)} ÷ ${money(r.p.price)} = ${qty(r.shares)}` : `${r.p.symbol}: ${qty(r.shares)} × ${money(r.p.price)} = ${money(r.dollars)}`)), `Added up: ${money(sum)}`, ...(left == null ? [] : [`Cash ${money(cash)} − ${money(sum)} = ${money(left)}`])],
  };
}

function howManyShares(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const n = q.nums[0];
  const dollars = n ? r2(n.v) : needCash(book);
  if (!(dollars > 0)) return { headline: 'You have no cash to buy with.', values: [num('Shares', 0)], steps: [`Cash: ${money(dollars)}`] };
  const shares = dollars / p.price;
  const whole = Math.floor(shares + 1e-9);
  if (q.nums[0]?.unit === 'pct') throw new Decline('unclear', 'A percent of what? Give me an amount in dollars.');
  return {
    headline: `${n ? money(dollars) : `Your ${money(dollars)} in cash`} buys ${qty(shares)} ${symbol} at today’s ${money(p.price)}${p.kind === 'crypto' || Number.isInteger(shares) ? '' : !whole ? ', less than one whole share' : ` (${whole} whole share${whole === 1 ? '' : 's'}, for ${money(whole * p.price)})`}.`,
    values: [num('Shares', shares), ...(p.kind === 'crypto' ? [] : [num('Whole shares', whole), usd('For whole shares', whole * p.price)])], steps: [`${money(dollars)} ÷ ${money(p.price)} = ${qty(shares)}`],
  };
}

/** The number is money to spend: "$500", "with 1000", "for 50", "buy 500 of voo, how many shares is that". */
const spends = (q) => {
  const n = q.nums[0];
  if (q.nums.length !== 1 || !['usd', 'plain'].includes(n.unit)) return false;
  if (n.unit === 'usd') return true;
  const list = words(q); const at = list.findIndex((t) => t.tag === 'NUM');
  return /\b(with|for|using)$/.test(list[at].gap) || (/\bhow many( \w+)? (shares?|coins?|units?)\b/.test(q.lower) && list[at + 1]?.tag === 'SYM' && /^(of|worth of|in|into)$/.test(list[at + 1].gap));
};
/** Asks how much of a holding some money buys. */
const buysHowMany = (q) => {
  if (!q.has('HOWMANY', 'HOWMUCH') || q.syms.length !== 1 || !spends(q) || PAST.test(q.lower.replace(/\bif i bought\b/, '')) || q.has('AVG', 'AVGCOST', 'PCT', 'NEED', 'CASH', 'PORTFOLIO')) return false;
  if (q.has('HOWMANY')) return q.has('BUY', 'SHARES', 'RECEIVED') || /^how many \S+ (is|for|with|can)\b/.test(q.lower);
  // "How much voo for 50 bucks", "how much btc can I buy with 1000", but not "how much is 10 voo".
  return /\bhow much( of)? (?!is|are|does|do|would|will|did|i )\S+( \S+)? (for|can i (buy|get|afford) (with|for)|could i (buy|get) (with|for)|is|does|would|with|do i get for)\b/.test(q.lower) && words(q).findIndex((t) => t.tag === 'SYM') < words(q).findIndex((t) => t.tag === 'NUM');
};

/** "If I put all my cash into VOO". */
function cashInto(q, book) {
  const cash = needCash(book);
  if (!(cash > 0)) throw new Decline('not-in-data', 'You have no cash to buy with.');
  const v = r2(q.has('HALF') ? cash / 2 : q.nums[0] ? (cash * q.nums[0].v) / 100 : cash);
  return whatIfBuy({ ...q, placed: [...words(q).filter((t) => t.tag !== 'NUM'), { tag: 'NUM', num: { v, unit: 'usd' }, gap: '', low: '' }] }, book);
}

/** The count in "10 shares of NVDA", and the price in "11 MSFT at 484.20" when there is one. */
function countAt(q) {
  const list = words(q).filter((t) => t.tag === 'NUM');
  if (list.length === 1) return { n: list[0].num.v, at: null };
  const [a, b] = list;
  return ['shares', 'plain'].includes(a.num.unit) && ['usd', 'plain'].includes(b.num.unit) && /^(at|x|times)$/.test(b.gap) ? { n: a.num.v, at: b.num.v } : null;
}
/** "10 shares of NVDA": what they are worth today. */
function sharesWorth(q, book) {
  const { symbol } = q.syms[0];
  const { n, at } = countAt(q);
  if (at) return { headline: `${qty(n)} ${symbol} at ${money(at)} is ${money(n * at)}.`, values: [usd('Value', n * at)], steps: [`${qty(n)} × ${money(at)} = ${money(n * at)}`] };
  const p = heldPriced(book, symbol);
  return { headline: `${qty(n)} ${symbol} at today’s ${money(p.price)} is ${money(n * p.price)}.`, values: [usd('Value', n * p.price)], steps: [`${qty(n)} × ${money(p.price)} = ${money(n * p.price)}`] };
}

/** How many more shares bring the average cost to a price. */
function averageTo(q, book) {
  const { symbol } = q.syms[0];
  const goal = q.nums[0].v;
  const p = heldPriced(book, symbol);
  const r = costOf(book, symbol);
  if (Math.min(p.price, r.averageCost) >= goal || Math.max(p.price, r.averageCost) <= goal) {
    return { headline: `Buying at today’s ${money(p.price)} can’t bring your ${symbol} average from ${money(r.averageCost)} to ${money(goal)}: it only moves toward today’s price.`, values: [usd('Average cost now', r.averageCost)], steps: [`Average cost ${money(r.averageCost)}, price ${money(p.price)}`] };
  }
  const n = (r.cost - goal * r.shares) / (goal - p.price);
  return {
    headline: `Buying ${qty(Number(n.toFixed(4)))} more ${symbol} at today’s ${money(p.price)}, for ${money(n * p.price)}, brings your average cost from ${money(r.averageCost)} to ${money(goal)}.`,
    values: [num('Shares', n), usd('Cost', n * p.price), usd('Average cost now', r.averageCost)],
    steps: [`(${money(r.cost)} − ${qty(r.shares)} × ${money(goal)}) ÷ (${money(goal)} − ${money(p.price)}) = ${qty(Number(n.toFixed(4)))} shares`, `× ${money(p.price)} = ${money(n * p.price)}`], source: asRead(book),
  };
}

/** "If I double my NVDA position": buying as much again, not the price doubling. */
function multiply(q, book) {
  const { symbol } = q.syms[0];
  const p = heldOne(book, symbol);
  if (!p) return notHeld(symbol);
  const times = q.has('TRIPLE') ? 2 : 1;
  const text = q.has('TRIPLE') ? 'Tripling' : 'Doubling';
  const x = { ...q, placed: [{ tag: 'NUM', num: { v: p.quantity * times, unit: 'shares' }, gap: '', low: '' }, { tag: 'SYM', symbol, gap: '', low: '' }] };
  const out = whatIfBuy(x, book);
  return { ...out, headline: `${text} your ${symbol} means buying ${qty(p.quantity * times)} more. ${out.headline}`, notes: ['I read that as buying more, not as the price going up.'] };
}

/** "Buy enough KO to have 50", "how much to get to 25 shares of VOO": the number is the count to end with. */
export function toCount(q) {
  if (q.syms.length !== 1 || q.nums.length !== 1 || !['shares', 'plain'].includes(q.nums[0].unit) || q.has('AVG', 'AVGCOST', 'PCT', 'PORTFOLIO', 'DIVIDEND', 'WORTH', 'RISE', 'FALL') || (!ahead(q) && !/\bhow many (more )?(do|would|must) i\b/.test(q.lower))) return null;
  const list = words(q);
  const at = list.findIndex((t) => t.tag === 'NUM');
  const before = list[at - 1];
  const goal = (before?.tag === 'HAVE' && /^(have|own|hold)$/.test(before.low) && /\b(to|until i|till i|so i|i can|i will|and)$/.test(before.gap) && list[at].gap === '')
    || (before?.tag === 'REACH' && list[at].gap === '')
    || (/\bwant$/.test(list[at].gap) && q.has('NEED', 'BUY', 'HOWMANY'))
    || (/\bto$/.test(list[at].gap) && !/^(goes|go|went)$/.test(before?.low ?? ''));
  // "How far is NVDA from reaching 200" is its price; a count needs shares, a buy, or the number right before the name.
  const counts = q.nums[0].unit === 'shares' || list[at + 1]?.tag === 'SHARES' || q.has('BUY', 'SELL') || (q.has('HOWMANY') && q.has('MORE')) || (list[at + 1]?.tag === 'SYM' && /^(of)?$/.test(list[at + 1].gap)) || (before?.tag === 'HAVE' && q.has('HOWMUCH', 'HOWMANY'));
  return goal && counts ? q.nums[0].v : null;
}
/** "If I add 5000 cash, what's NVDA's weight": the money isn't for NVDA. */
const cashIn = (q) => {
  const list = words(q); const at = list.findIndex((t) => t.tag === 'NUM');
  return at >= 0 && list[at + 1]?.tag === 'CASH' && /^(in|of|)$/.test(list[at + 1].gap) && !/\b(into|in|to|on)( my)?$/.test(list.find((t) => t.tag === 'SYM')?.gap ?? '');
};

// ---- Selling --------------------------------------------------------------------------

/** "Sell all the losers", "sell everything that's down": -1 or 1, or null. */
function sideSold(q) {
  const m = q.lower.match(/\b(?:sell|sold|selling|dump|dumping|unload|get rid of|liquidate|cash out)\b((?: (?:all|the|my|of|every|every single|each))*) (?:(losers?|losing (?:stocks|positions|holdings|ones)|winners?|gainers?|winning (?:stocks|positions|holdings|ones))|(?:everything|all|holdings|positions|stocks|the ones|ones|anything|whatever|what)(?: that)?(?: is| are| i'm| im| i am)? (down|losing(?: me)?(?: money)?|in the red|underwater|under water|negative|at a loss|up|in the green|in profit|profitable)(?: on)?)\b/);
  return m ? (/^(winn|gain|up|in the green|in profit|profitable)/.test(m[2] ?? m[3]) ? 1 : -1) : null;
}

/** "Sell enough NVDA to get 2000": the sum to raise, or null. */
export function raises(q) {
  if (q.syms.length !== 1 || q.nums.length !== 1 || !['usd', 'plain'].includes(q.nums[0].unit) || !ahead(q)) return null;
  const at = words(q).findIndex((t) => t.tag === 'NUM');
  return /\bto (get|raise|free up|bring in|cash out|take out|withdraw|generate|collect)( me| about)? \$?[\d.,]+k?/.test(q.lower) && words(q)[at + 1]?.tag !== 'SHARES' ? q.nums[0].v : null;
}

/** What is sold: { s: subject, n: amount or null, half, price, target, except } or null. */
function sellParts(q, tokens = null) {
  if (q.sale !== undefined && !tokens) return q.sale;
  const read = () => {
    const list = roles(tokens ?? words(q));
    const nums = (role) => list.filter((t) => t.role === role);
    if (nums('amount').length > 1 || nums('price').length > 1 || nums('target').length > 1) return null;
    let sold = list; let except = null;
    if (list.some((t) => t.tag === 'NOT' || t.tag === 'EXCEPT')) {
      const x = tokens ? null : exclusion(q);
      if (!x?.s) return null;
      except = x; sold = roles(x.rest);
      if (list.some((t) => t.tag === 'EXCEPT')) sold = [...sold, { tag: 'PORTFOLIO', gap: '', low: 'everything' }];
    }
    // The account in "what's my account worth if I sell NVDA" isn't what's sold.
    const named = sold.filter((t) => ['SYM', 'GROUP'].includes(t.tag));
    const at = sold.findIndex((t) => t.tag === 'SELL');
    const what = named.length ? named : sold.filter((t, i) => (i > at && ['PORTFOLIO', 'HOLDINGS', 'ALL'].includes(t.tag) && !ASKS.test(t.gap)));
    const side = named.length ? null : sideSold(q);
    const s = side ? { syms: [], groups: [], side } : what.length ? subject(what) : null;
    if (!s) return null;
    return { s, n: nums('amount')[0]?.num ?? null, half: list.some((t) => t.tag === 'HALF' || t.tag === 'HALVE'), price: nums('price')[0]?.num.v ?? null, target: nums('target')[0]?.num ?? null, except };
  };
  const out = read();
  if (!tokens) q.sale = out;
  return out;
}

/** The sale itself: rows of { p, shares, got, gain }, at today's price or a given one. */
function sell(book, { s, n, half, price, except }, text) {
  let list; let missing;
  if (s.side) {
    list = needAllReturns(book).rows.filter((r) => heldOne(book, r.symbol) && Math.sign(r.totalReturn) === s.side).map((r) => heldOne(book, r.symbol));
    if (!list.length) throw new Decline('not-in-data', `Nothing you hold is ${s.side < 0 ? 'down' : 'up'} since you bought, so there’s nothing to sell.`);
  } else ({ list, missing } = resolve(book, s, text));
  if (missing) return { missing };
  const sold = list.filter((p) => !except?.skip(p));
  if (!sold.length) throw new Decline('not-in-data', list.length ? 'That leaves nothing to sell.' : `You don’t hold any ${joinAnd(s.groups.map((g) => groupWord(g)))}.`);
  if (sold.length > 1 && (price != null || (n && n.unit !== 'pct'))) throw new Decline('unclear', 'Ask that about one holding at a time.');
  const rows = sold.map((p) => {
    const at = price ?? priced(p).price;
    const cap = n?.unit === 'plain' ? amount(n, at, p.symbol, { maxShares: p.quantity }) : null;
    const shares = half ? p.quantity / 2 : !n ? p.quantity : n.unit === 'usd' ? n.v / at : n.unit === 'pct' ? (p.quantity * n.v) / 100 : cap?.shares ?? n.v;
    const got = n?.unit === 'usd' ? r2(n.v) : r2(shares * at);
    const r = costMaybe(book, p.symbol);
    return { p, at, shares, got, paid: r ? r2(shares * r.averageCost) : null, avg: r?.averageCost ?? null, left: p.quantity - shares };
  });
  const over = rows.find((r) => r.shares > r.p.quantity + 1e-9);
  return { rows, over, got: r2(rows.reduce((k, r) => k + r.got, 0)), gain: rows.every((r) => r.paid != null) ? r2(rows.reduce((k, r) => k + r2(r.got - r.paid), 0)) : null };
}

function whatIfSell(q, book) {
  const parts = sellParts(q);
  const out = sell(book, parts, q.text);
  if (out.missing) return out.missing.length === 1 ? notHeld(out.missing[0]) : { headline: `You don’t hold ${joinAnd(out.missing)}.`, values: [], steps: [] };
  if (out.over) { const { p, shares } = out.over; return { headline: `You only have ${qty(p.quantity)} ${p.symbol}, worth ${money(p.value)}.`, values: [num(`${p.symbol} shares`, p.quantity), usd(`${p.symbol} value`, p.value)], steps: [`Asked: ${qty(shares)}. Held: ${qty(p.quantity)}.`] }; }
  const { rows, got, gain } = out;
  const [x] = rows;
  const one = rows.length === 1;
  const when = parts.price != null ? `at ${money(x.at)}` : `at today’s ${one ? money(x.at) : 'prices'}`;
  const what = one ? `${x.left < 1e-9 ? 'all ' : ''}${qty(x.shares)} ${x.p.symbol}` : `${parts.half ? 'half of ' : parts.n ? `${parts.n.v}% of ` : ''}${rows.length > 6 ? `${rows.length} holdings` : joinAnd(rows.map((r) => r.p.symbol))}`;
  const values = [usd('Proceeds', got), ...(gain != null ? [usd('Gain', gain)] : []), ...(one ? [num('Shares left', x.left)] : [])];
  const steps = rows.flatMap((r) => [`${r.p.symbol}: ${qty(r.shares)} × ${money(r.at)} = ${money(r.got)}`, ...(r.paid != null ? [`Paid for them: ${qty(r.shares)} × ${money(r.avg)} = ${money(r.paid)}, so ${signed(r2(r.got - r.paid))}`] : [])]);
  if (!one) steps.push(`Added up: ${money(got)}${gain != null ? `, ${signed(gain)} against what you paid` : ''}`);
  const gainText = gain == null ? '' : gain === 0 ? ', the same as your average cost' : `, a ${gain < 0 ? 'loss' : 'gain'} of ${money(Math.abs(gain))} against your average cost`;
  let headline = `Selling ${what} ${when} brings in ${money(got)}${gainText}.`;
  if (one && q.has('ENOUGH')) headline = x.left < 1e-9 ? `You’d have no ${x.p.symbol} left. ${headline}` : `You’d have ${qty(Number(x.left.toFixed(6)))} ${x.p.symbol} left, worth ${money(x.left * x.at)}. ${headline}`;
  if (q.has('CASH')) {
    const cash = needCash(book);
    values.push(usd('Cash after', r2(cash + got)));
    steps.push(`Cash ${money(cash)} + ${money(got)} = ${money(r2(cash + got))}`);
    headline = `You’d have ${money(r2(cash + got))} in cash. ${headline}`;
  }
  if (q.has('PCT') && q.has('PORTFOLIO') && parts.n?.unit !== 'pct') {
    if (!one || parts.price != null) throw new Decline('unclear', 'Ask that about one holding, at today’s price.');
    const { value: total } = account(book);
    const left = r2(x.p.value - got);
    const share = (left / total) * 100;
    values.push(per('Share after', share)); steps.push(`${money(left)} left ÷ ${money(total)} = ${pct(share, 2)}`);
    headline = `${x.p.symbol} would be ${pct(share)} of your portfolio (now ${pct((x.p.value / total) * 100)}). ${headline}`;
  }
  return { headline, values, steps, notes: gain != null ? ['Your tax form can differ: Robinhood sells specific lots, not the average.'] : [] };
}

/** A group counted as one holding, for its share of the account. Its shares have no one price. */
function asOne(book, group) {
  const list = needHome(book).positions.filter((p) => p.kind === KIND[group]);
  if (!list.length) throw new Decline('not-in-data', `You don’t hold any ${groupWord(group)}.`);
  return { value: r2(list.reduce((n, p) => n + p.value, 0)), price: null };
}
/** "Trim NVDA to 10% of my portfolio", and buying up to a share of it. */
function toWeight(q, book) {
  const group = q.syms.length ? null : q.groups[0];
  const symbol = group ? `${group === 'Crypto' ? '' : 'your '}${groupWord(group, 'individual')}` : q.syms[0].symbol;
  const goal = weightGoal(q);
  const p = group ? asOne(book, group) : heldPriced(book, symbol);
  const { value: total, cash } = account(book);
  const now = (p.value / total) * 100;
  const diff = r2((goal / 100) * total - r2(p.value));
  const about = (n) => (p.price ? `, about ${qty(Number(n.toFixed(4)))} shares,` : '');
  const buying = q.has('BUY') || (!q.has('SELL') && diff > 0);
  // "How many shares is 10% of my account": the count to have, besides what to trade.
  const have = p.price && !q.has('BUY', 'SELL') ? ` ${pct(goal)} is ${qty(Number((((goal / 100) * total) / p.price).toFixed(4)))} shares; you have ${qty(p.quantity)}.` : '';
  if (Math.abs(diff) < 0.01 || buying !== diff > 0) {
    return { headline: `${group ? `Your ${groupWord(group, 'individual')} ${group === 'Crypto' ? 'is' : 'are'}` : `${symbol} is`} already ${pct(now)} of your portfolio, ${buying ? 'at or over' : 'at or under'} ${pct(goal)}.`, values: [per(`${symbol} share of portfolio`, now)], steps: [`${money(p.value)} ÷ ${money(total)} = ${pct(now, 2)}`] };
  }
  const base = [`${symbol} now: ${money(p.value)} ÷ ${money(total)} = ${pct(now, 2)}`];
  if (!buying) {
    const shares = p.price ? -diff / p.price : 0;
    return { headline: `Sell ${money(-diff)} of ${symbol}${about(shares)} to bring ${group && group !== 'Crypto' ? 'them' : 'it'} from ${pct(now)} to ${pct(goal)} of your portfolio.${have}`, values: [usd('To sell', -diff), ...(p.price ? [num('Shares', shares), ...(have ? [num('Shares at that weight', ((goal / 100) * total) / p.price)] : [])] : []), usd(`${symbol} after`, r2(p.value + diff))],
      steps: [...base, `${pct(goal)} of ${money(total)} = ${money(r2(p.value + diff))}`, `${money(p.value)} − ${money(r2(p.value + diff))} = ${money(-diff)}`, ...(p.price ? [`÷ ${money(p.price)} a share = ${qty(Number(shares.toFixed(4)))}`] : [])], notes: ['The money from the sale stays in your account as cash, so the total doesn’t change.'] };
  }
  const covered = cash != null && cash >= diff;
  const need = covered ? diff : r2(((goal / 100) * total - p.value) / (1 - goal / 100));
  const shares = p.price ? need / p.price : 0;
  return { headline: `Buy ${money(need)} of ${symbol}${about(shares) || ','} ${covered ? 'from your cash' : 'with new money'}, to bring ${group && group !== 'Crypto' ? 'them' : 'it'} from ${pct(now)} to ${pct(goal)} of your portfolio.${have}`, values: [usd('To buy', need), ...(p.price ? [num('Shares', shares), ...(have ? [num('Shares at that weight', ((goal / 100) * total) / p.price)] : [])] : [])],
    steps: [...base, covered ? `${pct(goal)} of ${money(total)} − ${money(p.value)} = ${money(need)}` : `(${pct(goal)} of ${money(total)} − ${money(p.value)}) ÷ (1 − ${pct(goal)}) = ${money(need)}`, ...(p.price ? [`÷ ${money(p.price)} a share = ${qty(Number(shares.toFixed(4)))}`] : [])], notes: covered ? [] : [`Your cash${cash == null ? '' : ` (${money(cash)})`} doesn’t cover it, so this counts new money, which makes the whole account bigger.`] };
}

/** The share of the account asked for: "to 10%", "at 10% weight", "to hit 40%". */
function weightGoal(q) {
  const list = roles(words(q));
  const t = list.find((x) => x.role === 'target');
  if (t) return t.num.unit === 'pct' ? t.num.v : null;
  const n = list.find((x) => x.tag === 'NUM' && x.num.unit === 'pct');
  return n && /\b(for|is)$/.test(n.gap) ? n.num.v : null;
}
/** "How much new money to bring NVDA under 15% without selling": the account grows around it. */
function dilute(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const goal = q.nums[0].v;
  const { value: total } = account(book);
  const now = (p.value / total) * 100;
  if (now <= goal) return { headline: `${symbol} is already ${pct(now)} of your portfolio, at or under ${pct(goal)}.`, values: [per(`${symbol} share of portfolio`, now)], steps: [`${money(p.value)} ÷ ${money(total)} = ${pct(now, 2)}`] };
  const need = r2(p.value / (goal / 100) - total);
  return { headline: `Adding ${money(need)} of new money, with none of it in ${symbol}, brings ${symbol} from ${pct(now)} down to ${pct(goal)} without selling.`, values: [usd('New money', need), per(`${symbol} share of portfolio`, now)], steps: [`${symbol} now: ${money(p.value)} ÷ ${money(total)} = ${pct(now, 2)}`, `${money(p.value)} ÷ ${pct(goal)} = ${money(r2(p.value / (goal / 100)))} is how big the account has to be`, `− ${money(total)} = ${money(need)}`], notes: ['At today’s prices.'] };
}

// ---- Selling one to buy another -----------------------------------------------------------

/** Splits "sell half my NVDA and buy VOO" into its two sides, or null. */
function swapParts(q) {
  if (q.swap !== undefined) return q.swap;
  const read = () => {
    const list = words(q);
    const sells = list.map((t, i) => (t.tag === 'SELL' ? i : -1)).filter((i) => i >= 0);
    const buys = list.map((t, i) => (t.tag === 'BUY' ? i : -1)).filter((i) => i >= 0);
    if (sells.length !== 1 || buys.length !== 1) return null;
    const [s] = sells; const [b] = buys;
    const what = (t) => ['SYM', 'GROUP', 'NUM', 'HALF', 'ALL'].includes(t.tag);
    let sold = s < b ? list.slice(s, b) : list.slice(s);
    let bought = s < b ? list.slice(b) : list.slice(0, s);
    // "How much AAPL do I need to sell to buy 10 VOO".
    if (s < b && !sold.some((t) => t.tag === 'SYM' || t.tag === 'GROUP')) sold = list.slice(0, b);
    else if (list.slice(0, s < b ? s : 0).some(what)) return null;
    sold = sold.filter(what); bought = bought.filter(what);
    if (bought.filter((t) => t.tag === 'SYM').length !== 1 || bought.some((t) => ['GROUP', 'HALF', 'ALL'].includes(t.tag)) || bought.filter((t) => t.tag === 'NUM').length > 1) return null;
    const parts = sellParts(q, sold);
    if (!parts || parts.price != null || parts.target) return null;
    const n = bought.find((t) => t.tag === 'NUM')?.num ?? null;
    if (n && !['usd', 'shares', 'plain'].includes(n.unit)) return null;
    return { parts, to: bought.find((t) => t.tag === 'SYM').symbol, n, solve: !!n && !parts.n && !parts.half && s < b && (q.has('HOWMUCH', 'HOWMANY', 'NEED') || list[s + 1]?.tag === 'ENOUGH') };
  };
  return (q.swap = read());
}

/**
 * "Sell half my tesla for voo", "swap 5 tsla for nvda", "put my nvda money in btc",
 * "convert my cash to btc": what goes, and what it buys. Null when it isn't that.
 */
export function forParts(q) {
  if (q.trade !== undefined) return q.trade;
  const read = () => {
    if (!q.has('SELL', 'SWAP', 'BUY', 'TRADE', 'CHANGE') || (q.has('SELL') && q.has('BUY'))) return null;
    const list = words(q);
    const verb = list.findIndex((t) => t.tag === 'SELL' || t.tag === 'SWAP' || (t.tag === 'TRADE' && t.low === 'trade') || (t.tag === 'BUY' && /^(put|putting|invest|goes into|go into)$/.test(t.low)) || (t.tag === 'CHANGE' && /^(move|moved|moving|change)$/.test(t.low)));
    // "I swapped NVDA for VOO" has happened.
    if (verb < 0 || (/(ed|ought|old)$/.test(list[verb].low) && !isIf(q))) return null;
    const what = (t) => ['SYM', 'GROUP', 'NUM', 'HALF', 'ALL', 'CASH'].includes(t.tag);
    const rest = list.slice(verb + 1).filter((t) => t.tag !== 'SHARES' && t.tag !== 'WORTH');
    const k = rest.findIndex((t, i) => i > 0 && (t.tag === 'SYM' || (t.tag === 'NUM' && rest[i + 1]?.tag === 'SYM')) && /(^|\b(money|shares|stock|all) |^)(for|to|into|in)( some| more| my)?$/.test(t.gap) && rest.slice(0, i).some((x) => ['SYM', 'GROUP', 'CASH'].includes(x.tag)));
    if (k < 0) return null;
    const sold = rest.slice(0, k);
    if (!sold.every(what)) return null;
    const n = rest[k].tag === 'NUM' ? rest[k].num : null;
    const to = rest[k + (n ? 1 : 0)];
    const tail = rest.slice(k + (n ? 2 : 1));
    if (list.filter((t) => t.tag === 'SYM').length !== sold.filter((t) => t.tag === 'SYM').length + 1 || tail.some((t) => ['SYM', 'NUM', 'GROUP', 'CASH', 'NOT'].includes(t.tag)) || list.slice(0, verb).some((t) => ['SYM', 'NUM', 'GROUP', 'CASH'].includes(t.tag)) || (n && !['usd', 'shares', 'plain'].includes(n.unit))) return null;
    const cash = sold.some((t) => t.tag === 'CASH');
    if (cash) return sold.every((t) => ['CASH', 'ALL', 'HALF'].includes(t.tag)) && !n ? { cash: true, half: sold.some((t) => t.tag === 'HALF'), to: to.symbol } : null;
    const parts = sellParts(q, sold);
    return parts && parts.price == null && !parts.target ? { parts, to: to.symbol, n, solve: false } : null;
  };
  return (q.trade = read());
}
function swapFor(q, book) {
  const t = forParts(q);
  if (!t.cash) return swap(q, book, t);
  const cash = needCash(book);
  if (!(cash > 0)) throw new Decline('not-in-data', 'You have no cash to buy with.');
  return whatIfBuy({ ...q, placed: [{ tag: 'SYM', symbol: t.to, gap: '', low: '' }, { tag: 'NUM', num: { v: r2(t.half ? cash / 2 : cash), unit: 'usd' }, gap: '', low: '' }] }, book);
}

function swap(q, book, forIt = null) {
  const { parts, to, n, solve } = forIt ?? swapParts(q);
  const y = heldPriced(book, to);
  const { value: total, cash } = account(book);
  const want = n ? amount(n, y.price, to, { max: total }) : null;
  if (solve) {
    if (parts.s.syms.length !== 1 || parts.s.groups.length) throw new Decline('unclear', 'Name one holding to sell.');
    const x = heldPriced(book, parts.s.syms[0]);
    const shares = want.dollars / x.price;
    const enough = want.dollars <= x.value;
    return { headline: enough ? `Sell ${qty(Number(shares.toFixed(4)))} ${x.symbol} (${money(want.dollars)}) to pay for ${qty(want.shares)} ${to} at today’s prices.` : `All your ${x.symbol} is worth ${money(x.value)}, not enough for ${qty(want.shares)} ${to}, which costs ${money(want.dollars)}.`,
      values: [usd('Cost', want.dollars), ...(enough ? [num(`${x.symbol} to sell`, shares)] : [usd('Short by', r2(want.dollars - x.value))])],
      steps: [`${qty(want.shares)} ${to} × ${money(y.price)} = ${money(want.dollars)}`, `÷ ${money(x.price)} a share of ${x.symbol} = ${qty(Number(shares.toFixed(4)))}`], notes: enough && cash > 0 ? [`This doesn’t count your ${money(cash)} in cash.`] : [] };
  }
  const out = sell(book, parts, q.text);
  if (out.missing) throw new Decline('not-in-data', `You don’t hold ${joinAnd(out.missing)}, so there’s nothing to sell.`);
  if (out.over) return { headline: `You only have ${qty(out.over.p.quantity)} ${out.over.p.symbol}.`, values: [num(`${out.over.p.symbol} shares`, out.over.p.quantity)], steps: [] };
  if (out.rows.some((r) => r.p.symbol === to)) throw new Decline('unclear', `You’d be selling and buying ${to}.`);
  const sold = `Selling ${out.rows.length > 6 ? `${out.rows.length} holdings` : joinAnd(out.rows.map((r) => `${qty(r.shares)} ${r.p.symbol}`))} brings in ${money(out.got)}`;
  const steps = [...out.rows.map((r) => `${qty(r.shares)} ${r.p.symbol} × ${money(r.at)} = ${money(r.got)}`), ...(out.rows.length > 1 ? [`Added up: ${money(out.got)}`] : [])];
  if (want) {
    const left = r2(out.got - want.dollars);
    return { headline: `${sold}, and ${qty(want.shares)} ${to} costs ${money(want.dollars)}: ${left < 0 ? `${money(-left)} short` : `${money(left)} left over`}.`, values: [usd('Proceeds', out.got), usd('Cost', want.dollars), usd(left < 0 ? 'Short by' : 'Left over', Math.abs(left))], steps: [...steps, `${qty(want.shares)} ${to} × ${money(y.price)} = ${money(want.dollars)}`, `${money(out.got)} − ${money(want.dollars)} = ${money(left)}`], notes: cash > 0 ? [`This doesn’t count your ${money(cash)} in cash.`] : [] };
  }
  const shares = out.got / y.price;
  const value = r2(y.value + out.got);
  const kept = q.has('PCT') ? out.rows.map((r) => ({ s: r.p.symbol, v: r2(r.p.value - r.got) })) : [];
  return { headline: `${sold}, which buys ${qty(shares)} ${to} at today’s ${money(y.price)}. You’d have ${money(value)} of ${to}, ${pct((value / total) * 100)} of your portfolio.${kept.length ? ` ${joinAnd(kept.map((k) => `${k.s} would be ${pct((k.v / total) * 100)}`))}.` : ''}`, values: [...kept.map((k) => per(`${k.s} share after`, (k.v / total) * 100)), usd('Proceeds', out.got), num(`${to} shares`, shares), usd(`${to} after`, value), per('Share after', (value / total) * 100)], steps: [...steps, `${money(out.got)} ÷ ${money(y.price)} = ${qty(shares)}`, `(${money(y.value)} + ${money(out.got)}) ÷ ${money(total)} = ${pct((value / total) * 100, 2)}`] };
}

// ---- Break-even and goals -----------------------------------------------------------------

function breakEven(q, book) {
  if (q.syms.length === 1) {
    const { symbol } = q.syms[0];
    const p = heldOne(book, symbol);
    if (!p) return notHeld(symbol);
    priced(p);
    const r = costOf(book, symbol);
    const need = (r.averageCost / p.price - 1) * 100;
    return {
      headline: need > 0 ? `${symbol} has to rise ${pct(need)}, from ${money(p.price)} to ${money(r.averageCost)}, for you to break even.` : `You’re already past break-even on ${symbol}: it’s at ${money(p.price)} and you paid ${money(r.averageCost)} on average.`,
      values: [usd('Break-even price', r.averageCost), ...(need > 0 ? [per('Rise needed', need)] : [])], steps: [`Your average cost: ${money(r.averageCost)}`, `${money(r.averageCost)} ÷ ${money(p.price)} − 1 = ${spct(need, 2)}`], source: asRead(book),
    };
  }
  const g = q.groups[0];
  let list = needHome(book).positions;
  if (q.syms.length) list = q.syms.map((s) => heldPriced(book, s.symbol));
  else { needAllReturns(book); list.forEach((p) => heldOne(book, p.symbol)); if (g) list = list.filter((p) => p.kind === KIND[g]); }
  if (!list.length) return { headline: `You don’t hold any ${groupWord(g)}.`, values: [], steps: [] };
  const rows = list.map((p) => ({ p: priced(p), r: costOf(book, p.symbol) })).map((x) => ({ ...x, need: (x.r.averageCost / x.p.price - 1) * 100 }));
  const value = r2(rows.reduce((n, x) => n + r2(x.p.value), 0));
  const cost = r2(rows.reduce((n, x) => n + x.r.cost, 0));
  const under = rows.filter((x) => x.need > 0).sort((x, y) => y.need - x.need);
  const who = q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : g ? `your ${groupWord(g)}` : 'everything you hold';
  const gap = r2(cost - value);
  return {
    headline: `${gap > 0 ? `Taken together, ${who} ${/s$/.test(who) || q.syms.length ? 'have' : 'has'} to rise ${pct((gap / value) * 100)} (${money(gap)}) to break even.` : `Taken together, you’re already past break-even on ${who}, by ${money(-gap)}.`}${under.length ? ` ${under.map((x) => `${x.p.symbol} has to rise ${pct(x.need)}, to ${money(x.r.averageCost)}`).join('; ')}.` : ''}`,
    values: [usd(gap > 0 ? 'To go' : 'Past it by', Math.abs(gap)), ...(gap > 0 ? [per('Rise needed', (gap / value) * 100)] : []), ...under.flatMap((x) => [per(`${x.p.symbol} rise needed`, x.need), usd(`${x.p.symbol} break-even`, x.r.averageCost)])],
    steps: rows.map((x) => `${x.p.symbol}: ${money(x.r.averageCost)} ÷ ${money(x.p.price)} − 1 = ${spct(x.need, 2)}`), source: asRead(book),
  };
}

function reachGoal(q, book) {
  const goal = q.nums[0].v;
  const { value: v } = account(book);
  const gap = r2(goal - v);
  if (gap <= 0) return { headline: `You’re already there: your account is worth ${money(v)}, ${money(-gap)} over ${money(goal)}.`, values: [usd('Over by', -gap)], steps: [`${money(v)} − ${money(goal)} = ${money(-gap)}`] };
  return { headline: `You’re ${money(gap)} away from ${money(goal)}: a rise of ${pct((gap / v) * 100)} from today’s ${money(v)}.`, values: [usd('To go', gap), per('Rise needed', (gap / v) * 100)], steps: [`${money(goal)} − ${money(v)} = ${money(gap)}`, `${money(gap)} ÷ ${money(v)} = ${pct((gap / v) * 100, 2)}`] };
}

/** "For me to have 60k", "so I hit 100k": the account's value, not a share price. */
const forMe = (q) => /\b(for|so) (me|us|i|we)( can| will)?( to)? (have|hit|reach|get to|be at|own|be worth)\b/.test(q.lower);
/** "To make 1000", "to make me 5000": a gain. */
const forGain = (q) => /\b(to|i|me|that) (make|gain|earn|profit)( me| us| another| an extra)? \$?[\d.]/.test(q.lower);
/** How far a holding has to move to hit a price, be worth an amount, or bring the account to one. */
function holdingGoal(q, book) {
  const { symbol } = q.syms[0];
  const p = heldPriced(book, symbol);
  const goal = q.nums[0].v;
  const acct = account(book).value;
  let price; let why; const steps = [];
  const notes = [];
  if (forGain(q)) {
    const by = goal / p.quantity;
    price = p.price + by;
    why = `for you to make ${money(goal)} from here`;
    steps.push(`${money(goal)} ÷ ${qty(p.quantity)} = ${money(by)} a share`);
    const r = costMaybe(book, symbol);
    if (r) notes.push(`That counts from today. You’re already ${signed(r.totalReturn)} on ${symbol} since you bought${r.totalReturn < goal ? `, and ${money(goal)} in all would be ${symbol} at ${money((r.cost + goal) / p.quantity)}` : ''}.`);
  } else if (q.has('PORTFOLIO') || forMe(q)) {
    price = p.price + (goal - acct) / p.quantity;
    why = `for your account to be worth ${money(goal)}`;
    steps.push(`${money(goal)} − ${money(acct)} = ${signed(r2(goal - acct))} to come from ${qty(p.quantity)} ${symbol}`);
    if (price < 0) return { headline: `${symbol} alone can’t bring your account down to ${money(goal)}: all of it is worth ${money(p.value)}.`, values: [usd(`${symbol} value`, p.value)], steps };
  } else if (q.has('WORTH') || q.has('HOLDINGS')) {
    // "$200" is a share price if it's nowhere near what the holding is worth.
    if (goal < p.value && !q.has('HOLDINGS')) throw new Decline('unclear', `Do you mean ${symbol}’s share price, or your ${symbol} being worth ${money(goal)} in all? It’s worth ${money(p.value)} now.`);
    price = goal / p.quantity;
    why = `for your ${symbol} to be worth ${money(goal)}`;
    steps.push(`${money(goal)} ÷ ${qty(p.quantity)} = ${money(price)} a share`);
  } else { price = goal; why = 'to get there'; }
  const c = (price / p.price - 1) * 100;
  steps.push(`${money(price)} ÷ ${money(p.price)} − 1 = ${spct(c, 2)}`);
  return { headline: Math.abs(c) < 0.005 ? `${symbol} is there now, at ${money(p.price)}.` : `${symbol} has to ${c < 0 ? 'fall' : 'rise'} ${pct(Math.abs(c))}, from ${money(p.price)} to ${money(price)} ${each1(p)}, ${why}.`, values: [per(c < 0 ? 'Fall needed' : 'Rise needed', c), usd('Price needed', price)], steps, notes: q.has('PORTFOLIO') || forMe(q) ? ['With everything else staying the same.'] : notes };
}

// ---- Declarations -------------------------------------------------------------------------

const ASK = 'HOWMUCH TOTAL HAVE HOLDINGS PORTFOLIO ALL WORTH TIME SHARES PRICE';
export const farOrNeed = (q) => q.has('NEED') || /\b(how far|far (am|are|is)|away|have to|has to|had to|to go|until|till)\b/.test(q.lower);
export const onlyWill = (q) => words(q).every((t) => t.tag !== 'EXPECTED' || /^(will|gonna|going to)$/.test(t.low));
const lossIsDown = (q) => words(q).every((t) => t.tag !== 'LOSS' || t.low === 'down');
export const every = (q, tag, re) => words(q).every((t) => t.tag !== tag || re.test(t.low));
const amounts = (q) => { const b = buyParts(q); return b.pairs?.length ? b.pairs.map((x) => x.n.unit) : null; };

export const WHATIFS = [
  { id: 'what-if-move', need: 'FALL|RISE|HALVE|DOUBLE|TRIPLE|TOZERO|REACH|GAIN|LOSS|IF|NUM', may: `${ASK} NUM SYM GROUP BENCH CHANGE FALL RISE GAIN LOSS SINCEBUY UNREALIZED COST REACH STAY EXCEPT INVESTED COMPANY ENOUGH`,
    uses: 'IF NOT OTHER HALF CASH BIGGEST SMALLEST LIST PCT DOUBLE TRIPLE HALVE TOZERO EXPECTED WHEN', syms: [0, 12], groups: [0, 3], nums: [0, 8], time: nowOrTomorrow, rank: 1,
    read: (q) => `a what-if: ${scenario(q).clauses.map((c) => clauseText(c, joinAnd([...c.s.syms, ...c.s.groups, ...(c.s.size ? ['your biggest or smallest holding'] : []), ...(c.s.bench ? ['the market'] : []), ...(c.s.all ? ['everything'] : []), ...(c.s.cash ? ['cash'] : [])]))).join(', ')}`,
    run: whatIfMove, if: (q) => !!scenario(q) },
  // "Two more shares of VOO, what's my average": nothing says buy, but "more" does.
  { id: 'what-if-more', need: 'SYM NUM AVGCOST|AVG', may: 'SHARES HOWMUCH PRICE COST', uses: 'MORE OTHER AVG IF EXPECTED', read: (q) => `buying more ${q.syms[0].symbol}`, run: (q, book) => { const r = whatIfBuy(q, book); return { ...r, headline: r.headline.replace(/ \(now [^)]*\)/, '') }; },
    if: (q) => /\b(more|another|extra)\b/.test(q.lower) && ahead(q) && onlyWill(q) && every(q, 'OTHER', /^another$/) && amounts(q)?.every((u) => u !== 'pct') && !buyParts(q).target.length && !buyParts(q).price.length },
  { id: 'what-if-buy', need: 'SYM NUM BUY', may: `${ASK} COST AVGCOST ENOUGH NEED REACH`, uses: 'DIFF IF MORE PCT CASH AVG OTHER NOT EXPECTED LIST BUY', syms: [1, 6], nums: [1, 6],
    time: isNow, read: (q) => `buying ${joinAnd(buyParts(q).pairs.map((x) => `${x.n.unit === 'usd' ? `${money(x.n.v)} of` : qty(x.n.v)} ${x.symbol}`))}`, run: whatIfBuy,
    if: (q) => ahead(q) && onlyWill(q) && !toCount(q) && !buysHowMany(q) && !cashIn(q) && (!q.has('NOT') || (/\bif not\b/.test(q.lower) && q.has('ENOUGH'))) && every(q, 'OTHER', /^another$/) && !q.has('LIST') && (!q.has('DIFF') || (q.has('NEED') && every(q, 'DIFF', /^how much more$/))) && amounts(q)?.every((u) => u !== 'pct')
      && !buyParts(q).target.length && buyParts(q).price.length <= (q.syms.length === 1 ? 1 : 0) && (!q.has('REACH') || buyParts(q).price.length) && (q.syms.length === 1 || !q.has('PCT', 'AVG', 'AVGCOST')) },
  { id: 'what-if-one', need: 'SYM BUY', may: `${ASK} ENOUGH`, uses: 'IF CASH OTHER BUY EXPECTED MORE AVG', time: isNow, read: (q) => `buying one ${q.syms[0].symbol}`, run: whatIfBuy,
    if: (q) => ahead(q) && onlyWill(q) && oneMore(q).some((t) => t.tag === 'NUM') },
  // "Do I have enough for 2 VOO", "can I get another share of SCHD": a buy without the word.
  { id: 'what-if-cover', need: 'SYM CASH|ENOUGH|RECEIVED', may: `${ASK} NUM ENOUGH RECEIVED`, uses: 'CASH OTHER MORE', nums: [0, 1], rank: 1, time: isNow, read: (q) => `whether your cash covers buying ${q.syms[0].symbol}`, run: (q, book) => whatIfBuy({ ...q, lower: `can i afford ${q.lower}` }, book),
    if: (q) => { const list = oneMore(q); const at = list.findIndex((t) => t.tag === 'NUM'); return ahead(q) && at >= 0 && ['shares', 'plain'].includes(list[at].num.unit) && list[at].num.v < 1000 && list.slice(at + 1).some((t) => t.tag === 'SYM') && (/\bfor$/.test(list[at].gap) ? /^(do|did|have|is|are|will) .*\b(enough|cash|money|buying power)\b/.test(q.lower) : /^(can|could) (i|we) get\b/.test(q.lower) && /\bget$/.test(`${list[at - 1]?.low} ${list[at].gap}`.trim())); } },
  { id: 'what-if-average', need: 'NUM BUY AVGCOST|AVG', may: `${ASK} COST`, uses: 'IF MORE AVG BUY EXPECTED', read: () => 'your average cost after buying more', time: isNow,
    if: (q) => ahead(q) && onlyWill(q),
    run(q, book) {
      if (!q.previous) throw new Decline('unclear', 'Which holding do you mean? Name it and I’ll work out the new average.');
      const sym = { tag: 'SYM', symbol: q.previous, gap: '', low: '' };
      const x = { ...q, syms: [sym], placed: [...words(q), sym] };
      return { ...whatIfBuy(x, book), about: q.previous };
    } },
  { id: 'average-to', need: 'SYM NUM BUY AVG|AVGCOST', may: `${ASK} NEED COST LOSS CHANGE RECEIVED`, uses: 'HOWMANY MORE AVG BUY IF', rank: 1, read: (q) => `buying ${q.syms[0].symbol} until your average cost is ${money(q.nums[0].v)}`, run: averageTo,
    if: (q) => ahead(q) && lossIsDown(q) && q.has('HOWMANY', 'HOWMUCH') && ['usd', 'plain'].includes(q.nums[0].unit) && !!buyParts(q).target.length },
  { id: 'how-many-shares', need: 'SYM HOWMANY|HOWMUCH BUY|SHARES|NUM|HOWMANY', may: 'SHARES NUM HAVE WORTH IF TIME ENOUGH RECEIVED', uses: 'HOWMANY BUY MORE CASH IF EXPECTED', nums: [0, 1], time: isNow, read: (q) => `how many ${q.syms[0].symbol} that buys today`, run: howManyShares,
    if: (q) => buysHowMany(q) || (!q.nums.length && q.has('HOWMUCH') && q.has('CASH') && !q.has('HOWMANY', 'IF') && /\bcan i (buy|afford|get) with\b/.test(q.lower)) || (q.has('HOWMANY') && !q.has('RECEIVED', 'EXPECTED') && q.nums[0]?.unit !== 'plain' && (q.nums[0] ? q.nums[0].unit === 'usd' && !q.has('CASH') : q.has('CASH') || /\bcan i (buy|afford|get)\b/.test(q.lower)) && (q.has('BUY') || q.nums[0]?.unit === 'usd') && ahead(q) && every(q, 'ENOUGH', /^enough/)) },
  { id: 'cash-into', need: 'SYM CASH BUY', may: `${ASK} NUM AVGCOST`, uses: 'CASH BUY HALF IF PCT EXPECTED', nums: [0, 1], rank: 1, time: isNow, read: (q) => `putting ${q.has('HALF') ? 'half' : q.nums[0] ? `${q.nums[0].v}%` : 'all'} of your cash into ${q.syms[0].symbol}`, run: cashInto,
    if: (q) => ahead(q) && onlyWill(q) && !q.has('HOWMANY', 'PORTFOLIO', 'WORTH') && (q.nums[0] ? q.nums[0].unit === 'pct' && q.nums[0].v > 0 && q.nums[0].v <= 100 && !q.has('HALF') && /% of (my |the )?(cash|buying power|available cash|uninvested cash)\b/.test(q.lower) : /^(if i |what if i )?(use|spend) (all )?(of )?my cash\b/.test(q.lower) || q.has('HALF') !== q.has('ALL') && /\b(all|rest|half)( of)?( my| the)? (\w+ )?(cash|buying power)\b/.test(q.lower)) },
  { id: 'shares-worth', need: 'SYM NUM', may: 'SHARES WORTH COST PRICE HOWMUCH TIME TOTAL', nums: [1, 2], read: (q) => `${qty(countAt(q).n)} ${q.syms[0].symbol} at ${countAt(q).at ? money(countAt(q).at) : 'today’s price'}`, run: sharesWorth, time: isNow,
    if: (q) => !/\b(paid|pay|spent|spend|did)\b/.test(q.lower) && !!countAt(q) && !toCount(q) && (q.has('HOWMUCH', 'WORTH', 'COST', 'PRICE') || countAt(q).at || (words(q).at(-1).tag === 'SYM' && /^(in|to) (dollars|usd|cash|money)$/.test(q.tail)))
      && (!!countAt(q).at || q.nums[0].unit === 'shares' || (q.nums[0].unit === 'plain' && words(q).some((t, i, l) => t.tag === 'NUM' && l[i + 1]?.tag === 'SYM' && /^(of )?(my)?$/.test(l[i + 1].gap)))) },
  { id: 'multiply', need: 'SYM DOUBLE|TRIPLE', may: `${ASK} NEED COST AVGCOST`, uses: 'IF DOUBLE TRIPLE PCT CASH', rank: 1, read: (q) => `buying enough ${q.syms[0].symbol} to ${q.has('TRIPLE') ? 'triple' : 'double'} it`, run: multiply,
    if: (q) => !(q.has('DOUBLE') && q.has('TRIPLE')) && words(q).some((t) => /^(DOUBLE|TRIPLE)$/.test(t.tag) && (/\b(i|we|to)$/.test(t.gap) || t.low === 'doubling' || (t === words(q)[0] && /^double |^triple /.test(q.lower)))) },
  { id: 'what-if-sell', need: 'SELL|HALVE', may: `${ASK} NUM SYM GROUP GAIN LOSS RECEIVED COST NEED REACH EXCEPT INVESTED CHANGE ENOUGH WINNERS UNREALIZED`, uses: 'HOWMANY TAX REALIZED LIST SELL IF HALF HALVE CASH NOT PCT EXPECTED', syms: [0, 12], groups: [0, 3], nums: [0, 2], time: nowOrTomorrow,
    read: (q) => { const p = sellParts(q); return `selling ${joinAnd([...p.s.syms, ...p.s.groups, ...(p.s.all ? ['everything'] : []), ...(p.s.side ? [p.s.side < 0 ? 'what is down' : 'what is up'] : [])])} at ${p.price != null ? money(p.price) : 'today’s price'}`; }, run: whatIfSell,
    if: (q) => {
      // "How much does Apple sell" is about its business.
      if (/\b(does|do|did) (?!i\b|we\b|you\b|my\b)[^ ]+(?: [^ ]+)? sell\b/.test(q.lower)) return false;
      // "If I halve my NVDA" sells half; "if NVDA halves" is its price.
      if (!q.has('SELL') && !words(q).some((t) => t.tag === 'HALVE' && /\b(i|we|to)$/.test(t.gap))) return false;
      // "The proceeds from the TSLA sale": one that was made.
      if (!isIf(q) && (/\b(was|were)\b/.test(q.lower) || !every(q, 'SELL', /^(?!sales?$)/))) return false;
      if (forParts(q) || toCount(q) || !every(q, 'ENOUGH', /^left$/) || (q.has('REALIZED') && !(isIf(q) || /\b(would|will|do|if)\b/.test(q.lower)))) return false;
      // "Total capital gain if I sell": the gain, not the tax on it. "How many do I have left".
      if (!every(q, 'TAX', /^capital gains?$/) || (q.has('TAX') && !isIf(q)) || (q.has('HOWMANY') && !q.has('ENOUGH')) || raises(q)) return false;
      const p = ahead(q) && onlyWill(q) ? sellParts(q) : null;
      if (!p || (q.has('LIST', 'WINNERS') && !p.s.side) || p.target || p.s.cash || p.s.bench || p.s.rest || (p.half && p.n) || (q.has('REACH') && p.price == null) || (q.has('NEED') && !p.n && !p.half) || (p.n && (p.n.v <= 0 || (p.n.unit === 'pct' && p.n.v > 100)))) return false;
      // A percent that isn't the amount sold has to be asked of the portfolio.
      return !q.has('PCT') || (q.has('PORTFOLIO') && p.s.syms.length === 1) || q.has('GAIN', 'LOSS') === false;
    } },
  { id: 'to-weight', need: 'SYM|GROUP NUM SELL|BUY|HOWMANY|SHARES|RECEIVED|CUT|NEED', may: `${ASK} NEED RECEIVED LOSS GAIN REACH CHANGE CUT`, uses: 'SELL BUY PCT IF HOWMANY UNDER MORE', syms: [0, 1], groups: [0, 1], rank: 2, read: (q) => `${q.has('SELL') ? 'selling' : q.has('BUY') ? 'buying' : 'buying or selling'} ${q.syms[0]?.symbol ?? groupWord(q.groups[0])} until it is ${q.nums[0].v}% of your portfolio`, run: toWeight,
    if: (q) => ahead(q) && lossIsDown(q) && q.syms.length + q.groups.length === 1 && !(q.has('BUY') && q.has('SELL')) && q.nums[0].unit === 'pct' && q.nums[0].v > 0 && q.nums[0].v < 100 && weightGoal(q) != null
      && (q.has('SELL', 'BUY') ? roles(words(q)).some((t) => t.role === 'target') : /^(get|getting|trim|cut) /.test(q.lower) || q.has('NEED') || (q.has('SHARES', 'HOWMANY') && (q.has('PCT', 'PORTFOLIO', 'REACH') || (q.has('HOWMANY') && q.has('SHARES'))))) && every(q, 'RECEIVED', /^(get|getting)$/) && every(q, 'GAIN', /^(make|up)$/) },
  { id: 'dilute', need: 'DEPOSIT|CASH SYM NUM', may: `${ASK} NEED REACH RECEIVED`, uses: 'NOT SELL UNDER PCT IF CASH BUY', rank: 2, read: (q) => `the new money that brings ${q.syms[0].symbol} to ${q.nums[0].v}%`, run: dilute,
    if: (q) => q.nums[0].unit === 'pct' && q.nums[0].v > 0 && q.nums[0].v < 100 && q.has('HOWMUCH') && every(q, 'DEPOSIT', /^(new money|adding money|me adding money|deposit|contribute|money added)$/) && every(q, 'BUY', /^(add|add to|adding)$/) && (!q.has('CASH') || q.has('BUY', 'DEPOSIT')) && (q.has('NOT') === q.has('SELL')) && every(q, 'NOT', /^without$/) && (q.has('UNDER') || roles(words(q)).some((t) => t.role === 'target')) },
  { id: 'swap', need: 'SELL BUY SYM', may: `${ASK} NUM GROUP NEED RECEIVED ENOUGH`, uses: 'SELL BUY IF HALF HOWMANY CASH MORE PCT', syms: [1, 8], groups: [0, 2], nums: [0, 2], rank: 2, time: isNow, run: swap,
    read: (q) => `selling ${joinAnd([...swapParts(q).parts.s.syms, ...swapParts(q).parts.s.groups])} to buy ${swapParts(q).to}`,
    if: (q) => ahead(q) && !(q.has('CASH')) && every(q, 'ENOUGH', /^enough/) && !!swapParts(q) },
  { id: 'what-if-swap', need: 'SELL|SWAP|BUY|TRADE|CHANGE SYM', may: `${ASK} NUM GROUP RECEIVED TRADE CHANGE SWAP`, uses: 'SELL BUY IF HALF HOWMANY CASH PCT EXPECTED MORE', syms: [1, 8], groups: [0, 2], nums: [0, 2], rank: 3, time: isNow, run: swapFor,
    read: (q) => { const t = forParts(q); return `selling ${t.cash ? 'nothing, and using your cash' : joinAnd([...t.parts.s.syms, ...t.parts.s.groups])} to buy ${t.to}`; }, if: (q) => (ahead(q) || q.has('SWAP')) && !/\bdid (i|we)\b/.test(q.lower) && onlyWill(q) && !!forParts(q) && (forParts(q).cash || !q.has('CASH')) },
  { id: 'break-even', need: 'BREAKEVEN', may: `${ASK} SYM GROUP GAIN RISE CHANGE REACH NEED COST`, uses: 'IF PCT LIST WHICH', syms: [0, 12], groups: [0, 1], rank: 1, read: (q) => `what ${q.syms.length ? joinAnd(q.syms.map((s) => s.symbol)) : 'your holdings'} need${q.syms.length === 1 ? 's' : ''} to break even`, run: breakEven, time: () => false,
    if: (q) => !q.has('IF') && !/\b(recover|get even)\b/.test(q.syms.length || q.groups.length || q.has('PORTFOLIO', 'HOLDINGS') ? '' : q.lower) },
  { id: 'reach-goal', need: 'NUM', may: `${ASK} REACH CHANGE RISE GAIN NEED OFF TARGET`, uses: 'MORE PCT DIFF', rank: 1, read: (q) => `how far your account is from ${money(q.nums[0].v)}`, run: reachGoal, time: () => false,
    if: (q) => (q.nums[0].unit === 'usd' || (q.nums[0].unit === 'plain' && q.nums[0].v >= 1000)) && every(q, 'TARGET', /^(goal|target)$/) && (farOrNeed(q) || (q.nums[0].v >= 1000 && /^((my |the )?(goal|target)( is| of| to)?|to|get to|reach|how much more to|how far to|how far until|how much more until|how much until|until|how much to) \$?[\d.,]+[km]?$/.test(q.lower)) || (q.has('REACH') && q.has('HOWMUCH', 'DIFF', 'PCT'))) && every(q, 'HAVE', /^have$/) && every(q, 'DIFF', /^how much more$/) && every(q, 'SHARES', /^$/) && every(q, 'PRICE', /^$/) },
  { id: 'holding-goal', need: 'SYM NUM', may: `${ASK} REACH CHANGE RISE FALL NEED GAIN OFF`, uses: 'MORE PCT DIFF', rank: 1, read: (q) => `how far ${q.syms[0].symbol} has to move`, run: holdingGoal, time: () => false,
    if: (q) => ['usd', 'plain'].includes(q.nums[0].unit) && !toCount(q) && (farOrNeed(q) || (q.has('PRICE') && /\b(what|which)( \S+)? price\b/.test(q.lower) && q.has('WORTH', 'GAIN', 'HAVE'))) && (/\bhow far\b/.test(q.lower) || q.has('REACH', 'RISE', 'FALL', 'WORTH', 'OFF', 'PRICE', 'CHANGE', 'GAIN')) && every(q, 'DIFF', /^how much more$/) && !(q.has('FALL') && q.has('RISE')) && every(q, 'GAIN', /^(up|gain|grow|make)$/) },
].map((c) => (c.id === 'what-if-move' ? c : { ...c, if: (q) => !saysBut(q) && (!c.if || c.if(q)) }));
