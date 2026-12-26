// More kinds of follow-up that are answered and not only offered, next to those in
// calc-sure.js. They cover more ground, so each has a check of its own:
//
//   shape    a wording with one meaning after what came before (calc-frame.js,
//            calc-follow.js: "when was that", "which one was the biggest")
//   more     something else about the one thing just asked about: "so am I up",
//            "cost?", "its yield", "what if it drops 10%"
//   again    the last question with one part changed: "without Tesla", "worst?".
//            Only when what was remembered of the last question, said again,
//            gives the very answer it gave: then nothing of it was lost
//   those    the holdings a list named: "what are they worth together"
//   what-if  the what-if before it, asked about something else: "cash then?"
//
// ("last", a sum on the last answers, is in calc-last.js.) In all of them, every
// word of the follow-up that asks for something has to be in the question that is
// answered. Each kind was read by hand in 23 or more practice follow-ups and had
// none wrong in the end; most conditions here come from one that was. In
// follow-ups written afterwards, 4 of 44 answers and then 0 of 37 were wrong.
// Pure functions, no browser APIs.

import { readQuestion } from './calc-read.js';
import { plain } from './calc-phrase.js';
import { ABOUT_IT, LEAD, REFS, RIGHTED, byId, modelOf, say, slotsOf } from './calc-frame.js';

const has = (xs) => !!xs?.length;
const same = (a, b) => (a ?? []).length === (b ?? []).length && (a ?? []).every((x) => (b ?? []).includes(x));
const sameTime = (a, b) => (!a && !b) || (!!a && !!b && Math.abs(a.from - b.from) < 1000 && Math.abs(a.to - b.to) < 1000);
const clean = (s) => String(s).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').replace(/[?.!,;\s]+$/, '').trim();

/** Shapes that could mean two things, or that nobody used often enough: offered. */
const UNSURE_SHAPES = new Set(['general', 'all-cash-into', 'another-name-share', 'last-first', 'ones-are-down']);
/** Words with no weight of their own in a follow-up. */
const LIGHT = new Set('IT POINTER HOWMUCH HOWMANY HAVE WHICH WHEN FILL COMPANY HOLDINGS WORTH LIST PORTFOLIO DOLLARS'.split(' '));
/** Words that the whole question may say in another way. */
const ALIKE = [['GAIN', 'LOSS', 'RISE', 'FALL', 'CHANGE', 'UNREALIZED', 'SINCEBUY', 'BEAT', 'MOVERS', 'WINNERS', 'WORSTS', 'PRICEGAIN'], ['COST', 'AVGCOST', 'INVESTED', 'BUY'], ['AVG', 'AVGCOST'], ['PRICE', 'WORTH', 'AVGCOST', 'PERSHARE'], ['DIVIDEND', 'INCOME', 'RECEIVED', 'COST', 'YIELD', 'EXPECTED'], ['BIGGEST', 'WINNERS', 'MORE'], ['SMALLEST', 'WORSTS', 'LESS'], ['PCT', 'MIX'], ['NOT', 'EXCEPT'], ['BUY', 'SELL', 'TRADE', 'COST'], ['BENCH', 'SYM'], ['OVER', 'OFF', 'TARGET', 'UNDER'], ['REACH', 'NUM'], ['HOLDINGS', 'GROUP']];
const held = (t, q) => q.has(t) || ALIKE.some((l) => l.includes(t) && l.some((x) => q.has(x)));
/** What can be asked of one holding after anything about it. */
const OF_ONE = new Set(['cost', 'avgcost', 'price', 'shares', 'gain', 'dividend', 'yield', 'oncost', 'nextdiv', 'lastdiv', 'earnings', 'breakeven', 'value', 'high', 'low', 'through']);
const NO_WEIGHT = /^(?:both|would|could|will|be|then|their|they|now|also|at|that|those|so|okay|damn|dang|lovely|cool|nice|great|afterwards?|itself|exactly)$/i;
const TURNS = /\bto get\b|\bthere\b|\bworth it\b|\b(?:that|this|it) (?:cost|costs)(?: me)?\b.*\bmuch\b|\bdid (?:that|this) cost\b|\bdo i have (?:it|that|enough)\b|\b(?:good|well|bad|better|worse|enough|smart|right|only|either|instead)\b|\b(?:if|would|could|should|will|with|than|while|before|after)\b/i;

/** Answers that name only some of the holdings they are about. */
const SOME = new Set(['movers', 'movers-today', 'extremes', 'what-moved', 'today', 'today-alone', 'just-period', 'account-change', 'who-pays-most', 'received-by', 'through-funds', 'inside-fund', 'doing']);
/** What a what-if can be asked about next. */
const OF_IF = new Set(['value', 'gain', 'avgcost', 'cost', 'afford', 'get', 'dividend', 'yield']);
const sameMove = (a, b) => a?.kind === b?.kind && same(a?.syms, b?.syms) && (a?.group ?? null) === (b?.group ?? null) && (a?.pct ?? null) === (b?.pct ?? null) && (a?.num?.v ?? null) === (b?.num?.v ?? null) && !!a?.half === !!b?.half;
/** One pointer and no more: "if it drops 10%", not "if it drops, how much is that". */
const ALONE = /^(?!.*\b(?:it|that|them|this one|that one)\b.*\b(?:it|that|them|those|they|this one|that one)\b).*\b(?:it|them|that one|this one)\b/i;
const close = (x, y) => x && y && x.unit === y.unit && typeof x.v === 'number' && Math.abs(x.v - y.v) < 0.006;
/** Whether what is remembered of the last question, asked again, has the same answer: nothing of it was lost. */
function mirrors(b, before, ask) {
  if (!has(before.values)) return false;
  const t = say(b.end ? { ...b, syms: [] } : b);
  if (!t) return false;
  const r = ask(t);
  if (r.status !== 'answered') return false;
  const was = before.values.slice(0, 3);
  const is = r.parts.flatMap((p) => p.values ?? []).slice(0, 3);
  // To the cent, or to the day: that is no accident.
  const exact = (x) => ['usd', 'date'].includes(x.unit) || (x.unit === 'count' && was.length === 1);
  return was.some((v) => exact(v) && is.some((x) => close(x, v))) && (close(was[0], is[0]) || is.some((x) => close(x, was[0])) || was.some((x) => close(x, is[0])));
}

/**
 * One of MORE_KINDS, or null. text: what was written; now: the question it
 * became; before: the frame; shape: see calc-frame.js; ask(q): the calculator
 * with nothing remembered; id: the calculation that answered `now`.
 */
export function moreKind(text, now, before, book, { shape = null, id = null, ask }) {
  if (before.answered === false || before.missed || before.gap || !now) return null;
  const b = slotsOf(before, book);
  if (b.unsure || b.lostTime) return null;
  if (shape && !UNSURE_SHAPES.has(shape)) return 'shape';
  const s = clean(text).replace(RIGHTED, '').replace(LEAD, '');
  if (!s || s.split(' ').length > 12) return null;
  const q = readQuestion(plain((b.move ? s.replace(/\b(?:would|could|will|might|instead)\b/gi, ' ').replace(/\s+/g, ' ').trim() : s).replace(ABOUT_IT, '')), book);
  if (q.unknown.some((w) => !NO_WEIGHT.test(w)) || q.note || !q.tokens.length) return null;
  const m = byId(modelOf(now, book, id), id);
  if (m.q.unknown.length || has(m.q.times.filter((t) => t.event))) return null;
  if ([...q.set].some((t) => !LIGHT.has(t) && t !== 'TOTAL' && t !== 'UNKNOWN' && !held(t, m.q) && !(t === 'IF' && m.move))) return null;
  // ---- "What if it drops 10%": the very words, with the one holding in place of "it" ----
  const it = /\b(?:it|that|them|this one|that one)\b/i;
  const only1 = has(b.syms) ? (b.syms.length === 1 ? b.syms[0] : null) : before.sym;
  if (only1 && !b.move && !b.last && modelOf(now, book).move && ALONE.test(s) && now.toLowerCase().replace(/\s+/g, ' ').trim() === s.replace(it, only1).toLowerCase().trim()) return 'more';
  // ---- "What are they worth together", after a list ----
  const those = REFS.some(([k, re]) => ['many', 'count'].includes(k) && re.test(s));
  const target = b.syms?.length > 1 ? b.syms : has(b.syms) ? null : before.list;
  const meant = modelOf(s, book);
  if (those && target?.length > 1 && !b.move && !SOME.has(before.intent) && !['buy', 'sell', 'trade', 'deposit', 'withdraw'].includes(b.topic) && !has(meant.syms) && !meant.end && !meant.q.nums.length && !meant.q.has('HOWMANY') && ['value', 'gain', 'cost', 'dividend', 'yield', 'price', 'shares'].includes(meant.topic) && same(m.syms, target) && (!b.time || sameTime(b.time, m.time) || ['value', 'cost', 'price'].includes(meant.topic)) && !TURNS.test(s)) return 'those';
  // ---- After a what-if: what it does to something else, or the same with another holding instead ----
  if (b.move && b.move.kind !== 'unknown' && m.move) {
    const instead = /\binstead\b/i.test(text) && meant.syms.length === 1 && !meant.topic && !meant.group && m.move.kind === b.move.kind && (m.move.num?.v ?? null) === (b.move.num?.v ?? null) && (m.move.pct ?? null) === (b.move.pct ?? null) && same(m.move.syms, meant.syms);
    if (instead) return 'what-if';
    if (!sameMove(m.move, b.move) || has(meant.syms) && !same(meant.syms, b.move.syms) || meant.group || meant.q.nums.length || meant.move || has(b.without)) return null;
    if (!meant.topic && !meant.cash && !meant.figure || (meant.topic && !OF_IF.has(meant.topic)) || /\b(?:if|enough|short|or|than|only|just|both|too|also|instead)\b/i.test(s)) return null;
    return m.topic === (meant.cash || !meant.topic ? 'value' : meant.topic) && !!m.cash === !!meant.cash ? 'what-if' : null;
  }
  // The same words with another period: "how much am I down today", "and yesterday".
  if ([...q.set].every((t) => t === 'TIME') && q.times.length === 1 && !q.time.event) {
    const [x, y] = [q.tokens.find((t) => t.tag === 'TIME').text, readQuestion(before.text ?? '', book).tokens.filter((t) => t.tag === 'TIME').map((t) => t.text)];
    if (y.length === 1 && now.toLowerCase() === before.text.replace(/[?.!\s]+$/, '').toLowerCase().replace(y[0].toLowerCase(), x.toLowerCase())) return 'again';
  }
  if (REFS.some(([k, re]) => k !== 'one' && re.test(s)) && !(b.syms?.length > 1 && same(m.syms, b.syms)) && !(b.group && !has(b.syms) && m.group === b.group && /\b(?:they|them|those|these)\b/i.test(s)) && !(b.topic === 'shares' && has(b.syms) && same(m.syms, b.syms) && /\b(?:they|them|those|these)\b/i.test(s))) return null;
  const asked = modelOf(s, book);
  const own = has(asked.syms) || asked.group || asked.cash || has(asked.without);
  const topic = asked.topic === 'cost' && /\bput in\b/i.test(s) && !own && FLOWS.has(b.topic) ? 'deposit' : asked.topic && !(asked.topic === 'value' && !asked.q.has('WORTH', 'HAVE', 'CASH')) ? asked.topic : null;
  const topicOther = topic && topic !== b.topic;
  if (q.has('COMPANY') && asked.end && m.group !== 'Stocks' && !b.end) return null;
  if (q.has('COMPANY') && asked.end && /\b(?:single|individual|company)\b/i.test(s) && m.group !== 'Stocks' && b.topic === 'value') return null;
  // "Weight", "its share": of the account, not a gain in percent. "The losses", after a gain: only those.
  if (/\b(?:weight|share|part|portion|slice|allocation)\b/i.test(s) && m.topic !== 'value' || (b.topic === 'gain' && !(b.end && before.sym) && asked.q.has('LOSS') && !own && !asked.time && !asked.end && !topicOther)) return null;
  if (/\bpayers?\b|\b(?:well|good|badly)\b/i.test(s) || (b.topic === 'yield' && /\bcost\b/i.test(s) && !/yield/i.test(s))) return null;
  // "Total", "overall": of what, or since when.
  if (q.has('TOTAL') && !(topic && !own) && !(m.topic === 'gain' && !m.time)) return null;
  if (asked.move || (asked.q.nums.length && !m.q.nums.length)) return null;
  const list = has(b.syms) ? b.syms : before.sym ? [before.sym] : [];
  // "How much have I lost on it", after the worst holding: on that one.
  if (b.end && before.sym && asked.topic === 'gain' && !asked.end && !own && !b.time && !m.time && /\b(?:it|that|that one|them)\b/i.test(s) && same(m.syms, [before.sym]) && m.topic === 'gain') return 'more';
  // ---- Something else about the same holding ----
  if (topic && !own && OF_ONE.has(topic) && list.length === 1 && topic !== b.topic && !b.move) {
    if (TURNS.test(s) || has(before.amounts) || has(before.also) && !same(before.syms, list) || asked.end || asked.side && asked.q.has('WHICH')) return null;
    if (b.topic === 'fees' || before.intent === 'inside-fund') return null;
    // "What did I pay for it", after a sale or a buy: for that one, or for all of it.
    if (['buy', 'sell', 'trade'].includes(b.topic) && ['cost', 'avgcost', 'gain', 'price'].includes(topic)) return null;
    if (topic === 'gain' && asked.q.has('LOSS') && !asked.q.has('GAIN') && !/\bmy|what|how much|loss\b/i.test(s)) return null;
    if (topic === 'cost' && b.topic === 'dividend') return null;
    // A period of the last question that isn't in this one: only where it says nothing about it.
    if (b.time && !m.time && ['gain', 'dividend', 'value', 'price'].includes(topic) && !/\bnow\b|\bsince i\b/i.test(s)) return null;
    return same(m.syms, list) && (m.topic === topic || (topic === 'cost' && m.topic === 'avgcost')) ? 'more' : null;
  }
  // "What did they cost me", "so profit", after what the ETFs are worth: of those.
  if (topic && topic !== b.topic && !own && b.group && !has(b.syms) && !b.move && !b.time && !m.time && !b.end && !b.side && ['value', 'cost', 'gain'].includes(b.topic) && ['value', 'cost', 'gain'].includes(topic) && !TURNS.test(s) && !asked.end && !asked.side && m.group === b.group && !has(m.syms) && m.topic === topic) return 'more';
  // The same of the whole account: "and how much is that worth" after what was put in isn't one of these.
  if (topic && topic !== b.topic && !own && !(FLOWS.has(topic) && FLOWS.has(b.topic) && !has(b.syms) && !b.group && !b.end && !b.last && sameTime(b.time, m.time))) return null;
  if (topic && topic !== b.topic && own) return null;
  // ---- The last question with something changed ----
  if (before.intent === 'inside-fund' || b.last || has(before.also) || before.amounts?.length && !b.move) return null;
  if (b.group && !m.group && !own && !same(m.syms, b.syms)) return null;
  if (b.move) return null;
  // "How much of my stocks is Apple", "how much of the gain was Tesla": a share of something, which the rest wouldn't be.
  if (/share|^part/.test(before.intent ?? '') && before.intent !== 'share-price' && before.intent !== 'shares-each' || /\bof (?:my|the|all my) (?:individual )?(?:stocks|etfs|funds|crypto|gains?|account's gains?|profits?|winners|losers)\b/i.test(before.text ?? '') && !asked.end) return null;
  if (before.intent === 'what-moved' && asked.end) return null;
  // "Which is the best one", after what the ETFs are worth: of those, since they were bought.
  if (b.topic === 'value' && (b.group || ['list', 'mix', 'sizes', 'ranked', 'count', 'shares-each'].includes(before.intent)) && !b.time && asked.end && !own && !topicOther && (m.group ?? null) === (b.group ?? null) && !has(m.syms) && m.end === asked.end) return 'again';
  if (!mirrors(b, before, ask)) return null;
  // What isn't said anew is as it was.
  if (!asked.time && !sameTime(b.time, m.time) && !(q.has('TOTAL', 'SINCEBUY') || /\bnow\b/i.test(s))) return null;
  if (!own && !asked.end && !same(m.syms, b.syms ?? [])) return null;
  if (has(b.without) && !has(m.without)) return null;
  if (!asked.end && !topic && b.end && !(q.has('TIME') || asked.group)) return null;
  return 'again';
}
const FLOWS = new Set(['deposit', 'withdraw', 'interest', 'lending', 'buy', 'sell', 'trade']);
export const MORE_KINDS = {
  shape: 'a wording with one meaning after the last answer: "when was that"', more: 'something else about the same holding: "so am I up"', again: 'the last question with one part changed: "without Tesla"',
  those: 'the holdings a list named: "what are they worth"', 'what-if': 'the same what-if, asked about something else: "cash then?"',
};
