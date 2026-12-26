// Whether a follow-up is answered, or only offered as a question to tap
// ("Did you mean: How much am I up on NVDA?").
//
// calc-frame.js can put many follow-ups in full, and most of them right, but
// about one in ten new ones wrong. So a follow-up is answered only when it is of
// one of a few kinds (RELIABLE), and only when every word of it, and every part of the last question that matters,
// is in the question that was answered. The whole question for anything else is
// shown for the person to pick. A question of its own is answered as ever.
// Pure functions, no browser APIs.

import { readQuestion } from './calc-read.js';
import { ABOUT_IT, LEAD, REFS, RIGHTED, TOPIC_OF, byId, modelOf, say, slotsOf } from './calc-frame.js';
import { moreKind } from './calc-kinds.js';

/**
 * The kinds that are answered. Each had 25 or more uses in practice conversations
 * graded by hand, none wrong under the conditions in kindOf(). Some of those
 * conditions were added because of a wrong answer in the same conversations, so
 * the count says how a kind was chosen, not how often it is right.
 */
export const RELIABLE = {
  swap: 'a holding or a group in place of the last one: "and Tesla?"',
  time: 'another period: "and last month?"',
  figure: '"in percent", "in dollars"',
  number: 'another number in the what-if: "what about 30%?"',
  pronoun: '"it" for the one holding just asked about, and nothing else to work out',
  scene: 'a sentence with a date, and a question that says "since then"',
};

const SMALL = new Set("and but so then ok okay what how about whats how's the same for with now just only i meant mean no nah sorry my on in from of at is are a an please hmm oh also if it by to well right".split(' '));
const has = (xs) => !!xs?.length;
const same = (a, b) => (a ?? []).length === (b ?? []).length && (a ?? []).every((x) => (b ?? []).includes(x));
const sameTime = (a, b) => (!a && !b) || (!!a && !!b && Math.abs(a.from - b.from) < 1000 && Math.abs(a.to - b.to) < 1000);
const clean = (s) => String(s).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').replace(/[?.!,;\s]+$/, '').trim();
const POINTER = /\b(?:its|it's|it|that one|this one|that's|that|this)\b(?! (?:week|month|quarter|year|morning|time|day)s?\b)/gi;
/** "How far is NVDA from its high": "its" is in the question itself. */
const pointers = (s) => s.replace(/\bits (?=(?:all[- ]time )?(?:high|low|peak)\b)/gi, '').match(POINTER) ?? [];
/** What can be asked of "it" with no more said about when or how. */
const OF_IT = new Set(['cost', 'avgcost', 'value', 'price', 'shares', 'gain', 'dividend', 'yield']);
const PLAIN_TAGS = new Set('SYM IT POINTER HOWMUCH HOWMANY HAVE WORTH COST AVGCOST AVG PRICE SHARES GAIN LOSS UNREALIZED DIVIDEND RECEIVED YIELD PCT PORTFOLIO TIME SINCEBUY CHANGE RISE FALL'.split(' '));
const SHARES_FOR = 'how-many-shares';
/** What-ifs that can be asked again with another holding or number. */
const AGAIN = new Set(['sell', 'buy', 'move', 'reach', 'add', 'take']);

/** Whether the small words around a name, a period or a number are all there is. */
const nothingElse = (s, q) => {
  let rest = ` ${s.toLowerCase()} `;
  for (const t of q.tokens.filter((x) => x.text)) rest = rest.replace(t.text.toLowerCase(), ' ');
  return rest.replace(/'s\b/g, ' ').split(/[^a-z']+/).filter(Boolean).every((w) => SMALL.has(w));
};

/** The rewritten question read again: what it is about has to be what was meant. */
const slots = (text, book, id) => byId(modelOf(text, book, id), id);

/**
 * The kind of a follow-up that was put in full, one of RELIABLE's or 'other'.
 * text: what the person wrote. now: the question it became. before: the frame.
 */
export function kindOf(text, now, before, book, { id = null, shape = null } = {}) {
  if (before.answered === false || before.missed || before.gap || !now) return 'other';
  const b = slotsOf(before, book);
  if (b.unsure || b.lostTime || has(b.without) || b.last) return 'other';
  const s = clean(text).replace(RIGHTED, '').replace(LEAD, '');
  const q = readQuestion(s.replace(ABOUT_IT, ''), book);
  if (q.unknown.length || q.note) return 'other';
  const m = slots(now, book, id);
  if (m.q.unknown.length || pointers(now).length) return 'other';
  const tags = new Set(q.tokens.map((t) => t.tag));
  const only = (...list) => tags.size > 0 && [...tags].every((t) => list.includes(t));
  const known = !!TOPIC_OF[before.intent] || AGAIN.has(b.move?.kind) || !before.intent || before.intent === SHARES_FOR;
  const sameIf = (b.move?.kind ?? null) === (m.move?.kind ?? null) && !(b.move?.kind === 'unknown');
  const sameTopic = b.topic === m.topic || !b.topic || (!!b.move && sameIf);
  const list = has(b.syms) ? b.syms : [];
  const plainBase = !b.end && !b.side && !b.each && !b.byDay && known && before.intent !== 'inside-fund' && !has(before.also);
  if ((only('SYM') || only('GROUP')) && nothingElse(s, q) && !/\b(?:too|also|both)\b/i.test(text)) {
    // "And Disney", after "if I sold my Coke": as well, or instead?
    if (b.move && /^\W*(?:\w+ )?(?:and|plus|then)\b/i.test(text)) return 'other';
    const [to] = q.syms;
    const ok = plainBase && q.syms.length + q.groups.length === 1 && list.length <= 1 && (list.length === 1 || !!b.group || (!b.cash && ['gain', 'dividend', 'nextdiv', 'fees'].includes(b.topic)))
      && (to ? same(m.syms, [to.symbol]) : m.group === q.groups[0]) && sameTime(b.time, m.time) && sameIf && sameTopic;
    return ok ? 'swap' : 'other';
  }
  if (only('TIME') && q.times.length === 1 && nothingElse(s, q)) {
    const ok = (plainBase || (b.byDay && !!b.time)) && !b.move && q.time && !q.time.event && (b.when || ['gain', 'dividend', 'deposit', 'withdraw', 'interest', 'lending', 'buy', 'sell', 'trade'].includes(b.topic))
      && same(m.syms, list) && (m.group ?? null) === (b.group ?? null) && sameTime(q.time, m.time) && sameTopic;
    return ok ? 'time' : 'other';
  }
  if (shape === 'figure') return !b.end && same(m.syms, list) && (m.group ?? null) === (b.group ?? null) && sameTime(b.time, m.time) && sameIf && !b.move ? 'figure' : 'other';
  if (only('NUM') && q.nums.length === 1 && nothingElse(s, q)) {
    // What falls has to be named: "my account" is with the cash, "everything I own" without.
    const one = b.move && AGAIN.has(b.move.kind) && (b.move.num || (b.move.pct != null && (has(b.move.syms) || b.move.group || b.move.market)));
    return one && sameIf && same(m.move.syms, b.move.syms) && (m.move.group ?? null) === (b.move.group ?? null) ? 'number' : 'other';
  }
  // "What did I pay for it": the one holding the last question named.
  const refs = pointers(s);
  const others = REFS.filter(([k]) => k !== 'one').some(([, re]) => re.test(s));
  const asked = slots(s.replace(POINTER, ' '), book, null);
  if (refs.length === 1 && !others && !/\b(?:mine|there|day|time|month|week|year)\b/i.test(s.replace(/\b(?:this|last) (?:week|month|quarter|year)\b/gi, '')) && list.length === 1 && same(before.syms ?? list, list) && plainBase && !b.move && !asked.move
    && OF_IT.has(asked.topic) && !(asked.topic === 'cost' && ['fees', 'gain'].includes(b.topic) && !/\b(?:did|paid|have)\b/i.test(s)) && asked.topic === m.topic && !asked.end && !has(asked.syms) && !asked.group && same(m.syms, list)
    && [...asked.q.set].every((t) => PLAIN_TAGS.has(t)) && !/\bworth it\b|\b(?:with|without|lately|if|when|would|will|should)\b/i.test(s)
    && (asked.time ? sameTime(asked.time, m.time) : !b.time || ['cost', 'avgcost', 'yield', 'shares'].includes(asked.topic) || (asked.topic === 'gain' && sameTime(b.time, m.time)))) return 'pronoun';
  return 'other';
}

/** Whether a question asked in a conversation stands by itself: it names what it is about, and points at nothing before it. */
export function standsAlone(text, before, book) {
  const s = clean(text);
  const m = modelOf(s, book);
  if (LEAD.test(s) && !(has(m.syms) || m.group || m.cash || m.time)) return false;
  // Anything that points back, also in a question with a name of its own: "is NVDA beating it", "sell the lot".
  // Not "if I withdraw 4% a year, how much is that": that is the question's own.
  if (m.move && m.q.nums.length && /^if .*\d.* how much (?:is|would) that(?: be)?$/i.test(s)) return true;
  if (pointers(s).length || REFS.some(([k, re]) => k !== 'first' && k !== 'second' && k !== 'count' && k !== 'one' && re.test(s)) || /\b(?:the lot|the two|both|all of it|he|she|they|instead|as well|too|also)\b/i.test(s)) return false;
  // "This month so far", after dividends, or "do my stocks", after "do my ETFs beat VOO": what is asked is in the last question.
  const bare = m.q.tokens.length > 0 && !m.move && (m.q.tokens.every((t) => ['TIME', 'SYM', 'GROUP'].includes(t.tag)) || /^(?:(?:just|only|for|in|and) )*(?:this|last) (?:day|week|month|quarter|year)(?: so far)?$/i.test(s));
  if (bare) return false;
  const b = slotsOf(before, book);
  const own = has(m.syms) || m.group || m.cash || m.whole || !!m.move || has(m.without) || m.netOfDeposits || /\b(?:balance|net worth)\b/i.test(s);
  const complete = /\b(?:how|what|whats|what's|which|when|whens|who|did|do|does|is|are|am|was|were|have|has|can|could|would|will|if|show|list|should)\b/i.test(s) || s.split(' ').length >= 3;
  // "Which stock did best", after a week: of that week?
  if (m.end && !m.time && (b.time || b.side)) return false;
  if (own && (m.topic || m.move || s.split(' ').length <= 3)) return complete || has(m.syms);
  // About everything: only when nothing before it could be what is meant.
  const loose = has(b.syms) || b.group || b.move || (b.time && !m.time && !m.last);
  return complete && !loose;
}

const POINTS_BACK = (s) => pointers(s).length > 0 || REFS.some(([k, re]) => !['first', 'second', 'count', 'one'].includes(k) && re.test(s)) || /\b(?:the lot|the two|both|all of it|he|she|they|instead|as well|too|also|then|there|same|ones?|parts?)\b/i.test(s);
/**
 * Whether a question that was matched to a plain one (reader.js), in a
 * conversation, may be answered: when it takes nothing from the question before
 * and nothing there could be what it leaves out, or it is one of the reliable kinds.
 */
export function matchStands(text, now, match, before, book) {
  if (kindOf(text, now, before, book) in RELIABLE) return true;
  const s = clean(text);
  if (match.leans || match.carried.length || LEAD.test(s) || POINTS_BACK(s)) return false;
  const [m, b] = [modelOf(s, book), slotsOf(before, book)];
  if (has(m.syms) || m.group || m.cash) return !b.time || !!m.time || !match.timed;
  return !has(b.syms) && !b.group && !b.move && (!b.time || !!m.time || !match.timed);
}

/** What the first figure of an answer is, without whose it is: "SCHD average cost" and "VOO average cost" are one. */
const figureOf = (values, syms) => (values?.[0] ? `${values[0].unit} ${syms.reduce((l, x) => l.replaceAll(x, ''), values[0].label ?? '').replace(/\s+/g, ' ').trim()}` : null);
/** Another holding has to be told the same thing as the last one, whatever the words were taken for. */
const sameFigure = (r, before, book) => {
  const [was, is] = [slotsOf(before, book).syms ?? [], r.memory?.syms ?? (r.memory?.sym ? [r.memory.sym] : [])];
  const [a, b] = [figureOf(before.values, was), figureOf(r.parts[0]?.values, is)];
  return was.length !== 1 || is.length !== 1 || !a || !b || a === b;
};

/** Another name for the same answer in plainer words, for a question to tap. */
export function plainer(text, r, book, ask) {
  const id = r.parts.length === 1 ? r.parts[0].id : null;
  const t = id ? say(slots(text, book, id)) : null;
  if (!t || t.toLowerCase() === text.toLowerCase()) return text;
  const other = ask(t);
  return other.parts.length === r.parts.length && other.parts.every((p, i) => p.headline && p.headline === r.parts[i].headline) ? t : text;
}

/** "how much am i up on NVDA since Dec 1 2026" -> "How much am I up on NVDA since Dec 1, 2026?" */
export function spelled(text) {
  const t = clean(text).replace(/\b(?:in|on|over) of (?=(?:the|this|last|past)\b)/gi, 'in ').replace(/\bi\b/g, 'I').replace(/\bi'(m|ve|d|ll)\b/g, "I'$1").replace(/\b([A-Z][a-z]{2} \d{1,2}) (20\d\d)\b/g, '$1, $2').replace(/ in (?:percent) in percent/i, ' in percent').replace(/\bin (dollars|percent) (this|last|today|since)\b/i, '$2').replace(/^(if .+?) (how much|what|which) /i, '$1, $2 ');
  return `${t[0].toUpperCase()}${t.slice(1)}?`;
}

const ASK = 'I’d rather check than guess what that goes on from.';
/**
 * Decides what a question in a conversation gets: { answer: true, kind }, or
 * { questions, kind } to offer, or { questions: [], kind } when there is nothing
 * clear to offer. ask(q): the calculator, with nothing remembered.
 */
export function decide(text, r, before, book, ask) {
  const now = r.how?.text ?? null;
  // A sum on the last answer's own figure (calc-last.js).
  if (r.how?.via === 'last') return { answer: true, kind: 'last' };
  if (r.how?.via === 'scene') return RELIABLE.scene && r.how.clear ? { answer: true, kind: 'scene' } : offer(now, 'scene-other');
  if (!before) return { answer: true, kind: 'first' };
  if (now) {
    const kind = kindOf(text, now, before, book, { id: r.parts[0]?.id ?? null, shape: r.how.shape });
    if (kind === 'swap' && !sameFigure(r, before, book)) return offer(now, 'other');
    if (kind in RELIABLE) return { answer: true, kind };
    const more = moreKind(text, now, before, book, { id: r.parts[0]?.id ?? null, shape: r.how.shape ?? null, ask });
    return more ? { answer: true, kind: more } : offer(now, kind);
  }
  // "What's its dividend yield": the reader put the holding in by itself.
  const it = before.sym && pointers(text).length === 1 ? text.replace(POINTER, (w) => (/^its$/i.test(w) ? `${before.sym}'s` : before.sym)) : null;
  if (it) { const kind = kindOf(text, it, before, book, { id: r.parts[0]?.id ?? null }); if (kind in RELIABLE) return { answer: true, kind }; }
  if (r.status === 'answered' && standsAlone(text, before, book)) return { answer: true, kind: 'own' };
  return offer(it ?? text, 'loose');

  function offer(q, kind) {
    const list = [];
    const good = (t) => { if (!t || pointers(t).length || REFS.some(([k, re]) => ['many', 'other', 'rest'].includes(k) && re.test(t))) return; const x = ask(t); if (x.status !== 'declined') { const w = spelled(plainer(t, x, book, ask)); if (!list.includes(w) && ask(w).status !== 'declined') list.push(w); } };
    // "How much am I losing", after Disney: on Disney, or on everything.
    if (kind === 'loose') {
      const b = slotsOf(before, book);
      const m = modelOf(text, book);
      if (has(b.syms) && m.topic && !has(m.syms) && !m.group) good(say({ ...m, syms: b.syms, time: m.time, when: m.when }));
      else if (b.when && m.topic && !m.time) good(say({ ...m, time: b.time, when: b.when }));
      if (m.topic && !has(m.syms) && !m.group && !m.move) good(say(m));
    }
    if (kind !== 'loose' || !LEAD.test(clean(q))) good(q);
    return { questions: list.slice(0, 2), kind };
  }
}
export const WHY_OFFERED = ASK;
