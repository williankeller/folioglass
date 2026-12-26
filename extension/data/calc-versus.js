// Ask's calculations that compare: you, a holding or a group against another or
// against a broad fund, and one period against another. Pure functions; see calculator.js.

import { BROAD_FUNDS } from './moves.js';
import { calendar, forChange } from './calc-time.js';
import {
  money, signed, pct, spct, joinAnd, upDown, usd, per, num, day, needHome, needAllReturns, heldOrSay, Decline, changeOver, daysApart, addsUp, r2,
} from './calc-kit.js';
import {
  KIND, NAMED, source, lows, spanOf, when, is, needWhole, needSure, YES_NO, yesNo, priceMove, todayMoves, oneOf, movesIn, cap, periodName, moveOver,
  whoseOf, rule,
} from './calc-moves.js';
import { accountChange, cashChange, symbolChange } from './calc-change.js';

// ---- Against the market -----------------------------------------------------------------

const benchOf = (q, book) => q.syms.find((s) => BROAD_FUNDS.includes(s.symbol))?.symbol ?? BROAD_FUNDS.find((s) => book.held(s)?.kind === 'etf') ?? null;
const benchNote = (f) => `I use ${f}, a fund you hold that follows the market, as the yardstick. Its price change leaves out its dividends.`;
/** Funds that follow the S&P 500: one stands in for another. */
const SAME_INDEX = ['SPY', 'VOO', 'IVV', 'SPLG', 'SPYM', 'VFIAX', 'FXAIX', 'SWPPX'];
const NO_FUND = 'I don’t have a market yardstick: you don’t hold a broad fund like VOO or VTI, and I don’t look up index prices.';

/**
 * Whether the question asks if its subject did better (1) or worse (-1) than
 * the other side, or only for both numbers (0). "Down more than" is worse.
 * Null when it asks about size.
 */
export function direction(q) {
  const flip = q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') ? -1 : 1;
  const beat = lows(q, 'BEAT')[0];
  if (beat) return /under|lag|trail|worse/.test(beat) ? -1 : 1;
  if (lows(q, 'MORE').concat(lows(q, 'LESS')).some((w) => /^(bigger|larger|smaller|fewer)$/.test(w))) return null; // size, not how it did
  for (const w of [...lows(q, 'MORE'), ...lows(q, 'LESS')]) { if (w === 'better') return 1; if (w === 'worse') return -1; }
  if (q.has('MORE', 'OVER')) return flip;
  if (q.has('LESS', 'UNDER')) return -flip;
  if (/\bbehind\b|\blosing (to|against)\b/i.test(q.text)) return -1;
  if (/\bahead\b|\bwinning (vs|against)\b/i.test(q.text)) return 1;
  return 0;
}

/** The two sides, in the order of the question: { key: 'me' | 'group' | 'market' | a ticker }. */
export function sides(q) {
  const named = q.tokens.filter((t) => ['SYM', 'BENCH', 'GROUP', 'OTHER'].includes(t.tag)).map((t) => (t.tag === 'SYM' ? t.symbol : t.tag === 'BENCH' ? 'market' : t.tag === 'OTHER' ? 'rest' : `group:${t.group}`));
  if (named.length > 2) return null;
  if (named.length === 2) return named;
  // One is named, so the other is you. "Did VOO beat me": the fund is asked about.
  const at = q.tokens.findIndex((t) => ['BEAT', 'THAN', 'OVER', 'UNDER'].includes(t.tag));
  const it = q.tokens.findIndex((t) => ['SYM', 'BENCH'].includes(t.tag));
  if (!named.length) return null; // "is this better than my old account"
  if (/^group:|^rest$/.test(named[0])) return null;
  return at >= 0 && it < at && /\b(beat|beats|beating|outperform\w*|underperform\w*|than|vs|versus|to|with|against|of|trailing|lagging)( the)? (me|mine|us|my|our)\b/i.test(q.text) ? [named[0], 'me'] : ['me', named[0]];
}

export function versus(q, book) {
  needHome(book);
  const two = sides(q);
  if (!two || two.includes(undefined)) throw new Decline('unclear', two ? 'I’m not sure what to compare. Name a holding or the market.' : 'I can only compare two things at a time.');
  // "Am I beating SPY", with only VOO: both follow the S&P 500.
  const stand = two.find((k) => SAME_INDEX.includes(k) && !book.held(k)) ?? null;
  const fund = stand ? SAME_INDEX.find((s) => book.held(s)) ?? null : benchOf(q, book);
  if (stand && !fund) throw new Decline('not-in-data', `You don’t hold ${stand} or another fund that follows the S&P 500, so I don’t have its price change.`);
  if (two.includes('market') && !fund) throw new Decline('not-in-data', NO_FUND);
  const [a, b] = two.map((k) => (k === 'market' || k === stand ? fund : k));
  if (a === b) throw new Decline('unclear', `${a} is the fund I’d use as the market, so there’s nothing to compare it with.`);
  const single = (k) => k !== 'me' && k !== 'rest' && !k.startsWith('group:');
  for (const k of [a, b]) if (single(k) && !heldOrSay(book, k)) throw new Decline('not-in-data', `You don’t hold ${k}, so I don’t have its price change.`);
  for (const k of [a, b]) if (single(k)) oneOf(book, k);
  const today = !!q.time.today;
  // A group, or every holding but the one it's compared with.
  const inside = (k) => {
    if (k !== 'rest') return (i) => i.kind === KIND[k.slice(6)];
    const x = a === 'rest' ? b : a;
    return (i) => i.symbol !== x && `group:${Object.keys(KIND).find((g) => KIND[g] === i.kind)}` !== x;
  };
  const label = (k) => (k === 'me' ? 'your account' : k === 'rest' ? 'the rest of your holdings' : single(k) ? k : `your ${NAMED[k.slice(6)]}`);
  const Label = (k) => `${label(k)[0].toUpperCase()}${label(k).slice(1)}`;
  const steps = [];
  let of; let src; let now = true; const notes = [];
  if (today) {
    if (daysApart(book.snap.readAt, book.now) > 0) todayMoves(book);
    of = (k) => {
      if (k === 'me') return book.snap.today?.pct;
      if (single(k)) return book.held(k).changePct;
      const xs = todayMoves(book).filter(inside(k));
      const before = xs.reduce((n, i) => n + i.before, 0);
      return before ? (xs.reduce((n, i) => n + i.dollars, 0) / before) * 100 : null;
    };
  } else {
    const c = changeOver(book, spanOf(q, book));
    of = (k) => {
      if (k === 'me') { needSure(c); if (!addsUp(c.base) || book.analysis.state === 'uncovered') needWhole(c, book); steps.push(`Your price moves: ${signed(c.priceEffect)} ÷ ${money(c.totalBefore)} at the start = ${spct(c.pricePct, 2)} (deposits left out)`); return c.pricePct; }
      if (!single(k)) { const xs = c.holdings.filter(inside(k)); for (const h of xs) needSure(c, h.symbol); return priceMove(xs).pct; }
      needSure(c, k);
      const h = c.holdings.find((x) => x.symbol === k);
      if (h?.priceChangePct == null) throw new Decline('not-in-data', `You didn’t hold ${k} for all of that time, so I can’t compare.`);
      steps.push(`${k}: ${money(h.priceBefore)} to ${money(h.priceAfter)} = ${spct(h.priceChangePct, 2)}`);
      return h.priceChangePct;
    };
    now = c.now;
    src = source(c);
    notes.push(...c.notes);
  }
  const [x, y] = [of(a), of(b)];
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Decline('missing', today ? 'Robinhood didn’t show today’s change.' : 'I don’t have both changes for that time.', today ? { need: { home: true } } : {});
  if (today) steps.push(`${Label(a)} today: ${spct(x, 2)}`, `${Label(b)} today: ${spct(y, 2)}`);
  const gap = x - y;
  const digits = Math.abs(gap) < 0.1 || (today && Math.abs(gap) < 0.5) ? 2 : 1;
  const even = Math.abs(gap) < 0.005;
  const dir = direction(q);
  const ask = YES_NO.test(q.text) && dir;
  // Even is a yes only for "keep up with".
  const verdict = !ask ? '' : even ? (/keep|as well|as good/.test(lows(q, 'BEAT')[0] ?? '') ? 'Yes: ' : 'No, they’re even: ') : Math.sign(gap) === dir ? 'Yes: ' : 'No: ';
  const be = (k) => is({ now }, k === 'rest' || (k.startsWith('group:') && k !== 'group:Crypto'));
  const lead = `${label(a)} ${be(a)} ${spct(x, digits)} ${today ? 'today' : when(q)} and ${label(b)} ${be(b)} ${spct(y, digits)}`;
  const me = a === 'me' || b === 'me';
  const mine = a === 'me' ? gap : -gap; // how far you are ahead
  steps.push(`${spct(x, 2)} − ${spct(y, 2)} = ${gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(2)} points`);
  const tail = even ? 'so they match' : me ? `so you’re ${Math.abs(gap).toFixed(digits)} points ${mine < 0 ? 'behind' : 'ahead'}` : `so ${label(a)} ${be(a)} ${Math.abs(gap).toFixed(digits)} points ${gap < 0 ? 'behind' : 'ahead'}`;
  return {
    headline: `${verdict || lead[0].toUpperCase()}${verdict ? lead : lead.slice(1)}, ${tail}.${stand ? ` (${fund} stands in for ${stand}: both follow the S&P 500.)` : ''}`,
    values: [per(Label(a), x), per(Label(b), y), num('Points', r2(gap))], steps,
    notes: [...(two.includes('market') ? [benchNote(fund)] : stand ? [`You don’t hold ${stand}, so I use ${fund}: both follow the S&P 500. Its price change leaves out its dividends.`] : []), ...notes, ...(!today && me ? ['Your cash counts in your total, which holds you back when prices rise.'] : [])], ...(src ? { source: src } : {}),
  };
}

/** Which holdings did better, or worse, than one of them or the market fund: over a period, or since you bought. */
export function betterThanFund(q, book) {
  if (q.syms.length && !heldOrSay(book, q.syms[0])) throw new Decline('not-in-data', `You don’t hold ${q.syms[0].symbol}, so I don’t have its price change.`);
  const f = q.syms[0]?.symbol ?? benchOf(q, book);
  if (!f || !heldOrSay(book, f)) throw new Decline('not-in-data', NO_FUND);
  const g = q.groups[0];
  let rows; let w; let notes; let src;
  if (q.time) {
    const m = movesIn(q, book);
    rows = m.items.map((i) => ({ symbol: i.symbol, kind: i.kind, p: i.pct }));
    w = m.when; notes = m.extra.notes ?? []; src = m.extra.source;
  } else {
    rows = needAllReturns(book).rows.filter((r) => book.held(r.symbol)).map((r) => ({ symbol: r.symbol, kind: book.held(r.symbol).kind, p: r.totalReturnPct }));
    w = 'since you bought'; notes = ['Each figure is since you bought that holding, so the periods differ.']; src = `From each holding’s Robinhood page, read ${day(book.details.readAt)}`;
  }
  const b = rows.find((r) => r.symbol === f)?.p;
  if (b == null) throw new Decline('not-in-data', `You didn’t hold ${f} for all of that time, so I can’t compare.`);
  const worse = direction(q) < 0;
  const pool = rows.filter((r) => r.symbol !== f && (!g || r.kind === KIND[g]));
  const list = pool.filter((r) => (worse ? r.p < b : r.p > b)).sort((x, y) => (worse ? x.p - y.p : y.p - x.p));
  const noun = g ? NAMED[g] : 'other holdings';
  if (!pool.length) return { headline: `${f} is up against nothing here: you don’t hold any ${g ? `other ${NAMED[g]}` : noun}.`, values: [num('Holdings', 0)], steps: [] };
  return {
    headline: `${list.length} of your ${pool.length} ${noun} did ${worse ? 'worse' : 'better'} than ${f} (${spct(b)}) ${w}${list.length ? `: ${joinAnd(list.map((r) => `${r.symbol} (${spct(r.p)})`))}` : ''}.`,
    values: [per(f, b), num('Holdings', list.length), ...list.map((r) => per(r.symbol, r.p))], steps: rows.map((r) => `${r.symbol}: ${spct(r.p, 2)}`),
    notes: [...(q.has('BENCH') ? [benchNote(f)] : []), ...notes], ...(src ? { source: src } : {}),
  };
}

/** "How did the market do": the broad fund you hold stands in for it. */
export function marketChange(q, book) {
  const f = benchOf(q, book);
  if (!f || !heldOrSay(book, f)) throw new Decline('not-in-data', NO_FUND);
  let p; let extra = {}; let verb = 'is';
  if (q.time.today) p = todayMoves(book).find((i) => i.symbol === f)?.pct;
  else {
    const c = changeOver(book, spanOf(q, book));
    needSure(c, f);
    p = c.holdings.find((h) => h.symbol === f)?.priceChangePct;
    verb = is(c);
    extra = { source: source(c) };
  }
  if (!Number.isFinite(p)) throw new Decline('not-in-data', `You didn’t hold ${f} for all of that time, so I don’t have both prices.`);
  return { headline: `${yesNo(q, p)}${f}, the fund you hold that follows the market, ${verb} ${upDown(p)} ${pct(Math.abs(p), q.time.today ? 2 : 1)} ${q.time.today ? 'today' : when(q)}.`, values: [per(f, p)], steps: [`${f}: ${spct(p, 2)}`], notes: ['I don’t look up the index itself. This is the fund’s price, without its dividends.'], ...extra };
}

/** The period a comparison leaves out: "was yesterday worse" is against today, "is this week better" against last week. */
function otherPeriod(t, now) {
  if (t.today) return { ...rule('yesterday', now) };
  if (t.yesterday) return rule('today', now);
  if (!t.unit || t.rolling || !/^(this|last) (week|month|quarter|year)$/.test(t.label)) return null;
  return rule(t.label.startsWith('this') ? `last ${t.unit}` : `this ${t.unit}`, now);
}

const pairOf = (q, now) => (q.times.length === 2 ? q.times : [q.time, otherPeriod(q.time, now)]);
/** "My value 30 days ago vs today": one amount then and one now, not two moves. */
export const thenAndNow = (q) => q.times.length === 2 && q.times.some((t) => t.today) && q.times.some((t) => t.kind === 'point' && !t.today && !t.future) && !q.has('GAIN', 'LOSS', 'RISE', 'FALL') && q.has('WORTH', 'PORTFOLIO', 'HAVE', 'PRICE', 'DIFF', 'SYM', 'CASH');

export function comparePeriods(q, book) {
  if (thenAndNow(q)) {
    const then = q.times.find((t) => !t.today);
    const time = { ...then, ...(then.ago || then.yesterday || then.edge ? {} : { from: calendar(then.from, 'day')[0], since: true }), to: book.now, kind: 'span', ago: false, label: `since ${then.label}`, ...(then.yesterday ? { close: true } : {}) };
    const one = { ...q, time, times: [time], has: (...t) => q.has(...t.filter((x) => x !== 'THAN' && x !== 'DIFF')) };
    if (q.syms.length) return symbolChange(one, book);
    if (q.has('CASH')) return cashChange(one, book);
    const r = accountChange(one, book);
    const c = changeOver(book, forChange(time));
    return { ...r, headline: `${r.headline} It was worth ${money(c.totalBefore)} then and ${money(c.totalAfter)} now.`, values: [...r.values, usd('Then', c.totalBefore), usd('Now', c.totalAfter)] };
  }
  const [t1, t2] = pairOf(q, book.now);
  if (!t2) throw new Decline('unclear', `What should I compare ${periodName(t1)} with? Name both periods.`);
  const [a, b] = [moveOver(q, book, t1), moveOver(q, book, t2)];
  const line = (m, t) => `${periodName(t)} ${signed(m.dollars)} (${spct(m.pct)})`;
  const [gap, gapPct] = [r2(a.dollars) - r2(b.dollars), a.pct - b.pct];
  const split = Math.sign(gap) !== Math.sign(gapPct) && Math.abs(gapPct) >= 0.05;
  const better = gap === 0 ? null : gap > 0 ? t1 : t2;
  // Which way was asked: "was yesterday worse", "did I lose more today".
  const low = [...lows(q, 'MORE'), ...lows(q, 'LESS'), ...lows(q, 'BEAT').map((w) => w.replace(/.*\b(better|worse)\b.*/, '$1'))];
  const dir = low.includes('worse') ? -1 : low.includes('better') ? 1 : q.has('MORE', 'OVER') ? (q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') ? -1 : 1) : q.has('LESS', 'UNDER') ? (q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') ? 1 : -1) : 0;
  // "Lost more" isn't so when nothing was lost.
  const holds = Math.sign(gap) === dir && !(q.has('LOSS', 'FALL') && !q.has('GAIN', 'RISE') && a.dollars >= 0);
  const verdict = YES_NO.test(q.text) && dir && !split ? (holds ? 'Yes. ' : 'No. ') : '';
  const who = q.syms.length || q.groups.length ? `, for ${whoseOf(q)}` : '';
  const same = [t1, t2].some((t) => t.today || t.to >= book.now) ? ` ${cap(periodName([t1, t2].find((t) => t.today || t.to >= book.now)))} isn’t over yet.` : '';
  return {
    headline: `${verdict}${cap(line(a, t1))} against ${line(b, t2)}, from price moves${who}. ${better ? `${cap(periodName(better))} ${better.today || better.to >= book.now ? 'is' : 'was'} ${money(Math.abs(gap))} better` : 'They’re the same'}${split ? ' in dollars, but not in percent' : ''}.`,
    values: [usd(cap(periodName(t1)), a.dollars), per(cap(periodName(t1)), a.pct), usd(cap(periodName(t2)), b.dollars), per(cap(periodName(t2)), b.pct), usd('Difference', gap)],
    steps: [`${line(a, t1)}`, `${line(b, t2)}`, `${signed(a.dollars)} − ${signed(b.dollars)} = ${signed(gap)}`], notes: [...new Set([...a.notes, ...b.notes, `Price moves only, not deposits.${same}`])], ...(a.source || b.source ? { source: a.source ?? b.source } : {}),
  };
}

/** Without a period there's no one answer: ask for it, with the last 30 days as an example when they were saved. */
export const noPeriod = (q, book) => {
  let example = '';
  try { const time = rule('last 30 days', book.now); example = ` Over the last 30 days: ${versus({ ...q, time, times: [time] }, book).headline}`; } catch (e) { if (!(e instanceof Decline)) throw e; }
  throw new Decline('unclear', `Over what time? Say “today”, “this month” or “since Dec 1”.${example}`);
};
